'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import type { RecentItem } from '@/lib/db'

import { useRecentItems } from '@/hooks/useRecentItems'

export interface UseRecentMediaOptions {
  /** Make a `File` the current editor media. */
  loadFile: (file: File) => void
  /** Make a URL the current editor media. */
  loadUrl: (url: string) => void
  /**
   * Open the editor's existing hidden `<input type="file">` picker. Used as
   * the fallback when the File System Access API isn't available (Safari) or
   * when its picker fails for a non-cancel reason.
   */
  fallbackOpenPicker: () => void
  /**
   * Media supplied through props (deep-link search params, transcription-list
   * hand-off, etc.). Recorded once whenever they transition to a non-null
   * value so the menu reflects what the editor actually has open.
   */
  externalMediaUrl?: string | null
  externalLocalFile?: File | null
}

/**
 * Editor-facing orchestration for the "Open Recent…" submenu. Wraps the
 * lower-level `useRecentItems` Dexie hook with the FSA picker, the
 * permission re-prompt flow for stored handles, and the prop-tracking
 * effects. Lives in its own module so the editor doesn't have to carry
 * ~110 lines of feature-specific glue inline.
 */
export function useRecentMedia({
  loadFile,
  loadUrl,
  fallbackOpenPicker,
  externalMediaUrl,
  externalLocalFile,
}: UseRecentMediaOptions) {
  const { recents, record, clear } = useRecentItems()
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)

  const loadFileAndRecord = useCallback(
    (file: File, handle?: FileSystemFileHandle) => {
      loadFile(file)
      void record({ kind: 'file', file, handle })
    },
    [loadFile, record]
  )

  const loadUrlAndRecord = useCallback(
    (url: string) => {
      loadUrl(url)
      void record({ kind: 'url', url })
    },
    [loadUrl, record]
  )

  // Prefer the File System Access API for the menu picker so we get a
  // `FileSystemFileHandle` we can re-open from "Open Recent" later. Falls
  // back to the caller-supplied `<input type="file">` trigger on Safari (and
  // any case where the user cancels — `AbortError` is the spec-defined cancel
  // signal and shouldn't bubble as a real error).
  const pickLocalMedia = useCallback(async () => {
    if (typeof window.showOpenFilePicker !== 'function') {
      fallbackOpenPicker()
      return
    }
    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: 'Media files',
            accept: {
              'video/*': ['.mp4', '.webm', '.mov', '.mkv', '.m4v'],
              'audio/*': ['.mp3', '.wav', '.flac', '.ogg', '.m4a'],
            },
          },
        ],
      })
      const file = await handle.getFile()
      loadFileAndRecord(file, handle)
    } catch (err) {
      if ((err as DOMException).name === 'AbortError') return
      // Permission denied / other failure: fall back to the regular picker
      // so the user still gets a way in.
      fallbackOpenPicker()
    }
  }, [loadFileAndRecord, fallbackOpenPicker])

  const openRecentItem = useCallback(
    async (item: RecentItem) => {
      if (item.kind === 'url' && item.url) {
        loadUrlAndRecord(item.url)
        return
      }
      if (item.kind === 'file' && item.fileHandle) {
        try {
          // `requestPermission` needs transient user activation — it's safe
          // here because we got into this callback from a click. The handle
          // may have been revoked since it was stored, so we always check.
          const handle = item.fileHandle
          const status = (await handle.queryPermission?.({ mode: 'read' })) ?? 'prompt'
          const granted = status === 'granted' || (await handle.requestPermission?.({ mode: 'read' })) === 'granted'
          if (!granted) {
            toast.error('Permission to open this file was denied')
            return
          }
          const file = await handle.getFile()
          loadFileAndRecord(file, handle)
        } catch (err) {
          toast.error(`Could not re-open file: ${(err as Error).message}`)
        }
        return
      }
      // No handle available (drag-drop or `<input>` fallback): browsers
      // can't auto-reopen a `File` across sessions, so the best we can do
      // is open the picker and let the user re-select it.
      toast.message('Re-select this file from the picker', {
        description: item.fileName ?? item.label,
      })
      void pickLocalMedia()
    },
    [loadUrlAndRecord, loadFileAndRecord, pickLocalMedia]
  )

  const confirmClear = useCallback(() => {
    void clear()
    setClearConfirmOpen(false)
  }, [clear])

  // Effects deliberately key on the primitive identities so we don't keep
  // re-recording the same prop-supplied media on unrelated re-renders.
  useEffect(() => {
    if (!externalMediaUrl) return
    void record({ kind: 'url', url: externalMediaUrl })
  }, [externalMediaUrl, record])

  useEffect(() => {
    if (!externalLocalFile) return
    void record({ kind: 'file', file: externalLocalFile })
  }, [externalLocalFile, record])

  return {
    recents,
    loadFileAndRecord,
    loadUrlAndRecord,
    pickLocalMedia,
    openRecentItem,
    clearConfirmOpen,
    setClearConfirmOpen,
    confirmClear,
  }
}
