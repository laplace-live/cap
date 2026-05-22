# Multi-Provider STT — Phase 1: Abstraction Landing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor Soniox into a provider adapter behind a new `src/providers/` abstraction, with zero user-visible change. After this lands, Phase 2 (OpenAI Whisper) can be added by writing a single adapter file.

**Architecture:** Two parallel interfaces — `StreamingSttProvider` (live captions) and `AsyncTranscriptionProvider` (file/URL transcription) — implemented per vendor under `src/providers/<id>/`. A registry maps active-provider IDs (stored in settings) to implementations. Hooks (`useSpeechToText`, `useAsyncTranscription`, `useTranscriptionList`, `useModels`) keep their public API but delegate to the active provider via the registry. Capability descriptors drive UI behaviour (disabled toggles with tooltips). The Soniox adapter wraps `@soniox/react`'s `useRecording` hook + REST helpers as the sole Phase 1 implementation.

**Tech Stack:** React 19, TypeScript 5.9, Zustand 5 (`persist` middleware), TanStack Router, SWR 2, `@soniox/react`/`@soniox/client` 2.1, Vite 8, Bun 1.3, ESLint 9 + Biome 2.

**Verification approach:** This repo has **no test framework**. Each task verifies via:
- `bun run build` (runs `tsc -b --noEmit && vite build`)
- `bun run lint` (ESLint)
- `bun run lint:biome` (Biome)
- Manual smoke test in `bun dev` (port 5001) at the end

The brainstormed spec lives at [docs/superpowers/specs/2026-05-22-multi-provider-stt-design.md](../specs/2026-05-22-multi-provider-stt-design.md).

---

## File Structure

**New files (Phase 1):**

| Path | Responsibility |
|---|---|
| `src/providers/types.ts` | All shared types — `TranscriptToken`, `TranscriptResult`, `Transcription`, `StartOptions`, `ProviderCapabilities`, `ProviderInfo`, `StreamingStartOpts`, `StreamingSession`, `StreamingSttProvider`, `AsyncTranscriptionProvider`, `TranscriptionState`, `CaptionDisplay` |
| `src/providers/registry.ts` | `STREAMING_PROVIDERS`, `ASYNC_PROVIDERS` maps; `useActiveStreamingProvider()`, `useActiveAsyncProvider()` hooks; `ActiveStreamingProviderWrapper` component |
| `src/providers/soniox/info.ts` | `SONIOX_INFO: ProviderInfo`, `SONIOX_CAPABILITIES: ProviderCapabilities` |
| `src/providers/soniox/async.ts` | `sonioxAsyncProvider: AsyncTranscriptionProvider` — wraps the existing REST flow |
| `src/providers/soniox/streaming.tsx` | `sonioxStreamingProvider: StreamingSttProvider` — wraps `@soniox/react`'s `useRecording`; exports `SonioxStreamingWrapper` (the `SonioxProvider` config wrapper). Uses `.tsx` because it returns JSX. |
| `src/providers/soniox/index.ts` | Barrel that re-exports the three above |

**Modified files (Phase 1):**

| Path | Change |
|---|---|
| `src/stores/useSettings.ts` | Add `activeSttProviderId`, `activeAsyncProviderId`, `providers` map; bump persisted version to 2 with migration that moves `sonioxApiKey`/`sonioxSttModel`/`sonioxAsyncModel` into `providers.soniox.*`; remove the old top-level keys |
| `src/hooks/useAsyncTranscription.ts` | Delegate to active async provider; re-export types from `@/providers/types`; keep chunking pipeline; standalone helpers (`listTranscriptions`, `getTranscriptById`, `deleteTranscriptionById`) become thin wrappers around the registry |
| `src/hooks/useSpeechToText.ts` | Delegate to active streaming provider via registry; re-export `TranscriptionState`, `CaptionDisplay` |
| `src/hooks/useTranscriptionList.ts` | Use active async provider for list |
| `src/hooks/useModels.ts` | Stays as-is (generic OpenAI-compat models endpoint) — STT consumers stop calling it for Soniox models; use `provider.listModels()` instead |
| `src/components/speech-to-text.tsx` | Replace `<SonioxProvider>` with `<ActiveStreamingProviderWrapper>`; replace `ModelSelector` with a small inline selector wired to the active provider |
| `src/components/generate-subtitles.tsx` | Same — inline model selector wired to the active async provider |
| `src/components/transcription-list.tsx` | Read API key from active async provider config; call `provider.getTranscript()` / `provider.deleteJob()` |
| `src/components/general-settings.tsx` | Add provider dropdowns (only Soniox available in Phase 1, so they read like read-only labels); render Soniox API key field from the providers map |
| `src/lib/chunk-transcription.ts` | Keep — driven by `provider.capabilities.maxDurationSec` from caller |
| `src/lib/const.ts` | Keep `SONIOX_*` constants; they become Soniox-adapter implementation detail |

---

## Task 1: Provider types & interfaces

**Files:**
- Create: `src/providers/types.ts`

- [ ] **Step 1.1: Create `src/providers/types.ts` with the full set of shared types**

```ts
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
  onReconnecting?: (event: { attempt: number; max_attempts: number }) => void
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
}

export type AsyncTranscriptionProvider = {
  info: ProviderInfo
  capabilities: ProviderCapabilities
  defaultModel: string
  availableModels?: { id: string; label: string }[]

  transcribeFile: (
    file: File,
    opts: StartOptions,
    signal: AbortSignal
  ) => Promise<{ result: TranscriptResult; audioUrl?: string; jobId?: string }>

  transcribeUrl: (
    url: string,
    opts: StartOptions,
    signal: AbortSignal
  ) => Promise<{ result: TranscriptResult; jobId?: string }>

  listJobs: () => Promise<Transcription[]>
  getTranscript: (jobId: string) => Promise<TranscriptResult>
  deleteJob: (jobId: string) => Promise<void>
  /** Fire-and-forget cleanup (best-effort, doesn't await or throw). */
  fireDeleteJob?: (jobId: string) => void

  /** Optional dynamic model fetch. Returns undefined if the provider only has static models. */
  listModels?: () => Promise<{ id: string; label: string }[]>
}
```

- [ ] **Step 1.2: Verify TypeScript compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: build succeeds. (The new file has no consumers yet, so the only check is that the file itself type-checks.)

- [ ] **Step 1.3: Commit**

```bash
cd /Users/laplace-anon/Git/laplace-cap
git add src/providers/types.ts
git commit -m "feat(stt): add shared provider type definitions

First step of the multi-provider STT abstraction (Phase 1). No consumers yet."
```

---

## Task 2: Soniox info & capabilities

**Files:**
- Create: `src/providers/soniox/info.ts`

- [ ] **Step 2.1: Create `src/providers/soniox/info.ts`**

```ts
// src/providers/soniox/info.ts
import type { ProviderCapabilities, ProviderInfo } from '../types'

export const SONIOX_INFO: ProviderInfo = {
  id: 'soniox',
  label: 'Soniox',
  needsApiKey: true,
  configFields: [
    {
      key: 'apiKey',
      label: 'Soniox API Key',
      type: 'apiKey',
      placeholder: 'Enter your Soniox API key',
      description: 'Get one from https://console.soniox.com',
    },
  ],
}

export const SONIOX_STREAMING_CAPABILITIES: ProviderCapabilities = {
  translation: true,
  diarization: false, // Streaming Soniox doesn't expose diarization the same way as async
  languageHints: true,
  languageId: true,
  context: true,
  endpointDetection: true,
  serverHistory: false, // streaming has no concept of history
}

export const SONIOX_ASYNC_CAPABILITIES: ProviderCapabilities = {
  translation: false, // not exposed in async flow currently
  diarization: true,
  languageHints: true,
  languageId: true,
  context: true,
  endpointDetection: false,
  serverHistory: true,
  maxDurationSec: 5 * 60 * 60, // 5 hour limit
}
```

- [ ] **Step 2.2: Verify TypeScript compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: build succeeds.

- [ ] **Step 2.3: Commit**

```bash
git add src/providers/soniox/info.ts
git commit -m "feat(stt): add Soniox provider info and capabilities"
```

---

## Task 3: Reshape settings store with v2 migration

This is the highest-risk task because it touches persisted user state. The migration must be idempotent and must default `activeSttProviderId`/`activeAsyncProviderId` to `'soniox'` so existing users see no behaviour change.

**Files:**
- Modify: `src/stores/useSettings.ts`

- [ ] **Step 3.1: Add provider config map types alongside existing state**

Open [src/stores/useSettings.ts](../../../src/stores/useSettings.ts).

After the existing `LoginSyncTokenItem` interface (around line 30) and before `DEFAULT_SYSTEM_PROMPT`, add:

```ts
export type ProviderConfig = {
  apiKey?: string
  sttModel?: string
  asyncModel?: string
  baseUrl?: string
  model?: string
}

export type ProviderId =
  | 'soniox'
  // Phase 2+ providers (registered later but reserved in the type so callers can be exhaustive):
  | 'whisper-openai'
  | 'whisper-groq'
  | 'deepgram'
  | 'assemblyai'
  | 'local-whisper'
```

- [ ] **Step 3.2: Replace the Soniox keys in `CaptionSettingsState` with the providers map**

In the same file, find these lines (currently around line 63-68):

```ts
  sonioxApiKey: string
  setSonioxApiKey: (key: string) => void
  sonioxSttModel: string
  setSonioxSttModel: (model: string) => void
  sonioxAsyncModel: string
  setSonioxAsyncModel: (model: string) => void
```

Replace with:

```ts
  activeSttProviderId: ProviderId
  setActiveSttProviderId: (id: ProviderId) => void
  activeAsyncProviderId: ProviderId
  setActiveAsyncProviderId: (id: ProviderId) => void
  providers: Record<ProviderId, ProviderConfig>
  setProviderConfig: (id: ProviderId, patch: Partial<ProviderConfig>) => void
```

- [ ] **Step 3.3: Replace the matching default values**

In the same file, find the initial state inside `create<CaptionSettingsState>()(persist(set => ({` — specifically lines ~180-185:

```ts
      sonioxApiKey: '',
      setSonioxApiKey: key => set({ sonioxApiKey: key }),
      sonioxSttModel: SONIOX_DEFAULT_STT_MODEL,
      setSonioxSttModel: model => set({ sonioxSttModel: model }),
      sonioxAsyncModel: SONIOX_DEFAULT_ASYNC_MODEL,
      setSonioxAsyncModel: model => set({ sonioxAsyncModel: model }),
```

Replace with:

```ts
      activeSttProviderId: 'soniox',
      setActiveSttProviderId: id => set({ activeSttProviderId: id }),
      activeAsyncProviderId: 'soniox',
      setActiveAsyncProviderId: id => set({ activeAsyncProviderId: id }),
      providers: {
        soniox: { apiKey: '', sttModel: SONIOX_DEFAULT_STT_MODEL, asyncModel: SONIOX_DEFAULT_ASYNC_MODEL },
        'whisper-openai': { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' },
        'whisper-groq': { apiKey: '', baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3' },
        deepgram: { apiKey: '' },
        assemblyai: { apiKey: '' },
        'local-whisper': { model: 'base' },
      },
      setProviderConfig: (id, patch) =>
        set(state => ({
          providers: { ...state.providers, [id]: { ...state.providers[id], ...patch } },
        })),
```

- [ ] **Step 3.4: Bump the persisted version and update the migration**

In the same file, find the `persist` options block at the bottom (around lines 289-302):

```ts
    {
      name: 'caption-settings',
      version: 1,
      migrate: (persistedState, version) => {
        const state = persistedState as Record<string, unknown>
        if (version === 0) {
          const prompt = state.aiChatterSystemPrompt || DEFAULT_SYSTEM_PROMPT
          state.aiChatterPromptPresets = [{ id: 'default', title: 'Default', content: prompt }]
          state.aiChatterActivePresetId = 'default'
        }
        return state as CaptionSettingsState
      },
    }
```

Replace with:

```ts
    {
      name: 'caption-settings',
      version: 2,
      migrate: (persistedState, version) => {
        const state = persistedState as Record<string, unknown>

        if (version === 0) {
          const prompt = state.aiChatterSystemPrompt || DEFAULT_SYSTEM_PROMPT
          state.aiChatterPromptPresets = [{ id: 'default', title: 'Default', content: prompt }]
          state.aiChatterActivePresetId = 'default'
        }

        if (version < 2) {
          const existingSonioxKey = (state.sonioxApiKey as string | undefined) ?? ''
          const existingSonioxSttModel = (state.sonioxSttModel as string | undefined) ?? SONIOX_DEFAULT_STT_MODEL
          const existingSonioxAsyncModel = (state.sonioxAsyncModel as string | undefined) ?? SONIOX_DEFAULT_ASYNC_MODEL

          state.activeSttProviderId = 'soniox'
          state.activeAsyncProviderId = 'soniox'
          state.providers = {
            soniox: {
              apiKey: existingSonioxKey,
              sttModel: existingSonioxSttModel,
              asyncModel: existingSonioxAsyncModel,
            },
            'whisper-openai': { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' },
            'whisper-groq': { apiKey: '', baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3' },
            deepgram: { apiKey: '' },
            assemblyai: { apiKey: '' },
            'local-whisper': { model: 'base' },
          }
          delete state.sonioxApiKey
          delete state.sonioxSttModel
          delete state.sonioxAsyncModel
        }

        return state as CaptionSettingsState
      },
    }
```

- [ ] **Step 3.5: Verify the store still compiles in isolation**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: **build fails** — many components still reference the removed `sonioxApiKey` / `setSonioxApiKey` / `sonioxSttModel` / `sonioxAsyncModel` keys. That's expected; subsequent tasks fix the call sites. Verify the errors only mention those four identifiers and **no other settings keys**.

If the error list mentions any unrelated identifier, stop and inspect — the rename pass dropped or renamed something it shouldn't have.

- [ ] **Step 3.6: Commit (broken build is intentional at this checkpoint)**

```bash
git add src/stores/useSettings.ts
git commit -m "feat(stt): reshape settings store for multi-provider, add v2 migration

Build is intentionally broken on this commit — call sites are migrated in
the next tasks."
```

---

## Task 4: Migrate Soniox async REST into a provider adapter

This extracts the standalone helpers and the inner pipeline from [useAsyncTranscription.ts](../../../src/hooks/useAsyncTranscription.ts) into a provider object. The hook itself will be updated in Task 7 to delegate.

**Files:**
- Create: `src/providers/soniox/async.ts`

- [ ] **Step 4.1: Create `src/providers/soniox/async.ts`**

```ts
// src/providers/soniox/async.ts
// Soniox REST async transcription adapter.
// Migrated from useAsyncTranscription.ts standalone helpers + inner pipeline.

import { SONIOX_API_BASE, SONIOX_DEFAULT_ASYNC_MODEL } from '@/lib/const'
import { uploadToS3 } from '@/lib/s3'

import { isS3Configured, useSettings } from '@/stores/useSettings'

import type {
  AsyncTranscriptionProvider,
  StartOptions,
  Transcription,
  TranscriptResult,
} from '../types'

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
): Promise<{ jobId: string; audioUrl?: string; fileId?: string }> {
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
  const job = (await createRes.json()) as { id: string }
  return { jobId: job.id, audioUrl, fileId }
}

async function pollUntilDone(jobId: string, apiKey: string, signal: AbortSignal): Promise<void> {
  const headers = authHeaders(apiKey)
  let status = 'queued'
  let errorMessage: string | undefined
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

  async transcribeFile(file, opts, signal) {
    const apiKey = getApiKey()
    if (!apiKey) throw new Error('Please enter your Soniox API key first.')
    const { jobId, audioUrl } = await uploadAndCreate(file, opts, signal, apiKey)
    await pollUntilDone(jobId, apiKey, signal)
    const result = await fetchTranscript(jobId, apiKey, signal)
    return { result, audioUrl, jobId }
  },

  async transcribeUrl(url, opts, signal) {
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
    const job = (await createRes.json()) as { id: string }
    await pollUntilDone(job.id, apiKey, signal)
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

  async listModels() {
    const apiKey = getApiKey()
    if (!apiKey) return []
    const res = await fetch(`${SONIOX_API_BASE}/models`, { headers: authHeaders(apiKey) })
    if (!res.ok) return []
    const data = (await res.json()) as { models?: Array<{ id: string }> }
    return (data.models ?? []).map(m => ({ id: m.id, label: m.id })).sort((a, b) => a.id.localeCompare(b.id))
  },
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
```

- [ ] **Step 4.2: Verify the new file compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: still fails on the same call sites flagged in Task 3 (the new file itself should be clean). If `src/providers/soniox/async.ts` is in the error list, fix before moving on.

- [ ] **Step 4.3: Commit**

```bash
git add src/providers/soniox/async.ts
git commit -m "feat(stt): add Soniox async transcription provider adapter"
```

---

## Task 5: Migrate Soniox streaming into a provider adapter

This wraps `@soniox/react` behind the `StreamingSttProvider` interface. The `SonioxProvider` config wrapper component is exposed as the provider's `Wrapper`.

**Files:**
- Create: `src/providers/soniox/streaming.tsx`

- [ ] **Step 5.1: Create `src/providers/soniox/streaming.tsx`** (`.tsx` extension because the file returns JSX)

```tsx
// src/providers/soniox/streaming.tsx
import { MicrophoneSource } from '@soniox/client'
import { SonioxProvider, useRecording } from '@soniox/react'
import { useMemo } from 'react'

import { SONIOX_DEFAULT_STT_MODEL } from '@/lib/const'

import { useSettings } from '@/stores/useSettings'

import type { StreamingSession, StreamingSttProvider, StreamingStartOpts, TranscriptionState } from '../types'

import { SONIOX_INFO, SONIOX_STREAMING_CAPABILITIES } from './info'

const MAX_RECONNECT_ATTEMPTS = 10
const RECONNECT_BASE_DELAY_MS = 1000

// Stable reference so SonioxProvider doesn't re-initialize on every render.
const getConfig = async () => ({ api_key: useSettings.getState().providers.soniox?.apiKey ?? '' })

function SonioxStreamingWrapper({ children }: { children: React.ReactNode }) {
  return <SonioxProvider config={getConfig}>{children}</SonioxProvider>
}

function mapRecordingState(state: string): TranscriptionState {
  switch (state) {
    case 'recording':
    case 'paused':
      return 'recording'
    case 'starting':
    case 'connecting':
    case 'reconnecting':
      return 'starting'
    case 'stopping':
      return 'stopping'
    default:
      return 'idle'
  }
}

function useSonioxSession(opts: StreamingStartOpts): StreamingSession {
  // Build a custom MicrophoneSource only when the user picks a specific input.
  // Empty deviceId means "system default" — let the SDK create its own source.
  // We use `exact` (not `ideal`) because Chrome silently substitutes the system
  // default device when `deviceId: { ideal }` is set, ignoring the requested id.
  const audioSource = useMemo(() => {
    if (!opts.micDeviceId) return undefined
    return new MicrophoneSource({
      constraints: {
        deviceId: { exact: opts.micDeviceId },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
        sampleRate: 44100,
      },
    })
  }, [opts.micDeviceId])

  const recording = useRecording({
    model: opts.model || SONIOX_DEFAULT_STT_MODEL,
    ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
    ...(opts.context && { context: opts.context }),
    ...(audioSource && { source: audioSource }),
    enable_language_identification: true,
    enable_endpoint_detection: true,
    ...(opts.translationEnabled &&
      opts.targetLanguage && {
        translation: { type: 'one_way' as const, target_language: opts.targetLanguage },
      }),
    auto_reconnect: true,
    max_reconnect_attempts: MAX_RECONNECT_ATTEMPTS,
    reconnect_base_delay_ms: RECONNECT_BASE_DELAY_MS,
    onConnected: () => opts.onConnected?.(),
    onReconnecting: event => opts.onReconnecting?.({ attempt: event.attempt, max_attempts: event.max_attempts }),
    onResult: result => opts.onResult({ tokens: result.tokens }),
    onEndpoint: () => opts.onEndpoint?.(),
    onError: err => opts.onError?.({ message: err.message }),
  })

  return {
    state: mapRecordingState(recording.state),
    start: () => recording.start(),
    stop: () => recording.stop(),
    cancel: () => recording.cancel(),
  }
}

export const sonioxStreamingProvider: StreamingSttProvider = {
  info: SONIOX_INFO,
  capabilities: SONIOX_STREAMING_CAPABILITIES,
  defaultModel: SONIOX_DEFAULT_STT_MODEL,
  Wrapper: SonioxStreamingWrapper,
  useSession: useSonioxSession,
}
```

- [ ] **Step 5.2: Create the barrel `src/providers/soniox/index.ts`**

```ts
// src/providers/soniox/index.ts
export { sonioxAsyncProvider } from './async'
export { sonioxStreamingProvider } from './streaming'
export { SONIOX_ASYNC_CAPABILITIES, SONIOX_INFO, SONIOX_STREAMING_CAPABILITIES } from './info'
```

- [ ] **Step 5.3: Verify the streaming adapter compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: same errors as before; the new files should not appear in the error list.

- [ ] **Step 5.4: Commit**

```bash
git add src/providers/soniox/streaming.tsx src/providers/soniox/index.ts
git commit -m "feat(stt): add Soniox streaming provider adapter"
```

---

## Task 6: Provider registry

**Files:**
- Create: `src/providers/registry.tsx`

- [ ] **Step 6.1: Create `src/providers/registry.tsx`**

```tsx
// src/providers/registry.tsx
// Central registry that maps the active provider id (from settings) to
// the corresponding adapter. Hooks below subscribe to settings so swapping
// the active provider in the store triggers a re-render through React.

import type { ReactNode } from 'react'

import { useSettings } from '@/stores/useSettings'
import type { ProviderId } from '@/stores/useSettings'

import { sonioxAsyncProvider, sonioxStreamingProvider } from './soniox'
import type { AsyncTranscriptionProvider, StreamingSttProvider } from './types'

// ---------------------------------------------------------------------------
// Provider maps — Phase 1: Soniox only.
// Phase 2+ adds entries here without touching anything else.
// ---------------------------------------------------------------------------

export const STREAMING_PROVIDERS: Partial<Record<ProviderId, StreamingSttProvider>> = {
  soniox: sonioxStreamingProvider,
}

export const ASYNC_PROVIDERS: Partial<Record<ProviderId, AsyncTranscriptionProvider>> = {
  soniox: sonioxAsyncProvider,
}

export function getStreamingProvider(id: ProviderId): StreamingSttProvider {
  const p = STREAMING_PROVIDERS[id]
  if (!p) throw new Error(`No streaming provider registered for id "${id}"`)
  return p
}

export function getAsyncProvider(id: ProviderId): AsyncTranscriptionProvider {
  const p = ASYNC_PROVIDERS[id]
  if (!p) throw new Error(`No async provider registered for id "${id}"`)
  return p
}

// ---------------------------------------------------------------------------
// React hooks
// ---------------------------------------------------------------------------

export function useActiveStreamingProvider(): StreamingSttProvider {
  const id = useSettings(s => s.activeSttProviderId)
  return getStreamingProvider(id)
}

export function useActiveAsyncProvider(): AsyncTranscriptionProvider {
  const id = useSettings(s => s.activeAsyncProviderId)
  return getAsyncProvider(id)
}

// ---------------------------------------------------------------------------
// Wrapper component — renders the active streaming provider's required
// React context (e.g. <SonioxProvider>). Used at the top of SpeechToText.
// ---------------------------------------------------------------------------

export function ActiveStreamingProviderWrapper({ children }: { children: ReactNode }) {
  const provider = useActiveStreamingProvider()
  const Wrapper = provider.Wrapper
  return <Wrapper>{children}</Wrapper>
}

/** Lists of registered providers, for use in settings dropdowns. */
export function listStreamingProviders(): StreamingSttProvider[] {
  return Object.values(STREAMING_PROVIDERS).filter((p): p is StreamingSttProvider => !!p)
}

export function listAsyncProviders(): AsyncTranscriptionProvider[] {
  return Object.values(ASYNC_PROVIDERS).filter((p): p is AsyncTranscriptionProvider => !!p)
}
```

- [ ] **Step 6.2: Verify the registry compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: same call-site errors as before; registry itself should be clean.

- [ ] **Step 6.3: Commit**

```bash
git add src/providers/registry.tsx
git commit -m "feat(stt): add provider registry with active-provider hooks"
```

---

## Task 7: Rewire `useAsyncTranscription` to delegate to the active provider

The chunking pipeline stays in the hook (the spec is explicit about this); the per-chunk transcribe call routes through the provider. Standalone helpers (`listTranscriptions`, `getTranscriptById`, `deleteTranscriptionById`) become thin re-exports for backwards-compatible imports.

**Files:**
- Modify: `src/hooks/useAsyncTranscription.ts`

- [ ] **Step 7.1: Rewrite the hook file**

Replace the entire contents of [src/hooks/useAsyncTranscription.ts](../../../src/hooks/useAsyncTranscription.ts) with:

```ts
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  CHUNK_DURATION_SEC,
  type ChunkResult,
  computeChunkRanges,
  extractAudioChunk,
  mergeChunkedResults,
} from '@/lib/chunk-transcription'
import { getMediaDuration, isMp4Like } from '@/lib/media-duration'

import { useSettings } from '@/stores/useSettings'

import { fireDeleteSonioxFile } from '@/providers/soniox/async'
import { getAsyncProvider, useActiveAsyncProvider } from '@/providers/registry'
import type {
  AsyncTranscriptionProvider,
  StartOptions,
  Transcription,
  TranscriptResult,
} from '@/providers/types'

// Re-exports — keep existing callers working without import churn.
export type { StartOptions, Transcription, TranscriptResult } from '@/providers/types'
export type { TranscriptToken, TranscriptionContext, TranscriptionStatus } from '@/providers/types'

// SRT helpers — kept in this file for now (see Task 12 for note on extracting).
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
    for (const fid of fileIds) fireDeleteSonioxFile(fid)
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

        if (needsChunking && !canChunk && exceedsHardLimit) {
          throw new Error(
            `This file is ${formatHours(durationSec!)} long, which exceeds the ${(maxDuration! / 3600).toFixed(1)}-hour ${provider.info.label} limit. ` +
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
            const { result, audioUrl: url, jobId } = await provider.transcribeFile(chunkFile, opts, signal)
            if (jobId) transcriptionIdsRef.current.push(jobId)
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
          const { result, audioUrl: url, jobId } = await provider.transcribeFile(file, opts, signal)
          if (jobId) {
            transcriptionIdsRef.current.push(jobId)
            setJobCreatedCount(c => c + 1)
          }
          setStep('transcribing')
          setProgress('Transcribing audio…')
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

        const { result, jobId } = await provider.transcribeUrl(url, opts, signal)
        if (jobId) setJobCreatedCount(c => c + 1)
        setProgress('Transcribing audio…')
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

// Re-export for callers using the provider directly.
export { useActiveAsyncProvider }
export type { AsyncTranscriptionProvider }
```

- [ ] **Step 7.2: Extract the SRT helper to its own file**

The rewrite above imports `tokensToSRT` from `@/lib/transcript-srt`. Create that file by moving the SRT block currently in [useAsyncTranscription.ts:122-207](../../../src/hooks/useAsyncTranscription.ts#L122-L207).

Create `src/lib/transcript-srt.ts`:

```ts
// src/lib/transcript-srt.ts
// SRT rendering helpers — provider-agnostic.

import type { TranscriptToken } from '@/providers/types'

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
```

- [ ] **Step 7.3: Audit external callers of the changed helpers**

Run: `cd /Users/laplace-anon/Git/laplace-cap && grep -rn -E 'tokensToSRT|listTranscriptions|getTranscriptById|deleteTranscriptionById' src/`

Expected callers:
- `tokensToSRT` — kept re-exported via the new `src/lib/transcript-srt.ts` indirection in Step 7.2. Existing imports of `tokensToSRT` from `@/hooks/useAsyncTranscription` keep working.
- `listTranscriptions` — used by `useTranscriptionList.ts` (will be rewritten in Task 9, so the call site goes away).
- `getTranscriptById` and `deleteTranscriptionById` — used by `transcription-list.tsx` (will be rewritten in Task 10).

**Signature change:** the three async helpers used to take `(apiKey, …)`; they now take `(…)` only (the key is read from the store internally). The callers above will be updated in their respective tasks. If `grep` shows any **other** callers, flag them and update those imports too in the next applicable task.

- [ ] **Step 7.4: Verify the hook compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: errors now move to the component layer (transcription-list, speech-to-text, generate-subtitles, general-settings) — the hook itself should be clean.

- [ ] **Step 7.5: Commit**

```bash
git add src/hooks/useAsyncTranscription.ts src/lib/transcript-srt.ts
git commit -m "feat(stt): rewire useAsyncTranscription to delegate to active provider"
```

---

## Task 8: Rewire `useSpeechToText` to delegate to the active streaming provider

**Files:**
- Modify: `src/hooks/useSpeechToText.ts`

- [ ] **Step 8.1: Rewrite the hook to call the provider's `useSession`**

Replace the entire contents of [src/hooks/useSpeechToText.ts](../../../src/hooks/useSpeechToText.ts) with:

```ts
'use client'

import { useEffect, useMemo, useState } from 'react'

import { useActiveStreamingProvider } from '@/providers/registry'
import type { CaptionDisplay, TranscriptionState } from '@/providers/types'

import { useSettings } from '@/stores/useSettings'
import { useTranscript } from '@/stores/useTranscript'

import { buildTranscriptionContext } from '@/components/context-settings'

// Re-exports for component-layer consumers.
export type { CaptionDisplay, TranscriptionState } from '@/providers/types'

// ---------------------------------------------------------------------------
// Caption presentation types and helpers (unchanged behaviour)
// ---------------------------------------------------------------------------

type CaptionSegment = { text: string; timestamp: number }
type CaptionData = { segments: CaptionSegment[]; pendingText: string; language?: string }
type CaptionState = { original: CaptionData; translation: CaptionData }

const SEGMENT_TIMEOUT_MS = 4000
const MAX_SEGMENTS = 2

export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'zh', name: 'Chinese' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'ar', name: 'Arabic' },
  { code: 'ru', name: 'Russian' },
  { code: 'hi', name: 'Hindi' },
] as const

const EMPTY_CAPTION: CaptionData = { segments: [], pendingText: '' }
const EMPTY_CAPTIONS: CaptionState = { original: { ...EMPTY_CAPTION }, translation: { ...EMPTY_CAPTION } }

function buildCaptionDisplay(caption: CaptionData): CaptionDisplay | null {
  const finalizedText = caption.segments.map(s => s.text).join('')
  const { pendingText } = caption
  if (!finalizedText && !pendingText) return null
  return { finalizedText, pendingText, language: caption.language }
}

function getEarliestSegmentTimestamp(captions: CaptionState): number | null {
  let earliest: number | null = null
  for (const caption of [captions.original, captions.translation]) {
    for (const seg of caption.segments) {
      if (earliest === null || seg.timestamp < earliest) earliest = seg.timestamp
    }
  }
  return earliest
}

function cleanupExpiredCaption(caption: CaptionData, currentTime: number): CaptionData | null {
  const validSegments = caption.segments.filter(seg => currentTime - seg.timestamp < SEGMENT_TIMEOUT_MS)
  if (validSegments.length !== caption.segments.length) return { ...caption, segments: validSegments }
  return null
}

function updateCaption(
  existing: CaptionData,
  finalText: string,
  pendingText: string,
  language: string | undefined,
  timestamp: number
): CaptionData {
  const segments = [...existing.segments]
  if (finalText) {
    segments.push({ text: finalText, timestamp })
    while (segments.length > MAX_SEGMENTS) segments.shift()
  }
  return { segments, pendingText, language: language || existing.language }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useSpeechToText() {
  const provider = useActiveStreamingProvider()
  const [captions, setCaptions] = useState<CaptionState>(EMPTY_CAPTIONS)
  const [error, setError] = useState<string | null>(null)
  const {
    translationEnabled,
    setTranslationEnabled,
    targetLanguage,
    setTargetLanguage,
    sttLanguageHints,
    sttContextDomain,
    sttContextTopic,
    sttContextTerms,
    sttContextText,
    sttMicDeviceId,
    activeSttProviderId,
    providers,
  } = useSettings()

  const sttContext = buildTranscriptionContext({
    domain: sttContextDomain,
    topic: sttContextTopic,
    terms: sttContextTerms,
    text: sttContextText,
  })

  const model = providers[activeSttProviderId]?.sttModel || provider.defaultModel

  // Provider capability gates — pass features only if the provider supports them.
  const caps = provider.capabilities
  const effectiveTranslation = translationEnabled && caps.translation

  const session = provider.useSession({
    model,
    ...(caps.languageHints && sttLanguageHints.length > 0 && { languageHints: sttLanguageHints }),
    ...(caps.context && sttContext && { context: sttContext }),
    ...(caps.translation && {
      translationEnabled: effectiveTranslation,
      targetLanguage,
    }),
    micDeviceId: sttMicDeviceId || undefined,
    onConnected: () => setError(null),
    onReconnecting: event => {
      setError(`Connection interrupted, reconnecting (${event.attempt}/${event.max_attempts})…`)
    },
    onResult: result => {
      const timestamp = Date.now()
      let originalFinal = ''
      let originalPending = ''
      let originalLang: string | undefined
      let translationFinal = ''
      let translationPending = ''
      let translationLang: string | undefined

      for (const token of result.tokens) {
        const text = token.text.trim()
        if (text === '<end>' || text === '<eos>' || text.startsWith('<')) continue

        const isTranslation = token.translation_status === 'translation'

        if (isTranslation) {
          if (token.is_final) translationFinal += token.text
          else translationPending += token.text
          if (token.language) translationLang = token.language
        } else {
          if (token.is_final) originalFinal += token.text
          else originalPending += token.text
          if (token.language) originalLang = token.language
        }
      }

      setCaptions(prev => {
        const newOriginal =
          originalFinal || originalPending
            ? updateCaption(prev.original, originalFinal, originalPending, originalLang, timestamp)
            : prev.original
        const newTranslation =
          translationFinal || translationPending
            ? updateCaption(prev.translation, translationFinal, translationPending, translationLang, timestamp)
            : prev.translation
        return { original: newOriginal, translation: newTranslation }
      })

      if (originalFinal) useTranscript.getState().appendToBuffer(originalFinal)
    },
    onEndpoint: () => useTranscript.getState().markEndpoint(),
    onError: err => setError(err.message),
  })

  const state: TranscriptionState = useMemo(() => session.state, [session.state])

  const handleStart = () => {
    setError(null)
    setCaptions(EMPTY_CAPTIONS)
    session.start()
  }

  const handleStop = () => {
    void session.stop()
  }

  const handleCancel = () => {
    session.cancel()
  }

  useEffect(() => {
    const earliest = getEarliestSegmentTimestamp(captions)
    if (earliest === null) return

    const expiresAt = earliest + SEGMENT_TIMEOUT_MS
    const delay = Math.max(0, expiresAt - Date.now())

    const timer = setTimeout(() => {
      const currentTime = Date.now()
      setCaptions(prev => {
        const newOriginal = cleanupExpiredCaption(prev.original, currentTime)
        const newTranslation = cleanupExpiredCaption(prev.translation, currentTime)
        return newOriginal || newTranslation
          ? { original: newOriginal || prev.original, translation: newTranslation || prev.translation }
          : prev
      })
    }, delay)

    return () => clearTimeout(timer)
  }, [captions])

  const originalCaption = useMemo(() => buildCaptionDisplay(captions.original), [captions.original])
  const translationCaption = useMemo(() => buildCaptionDisplay(captions.translation), [captions.translation])

  return {
    state,
    error,
    originalCaption,
    translationCaption,
    translationEnabled,
    setTranslationEnabled,
    targetLanguage,
    setTargetLanguage,
    handleStart,
    handleStop,
    handleCancel,
    /** Exposed for the UI to decide which controls to disable. */
    capabilities: caps,
  }
}
```

- [ ] **Step 8.2: Verify the streaming hook compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: remaining errors are in component-layer files. The hook should be clean.

- [ ] **Step 8.3: Commit**

```bash
git add src/hooks/useSpeechToText.ts
git commit -m "feat(stt): rewire useSpeechToText to delegate to active streaming provider"
```

---

## Task 9: Rewire `useTranscriptionList`

**Files:**
- Modify: `src/hooks/useTranscriptionList.ts`

- [ ] **Step 9.1: Rewrite to use the active async provider**

Replace the entire contents of [src/hooks/useTranscriptionList.ts](../../../src/hooks/useTranscriptionList.ts) with:

```ts
'use client'

import useSWR from 'swr'

import { useActiveAsyncProvider } from '@/providers/registry'

import { useSettings } from '@/stores/useSettings'

const SWR_KEY_PREFIX = 'transcriptions:'

export function useTranscriptionList() {
  const provider = useActiveAsyncProvider()
  const activeId = useSettings(s => s.activeAsyncProviderId)
  const apiKey = useSettings(s => s.providers[s.activeAsyncProviderId]?.apiKey ?? '')

  // Only fetch when the active provider needs (and has) credentials.
  const enabled = !provider.info.needsApiKey || !!apiKey

  const { data, error, isLoading, isValidating, mutate } = useSWR(
    enabled ? [SWR_KEY_PREFIX + activeId, apiKey] : null,
    () => provider.listJobs()
  )

  return {
    transcriptions: data ?? [],
    isLoading,
    isValidating,
    error: error as Error | undefined,
    mutate,
  }
}
```

- [ ] **Step 9.2: Verify the hook compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: errors now only in component-layer files.

- [ ] **Step 9.3: Commit**

```bash
git add src/hooks/useTranscriptionList.ts
git commit -m "feat(stt): rewire useTranscriptionList to active async provider"
```

---

## Task 10: Update `transcription-list.tsx` to use the active async provider

**Files:**
- Modify: `src/components/transcription-list.tsx`

- [ ] **Step 10.1: Replace direct `sonioxApiKey` reads with provider lookups**

Open [src/components/transcription-list.tsx](../../../src/components/transcription-list.tsx).

Find these imports at the top of the file (around lines 22-25):

```ts
import { useSettings } from '@/stores/useSettings'

import { deleteTranscriptionById, getTranscriptById } from '@/hooks/useAsyncTranscription'
import { useTranscriptionList } from '@/hooks/useTranscriptionList'
```

Replace with:

```ts
import { useActiveAsyncProvider } from '@/providers/registry'

import { useSettings } from '@/stores/useSettings'

import { useTranscriptionList } from '@/hooks/useTranscriptionList'
```

(We drop the standalone helper imports — we'll call the provider directly.)

- [ ] **Step 10.2: Replace the `sonioxApiKey` destructure and gate**

Find (around line 52):

```ts
  const { sonioxApiKey } = useSettings()
```

Replace with:

```ts
  const provider = useActiveAsyncProvider()
  const apiKey = useSettings(s => s.providers[s.activeAsyncProviderId]?.apiKey ?? '')
  const requiresKey = provider.info.needsApiKey
  const isReady = !requiresKey || !!apiKey
```

Find (around line 113):

```ts
  if (!sonioxApiKey) return null
```

Replace with:

```ts
  if (!isReady) return null
```

- [ ] **Step 10.3: Replace the three call sites that used the helpers**

Find (around line 62):

```ts
  const handleViewTranscript = async (t: { id: string; filename: string; audio_url: string | null }) => {
    if (!sonioxApiKey) return
    setViewLoading(t.id)
    try {
      const data = await getTranscriptById(sonioxApiKey, t.id)
```

Replace with:

```ts
  const handleViewTranscript = async (t: { id: string; filename: string; audio_url: string | null }) => {
    if (!isReady) return
    setViewLoading(t.id)
    try {
      const data = await provider.getTranscript(t.id)
```

Find (around line 81):

```ts
  const handleDownloadJson = async (t: { id: string; filename: string }) => {
    if (!sonioxApiKey) return
    setDownloadingId(t.id)
    try {
      const data = await getTranscriptById(sonioxApiKey, t.id)
```

Replace with:

```ts
  const handleDownloadJson = async (t: { id: string; filename: string }) => {
    if (!isReady) return
    setDownloadingId(t.id)
    try {
      const data = await provider.getTranscript(t.id)
```

Find (around line 98):

```ts
  const handleDelete = async () => {
    if (!sonioxApiKey || !deleteConfirmId) return
    const id = deleteConfirmId
    setDeleteConfirmId(null)
    setDeletingId(id)
    try {
      await deleteTranscriptionById(sonioxApiKey, id)
      mutateList()
```

Replace with:

```ts
  const handleDelete = async () => {
    if (!isReady || !deleteConfirmId) return
    const id = deleteConfirmId
    setDeleteConfirmId(null)
    setDeletingId(id)
    try {
      await provider.deleteJob(id)
      mutateList()
```

- [ ] **Step 10.4: Verify the component compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: errors now only in `speech-to-text.tsx`, `generate-subtitles.tsx`, and `general-settings.tsx`. The transcription list should be clean.

- [ ] **Step 10.5: Commit**

```bash
git add src/components/transcription-list.tsx
git commit -m "refactor(stt): wire transcription-list to active async provider"
```

---

## Task 11: Update `generate-subtitles.tsx`

This component uses `sonioxApiKey` for two things: (1) gating the "Generate" button, (2) feeding the `<ModelSelector>` so it can fetch Soniox models. The button gate becomes provider-aware; the model selector becomes a small inline `<select>` populated from `provider.listModels()` (so we don't depend on `SONIOX_API_BASE` in the component).

**Files:**
- Modify: `src/components/generate-subtitles.tsx`

- [ ] **Step 11.1: Update imports**

Open [src/components/generate-subtitles.tsx](../../../src/components/generate-subtitles.tsx).

Find lines 7-14:

```ts
import { SONIOX_API_BASE } from '@/lib/const'
import { downloadBlob } from '@/lib/download'

import { useEditorPayload } from '@/stores/useEditorPayload'
import { isS3Configured, useSettings } from '@/stores/useSettings'

import { ACCEPTED_AUDIO_FORMATS, useAsyncTranscription } from '@/hooks/useAsyncTranscription'
import { useTranscriptionList } from '@/hooks/useTranscriptionList'
```

Replace with:

```ts
import { downloadBlob } from '@/lib/download'

import { useActiveAsyncProvider } from '@/providers/registry'

import { useEditorPayload } from '@/stores/useEditorPayload'
import { isS3Configured, useSettings } from '@/stores/useSettings'

import { ACCEPTED_AUDIO_FORMATS, useAsyncTranscription } from '@/hooks/useAsyncTranscription'
import { useTranscriptionList } from '@/hooks/useTranscriptionList'
```

Find (line 19):

```ts
import { ModelSelector } from '@/components/model-selector'
```

Remove that import entirely.

Add a new import for the radix select (already used elsewhere in this codebase — `import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'`). Add this with the other UI imports:

```ts
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
```

- [ ] **Step 11.2: Replace the settings destructure block**

Find lines 43-62:

```ts
  const {
    sonioxApiKey,
    sonioxAsyncModel,
    setSonioxAsyncModel,
    speakerDiarization,
    setSpeakerDiarization,
    languageId,
    setLanguageId,
    subtitleLanguageHints,
    setSubtitleLanguageHints,
    subtitleContextDomain,
    setSubtitleContextDomain,
    subtitleContextTopic,
    setSubtitleContextTopic,
    subtitleContextTerms,
    setSubtitleContextTerms,
    subtitleContextText,
    setSubtitleContextText,
  } = useSettings()
```

Replace with:

```ts
  const provider = useActiveAsyncProvider()
  const {
    speakerDiarization,
    setSpeakerDiarization,
    languageId,
    setLanguageId,
    subtitleLanguageHints,
    setSubtitleLanguageHints,
    subtitleContextDomain,
    setSubtitleContextDomain,
    subtitleContextTopic,
    setSubtitleContextTopic,
    subtitleContextTerms,
    setSubtitleContextTerms,
    subtitleContextText,
    setSubtitleContextText,
    activeAsyncProviderId,
    providers,
    setProviderConfig,
  } = useSettings()

  const apiKey = providers[activeAsyncProviderId]?.apiKey ?? ''
  const asyncModel = providers[activeAsyncProviderId]?.asyncModel || provider.defaultModel
  const setAsyncModel = (model: string) => setProviderConfig(activeAsyncProviderId, { asyncModel: model })
  const requiresApiKey = provider.info.needsApiKey
  const caps = provider.capabilities
```

- [ ] **Step 11.3: Update `canGenerate` to use the new derived `apiKey`**

Find (around line 110):

```ts
  const canGenerate = inputMode === 'url' ? !!mediaUrl.trim() && !!sonioxApiKey : !!file && !!sonioxApiKey
```

Replace with:

```ts
  const hasCredentials = !requiresApiKey || !!apiKey
  const canGenerate =
    inputMode === 'url' ? !!mediaUrl.trim() && hasCredentials : !!file && hasCredentials
```

- [ ] **Step 11.4: Replace the `<ModelSelector>` with an inline `<Select>` and the toggle blocks with capability gates**

Find the Models block (around lines 134-160):

```tsx
          {/* Models */}
          <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
            <Field orientation='vertical'>
              <FieldLabel htmlFor='async-model'>Model</FieldLabel>
              <ModelSelector
                id='async-model'
                endpoint={SONIOX_API_BASE}
                apiKey={sonioxApiKey}
                value={sonioxAsyncModel}
                onChange={setSonioxAsyncModel}
              />
            </Field>

            <LanguageHintsDropdown value={subtitleLanguageHints} onChange={setSubtitleLanguageHints} />
          </div>

          <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
            <Field orientation='horizontal'>
              <Switch id='speaker-diarization' checked={speakerDiarization} onCheckedChange={setSpeakerDiarization} />
              <FieldLabel htmlFor='speaker-diarization'>Speaker Diarization</FieldLabel>
            </Field>

            <Field orientation='horizontal'>
              <Switch id='language-id' checked={languageId} onCheckedChange={setLanguageId} />
              <FieldLabel htmlFor='language-id'>Language Identification</FieldLabel>
            </Field>
          </div>
```

Replace with:

```tsx
          {/* Models */}
          <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
            <Field orientation='vertical'>
              <FieldLabel htmlFor='async-model'>Model ({provider.info.label})</FieldLabel>
              <Select value={asyncModel} onValueChange={setAsyncModel}>
                <SelectTrigger id='async-model'>
                  <SelectValue placeholder={provider.defaultModel} />
                </SelectTrigger>
                <SelectContent>
                  {(provider.availableModels ?? [{ id: provider.defaultModel, label: provider.defaultModel }]).map(
                    m => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.label}
                      </SelectItem>
                    )
                  )}
                </SelectContent>
              </Select>
            </Field>

            <div title={caps.languageHints ? undefined : `${provider.info.label} does not support language hints.`}>
              <LanguageHintsDropdown
                value={subtitleLanguageHints}
                onChange={setSubtitleLanguageHints}
                disabled={!caps.languageHints}
              />
            </div>
          </div>

          <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
            <Field
              orientation='horizontal'
              title={caps.diarization ? undefined : `${provider.info.label} does not support speaker diarization.`}
            >
              <Switch
                id='speaker-diarization'
                checked={speakerDiarization}
                onCheckedChange={setSpeakerDiarization}
                disabled={!caps.diarization}
              />
              <FieldLabel htmlFor='speaker-diarization'>Speaker Diarization</FieldLabel>
            </Field>

            <Field
              orientation='horizontal'
              title={caps.languageId ? undefined : `${provider.info.label} does not support language identification.`}
            >
              <Switch
                id='language-id'
                checked={languageId}
                onCheckedChange={setLanguageId}
                disabled={!caps.languageId}
              />
              <FieldLabel htmlFor='language-id'>Language Identification</FieldLabel>
            </Field>
          </div>
```

- [ ] **Step 11.5: Check that `LanguageHintsDropdown` accepts a `disabled` prop**

Run: `cd /Users/laplace-anon/Git/laplace-cap && grep -n 'disabled' src/components/language-hints-dropdown.tsx | head -20`

Expected: a `disabled` prop somewhere. If it's missing, open the file and inspect — if no `disabled` prop exists, add one:

Open `src/components/language-hints-dropdown.tsx`, find the props type at the top of the component, and add `disabled?: boolean` to it. Pass `disabled={disabled}` to the underlying trigger button or `<Select>`. Keep the change minimal — one prop, one passthrough.

If `LanguageHintsDropdown` is too complex to safely accept a `disabled` prop in this task, fall back to wrapping the call in a `<div data-disabled={!caps.languageHints} className={!caps.languageHints ? 'pointer-events-none opacity-50' : ''}>` and drop the `disabled` prop. Document the choice in the commit.

- [ ] **Step 11.6: Verify the component compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: remaining errors only in `speech-to-text.tsx` and `general-settings.tsx`.

- [ ] **Step 11.7: Commit**

```bash
git add src/components/generate-subtitles.tsx src/components/language-hints-dropdown.tsx
git commit -m "refactor(stt): rewire generate-subtitles to active async provider with capability gating"
```

---

## Task 12: Update `speech-to-text.tsx`

This component (a) wraps content in `<SonioxProvider>` and (b) reads `sonioxApiKey` / `sonioxSttModel`. We swap the wrapper for `<ActiveStreamingProviderWrapper>` and the model selector for an inline `<Select>` driven by the active provider.

**Files:**
- Modify: `src/components/speech-to-text.tsx`

- [ ] **Step 12.1: Replace imports**

Open [src/components/speech-to-text.tsx](../../../src/components/speech-to-text.tsx).

Find lines 3-7:

```ts
import { SonioxProvider } from '@soniox/react'
import { IconMicrophone, IconPlayerStopFilled, IconRefresh } from '@tabler/icons-react'

import { cn } from '@/lib/cn'
import { SONIOX_API_BASE } from '@/lib/const'
```

Replace with:

```ts
import { IconMicrophone, IconPlayerStopFilled, IconRefresh } from '@tabler/icons-react'

import { cn } from '@/lib/cn'

import { ActiveStreamingProviderWrapper, useActiveStreamingProvider } from '@/providers/registry'
```

Find (line 17):

```ts
import { ModelSelector } from '@/components/model-selector'
```

Remove that line (we'll use inline `<Select>`).

- [ ] **Step 12.2: Replace the outer wrapper component**

Find (lines 27-39):

```tsx
// Async config resolver: the SDK calls this once per recording session
// (and again on each reconnect), reading the latest user-provided key
// from the Zustand store. Defined outside the component so the reference
// is stable and won't cause SonioxProvider to re-initialize on every render.
const getConfig = async () => ({ api_key: useSettings.getState().sonioxApiKey })

export default function SpeechToText() {
  return (
    <SonioxProvider config={getConfig}>
      <SpeechToTextContent />
    </SonioxProvider>
  )
}
```

Replace with:

```tsx
export default function SpeechToText() {
  return (
    <ActiveStreamingProviderWrapper>
      <SpeechToTextContent />
    </ActiveStreamingProviderWrapper>
  )
}
```

- [ ] **Step 12.3: Update the settings destructure inside `SpeechToTextContent`**

Find (around lines 58-77):

```ts
  const {
    sonioxApiKey,
    sonioxSttModel,
    setSonioxSttModel,
    sttMicDeviceId,
    setSttMicDeviceId,
    activeTab,
    bgColor,
    setBgColor,
    sttLanguageHints,
    setSttLanguageHints,
    sttContextDomain,
    setSttContextDomain,
    sttContextTopic,
    setSttContextTopic,
    sttContextTerms,
    setSttContextTerms,
    sttContextText,
    setSttContextText,
  } = useSettings()
```

Replace with:

```ts
  const provider = useActiveStreamingProvider()
  const {
    sttMicDeviceId,
    setSttMicDeviceId,
    activeTab,
    bgColor,
    setBgColor,
    sttLanguageHints,
    setSttLanguageHints,
    sttContextDomain,
    setSttContextDomain,
    sttContextTopic,
    setSttContextTopic,
    sttContextTerms,
    setSttContextTerms,
    sttContextText,
    setSttContextText,
    activeSttProviderId,
    providers,
    setProviderConfig,
  } = useSettings()

  const apiKey = providers[activeSttProviderId]?.apiKey ?? ''
  const sttModel = providers[activeSttProviderId]?.sttModel || provider.defaultModel
  const setSttModel = (model: string) => setProviderConfig(activeSttProviderId, { sttModel: model })
  const requiresApiKey = provider.info.needsApiKey
  const caps = provider.capabilities
```

- [ ] **Step 12.4: Replace the model selector**

Find (around lines 103-112):

```tsx
                <Field orientation='vertical'>
                  <FieldLabel htmlFor='stt-model'>Model</FieldLabel>
                  <ModelSelector
                    id='stt-model'
                    endpoint={SONIOX_API_BASE}
                    apiKey={sonioxApiKey}
                    value={sonioxSttModel}
                    onChange={setSonioxSttModel}
                  />
                </Field>
```

Replace with:

```tsx
                <Field orientation='vertical'>
                  <FieldLabel htmlFor='stt-model'>Model ({provider.info.label})</FieldLabel>
                  <Select value={sttModel} onValueChange={setSttModel}>
                    <SelectTrigger id='stt-model'>
                      <SelectValue placeholder={provider.defaultModel} />
                    </SelectTrigger>
                    <SelectContent>
                      {(provider.availableModels ?? [{ id: provider.defaultModel, label: provider.defaultModel }]).map(
                        m => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.label}
                          </SelectItem>
                        )
                      )}
                    </SelectContent>
                  </Select>
                </Field>
```

- [ ] **Step 12.5: Gate the translation switch and the start button on capabilities + credentials**

Find (around lines 177-202):

```tsx
              <div className='space-y-2'>
                <Field orientation='horizontal'>
                  <Switch
                    id='translation-toggle'
                    checked={translationEnabled}
                    onCheckedChange={setTranslationEnabled}
                  />
                  <FieldLabel htmlFor='translation-toggle'>Enable Translation</FieldLabel>
                </Field>

                <Field orientation='vertical' className='max-w-xs' data-disabled={!translationEnabled}>
                  <FieldLabel htmlFor='target-lang'>Translate to</FieldLabel>
                  <Select value={targetLanguage} onValueChange={setTargetLanguage} disabled={!translationEnabled}>
```

Replace with:

```tsx
              <div className='space-y-2'>
                <Field
                  orientation='horizontal'
                  title={caps.translation ? undefined : `${provider.info.label} does not support live translation.`}
                >
                  <Switch
                    id='translation-toggle'
                    checked={translationEnabled && caps.translation}
                    onCheckedChange={setTranslationEnabled}
                    disabled={!caps.translation}
                  />
                  <FieldLabel htmlFor='translation-toggle'>Enable Translation</FieldLabel>
                </Field>

                <Field orientation='vertical' className='max-w-xs' data-disabled={!translationEnabled || !caps.translation}>
                  <FieldLabel htmlFor='target-lang'>Translate to</FieldLabel>
                  <Select
                    value={targetLanguage}
                    onValueChange={setTargetLanguage}
                    disabled={!translationEnabled || !caps.translation}
                  >
```

Find (around lines 235-244):

```tsx
            {state === 'idle' ? (
              <Button
                variant='solid'
                tint='red'
                onClick={handleStart}
                disabled={!sonioxApiKey || permissionDenied || permissionUnavailable}
              >
                <IconMicrophone />
                Start Recording
              </Button>
```

Replace with:

```tsx
            {state === 'idle' ? (
              <Button
                variant='solid'
                tint='red'
                onClick={handleStart}
                disabled={(requiresApiKey && !apiKey) || permissionDenied || permissionUnavailable}
              >
                <IconMicrophone />
                Start Recording
              </Button>
```

- [ ] **Step 12.6: Verify the component compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: only `general-settings.tsx` left.

- [ ] **Step 12.7: Commit**

```bash
git add src/components/speech-to-text.tsx
git commit -m "refactor(stt): rewire speech-to-text to active streaming provider with capability gating"
```

---

## Task 13: Update `general-settings.tsx` — provider config UI

Add two provider dropdowns (read-only in Phase 1 because only Soniox is registered) and migrate the Soniox API key field to read/write through the providers map.

**Files:**
- Modify: `src/components/general-settings.tsx`

- [ ] **Step 13.1: Update imports**

Open [src/components/general-settings.tsx](../../../src/components/general-settings.tsx).

After the existing `Field`-related imports, add:

```ts
import { listAsyncProviders, listStreamingProviders } from '@/providers/registry'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
```

- [ ] **Step 13.2: Replace the Soniox API key block with provider-aware fields**

Find (lines 18-42):

```ts
export default function GeneralSettings() {
  const {
    sonioxApiKey,
    setSonioxApiKey,
    aiChatterLlmApiKey,
    setAiChatterLlmApiKey,
    aiChatterLlmEndpoint,
    setAiChatterLlmEndpoint,
    aiChatterLlmModel,
    setAiChatterLlmModel,
    aiChatterContextMaxChars,
    setAiChatterContextMaxChars,
    s3Endpoint,
    setS3Endpoint,
    s3AccessKeyId,
    setS3AccessKeyId,
    s3SecretAccessKey,
    setS3SecretAccessKey,
    s3BucketName,
    setS3BucketName,
    s3PublicUrl,
    setS3PublicUrl,
  } = useSettings()
  const s3Active = useSettings(isS3Configured)
  const [showSonioxKey, setShowSonioxKey] = useState(false)
```

Replace with:

```ts
export default function GeneralSettings() {
  const {
    aiChatterLlmApiKey,
    setAiChatterLlmApiKey,
    aiChatterLlmEndpoint,
    setAiChatterLlmEndpoint,
    aiChatterLlmModel,
    setAiChatterLlmModel,
    aiChatterContextMaxChars,
    setAiChatterContextMaxChars,
    s3Endpoint,
    setS3Endpoint,
    s3AccessKeyId,
    setS3AccessKeyId,
    s3SecretAccessKey,
    setS3SecretAccessKey,
    s3BucketName,
    setS3BucketName,
    s3PublicUrl,
    setS3PublicUrl,
    activeSttProviderId,
    setActiveSttProviderId,
    activeAsyncProviderId,
    setActiveAsyncProviderId,
    providers,
    setProviderConfig,
  } = useSettings()
  const s3Active = useSettings(isS3Configured)
  const streamingProviders = listStreamingProviders()
  const asyncProviders = listAsyncProviders()
  const sonioxApiKey = providers.soniox?.apiKey ?? ''
  const setSonioxApiKey = (apiKey: string) => setProviderConfig('soniox', { apiKey })
  const [showSonioxKey, setShowSonioxKey] = useState(false)
```

- [ ] **Step 13.3: Insert provider dropdowns above the Soniox API key field**

Find (lines 49-50):

```tsx
      <Separator>Soniox Settings</Separator>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
```

Replace with:

```tsx
      <Separator>STT Provider</Separator>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
        <Field orientation='vertical'>
          <FieldLabel htmlFor='active-stt-provider'>Real-time provider</FieldLabel>
          <Select value={activeSttProviderId} onValueChange={v => setActiveSttProviderId(v as typeof activeSttProviderId)}>
            <SelectTrigger id='active-stt-provider'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {streamingProviders.map(p => (
                <SelectItem key={p.info.id} value={p.info.id}>
                  {p.info.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field orientation='vertical'>
          <FieldLabel htmlFor='active-async-provider'>Async (subtitle) provider</FieldLabel>
          <Select
            value={activeAsyncProviderId}
            onValueChange={v => setActiveAsyncProviderId(v as typeof activeAsyncProviderId)}
          >
            <SelectTrigger id='active-async-provider'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {asyncProviders.map(p => (
                <SelectItem key={p.info.id} value={p.info.id}>
                  {p.info.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Separator>Soniox Settings</Separator>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
```

(The rest of the Soniox API key field stays unchanged since `sonioxApiKey` / `setSonioxApiKey` are now derived above.)

- [ ] **Step 13.4: Verify the full build succeeds**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: **build succeeds**. If any error remains, inspect the file path in the error and revisit the corresponding task.

- [ ] **Step 13.5: Run lint**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run lint && bun run lint:biome`
Expected: both pass. If Biome flags formatting, run `bun run lint:biome --write` and re-stage.

- [ ] **Step 13.6: Commit**

```bash
git add src/components/general-settings.tsx
git commit -m "refactor(stt): add provider dropdowns and route Soniox key through providers map"
```

---

## Task 14: Smoke-test in the dev server

This is the user-acceptance gate for Phase 1. Run the app, exercise the streaming and async flows, and verify behaviour matches what existed before the refactor.

**Files:** none (manual verification).

- [ ] **Step 14.1: Start the dev server**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun dev`
Expected: server starts on port 5001 with no console errors. Open `http://localhost:5001` in a browser.

- [ ] **Step 14.2: Verify the settings migration ran cleanly**

Open browser devtools → Application → Local Storage → `caption-settings`.
Expected JSON shape includes:
- `state.activeSttProviderId === 'soniox'`
- `state.activeAsyncProviderId === 'soniox'`
- `state.providers.soniox.apiKey === <whatever was in sonioxApiKey before>` (or empty)
- `state.providers.soniox.sttModel === 'stt-rt-v4'` (or whatever the user had set)
- `state.providers.soniox.asyncModel === 'stt-async-v4'`
- **No** top-level `sonioxApiKey`, `sonioxSttModel`, or `sonioxAsyncModel` keys
- `state.version === 2` at the top level of the persisted object

If you don't have prior state (clean install): the defaults above should still apply.

- [ ] **Step 14.3: Verify the Settings panel renders the new dropdowns**

Navigate to the settings panel. Expected:
- A new "STT Provider" section above "Soniox Settings"
- Two dropdowns: "Real-time provider" and "Async (subtitle) provider" both showing "Soniox" as the only option (and the current value)
- The Soniox API key field still works (typing into it updates `state.providers.soniox.apiKey`)

- [ ] **Step 14.4: Smoke-test the real-time STT flow**

Paste a valid Soniox API key. Navigate to the STT tab. Expected:
- Microphone selector works as before
- "Start Recording" button is enabled
- Pressing Start opens a Soniox session; live captions appear in the caption bar
- Stop button works
- Cancel button works
- Translation toggle works (enable it, pick a target language, restart, verify translated tokens appear)

If any of these fail, the most likely culprits are:
- `src/providers/soniox/streaming.tsx` — `useSession` mapping
- `src/hooks/useSpeechToText.ts` — `onResult` handler
- `src/components/speech-to-text.tsx` — `<ActiveStreamingProviderWrapper>` mounting

- [ ] **Step 14.5: Smoke-test the async (subtitle generation) flow**

Navigate to the Generate Subtitles tab. Expected:
- Model selector shows current `state.providers.soniox.asyncModel`
- Drop a short audio file (e.g., a 10-second MP3) — generation completes; "View Transcript" works
- Speaker diarization toggle works
- "Past Transcriptions" loads and shows entries
- Delete on a past transcription works
- "Use External Storage" toggle is visible when S3 is configured

- [ ] **Step 14.6: Smoke-test the >5h chunking path (optional, only if a long file is handy)**

If a long audio file is available: drop it. Expected:
- Chunk progress UI appears
- All chunks complete in parallel
- Merged transcript is returned

- [ ] **Step 14.7: Commit the smoke-test sign-off**

If everything passed, no code commit is needed. If you fixed anything during smoke-testing, commit those fixes with descriptive messages and re-run `bun run build` + `bun run lint` first.

- [ ] **Step 14.8: Final commit of plan completion**

Optionally, append a short note to the spec marking Phase 1 as complete:

```bash
cd /Users/laplace-anon/Git/laplace-cap
git status
# If clean, Phase 1 is done. Otherwise, finish the in-flight changes first.
```

---

## Self-review notes

**Spec coverage check:**

| Spec section | Plan task(s) |
|---|---|
| §1 Architecture — `src/providers/` interfaces + registry | Tasks 1, 2, 5, 6 |
| §2 Settings & store — namespaced map, v2 migration | Task 3 |
| §3 Provider interfaces — `StreamingSttProvider`, `AsyncTranscriptionProvider`, capabilities | Task 1 |
| §4 Hook refactor — internal delegation, public API unchanged | Tasks 7, 8, 9 |
| §5 UI / capability-aware controls — disabled state with tooltip | Tasks 11, 12, 13 |
| §6 Past transcriptions hybrid store | **Deferred to Phase 2** (only Soniox in Phase 1; server-only history is sufficient) |
| §7 SDK strategy — keep `@soniox/react`, raw fetch for REST | Task 4 (raw fetch already in place), Task 5 (keep `@soniox/react`) |
| §8 Phased rollout — Phase 1 is zero-new-providers | Entire plan |

§6 (IndexedDB job history) intentionally lives in Phase 2 since Phase 1 has only Soniox, which has a server history endpoint.

**Risk flags:**

- **Task 3 is the high-risk one.** It bumps persisted state and removes top-level keys. Test with an existing user's local storage (the dev server should still load their settings after migration).
- **`LanguageHintsDropdown` may not accept `disabled`** (Task 11, Step 11.5). If adding the prop turns out to require more than a one-line passthrough, fall back to the wrapper-div technique noted in the step.
- **`SonioxProvider` re-mounting.** When the user switches the active streaming provider in settings (no-op in Phase 1 since only Soniox is registered), `ActiveStreamingProviderWrapper` re-mounts. Any in-flight recording is torn down. This is the intended behaviour, but call it out in the Phase 4 PR description when Deepgram lands.

**Type consistency check:**

- `TranscriptToken.is_final` is optional in `src/providers/types.ts` but the Soniox `onResult` always populates it. Adapters that don't can omit it — the streaming hook in [src/hooks/useSpeechToText.ts](../../../src/hooks/useSpeechToText.ts) treats absent `is_final` as `false`. ✓
- `Transcription.audio_url: string | null` — match Soniox's REST response shape. ✓
- `StreamingSession.stop` returns `Promise<void> | void` — Soniox returns a Promise; future raw-WebSocket adapters may not. ✓
- `provider.fireDeleteJob` is optional — the chunking pipeline guards with `?.`. ✓

---

## Plan complete

Plan saved to `docs/superpowers/plans/2026-05-22-multi-provider-stt-phase-1-abstraction.md`.

**Two execution options:**

1. **Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** — Execute tasks in this session using executing-plans, batch execution with checkpoints.

Which approach?
