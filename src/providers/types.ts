// src/providers/types.ts
// Canonical types shared across all STT/transcription providers.
// Provider adapters normalize vendor-specific responses into these shapes.

import type { ReactNode } from 'react'

// ---------------------------------------------------------------------------
// Transcript shapes
// ---------------------------------------------------------------------------

export type TranscriptToken = {
  text: string
  start_ms: number
  end_ms: number
  confidence: number
  is_final?: boolean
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

// ---------------------------------------------------------------------------
// Streaming session shapes
// ---------------------------------------------------------------------------

export type TranscriptionState = 'idle' | 'starting' | 'recording' | 'stopping'

export type CaptionDisplay = {
  finalizedText: string
  pendingText: string
  language?: string
}

export type StreamResult = {
  tokens: TranscriptToken[]
}

export type StreamingStartOpts = {
  model?: string
  languageHints?: string[]
  context?: TranscriptionContext
  translationEnabled?: boolean
  targetLanguage?: string
  micDeviceId?: string
  onResult: (result: StreamResult) => void
  onEndpoint?: () => void
  onError?: (err: { message: string }) => void
  onReconnecting?: (event: { attempt: number; maxAttempts: number }) => void
  onConnected?: () => void
}

export type StreamingSession = {
  state: TranscriptionState
  start: () => void
  stop: () => Promise<void> | void
  cancel: () => void
}

// ---------------------------------------------------------------------------
// Provider descriptors
// ---------------------------------------------------------------------------

export type ProviderCapabilities = {
  translation: boolean
  diarization: boolean
  languageHints: boolean
  languageId: boolean
  context: boolean
  endpointDetection: boolean
  serverHistory: boolean
  /** Async-only: maximum supported file duration in seconds before chunking is required. */
  maxDurationSec?: number
}

export type ConfigFieldSpec = {
  key: string
  label: string
  type: 'apiKey' | 'text' | 'url'
  placeholder?: string
  description?: string
}

export type ProviderInfo = {
  id: string
  label: string
  needsApiKey: boolean
  configFields: ConfigFieldSpec[]
}

// ---------------------------------------------------------------------------
// Provider interfaces
// ---------------------------------------------------------------------------

export type StreamingSttProvider = {
  info: ProviderInfo
  capabilities: ProviderCapabilities
  /** Render-prop wrapper that any consumer of `useSession` must be nested under. */
  Wrapper: (props: { children: ReactNode }) => ReactNode
  /** Hook that opens / drives a streaming session. Must be called inside `Wrapper`. */
  useSession: (opts: StreamingStartOpts) => StreamingSession
  /** Default model id used when the user hasn't picked one. */
  defaultModel: string
  /** Optional list of selectable models. Static for most providers. */
  availableModels?: { id: string; label: string }[]
  /** Optional dynamic model fetch. Returns undefined if the provider only has static models. */
  listModels?: () => Promise<{ id: string; label: string }[]>
}

export type AsyncTranscriptionHooks = {
  onJobCreated?: (jobId: string) => void
  /** Fired when the provider uploads a temporary file (e.g. Soniox `/files`) that must be deleted on cancel. */
  onUploadedFileCreated?: (fileId: string) => void
}

export type AsyncTranscriptionProvider = {
  info: ProviderInfo
  capabilities: ProviderCapabilities
  defaultModel: string
  availableModels?: { id: string; label: string }[]

  transcribeFile: (
    file: File,
    opts: StartOptions,
    signal: AbortSignal,
    hooks?: AsyncTranscriptionHooks
  ) => Promise<{ result: TranscriptResult; audioUrl?: string; jobId?: string; uploadedFileId?: string }>

  transcribeUrl: (
    url: string,
    opts: StartOptions,
    signal: AbortSignal,
    hooks?: AsyncTranscriptionHooks
  ) => Promise<{ result: TranscriptResult; jobId?: string }>

  listJobs: () => Promise<Transcription[]>
  getTranscript: (jobId: string) => Promise<TranscriptResult>
  deleteJob: (jobId: string) => Promise<void>
  /** Fire-and-forget cleanup (best-effort, doesn't await or throw). */
  fireDeleteJob?: (jobId: string) => void
  /** Fire-and-forget delete of a provider-uploaded temp file (best-effort). */
  fireDeleteUploadedFile?: (fileId: string) => void

  /** Optional dynamic model fetch. Returns undefined if the provider only has static models. */
  listModels?: () => Promise<{ id: string; label: string }[]>
}
