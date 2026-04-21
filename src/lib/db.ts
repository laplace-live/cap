import Dexie, { type EntityTable } from 'dexie'

export interface Clip {
  id: string
  sourceKey: string
  name: string
  startSec: number
  endSec: number
  createdAt: number
}

export interface WaveformCache {
  sourceKey: string
  peaks: ArrayBuffer
  peakCount: number
  duration: number
  createdAt: number
}

/**
 * One row per item the user has opened in the editor (URL or local media).
 * Stored in IndexedDB rather than localStorage because `FileSystemFileHandle`
 * is structured-cloneable but not JSON-serializable — keeping the handle is
 * what lets "Open Recent" actually re-open a local file (with a permission
 * prompt) instead of just re-opening the file picker.
 */
export interface RecentItem {
  id: string
  openedAt: number
  kind: 'url' | 'file'
  /** Display label shown in the menu (URL string or filename). */
  label: string
  /** Set when `kind === 'url'`. */
  url?: string
  /** Set when `kind === 'file'`. */
  fileName?: string
  fileSize?: number
  /**
   * Only present when the file was picked through the File System Access API.
   * Drag-drop and `<input type="file">` fallbacks have no handle, so the
   * recent entry can still appear in the menu but clicking it has to fall
   * back to opening a fresh file picker.
   */
  fileHandle?: FileSystemFileHandle
}

const db = new Dexie('laplace-cap') as Dexie & {
  clips: EntityTable<Clip, 'id'>
  waveforms: EntityTable<WaveformCache, 'sourceKey'>
  recentItems: EntityTable<RecentItem, 'id'>
}

db.version(1).stores({
  clips: 'id, sourceKey',
})

db.version(2)
  .stores({
    clips: 'id, sourceKey, createdAt',
  })
  .upgrade(tx =>
    tx
      .table('clips')
      .toCollection()
      .modify(clip => {
        if (clip.createdAt === undefined) clip.createdAt = 0
      })
  )

db.version(3).stores({
  clips: 'id, sourceKey, createdAt',
  waveforms: 'sourceKey',
})

db.version(4).stores({
  clips: 'id, sourceKey, createdAt',
  waveforms: 'sourceKey',
  recentItems: 'id, openedAt, kind',
})

export { db }
