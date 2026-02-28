---
name: Transcript inline editing
overview: Add token-level inline editing to transcript text so users can fix Soniox transcription errors while preserving karaoke word-by-word highlighting. Edits are persisted to localStorage and flow through to segments, karaoke, and exports.
todos:
  - id: storage
    content: Create lib/transcript-edits.ts with load/save/apply functions for token-level overrides (mirror speaker.ts pattern)
    status: completed
  - id: hook
    content: Update useTranscriptViewer to manage tokenEdits state, produce editedTokens memo, derive segments and exports from it
    status: completed
  - id: token-text
    content: Create EditableTokenText component to render non-active segments as individual token spans with per-word editing
    status: completed
  - id: karaoke
    content: Update KaraokeText to support per-word editing via double-click popover (replacing the seek-on-double-click)
    status: completed
  - id: media-editor
    content: Wire new props (tokenEdits, onEditToken) through MediaEditor to SegmentRow
    status: completed
isProject: false
---

# Transcript Inline Editing (Token-Level)

## Core Idea

Edit at the **token level** so that the `editedTokens` array replaces raw tokens upstream of everything — segment grouping, karaoke rendering, and exports all consume the same edited data. Karaoke word-by-word highlighting is fully preserved.

```mermaid
flowchart LR
  Raw["Raw tokens from Soniox"]
  Overrides["Token edits from localStorage"]
  Edited["editedTokens (memo)"]
  Segments["groupTokensIntoSegments()"]
  Karaoke["KaraokeText"]
  ExportSRT["SRT export"]
  ExportTXT["TXT export"]

  Raw --> Edited
  Overrides --> Edited
  Edited --> Segments
  Edited --> Karaoke
  Edited --> ExportSRT
  Edited --> ExportTXT
```

## Storage: `lib/transcript-edits.ts` (new)

Mirror the pattern of `[lib/speaker.ts](lib/speaker.ts)`:

- `loadTokenEdits(transcriptId: string): Record<number, string>` — reads `token-edits:{id}` from localStorage
- `saveTokenEdits(transcriptId: string, edits: Record<number, string>)` — writes/removes the key
- `applyTokenEdits(tokens: TranscriptToken[], edits: Record<number, string>): TranscriptToken[]` — returns a new array with `.text` overridden where edits exist (shallow clone tokens only when changed)

Key is the **token index** in the original array, value is the replacement text string.

## Hook: `[hooks/useTranscriptViewer.ts](hooks/useTranscriptViewer.ts)`

- Add `tokenEdits` state initialized from `loadTokenEdits(transcript.id)`
- Create `editedTokens` memo: `applyTokenEdits(rawTokens, tokenEdits)` — a new `TranscriptToken[]` with overridden text
- Replace current `tokens` usage with `editedTokens`:
  - `segments` are derived from `editedTokens` via `groupTokensIntoSegments(editedTokens, ...)`
  - `handleDownloadSRT` uses `tokensToSRT(editedTokens)`
  - `handleDownloadTXT` already uses `segments` (which now derive from edited tokens)
- Add `handleEditToken(tokenIndex: number, newText: string)` callback — updates state + persists. If `newText` matches the original token's text, remove the override
- Return `tokenEdits`, `editedTokens`, and `handleEditToken`

## UI: Token-level editing in `[components/transcript-segment.tsx](components/transcript-segment.tsx)`

### New component: `EditableTokenText`

Renders a non-active segment as individual token `<span>` elements (like a KaraokeText without timing). Each token span:

- Displays the token text (with search highlight support via `HighlightedText`)
- Shows a subtle cursor/underline on hover to indicate editability
- On double-click: opens a small inline `<input>` (or Popover) positioned at that word for editing
- Edited tokens get a visual indicator (e.g., subtle underline or background tint)

Props:

```typescript
{
  allTokens: TranscriptToken[]
  startIdx: number
  endIdx: number
  highlights: string[]
  tokenEdits: Record<number, string>
  onEditToken: (tokenIndex: number, newText: string) => void
}
```

### Updates to `KaraokeText`

Currently, double-click on a karaoke token seeks audio to that word's timestamp. Change this:

- **Double-click** a token: open an inline edit input/popover for that word (same as `EditableTokenText`)
- **Single click** a token: seek audio to that word's timestamp (move the seek behavior from double-click to single click — this is arguably more intuitive anyway)

Add new props: `tokenEdits`, `onEditToken` (same as `EditableTokenText`).

### Shared `TokenEditPopover` component

A small popover/inline-input used by both `EditableTokenText` and `KaraokeText`:

- Anchored to the double-clicked token span
- Contains an `<input>` pre-filled with the current token text
- Enter to save, Escape to cancel
- Auto-focuses and selects all text on open

### Updates to `SegmentRow`

- New props: `tokenEdits?: Record<number, string>`, `onEditToken?: (tokenIndex: number, newText: string) => void`
- Non-active segments: render `EditableTokenText` instead of `HighlightedText` (when `onEditToken` is provided)
- Active segments: pass `tokenEdits` and `onEditToken` through to `KaraokeText`
- The `<p>` wrapper's `onDoubleClick` for seeking is removed (seeking now handled per-token or via timestamp click)

## `[components/media-editor.tsx](components/media-editor.tsx)` wiring

Pass `tokenEdits` and `handleEditToken` from `useTranscriptViewer` through to each `SegmentRow`:

```tsx
<SegmentRow
  ...existing props...
  tokenEdits={tokenEdits}
  onEditToken={handleEditToken}
/>
```

## Key Decisions

- **Token-level editing**: Each token retains its timing (`start_ms`, `end_ms`), so karaoke highlighting works naturally even after editing the word text
- **localStorage persistence**: Same pattern as speaker names, keyed by transcript ID
- **Single click to seek in karaoke** (previously double-click): frees double-click for editing across both active and non-active segments
- **No full-segment textarea**: Per-word editing is actually more natural for fixing transcription errors (typically one or two wrong words), and avoids complex text-to-token realignment
- **Edited token indicator**: Subtle visual cue (e.g., dotted underline) on tokens that have been edited, so the user knows which words were manually corrected
