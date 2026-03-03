'use client'

import {
  IconDownload,
  IconMusic,
  IconPlayerStopFilled,
  IconPlus,
  IconSettings,
  IconSparkles,
  IconX,
} from '@tabler/icons-react'
import { type RefObject, useCallback, useEffect, useRef } from 'react'
import { Virtuoso } from 'react-virtuoso'

import type { TranscriptToken } from '@/hooks/useAsyncTranscription'
import type { Clip } from '@/lib/db'
import type { ClipSource } from '@/lib/mp4-clip'

import { useBatchAi } from '@/hooks/useBatchAi'
import { useBatchDetect } from '@/hooks/useBatchDetect'
import { useClipExport } from '@/hooks/useClipExport'
import { useClipHistory } from '@/hooks/useClipHistory'
import { useSettings } from '@/hooks/useSettings'

import { ClipRow } from '@/components/clip-row'
import { ClipsSettings } from '@/components/clips-settings'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import Loading from '@/components/ui/loading'
import { Progress } from '@/components/ui/progress'
import { Tooltip } from '@/components/ui/tooltip'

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
  /** Transcript tokens used for AI title generation per clip. */
  tokens: TranscriptToken[]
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
  /** Ref exposing addClip for external callers (e.g. hotkeys). */
  addClipRef?: RefObject<(() => void) | null>
  /** Ref exposing sliceClip for external callers (e.g. hotkeys). */
  sliceClipRef?: RefObject<(() => void) | null>
  /** Ref exposing the history-aware updateClip for external callers. */
  updateClipRef?: RefObject<((id: string, patch: Partial<Omit<Clip, 'id'>>) => void) | null>
  /** Ref exposing undo for the clip history. */
  undoRef?: RefObject<(() => void) | null>
  /** Ref exposing redo for the clip history. */
  redoRef?: RefObject<(() => void) | null>
  /** Whether the clips settings dialog is open. */
  clipsSettingsOpen?: boolean
  /** Callback to toggle the clips settings dialog. */
  onClipsSettingsOpenChange?: (open: boolean) => void
}

/**
 * Sidebar panel that lists all clips for the current media source. Provides
 * CRUD operations (add / rename / adjust times / remove), batch export via
 * {@link useClipExport}, undo/redo via {@link useClipHistory}, and exposes
 * imperative handles to the parent through refs.
 */
export function ClipsManager({
  clips,
  sourceKey,
  clipSource,
  audioEl,
  totalDurationSec,
  mediaFileName,
  baseName,
  tokens,
  exportRef,
  exportLosslessCutRef,
  onExportingChange,
  activeClipId,
  onActiveClipChange,
  addClipRef,
  sliceClipRef,
  updateClipRef,
  undoRef,
  redoRef,
  clipsSettingsOpen,
  onClipsSettingsOpenChange,
}: ClipsManagerProps) {
  const audioElRef = useRef(audioEl)
  useEffect(() => {
    audioElRef.current = audioEl
  }, [audioEl])

  const {
    addClip: historyAdd,
    updateClip: historyUpdate,
    removeClip: historyRemove,
    undo: historyUndo,
    redo: historyRedo,
    batch: historyBatch,
  } = useClipHistory({
    clips,
    activeClipId: activeClipId ?? null,
    onActiveClipChange,
    sourceKey,
  })

  const {
    exportState,
    exportError,
    isExporting,
    handleExportAll,
    handleExportSingle,
    handleCancelExport,
    handleExportLosslessCut,
  } = useClipExport({
    clipSource,
    clips,
    baseName,
    totalDurationSec,
    mediaFileName,
    tokens,
    onExportingChange,
  })

  const {
    processingIds: batchAiProcessingIds,
    progress: batchAiProgress,
    isRunning: isBatchAiRunning,
    run: runBatchAi,
    cancel: handleCancelBatchAi,
  } = useBatchAi({ clips, tokens, updateClip: historyUpdate })

  const {
    processingIds: batchDetectProcessingIds,
    progress: batchDetectProgress,
    isRunning: isBatchDetectRunning,
    runningAction: batchDetectAction,
    run: runBatchDetect,
    cancel: handleCancelBatchDetect,
  } = useBatchDetect({ clips, clipSource, updateClip: historyUpdate })

  const isAnyBatchRunning = isBatchAiRunning || isBatchDetectRunning
  const isLocalSource = clipSource?.type === 'local'

  const hasLlm = useSettings(s => !!s.aiChatterLlmApiKey)
  const hasSubtitles = tokens.length > 0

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

  const sliceClip = useCallback(() => {
    if (!sourceKey || !activeClipId) return
    const clip = clips.find(c => c.id === activeClipId)
    if (!clip) return
    const t = audioElRef.current?.currentTime ?? 0
    if (t <= clip.startSec || t >= clip.endSec) return
    const newClip: Clip = {
      id: crypto.randomUUID(),
      sourceKey,
      name: `${clip.name} (2)`,
      startSec: t,
      endSec: clip.endSec,
      createdAt: Date.now(),
    }
    historyBatch(() => {
      historyUpdate(activeClipId, { endSec: t })
      historyAdd(newClip)
    })
    onActiveClipChange?.(newClip.id)
  }, [sourceKey, activeClipId, clips, historyUpdate, historyAdd, historyBatch, onActiveClipChange])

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

  useEffect(() => {
    if (exportRef) exportRef.current = handleExportAll
    if (exportLosslessCutRef) exportLosslessCutRef.current = handleExportLosslessCut
    if (addClipRef) addClipRef.current = addClip
    if (sliceClipRef) sliceClipRef.current = sliceClip
    if (updateClipRef) updateClipRef.current = historyUpdate
    if (undoRef) undoRef.current = historyUndo
    if (redoRef) redoRef.current = historyRedo
    return () => {
      if (exportRef) exportRef.current = null
      if (exportLosslessCutRef) exportLosslessCutRef.current = null
      if (addClipRef) addClipRef.current = null
      if (sliceClipRef) sliceClipRef.current = null
      if (updateClipRef) updateClipRef.current = null
      if (undoRef) undoRef.current = null
      if (redoRef) redoRef.current = null
    }
  }, [
    exportRef,
    handleExportAll,
    exportLosslessCutRef,
    handleExportLosslessCut,
    addClipRef,
    addClip,
    sliceClipRef,
    sliceClip,
    updateClipRef,
    undoRef,
    redoRef,
    historyUpdate,
    historyUndo,
    historyRedo,
  ])

  return (
    <div className='flex h-full flex-col'>
      <div className='flex shrink-0 items-center gap-1 border-fg/10 border-b p-3'>
        <span className='font-medium text-sm'>Clips</span>
        <Button variant='ghost' size='sm' onClick={addClip} disabled={isExporting || isAnyBatchRunning}>
          <IconPlus />
          Add
        </Button>
        <div className='flex-1' />
        {clips.length > 0 && (
          <DropdownMenu>
            <Tooltip label='AI batch actions'>
              <DropdownMenuTrigger asChild>
                <Button
                  variant='ghost'
                  size='icon-sm'
                  aria-label='AI batch actions'
                  disabled={isExporting || isAnyBatchRunning}
                >
                  {isAnyBatchRunning ? <Loading /> : <IconSparkles />}
                </Button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align='end'>
              <DropdownMenuItem disabled={!hasSubtitles || !hasLlm} onClick={() => runBatchAi('title')}>
                <IconSparkles />
                {hasLlm ? 'Generate All Titles' : 'Generate All Titles (API Key Required)'}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!hasSubtitles || !hasLlm} onClick={() => runBatchAi('song')}>
                <IconMusic />
                {hasLlm ? 'Detect All Songs' : 'Detect All Songs (API Key Required)'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!isLocalSource} onClick={() => runBatchDetect('shazam')}>
                <IconMusic />
                {isLocalSource ? 'Detect All with Shazam' : 'Detect All with Shazam (Local Media Only)'}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!isLocalSource} onClick={() => runBatchDetect('ncm')}>
                <IconMusic />
                {isLocalSource ? 'Detect All with Netease Music' : 'Detect All with Netease Music (Local Media Only)'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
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
        <Button
          variant='ghost'
          size='icon-sm'
          onClick={() => onClipsSettingsOpenChange?.(true)}
          aria-label='Clips settings'
        >
          <IconSettings />
        </Button>
        <ClipsSettings
          open={!!clipsSettingsOpen}
          onOpenChange={open => onClipsSettingsOpenChange?.(open)}
          hasSubtitles={tokens.length > 0}
          baseName={baseName}
          firstClip={clips[0] ?? null}
        />
      </div>

      <div className='relative flex min-h-0 flex-1 flex-col'>
        {clips.length === 0 ? (
          <div className='flex flex-1 items-center justify-center p-3'>
            <p className='text-center text-fg/30 text-sm'>
              No clips yet. Add a clip to define a time range for export.
            </p>
          </div>
        ) : (
          <Virtuoso
            className='flex-1'
            totalCount={clips.length}
            computeItemKey={idx => clips[idx].id}
            overscan={5}
            itemContent={idx => {
              const clip = clips[idx]
              return (
                <ClipRow
                  clip={clip}
                  index={idx}
                  totalDurationSec={totalDurationSec}
                  isExporting={isExporting}
                  isActive={activeClipId === clip.id}
                  tokens={tokens}
                  isBatchAiProcessing={batchAiProcessingIds.has(clip.id) || batchDetectProcessingIds.has(clip.id)}
                  onActivate={() => onActiveClipChange?.(clip.id)}
                  onUpdate={historyUpdate}
                  onRemove={removeClip}
                  onSeek={seekTo}
                  onExport={handleExportSingle}
                  canExport={!!clipSource}
                  clipSource={clipSource}
                />
              )
            }}
          />
        )}
      </div>

      {batchAiProgress && (
        <div className='shrink-0 space-y-1 border-fg/10 border-t p-3 pt-2'>
          <div className='flex items-center justify-between'>
            <p className='text-fg/60 text-xs'>
              AI processing {batchAiProgress.done} of {batchAiProgress.total} clips…
            </p>
            <Button variant='ghost' size='sm' className='h-5 text-xs' onClick={handleCancelBatchAi}>
              <IconX className='size-3' />
              Cancel
            </Button>
          </div>
          <Progress className='h-2' value={Math.round((batchAiProgress.done / batchAiProgress.total) * 100)} />
        </div>
      )}

      {batchDetectProgress && (
        <div className='shrink-0 space-y-1 border-fg/10 border-t p-3 pt-2'>
          <div className='flex items-center justify-between'>
            <p className='text-fg/60 text-xs'>
              {batchDetectAction === 'shazam' ? 'Shazam' : 'Netease Music'} detecting {batchDetectProgress.done} of{' '}
              {batchDetectProgress.total} clips…
            </p>
            <Button variant='ghost' size='sm' className='h-5 text-xs' onClick={handleCancelBatchDetect}>
              <IconX className='size-3' />
              Cancel
            </Button>
          </div>
          <Progress className='h-2' value={Math.round((batchDetectProgress.done / batchDetectProgress.total) * 100)} />
        </div>
      )}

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
