---
name: Clip Undo/Redo
overview: Implement undo/redo for all clip operations (add, delete, edit) using the Command Pattern, with Cmd+Z / Cmd+Shift+Z hotkeys wired at the MediaEditor level.
todos:
  - id: hook
    content: Create hooks/useClipHistory.ts with command stack, push, undo, redo, and history-aware updateClip
    status: completed
  - id: clips-manager
    content: Integrate useClipHistory into ClipsManager, wrap mutations, expose undo/redo/updateClip via ref props
    status: completed
  - id: media-editor
    content: Wire refs and Cmd+Z / Cmd+Shift+Z hotkeys in MediaEditor, route handleSetActiveClipBound through updateClipRef
    status: completed
isProject: false
---

# Clip Undo/Redo via Command Pattern

## Approach

Use the **Command Pattern**: each clip mutation (add, update, delete) pushes a reversible command onto an undo stack. Undo pops from the undo stack and pushes onto the redo stack (and vice versa). New mutations clear the redo stack.

This integrates cleanly with the existing Dexie storage -- commands call `db.clips.add/update/delete` directly when undoing or redoing.

```mermaid
flowchart LR
  Action["User Action"] --> Push["Push to Undo Stack"]
  Push --> ClearRedo["Clear Redo Stack"]
  UndoKey["Cmd+Z"] --> PopUndo["Pop Undo Stack"]
  PopUndo --> Reverse["Reverse Command"]
  Reverse --> PushRedo["Push to Redo Stack"]
  RedoKey["Cmd+Shift+Z"] --> PopRedo["Pop Redo Stack"]
  PopRedo --> Replay["Replay Command"]
  Replay --> PushUndo["Push to Undo Stack"]
```

## Key Design Decisions

- **Hook location**: New `useClipHistory` hook used inside [clips-manager.tsx](components/clips-manager.tsx), with `undo`/`redo` exposed to [media-editor.tsx](components/media-editor.tsx) via a ref (same pattern as existing `exportRef`)
- **Hotkeys**: Cmd+Z / Cmd+Shift+Z registered at the `MediaEditor` level using the existing `react-hotkeys-hook`
- **Stack limit**: Cap at 50 entries to avoid memory bloat
- **Active clip on undo**: When undoing a delete, re-activate the restored clip. When undoing an add, activate the nearest remaining clip
- `**handleSetActiveClipBound` in `media-editor.tsx` currently calls `db.clips.update` directly, bypassing history. Route it through a ref-exposed `updateClip` from `ClipsManager` so it participates in undo/redo

## Command Types

```typescript
type ClipCommand =
  | { type: "add"; clip: Clip }
  | { type: "delete"; clip: Clip; wasActive: boolean }
  | { type: "update"; id: string; prev: Partial<Clip>; next: Partial<Clip> };
```

- **add** -- undo: delete the clip; redo: re-add it
- **delete** -- undo: re-add the clip with all original data; redo: delete again
- **update** -- undo: apply `prev` patch; redo: apply `next` patch

## Files to Change

- **New**: `hooks/useClipHistory.ts` -- the history hook (undo/redo stacks, push/undo/redo/updateClip logic)
- **Edit**: [components/clips-manager.tsx](components/clips-manager.tsx) -- use the hook, wrap `addClip`/`updateClip`/`removeClip`, expose `undoRef`/`redoRef`/`updateClipRef` via props
- **Edit**: [components/media-editor.tsx](components/media-editor.tsx) -- create refs, pass them to `ClipsManager`, register Cmd+Z/Cmd+Shift+Z hotkeys, route `handleSetActiveClipBound` through the ref
