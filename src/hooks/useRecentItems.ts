'use client'

import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback } from 'react'

import { db, type RecentItem } from '@/lib/db'

const MAX_RECENT_ITEMS = 100

export type RecentItemRecord =
  | { kind: 'url'; url: string }
  | { kind: 'file'; file: File; handle?: FileSystemFileHandle }

/**
 * Trim the table down to the most recent N entries. Called after every insert
 * so the menu doesn't grow unbounded. Keeping the cap server-side (via Dexie)
 * means the menu UI can stay dumb and just render whatever it gets.
 */
async function trimToCap(): Promise<void> {
  const total = await db.recentItems.count()
  if (total <= MAX_RECENT_ITEMS) return
  const stale = await db.recentItems
    .orderBy('openedAt')
    .limit(total - MAX_RECENT_ITEMS)
    .primaryKeys()
  if (stale.length > 0) await db.recentItems.bulkDelete(stale)
}

export function useRecentItems() {
  // Newest first, capped at the menu cap so we never render more than we keep.
  // `?? []` keeps the loading state from breaking destructured callers.
  const recents =
    useLiveQuery(
      () => db.recentItems.orderBy('openedAt').reverse().limit(MAX_RECENT_ITEMS).toArray(),
      [],
      [] as RecentItem[]
    ) ?? []

  /**
   * Insert-or-bump. URLs dedupe on exact string match; files dedupe on
   * `name + size` (the closest stable identity we can get from a `File` —
   * paths aren't exposed to the web). When a duplicate is found we update
   * `openedAt` (and upgrade a missing `fileHandle` if a new pick gave us one)
   * instead of adding a second row.
   */
  const record = useCallback(async (input: RecentItemRecord): Promise<void> => {
    const now = Date.now()

    if (input.kind === 'url') {
      const url = input.url
      const existing = await db.recentItems
        .where('kind')
        .equals('url')
        .and(r => r.url === url)
        .first()
      if (existing) {
        await db.recentItems.update(existing.id, { openedAt: now })
      } else {
        await db.recentItems.add({
          id: crypto.randomUUID(),
          openedAt: now,
          kind: 'url',
          label: url,
          url,
        })
      }
    } else {
      const { file, handle } = input
      const existing = await db.recentItems
        .where('kind')
        .equals('file')
        .and(r => r.fileName === file.name && r.fileSize === file.size)
        .first()
      if (existing) {
        await db.recentItems.update(existing.id, {
          openedAt: now,
          // Prefer a freshly granted handle over a stale or missing one.
          fileHandle: handle ?? existing.fileHandle,
        })
      } else {
        await db.recentItems.add({
          id: crypto.randomUUID(),
          openedAt: now,
          kind: 'file',
          label: file.name,
          fileName: file.name,
          fileSize: file.size,
          fileHandle: handle,
        })
      }
    }

    await trimToCap()
  }, [])

  const clear = useCallback(async (): Promise<void> => {
    await db.recentItems.clear()
  }, [])

  return { recents, record, clear }
}
