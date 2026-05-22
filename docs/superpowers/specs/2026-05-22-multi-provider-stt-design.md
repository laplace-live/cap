# Multi-Provider STT & Subtitle Generation — Design Spec

**Date:** 2026-05-22
**Status:** Approved, ready for implementation plan

## Goal

Refactor the speech-to-text (real-time) and subtitle generation (async transcription) features so additional providers can be added alongside Soniox. Target providers across three categories:

- **OpenAI/Groq Whisper** — async only, REST, no diarization
- **Deepgram / AssemblyAI** — full parity (streaming + async, diarization, language ID)
- **Local in-browser Whisper** — async only, runs entirely client-side, no API key

## Non-goals

- Replacing Soniox or its `@soniox/react` SDK
- Aggregating jobs from multiple providers into one unified list
- Cloud SDKs requiring service accounts (Azure / Google / AWS) — out of scope for v1

---

## 1. Architecture

A new `src/providers/` directory introduces a thin provider abstraction. Two parallel interfaces:

- **`StreamingSttProvider`** — drives the live caption flow (open connection → push mic audio → emit token events → handle reconnect)
- **`AsyncTranscriptionProvider`** — drives the file/URL flow (submit → poll/wait → fetch transcript → list/delete history)

Each provider lives in its own folder under `src/providers/<id>/` and exports both interfaces if it supports them. A **provider registry** lists them with **capability descriptors** that drive UI behavior.

The existing hooks ([useSpeechToText](../../../src/hooks/useSpeechToText.ts), [useAsyncTranscription](../../../src/hooks/useAsyncTranscription.ts), [useTranscriptionList](../../../src/hooks/useTranscriptionList.ts), [useModels](../../../src/hooks/useModels.ts)) keep their public API unchanged. Internally they look up the active provider and delegate.

The canonical token shape stays `TranscriptToken` as already defined in [useAsyncTranscription.ts:26](../../../src/hooks/useAsyncTranscription.ts#L26). Adapters map vendor-specific responses into it, so consumers ([transcription-list](../../../src/components/transcription-list.tsx), [transcript.ts](../../../src/lib/transcript.ts), SRT export) continue to work unchanged.

---

## 2. Settings & store

`useSettings` is reshaped from flat Soniox-specific keys to a namespaced provider map with two active-provider pointers:

```ts
activeSttProviderId: 'soniox' | 'deepgram' | 'assemblyai' | ...
activeAsyncProviderId: 'soniox' | 'whisper-openai' | 'whisper-groq' | 'local-whisper' | ...

providers: {
  soniox:           { apiKey, sttModel, asyncModel }
  deepgram:         { apiKey, sttModel, asyncModel }
  assemblyai:       { apiKey, sttModel, asyncModel }
  'whisper-openai': { apiKey, baseUrl, model }   // baseUrl defaults to OpenAI's
  'whisper-groq':   { apiKey, baseUrl, model }   // baseUrl defaults to Groq's
  'local-whisper':  { model: 'base' | 'small' | 'medium' | ... }
}
```

`whisper-openai` and `whisper-groq` are **separate settings namespaces** (different services, different API keys), but they **share the same adapter implementation** under the hood — the adapter is parameterized by `baseUrl` and model. The registry exposes both as distinct entries so the dropdown shows "OpenAI Whisper" and "Groq Whisper" separately.

All providers' configs persist independently — switching does not lose API keys.

Capability-driven settings (translation, language hints, diarization, context, etc.) stay at the top level. They describe **what the user wants**, not which provider. The active provider's adapter ignores anything it can't honor; the UI surfaces this via disabled controls (§5).

### Migration

Persisted-state version is bumped to `2` in the Zustand `persist` middleware:

- `sonioxApiKey` → `providers.soniox.apiKey`
- `sonioxSttModel` → `providers.soniox.sttModel`
- `sonioxAsyncModel` → `providers.soniox.asyncModel`
- `activeSttProviderId` defaults to `'soniox'`
- `activeAsyncProviderId` defaults to `'soniox'`

Existing users see no behavioral change on first load after the upgrade.

---

## 3. Provider interfaces

```ts
// src/providers/types.ts

export type ProviderCapabilities = {
  translation: boolean;
  diarization: boolean;
  languageHints: boolean;
  languageId: boolean;
  context: boolean;
  endpointDetection: boolean; // streaming only
  serverHistory: boolean; // false → use local IndexedDB history
  maxDurationSec?: number; // drives chunking decision for async
};

export type ConfigFieldSpec = {
  key: string;
  label: string;
  type: "apiKey" | "text" | "select" | "url";
  placeholder?: string;
  options?: { value: string; label: string }[];
};

export type ProviderInfo = {
  id: string; // 'soniox', 'deepgram', ...
  label: string; // 'Soniox'
  needsApiKey: boolean;
  configFields: ConfigFieldSpec[];
};

// Streaming
export interface StreamingSttProvider {
  info: ProviderInfo;
  capabilities: ProviderCapabilities;
  useSession(opts: StreamingStartOpts): StreamingSession;
}

export interface StreamingSession {
  state: TranscriptionState;
  start(): void;
  stop(): Promise<void>;
  cancel(): void;
}

// Async
export interface AsyncTranscriptionProvider {
  info: ProviderInfo;
  capabilities: ProviderCapabilities;
  transcribeFile(
    file: File,
    opts: StartOptions,
    signal: AbortSignal,
  ): Promise<TranscriptResult>;
  transcribeUrl(
    url: string,
    opts: StartOptions,
    signal: AbortSignal,
  ): Promise<TranscriptResult>;
  listJobs(): Promise<Transcription[]>;
  deleteJob(id: string): Promise<void>;
  getTranscript(id: string): Promise<TranscriptResult>;
  listModels?(): Promise<{ id: string; label: string }[]>;
}
```

### Key decisions

- **Token shape canonicalized** — `TranscriptToken` from [useAsyncTranscription.ts:26](../../../src/hooks/useAsyncTranscription.ts#L26) becomes the cross-provider standard. All adapters normalize into it.
- **Streaming providers expose `useSession`, not `start`** — Soniox's SDK is hook-based (`useRecording`) and cannot be called conditionally. Each provider exports a hook-shaped session factory. The active-provider id is read once per render; switching providers stops the current stream, which is the correct UX.
- **Chunking lives in the hook, not in providers** — [chunk-transcription.ts](../../../src/lib/chunk-transcription.ts) keeps its current home in `useAsyncTranscription`. Chunk decisions are driven by `provider.capabilities.maxDurationSec`. Each chunk calls `provider.transcribeFile` like any other file.
- **`local-whisper`** implements the same `AsyncTranscriptionProvider` interface but runs inference in a Web Worker (Transformers.js) and stores jobs in IndexedDB.

---

## 4. Hook refactor

Hooks retain their **public API**. Component callers do not change. Only internals are rewired.

### `useSpeechToText`

```ts
const provider = useStreamingProvider(activeSttProviderId); // from registry
const session = provider.useSession({
  model,
  languageHints,
  context,
  translation,
  audioSource,
  onResult,
  onEndpoint,
  onError,
  onReconnecting,
});
```

The Soniox adapter wraps `@soniox/react`'s `useRecording` and translates its events to normalized `TranscriptToken` events. Deepgram / AssemblyAI adapters open a `WebSocket`, send mic PCM, and emit the same events.

### `useAsyncTranscription`

- Looks up the active async provider, delegates `transcribeFile` / `transcribeUrl` to it
- Existing chunking pipeline ([useAsyncTranscription.ts:412-459](../../../src/hooks/useAsyncTranscription.ts#L412-L459)) calls `provider.transcribeFile(chunkFile, …)` per chunk
- "Delete leftover jobs on cancel" cleanup ([useAsyncTranscription.ts:232](../../../src/hooks/useAsyncTranscription.ts#L232)) becomes `provider.deleteJob(id)` and is a no-op for local providers

### `useTranscriptionList`

- Calls `provider.listJobs()` against the active async provider
- For local-history-backed providers, this reads from IndexedDB (§6)

### `useModels`

- Becomes per-provider via `provider.listModels?()` — static list for most, REST call for Soniox

---

## 5. UI / capability-aware controls

### Settings panel ([general-settings.tsx](../../../src/components/general-settings.tsx))

- Two dropdowns at the top of the STT section: **"Real-time provider"** and **"Async provider"**
- Below each, a provider-specific config block rendered from `provider.info.configFields` (API key, base URL, model picker)
- All providers' configs persist independently

### Capability-aware toggles ([speech-to-text.tsx](../../../src/components/speech-to-text.tsx), [generate-subtitles.tsx](../../../src/components/generate-subtitles.tsx))

- Each control checks `provider.capabilities.<feature>`
- If unsupported: **rendered disabled, with a tooltip** like _"Translation is not supported by OpenAI Whisper. Available on: Soniox."_
- **Toggle state is preserved** — switching back re-enables the toggle in its previous state, no data loss
- A small `<ProviderBadge>` next to the action button shows which provider will run ("Run with Soniox" / "Run with Local Whisper")

### Past Transcriptions ([transcription-list.tsx](../../../src/components/transcription-list.tsx))

- Each row shows a provider badge
- Header dropdown filters by provider (default: current async provider)
- For local-history-backed providers, jobs come from IndexedDB (§6)

---

## 6. Past transcriptions: hybrid history store

A new module `src/lib/job-history.ts` exposes a single IndexedDB-backed store using the existing `Transcription` shape ([useAsyncTranscription.ts:58](../../../src/hooks/useAsyncTranscription.ts#L58)).

### Per-provider behavior

| Provider       | `serverHistory` | List source      | Notes                                               |
| -------------- | --------------- | ---------------- | --------------------------------------------------- |
| Soniox         | `true`          | Provider REST    | Current behavior                                    |
| Deepgram       | `true`          | Provider REST    | If supported by their API                           |
| AssemblyAI     | `true`          | Provider REST    | If supported by their API                           |
| OpenAI Whisper | `false`         | IndexedDB mirror | No list endpoint — adapter writes every job locally |
| Groq Whisper   | `false`         | IndexedDB mirror | Same as OpenAI                                      |
| Local Whisper  | `false`         | IndexedDB only   | All state lives locally                             |

### IndexedDB schema (single store, `transcriptions`)

```
{
  id: string,
  providerId: string,
  status: 'queued' | 'processing' | 'completed' | 'error',
  createdAt: number,
  filename: string,
  audioUrl?: string,
  audioDurationMs?: number,
  languageHints?: string[],
  transcript?: TranscriptResult,   // cached for offline / no-list providers
  errorMessage?: string,
}
```

### Decisions

- **Mirror OpenAI/Groq jobs to IndexedDB even though they're stateless** — users expect "where's the transcription I made 10 minutes ago?" to work
- Adapter is responsible for mirror writes; the hook stays agnostic
- For server-history providers, IndexedDB is **not** used as a cache; we always read from the provider for authority

---

## 7. SDK strategy (hybrid per-provider)

Bundling 3-4 vendor SDKs into a browser app is heavy. Use SDKs only when they earn their weight.

| Provider       | Async                                                                      | Streaming                                                  |
| -------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Soniox         | raw `fetch` (current)                                                      | keep `@soniox/react` — provides auto-reconnect + buffering |
| OpenAI Whisper | raw `fetch`                                                                | n/a                                                        |
| Groq Whisper   | raw `fetch` (shares the `whisper-openai` adapter with different `baseUrl`) | n/a                                                        |
| Deepgram       | raw `fetch`                                                                | raw `WebSocket` (small JSON-over-WS protocol)              |
| AssemblyAI     | raw `fetch`                                                                | raw `WebSocket`                                            |
| Local Whisper  | `@huggingface/transformers`                                                | n/a                                                        |

The interface from §3 hides SDK choices. We can swap a raw adapter for an SDK later if maintenance becomes painful.

---

## 8. Phased rollout

Five phases, each shippable and reviewable on its own.

| Phase                                 | Scope                                                                                                                                                                         | User-visible change                    |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| **1. Abstraction landing**            | Build `src/providers/` interfaces + registry; refactor Soniox into an adapter; reshape settings store with migration; wire capability flags into UI (only Soniox in dropdown) | None — feature-parity refactor         |
| **2. OpenAI Whisper (async)**         | First new adapter — smallest scope. Validates async interface + IndexedDB job-history mirror. Register `whisper-groq` as a second entry sharing the same adapter              | New async provider (×2: OpenAI + Groq) |
| **3. Local Whisper (async)**          | Transformers.js in a Web Worker. IndexedDB-only history. Validates "no API key + local storage" flow end-to-end                                                               | New offline async provider             |
| **4. Deepgram (streaming + async)**   | First non-Soniox streaming adapter. Validates `WebSocket` session abstraction                                                                                                 | New STT + async provider               |
| **5. AssemblyAI (streaming + async)** | Mostly repeats Phase 4                                                                                                                                                        | New STT + async provider               |

**Phase 1 ships zero new providers** — deliberate. It de-risks everything else by proving the abstraction holds for the only provider we already have.

---

## File layout (after Phase 1)

```
src/providers/
  types.ts                       # interfaces, capabilities, config field specs
  registry.ts                    # all providers, exported maps for streaming/async
  soniox/
    index.ts                     # exports streaming + async + info + capabilities
    streaming.ts                 # useSession wrapper around @soniox/react
    async.ts                     # REST adapter (moved from useAsyncTranscription.ts)
    models.ts                    # listModels via Soniox REST
src/lib/
  job-history.ts                 # IndexedDB store (added Phase 2)
```

Phases 2-5 add sibling directories under `src/providers/` without touching the rest.

---

## Open questions resolved during design

- **Multiple providers selectable per task?** → No. Two global active providers (one for streaming, one for async). Simplest UX.
- **What to do with features the active provider can't support?** → Show the control as **disabled** with a tooltip explaining which providers support it. Preserve the underlying state value so switching back restores it.
- **Should past transcriptions aggregate across providers?** → No. Show the active async provider's list. Each row carries a provider badge. Local providers use IndexedDB.
- **Use vendor SDKs or roll our own?** → Hybrid per-provider. Raw `fetch`/`WebSocket` by default; SDK when it provides meaningful value (Soniox's reconnect/buffering, Transformers.js for local model runtime).

---

## Success criteria

- Existing Soniox users see no functional change after Phase 1 lands
- Adding a new async provider requires only writing one file under `src/providers/<id>/` plus a registry entry
- Switching providers in settings does not lose any other provider's config, nor any toggle state (translation, diarization, language hints, etc.)
- Past Transcriptions correctly shows server-side jobs for cloud providers and IndexedDB-only jobs for local/stateless providers
- Capability-disabled controls are visually obvious and surface the supported-provider list via tooltip
