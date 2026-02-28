/**
 * Manages the full clip export lifecycle: batch streaming export via the
 * File System Access API (Chrome/Edge), in-memory fallback for unsupported
 * browsers, LosslessCut project export, progress tracking, and cancellation.
 *
 * @module useClipExport
 */

import { useCallback, useRef, useState } from 'react'

import type { TranscriptToken } from '@/hooks/useAsyncTranscription'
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

import { tokensToSRT } from '@/hooks/useAsyncTranscription'
import { DEFAULT_CLIP_FILENAME_TEMPLATE, useSettings } from '@/hooks/useSettings'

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
 * Filter tokens that overlap a clip's time range and shift their timestamps
 * so the clip starts at t=0.
 */
function extractClipTokens(tokens: TranscriptToken[], startSec: number, endSec: number): TranscriptToken[] {
  const startMs = startSec * 1000
  const endMs = endSec * 1000
  return tokens
    .filter(t => t.end_ms > startMs && t.start_ms < endMs)
    .map(t => ({
      ...t,
      start_ms: Math.max(0, t.start_ms - startMs),
      end_ms: Math.min(endMs - startMs, t.end_ms - startMs),
    }))
}

/**
 * Format seconds into dot-separated HH.MM.SS for use in filenames.
 */
export function formatFilenameTimestamp(sec: number): string {
  const totalSec = Math.round(Math.max(0, sec))
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  return `${h}.${String(m).padStart(2, '0')}.${String(s).padStart(2, '0')}`
}

const UNSAFE_FILENAME_CHARS = /[/\\:*?"<>|]/g

/**
 * Resolve a filename template by replacing {placeholder} tokens with values.
 * Strips characters that are invalid in filenames on Windows/macOS/Linux.
 */
export function formatClipFilename(
  template: string,
  vars: { filename: string; index: number; name: string; cut_from: string; cut_to: string }
): string {
  return template
    .replace(/\{filename\}/g, vars.filename)
    .replace(/\{index\}/g, String(vars.index))
    .replace(/\{name\}/g, vars.name)
    .replace(/\{cut_from\}/g, vars.cut_from)
    .replace(/\{cut_to\}/g, vars.cut_to)
    .replace(UNSAFE_FILENAME_CHARS, '')
    .trim()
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
  totalDurationSec: number
  mediaFileName: string
  tokens: TranscriptToken[]
  onExportingChange?: (exporting: boolean) => void
}) {
  const { clipSource, clips, baseName, totalDurationSec, mediaFileName, tokens, onExportingChange } = opts
  const clipPreciseMode = useSettings(s => s.clipPreciseMode)
  const clipStreamMode = useSettings(s => s.clipStreamMode)
  const clipExportSubtitles = useSettings(s => s.clipExportSubtitles)
  const clipFilenameTemplate = useSettings(s => s.clipFilenameTemplate)
  const mediaExt = clipStreamMode === 'audio' ? 'm4a' : 'mp4'

  const [exportState, setExportState] = useState<ExportState | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const abortCtrlRef = useRef<AbortController | null>(null)
  const exportingRef = useRef(false)

  const makeExportFilename = useCallback(
    (clip: Clip, index: number, ext: string) => {
      const resolved = formatClipFilename(clipFilenameTemplate || DEFAULT_CLIP_FILENAME_TEMPLATE, {
        filename: baseName,
        index: index + 1,
        name: clip.name,
        cut_from: formatFilenameTimestamp(clip.startSec),
        cut_to: formatFilenameTimestamp(clip.endSec),
      })
      return `${resolved}.${ext}`
    },
    [baseName, clipFilenameTemplate]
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
            const writable = await createFileInDirectory(dir, makeExportFilename(clip, i, mediaExt))
            await exportClipStreaming(clipSource, clip, writable, i, clips.length, ctrl.signal)
            if (clipExportSubtitles && tokens.length > 0) {
              const clipTokens = extractClipTokens(tokens, clip.startSec, clip.endSec)
              if (clipTokens.length > 0) {
                const srt = tokensToSRT(clipTokens)
                const srtWritable = await createFileInDirectory(dir, makeExportFilename(clip, i, 'srt'))
                const encoder = new TextEncoder()
                await srtWritable.write(encoder.encode(srt))
                await srtWritable.close()
              }
            }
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
            const ok = await exportClipInMemory(
              clipSource,
              clip,
              makeExportFilename(clip, i, mediaExt),
              i,
              clips.length,
              ctrl.signal
            )
            if (!ok) break
            if (clipExportSubtitles && tokens.length > 0) {
              const clipTokens = extractClipTokens(tokens, clip.startSec, clip.endSec)
              if (clipTokens.length > 0) {
                downloadBlob(tokensToSRT(clipTokens), makeExportFilename(clip, i, 'srt'), 'text/srt')
              }
            }
          } catch (err) {
            if (isAbortError(err) || ctrl.signal.aborted) break
            setExportError(`Clip ${i + 1} failed: ${err instanceof Error ? err.message : 'Unknown error'}`)
            break
          }
        }
      }
    })
  }, [
    clipSource,
    clips,
    withExportLifecycle,
    makeExportFilename,
    exportClipStreaming,
    exportClipInMemory,
    clipExportSubtitles,
    mediaExt,
    tokens,
  ])

  const handleCancelExport = useCallback(() => {
    abortCtrlRef.current?.abort()
  }, [])

  const handleExportSingle = useCallback(
    async (clip: Clip, index: number) => {
      if (!clipSource || clip.endSec <= clip.startSec) return

      const filename = makeExportFilename(clip, index, mediaExt)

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
          if (clipExportSubtitles && tokens.length > 0) {
            const clipTokens = extractClipTokens(tokens, clip.startSec, clip.endSec)
            if (clipTokens.length > 0) {
              downloadBlob(tokensToSRT(clipTokens), makeExportFilename(clip, index, 'srt'), 'text/srt')
            }
          }
        } catch (err) {
          if (!isAbortError(err) && !ctrl.signal.aborted) {
            setExportError(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`)
          }
        }
      })
    },
    [
      clipSource,
      withExportLifecycle,
      makeExportFilename,
      exportClipStreaming,
      exportClipInMemory,
      clipExportSubtitles,
      mediaExt,
      tokens,
    ]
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
