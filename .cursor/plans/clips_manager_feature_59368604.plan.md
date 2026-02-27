---
name: Clips Manager Feature
overview: Add a LosslessCut-style clips manager as a third resizable column in the media editor. Users can define multiple clips with start/end times, manage them in a list, and batch-export all clips as MP4 files with one click.
todos:
  - id: clips-manager-component
    content: "Create `components/clips-manager.tsx` with clip list UI: add/remove/rename clips, start/end time inputs with 'set from playhead' buttons, per-clip play/seek, and 'Export All Clips' button with sequential batch export using `extractMp4Clip`"
    status: completed
  - id: media-editor-integration
    content: "Update `components/media-editor.tsx`: add `clips` state, insert third `ResizablePanel` with `ClipsManager`, adjust panel sizes, wire up audioEl/clipSource/baseName props, add 'Export All Clips' to Export menu"
    status: completed
  - id: timeline-clip-markers
    content: Update `components/audio-player.tsx` to accept optional clips array and render colored range overlays on the progress bar for each clip
    status: completed
isProject: false
---

# Clips Manager Feature

## Current Layout

The media editor in `[components/media-editor.tsx](components/media-editor.tsx)` uses a two-panel `ResizableGroup`:

```
[ Left: Player + ClipDownload ] | [ Right: Search + Transcript ]
```

## New Layout

Add a third resizable panel for the clips manager:

```
[ Left: Player ] | [ Middle: Search + Transcript ] | [ Right: Clips Manager ]
```

The existing `ClipDownload` popover in the left panel can be removed or kept as a quick single-clip tool -- the new clips panel supersedes it for multi-clip workflows.

## Data Model

Define a `Clip` type in `media-editor.tsx` (or a shared types file):

```typescript
type Clip = {
  id: string; // nanoid or crypto.randomUUID()
  name: string; // e.g. "Clip 1", user-editable
  startSec: number;
  endSec: number;
};
```

Clips are stored as `useState<Clip[]>([])` in the `MediaEditor` component.

## New Component: `ClipsManager`

Create `[components/clips-manager.tsx](components/clips-manager.tsx)` with the following UI:

- **Header**: "Clips" title + "Add Clip" button
- **Clip list** (scrollable): Each clip row shows:
  - Editable name (inline text, click to rename)
  - Start / End time inputs (reuse the `parseTimeInput` / `formatTimestamp` utilities from `[lib/time.ts](lib/time.ts)`)
  - "Set Start" / "Set End" buttons that grab current playback position from the audio element
  - A "Play" button to seek the player to the clip's start time
  - A delete button to remove the clip
- **Footer**: "Export All Clips" button that batch-exports every clip

### Clip Interactions

| Action     | Behavior                                                                  |
| ---------- | ------------------------------------------------------------------------- |
| Add Clip   | Appends `{ id, name: "Clip N", startSec: currentTime, endSec: duration }` |
| Set Start  | Sets `startSec` to the audio element's `currentTime`                      |
| Set End    | Sets `endSec` to the audio element's `currentTime`                        |
| Play       | Seeks audio to `clip.startSec` and plays                                  |
| Delete     | Removes clip from the list                                                |
| Export All | Sequentially calls `extractMp4Clip` for each clip, downloads each         |

## Batch Export

Reuse the existing `extractMp4Clip` from `[lib/mp4-clip.ts](lib/mp4-clip.ts)` and `downloadBlobData` from `[lib/download.ts](lib/download.ts)`. Process clips sequentially (to avoid memory pressure), showing per-clip and overall progress. Each file downloads as `{baseName}_clip_{N}_{startTag}-{endTag}.mp4`.

## Timeline Visualization

Add colored clip range indicators on the audio player's progress bar in `[components/audio-player.tsx](components/audio-player.tsx)`. This requires passing clips data and duration to the player so it can render translucent overlay bars for each clip range.

## Changes Summary

### Modified files:

- `**[components/media-editor.tsx](components/media-editor.tsx)` -- Add `clips` state, third `ResizablePanel`, pass props to `ClipsManager`, adjust default panel sizes (e.g. 35/35/30), add "Export All Clips" option to the Export menubar menu
- `**[components/audio-player.tsx](components/audio-player.tsx)` -- Accept optional `clips` prop to render clip range markers on the timeline bar

### New files:

- `**[components/clips-manager.tsx](components/clips-manager.tsx)` -- The clips list panel component with add/edit/delete/export-all functionality
