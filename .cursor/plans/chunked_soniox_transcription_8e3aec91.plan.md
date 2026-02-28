---
name: Chunked Soniox Transcription
overview: Split media files exceeding Soniox's 5-hour (300-minute) limit into smaller chunks, transcribe each independently, then merge results with properly offset timestamps.
todos:
  - id: duration-util
    content: Create `lib/media-duration.ts` with `getMediaDuration(file)` helper using HTMLMediaElement
    status: completed
  - id: chunk-utils
    content: Create `lib/chunk-transcription.ts` with `computeChunkRanges()`, `extractAudioChunk()`, and `mergeChunkedResults()`
    status: completed
  - id: hook-chunked
    content: Extend `useAsyncTranscription` hook with chunked transcription flow and granular progress tracking
    status: completed
  - id: ui-update
    content: Update `generate-subtitles.tsx` to detect duration, warn for non-MP4 files >5h, and show chunk progress
    status: completed
isProject: false
---

# Chunked Transcription for Files Exceeding Soniox's 5-Hour Limit

## Feasibility Assessment

**Yes, this is fully feasible.** The codebase already has the key building block: `extractMp4Clip()` in [lib/mp4-clip.ts](lib/mp4-clip.ts) can extract time-range audio clips from MP4/M4A files. The Soniox API treats each upload as an independent transcription job, so we can upload N chunks and merge the results client-side.

## Architecture

```mermaid
flowchart TD
    FileInput["User drops file"] --> DurationCheck{"Duration > 270 min?"}
    DurationCheck -->|No| SinglePath["Existing single-file flow"]
    DurationCheck -->|Yes| ChunkSplit["Split into ~270-min chunks\n(with 30s overlap)"]
    ChunkSplit --> Chunk1["Chunk 1: 0:00 - 4:30:30"]
    ChunkSplit --> Chunk2["Chunk 2: 4:30:00 - 9:00:30"]
    ChunkSplit --> ChunkN["Chunk N: ..."]
    Chunk1 --> Upload1["Upload + Transcribe"]
    Chunk2 --> Upload2["Upload + Transcribe"]
    ChunkN --> UploadN["Upload + Transcribe"]
    Upload1 --> Merge["Merge results:\noffset timestamps + deduplicate overlap"]
    Upload2 --> Merge
    UploadN --> Merge
    Merge --> FinalResult["Combined TranscriptResult"]
```

## Key Design Decisions

### Chunk Size and Overlap

- **Chunk duration**: 270 minutes (4.5 hours) -- leaves a 30-minute buffer below the 300-minute hard limit
- **Overlap**: 30 seconds at each boundary to avoid cutting words mid-utterance
- Chunk 1: `[0, 270m + 30s]`, Chunk 2: `[270m, 540m + 30s]`, etc.

### Splitting Strategy (by format)

- **MP4/M4A files**: Use existing `extractMp4Clip()` with `streamMode: 'audio'` to extract audio-only blobs -- already implemented, battle-tested
- **Other formats (MP3, WAV, FLAC, etc.)**: Two options to consider:
  - **Option A (recommended for v1)**: Show a user-facing warning that files >5 hours must be MP4/M4A. The existing file dropzone can guide users
  - **Option B (future)**: Use `OfflineAudioContext` or FFmpeg.wasm to split non-MP4 formats. This adds significant complexity and memory overhead for multi-hour files

### Parallel vs. Sequential Uploads

- **Recommended: Sequential** processing (one chunk at a time). Reasons:
  - Simpler progress reporting (chunk 1/3, 2/3, 3/3)
  - Soniox has a 100 pending transcription limit
  - Lower memory usage (only one chunk blob in memory at a time)
- Could add parallel option later for users who want faster turnaround

### Result Merging

- Each chunk N (starting at `offsetMs`) returns tokens with timestamps relative to chunk start (0-based)
- Add `offsetMs` to each token's `start_ms` and `end_ms`
- In the 30-second overlap zone, deduplicate by dropping tokens from the later chunk whose `start_ms + offset` falls within the prior chunk's timestamp range
- Concatenate all adjusted token arrays into a single `TranscriptResult`

### Speaker Diarization Caveat

- Soniox assigns speaker IDs independently per transcription job (`speaker_0`, `speaker_1`, etc.)
- Across chunks, the same real person may receive different speaker IDs
- **v1**: Accept this limitation and document it. Speaker labels may reset at chunk boundaries
- **Future**: Could add a post-merge heuristic using voice overlap in the 30-second overlap zones

## Implementation Plan

### 1. Duration Detection Utility

Create a helper in a new file `lib/media-duration.ts`:

- Use an `HTMLAudioElement` or `HTMLVideoElement` to read `duration` from the file's metadata
- Returns a `Promise<number>` (duration in seconds)
- Works for all supported formats (browser handles decoding)

### 2. Chunk Splitting Utility

Create `lib/chunk-transcription.ts`:

- `computeChunkRanges(durationSec, chunkSizeSec, overlapSec)` -- returns `{startSec, endSec}[]`
- `extractAudioChunk(file, startSec, endSec, signal?)` -- wraps `extractMp4Clip()` for MP4/M4A, returns `Blob`

### 3. Extend `useAsyncTranscription` Hook

Modify [hooks/useAsyncTranscription.ts](hooks/useAsyncTranscription.ts):

- Add a `startChunked()` method alongside existing `start()`
- Internally: detect duration, compute chunk ranges, loop through chunks (extract -> upload -> transcribe -> poll -> fetch result), then merge
- Track granular progress: `"Chunk 1/3: Uploading..."`, `"Chunk 2/3: Transcribing..."`
- Expose new state: `chunkProgress?: {current: number, total: number}`
- Cleanup: delete all Soniox files and transcription jobs on completion/cancel

### 4. Merge Token Results

Add `mergeChunkedResults()` to `lib/chunk-transcription.ts`:

- Input: array of `{offsetMs: number, result: TranscriptResult}`
- For each chunk, offset all token timestamps by `offsetMs`
- Deduplicate tokens in overlap zones (compare by `start_ms` within a tolerance window)
- Return a single `TranscriptResult` with combined `text` and `tokens[]`

### 5. Update UI in `generate-subtitles.tsx`

Modify [components/generate-subtitles.tsx](components/generate-subtitles.tsx):

- After file selection, check duration. If >270 min and not MP4/M4A, show a warning
- Show chunk progress during processing (e.g., "Processing chunk 2 of 3...")
- Rest of the UI (viewer, SRT export) works unchanged since the merged result is a standard `TranscriptResult`

## Files to Create/Modify

- **Create**: `lib/media-duration.ts` -- duration detection
- **Create**: `lib/chunk-transcription.ts` -- chunk range computation, extraction, and result merging
- **Modify**: `hooks/useAsyncTranscription.ts` -- add chunked transcription flow
- **Modify**: `components/generate-subtitles.tsx` -- duration check warning, chunk progress display

## Limitations and Future Work

- **v1 limitation**: Only MP4/M4A files supported for auto-chunking (other formats warn the user)
- **Speaker IDs**: May reset across chunk boundaries when diarization is enabled
- **Memory**: Each chunk blob is held in memory briefly; `extractMp4Clip()` already handles this efficiently for clips under ~500MB
- **Future**: Parallel chunk processing, non-MP4 splitting via Web Audio API, speaker ID reconciliation across chunks
