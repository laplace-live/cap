---
name: MP4 Clip Download Feature
overview: Add a client-side MP4 clip extraction feature to TranscriptViewer, allowing users to select a time range from transcript segments and download just that portion of the video as an MP4 file using mp4box.js for parsing and remuxing.
todos:
  - id: install-mp4box
    content: Install mp4box npm package and verify types
    status: completed
  - id: mp4-clip-util
    content: Create lib/mp4-clip.ts with extractMP4Clip() function using mp4box.js to parse, extract samples, and remux
    status: completed
  - id: clip-download-hook
    content: Create hooks/useClipDownload.ts wrapping the extraction utility with state management and progress
    status: completed
  - id: viewer-clip-ui
    content: Update TranscriptViewer with clip mode toggle, segment range selection, visual indicators, and download button
    status: completed
isProject: false
---

# MP4 Clip Download Feature

## Architecture

```mermaid
flowchart LR
    subgraph ui [TranscriptViewer UI]
        SegClick["Segment clicks\n(start/end range)"]
        DownloadBtn[Download Clip button]
    end
    subgraph hook [useClipDownload hook]
        State["State machine\nidle→extracting→done"]
        Progress[Progress tracking]
    end
    subgraph lib [lib/mp4-clip.ts]
        Fetch[Fetch source bytes]
        Parse["Parse MP4\n(mp4box.js)"]
        Extract[Extract samples\nin time range]
        Remux[Create output MP4]
    end
    SegClick --> DownloadBtn
    DownloadBtn --> State
    State --> Fetch
    Fetch --> Parse
    Parse --> Extract
    Extract --> Remux
    Remux -->|Blob| Progress
    Progress -->|"downloadBlob()"| DownloadBtn
```

Source abstraction: both blob URLs (local files) and HTTP URLs (S3) are fetched via `fetch()`. For local blob URLs this is instant (data already in memory). Range-based optimization for remote files can be added later.

## 1. Install mp4box

Add the `mp4box` bun package (lightweight MP4 parser/remuxer, ~100KB). There are existing type definitions at `@types/mp4box` or the package ships its own.

## 2. Create `lib/mp4-clip.ts`

Core extraction utility with this signature:

```typescript
export async function extractMP4Clip(
  sourceUrl: string,
  startMs: number,
  endMs: number,
  onProgress?: (phase: string, progress: number) => void,
): Promise<Blob>;
```

Implementation steps:

- Fetch the full source via `fetch(sourceUrl)` into an `ArrayBuffer`
- Create an mp4box.js file instance, set `buffer.fileStart = 0`, call `appendBuffer()`
- In `onReady`: iterate `info.tracks`, call `setExtractionOptions()` on each track
- In `onSamples`: collect samples whose composition time falls within `[startMs, endMs]`, snapping to the nearest preceding keyframe for the start
- Create a new mp4box.js output file, `addTrack()` for each source track (copying codec config, timescale, etc.), `addSample()` for filtered samples with rebased timestamps
- Return `new Blob([outputFile.getBuffer()], { type: 'video/mp4' })`

Handle non-MP4 gracefully by catching parse errors and returning a descriptive error.

## 3. Create `hooks/useClipDownload.ts`

React hook wrapping the extraction utility:

```typescript
type ClipState = "idle" | "extracting" | "done" | "error";

export function useClipDownload() {
  // Returns: { state, progress, phase, error, extract, download, reset }
}
```

- `extract(url, startMs, endMs)` triggers `extractMP4Clip`, updates progress
- `download(filename)` calls `downloadBlob()` from [lib/download.ts](lib/download.ts) with the result blob
- Cleans up blob URLs on unmount or reset

## 4. Update `components/TranscriptViewer.tsx`

### Clip selection state

Add to the component:

- `clipMode: boolean` toggle
- `clipStartIdx: number | null` and `clipEndIdx: number | null` (segment indices)
- Compute `clipStartMs` / `clipEndMs` from selected segments' token ranges

### Segment interaction

- `SegmentRow` gets new props: `clipMode`, `isClipStart`, `isClipEnd`, `isInClipRange`, `onClipSelect`
- In clip mode, clicking a segment's timestamp sets it as start; clicking another sets end (auto-ordering so start <= end)
- Visual indicators: highlighted background for selected range, markers on start/end segments

### Toolbar additions

Add to the existing button row (lines 616-655 of [TranscriptViewer.tsx](components/TranscriptViewer.tsx)):

- Scissors toggle button (`IconScissors` from tabler) to enter/exit clip mode
- When a range is selected, show a "Download Clip" button with the time range label (e.g., "00:30 - 01:15")
- During extraction, show a spinner/progress indicator on the button
- Disable clip feature when no media URL is available

### End-time calculation

Each segment's end time is derived from its token range: `transcript.tokens[seg.tokenEndIdx - 1].end_ms`. This is already available via `seg.tokenEndIdx` and the `transcript.tokens` array.
