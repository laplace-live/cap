'use client'

import JSON5 from 'json5'
import { useCallback } from 'react'
import { toast } from 'sonner'

import { type Clip, db } from '@/lib/db'

function parseClipSegments(text: string): Array<{ start: number; end: number; name?: string }> | null {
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
  existingClips: Clip[]
  onImported?: (firstClipId: string) => void
}

export function useClipSource({ sourceKey, existingClips, onImported }: UseClipSourceOptions) {
  const importParsed = useCallback(
    (segments: Array<{ start: number; end: number; name?: string }>) => {
      if (!sourceKey) return

      const now = Date.now()
      let addedCount = 0
      const newClips: Clip[] = segments
        .filter(
          s => !existingClips.some(c => c.startSec === s.start && c.endSec === s.end && (!s.name || c.name === s.name))
        )
        .map(s => ({
          id: crypto.randomUUID(),
          sourceKey,
          name: s.name || `Clip ${existingClips.length + ++addedCount}`,
          startSec: s.start,
          endSec: s.end,
          createdAt: now + addedCount,
        }))

      if (newClips.length > 0) {
        db.clips.bulkAdd(newClips)
        onImported?.(newClips[0].id)
        toast.success(`Imported ${newClips.length} clip${newClips.length === 1 ? '' : 's'}`)
      } else {
        toast.info('No new clips to import (all segments already exist)')
      }
    },
    [sourceKey, existingClips, onImported]
  )

  const loadFile = useCallback(
    (file: File) => {
      if (!sourceKey) return
      file.text().then(text => {
        try {
          const segments = parseClipSegments(text)
          if (!segments) {
            toast.error('Invalid clips file: no cutSegments found')
            return
          }
          importParsed(segments)
        } catch {
          toast.error('Failed to parse clips file')
        }
      })
    },
    [sourceKey, importParsed]
  )

  const loadUrl = useCallback(
    (url: string) => {
      if (!sourceKey) return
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
          importParsed(segments)
        })
        .catch(err => {
          toast.error(`Failed to fetch clips file: ${err.message}`)
        })
    },
    [sourceKey, importParsed]
  )

  return { loadFile, loadUrl }
}
