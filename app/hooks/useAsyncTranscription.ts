'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { SONIOX_API_BASE, SONIOX_DEFAULT_ASYNC_MODEL } from '@/lib/const'
import { uploadToS3 } from '@/lib/s3'

import { isS3Configured, useSettings } from '@/app/hooks/useSettings'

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
  } catch {}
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

export function useAsyncTranscription() {
  const [step, setStep] = useState<AsyncTranscriptionStep>('idle')
  const [error, setError] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<TranscriptResult | null>(null)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [progress, setProgress] = useState('')

  const fileIdRef = useRef<string | null>(null)
  const transcriptionIdRef = useRef<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const cleanup = useCallback(async () => {
    const apiKey = useSettings.getState().sonioxApiKey
    if (!apiKey) return

    const headers = authHeaders(apiKey)

    if (transcriptionIdRef.current) {
      fetch(`${API_BASE}/transcriptions/${transcriptionIdRef.current}`, { method: 'DELETE', headers }).catch(() => {})
      transcriptionIdRef.current = null
    }
    if (fileIdRef.current) {
      fetch(`${API_BASE}/files/${fileIdRef.current}`, { method: 'DELETE', headers }).catch(() => {})
      fileIdRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      cleanup()
    }
  }, [cleanup])

  const start = useCallback(async (file: File, opts: StartOptions = {}) => {
    const settings = useSettings.getState()
    const { sonioxApiKey: apiKey, sonioxAsyncModel } = settings
    if (!apiKey) {
      setError('Please enter your Soniox API key first.')
      setStep('error')
      return
    }

    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    const signal = ac.signal
    const headers = authHeaders(apiKey)
    const useS3 = (opts.useExternalStorage ?? true) && isS3Configured(settings)

    try {
      setStep('uploading')
      setError(null)
      setTranscript(null)
      setAudioUrl(null)

      let transcriptionBody: Record<string, unknown>

      if (useS3) {
        // S3 path: upload to external storage, use audio_url
        setProgress('Uploading to external storage…')
        const publicUrl = await uploadToS3(file, settings, signal)
        setAudioUrl(publicUrl)

        transcriptionBody = {
          model: sonioxAsyncModel || SONIOX_DEFAULT_ASYNC_MODEL,
          audio_url: publicUrl,
          enable_speaker_diarization: opts.enableSpeakerDiarization ?? false,
          enable_language_identification: opts.enableLanguageIdentification ?? true,
          ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
          ...(opts.context && { context: opts.context }),
        }
      } else {
        // Default path: upload to Soniox Files API, use file_id
        setProgress('Uploading file…')

        const form = new FormData()
        form.append('file', file)

        const uploadRes = await fetch(`${API_BASE}/files`, {
          method: 'POST',
          headers,
          body: form,
          signal,
        })
        await throwOnApiError(uploadRes, 'Failed to upload file')
        const uploadData = await uploadRes.json()
        fileIdRef.current = uploadData.id

        transcriptionBody = {
          model: sonioxAsyncModel || SONIOX_DEFAULT_ASYNC_MODEL,
          file_id: uploadData.id,
          enable_speaker_diarization: opts.enableSpeakerDiarization ?? false,
          enable_language_identification: opts.enableLanguageIdentification ?? true,
          ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
          ...(opts.context && { context: opts.context }),
        }
      }

      // 2. Create transcription
      setStep('transcribing')
      setProgress('Creating transcription job…')

      const createRes = await fetch(`${API_BASE}/transcriptions`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(transcriptionBody),
        signal,
      })
      await throwOnApiError(createRes, 'Failed to create transcription')
      const job = await createRes.json()
      transcriptionIdRef.current = job.id

      // 3. Poll until completed or error
      setProgress('Processing audio…')
      let status: string = job.status
      while (status === 'queued' || status === 'processing') {
        await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))

        const pollRes = await fetch(`${API_BASE}/transcriptions/${job.id}`, { headers, signal })
        await throwOnApiError(pollRes, 'Failed to check transcription status')
        const pollData = await pollRes.json()
        status = pollData.status

        if (status === 'processing') setProgress('Transcribing audio…')
        if (status === 'error') throw new Error(pollData.error_message || 'Transcription failed')
      }

      // 4. Fetch transcript
      setProgress('Fetching results…')
      const trRes = await fetch(`${API_BASE}/transcriptions/${job.id}/transcript`, { headers, signal })
      await throwOnApiError(trRes, 'Failed to fetch transcript')
      const trData: TranscriptResult = await trRes.json()

      setTranscript(trData)
      setStep('completed')
      setProgress('')
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setStep('error')
      setError(err instanceof Error ? err.message : 'An unknown error occurred')
      setProgress('')
    }
  }, [])

  const cancel = useCallback(() => {
    abortRef.current?.abort()
    cleanup()
    setStep('idle')
    setError(null)
    setTranscript(null)
    setAudioUrl(null)
    setProgress('')
  }, [cleanup])

  const reset = useCallback(() => {
    abortRef.current?.abort()
    setStep('idle')
    setError(null)
    setTranscript(null)
    setAudioUrl(null)
    setProgress('')
  }, [])

  return { step, error, transcript, audioUrl, progress, start, cancel, reset }
}
