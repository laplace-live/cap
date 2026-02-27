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
  pickSaveFile,
  supportsDirectoryPicker,
  supportsStreamingSave,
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

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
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
  const clipStreamMode = useSettings(s => s.clipStreamMode)

  const [exportState, setExportState] = useState<ExportState | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const abortCtrlRef = useRef<AbortController | null>(null)
  const exportingRef = useRef(false)

  const makeFilename = useCallback(
    (clip: Clip, index: number) => {
      const startTag = formatTimestamp(clip.startSec * 1000, showHours).replace(/[:.]/g, '')
      const endTag = formatTimestamp(clip.endSec * 1000, showHours).replace(/[:.]/g, '')
      const ext = clipStreamMode === 'audio' ? 'm4a' : 'mp4'
      return `${baseName}_clip_${index + 1}_${startTag}-${endTag}.${ext}`
    },
    [baseName, showHours, clipStreamMode]
  )

  const exportClipStreaming = useCallback(
    async (
      source: ClipSource,
      clip: Clip,
      writable: FileSystemWritableFileStream,
      clipIdx: number,
      total: number,
      signal: AbortSignal
    ) => {
      setExportState({ clipIdx, clipProgress: 0, total })
      await extractMp4ClipToStream(
        source,
        clip.startSec,
        clip.endSec,
        writable,
        ratio => setExportState(prev => (prev ? { ...prev, clipProgress: ratio } : null)),
        signal,
        clipPreciseMode,
        clipStreamMode
      )
    },
    [clipPreciseMode, clipStreamMode]
  )

  const exportClipInMemory = useCallback(
    async (
      source: ClipSource,
      clip: Clip,
      filename: string,
      clipIdx: number,
      total: number,
      signal: AbortSignal
    ): Promise<boolean> => {
      const est = estimateClipDataSize(source, totalDurationSec, clip.startSec, clip.endSec)
      if (est !== null && est > FALLBACK_SIZE_LIMIT) {
        setExportError(
          `Clip ${clipIdx + 1} is too large (~${Math.round(est / 1024 / 1024)} MB) for in-memory export. ` +
            'Use Chrome or Edge for streaming export of large clips.'
        )
        return false
      }
      setExportState({ clipIdx, clipProgress: 0, total })
      const blob = await extractMp4Clip(
        source,
        clip.startSec,
        clip.endSec,
        ratio => setExportState(prev => (prev ? { ...prev, clipProgress: ratio } : null)),
        signal,
        clipPreciseMode,
        clipStreamMode
      )
      downloadBlobData(blob, filename)
      return true
    },
    [totalDurationSec, clipPreciseMode, clipStreamMode]
  )

  const withExportLifecycle = useCallback(
    async (fn: (ctrl: AbortController) => Promise<void>) => {
      if (exportingRef.current) return
      exportingRef.current = true
      onExportingChange?.(true)
      setExportError(null)

      const ctrl = new AbortController()
      abortCtrlRef.current = ctrl

      try {
        await fn(ctrl)
      } finally {
        abortCtrlRef.current = null
        exportingRef.current = false
        onExportingChange?.(false)
        setExportState(null)
      }
    },
    [onExportingChange]
  )

  const handleExportAll = useCallback(async () => {
    if (!clipSource || clips.length === 0) return

    await withExportLifecycle(async ctrl => {
      if (supportsDirectoryPicker()) {
        let dir: FileSystemDirectoryHandle
        try {
          dir = await pickSaveDirectory()
        } catch (err) {
          if (isAbortError(err)) return
          throw err
        }

        for (let i = 0; i < clips.length; i++) {
          if (ctrl.signal.aborted) break
          const clip = clips[i]
          if (clip.endSec <= clip.startSec) continue
          try {
            const writable = await createFileInDirectory(dir, makeFilename(clip, i))
            await exportClipStreaming(clipSource, clip, writable, i, clips.length, ctrl.signal)
          } catch (err) {
            if (isAbortError(err) || ctrl.signal.aborted) break
            setExportError(`Clip ${i + 1} failed: ${err instanceof Error ? err.message : 'Unknown error'}`)
            break
          }
        }
      } else {
        for (let i = 0; i < clips.length; i++) {
          if (ctrl.signal.aborted) break
          const clip = clips[i]
          if (clip.endSec <= clip.startSec) continue
          try {
            const ok = await exportClipInMemory(clipSource, clip, makeFilename(clip, i), i, clips.length, ctrl.signal)
            if (!ok) break
          } catch (err) {
            if (isAbortError(err) || ctrl.signal.aborted) break
            setExportError(`Clip ${i + 1} failed: ${err instanceof Error ? err.message : 'Unknown error'}`)
            break
          }
        }
      }
    })
  }, [clipSource, clips, withExportLifecycle, makeFilename, exportClipStreaming, exportClipInMemory])

  const handleCancelExport = useCallback(() => {
    abortCtrlRef.current?.abort()
  }, [])

  const handleExportSingle = useCallback(
    async (clip: Clip, index: number) => {
      if (!clipSource || clip.endSec <= clip.startSec) return

      const filename = makeFilename(clip, index)

      await withExportLifecycle(async ctrl => {
        try {
          if (supportsStreamingSave()) {
            let writable: FileSystemWritableFileStream
            try {
              writable = await pickSaveFile(filename)
            } catch (err) {
              if (isAbortError(err)) return
              throw err
            }
            await exportClipStreaming(clipSource, clip, writable, 0, 1, ctrl.signal)
          } else {
            await exportClipInMemory(clipSource, clip, filename, 0, 1, ctrl.signal)
          }
        } catch (err) {
          if (!isAbortError(err) && !ctrl.signal.aborted) {
            setExportError(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`)
          }
        }
      })
    },
    [clipSource, withExportLifecycle, makeFilename, exportClipStreaming, exportClipInMemory]
  )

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
    handleExportSingle,
    handleCancelExport,
    handleExportLosslessCut,
  }
}
