/**
 * Manages the full clip export lifecycle: batch streaming export via the
 * File System Access API (Chrome/Edge), in-memory fallback for unsupported
 * browsers, LosslessCut project export, progress tracking, and cancellation.
 *
 * @module useClipExport
 */

import { useCallback, useRef, useState } from 'react'

import type { Clip } from '@/lib/db'

import {
  createFileInDirectory,
  downloadBlob,
  downloadBlobData,
  pickSaveDirectory,
  supportsDirectoryPicker,
} from '@/lib/download'
import {
  type ClipSource,
  estimateClipDataSize,
  extractMp4Clip,
  extractMp4ClipToStream,
  FALLBACK_SIZE_LIMIT,
} from '@/lib/mp4-clip'
import { formatTimestamp } from '@/lib/time'

import { useSettings } from '@/hooks/useSettings'

/** Progress state for the batch export operation. */
export type ExportState = {
  /** Zero-based index of the clip currently being exported. */
  clipIdx: number
  /** Progress ratio (0..1) within the current clip. */
  clipProgress: number
  /** Total number of clips in the batch. */
  total: number
}

/**
 * Hook that encapsulates all clip export logic, keeping the UI component
 * free of mp4-clip and download concerns.
 *
 * When the File System Access API is available, clips are streamed directly
 * to a user-chosen directory with minimal memory usage. Otherwise, clips
 * are exported in-memory with a pre-flight size guard (~500 MB).
 */
export function useClipExport(opts: {
  clipSource: ClipSource | null
  clips: Clip[]
  baseName: string
  showHours: boolean
  totalDurationSec: number
  mediaFileName: string
  onExportingChange?: (exporting: boolean) => void
}) {
  const { clipSource, clips, baseName, showHours, totalDurationSec, mediaFileName, onExportingChange } = opts
  const clipPreciseMode = useSettings(s => s.clipPreciseMode)

  const [exportState, setExportState] = useState<ExportState | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const abortCtrlRef = useRef<AbortController | null>(null)
  const exportingRef = useRef(false)

  const handleExportAll = useCallback(async () => {
    if (!clipSource || clips.length === 0 || exportingRef.current) return
    exportingRef.current = true
    onExportingChange?.(true)
    setExportError(null)

    const ctrl = new AbortController()
    abortCtrlRef.current = ctrl

    try {
      if (supportsDirectoryPicker()) {
        let dir: FileSystemDirectoryHandle
        try {
          dir = await pickSaveDirectory()
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return
          throw err
        }

        for (let i = 0; i < clips.length; i++) {
          if (ctrl.signal.aborted) break
          const clip = clips[i]
          if (clip.endSec <= clip.startSec) continue

          setExportState({ clipIdx: i, clipProgress: 0, total: clips.length })

          try {
            const startTag = formatTimestamp(clip.startSec * 1000, showHours).replace(/[:.]/g, '')
            const endTag = formatTimestamp(clip.endSec * 1000, showHours).replace(/[:.]/g, '')
            const filename = `${baseName}_clip_${i + 1}_${startTag}-${endTag}.mp4`

            const writable = await createFileInDirectory(dir, filename)
            await extractMp4ClipToStream(
              clipSource,
              clip.startSec,
              clip.endSec,
              writable,
              ratio => {
                setExportState(prev => (prev ? { ...prev, clipProgress: ratio } : null))
              },
              ctrl.signal,
              clipPreciseMode
            )
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') break
            if (ctrl.signal.aborted) break
            setExportError(`Clip ${i + 1} failed: ${err instanceof Error ? err.message : 'Unknown error'}`)
            break
          }
        }
      } else {
        for (let i = 0; i < clips.length; i++) {
          if (ctrl.signal.aborted) break
          const clip = clips[i]
          if (clip.endSec <= clip.startSec) continue

          const est = estimateClipDataSize(clipSource, totalDurationSec, clip.startSec, clip.endSec)
          if (est !== null && est > FALLBACK_SIZE_LIMIT) {
            setExportError(
              `Clip ${i + 1} is too large (~${Math.round(est / 1024 / 1024)} MB) for in-memory export. ` +
                'Use Chrome or Edge for streaming export of large clips.'
            )
            break
          }

          setExportState({ clipIdx: i, clipProgress: 0, total: clips.length })

          try {
            const blob = await extractMp4Clip(
              clipSource,
              clip.startSec,
              clip.endSec,
              ratio => {
                setExportState(prev => (prev ? { ...prev, clipProgress: ratio } : null))
              },
              ctrl.signal,
              clipPreciseMode
            )
            const startTag = formatTimestamp(clip.startSec * 1000, showHours).replace(/[:.]/g, '')
            const endTag = formatTimestamp(clip.endSec * 1000, showHours).replace(/[:.]/g, '')
            downloadBlobData(blob, `${baseName}_clip_${i + 1}_${startTag}-${endTag}.mp4`)
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') break
            if (ctrl.signal.aborted) break
            setExportError(`Clip ${i + 1} failed: ${err instanceof Error ? err.message : 'Unknown error'}`)
            break
          }
        }
      }
    } finally {
      abortCtrlRef.current = null
      exportingRef.current = false
      onExportingChange?.(false)
      setExportState(null)
    }
  }, [clipSource, clips, baseName, showHours, onExportingChange, totalDurationSec, clipPreciseMode])

  const handleCancelExport = useCallback(() => {
    abortCtrlRef.current?.abort()
  }, [])

  const handleExportLosslessCut = useCallback(() => {
    if (clips.length === 0) return
    const llcProject = {
      version: 1,
      mediaFileName,
      cutSegments: clips
        .filter(c => c.endSec > c.startSec)
        .map(c => ({
          start: c.startSec,
          end: c.endSec,
          name: c.name,
        })),
    }
    downloadBlob(JSON.stringify(llcProject, null, 2), `${baseName}-proj.llc`, 'application/json')
  }, [clips, mediaFileName, baseName])

  return {
    exportState,
    exportError,
    isExporting: exportState !== null,
    handleExportAll,
    handleCancelExport,
    handleExportLosslessCut,
  }
}
