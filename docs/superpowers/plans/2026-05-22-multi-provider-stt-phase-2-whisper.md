# Multi-Provider STT — Phase 2: Whisper (OpenAI + Groq) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add OpenAI Whisper and Groq Whisper as async transcription providers, with an IndexedDB job-history mirror so users can see and re-open past transcriptions even though Whisper has no server-side job list.

**Architecture:** A single `createWhisperAdapter(config)` factory produces an `AsyncTranscriptionProvider` parameterized by `providerId`, default `baseUrl`, and static model list. OpenAI and Groq each get their own provider entry that wraps the factory with their own info + capabilities. Job state is persisted to IndexedDB (via Dexie, already in `package.json`) so `listJobs()`, `getTranscript()`, and `deleteJob()` all read from local storage. Whisper does not support `audio_url`, so the adapter posts file bytes directly; the existing `localMediaFile` payload to the editor handles audio playback in lieu of an S3 URL.

**Tech Stack:** Same as Phase 1 plus `dexie` (already a dep) for the IndexedDB wrapper.

**Verification approach:** No test framework in this repo. Each task verifies via `bun run build` (`tsc -b --noEmit && vite build`) + `bun run lint:biome`, with a manual smoke test at the end.

The brainstormed spec lives at [docs/superpowers/specs/2026-05-22-multi-provider-stt-design.md](../specs/2026-05-22-multi-provider-stt-design.md) §6, §7. Phase 1 (the abstraction landing) is at [docs/superpowers/plans/2026-05-22-multi-provider-stt-phase-1-abstraction.md](2026-05-22-multi-provider-stt-phase-1-abstraction.md).

---

## File Structure

**New files (Phase 2):**

| Path | Responsibility |
|---|---|
| `src/lib/job-history.ts` | Dexie-backed IndexedDB store for locally-tracked transcription jobs; CRUD helpers (`listLocalJobs`, `getLocalJob`, `saveLocalJob`, `updateLocalJob`, `deleteLocalJob`). Provider-agnostic — keyed by `providerId`. |
| `src/providers/whisper/factory.ts` | `createWhisperAdapter(config): AsyncTranscriptionProvider` — implements the Whisper REST flow (file POST → verbose_json response → normalized `TranscriptResult`) and the IndexedDB mirror. |
| `src/providers/whisper/openai.ts` | Instantiates the factory with OpenAI's info, capabilities, default base URL, and static model list. |
| `src/providers/whisper/groq.ts` | Instantiates the factory with Groq's info, capabilities, default base URL, and static model list. |
| `src/providers/whisper/index.ts` | Barrel re-exporting both. |

**Modified files (Phase 2):**

| Path | Change |
|---|---|
| `src/providers/registry.tsx` | Register `whisper-openai` and `whisper-groq` in `ASYNC_PROVIDERS`. |
| `src/components/general-settings.tsx` | After the existing Soniox API key block, render the active async provider's `configFields` (API key + base URL for Whisper variants). |

**Not modified (intentionally):**
- `src/hooks/useAsyncTranscription.ts` — Phase 1 already routes through `provider.transcribeFile` / `transcribeUrl` / `listJobs` / `deleteJob`. Whisper adapter implements all four; the hook is provider-agnostic.
- `src/hooks/useTranscriptionList.ts` — Calls `provider.listJobs()`. Reads from IndexedDB transparently for Whisper.
- `src/components/transcription-list.tsx` — Calls `provider.getTranscript()` / `provider.deleteJob()`. Same.
- `src/components/generate-subtitles.tsx` — Already uses capability flags. Whisper's caps will disable diarization and language hints; existing UI handles the disabled state.
- `src/lib/chunk-transcription.ts` — Whisper's `maxDurationSec` is set so anything large is rejected with a clear error. Chunking for Whisper is out of scope for Phase 2 (the chunk size constant is Soniox-tuned; per-provider chunk sizes are a Phase 3+ concern if users hit it).

---

## Task 1: IndexedDB job-history module

This module is provider-agnostic. Any adapter that needs local persistence (Whisper now; Local Whisper in Phase 3) calls into it.

**Files:**
- Create: `/Users/laplace-anon/Git/laplace-cap/src/lib/job-history.ts`

- [ ] **Step 1.1: Create the module**

```ts
// src/lib/job-history.ts
// IndexedDB-backed job history for providers that don't have a server-side
// transcription list endpoint (OpenAI Whisper, Groq Whisper, future Local
// Whisper). Provider-agnostic — every row is keyed by `providerId`.

import Dexie, { type Table } from 'dexie'

import type { Transcription, TranscriptResult } from '@/providers/types'

/**
 * A locally-tracked transcription job. Mirrors the shape of `Transcription`
 * (the provider list-endpoint shape) plus two local-only extensions: which
 * provider it belongs to and the cached transcript itself.
 */
export type StoredJob = Transcription & {
  providerId: string
  /** Cached transcript — null while the job is still processing. */
  transcript: TranscriptResult | null
}

class JobHistoryDB extends Dexie {
  jobs!: Table<StoredJob, string>

  constructor() {
    super('laplace-cap-job-history')
    // `id` is the primary key; we also index providerId and created_at so we
    // can query the per-provider list ordered by recency.
    this.version(1).stores({
      jobs: 'id, providerId, created_at',
    })
  }
}

export const jobHistoryDB = new JobHistoryDB()

export async function listLocalJobs(providerId: string, limit = 100): Promise<StoredJob[]> {
  const rows = await jobHistoryDB.jobs.where({ providerId }).toArray()
  // Dexie's `.reverse()` requires a sorted index; sort manually to be safe.
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at))
  return rows.slice(0, limit)
}

export async function getLocalJob(jobId: string): Promise<StoredJob | undefined> {
  return jobHistoryDB.jobs.get(jobId)
}

export async function saveLocalJob(job: StoredJob): Promise<void> {
  await jobHistoryDB.jobs.put(job)
}

export async function updateLocalJob(jobId: string, patch: Partial<StoredJob>): Promise<void> {
  await jobHistoryDB.jobs.update(jobId, patch)
}

export async function deleteLocalJob(jobId: string): Promise<void> {
  await jobHistoryDB.jobs.delete(jobId)
}
```

- [ ] **Step 1.2: Verify it compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: build succeeds. The new file has no consumers yet.

- [ ] **Step 1.3: Commit**

```bash
cd /Users/laplace-anon/Git/laplace-cap
git add src/lib/job-history.ts
git commit -m "feat(stt): add IndexedDB job-history module via Dexie

Provider-agnostic local store keyed by providerId. Used by providers
without a server-side job-list endpoint (Whisper variants, future Local
Whisper)."
```

NO `Co-Authored-By` trailer.

---

## Task 2: Whisper adapter factory

This is the bulk of Phase 2. The factory returns an `AsyncTranscriptionProvider` parameterized by `providerId`, default `baseUrl`, default model, info, and capabilities.

**Files:**
- Create: `/Users/laplace-anon/Git/laplace-cap/src/providers/whisper/factory.ts`

- [ ] **Step 2.1: Create the factory**

```ts
// src/providers/whisper/factory.ts
// Shared Whisper REST adapter — covers OpenAI's /v1/audio/transcriptions
// endpoint and any OpenAI-compatible variant (Groq, self-hosted, etc.).
//
// Whisper has no server-side job list endpoint. Every job is created, run
// synchronously (one HTTP request), and the result is persisted to the
// local IndexedDB store so `listJobs()` / `getTranscript()` / `deleteJob()`
// can serve from there.

import {
  deleteLocalJob,
  getLocalJob,
  listLocalJobs,
  saveLocalJob,
  updateLocalJob,
  type StoredJob,
} from '@/lib/job-history'

import { type ProviderId, useSettings } from '@/stores/useSettings'

import type {
  AsyncTranscriptionProvider,
  ProviderCapabilities,
  ProviderInfo,
  StartOptions,
  Transcription,
  TranscriptResult,
  TranscriptToken,
} from '../types'

const WHISPER_MAX_BYTES = 25 * 1024 * 1024 // 25 MB — OpenAI and Groq both enforce this

type WhisperResponse = {
  task?: string
  language?: string
  duration?: number
  text: string
  words?: Array<{ word: string; start: number; end: number }>
}

export type WhisperFactoryConfig = {
  /** Provider id used to namespace settings + IndexedDB rows. */
  providerId: ProviderId
  /** Display info — surfaced in dropdowns, settings UI, badges. */
  info: ProviderInfo
  /** Capabilities — what features the active provider supports. */
  capabilities: ProviderCapabilities
  /** Static list of selectable model ids. */
  availableModels: { id: string; label: string }[]
  /** Default model id when the user hasn't picked one. */
  defaultModel: string
  /** Default base URL (e.g. https://api.openai.com/v1). User can override in settings. */
  defaultBaseUrl: string
}

function getProviderConfig(providerId: ProviderId) {
  const cfg = useSettings.getState().providers[providerId] ?? {}
  return {
    apiKey: cfg.apiKey ?? '',
    baseUrl: cfg.baseUrl ?? '',
    model: cfg.model ?? '',
  }
}

function normalizeTokens(response: WhisperResponse): TranscriptToken[] {
  const language = response.language ?? null
  // When `timestamp_granularities[]=word` is included on the request, OpenAI
  // returns a `words` array. Each entry has the word text WITHOUT
  // surrounding whitespace, so we add a single space between consecutive
  // words to keep the joined `text` field readable.
  if (response.words && response.words.length > 0) {
    return response.words.map((w, i) => ({
      text: i === 0 ? w.word : ` ${w.word}`,
      start_ms: Math.round(w.start * 1000),
      end_ms: Math.round(w.end * 1000),
      confidence: 1,
      is_final: true,
      speaker: null,
      language,
      translation_status: null,
    }))
  }
  // Fallback: no word-level timestamps. Synthesize a single token spanning
  // the whole response. (Shouldn't happen in practice — we always request
  // word granularity — but guard against API changes.)
  return [
    {
      text: response.text,
      start_ms: 0,
      end_ms: Math.round((response.duration ?? 0) * 1000),
      confidence: 1,
      is_final: true,
      speaker: null,
      language,
      translation_status: null,
    },
  ]
}

function toTranscriptionRow(stored: StoredJob): Transcription {
  // Strip the local-only fields. Object spread is fine here — the extra
  // keys (`providerId`, `transcript`) are dropped at the call site since
  // `Transcription` doesn't declare them.
  const { providerId: _p, transcript: _t, ...row } = stored
  return row
}

export function createWhisperAdapter(config: WhisperFactoryConfig): AsyncTranscriptionProvider {
  const { providerId, info, capabilities, availableModels, defaultModel, defaultBaseUrl } = config

  async function postTranscription(file: File, opts: StartOptions, signal: AbortSignal): Promise<WhisperResponse> {
    if (file.size > WHISPER_MAX_BYTES) {
      throw new Error(
        `${info.label} rejects files larger than 25 MB. Your file is ${(file.size / 1024 / 1024).toFixed(1)} MB. ` +
          'Consider compressing the audio (e.g. 64 kbps mono MP3) or trimming it.'
      )
    }

    const { apiKey, baseUrl, model } = getProviderConfig(providerId)
    if (!apiKey) throw new Error(`Please enter your ${info.label} API key first.`)

    const form = new FormData()
    form.append('file', file)
    form.append('model', model || defaultModel)
    form.append('response_format', 'verbose_json')
    form.append('timestamp_granularities[]', 'word')
    if (opts.languageHints && opts.languageHints.length > 0) {
      // Whisper takes a single ISO-639-1 language. Use the first hint.
      form.append('language', opts.languageHints[0])
    }
    if (opts.context?.text) {
      // The `prompt` field biases vocabulary (max ~224 tokens).
      form.append('prompt', opts.context.text)
    }

    const res = await fetch(`${baseUrl || defaultBaseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal,
    })

    if (!res.ok) {
      let message = `${info.label} returned HTTP ${res.status}`
      try {
        const body = (await res.json()) as { error?: { message?: string } }
        if (body.error?.message) message = body.error.message
      } catch {
        // Non-JSON body — keep the fallback.
      }
      throw new Error(message)
    }

    return res.json()
  }

  async function urlToFile(url: string, signal: AbortSignal): Promise<File> {
    const res = await fetch(url, { signal })
    if (!res.ok) throw new Error(`Failed to download audio from URL (HTTP ${res.status})`)
    const blob = await res.blob()
    const name = url.split('/').pop() || 'remote-audio'
    return new File([blob], name, { type: blob.type || 'application/octet-stream' })
  }

  async function transcribeFile(
    file: File,
    opts: StartOptions,
    signal: AbortSignal,
    hooks?: { onJobCreated?: (jobId: string) => void }
  ): Promise<{ result: TranscriptResult; audioUrl?: string; jobId?: string }> {
    const jobId = crypto.randomUUID()
    const createdAt = new Date().toISOString()
    const { model } = getProviderConfig(providerId)

    // Write a processing row immediately so it appears in Past Transcriptions.
    const initialRow: StoredJob = {
      id: jobId,
      providerId,
      status: 'processing',
      created_at: createdAt,
      model: model || defaultModel,
      audio_url: null,
      file_id: null,
      filename: file.name,
      language_hints: opts.languageHints ?? null,
      audio_duration_ms: null,
      error_type: null,
      error_message: null,
      enable_speaker_diarization: false,
      enable_language_identification: opts.enableLanguageIdentification ?? true,
      transcript: null,
    }
    await saveLocalJob(initialRow)
    hooks?.onJobCreated?.(jobId)

    try {
      const response = await postTranscription(file, opts, signal)
      const result: TranscriptResult = {
        id: jobId,
        text: response.text,
        tokens: normalizeTokens(response),
      }
      await updateLocalJob(jobId, {
        status: 'completed',
        transcript: result,
        audio_duration_ms: response.duration ? Math.round(response.duration * 1000) : null,
      })
      return { result, jobId }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Transcription failed'
      // AbortError — the user cancelled. Delete the row so it doesn't linger.
      if (err instanceof DOMException && err.name === 'AbortError') {
        await deleteLocalJob(jobId)
        throw err
      }
      await updateLocalJob(jobId, { status: 'error', error_message: message })
      throw err
    }
  }

  async function transcribeUrl(
    url: string,
    opts: StartOptions,
    signal: AbortSignal,
    hooks?: { onJobCreated?: (jobId: string) => void }
  ): Promise<{ result: TranscriptResult; jobId?: string }> {
    const file = await urlToFile(url, signal)
    const { result, jobId } = await transcribeFile(file, opts, signal, hooks)
    // For URL-sourced jobs, also remember the original URL so the editor can
    // stream the source on a re-open instead of relying on a missing blob.
    if (jobId) await updateLocalJob(jobId, { audio_url: url })
    return { result, jobId }
  }

  async function listJobs(): Promise<Transcription[]> {
    const rows = await listLocalJobs(providerId, 100)
    return rows.map(toTranscriptionRow)
  }

  async function getTranscript(jobId: string): Promise<TranscriptResult> {
    const row = await getLocalJob(jobId)
    if (!row) throw new Error('Transcript not found in local history.')
    if (!row.transcript) throw new Error('This job has no completed transcript.')
    return row.transcript
  }

  async function deleteJob(jobId: string): Promise<void> {
    await deleteLocalJob(jobId)
  }

  function fireDeleteJob(jobId: string): void {
    deleteLocalJob(jobId).catch(() => {})
  }

  async function listModels(): Promise<{ id: string; label: string }[]> {
    return availableModels
  }

  return {
    info,
    capabilities,
    defaultModel,
    availableModels,
    transcribeFile,
    transcribeUrl,
    listJobs,
    getTranscript,
    deleteJob,
    fireDeleteJob,
    listModels,
  }
}
```

- [ ] **Step 2.2: Verify the factory compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: build succeeds. No consumers yet.

- [ ] **Step 2.3: Commit**

```bash
cd /Users/laplace-anon/Git/laplace-cap
git add src/providers/whisper/factory.ts
git commit -m "feat(stt): add Whisper REST adapter factory (OpenAI-compatible)

Single factory used by both OpenAI Whisper and Groq Whisper. POSTs file
bytes to /audio/transcriptions with verbose_json + word-level
granularities, normalizes the response into TranscriptToken[], and
persists every job to IndexedDB so the provider-agnostic
listJobs/getTranscript/deleteJob calls have something to serve."
```

NO `Co-Authored-By` trailer.

---

## Task 3: OpenAI Whisper provider instance

**Files:**
- Create: `/Users/laplace-anon/Git/laplace-cap/src/providers/whisper/openai.ts`

- [ ] **Step 3.1: Create the OpenAI provider**

```ts
// src/providers/whisper/openai.ts
import type { ProviderCapabilities, ProviderInfo } from '../types'

import { createWhisperAdapter } from './factory'

const OPENAI_WHISPER_INFO: ProviderInfo = {
  id: 'whisper-openai',
  label: 'OpenAI Whisper',
  needsApiKey: true,
  configFields: [
    {
      key: 'apiKey',
      label: 'OpenAI API Key',
      type: 'apiKey',
      placeholder: 'sk-...',
      description: 'Get one from https://platform.openai.com/api-keys',
    },
    {
      key: 'baseUrl',
      label: 'Base URL',
      type: 'url',
      placeholder: 'https://api.openai.com/v1',
      description: 'Override only if you use an OpenAI-compatible proxy.',
    },
  ],
}

const OPENAI_WHISPER_CAPABILITIES: ProviderCapabilities = {
  translation: false,
  diarization: false,
  languageHints: true, // Whisper takes a single ISO-639-1 language hint
  languageId: true,
  context: true, // mapped to the `prompt` biasing field
  endpointDetection: false,
  serverHistory: false, // mirrored to IndexedDB instead
  maxDurationSec: 1500, // ~25 min at 128 kbps fits the 25 MB hard limit
}

export const whisperOpenaiProvider = createWhisperAdapter({
  providerId: 'whisper-openai',
  info: OPENAI_WHISPER_INFO,
  capabilities: OPENAI_WHISPER_CAPABILITIES,
  availableModels: [{ id: 'whisper-1', label: 'whisper-1' }],
  defaultModel: 'whisper-1',
  defaultBaseUrl: 'https://api.openai.com/v1',
})
```

- [ ] **Step 3.2: Verify it compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: succeeds.

- [ ] **Step 3.3: Commit**

```bash
cd /Users/laplace-anon/Git/laplace-cap
git add src/providers/whisper/openai.ts
git commit -m "feat(stt): add OpenAI Whisper provider instance"
```

NO `Co-Authored-By` trailer.

---

## Task 4: Groq Whisper provider instance

**Files:**
- Create: `/Users/laplace-anon/Git/laplace-cap/src/providers/whisper/groq.ts`

- [ ] **Step 4.1: Create the Groq provider**

```ts
// src/providers/whisper/groq.ts
import type { ProviderCapabilities, ProviderInfo } from '../types'

import { createWhisperAdapter } from './factory'

const GROQ_WHISPER_INFO: ProviderInfo = {
  id: 'whisper-groq',
  label: 'Groq Whisper',
  needsApiKey: true,
  configFields: [
    {
      key: 'apiKey',
      label: 'Groq API Key',
      type: 'apiKey',
      placeholder: 'gsk_...',
      description: 'Get one from https://console.groq.com/keys',
    },
    {
      key: 'baseUrl',
      label: 'Base URL',
      type: 'url',
      placeholder: 'https://api.groq.com/openai/v1',
      description: 'Override only if you use a Groq-compatible proxy.',
    },
  ],
}

const GROQ_WHISPER_CAPABILITIES: ProviderCapabilities = {
  translation: false,
  diarization: false,
  languageHints: true,
  languageId: true,
  context: true,
  endpointDetection: false,
  serverHistory: false,
  maxDurationSec: 1500,
}

export const whisperGroqProvider = createWhisperAdapter({
  providerId: 'whisper-groq',
  info: GROQ_WHISPER_INFO,
  capabilities: GROQ_WHISPER_CAPABILITIES,
  availableModels: [
    { id: 'whisper-large-v3', label: 'whisper-large-v3' },
    { id: 'whisper-large-v3-turbo', label: 'whisper-large-v3-turbo' },
    { id: 'distil-whisper-large-v3-en', label: 'distil-whisper-large-v3-en (English only)' },
  ],
  defaultModel: 'whisper-large-v3',
  defaultBaseUrl: 'https://api.groq.com/openai/v1',
})
```

- [ ] **Step 4.2: Verify it compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: succeeds.

- [ ] **Step 4.3: Commit**

```bash
cd /Users/laplace-anon/Git/laplace-cap
git add src/providers/whisper/groq.ts
git commit -m "feat(stt): add Groq Whisper provider instance"
```

NO `Co-Authored-By` trailer.

---

## Task 5: Barrel + registry wiring

**Files:**
- Create: `/Users/laplace-anon/Git/laplace-cap/src/providers/whisper/index.ts`
- Modify: `/Users/laplace-anon/Git/laplace-cap/src/providers/registry.tsx`

- [ ] **Step 5.1: Create the barrel**

```ts
// src/providers/whisper/index.ts
export { whisperGroqProvider } from './groq'
export { whisperOpenaiProvider } from './openai'
```

- [ ] **Step 5.2: Register both providers**

Open `/Users/laplace-anon/Git/laplace-cap/src/providers/registry.tsx`. Find:

```ts
import { sonioxAsyncProvider, sonioxStreamingProvider } from './soniox'
import type { AsyncTranscriptionProvider, StreamingSttProvider } from './types'
```

Replace with:

```ts
import { sonioxAsyncProvider, sonioxStreamingProvider } from './soniox'
import type { AsyncTranscriptionProvider, StreamingSttProvider } from './types'
import { whisperGroqProvider, whisperOpenaiProvider } from './whisper'
```

Find:

```ts
export const ASYNC_PROVIDERS: Partial<Record<ProviderId, AsyncTranscriptionProvider>> = {
  soniox: sonioxAsyncProvider,
}
```

Replace with:

```ts
export const ASYNC_PROVIDERS: Partial<Record<ProviderId, AsyncTranscriptionProvider>> = {
  soniox: sonioxAsyncProvider,
  'whisper-openai': whisperOpenaiProvider,
  'whisper-groq': whisperGroqProvider,
}
```

- [ ] **Step 5.3: Verify it compiles**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: succeeds.

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run lint:biome`
Expected: passes. If biome flags import ordering, run `bun run lint:biome --write` and re-stage.

- [ ] **Step 5.4: Commit**

```bash
cd /Users/laplace-anon/Git/laplace-cap
git add src/providers/whisper/index.ts src/providers/registry.tsx
git commit -m "feat(stt): register OpenAI and Groq Whisper in the async provider registry"
```

NO `Co-Authored-By` trailer.

---

## Task 6: Provider config UI

Today `general-settings.tsx` only renders the Soniox API key field. The provider dropdowns from Phase 1 now offer three async choices (Soniox, OpenAI Whisper, Groq Whisper), but Whisper variants have no settings UI for their `apiKey` + `baseUrl`. This task adds a generic config-field renderer driven by `provider.info.configFields`.

**Files:**
- Modify: `/Users/laplace-anon/Git/laplace-cap/src/components/general-settings.tsx`

- [ ] **Step 6.1a: Add the two type imports**

Open `/Users/laplace-anon/Git/laplace-cap/src/components/general-settings.tsx`. Find this line near the top:

```ts
import { listAsyncProviders, listStreamingProviders } from '@/providers/registry'
```

Immediately after it, add:

```ts
import type { AsyncTranscriptionProvider, StreamingSttProvider } from '@/providers/types'
```

Find the line that imports from `useSettings`:

```ts
import { isS3Configured, useSettings } from '@/stores/useSettings'
```

Replace it with:

```ts
import { isS3Configured, type ProviderId, useSettings } from '@/stores/useSettings'
```

- [ ] **Step 6.1b: Add the `ProviderConfigBlock` helper component**

In the same file, after the line `import { Badge } from './ui/badge'` and **before** `export default function GeneralSettings()`, add the helper:

```tsx
type ProviderConfigBlockProps = {
  provider: AsyncTranscriptionProvider | StreamingSttProvider
}

function ProviderConfigBlock({ provider }: ProviderConfigBlockProps) {
  const config = useSettings(s => s.providers[provider.info.id as ProviderId])
  const setProviderConfig = useSettings(s => s.setProviderConfig)
  const [shownKeys, setShownKeys] = useState<Record<string, boolean>>({})

  // Soniox's config is rendered separately (legacy "Soniox Settings" block
  // below) — skip here to avoid double rendering.
  if (provider.info.id === 'soniox') return null
  if (provider.info.configFields.length === 0) return null

  return (
    <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
      {provider.info.configFields.map(field => {
        const value = ((config as Record<string, string | undefined>)?.[field.key] ?? '') as string
        const isSecret = field.type === 'apiKey'
        const shown = shownKeys[field.key] ?? false
        const fieldId = `${provider.info.id}-${field.key}`

        return (
          <Field key={fieldId} orientation='vertical'>
            <FieldLabel htmlFor={fieldId}>{field.label}</FieldLabel>
            {isSecret ? (
              <InputGroup>
                <InputGroupInput
                  id={fieldId}
                  type={shown ? 'text' : 'password'}
                  placeholder={field.placeholder}
                  value={value}
                  onChange={e =>
                    setProviderConfig(provider.info.id as ProviderId, { [field.key]: e.target.value })
                  }
                  className='font-mono'
                />
                <InputGroupAddon align='inline-end'>
                  <InputGroupButton
                    size='icon-xs'
                    onClick={() => setShownKeys(prev => ({ ...prev, [field.key]: !prev[field.key] }))}
                    aria-label={shown ? 'Hide value' : 'Show value'}
                  >
                    {shown ? <IconEyeOff /> : <IconEye />}
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            ) : (
              <Input
                id={fieldId}
                type='text'
                placeholder={field.placeholder}
                value={value}
                onChange={e =>
                  setProviderConfig(provider.info.id as ProviderId, { [field.key]: e.target.value })
                }
                className='font-mono'
              />
            )}
            {field.description && <FieldDescription>{field.description}</FieldDescription>}
          </Field>
        )
      })}
    </div>
  )
}
```

- [ ] **Step 6.2: Render `<ProviderConfigBlock>` for each non-Soniox provider**

In the same file, find this block (after the two provider dropdowns):

```tsx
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
```

Immediately after the closing `</div>`, insert:

```tsx
      {streamingProviders
        .filter(p => p.info.id === activeSttProviderId)
        .map(p => (
          <ProviderConfigBlock key={`stt-${p.info.id}`} provider={p} />
        ))}
      {asyncProviders
        .filter(p => p.info.id === activeAsyncProviderId && p.info.id !== activeSttProviderId)
        .map(p => (
          <ProviderConfigBlock key={`async-${p.info.id}`} provider={p} />
        ))}
```

This renders the active streaming provider's config fields, then the active async provider's config fields **only if** it's a different provider (so we don't double-render when both dropdowns point at Soniox or at the same multi-mode provider). The `Soniox` entry returns `null` from `ProviderConfigBlock` because its config is rendered by the legacy "Soniox Settings" block already on the page.

- [ ] **Step 6.3: Verify the build + lint pass**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run build`
Expected: succeeds.

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun run lint:biome`
Expected: passes. If biome auto-fixes import ordering, run `bun run lint:biome --write` and re-stage.

- [ ] **Step 6.4: Commit**

```bash
cd /Users/laplace-anon/Git/laplace-cap
git add src/components/general-settings.tsx
git commit -m "feat(stt): render active provider config fields generically

Adds ProviderConfigBlock that drives the API-key + base-URL inputs from
provider.info.configFields. Soniox keeps its bespoke 'Soniox Settings'
block (returns null from the generic block to avoid double rendering);
Whisper variants now get a proper API key + base URL UI."
```

NO `Co-Authored-By` trailer.

---

## Task 7: Smoke test

This is the user-acceptance gate.

**Files:** none.

- [ ] **Step 7.1: Start the dev server**

Run: `cd /Users/laplace-anon/Git/laplace-cap && bun dev`
Expected: server starts on 5001 (or another port if 5001 is taken). Open the URL.

- [ ] **Step 7.2: Provider dropdown sanity**

Settings → STT Provider section. Expected dropdown contents:
- Real-time provider: **Soniox** (only option — Phase 1 still hasn't added streaming providers).
- Async (subtitle) provider: **Soniox**, **OpenAI Whisper**, **Groq Whisper**.

- [ ] **Step 7.3: Switching providers shows the right config UI**

Pick **OpenAI Whisper** in the Async dropdown. Below the dropdowns:
- A new "OpenAI API Key" field with placeholder `sk-...`
- A "Base URL" field with placeholder `https://api.openai.com/v1`

The legacy "Soniox Settings" block still appears below (separate section) — that's intentional.

Type a fake key like `sk-foo` and a base URL, switch to **Groq Whisper**. Expected:
- The OpenAI fields stay populated when you come back (settings persist per provider).
- The Groq fields are empty (different namespace).

- [ ] **Step 7.4: Generate Subtitles end-to-end with OpenAI Whisper**

Paste a real OpenAI API key. Navigate to Generate Subtitles. Expected:
- Model dropdown shows `whisper-1` only.
- Speaker Diarization toggle is disabled with a tooltip "OpenAI Whisper does not support speaker diarization."
- Language Identification toggle is enabled (Whisper does return a `language` field, so we set this capability to `true`).
- Drop a short (≤25 MB) audio file (MP3, M4A, or WAV).
- Click Generate.
- Status flow: uploading → transcribing → completed.
- "View Transcript" opens the editor; words are timed.
- Past Transcriptions shows the new entry tagged with the OpenAI model.

- [ ] **Step 7.5: IndexedDB persistence**

Open browser DevTools → Application → IndexedDB → `laplace-cap-job-history` → `jobs`. Expected:
- One row per completed transcription.
- Each row has `providerId: 'whisper-openai'` (or `'whisper-groq'`), `status: 'completed'`, a populated `transcript` object.

Reload the page. Past Transcriptions should still show the entries (they're sourced from IndexedDB, not from the OpenAI API).

- [ ] **Step 7.6: Delete a Whisper job**

Click the trash icon on a completed entry. Confirm. Expected:
- Row vanishes from the list.
- Refresh DevTools → IndexedDB → `jobs`: the corresponding row is gone.

- [ ] **Step 7.7: Switch back to Soniox**

Switch the async provider back to **Soniox**. Past Transcriptions reloads from the Soniox API and shows your pre-existing Soniox jobs (none of the Whisper jobs).

- [ ] **Step 7.8: Repeat with Groq Whisper**

If you have a Groq key handy: pick **Groq Whisper**, paste the key, transcribe a short clip with model `whisper-large-v3-turbo`. Expect the same behavior as OpenAI.

- [ ] **Step 7.9: Oversized file**

Drop a >25 MB file. Expected: an immediate error like *"OpenAI Whisper rejects files larger than 25 MB. Your file is X.X MB. Consider compressing the audio..."*. The error fires before the network request.

---

## Self-review notes

**Spec coverage check:**

| Spec section | Phase 2 task(s) |
|---|---|
| §6 hybrid history store (IndexedDB for non-server-history providers) | Tasks 1, 2 (factory uses it), 7.5 (verify) |
| §6 OpenAI / Groq mirror their jobs to IndexedDB | Tasks 2, 3, 4 |
| §7 SDK strategy — raw fetch for OpenAI/Groq | Task 2 (raw `fetch` in factory) |
| §7 OpenAI uses `baseUrl` to also serve Groq via the same adapter | Tasks 3, 4 share `createWhisperAdapter` |
| §8 Phase 2 — first new adapter (OpenAI Whisper) | All tasks |

**Risk flags:**

- **Phase 2 deliberately skips chunking for Whisper.** A 30-minute MP3 will error out (over 25 MB). If users hit this often, a Phase 3 follow-up should add per-provider `chunkDurationSec` and route Whisper through the existing chunk pipeline with a smaller (~10 min) chunk size. The current `maxDurationSec: 1500` is a rough proxy.
- **Stuck "processing" rows.** If a user closes the tab mid-transcription, the IndexedDB row remains `status: 'processing'` forever. Users can delete it manually. A Phase 3 task could mark "processing > 1 hour old" as error on app load.
- **No S3 audioUrl for Whisper.** The editor falls back to the local `File` object via `localMediaFile` in the editor payload. URL-sourced jobs do record the original URL on the IndexedDB row (so reopening a URL job re-streams from the source URL).
- **`crypto.randomUUID()` requires a secure context** (HTTPS or localhost). Dev server is on localhost so this is fine; production deployment should be HTTPS.
- **Whisper's word-level timestamps are approximate.** Word boundaries don't always match natural pauses. Acceptable for most use cases; flag if word-by-word editor highlighting feels off.

**Type consistency check:**

- `StoredJob extends Transcription` with two extra fields (`providerId`, `transcript`). The `toTranscriptionRow` helper strips the extras. ✓
- `WhisperResponse.words` is optional; `normalizeTokens` handles the absent case. ✓
- `crypto.randomUUID()` returns a `string` (`Uuid`); the field is typed `string` in `StoredJob.id`. ✓
- `provider.info.id as ProviderId` cast is consistent with how Phase 1 handled this (`ProviderInfo.id: string` vs the typed `ProviderId` union). ✓
