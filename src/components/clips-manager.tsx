'use client'

import {
  IconBrandNeteaseMusic,
  IconBrandShazam,
  IconDownload,
  IconMovie,
  IconMusic,
  IconPlayerStopFilled,
  IconSettings,
  IconSparkles,
} from '@tabler/icons-react'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { Virtuoso } from 'react-virtuoso'

import type { TranscriptToken } from '@/hooks/useAsyncTranscription'
import type { MediaPlayerHandle } from '@/hooks/useMediaPlayer'
import type { Clip } from '@/lib/db'
import type { ClipSource } from '@/lib/mp4-clip'

import { useSettings } from '@/stores/useSettings'

import { useBatchAi } from '@/hooks/useBatchAi'
import { useBatchDetect } from '@/hooks/useBatchDetect'
import { useClipExport } from '@/hooks/useClipExport'
import { useClipHistory } from '@/hooks/useClipHistory'

import { BatchProgressFooter } from '@/components/batch-progress-footer'
import { ClipRow } from '@/components/clip-row'
import { ClipsSettings } from '@/components/clips-settings'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import Loading from '@/components/ui/loading'
import { Tooltip } from '@/components/ui/tooltip'

type ClipsManagerProps = {
  /** Clip list for the current media source, provided by the parent's `useLiveQuery`. */
  clips: Clip[]
  /** IndexedDB key identifying the media source. `null` when no media is loaded. */
  sourceKey: string | null
  /** Remote URL or local File to extract clip data from. */
  clipSource: ClipSource | null
  /** Player handle used to read the playhead and to seek when a clip row is clicked. */
  player: MediaPlayerHandle
  /** Total duration of the loaded media in seconds. */
  totalDurationSec: number
  /** Original filename of the media (used in clips project export). */
  mediaFileName: string
  /** Filename without extension, used as a prefix for exported clip filenames. */
  baseName: string
  /** Transcript tokens used for AI title generation per clip. */
  tokens: TranscriptToken[]
  /** Ref that the parent can call to trigger "Export All Clips". */
  exportRef?: RefObject<(() => void) | null>
  /** Ref that the parent can call to trigger "Export Clips Project". */
  exportClipsProjectRef?: RefObject<(() => void) | null>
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
  player,
  totalDurationSec,
  mediaFileName,
  baseName,
  tokens,
  exportRef,
  exportClipsProjectRef,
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
  // Keep `player` available to imperative callbacks (addClip, sliceClip, seekTo)
  // through a ref, so they can stay stable across re-renders without depending
  // on the live `player.currentTime` / `player.playing` for their identity.
  const playerRef = useRef(player)
  useEffect(() => {
    playerRef.current = player
  }, [player])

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
    handleExportClipsProject,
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

  type PendingBatchAction = { type: 'ai'; action: 'title' | 'song' } | { type: 'detect'; action: 'shazam' | 'ncm' }

  const [pendingBatch, setPendingBatch] = useState<PendingBatchAction | null>(null)

  const batchActionLabels: Record<string, { title: string; description: string; privacy: string }> = {
    'ai:title': {
      title: 'Generate All Titles',
      description: `This will generate AI titles for ${clips.length} clips. Existing clip names will be overwritten.`,
      privacy: 'Subtitle text from each clip will be sent to your configured LLM provider.',
    },
    'ai:song': {
      title: 'Detect All Songs with AI',
      description: `This will detect songs from subtitles for ${clips.length} clips. Existing clip names will be overwritten.`,
      privacy: 'Subtitle text from each clip will be sent as lyrics to your configured LLM provider.',
    },
    'detect:shazam': {
      title: 'Detect All with Shazam',
      description: `This will run Shazam detection on ${clips.length} clips. Existing clip names will be overwritten.`,
      privacy: 'Audio samples from each clip will be sent to the Shazam recognition service.',
    },
    'detect:ncm': {
      title: 'Detect All with Netease Music',
      description: `This will run Netease Music detection on ${clips.length} clips. Existing clip names will be overwritten.`,
      privacy:
        'Audio fingerprints for each clip will be generated locally and the fingerprints will be sent to the Netease Music recognition service.',
    },
  }

  const pendingLabel = pendingBatch ? batchActionLabels[`${pendingBatch.type}:${pendingBatch.action}`] : null

  const handleConfirmBatch = useCallback(() => {
    if (!pendingBatch) return
    if (pendingBatch.type === 'ai') {
      runBatchAi(pendingBatch.action)
    } else {
      runBatchDetect(pendingBatch.action)
    }
    setPendingBatch(null)
  }, [pendingBatch, runBatchAi, runBatchDetect])

  const addClip = useCallback(() => {
    if (!sourceKey) return
    const currentTime = playerRef.current?.currentTime ?? 0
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
    const t = playerRef.current?.currentTime ?? 0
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
    const p = playerRef.current
    if (!p) return
    p.seekTo(sec)
    if (!p.playing) p.togglePlay()
  }, [])

  useEffect(() => {
    if (exportRef) exportRef.current = handleExportAll
    if (exportClipsProjectRef) exportClipsProjectRef.current = handleExportClipsProject
    if (addClipRef) addClipRef.current = addClip
    if (sliceClipRef) sliceClipRef.current = sliceClip
    if (updateClipRef) updateClipRef.current = historyUpdate
    if (undoRef) undoRef.current = historyUndo
    if (redoRef) redoRef.current = historyRedo
    return () => {
      if (exportRef) exportRef.current = null
      if (exportClipsProjectRef) exportClipsProjectRef.current = null
      if (addClipRef) addClipRef.current = null
      if (sliceClipRef) sliceClipRef.current = null
      if (updateClipRef) updateClipRef.current = null
      if (undoRef) undoRef.current = null
      if (redoRef) redoRef.current = null
    }
  }, [
    exportRef,
    handleExportAll,
    exportClipsProjectRef,
    handleExportClipsProject,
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
        <span className='sr-only font-medium text-sm'>Clips</span>
        <Button variant='ghost' size='sm' onClick={addClip} disabled={isExporting || isAnyBatchRunning}>
          <IconMovie />
          Add Clip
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
              <DropdownMenuItem
                disabled={!hasSubtitles || !hasLlm}
                onClick={() => setPendingBatch({ type: 'ai', action: 'title' })}
              >
                <IconSparkles />
                {hasLlm ? 'Generate All Titles…' : 'Generate All Titles… (API Key Required)'}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!hasSubtitles || !hasLlm}
                onClick={() => setPendingBatch({ type: 'ai', action: 'song' })}
              >
                <IconMusic />
                {hasLlm ? 'Detect All Songs with AI…' : 'Detect All Songs with AI… (API Key Required)'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!isLocalSource}
                onClick={() => setPendingBatch({ type: 'detect', action: 'shazam' })}
              >
                <IconBrandShazam />
                {isLocalSource ? 'Detect All with Shazam…' : 'Detect All with Shazam… (Local Media Only)'}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!isLocalSource}
                onClick={() => setPendingBatch({ type: 'detect', action: 'ncm' })}
              >
                <IconBrandNeteaseMusic />
                {isLocalSource ? 'Detect All with Netease Music…' : 'Detect All with Netease Music… (Local Media Only)'}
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
        <BatchProgressFooter
          label={`AI processing ${batchAiProgress.done} of ${batchAiProgress.total} clips…`}
          value={Math.round((batchAiProgress.done / batchAiProgress.total) * 100)}
          onCancel={handleCancelBatchAi}
        />
      )}

      {batchDetectProgress && (
        <BatchProgressFooter
          label={`${batchDetectAction === 'shazam' ? 'Shazam' : 'Netease Music'} detecting ${batchDetectProgress.done} of ${batchDetectProgress.total} clips…`}
          value={Math.round((batchDetectProgress.done / batchDetectProgress.total) * 100)}
          onCancel={handleCancelBatchDetect}
        />
      )}

      {(exportState || exportError) && (
        <BatchProgressFooter
          label={exportState ? `Exporting clip ${exportState.clipIdx + 1} of ${exportState.total}…` : undefined}
          value={
            exportState
              ? Math.round(((exportState.clipIdx + exportState.clipProgress) / exportState.total) * 100)
              : undefined
          }
          onCancel={exportState ? handleCancelExport : undefined}
          error={exportError}
        />
      )}

      <AlertDialog open={!!pendingBatch} onOpenChange={open => !open && setPendingBatch(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingLabel?.title}</AlertDialogTitle>
            <AlertDialogDescription className='space-y-3'>
              <p>{pendingLabel?.description}</p>
              <p>{pendingLabel?.privacy}</p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant='outline'>Cancel</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant='solid' onClick={handleConfirmBatch}>
                Continue
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
