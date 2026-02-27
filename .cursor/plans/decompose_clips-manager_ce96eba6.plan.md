---
name: Decompose clips-manager
overview: Split `clips-manager.tsx` (609 lines) into four focused modules by extracting the color definitions, export logic, and clip row component, reducing the main file to ~150 lines of orchestration.
todos:
  - id: extract-colors
    content: Move CLIP_COLOR_NAMES, ClipColor, getClipColor, and all clipXxxVariants to lib/clip-colors.ts. Update imports in clips-manager.tsx and media-player.tsx.
    status: completed
  - id: extract-export-hook
    content: Create hooks/useClipExport.ts with exportState, exportError, handleExportAll (streaming + fallback), handleCancelExport, handleExportLosslessCut. Move all mp4-clip and download imports there.
    status: completed
  - id: extract-clip-row
    content: Move ClipRow component to components/clip-row.tsx with its own props type.
    status: completed
  - id: slim-clips-manager
    content: Remove extracted code from clips-manager.tsx, wire up useClipExport hook and ClipRow import.
    status: completed
isProject: false
---

# Decompose clips-manager.tsx

## Current structure (609 lines, 4 concerns)

```mermaid
graph TD
  CM["ClipsManager (609 lines)"]
  CM --> Colors["Color defs + CVA variants (75-137)"]
  CM --> Export["Export logic: streaming, fallback, LLC (218-331)"]
  CM --> Row["ClipRow component (441-608)"]
  CM --> Orch["Orchestration: CRUD, refs, layout (139-438)"]

  MP["media-player.tsx"] -->|"imports colors"| CM
```

The `media-player.tsx` imports color utilities from `clips-manager.tsx`, creating a backwards dependency. The export logic is ~100 lines of async streaming/fallback that doesn't touch any DOM. `ClipRow` is already a standalone component with clear props.

## Target structure

```mermaid
graph TD
  CC["lib/clip-colors.ts"]
  UE["hooks/useClipExport.ts"]
  CR["components/clip-row.tsx"]
  CM["components/clips-manager.tsx (~150 lines)"]

  CM --> CC
  CM --> UE
  CM --> CR
  MP["media-player.tsx"] --> CC
```

## Changes

### 1. Extract color definitions to [lib/clip-colors.ts](lib/clip-colors.ts)

Move from [components/clips-manager.tsx](components/clips-manager.tsx) lines 75-137:

- `CLIP_COLOR_NAMES`, `ClipColor`, `getClipColor`
- `clipBgVariants`, `clipDotVariants`, `clipOverlayVariants`, `clipOverlayActiveVariants`

Update imports in [components/clips-manager.tsx](components/clips-manager.tsx) and [components/media-player.tsx](components/media-player.tsx) to point to `@/lib/clip-colors`.

### 2. Extract export logic to [hooks/useClipExport.ts](hooks/useClipExport.ts)

Extract from `ClipsManager` lines 162-169 (state) and 218-331 (handlers) into a custom hook:

```typescript
export function useClipExport(opts: {
  clipSource: ClipSource | null;
  clips: Clip[];
  baseName: string;
  showHours: boolean;
  totalDurationSec: number;
  mediaFileName: string;
  onExportingChange?: (exporting: boolean) => void;
}) {
  // exportState, exportError, abortCtrlRef, exportingRef
  // handleExportAll (streaming + fallback)
  // handleCancelExport
  // handleExportLosslessCut
  return {
    exportState,
    exportError,
    isExporting,
    handleExportAll,
    handleCancelExport,
    handleExportLosslessCut,
  };
}
```

All mp4-clip and download imports move to the hook. `ClipsManager` just calls the returned handlers.

### 3. Extract ClipRow to [components/clip-row.tsx](components/clip-row.tsx)

Move the `ClipRow` function (lines 441-608) into its own file. Its props type and the component are self-contained -- it only depends on `Clip`, `cn`, `formatTimestamp`, `parseTimeInput`, the clip-colors utilities, and UI primitives.

### 4. Slim down [components/clips-manager.tsx](components/clips-manager.tsx)

What remains (~150 lines):

- Props type
- `useClipHistory` hook call
- `addClip`, `removeClip`, `seekTo` callbacks (these touch `audioElRef` so they stay)
- Ref forwarding effect
- JSX layout: header bar, clip list mapping over `ClipRow`, export progress footer

### Files changed

| File                           | Action                                 |
| ------------------------------ | -------------------------------------- |
| `lib/clip-colors.ts`           | New -- color constants + CVA variants  |
| `hooks/useClipExport.ts`       | New -- export state machine + handlers |
| `components/clip-row.tsx`      | New -- `ClipRow` component             |
| `components/clips-manager.tsx` | Slim down to orchestration             |
| `components/media-player.tsx`  | Update import path for clip colors     |
