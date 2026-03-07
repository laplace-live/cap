'use client'

import { IconArrowDown, IconArrowUp, IconSearch, IconX } from '@tabler/icons-react'
import { useLiveQuery } from 'dexie-react-hooks'
import JSON5 from 'json5'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHotkeys } from 'react-hotkeys-hook'
import { useDefaultLayout } from 'react-resizable-panels'
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso'
import { toast } from 'sonner'

import type { TranscriptResult } from '@/hooks/useAsyncTranscription'
import type { ClipSource } from '@/lib/mp4-clip'

import { isBilibiliSubtitle, parseBilibiliSubtitle } from '@/lib/bilibili-subtitle'
import { ACCEPTED_MEDIA_FORMATS } from '@/lib/const'
import { type Clip, db } from '@/lib/db'
import { nf } from '@/lib/numbers'
import { parseSRT } from '@/lib/srt'

import { useMediaPlayer } from '@/hooks/useMediaPlayer'
import { useMediaSource } from '@/hooks/useMediaSource'
import { useSettings } from '@/hooks/useSettings'
import { useTranscriptViewer } from '@/hooks/useTranscriptViewer'

import { ClipsManager } from '@/components/clips-manager'
import { DropOverlay } from '@/components/drop-overlay'
import { MediaControls } from '@/components/media-controls'
import { SegmentRow } from '@/components/transcript-segment'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group'
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from '@/components/ui/menubar'
import { ResizableGroup, ResizablePanel, ResizableSeparator } from '@/components/ui/resizable'
import { Timestamp } from '@/components/ui/timestamp'

type MediaEditorProps = {
  transcript?: TranscriptResult | null
  filename?: string
  audioUrl?: string | null
  localMediaUrl?: string | null
  localMediaFile?: File | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function MediaEditor({
  transcript: externalTranscript,
  filename: externalFilename,
  audioUrl,
  localMediaUrl,
  localMediaFile,
  open,
  onOpenChange,
}: MediaEditorProps) {
  const mediaInputRef = useRef<HTMLInputElement>(null)
  const srtInputRef = useRef<HTMLInputElement>(null)
  const transcriptJsonInputRef = useRef<HTMLInputElement>(null)
  const llcInputRef = useRef<HTMLInputElement>(null)

  const [urlDialogOpen, setUrlDialogOpen] = useState(false)
  const [urlInput, setUrlInput] = useState('')

  const [subtitleFile, setSubtitleFile] = useState<File | null>(null)
  const [internalTranscript, setInternalTranscript] = useState<TranscriptResult | null>(null)
  const [preserveSubtitleSegments, setPreserveSubtitleSegments] = useState(false)
  const handleSrtFile = useCallback((file: File) => {
    setSubtitleFile(file)
    setPreserveSubtitleSegments(true)
    file.text().then(text => {
      const tokens = parseSRT(text)
      setInternalTranscript({
        id: `local-${file.name}-${Date.now()}`,
        text: tokens.map(t => t.text).join(''),
        tokens,
      })
    })
  }, [])
  const handleJsonFile = useCallback((file: File) => {
    setSubtitleFile(file)
    file.text().then(text => {
      try {
        const data = JSON.parse(text)
        if (isBilibiliSubtitle(data)) {
          setPreserveSubtitleSegments(true)
          const tokens = parseBilibiliSubtitle(data)
          setInternalTranscript({
            id: `local-${file.name}-${Date.now()}`,
            text: tokens.map(t => t.text).join(''),
            tokens,
          })
        } else {
          setPreserveSubtitleSegments(false)
          const result = data as TranscriptResult
          setInternalTranscript({
            id: result.id ?? `local-${file.name}-${Date.now()}`,
            text: result.text ?? '',
            tokens: result.tokens ?? [],
          })
        }
      } catch {
        // invalid JSON
      }
    })
  }, [])
  const handleSubtitleFile = useCallback(
    (file: File) => {
      if (file.name.endsWith('.json')) {
        handleJsonFile(file)
      } else {
        handleSrtFile(file)
      }
    },
    [handleSrtFile, handleJsonFile]
  )

  const { resolvedUrl, hasOverride, overrideFile, loadFile, loadUrl, clearFile } = useMediaSource(
    audioUrl,
    localMediaUrl
  )

  const handleDroppedFiles = useCallback(
    (files: File[]) => {
      const mediaFiles: File[] = []
      const subtitleFiles: File[] = []

      for (const f of files) {
        const type = f.type.toLowerCase()
        const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
        if (
          type.startsWith('video/') ||
          type.startsWith('audio/') ||
          ['mp4', 'webm', 'mov', 'mkv', 'mp3', 'wav', 'flac', 'ogg', 'm4a', 'm4v'].includes(ext)
        ) {
          mediaFiles.push(f)
        } else if (ext === 'srt' || ext === 'json') {
          subtitleFiles.push(f)
        }
      }

      const mediaFile = mediaFiles[0]
      if (mediaFile) {
        loadFile(mediaFile)
      }

      if (!externalTranscript && subtitleFiles.length > 0) {
        let transcriptFile: File | undefined

        if (mediaFile) {
          const base = mediaFile.name.replace(/\.[^.]+$/, '')
          transcriptFile = subtitleFiles.find(
            f => f.name === `${base}_transcript.srt` || f.name === `${base}_transcript.json`
          )
        }

        if (!transcriptFile) {
          transcriptFile = subtitleFiles[0]
        }

        if (transcriptFile) {
          handleSubtitleFile(transcriptFile)
        }
      }
    },
    [loadFile, handleSubtitleFile, externalTranscript]
  )

  const transcript = externalTranscript ?? internalTranscript
  const filename = externalFilename ?? overrideFile?.name ?? localMediaFile?.name ?? 'Untitled'
  const baseName = filename.replace(/\.[^.]+$/, '')

  const player = useMediaPlayer()

  const showSpeakerPerChunk = useSettings(s => s.transcriptShowSpeakerPerChunk)
  const setShowSpeakerPerChunk = useSettings(s => s.setTranscriptShowSpeakerPerChunk)
  const followActive = useSettings(s => s.transcriptFollowActive)
  const setFollowActive = useSettings(s => s.setTranscriptFollowActive)

  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'media-editor-layout',
    storage: typeof window !== 'undefined' ? localStorage : undefined,
  })

  const isLocalSrt = !externalTranscript && !!internalTranscript && preserveSubtitleSegments

  const {
    tokens,
    segments,
    hasSpeakers,
    getDisplayName,
    handleRenameSpeaker,
    searchQuery,
    setSearchQuery,
    filtered,
    highlights,
    isFiltering,
    activeSegId,
    seekTo,
    handleDownloadSRT,
    handleDownloadTXT,
  } = useTranscriptViewer({
    transcript,
    mediaEl: player.mediaEl,
    showSpeakerPerChunk,
    baseName,
    isLocalSrt,
  })

  // --- Clips state ---

  const clipSource = useMemo<ClipSource | null>(() => {
    if (overrideFile) return { type: 'local', file: overrideFile }
    if (hasOverride && resolvedUrl) return { type: 'remote', url: resolvedUrl }
    if (localMediaFile) return { type: 'local', file: localMediaFile }
    if (audioUrl) return { type: 'remote', url: audioUrl }
    return null
  }, [overrideFile, hasOverride, resolvedUrl, localMediaFile, audioUrl])

  const sourceKey = useMemo(() => {
    if (!clipSource) return null
    if (clipSource.type === 'remote') return clipSource.url
    return `${clipSource.file.name}:${clipSource.file.size}`
  }, [clipSource])

  const clips = useLiveQuery(
    () => (sourceKey ? db.clips.where('sourceKey').equals(sourceKey).sortBy('createdAt') : []),
    [sourceKey],
    []
  )
  const exportAllClipsRef = useRef<(() => void) | null>(null)
  const exportLosslessCutRef = useRef<(() => void) | null>(null)
  const [isExportingClips, setIsExportingClips] = useState(false)
  const [clipsSettingsOpen, setClipsSettingsOpen] = useState(false)
  const [activeClipId, setActiveClipId] = useState<string | null>(null)
  const addClipRef = useRef<(() => void) | null>(null)
  const sliceClipRef = useRef<(() => void) | null>(null)
  const undoClipRef = useRef<(() => void) | null>(null)
  const redoClipRef = useRef<(() => void) | null>(null)
  const updateClipRef = useRef<((id: string, patch: Partial<Omit<Clip, 'id'>>) => void) | null>(null)

  const handleImportLosslessCut = useCallback(
    (file: File) => {
      if (!sourceKey) return
      file.text().then(text => {
        try {
          const project = JSON5.parse(text)
          const segments = project.cutSegments
          if (!Array.isArray(segments)) {
            toast.error('Invalid LosslessCut project: no cutSegments found')
            return
          }

          const now = Date.now()
          let addedCount = 0
          const newClips: Clip[] = segments
            .filter(
              (s: { start?: unknown; end?: unknown }) =>
                typeof s.start === 'number' && typeof s.end === 'number' && s.end > s.start
            )
            .filter(
              (s: { start: number; end: number; name?: string }) =>
                !clips.some(c => c.startSec === s.start && c.endSec === s.end && (!s.name || c.name === s.name))
            )
            .map((s: { start: number; end: number; name?: string }) => ({
              id: crypto.randomUUID(),
              sourceKey,
              name: s.name || `Clip ${clips.length + ++addedCount}`,
              startSec: s.start,
              endSec: s.end,
              createdAt: now + addedCount,
            }))

          if (newClips.length > 0) {
            db.clips.bulkAdd(newClips)
            setActiveClipId(newClips[0].id)
            toast.success(`Imported ${newClips.length} clip${newClips.length === 1 ? '' : 's'}`)
          } else {
            toast.info('No new clips to import (all segments already exist)')
          }
        } catch {
          toast.error('Failed to parse LosslessCut project file')
        }
      })
    },
    [sourceKey, clips]
  )

  useHotkeys('c', () => addClipRef.current?.(), { enabled: open })
  useHotkeys('s', () => sliceClipRef.current?.(), { enabled: open && !!activeClipId })
  useHotkeys('meta+z, ctrl+z', () => undoClipRef.current?.(), { preventDefault: true, enabled: open })
  useHotkeys('meta+shift+z, ctrl+shift+z', () => redoClipRef.current?.(), { preventDefault: true, enabled: open })
  useHotkeys(
    'alt+f',
    () => {
      const next = !followActive
      setFollowActive(next)
      toast(next ? 'Follow Active Segment enabled' : 'Follow Active Segment disabled', {
        id: 'follow-active-toggle',
      })
    },
    { preventDefault: true, enabled: open }
  )

  const totalDurationSec = useMemo(() => {
    const last = tokens.at(-1)
    return last ? last.end_ms / 1000 : 0
  }, [tokens])

  const activeClip = useMemo(
    () => (activeClipId ? (clips.find(c => c.id === activeClipId) ?? null) : null),
    [clips, activeClipId]
  )

  const handleSetActiveClipBound = useCallback(
    (field: 'startSec' | 'endSec', sec: number) => {
      if (!activeClipId) return
      updateClipRef.current?.(activeClipId, { [field]: sec })
    },
    [activeClipId]
  )

  // --- Virtuoso follow-active scroll ---
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const [visibleRange, setVisibleRange] = useState({ startIndex: 0, endIndex: 0 })

  const activeSegIdx = useMemo(() => {
    if (activeSegId == null) return -1
    return filtered.findIndex(s => s.id === activeSegId)
  }, [activeSegId, filtered])

  const activeAboveView = activeSegIdx >= 0 && activeSegIdx < visibleRange.startIndex
  const activeBelowView = activeSegIdx >= 0 && activeSegIdx > visibleRange.endIndex
  const activeOutOfView = activeAboveView || activeBelowView

  const scrollToActive = useCallback(() => {
    if (activeSegIdx >= 0) {
      virtuosoRef.current?.scrollToIndex({ index: activeSegIdx, align: 'center', behavior: 'smooth' })
    }
  }, [activeSegIdx])

  useEffect(() => {
    if (!followActive || activeSegId == null) return
    const idx = filtered.findIndex(s => s.id === activeSegId)
    if (idx >= 0) {
      virtuosoRef.current?.scrollToIndex({ index: idx, align: 'center', behavior: 'smooth' })
    }
  }, [followActive, activeSegId, filtered])

  // --- Scroll lock when editor is open ---

  useEffect(() => {
    if (!open) return
    const html = document.documentElement
    const prevHtml = html.style.overflow
    html.style.overflow = 'hidden'
    return () => {
      html.style.overflow = prevHtml
    }
  }, [open])

  if (!open) return null

  return (
    <DropOverlay
      className='fixed inset-0 z-50 flex flex-col bg-bg'
      onFileDrop={handleDroppedFiles}
      description='Video, audio, SRT subtitles, or JSON transcripts'
    >
      {/* Hidden file inputs for menubar actions */}
      <input
        ref={mediaInputRef}
        type='file'
        accept={ACCEPTED_MEDIA_FORMATS}
        className='hidden'
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) loadFile(f)
          e.target.value = ''
        }}
      />
      <input
        ref={srtInputRef}
        type='file'
        accept='.srt,text/srt,application/x-subrip'
        className='hidden'
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) handleSrtFile(f)
          e.target.value = ''
        }}
      />
      <input
        ref={transcriptJsonInputRef}
        type='file'
        accept='.json,application/json'
        className='hidden'
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) handleJsonFile(f)
          e.target.value = ''
        }}
      />
      <input
        ref={llcInputRef}
        type='file'
        accept='.llc,application/json'
        className='hidden'
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) handleImportLosslessCut(f)
          e.target.value = ''
        }}
      />

      <Dialog
        open={urlDialogOpen}
        onOpenChange={open => {
          setUrlDialogOpen(open)
          if (!open) setUrlInput('')
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Load Media from URL</DialogTitle>
            <DialogDescription>
              The remote server must have proper CORS headers configured for playback to work.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={e => {
              e.preventDefault()
              if (urlInput.trim()) {
                loadUrl(urlInput.trim())
                setUrlDialogOpen(false)
                setUrlInput('')
              }
            }}
          >
            <Input
              placeholder='https://example.com/video.mp4'
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              autoFocus
            />
            <DialogFooter className='mt-3'>
              <Button type='submit' variant='solid' disabled={!urlInput.trim()}>
                Load
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Header */}
      <header className='flex shrink-0 items-center gap-2 border-fg/10 border-b px-4'>
        <h1 className='font-logo font-semibold text-xl tracking-tight'>LAPLACE Cap</h1>
        <Menubar className='border-none'>
          <MenubarMenu>
            <MenubarTrigger>File</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onClick={() => mediaInputRef.current?.click()}>Load Local Media…</MenubarItem>
              <MenubarItem onClick={() => setUrlDialogOpen(true)}>Load Remote Media from URL…</MenubarItem>
              {audioUrl && (
                <MenubarItem asChild>
                  <a href={audioUrl} download={filename} target='_blank'>
                    Download Media
                  </a>
                </MenubarItem>
              )}
              {hasOverride && (
                <>
                  <MenubarSeparator />
                  <MenubarItem onClick={clearFile}>Unload Media</MenubarItem>
                </>
              )}
              <MenubarSeparator />
              <MenubarItem onClick={() => onOpenChange(false)}>Close Editor</MenubarItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>View</MenubarTrigger>
            <MenubarContent>
              <MenubarCheckboxItem checked={followActive} onCheckedChange={setFollowActive}>
                Follow Active Segment
                <MenubarShortcut>⌥F</MenubarShortcut>
              </MenubarCheckboxItem>
              {hasSpeakers && (
                <MenubarCheckboxItem checked={showSpeakerPerChunk} onCheckedChange={setShowSpeakerPerChunk}>
                  Always Show Speaker Labels
                </MenubarCheckboxItem>
              )}
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>Subtitles</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onClick={() => srtInputRef.current?.click()}>Load SRT Subtitles…</MenubarItem>
              <MenubarItem onClick={() => transcriptJsonInputRef.current?.click()}>
                Load Soniox JSON Subtitles…
              </MenubarItem>
              {subtitleFile && (
                <MenubarItem
                  onClick={() => {
                    setSubtitleFile(null)
                    setInternalTranscript(null)
                  }}
                >
                  Unload Subtitles
                </MenubarItem>
              )}
              <MenubarSeparator />
              <MenubarItem disabled={tokens.length === 0} onClick={handleDownloadSRT}>
                Export SRT
              </MenubarItem>
              <MenubarItem disabled={tokens.length === 0} onClick={handleDownloadTXT}>
                Export TXT
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>Clips</MenubarTrigger>
            <MenubarContent>
              <MenubarItem
                disabled={isExportingClips || !clipSource || clips.length === 0}
                onClick={() => exportAllClipsRef.current?.()}
              >
                Export All Clips{clips.length > 0 ? ` (${clips.length})` : ''}
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem disabled={!sourceKey} onClick={() => llcInputRef.current?.click()}>
                Import LosslessCut Project…
              </MenubarItem>
              <MenubarItem disabled={clips.length === 0} onClick={() => exportLosslessCutRef.current?.()}>
                Export as LosslessCut Project
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onClick={() => setClipsSettingsOpen(true)}>Clips Settings…</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>

        <div className='flex-1' />

        <Button variant='ghost' size='icon-sm' onClick={() => onOpenChange(false)} aria-label='Close editor'>
          <IconX />
        </Button>
      </header>

      <ResizableGroup defaultLayout={defaultLayout} onLayoutChanged={onLayoutChanged}>
        {/* Left: Media + Toolbar */}
        <ResizablePanel id='media' defaultSize='55%' minSize='20%' className='overflow-y-auto p-3'>
          {resolvedUrl ? (
            <>
              {/* biome-ignore lint/a11y/useMediaCaption: captions are handled externally */}
              <video
                ref={player.handleRef}
                src={resolvedUrl}
                preload='metadata'
                playsInline
                className={player.hasVideo ? 'size-full self-center rounded-md object-contain' : 'hidden'}
                onClick={player.togglePlay}
              />

              {/* Toolbar */}
            </>
          ) : (
            <div className='flex size-full items-center justify-center'>
              <p className='text-center text-fg/30 text-sm'>
                Drag media files onto the editor
                <br />
                or use File &gt; Load Media…
              </p>
            </div>
          )}
        </ResizablePanel>

        <ResizableSeparator />

        {/* Middle: Search + Transcript */}
        <ResizablePanel id='transcript' defaultSize='25%' minSize='15%' className='flex flex-col overflow-hidden'>
          {/* Search */}
          {segments.length > 0 && (
            <div className='shrink-0 border-fg/10 border-b p-3'>
              <InputGroup>
                <InputGroupAddon>
                  <IconSearch />
                </InputGroupAddon>
                <InputGroupInput
                  placeholder={hasSpeakers ? 'Search text or speaker:name…' : 'Search transcript…'}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
                {isFiltering && (
                  <InputGroupAddon align='inline-end'>
                    <InputGroupText>
                      {filtered.length}/{segments.length}
                    </InputGroupText>
                  </InputGroupAddon>
                )}

                {searchQuery && (
                  <InputGroupAddon align='inline-end'>
                    <InputGroupButton size='icon-xs' onClick={() => setSearchQuery('')} aria-label='Clear search'>
                      <IconX />
                    </InputGroupButton>
                  </InputGroupAddon>
                )}
              </InputGroup>
            </div>
          )}

          {/* Transcript segments */}
          <div className='relative flex min-h-0 flex-1 flex-col'>
            {segments.length > 0 ? (
              isFiltering && filtered.length === 0 ? (
                <p className='py-8 text-center text-fg/40 text-sm'>No matching segments found.</p>
              ) : (
                <>
                  <Virtuoso
                    ref={virtuosoRef}
                    className='flex-1'
                    totalCount={filtered.length}
                    computeItemKey={idx => filtered[idx].id}
                    rangeChanged={setVisibleRange}
                    overscan={30}
                    itemContent={idx => {
                      const seg = filtered[idx]
                      const showLabel =
                        hasSpeakers &&
                        seg.speaker != null &&
                        (showSpeakerPerChunk || idx === 0 || filtered[idx - 1].speaker !== seg.speaker)
                      const segEndMs = tokens?.[seg.tokenEndIdx - 1]?.end_ms ?? seg.startMs
                      const isClipCovered = activeClip
                        ? seg.startMs < activeClip.endSec * 1000 && segEndMs > activeClip.startSec * 1000
                        : false
                      return (
                        <SegmentRow
                          seg={seg}
                          showLabel={showLabel}
                          displayName={seg.speaker ? getDisplayName(seg.speaker) : ''}
                          highlights={highlights}
                          isActive={activeSegId === seg.id}
                          isClipCovered={isClipCovered}
                          allTokens={tokens}
                          audioEl={player.mediaEl}
                          onRename={handleRenameSpeaker}
                          onSeek={resolvedUrl ? seekTo : undefined}
                          onSetActiveClipBound={activeClipId ? handleSetActiveClipBound : undefined}
                        />
                      )
                    }}
                  />
                  {activeOutOfView && (
                    <Button
                      onClick={scrollToActive}
                      size='icon-sm'
                      variant='outline'
                      className='absolute right-3 bottom-3'
                      title='Scroll to active segment'
                    >
                      {activeAboveView ? <IconArrowUp /> : <IconArrowDown />}
                    </Button>
                  )}
                </>
              )
            ) : transcript ? (
              <div className='flex-1 overflow-y-auto'>
                <p className='whitespace-pre-wrap text-sm leading-relaxed'>{transcript.text}</p>
              </div>
            ) : (
              <div className='flex flex-1 items-center justify-center p-3'>
                <p className='text-center text-fg/30 text-sm'>
                  Drag subtitle files onto the editor
                  <br />
                  or use the Subtitles menu
                </p>
              </div>
            )}
          </div>
        </ResizablePanel>

        <ResizableSeparator withHandle />

        {/* Right: Clips Manager */}
        <ResizablePanel id='clips' defaultSize='20%' minSize='15%' className='flex flex-col overflow-hidden'>
          <ClipsManager
            clips={clips}
            sourceKey={sourceKey}
            clipSource={clipSource}
            audioEl={player.mediaEl}
            totalDurationSec={totalDurationSec}
            mediaFileName={filename}
            baseName={baseName}
            tokens={tokens}
            exportRef={exportAllClipsRef}
            exportLosslessCutRef={exportLosslessCutRef}
            onExportingChange={setIsExportingClips}
            activeClipId={activeClipId}
            onActiveClipChange={setActiveClipId}
            addClipRef={addClipRef}
            sliceClipRef={sliceClipRef}
            updateClipRef={updateClipRef}
            undoRef={undoClipRef}
            redoRef={redoClipRef}
            clipsSettingsOpen={clipsSettingsOpen}
            onClipsSettingsOpenChange={setClipsSettingsOpen}
          />
        </ResizablePanel>
      </ResizableGroup>

      {resolvedUrl && (
        <div className='border-fg/10 border-t px-3 pb-2'>
          <MediaControls
            player={player}
            src={resolvedUrl}
            mediaFile={overrideFile ?? localMediaFile}
            sourceKey={sourceKey}
            clips={clips}
            activeClipId={activeClipId}
            onActiveClipChange={setActiveClipId}
            onSetClipBound={(field: 'startSec' | 'endSec') => {
              if (!player.mediaEl || !activeClipId) return
              updateClipRef.current?.(activeClipId, { [field]: player.mediaEl.currentTime })
            }}
            onSliceClip={() => sliceClipRef.current?.()}
          />
        </div>
      )}

      {/* Status bar */}
      <footer className='flex shrink-0 items-center gap-4 border-fg/10 border-t px-4 py-1 text-fg/50 text-xs'>
        <span>
          Media:{' '}
          {hasOverride
            ? (overrideFile?.name ?? 'Remote URL')
            : localMediaUrl
              ? (localMediaFile?.name ?? 'Local file')
              : audioUrl
                ? `Remote — ${filename}`
                : 'None'}
        </span>
        <span>
          Subtitles:{' '}
          {externalTranscript
            ? `Soniox (${nf.format(tokens.length)} tokens)`
            : internalTranscript
              ? subtitleFile?.name.endsWith('.json')
                ? `JSON — ${subtitleFile?.name} (${nf.format(tokens.length)} tokens)`
                : `SRT — ${subtitleFile?.name} (${nf.format(tokens.length)} cues)`
              : 'None'}
        </span>
        {player.detectedFps !== null && (
          <span>
            Framerate: {player.detectedFps} fps
            {player.rawFps !== null && player.rawFps !== player.detectedFps && <> (raw: {player.rawFps})</>}
          </span>
        )}
        {clips.length > 0 && (
          <span>
            Clips: {nf.format(clips.length)} — Total:{' '}
            <Timestamp seconds={clips.reduce((sum, c) => sum + (c.endSec - c.startSec), 0)} />
          </span>
        )}
      </footer>
    </DropOverlay>
  )
}
