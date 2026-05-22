// src/providers/soniox/async.ts
// Soniox REST async transcription adapter.
// Migrated from useAsyncTranscription.ts standalone helpers + inner pipeline.

import type { AsyncTranscriptionProvider, StartOptions, Transcription, TranscriptResult } from '../types'

import { SONIOX_API_BASE, SONIOX_DEFAULT_ASYNC_MODEL } from '@/lib/const'
import { uploadToS3 } from '@/lib/s3'

import { isS3Configured, useSettings } from '@/stores/useSettings'

import { SONIOX_ASYNC_CAPABILITIES, SONIOX_INFO } from './info'

const POLL_INTERVAL_MS = 2000

function getApiKey(): string {
  return useSettings.getState().providers.soniox?.apiKey ?? ''
}

function getModel(): string {
  return useSettings.getState().providers.soniox?.asyncModel ?? SONIOX_DEFAULT_ASYNC_MODEL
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
    // Non-JSON body — keep fallback.
  }
  throw new Error(message)
}

async function uploadAndCreate(
  file: File,
  opts: StartOptions,
  signal: AbortSignal,
  apiKey: string
): Promise<{ jobId: string; initialStatus: string; initialError?: string; audioUrl?: string; fileId?: string }> {
  const settings = useSettings.getState()
  const useS3 = (opts.useExternalStorage ?? true) && isS3Configured(settings)
  const headers = authHeaders(apiKey)
  let body: Record<string, unknown>
  let audioUrl: string | undefined
  let fileId: string | undefined

  if (useS3) {
    const publicUrl = await uploadToS3(file, settings, signal)
    audioUrl = publicUrl
    body = {
      model: getModel(),
      audio_url: publicUrl,
      enable_speaker_diarization: opts.enableSpeakerDiarization ?? false,
      enable_language_identification: opts.enableLanguageIdentification ?? true,
      ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
      ...(opts.context && { context: opts.context }),
    }
  } else {
    const form = new FormData()
    form.append('file', file)
    const uploadRes = await fetch(`${SONIOX_API_BASE}/files`, { method: 'POST', headers, body: form, signal })
    await throwOnApiError(uploadRes, 'Failed to upload file')
    const uploadData = (await uploadRes.json()) as { id: string }
    fileId = uploadData.id
    body = {
      model: getModel(),
      file_id: fileId,
      enable_speaker_diarization: opts.enableSpeakerDiarization ?? false,
      enable_language_identification: opts.enableLanguageIdentification ?? true,
      ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
      ...(opts.context && { context: opts.context }),
    }
  }

  const createRes = await fetch(`${SONIOX_API_BASE}/transcriptions`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  await throwOnApiError(createRes, 'Failed to create transcription')
  const job = (await createRes.json()) as { id: string; status: string; error_message?: string }
  return { jobId: job.id, initialStatus: job.status, initialError: job.error_message, audioUrl, fileId }
}

async function pollUntilDone(
  jobId: string,
  apiKey: string,
  signal: AbortSignal,
  initial: { status: string; errorMessage?: string }
): Promise<void> {
  const headers = authHeaders(apiKey)
  let status = initial.status
  let errorMessage = initial.errorMessage
  while (status === 'queued' || status === 'processing') {
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))
    const pollRes = await fetch(`${SONIOX_API_BASE}/transcriptions/${jobId}`, { headers, signal })
    await throwOnApiError(pollRes, 'Failed to check transcription status')
    const pollData = (await pollRes.json()) as { status: string; error_message?: string }
    status = pollData.status
    errorMessage = pollData.error_message
    if (status === 'error') break
  }
  if (status === 'error') throw new Error(errorMessage || 'Transcription failed')
}

async function fetchTranscript(jobId: string, apiKey: string, signal?: AbortSignal): Promise<TranscriptResult> {
  const trRes = await fetch(`${SONIOX_API_BASE}/transcriptions/${jobId}/transcript`, {
    headers: authHeaders(apiKey),
    signal,
  })
  await throwOnApiError(trRes, 'Failed to fetch transcript')
  return trRes.json()
}

export const sonioxAsyncProvider: AsyncTranscriptionProvider = {
  info: SONIOX_INFO,
  capabilities: SONIOX_ASYNC_CAPABILITIES,
  defaultModel: SONIOX_DEFAULT_ASYNC_MODEL,

  async transcribeFile(file, opts, signal, hooks) {
    const apiKey = getApiKey()
    if (!apiKey) throw new Error('Please enter your Soniox API key first.')
    const { jobId, initialStatus, initialError, audioUrl } = await uploadAndCreate(file, opts, signal, apiKey)
    hooks?.onJobCreated?.(jobId)
    await pollUntilDone(jobId, apiKey, signal, { status: initialStatus, errorMessage: initialError })
    const result = await fetchTranscript(jobId, apiKey, signal)
    return { result, audioUrl, jobId }
  },

  async transcribeUrl(url, opts, signal, hooks) {
    const apiKey = getApiKey()
    if (!apiKey) throw new Error('Please enter your Soniox API key first.')
    const headers = authHeaders(apiKey)
    const body = {
      model: getModel(),
      audio_url: url,
      enable_speaker_diarization: opts.enableSpeakerDiarization ?? false,
      enable_language_identification: opts.enableLanguageIdentification ?? true,
      ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
      ...(opts.context && { context: opts.context }),
    }
    const createRes = await fetch(`${SONIOX_API_BASE}/transcriptions`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
    await throwOnApiError(createRes, 'Failed to create transcription')
    const job = (await createRes.json()) as { id: string; status: string; error_message?: string }
    hooks?.onJobCreated?.(job.id)
    await pollUntilDone(job.id, apiKey, signal, { status: job.status, errorMessage: job.error_message })
    const result = await fetchTranscript(job.id, apiKey, signal)
    return { result, jobId: job.id }
  },

  async listJobs(): Promise<Transcription[]> {
    const apiKey = getApiKey()
    if (!apiKey) return []
    const res = await fetch(`${SONIOX_API_BASE}/transcriptions?limit=100`, { headers: authHeaders(apiKey) })
    await throwOnApiError(res, 'Failed to list transcriptions')
    const data = (await res.json()) as { transcriptions: Transcription[] }
    return data.transcriptions
  },

  async getTranscript(jobId) {
    return fetchTranscript(jobId, getApiKey())
  },

  async deleteJob(jobId) {
    const apiKey = getApiKey()
    if (!apiKey) return
    const res = await fetch(`${SONIOX_API_BASE}/transcriptions/${jobId}`, {
      method: 'DELETE',
      headers: authHeaders(apiKey),
    })
    await throwOnApiError(res, 'Failed to delete transcription')
  },

  fireDeleteJob(jobId) {
    const apiKey = getApiKey()
    if (!apiKey) return
    fetch(`${SONIOX_API_BASE}/transcriptions/${jobId}`, {
      method: 'DELETE',
      headers: authHeaders(apiKey),
    }).catch(() => {})
  },

  listModels: listSonioxModels,
}

/**
 * Soniox `/models` returns the same list for both streaming and async use,
 * so both Soniox providers share this implementation.
 */
export async function listSonioxModels(): Promise<{ id: string; label: string }[]> {
  const apiKey = getApiKey()
  if (!apiKey) return []
  const res = await fetch(`${SONIOX_API_BASE}/models`, { headers: authHeaders(apiKey) })
  if (!res.ok) return []
  const data = (await res.json()) as { models?: Array<{ id: string }> }
  return (data.models ?? []).map(m => ({ id: m.id, label: m.id })).sort((a, b) => a.id.localeCompare(b.id))
}

/**
 * Used by useAsyncTranscription to fire-and-forget delete uploaded files when
 * canceling. The Soniox files endpoint is provider-specific so it lives here.
 */
export function fireDeleteSonioxFile(fileId: string) {
  const apiKey = getApiKey()
  if (!apiKey) return
  fetch(`${SONIOX_API_BASE}/files/${fileId}`, {
    method: 'DELETE',
    headers: authHeaders(apiKey),
  }).catch(() => {})
}
