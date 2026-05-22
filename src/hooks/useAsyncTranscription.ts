'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import type { AsyncTranscriptionProvider, StartOptions, Transcription, TranscriptResult } from '@/providers/types'

import {
  CHUNK_DURATION_SEC,
  type ChunkResult,
  computeChunkRanges,
  extractAudioChunk,
  mergeChunkedResults,
} from '@/lib/chunk-transcription'
import { getMediaDuration, isMp4Like } from '@/lib/media-duration'

import { useSettings } from '@/stores/useSettings'

import { getAsyncProvider, useActiveAsyncProvider } from '@/providers/registry'

// Re-exports — keep existing callers working without import churn.
export type {
  StartOptions,
  Transcription,
  TranscriptionContext,
  TranscriptionStatus,
  TranscriptResult,
  TranscriptToken,
} from '@/providers/types'

// SRT helpers — moved to a dedicated lib file. Re-exported here so existing
// imports of `tokensToSRT` from `@/hooks/useAsyncTranscription` keep working.
export { tokensToSRT } from '@/lib/transcript-srt'

export const ACCEPTED_AUDIO_FORMATS = '.aac,.aiff,.amr,.asf,.flac,.mp3,.ogg,.wav,.webm,.m4a,.mp4'

export type AsyncTranscriptionStep = 'idle' | 'uploading' | 'transcribing' | 'completed' | 'error'

// ---------------------------------------------------------------------------
// Standalone helpers (provider-aware shims so existing imports keep working).
// New code should use `useActiveAsyncProvider()` directly.
// ---------------------------------------------------------------------------

export async function listTranscriptions(): Promise<Transcription[]> {
  const id = useSettings.getState().activeAsyncProviderId
  return getAsyncProvider(id).listJobs()
}

export async function getTranscriptById(jobId: string): Promise<TranscriptResult> {
  const id = useSettings.getState().activeAsyncProviderId
  return getAsyncProvider(id).getTranscript(jobId)
}

export async function deleteTranscriptionById(jobId: string): Promise<void> {
  const id = useSettings.getState().activeAsyncProviderId
  return getAsyncProvider(id).deleteJob(jobId)
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export type ChunkProgress = { current: number; total: number }

export function useAsyncTranscription() {
  const provider = useActiveAsyncProvider()
  const [step, setStep] = useState<AsyncTranscriptionStep>('idle')
  const [error, setError] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<TranscriptResult | null>(null)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [progress, setProgress] = useState('')
  const [chunkProgress, setChunkProgress] = useState<ChunkProgress | null>(null)
  const [jobCreatedCount, setJobCreatedCount] = useState(0)

  const fileIdsRef = useRef<string[]>([])
  const transcriptionIdsRef = useRef<string[]>([])
  const abortRef = useRef<AbortController | null>(null)

  const cleanupPendingResources = useCallback(() => {
    const transcriptionIds = transcriptionIdsRef.current
    const fileIds = fileIdsRef.current
    transcriptionIdsRef.current = []
    fileIdsRef.current = []

    for (const tid of transcriptionIds) provider.fireDeleteJob?.(tid)
    for (const fid of fileIds) provider.fireDeleteUploadedFile?.(fid)
  }, [provider])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      cleanupPendingResources()
    }
  }, [cleanupPendingResources])

  const start = useCallback(
    async (file: File, opts: StartOptions = {}) => {
      abortRef.current?.abort()
      cleanupPendingResources()
      const ac = new AbortController()
      abortRef.current = ac
      const signal = ac.signal

      try {
        setStep('uploading')
        setError(null)
        setTranscript(null)
        setAudioUrl(null)
        setChunkProgress(null)

        let durationSec: number | null = null
        try {
          setProgress('Reading media duration…')
          durationSec = await getMediaDuration(file)
        } catch {
          // Fall through — treat as unknown duration and upload as-is.
        }

        const maxDuration = provider.capabilities.maxDurationSec
        const needsChunking = maxDuration !== undefined && durationSec !== null && durationSec > CHUNK_DURATION_SEC
        const canChunk = isMp4Like(file)
        const exceedsHardLimit = maxDuration !== undefined && durationSec !== null && durationSec > maxDuration

        if (needsChunking && !canChunk && exceedsHardLimit && durationSec !== null && maxDuration !== undefined) {
          throw new Error(
            `This file is ${formatHours(durationSec)} long, which exceeds the ${(maxDuration / 3600).toFixed(1)}-hour ${provider.info.label} limit. ` +
              'Automatic chunking is only supported for MP4/M4A files. ' +
              'Please convert your file to MP4 or M4A format and try again.'
          )
        }

        if (needsChunking && canChunk && durationSec !== null) {
          const ranges = computeChunkRanges(durationSec)
          const total = ranges.length
          setChunkProgress({ current: 0, total })

          setProgress(`Extracting ${total} audio chunks…`)
          const chunkFiles: File[] = []
          for (const { startSec, endSec } of ranges) {
            signal.throwIfAborted()
            chunkFiles.push(await extractAudioChunk(file, startSec, endSec, signal))
          }

          setStep('transcribing')
          setProgress(`Transcribing ${total} chunks in parallel…`)

          let completed = 0
          const chunkPromises = chunkFiles.map(async (chunkFile, i): Promise<ChunkResult> => {
            const offsetMs = Math.round(ranges[i].startSec * 1000)
            const { result, audioUrl: url } = await provider.transcribeFile(chunkFile, opts, signal, {
              onJobCreated: id => {
                transcriptionIdsRef.current.push(id)
              },
              onUploadedFileCreated: id => {
                fileIdsRef.current.push(id)
              },
            })
            if (url) setAudioUrl(prev => prev ?? url)
            completed++
            setChunkProgress({ current: completed, total })
            setProgress(
              completed === total ? 'Merging results…' : `Transcribing chunks… (${completed}/${total} complete)`
            )
            return { offsetMs, result }
          })

          const chunkResults = await Promise.all(chunkPromises)
          const merged = mergeChunkedResults(chunkResults)
          setTranscript(merged)
          cleanupPendingResources()
        } else {
          setStep('uploading')
          setProgress('Uploading file…')
          const {
            result,
            audioUrl: url,
            jobId,
            uploadedFileId,
          } = await provider.transcribeFile(file, opts, signal, {
            onJobCreated: id => {
              transcriptionIdsRef.current.push(id)
              setJobCreatedCount(c => c + 1)
              setStep('transcribing')
              setProgress('Transcribing audio…')
            },
            onUploadedFileCreated: id => {
              fileIdsRef.current.push(id)
            },
          })
          if (jobId) {
            // Release the job from the auto-delete list — user-visible completed
            // jobs must survive an unmount/navigate-away.
            transcriptionIdsRef.current = transcriptionIdsRef.current.filter(id => id !== jobId)
          }
          if (uploadedFileId) {
            fileIdsRef.current = fileIdsRef.current.filter(id => id !== uploadedFileId)
          }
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
    [cleanupPendingResources, provider]
  )

  const startFromUrl = useCallback(
    async (url: string, opts: Omit<StartOptions, 'useExternalStorage'> = {}) => {
      abortRef.current?.abort()
      cleanupPendingResources()
      const ac = new AbortController()
      abortRef.current = ac
      const signal = ac.signal

      try {
        setStep('transcribing')
        setError(null)
        setTranscript(null)
        setAudioUrl(url)
        setChunkProgress(null)
        setProgress('Creating transcription job…')

        const { result, jobId } = await provider.transcribeUrl(url, opts, signal, {
          onJobCreated: id => {
            transcriptionIdsRef.current.push(id)
            setJobCreatedCount(c => c + 1)
            setProgress('Transcribing audio…')
          },
        })
        if (jobId) {
          transcriptionIdsRef.current = transcriptionIdsRef.current.filter(id => id !== jobId)
        }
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
    [cleanupPendingResources, provider]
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

  const reset = cancel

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

export type { AsyncTranscriptionProvider }

// Re-export for callers using the provider directly.
export { useActiveAsyncProvider }
