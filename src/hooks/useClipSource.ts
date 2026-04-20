'use client'

import JSON5 from 'json5'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { type Clip, db } from '@/lib/db'

type ParsedSegment = { start: number; end: number; name?: string }

function parseClipSegments(text: string): ParsedSegment[] | null {
  const project = JSON5.parse(text)
  const segments = project.cutSegments
  if (!Array.isArray(segments)) return null
  return segments.filter(
    (s: { start?: unknown; end?: unknown }) =>
      typeof s.start === 'number' && typeof s.end === 'number' && s.end > s.start
  )
}

interface UseClipSourceOptions {
  sourceKey: string | null
  onImported?: (firstClipId: string) => void
}

export interface PendingClipImport {
  /** Every parsed segment from the source (used by Replace). */
  allSegments: ParsedSegment[]
  /** Segments that would actually be inserted on Add (deduped against existing clips). */
  newSegments: ParsedSegment[]
  /** Number of existing clips at the moment the dialog opened. */
  existingCount: number
  source: 'url' | 'file'
  /** URL or file name, for display. */
  sourceName: string
}

function buildClips(segments: ParsedSegment[], sourceKey: string, baseline: number): Clip[] {
  const now = Date.now()
  let counter = 0
  return segments.map(s => ({
    id: crypto.randomUUID(),
    sourceKey,
    name: s.name || `Clip ${baseline + ++counter}`,
    startSec: s.start,
    endSec: s.end,
    createdAt: now + counter,
  }))
}

export function useClipSource({ sourceKey, onImported }: UseClipSourceOptions) {
  const [pendingImport, setPendingImport] = useState<PendingClipImport | null>(null)

  // Mirror reactive inputs into refs so the public load* callbacks have stable
  // identities. Without this, `loadUrl`/`loadFile` get a new identity on every
  // `sourceKey` change, and consumers that pass them to `useEffect` deps (e.g.
  // the `clipsUrl` deep-link effect in MediaEditor) silently re-fire when the
  // user switches media — re-importing the original URL into the new sourceKey.
  const sourceKeyRef = useRef(sourceKey)
  const onImportedRef = useRef(onImported)
  useEffect(() => {
    sourceKeyRef.current = sourceKey
    onImportedRef.current = onImported
  }, [sourceKey, onImported])

  // If the source media changes while a confirmation is open, the dialog would
  // be talking about the wrong sourceKey — drop it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: clear pending state on sourceKey change
  useEffect(() => {
    setPendingImport(null)
  }, [sourceKey])

  const performImport = useCallback((segments: ParsedSegment[], baseline: number) => {
    const key = sourceKeyRef.current
    if (!key || segments.length === 0) return
    const newClips = buildClips(segments, key, baseline)
    db.clips.bulkAdd(newClips)
    onImportedRef.current?.(newClips[0].id)
    toast.success(`Imported ${newClips.length} clip${newClips.length === 1 ? '' : 's'}`)
  }, [])

  const importParsed = useCallback(
    async (segments: ParsedSegment[], meta: { source: 'url' | 'file'; sourceName: string }) => {
      const key = sourceKeyRef.current
      if (!key) return
      // Read existing clips from Dexie at the moment of import (not from React state)
      // so we don't race against useLiveQuery on initial render — on a refresh, the
      // URL fetch can resolve before useLiveQuery returns the persisted clips, and
      // an empty React array would wrongly take the "no existing → import directly"
      // branch and add duplicates.
      const existing = await db.clips.where('sourceKey').equals(key).toArray()
      const newSegments = segments.filter(
        s => !existing.some(c => c.startSec === s.start && c.endSec === s.end && (!s.name || c.name === s.name))
      )

      // First-load semantics: with no existing clips, just honor the deep link / drop
      // / picker without an extra confirmation step.
      if (existing.length === 0) {
        if (newSegments.length === 0) {
          toast.info('No new clips to import (all segments already exist)')
          return
        }
        performImport(newSegments, 0)
        return
      }

      // Existing clips present: always confirm so the user controls the merge, even
      // when every parsed segment turns out to be a duplicate (they may want Replace
      // to re-sync names/IDs from the source).
      setPendingImport({
        allSegments: segments,
        newSegments,
        existingCount: existing.length,
        source: meta.source,
        sourceName: meta.sourceName,
      })
    },
    [performImport]
  )

  const confirmAddPendingImport = useCallback(() => {
    if (!pendingImport) return
    performImport(pendingImport.newSegments, pendingImport.existingCount)
    setPendingImport(null)
  }, [pendingImport, performImport])

  const confirmReplacePendingImport = useCallback(async () => {
    const key = sourceKeyRef.current
    if (!pendingImport || !key) return
    const segments = pendingImport.allSegments
    const newClips = buildClips(segments, key, 0)

    try {
      await db.transaction('rw', db.clips, async () => {
        await db.clips.where('sourceKey').equals(key).delete()
        if (newClips.length > 0) await db.clips.bulkAdd(newClips)
      })

      if (newClips.length > 0) {
        onImportedRef.current?.(newClips[0].id)
        toast.success(`Replaced existing clips with ${newClips.length} clip${newClips.length === 1 ? '' : 's'}`)
      } else {
        toast.success('Cleared existing clips')
      }
    } catch (err) {
      toast.error(`Failed to replace clips: ${(err as Error).message}`)
    } finally {
      setPendingImport(null)
    }
  }, [pendingImport])

  const cancelPendingImport = useCallback(() => {
    setPendingImport(null)
  }, [])

  const pendingRef = useRef<{ type: 'file'; file: File } | { type: 'url'; url: string } | null>(null)

  const doLoadFile = useCallback(
    (file: File) => {
      file.text().then(text => {
        try {
          const segments = parseClipSegments(text)
          if (!segments) {
            toast.error('Invalid clips file: no cutSegments found')
            return
          }
          importParsed(segments, { source: 'file', sourceName: file.name })
        } catch {
          toast.error('Failed to parse clips file')
        }
      })
    },
    [importParsed]
  )

  const doLoadUrl = useCallback(
    (url: string) => {
      fetch(url)
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.text()
        })
        .then(text => {
          const segments = parseClipSegments(text)
          if (!segments) {
            toast.error('Invalid clips file: no cutSegments found')
            return
          }
          importParsed(segments, { source: 'url', sourceName: url })
        })
        .catch(err => {
          toast.error(`Failed to fetch clips file: ${err.message}`)
        })
    },
    [importParsed]
  )

  // doLoadFile/doLoadUrl are stable, so this effect only re-runs when sourceKey
  // actually changes — which is exactly when we want to drain a queued load.
  useEffect(() => {
    if (!sourceKey || !pendingRef.current) return
    const pending = pendingRef.current
    pendingRef.current = null
    if (pending.type === 'file') doLoadFile(pending.file)
    else doLoadUrl(pending.url)
  }, [sourceKey, doLoadFile, doLoadUrl])

  const loadFile = useCallback(
    (file: File) => {
      if (!sourceKeyRef.current) {
        pendingRef.current = { type: 'file', file }
        return
      }
      doLoadFile(file)
    },
    [doLoadFile]
  )

  const loadUrl = useCallback(
    (url: string) => {
      if (!sourceKeyRef.current) {
        pendingRef.current = { type: 'url', url }
        return
      }
      doLoadUrl(url)
    },
    [doLoadUrl]
  )

  return {
    loadFile,
    loadUrl,
    pendingImport,
    confirmAddPendingImport,
    confirmReplacePendingImport,
    cancelPendingImport,
  }
}
