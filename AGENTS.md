# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Package manager is **bun** (`packageManager: bun@1.3.13`).

```bash
bun install
bun dev                 # vite dev server on port 5001
bun run build           # helper:build → tsc -b --noEmit → vite build
bun run preview         # serve dist/ on port 5001
bun run lint            # eslint (react-hooks rules only)
bun run lint:biome      # biome check — formatting + the real lint ruleset
bun run helper:dev      # dev the userscript package alone
bun run helper:build    # build userscript into ../public/
```

There is no test runner configured — `test/` is empty and there is no test script. Don't invent
one unless asked.

Typecheck alone: `bunx tsc -b --noEmit`.

## What this is

A **100% client-side SPA** (Vite + React 19 + wouter), deployed to Vercel as static files with a
catch-all rewrite to `index.html` (`vercel.json`). There is no backend in this repo. All work —
MP4 demuxing, waveform peaks, transcript merging — runs in the browser, and all credentials live
in the user's `localStorage`.

External services it talks to directly: Soniox (STT), an OpenAI-compatible LLM endpoint
(user-supplied), the user's own S3 bucket (optional, for handing audio URLs to Soniox), and
LAPLACE-operated workers that proxy Bilibili / Shazam / NetEase APIs (hosts in `src/lib/const.ts`).

Routes: `/` (tabbed main app), `/editor` (media editor), `/bili-probe` (a scratch page for
reverse-engineering the Bilibili player — intentionally not wired into the product).

## Two packages, one build

- **root** — the app.
- **`helper/`** — a Tampermonkey userscript ("LAPLACE Cap Helper") with its own `package.json`,
  `bun.lock`, and vite config. Built via `vite-plugin-monkey` and emitted **straight into the root
  `public/`** as `laplace-cap-helper.user.js` + `.meta.js` (both gitignored). Vite serves
  `public/*` in dev and copies it into `dist/` on build, so no plugin glue is needed on the root
  side.

`helper/vite.config.ts` sets `emptyOutDir: false` deliberately — it writes into the app's asset
directory, and clearing it would wipe `favicon.svg`, `ncm/afp.worker.js`, etc. `PROD_HOST` and the
userscript `@version` (from `helper/package.json`) are baked in at build time.

Adding a site to the helper: add URL globs to `helper/src/sites/manifests.ts` (which is also read
by `helper/vite.config.ts` to generate the `@match` header — keep it free of DOM/`GM_*` imports so
Node can evaluate it), implement a `SiteAdapter` under `helper/src/sites/`, and register it in
`helper/src/sites/index.ts`.

## Architecture

### Provider abstraction (`src/providers/`)

STT is pluggable. `types.ts` defines the two contracts — `StreamingSttProvider` (live mic) and
`AsyncTranscriptionProvider` (file/URL batch) — plus a shared `ProviderCapabilities` flag set that
the UI reads to gate controls (translation, diarization, language hints, …). `registry.tsx` maps a
`ProviderId` from settings to an adapter and falls back to `soniox` with a console warning when an
id has no adapter registered.

Only **Soniox** is implemented today. The `ProviderId` union in `src/stores/useSettings.ts` already
reserves ids for Whisper/Deepgram/AssemblyAI so callers can be exhaustive; adding a provider means
writing an adapter and adding it to the two maps in `registry.tsx` — nothing else should need to
change.

Streaming providers expose a `Wrapper` render-prop because some SDKs (Soniox) need React context;
`<ActiveStreamingProviderWrapper>` renders the active one, and `useSession` must be called inside it.

### Transcript data model

Everything normalizes to a flat `TranscriptToken[]` (text + `start_ms`/`end_ms` + optional
`speaker`/`language`/`translation_status`), regardless of whether it came from Soniox, an imported
SRT, or a Bilibili AI subtitle track. Display segments are _derived_, never stored:

- `lib/transcript.ts` — `groupTokensIntoSegments()` (gap + sentence-end + speaker-change
  heuristics; `preserveSegments` maps 1:1 for SRT-style sources where cues must not merge) and
  `filterSegments()` (search-string syntax, supports `speaker:name` and negation).
- `lib/transcript-srt.ts` — `tokensToSRT()` for export.

Tokens with `translation_status === 'translation'` are interleaved in the same array and must be
skipped anywhere you're treating tokens as source text.

### Playback: `MediaPlayerHandle`

`src/hooks/useMediaPlayer.ts` declares a structural interface implemented by **two** drivers:
`useMediaPlayer` (a real `<video>`) and `useBiliBridge` (a cross-origin Bilibili iframe driven over
postMessage). `MediaControls`, `ClipsManager`, `useTranscriptViewer`, and the karaoke highlighting
all consume the handle, so they work identically against either. When adding a driver, note that
`mediaEl` may be `null`, `detectedFps`/`rawFps` may stay `null` (consumers fall back to
`effectiveFps = 30`), and `buffered` may stay `0`.

The bridge wire protocol (`ns: 'laplace-cap'`, `<cmd>` → `<cmd>:reply`) is documented in both
`src/hooks/useBiliBridge.ts` and `helper/src/main.ts`. `BiliSubtitleMeta` is declared in both
packages — **keep the two definitions in sync**.

### MP4 clipping (`src/lib/mp4-clip.ts`)

Remuxes (never transcodes) using `mp4box`, reading local files via `File.slice()` and remote files
via HTTP `Range` requests. Two exits: `extractMp4Clip()` builds in memory (capped at
`FALLBACK_SIZE_LIMIT`, 500 MB) and `extractMp4ClipToStream()` streams through the File System
Access API. This module is the shared engine behind three unrelated features:

- clip export (`useClipExport`),
- audio chunking for long files (`lib/chunk-transcription.ts` — Soniox caps at 5 h, so files are
  split at 4.5 h with a 30 s seam overlap and merged back with de-duplication),
- Shazam PCM extraction (`lib/audio-extract.ts`).

### State and persistence

Three tiers, each with a distinct job:

- **`useSettings`** (zustand + `persist`, localStorage key `caption-settings`) — one flat store
  holding essentially all configuration, including API keys and S3 credentials. It is **versioned
  (currently 2) with a `migrate` function**; renaming or restructuring a persisted field requires
  bumping the version and extending `migrate`, or existing users lose settings.
- **Dexie / IndexedDB** (`src/lib/db.ts`, database `laplace-cap`, **schema version 4**) — `clips`,
  `waveforms` (cached peak data), `recentItems`. Schema changes append a new
  `db.version(n).stores({...})` block; never edit an existing one. `recentItems` is in IndexedDB
  specifically because it stores `FileSystemFileHandle`s, which are structured-cloneable but not
  JSON-serializable — that handle is what makes "Open Recent" re-open a local file instead of just
  re-opening the picker.
- **`useEditorPayload`** — transient, non-persisted hand-off to `/editor` for things that can't go
  in a query string (parsed transcripts, `File` objects). Deep links use `/editor` search params
  (zod-validated with `.catch(undefined)` in `src/routes/editor/index.tsx`); in-app navigation uses
  this store and clears it on unmount.

Speaker renames are a fourth, ad-hoc tier: `localStorage` under `speaker-names:<transcriptId>`
(`src/lib/speaker.ts`).

## Conventions and gotchas

- **Biome is the source of truth for style**, not ESLint. Single quotes (JSX too), no semicolons,
  120-col, 2-space, ES5 trailing commas. ESLint carries only the js/ts recommended presets plus
  `react-hooks` and `react-refresh` — it has no formatting opinion here.
- Biome's `organizeImports` uses a **custom group order** (`biome.jsonc`): externals → types →
  `@/types` → `@/lib` → `@/stores` → `@/hooks` → `@/components` → rest, each separated by a blank
  line. Those blank-line-separated import blocks you see everywhere are machine-generated — run
  `bun run lint:biome --write` rather than hand-sorting.
- Path alias `@/` → `src/`.
- `cn()` is imported straight from the **`cn` package** (`import { cn } from 'cn'`), a drop-in for
  clsx + tailwind-merge; there is no local wrapper. `components.json` points `aliases.utils` at
  `cn`, so components added via the shadcn CLI already import it from there.
- **`'use client'` directives are vestigial** (this project started life as Next.js — see the
  leftover `.next/` and `rsc: true` in `components.json`). They do nothing under Vite; don't add
  them to new files and don't read meaning into existing ones.
- UI is shadcn "new-york" over the unified `radix-ui` package with Tabler icons. Tailwind v4,
  CSS-first: there is no `tailwind.config`. Theme tokens live in `src/styles/kladewind.css` (an
  oklch-based palette driven by `--*-l/-c/-h` variables) and `schemes.css`, imported from
  `globals.css`.
- **`.env.example` advertises `VITE_SONIOX_API_KEY`, but nothing reads `import.meta.env`.** API
  keys come from the settings store at runtime. The env file is stale.
- `references/` is gitignored scratch code copied from elsewhere, excluded from both Biome and
  ESLint. Not part of the build; read it for context, don't edit it.
- Heavy surfaces are code-split (`lazy()` on the Media Editor / Generate Subtitles / General
  Settings tabs in `App.tsx`, and on `/editor` + `/bili-probe` in `routes/root.tsx`). Keep new
  heavy features behind the same pattern.
- Live STT captions can pop out into a **Document Picture-in-Picture** window
  (`hooks/useDocumentPip.ts`), rendered there with `createPortal`. The window gets a one-time copy
  of the page's stylesheets, so CSS edited under HMR only shows up after reopening it. Code that
  touches DOM inside it must take `ResizeObserver` / `requestAnimationFrame` from
  `el.ownerDocument.defaultView`: the opener's own stop running while its tab is in the background.
- Commits follow conventional-commit style with scopes: `feat(stt):`, `fix(registry):`, `chore:`.
- The **AI Chatter** tab is deprecated (superseded by LAPLACE Chatterbox) and slated for removal —
  prefer not to build on `useAiChatter` / `useViewerChat` / `components/ai-chatter.tsx`.
