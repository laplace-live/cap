---
name: Stream clip export to disk
overview: Replace the in-memory clip export pipeline with a streaming approach using the File System Access API (`showSaveFilePicker`), writing clip data directly to disk and keeping peak memory under ~2MB regardless of clip size. Fall back to the existing in-memory approach for unsupported browsers.
todos:
  - id: refactor-prepare
    content: Extract Phases 1-2 from extractMp4Clip into a shared prepareMp4Clip() helper in lib/mp4-clip.ts
    status: completed
  - id: streaming-fn
    content: Implement extractMp4ClipToStream() that writes MP4 boxes sequentially to a FileSystemWritableFileStream, streaming sample data directly from source without buffering
    status: completed
  - id: download-helpers
    content: Add supportsStreamingSave() and pickSaveFile() to lib/download.ts
    status: completed
  - id: update-clips-manager
    content: Update handleExportAll in clips-manager.tsx to use streaming path when available, with showDirectoryPicker for batch export
    status: completed
  - id: update-clip-download
    content: Update handleClipDownload in clip-download.tsx to use streaming path when available
    status: completed
  - id: fallback-warning
    content: Add pre-flight size estimation and warning for the in-memory fallback path when clip data exceeds ~500MB
    status: completed
isProject: false
---

# Stream Clip Export to Disk via File System Access API

## Problem

`extractMp4Clip` in [lib/mp4-clip.ts](lib/mp4-clip.ts) allocates the entire clip's media data in memory **3-4x over** simultaneously:

```
allData (1x) + per-track mdatData (1x) + DataStream buffer (1x) + .slice() copy (1x) = ~4x peak
```

For a 20GB/2hr video, a 5-minute clip is ~830MB raw data, requiring ~3.3GB peak memory — exceeding browser limits.

**The limit is byte size of extracted data** (duration x bitrate), NOT duration alone.

## Why Web Workers don't solve this

- Workers share the same **process memory pool** with the main thread — the same ArrayBuffer allocation limit applies
- Workers help with UI responsiveness (no jank during processing) but do NOT raise memory limits
- `showSaveFilePicker()` requires a user gesture on the main thread anyway; the handle could be transferred to a worker, but it adds complexity without fixing the core issue
- **Verdict**: Nice-to-have for UX, but not the fix for the OOM crash

## Why File System Access API IS the fix

- `showSaveFilePicker()` -> `createWritable()` -> `FileSystemWritableFileStream`
- Allows **streaming writes directly to disk** — never hold more than ~1-2MB in memory
- We know all sizes upfront from moov metadata, so the output MP4 can be written sequentially:
  `[ftyp][moov][moof_track1][mdat_track1][moof_track2][mdat_track2]`
- The ftyp, moov, and moof boxes are tiny (KB). Only the mdat payloads are large, and these can be streamed sample-by-sample from the source
- **Browser support**: Chrome/Edge (full), Safari 15.2+ (partial), Firefox (not supported). Fallback to existing in-memory approach for unsupported browsers.

## Implementation

### 1. Add streaming export function to [lib/mp4-clip.ts](lib/mp4-clip.ts)

Extract Phases 1-2 (moov parse + sample identification) into a shared helper `prepareMp4Clip()`, then add a new `extractMp4ClipToStream()`:

```typescript
type ClipPrepResult = {
  trackWork: TrackWork[];
  minOffset: number;
  output: ISOFile; // mp4box file with tracks, moov, edit lists configured
  trackBatches: { sampleObjs: Sample[]; originalSamples: Sample[] }[];
};

async function prepareMp4Clip(
  source: ClipSource,
  startSec: number,
  endSec: number,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
): Promise<ClipPrepResult>;

export async function extractMp4ClipToStream(
  source: ClipSource,
  startSec: number,
  endSec: number,
  writable: FileSystemWritableFileStream,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
): Promise<void>;
```

The streaming function writes the MP4 box-by-box:

- Serialize ftyp + moov boxes using `DataStream` (tiny, ~KB) -> write to stream
- For each track batch:
  - Build and serialize the moof box -> write to stream
  - Write the mdat box header manually (8 bytes: 4-byte size + "mdat" fourCC; or 16-byte extended header if > 4GB)
  - **Stream sample data directly from source to the writable stream**, one sample (or small batch) at a time using `reader.readRange(sample.offset, sample.offset + sample.size)` -> `writable.write()`
- Close the stream

Peak memory: ~the size of one video frame (typically < 1MB).

### 2. Add `showSaveFilePicker` helper in [lib/download.ts](lib/download.ts)

```typescript
export function supportsStreamingSave(): boolean {
  return typeof globalThis.showSaveFilePicker === "function";
}

export async function pickSaveFile(
  suggestedName: string,
): Promise<FileSystemWritableFileStream> {
  const handle = await showSaveFilePicker({
    suggestedName,
    types: [{ description: "MP4 Video", accept: { "video/mp4": [".mp4"] } }],
  });
  return handle.createWritable();
}
```

### 3. Update export callers

In [components/clips-manager.tsx](components/clips-manager.tsx) `handleExportAll` (line 206) and [components/clip-download.tsx](components/clip-download.tsx) `handleClipDownload` (line 31):

```typescript
// Pseudocode for the updated flow:
if (supportsStreamingSave()) {
  const writable = await pickSaveFile(filename);
  try {
    await extractMp4ClipToStream(
      clipSource,
      startSec,
      endSec,
      writable,
      setProgress,
      signal,
    );
  } catch (err) {
    await writable.abort();
    throw err;
  }
} else {
  // Existing in-memory fallback
  const blob = await extractMp4Clip(
    clipSource,
    startSec,
    endSec,
    setProgress,
    signal,
  );
  downloadBlobData(blob, filename);
}
```

For `handleExportAll` (multiple clips), prompt `showSaveFilePicker` once per clip. The File System Access API requires a user gesture for each picker, but since the export is initiated by a button click, the first call is covered. Subsequent calls within the same async task may still work (browser-dependent). If not, we can prompt once for a **directory** handle via `showDirectoryPicker()` and write all clips into it.

### 4. Keep `extractMp4Clip` (in-memory) as fallback

The existing function remains unchanged as the fallback for Firefox and older browsers. We could add a pre-flight size check and warn the user if the estimated clip data exceeds ~500MB in the fallback path.

## Files changed

- [lib/mp4-clip.ts](lib/mp4-clip.ts) — Refactor shared logic + add `extractMp4ClipToStream()`
- [lib/download.ts](lib/download.ts) — Add `supportsStreamingSave()` + `pickSaveFile()`
- [components/clips-manager.tsx](components/clips-manager.tsx) — Use streaming export when available
- [components/clip-download.tsx](components/clip-download.tsx) — Use streaming export when available
