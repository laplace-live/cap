---
name: Persist clip metadata
overview: Persist clip metadata (name, start/end times) per media source using Dexie.js with IndexedDB, replacing ephemeral useState with useLiveQuery for automatic reactivity.
todos:
  - id: add-dep
    content: Install `dexie` and `dexie-react-hooks`
    status: completed
  - id: create-db
    content: Create `lib/db.ts` defining the Dexie database with a `clips` table indexed by sourceKey
    status: completed
  - id: update-clips-manager
    content: Refactor `clips-manager.tsx` -- replace `onClipsChange` prop with `sourceKey`, use direct Dexie calls for add/update/remove
    status: completed
  - id: update-media-editor
    content: Update `media-editor.tsx` -- replace `useState<Clip[]>` with `useLiveQuery`, derive sourceKey from clipSource, pass sourceKey to ClipsManager
    status: completed
isProject: false
---

# Persist Clip Metadata via Dexie + IndexedDB

## Approach: Dexie.js

Use **Dexie.js** as a structured IndexedDB wrapper with its `useLiveQuery` React hook for automatic reactivity:

- IndexedDB provides virtually unlimited storage (hundreds of MB+) vs localStorage's ~5MB cap
- `useLiveQuery()` re-renders components automatically when IndexedDB data changes -- no Zustand store or manual sync needed
- Built-in schema versioning and migrations for evolving the `Clip` type over time
- Real query support -- clips are indexed by `sourceKey` for efficient per-source lookups

## Design

### Database schema (`lib/db.ts`)

The `Clip` type (currently in `clips-manager.tsx`) moves here and gains a `sourceKey` field to associate clips with their media source.

```typescript
import Dexie, { type EntityTable } from "dexie";

export interface Clip {
  id: string;
  sourceKey: string;
  name: string;
  startSec: number;
  endSec: number;
}

const db = new Dexie("laplace-cap") as Dexie & {
  clips: EntityTable<Clip, "id">;
};

db.version(1).stores({
  clips: "id, sourceKey",
});

export { db };
```

### Source key derivation (in `media-editor.tsx`)

```typescript
const sourceKey = useMemo(() => {
  if (!clipSource) return null;
  if (clipSource.type === "remote") return clipSource.url;
  return `${clipSource.file.name}:${clipSource.file.size}`;
}, [clipSource]);
```

## Implementation

### 1. Install dependencies

```bash
bun install dexie dexie-react-hooks
```

### 2. Create `lib/db.ts`

As shown above. The `Clip` type moves from `clips-manager.tsx` to here since it now defines the DB schema.

### 3. Update `clips-manager.tsx`

Current state: receives `clips: Clip[]` and `onClipsChange: (clips: Clip[]) => void` as props. All mutations (`addClip`, `updateClip`, `removeClip`) go through `onClipsChange` with full-array replacement.

Changes:

- Remove `onClipsChange` prop, add `sourceKey: string` prop
- Import `Clip` from `@/lib/db` instead of defining it locally
- `addClip` -> `db.clips.add({ id, sourceKey, name, startSec, endSec })`
- `updateClip` -> `db.clips.update(id, patch)`
- `removeClip` -> `db.clips.delete(id)`
- Keep `clips` prop for reading (the parent owns the live query)
- The parent's `useLiveQuery` auto-refreshes when these mutations happen

### 4. Update `media-editor.tsx`

In `[components/media-editor.tsx](components/media-editor.tsx)`, replace line 565:

```typescript
// Before
const [clips, setClips] = useState<Clip[]>([]);

// After
const clips = useLiveQuery(
  () =>
    sourceKey ? db.clips.where("sourceKey").equals(sourceKey).toArray() : [],
  [sourceKey],
  [],
);
```

- Import `Clip` from `@/lib/db` instead of from `clips-manager`
- Remove `onClipsChange={setClips}` prop from `<ClipsManager>`
- Add `sourceKey={sourceKey}` prop to `<ClipsManager>`
- All other consumers of `clips` (waveform overlay, export count badge) continue working since `clips` is still an array passed to them
