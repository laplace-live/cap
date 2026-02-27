'use client'

import {
  IconDownload,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconPlus,
  IconTrash,
  IconViewportWide,
} from '@tabler/icons-react'
import { cva } from 'class-variance-authority'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'

import type { Clip } from '@/lib/db'

import { cn } from '@/lib/cn'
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
import { formatTimestamp, parseTimeInput } from '@/lib/time'

import { useClipHistory } from '@/hooks/useClipHistory'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Timestamp } from '@/components/ui/timestamp'

type ClipsManagerProps = {
  /** Clip list for the current media source, provided by the parent's `useLiveQuery`. */
  clips: Clip[]
  /** IndexedDB key identifying the media source. `null` when no media is loaded. */
  sourceKey: string | null
  /** Remote URL or local File to extract clip data from. */
  clipSource: ClipSource | null
  /** The active `<audio>`/`<video>` element used for playhead position and seeking. */
  audioEl: HTMLMediaElement | null
  /** Total duration of the loaded media in seconds. */
  totalDurationSec: number
  /** Original filename of the media (used in LosslessCut project export). */
  mediaFileName: string
  /** Filename without extension, used as a prefix for exported clip filenames. */
  baseName: string
  /** Whether to display timestamps with an hours component. */
  showHours: boolean
  /** Ref that the parent can call to trigger "Export All Clips". */
  exportRef?: RefObject<(() => void) | null>
  /** Ref that the parent can call to trigger "Export LosslessCut Project". */
  exportLosslessCutRef?: RefObject<(() => void) | null>
  /** Callback fired when the export-all operation starts or finishes. */
  onExportingChange?: (exporting: boolean) => void
  /** The currently active (selected) clip ID. */
  activeClipId?: string | null
  /** Callback fired when the active clip changes. */
  onActiveClipChange?: (id: string | null) => void
  /** Ref exposing the history-aware updateClip for external callers. */
  updateClipRef?: RefObject<((id: string, patch: Partial<Omit<Clip, 'id'>>) => void) | null>
  /** Ref exposing undo for the clip history. */
  undoRef?: RefObject<(() => void) | null>
  /** Ref exposing redo for the clip history. */
  redoRef?: RefObject<(() => void) | null>
}

export const CLIP_COLOR_NAMES = ['sky', 'green', 'amber', 'purple', 'rose', 'teal', 'indigo', 'orange'] as const
export type ClipColor = (typeof CLIP_COLOR_NAMES)[number]
export const getClipColor = (index: number): ClipColor => CLIP_COLOR_NAMES[index % CLIP_COLOR_NAMES.length]

export const clipBgVariants = cva('', {
  variants: {
    color: {
      sky: 'bg-sky-500/40',
      green: 'bg-green-500/40',
      amber: 'bg-amber-500/40',
      purple: 'bg-purple-500/40',
      rose: 'bg-rose-500/40',
      teal: 'bg-teal-500/40',
      indigo: 'bg-indigo-500/40',
      orange: 'bg-orange-500/40',
    },
  },
})

export const clipDotVariants = cva('', {
  variants: {
    color: {
      sky: 'bg-sky-500/80',
      green: 'bg-green-500/80',
      amber: 'bg-amber-500/80',
      purple: 'bg-purple-500/80',
      rose: 'bg-rose-500/80',
      teal: 'bg-teal-500/80',
      indigo: 'bg-indigo-500/80',
      orange: 'bg-orange-500/80',
    },
  },
})

export const clipOverlayVariants = cva('', {
  variants: {
    color: {
      sky: 'bg-sky-500/30',
      green: 'bg-green-500/30',
      amber: 'bg-amber-500/30',
      purple: 'bg-purple-500/30',
      rose: 'bg-rose-500/30',
      teal: 'bg-teal-500/30',
      indigo: 'bg-indigo-500/30',
      orange: 'bg-orange-500/30',
    },
  },
})

export const clipOverlayActiveVariants = cva('', {
  variants: {
    color: {
      sky: 'bg-sky-500/60',
      green: 'bg-green-500/60',
      amber: 'bg-amber-500/60',
      purple: 'bg-purple-500/60',
      rose: 'bg-rose-500/60',
      teal: 'bg-teal-500/60',
      indigo: 'bg-indigo-500/60',
      orange: 'bg-orange-500/60',
    },
  },
})

export function ClipsManager({
  clips,
  sourceKey,
  clipSource,
  audioEl,
  totalDurationSec,
  mediaFileName,
  baseName,
  showHours,
  exportRef,
  exportLosslessCutRef,
  onExportingChange,
  activeClipId,
  onActiveClipChange,
  updateClipRef,
  undoRef,
  redoRef,
}: ClipsManagerProps) {
  const audioElRef = useRef(audioEl)
  useEffect(() => {
    audioElRef.current = audioEl
  }, [audioEl])

  const [exportState, setExportState] = useState<{
    clipIdx: number
    clipProgress: number
    total: number
  } | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const abortCtrlRef = useRef<AbortController | null>(null)
  const exportingRef = useRef(false)

  const {
    addClip: historyAdd,
    updateClip: historyUpdate,
    removeClip: historyRemove,
    undo: historyUndo,
    redo: historyRedo,
  } = useClipHistory({
    clips,
    activeClipId: activeClipId ?? null,
    onActiveClipChange,
    sourceKey,
  })

  const addClip = useCallback(() => {
    if (!sourceKey) return
    const currentTime = audioElRef.current?.currentTime ?? 0
    const clip: Clip = {
      id: crypto.randomUUID(),
      sourceKey,
      name: `Clip ${clips.length + 1}`,
      startSec: currentTime,
      endSec: totalDurationSec || currentTime + 10,
      createdAt: Date.now(),
    }
    historyAdd(clip)
    onActiveClipChange?.(clip.id)
  }, [clips.length, sourceKey, totalDurationSec, onActiveClipChange, historyAdd])

  const removeClip = useCallback(
    (id: string) => {
      historyRemove(id)
      if (id === activeClipId) {
        const idx = clips.findIndex(c => c.id === id)
        const next = clips[idx + 1] ?? clips[idx - 1] ?? null
        onActiveClipChange?.(next?.id ?? null)
      }
    },
    [activeClipId, clips, onActiveClipChange, historyRemove]
  )

  const seekTo = useCallback((sec: number) => {
    const el = audioElRef.current
    if (!el) return
    el.currentTime = sec
    if (el.paused) el.play()
  }, [])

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
              ctrl.signal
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
              ctrl.signal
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
  }, [clipSource, clips, baseName, showHours, onExportingChange, totalDurationSec])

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

  useEffect(() => {
    if (exportRef) exportRef.current = handleExportAll
    if (exportLosslessCutRef) exportLosslessCutRef.current = handleExportLosslessCut
    if (updateClipRef) updateClipRef.current = historyUpdate
    if (undoRef) undoRef.current = historyUndo
    if (redoRef) redoRef.current = historyRedo
    return () => {
      if (exportRef) exportRef.current = null
      if (exportLosslessCutRef) exportLosslessCutRef.current = null
      if (updateClipRef) updateClipRef.current = null
      if (undoRef) undoRef.current = null
      if (redoRef) redoRef.current = null
    }
  }, [
    exportRef,
    handleExportAll,
    exportLosslessCutRef,
    handleExportLosslessCut,
    updateClipRef,
    undoRef,
    redoRef,
    historyUpdate,
    historyUndo,
    historyRedo,
  ])

  const isExporting = exportState !== null

  return (
    <div className='flex h-full flex-col'>
      <div className='flex shrink-0 items-center gap-2 border-fg/10 border-b p-3'>
        <span className='font-medium text-sm'>Clips</span>
        <div className='flex-1' />
        {clips.length > 0 &&
          (isExporting ? (
            <Button variant='outline' size='sm' onClick={handleCancelExport}>
              <IconPlayerStopFilled className='size-3' />
              Cancel
            </Button>
          ) : (
            <Button variant='outline' size='sm' onClick={handleExportAll} disabled={!clipSource}>
              <IconDownload />
              Export ({clips.length})
            </Button>
          ))}
        <Button variant='ghost' size='sm' onClick={addClip} disabled={isExporting}>
          <IconPlus />
          Add
        </Button>
      </div>

      <div className='flex-1 overflow-y-auto'>
        {clips.length === 0 ? (
          <p className='py-8 text-center text-fg/40 text-sm'>
            No clips yet. Add a clip to define a time range for export.
          </p>
        ) : (
          <div data-slot='clips-list' className='divide-fg/10'>
            {clips.map((clip, idx) => (
              <ClipRow
                key={clip.id}
                clip={clip}
                index={idx}
                showHours={showHours}
                totalDurationSec={totalDurationSec}
                isExporting={isExporting}
                isActive={activeClipId === clip.id}
                onActivate={() => onActiveClipChange?.(clip.id)}
                onUpdate={historyUpdate}
                onRemove={removeClip}
                onSeek={seekTo}
                onSetFromPlayhead={(id, field) => {
                  const el = audioElRef.current
                  if (!el) return
                  historyUpdate(id, { [field]: el.currentTime })
                }}
              />
            ))}
          </div>
        )}
      </div>

      {(exportState || exportError) && (
        <div className='shrink-0 space-y-2 border-fg/10 border-t p-3 pt-2'>
          {exportError && <p className='text-red-500 text-xs'>{exportError}</p>}

          {exportState && (
            <div className='space-y-1'>
              <div className='flex items-center justify-between'>
                <p className='text-fg/60 text-xs'>
                  Exporting clip {exportState.clipIdx + 1} of {exportState.total}…
                </p>
                <Button variant='ghost' size='sm' className='h-5 text-xs' onClick={handleCancelExport}>
                  Cancel
                </Button>
              </div>
              <Progress
                className='h-2'
                value={Math.round(((exportState.clipIdx + exportState.clipProgress) / exportState.total) * 100)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ClipRow({
  clip,
  index,
  showHours,
  totalDurationSec,
  isExporting,
  isActive,
  onActivate,
  onUpdate,
  onRemove,
  onSeek,
  onSetFromPlayhead,
}: {
  clip: Clip
  index: number
  showHours: boolean
  totalDurationSec: number
  isExporting: boolean
  isActive: boolean
  onActivate: () => void
  onUpdate: (id: string, patch: Partial<Omit<Clip, 'id'>>) => void
  onRemove: (id: string) => void
  onSeek: (sec: number) => void
  onSetFromPlayhead: (id: string, field: 'startSec' | 'endSec') => void
}) {
  const [editingName, setEditingName] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  const color = getClipColor(index)

  const handleStartChange = (value: string) => {
    const sec = parseTimeInput(value)
    if (sec !== null && sec >= 0) onUpdate(clip.id, { startSec: sec })
  }

  const handleEndChange = (value: string) => {
    const sec = parseTimeInput(value)
    if (sec !== null && sec >= 0) onUpdate(clip.id, { endSec: sec })
  }

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: click-to-select clip row
    // biome-ignore lint/a11y/noStaticElementInteractions: click-to-select clip row
    <div className={cn('cursor-pointer px-3 py-2', isActive && 'bg-ac/10')} onClick={onActivate}>
      <div className='mb-2 flex items-center gap-1.5'>
        <div className={cn('size-2.5 shrink-0 rounded-full', clipDotVariants({ color }))} />

        {editingName ? (
          <Input
            ref={nameRef}
            inputSize='sm'
            className='flex-1'
            defaultValue={clip.name}
            autoFocus
            onBlur={e => {
              const v = e.target.value.trim()
              if (v) onUpdate(clip.id, { name: v })
              setEditingName(false)
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                const v = e.currentTarget.value.trim()
                if (v) onUpdate(clip.id, { name: v })
                setEditingName(false)
              }
              if (e.key === 'Escape') setEditingName(false)
            }}
          />
        ) : (
          <button
            type='button'
            className='flex-1 cursor-pointer truncate text-left font-medium text-sm hover:text-ac'
            onClick={() => setEditingName(true)}
          >
            {clip.name}
          </button>
        )}

        <Button
          variant='ghost'
          size='icon-sm'
          onClick={() => onSeek(clip.startSec)}
          aria-label='Play clip'
          disabled={isExporting}
        >
          <IconPlayerPlayFilled className='size-3' />
        </Button>
        <Button
          variant='ghost'
          size='icon-sm'
          tint='red'
          onClick={e => {
            e.stopPropagation()
            onRemove(clip.id)
          }}
          aria-label='Remove clip'
          disabled={isExporting}
        >
          <IconTrash className='size-3' />
        </Button>
      </div>

      <div className='flex items-center gap-1.5'>
        <div className='flex-1 space-y-1'>
          <div className='flex items-center gap-1'>
            <Input
              inputSize='sm'
              className='flex-1 font-mono'
              defaultValue={formatTimestamp(clip.startSec * 1000, showHours)}
              key={`start-${clip.startSec}`}
              placeholder='0:00'
              onBlur={e => handleStartChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleStartChange(e.currentTarget.value)
              }}
            />
            <Button
              variant='ghost'
              size='sm'
              className='shrink-0 text-[10px]'
              onClick={() => onSetFromPlayhead(clip.id, 'startSec')}
              disabled={isExporting}
              title='Set start to current playhead position'
            >
              Set
            </Button>
          </div>
        </div>

        <span className='text-fg/30 text-xs'>–</span>

        <div className='flex-1 space-y-1'>
          <div className='flex items-center gap-1'>
            <Input
              inputSize='sm'
              className='flex-1 font-mono'
              defaultValue={formatTimestamp(clip.endSec * 1000, showHours)}
              key={`end-${clip.endSec}`}
              placeholder={formatTimestamp(totalDurationSec * 1000, showHours)}
              onBlur={e => handleEndChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleEndChange(e.currentTarget.value)
              }}
            />
            <Button
              variant='ghost'
              size='sm'
              className='shrink-0 text-[10px]'
              onClick={() => onSetFromPlayhead(clip.id, 'endSec')}
              disabled={isExporting}
              title='Set end to current playhead position'
            >
              Set
            </Button>
          </div>
        </div>
      </div>

      {clip.endSec > clip.startSec && (
        <p className='mt-1.5 flex items-center gap-1 text-xs'>
          <IconViewportWide className='size-3 opacity-50' />
          <Timestamp ms={(clip.endSec - clip.startSec) * 1000} showHours={showHours} />
        </p>
      )}
      {clip.endSec <= clip.startSec && <p className='mt-1.5 text-red-500 text-xs'>End must be after start</p>}
    </div>
  )
}
