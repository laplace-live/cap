---
name: AI Song Detection
overview: Add a "Detect Song" AI action to each clip row that analyzes subtitle text within the clip's time range and sets the clip name to "Artist - Song Name" using the existing LLM infrastructure.
todos:
  - id: llm-function
    content: Add `detectSongFromSubtitles` function to `lib/llm.ts` with a song-detection prompt
    status: completed
  - id: clip-row-handler
    content: Add `handleDetectSong` handler and new dropdown menu item in `components/clip-row.tsx`
    status: completed
isProject: false
---

# AI Song Detection from Subtitles

## Approach

Reuse the existing LLM pipeline (`chatCompletion` in `lib/llm.ts`) and the AI actions dropdown pattern in `clip-row.tsx`. No database schema changes -- detected song info is written to `clip.name` as "Artist - Song Name".

## Changes

### 1. Add `detectSongFromSubtitles` function in `[lib/llm.ts](lib/llm.ts)`

- New function alongside existing `generateClipTitle`
- Accepts subtitle text and LLM config, returns `"Artist - Song Name"` or `null` if no song detected
- Prompt instructs the model to identify song lyrics in the text, infer the song title and artist, and return only the formatted string (or an empty string if no song is found)
- Truncate input to ~2000 chars (same as title generation)

### 2. Add dropdown menu item and handler in `[components/clip-row.tsx](components/clip-row.tsx)`

- Add a `handleDetectSong` async handler (mirrors existing `handleGenerateTitle` pattern)
- Reuse the same `generatingTitle` loading state (or rename to a more generic `generating` state since both actions are mutually exclusive)
- Add a new `DropdownMenuItem` labeled "Detect Song from Subtitles" with an `IconMusic` icon
- When no song is detected, show a toast notification ("No song detected in this clip")
- On success, update `clip.name` via `onUpdate(clip.id, { name: result })`

### 3. Import `IconMusic` from `@tabler/icons-react`

Already used elsewhere in the project; just add to the import in `clip-row.tsx`.

## Data flow

```mermaid
sequenceDiagram
    participant User
    participant ClipRow
    participant LLM as lib/llm.ts
    participant API as LLM API

    User->>ClipRow: Click "Detect Song from Subtitles"
    ClipRow->>ClipRow: Extract subtitle text from tokens in clip range
    ClipRow->>LLM: detectSongFromSubtitles(text, config)
    LLM->>API: chatCompletion with song-detection prompt
    API-->>LLM: "Artist - Song Name" or ""
    LLM-->>ClipRow: result string or null
    alt Song detected
        ClipRow->>ClipRow: onUpdate(clip.id, { name: result })
    else No song found
        ClipRow->>ClipRow: Show toast "No song detected"
    end
```

## No changes needed

- No DB migration (using existing `name` field)
- No settings changes (reuses existing `aiChatterLlm*` settings)
- No new dependencies
