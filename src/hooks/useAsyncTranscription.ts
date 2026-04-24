'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  CHUNK_DURATION_SEC,
  type ChunkResult,
  computeChunkRanges,
  extractAudioChunk,
  mergeChunkedResults,
  SONIOX_MAX_DURATION_SEC,
} from '@/lib/chunk-transcription'
import { SONIOX_API_BASE, SONIOX_DEFAULT_ASYNC_MODEL } from '@/lib/const'
import { getMediaDuration, isMp4Like } from '@/lib/media-duration'
import { uploadToS3 } from '@/lib/s3'

import { isS3Configured, useSettings } from '@/stores/useSettings'

const API_BASE = SONIOX_API_BASE
const POLL_INTERVAL_MS = 2000

export const ACCEPTED_AUDIO_FORMATS = '.aac,.aiff,.amr,.asf,.flac,.mp3,.ogg,.wav,.webm,.m4a,.mp4'

export type AsyncTranscriptionStep = 'idle' | 'uploading' | 'transcribing' | 'completed' | 'error'

export type TranscriptToken = {
  text: string
  start_ms: number
  end_ms: number
  confidence: number
  speaker?: string | null
  language?: string | null
  translation_status?: string | null
}

export type TranscriptResult = {
  id: string
  text: string
  tokens: TranscriptToken[]
}

export type TranscriptionContext = {
  general?: { key: string; value: string }[]
  text?: string
  terms?: string[]
}

export type StartOptions = {
  enableSpeakerDiarization?: boolean
  enableLanguageIdentification?: boolean
  languageHints?: string[]
  context?: TranscriptionContext
  useExternalStorage?: boolean
}

export type TranscriptionStatus = 'queued' | 'processing' | 'completed' | 'error'

export type Transcription = {
  id: string
  status: TranscriptionStatus
  created_at: string
  model: string
  audio_url: string | null
  file_id: string | null
  filename: string
  language_hints: string[] | null
  audio_duration_ms: number | null
  error_type: string | null
  error_message: string | null
  enable_speaker_diarization: boolean
  enable_language_identification: boolean
}

function authHeaders(apiKey: string): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}` }
}

async function throwOnApiError(res: Response, fallback: string) {
  if (res.ok) return
  let message = fallback
  try {
    const body = await res.json()
    if (body.message) message = body.message
  } catch {
    // Non-JSON error body — keep the fallback message. Callers surface the thrown
    // error via their own toast, so emitting one here would double-notify.
  }
  throw new Error(message)
}

// ---------------------------------------------------------------------------
// Standalone API helpers (not tied to the hook state machine)
// ---------------------------------------------------------------------------

export async function listTranscriptions(apiKey: string): Promise<Transcription[]> {
  const res = await fetch(`${API_BASE}/transcriptions?limit=100`, {
    headers: authHeaders(apiKey),
  })
  await throwOnApiError(res, 'Failed to list transcriptions')
  const data = await res.json()
  return data.transcriptions
}

export async function getTranscriptById(apiKey: string, transcriptionId: string): Promise<TranscriptResult> {
  const res = await fetch(`${API_BASE}/transcriptions/${transcriptionId}/transcript`, {
    headers: authHeaders(apiKey),
  })
  await throwOnApiError(res, 'Failed to fetch transcript')
  return res.json()
}

export async function deleteTranscriptionById(apiKey: string, transcriptionId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/transcriptions/${transcriptionId}`, {
    method: 'DELETE',
    headers: authHeaders(apiKey),
  })
  await throwOnApiError(res, 'Failed to delete transcription')
}

// ---------------------------------------------------------------------------
// SRT helpers
// ---------------------------------------------------------------------------

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0')
}

function formatSRTTime(ms: number): string {
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  const s = Math.floor((ms % 60_000) / 1_000)
  const ml = ms % 1_000
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)},${pad(ml, 3)}`
}

const SRT_MAX_CHARS = 42
const SRT_MAX_DURATION_MS = 7_000
const SRT_MIN_DISPLAY_MS = 1_200
const SRT_GAP_SPLIT_MS = 1_000
const SRT_SENTENCE_END = /[.?!。？！]\s*$/
const SRT_LEADING_PUNCT = /^\s*[.?!。？！，、；：,;:…—·]/
const SRT_TRAILING_PUNCT = /[.。，、；：,;:…—·\s]+$/

export function tokensToSRT(tokens: TranscriptToken[]): string {
  const segments: { startMs: number; endMs: number; text: string }[] = []
  let cur = { startMs: 0, endMs: 0, text: '' }
  let prevSpeaker: string | null = null
  let hasPrevToken = false

  for (const token of tokens) {
    if (token.translation_status === 'translation') continue

    const speaker = token.speaker ?? null
    const gap = cur.text ? token.start_ms - cur.endMs : 0
    const speakerChanged = hasPrevToken && speaker !== prevSpeaker
    const isPunct = SRT_LEADING_PUNCT.test(token.text)

    if (isPunct && !cur.text && segments.length > 0) {
      const prev = segments[segments.length - 1]
      prev.text += token.text
      prev.endMs = token.end_ms
      prevSpeaker = speaker
      hasPrevToken = true
      continue
    }

    if (cur.text && !isPunct && (speakerChanged || gap > SRT_GAP_SPLIT_MS)) {
      segments.push({ ...cur })
      cur = { startMs: 0, endMs: 0, text: '' }
    }

    if (!cur.text) cur.startMs = token.start_ms
    cur.endMs = token.end_ms
    cur.text += token.text
    prevSpeaker = speaker
    hasPrevToken = true

    if (
      (!isPunct && (cur.text.length >= SRT_MAX_CHARS || cur.endMs - cur.startMs >= SRT_MAX_DURATION_MS)) ||
      SRT_SENTENCE_END.test(cur.text)
    ) {
      segments.push({ ...cur })
      cur = { startMs: 0, endMs: 0, text: '' }
    }
  }
  if (cur.text) segments.push(cur)

  const cues: { startMs: number; endMs: number; text: string }[] = []
  for (const seg of segments) {
    const text = seg.text.trim().replace(SRT_TRAILING_PUNCT, '')
    if (text) cues.push({ startMs: seg.startMs, endMs: seg.endMs, text })
  }

  // Adjust cue lengths to ensure minimum display time
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]
    const minEnd = cue.startMs + SRT_MIN_DISPLAY_MS
    if (cue.endMs < minEnd) {
      const ceiling = i + 1 < cues.length ? cues[i + 1].startMs : minEnd
      cue.endMs = Math.min(minEnd, ceiling)
    }
  }

  return cues
    .map((cue, i) => `${i + 1}\n${formatSRTTime(cue.startMs)} --> ${formatSRTTime(cue.endMs)}\n${cue.text}\n`)
    .join('\n')
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export type ChunkProgress = { current: number; total: number }

export function useAsyncTranscription() {
  const [step, setStep] = useState<AsyncTranscriptionStep>('idle')
  const [error, setError] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<TranscriptResult | null>(null)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [progress, setProgress] = useState('')
  const [chunkProgress, setChunkProgress] = useState<ChunkProgress | null>(null)
  // Bumped each time a Soniox job is created so consumers can refresh lists
  const [jobCreatedCount, setJobCreatedCount] = useState(0)

  const fileIdsRef = useRef<string[]>([])
  const transcriptionIdsRef = useRef<string[]>([])
  const abortRef = useRef<AbortController | null>(null)

  // Tracks only jobs/files that are still safe to auto-delete: canceled runs
  // and internal chunk jobs. User-visible terminal jobs are released from
  // these refs so "Past Transcriptions" remains intact across navigation.
  const cleanupPendingResources = useCallback(() => {
    const apiKey = useSettings.getState().sonioxApiKey
    const transcriptionIds = transcriptionIdsRef.current
    const fileIds = fileIdsRef.current
    transcriptionIdsRef.current = []
    fileIdsRef.current = []

    if (!apiKey) return

    const headers = authHeaders(apiKey)

    for (const tid of transcriptionIds) {
      fetch(`${API_BASE}/transcriptions/${tid}`, { method: 'DELETE', headers }).catch(() => {})
    }

    for (const fid of fileIds) {
      fetch(`${API_BASE}/files/${fid}`, { method: 'DELETE', headers }).catch(() => {})
    }
  }, [])

  const releaseTrackedResources = useCallback((transcriptionId: string, fileId?: string) => {
    transcriptionIdsRef.current = transcriptionIdsRef.current.filter(id => id !== transcriptionId)
    if (fileId) fileIdsRef.current = fileIdsRef.current.filter(id => id !== fileId)
  }, [])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      cleanupPendingResources()
    }
  }, [cleanupPendingResources])

  /**
   * Pure async transcription pipeline: upload -> create job -> poll -> fetch.
   * Does NOT touch React state directly so it can safely run in parallel.
   */
  const transcribeFileAsync = useCallback(
    async (
      file: File,
      opts: StartOptions,
      signal: AbortSignal,
      headers: Record<string, string>,
      settings: ReturnType<typeof useSettings.getState>,
      onStatus?: (status: 'uploading' | 'transcribing' | 'completed') => void,
      runOpts: { preserveJob?: boolean } = {}
    ): Promise<{ result: TranscriptResult; audioUrl?: string }> => {
      const { sonioxAsyncModel } = settings
      const useS3 = (opts.useExternalStorage ?? true) && isS3Configured(settings)
      const preserveJob = runOpts.preserveJob ?? true
      let transcriptionBody: Record<string, unknown>
      let resolvedAudioUrl: string | undefined
      let uploadedFileId: string | undefined

      onStatus?.('uploading')

      if (useS3) {
        const publicUrl = await uploadToS3(file, settings, signal)
        resolvedAudioUrl = publicUrl

        transcriptionBody = {
          model: sonioxAsyncModel || SONIOX_DEFAULT_ASYNC_MODEL,
          audio_url: publicUrl,
          enable_speaker_diarization: opts.enableSpeakerDiarization ?? false,
          enable_language_identification: opts.enableLanguageIdentification ?? true,
          ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
          ...(opts.context && { context: opts.context }),
        }
      } else {
        const form = new FormData()
        form.append('file', file)

        const uploadRes = await fetch(`${API_BASE}/files`, {
          method: 'POST',
          headers,
          body: form,
          signal,
        })
        await throwOnApiError(uploadRes, 'Failed to upload file')
        const uploadData = (await uploadRes.json()) as { id: string }
        uploadedFileId = uploadData.id
        fileIdsRef.current.push(uploadedFileId)

        transcriptionBody = {
          model: sonioxAsyncModel || SONIOX_DEFAULT_ASYNC_MODEL,
          file_id: uploadedFileId,
          enable_speaker_diarization: opts.enableSpeakerDiarization ?? false,
          enable_language_identification: opts.enableLanguageIdentification ?? true,
          ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
          ...(opts.context && { context: opts.context }),
        }
      }

      onStatus?.('transcribing')

      const createRes = await fetch(`${API_BASE}/transcriptions`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(transcriptionBody),
        signal,
      })
      await throwOnApiError(createRes, 'Failed to create transcription')
      const job = await createRes.json()
      transcriptionIdsRef.current.push(job.id)
      setJobCreatedCount(c => c + 1)

      let status: string = job.status
      let errorMessage: string | undefined = job.error_message
      while (status === 'queued' || status === 'processing') {
        await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))

        const pollRes = await fetch(`${API_BASE}/transcriptions/${job.id}`, { headers, signal })
        await throwOnApiError(pollRes, 'Failed to check transcription status')
        const pollData = await pollRes.json()
        status = pollData.status
        errorMessage = pollData.error_message

        if (status === 'error') break
      }

      if (status === 'error') {
        if (preserveJob) releaseTrackedResources(job.id, uploadedFileId)
        throw new Error(errorMessage || 'Transcription failed')
      }

      if (preserveJob) releaseTrackedResources(job.id, uploadedFileId)

      const trRes = await fetch(`${API_BASE}/transcriptions/${job.id}/transcript`, { headers, signal })
      await throwOnApiError(trRes, 'Failed to fetch transcript')
      const result: TranscriptResult = await trRes.json()

      onStatus?.('completed')
      return { result, audioUrl: resolvedAudioUrl }
    },
    [releaseTrackedResources]
  )

  const start = useCallback(
    async (file: File, opts: StartOptions = {}) => {
      const settings = useSettings.getState()
      const { sonioxApiKey: apiKey } = settings
      if (!apiKey) {
        setError('Please enter your Soniox API key first.')
        setStep('error')
        return
      }

      abortRef.current?.abort()
      cleanupPendingResources()
      const ac = new AbortController()
      abortRef.current = ac
      const signal = ac.signal
      const headers = authHeaders(apiKey)

      try {
        setStep('uploading')
        setError(null)
        setTranscript(null)
        setAudioUrl(null)
        setChunkProgress(null)

        // Detect duration to decide if chunking is needed
        let durationSec: number | null = null
        try {
          setProgress('Reading media duration…')
          durationSec = await getMediaDuration(file)
        } catch {
          // Fall through — treat as unknown duration and upload as-is
        }

        const needsChunking = durationSec !== null && durationSec > CHUNK_DURATION_SEC
        const canChunk = isMp4Like(file)

        if (needsChunking && !canChunk && durationSec !== null && durationSec > SONIOX_MAX_DURATION_SEC) {
          throw new Error(
            `This file is ${formatHours(durationSec)} long, which exceeds the 5-hour Soniox API limit. ` +
              'Automatic chunking is only supported for MP4/M4A files. ' +
              'Please convert your file to MP4 or M4A format and try again.'
          )
        }

        if (needsChunking && canChunk && durationSec !== null) {
          // --- Parallel chunked transcription flow ---
          const ranges = computeChunkRanges(durationSec)
          const total = ranges.length
          setChunkProgress({ current: 0, total })

          // Phase 1: Extract all audio chunks (sequential — reads from same File)
          setProgress(`Extracting ${total} audio chunks…`)
          const chunkFiles: File[] = []
          for (const { startSec, endSec } of ranges) {
            signal.throwIfAborted()
            chunkFiles.push(await extractAudioChunk(file, startSec, endSec, signal))
          }

          // Phase 2: Upload + transcribe all chunks in parallel
          setStep('transcribing')
          setProgress(`Transcribing ${total} chunks in parallel…`)

          let completed = 0
          const chunkPromises = chunkFiles.map((chunkFile, i) => {
            const offsetMs = Math.round(ranges[i].startSec * 1000)

            return transcribeFileAsync(
              chunkFile,
              opts,
              signal,
              headers,
              settings,
              status => {
                if (status === 'completed') {
                  completed++
                  setChunkProgress({ current: completed, total })
                  setProgress(
                    completed === total ? 'Merging results…' : `Transcribing chunks… (${completed}/${total} complete)`
                  )
                }
              },
              { preserveJob: false }
            ).then(({ result, audioUrl: url }): ChunkResult => {
              if (url) setAudioUrl(prev => prev ?? url)
              return { offsetMs, result }
            })
          })

          const chunkResults = await Promise.all(chunkPromises)
          const merged = mergeChunkedResults(chunkResults)
          setTranscript(merged)
          cleanupPendingResources()
        } else {
          // --- Standard single-file flow ---
          const { result, audioUrl: url } = await transcribeFileAsync(file, opts, signal, headers, settings, status => {
            if (status === 'uploading') {
              setStep('uploading')
              setProgress('Uploading file…')
            } else if (status === 'transcribing') {
              setStep('transcribing')
              setProgress('Transcribing audio…')
            }
          })
          if (url) setAudioUrl(url)
          setTranscript(result)
        }

        setStep('completed')
        setProgress('')
        setChunkProgress(null)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setStep('error')
        setError(err instanceof Error ? err.message : 'An unknown error occurred')
        setProgress('')
        setChunkProgress(null)
      }
    },
    [cleanupPendingResources, transcribeFileAsync]
  )

  const startFromUrl = useCallback(
    async (url: string, opts: Omit<StartOptions, 'useExternalStorage'> = {}) => {
      const settings = useSettings.getState()
      const { sonioxApiKey: apiKey, sonioxAsyncModel } = settings
      if (!apiKey) {
        setError('Please enter your Soniox API key first.')
        setStep('error')
        return
      }

      abortRef.current?.abort()
      cleanupPendingResources()
      const ac = new AbortController()
      abortRef.current = ac
      const signal = ac.signal
      const headers = authHeaders(apiKey)

      try {
        setStep('transcribing')
        setError(null)
        setTranscript(null)
        setAudioUrl(url)
        setChunkProgress(null)
        setProgress('Creating transcription job…')

        const transcriptionBody = {
          model: sonioxAsyncModel || SONIOX_DEFAULT_ASYNC_MODEL,
          audio_url: url,
          enable_speaker_diarization: opts.enableSpeakerDiarization ?? false,
          enable_language_identification: opts.enableLanguageIdentification ?? true,
          ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
          ...(opts.context && { context: opts.context }),
        }

        const createRes = await fetch(`${API_BASE}/transcriptions`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(transcriptionBody),
          signal,
        })
        await throwOnApiError(createRes, 'Failed to create transcription')
        const job = await createRes.json()
        transcriptionIdsRef.current.push(job.id)
        setJobCreatedCount(c => c + 1)

        setProgress('Transcribing audio…')
        let status: string = job.status
        let errorMessage: string | undefined = job.error_message
        while (status === 'queued' || status === 'processing') {
          await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))

          const pollRes = await fetch(`${API_BASE}/transcriptions/${job.id}`, { headers, signal })
          await throwOnApiError(pollRes, 'Failed to check transcription status')
          const pollData = await pollRes.json()
          status = pollData.status
          errorMessage = pollData.error_message

          if (status === 'error') break
        }

        releaseTrackedResources(job.id)

        if (status === 'error') {
          throw new Error(errorMessage || 'Transcription failed')
        }

        const trRes = await fetch(`${API_BASE}/transcriptions/${job.id}/transcript`, { headers, signal })
        await throwOnApiError(trRes, 'Failed to fetch transcript')
        const result: TranscriptResult = await trRes.json()

        setTranscript(result)
        setStep('completed')
        setProgress('')
        setChunkProgress(null)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setStep('error')
        setError(err instanceof Error ? err.message : 'An unknown error occurred')
        setProgress('')
        setChunkProgress(null)
      }
    },
    [cleanupPendingResources, releaseTrackedResources]
  )

  const cancel = useCallback(() => {
    abortRef.current?.abort()
    cleanupPendingResources()
    setStep('idle')
    setError(null)
    setTranscript(null)
    setAudioUrl(null)
    setProgress('')
    setChunkProgress(null)
  }, [cleanupPendingResources])

  const reset = useCallback(() => {
    abortRef.current?.abort()
    cleanupPendingResources()
    setStep('idle')
    setError(null)
    setTranscript(null)
    setAudioUrl(null)
    setProgress('')
    setChunkProgress(null)
  }, [cleanupPendingResources])

  return {
    step,
    error,
    transcript,
    audioUrl,
    progress,
    chunkProgress,
    jobCreatedCount,
    start,
    startFromUrl,
    cancel,
    reset,
  }
}

function formatHours(seconds: number): string {
  const totalMin = Math.round(seconds / 60)
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  if (h === 0) return `${m} min`
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}
