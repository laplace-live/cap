'use client'

import { IconArrowLeftDashed, IconArrowRightDashed, IconSearch, IconX } from '@tabler/icons-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHotkeys } from 'react-hotkeys-hook'
import { useDefaultLayout } from 'react-resizable-panels'

import type { ClipSource } from '@/lib/mp4-clip'

import { cn } from '@/lib/cn'
import { ACCEPTED_MEDIA_FORMATS } from '@/lib/const'
import { type Clip, db } from '@/lib/db'
import { downloadBlob } from '@/lib/download'
import { nf } from '@/lib/numbers'
import { parseSRT } from '@/lib/srt'
import { formatTimestamp } from '@/lib/time'
import { filterSegments, groupTokensIntoSegments, type TranscriptSegment } from '@/lib/transcript'

import { type TranscriptResult, type TranscriptToken, tokensToSRT } from '@/hooks/useAsyncTranscription'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useLocalMedia } from '@/hooks/useLocalMedia'
import { useSettings } from '@/hooks/useSettings'

import { ClipsManager } from '@/components/clips-manager'
import { FileDropZone } from '@/components/file-dropzone'
import { AudioPlayer } from '@/components/media-player'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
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
  MenubarTrigger,
} from '@/components/ui/menubar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ResizableGroup, ResizablePanel, ResizableSeparator } from '@/components/ui/resizable'
import { Timestamp } from '@/components/ui/timestamp'

const SPEAKER_COLORS = [
  'text-sky-600',
  'text-green-600',
  'text-amber-600',
  'text-purple-600',
  'text-rose-600',
  'text-teal-600',
  'text-indigo-600',
  'text-orange-600',
]

function formatSpeakerLabel(speaker: string): string {
  const match = speaker.match(/(\d+)/)
  if (match) return `SPEAKER ${match[1]}`
  return speaker.toUpperCase()
}

function getSpeakerColorIndex(speaker: string): number {
  const match = speaker.match(/(\d+)/)
  if (match) return Math.max(0, Number.parseInt(match[1], 10) - 1)
  return 0
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function HighlightedText({ text, highlights }: { text: string; highlights: string[] }) {
  if (highlights.length === 0) return <>{text}</>
  const sorted = [...highlights].sort((a, b) => b.length - a.length)
  const pattern = sorted.map(escapeRegExp).join('|')
  const regex = new RegExp(`(${pattern})`, 'gi')
  const parts = text.split(regex)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={`${i}-${part}`} className='rounded-sm bg-yellow-500/30'>
            {part}
          </mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: stable text fragments from split
          <span key={i}>{part}</span>
        )
      )}
    </>
  )
}

function KaraokeText({
  allTokens,
  startIdx,
  endIdx,
  audioEl,
  highlights,
}: {
  allTokens: TranscriptToken[]
  startIdx: number
  endIdx: number
  audioEl: HTMLMediaElement
  highlights: string[]
}) {
  const tokens = useMemo(
    () => allTokens.slice(startIdx, endIdx).filter(t => t.translation_status !== 'translation'),
    [allTokens, startIdx, endIdx]
  )

  const [spokenCount, setSpokenCount] = useState(0)
  const spokenCountRef = useRef(0)
  const rafRef = useRef(0)

  useEffect(() => {
    const sync = () => {
      const ms = audioEl.currentTime * 1000
      let count = 0
      for (let i = 0; i < tokens.length; i++) {
        if (ms >= tokens[i].start_ms) count = i + 1
        else break
      }
      if (count !== spokenCountRef.current) {
        spokenCountRef.current = count
        setSpokenCount(count)
      }
    }

    const tick = () => {
      sync()
      rafRef.current = requestAnimationFrame(tick)
    }

    const startLoop = () => {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(tick)
    }

    const stopLoop = () => {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }

    sync()
    if (!audioEl.paused) startLoop()

    const onPlay = () => startLoop()
    const onStop = () => {
      stopLoop()
      sync()
    }

    audioEl.addEventListener('play', onPlay)
    audioEl.addEventListener('playing', onPlay)
    audioEl.addEventListener('pause', onStop)
    audioEl.addEventListener('ended', onStop)
    audioEl.addEventListener('timeupdate', sync)
    audioEl.addEventListener('seeked', sync)
    return () => {
      stopLoop()
      audioEl.removeEventListener('play', onPlay)
      audioEl.removeEventListener('playing', onPlay)
      audioEl.removeEventListener('pause', onStop)
      audioEl.removeEventListener('ended', onStop)
      audioEl.removeEventListener('timeupdate', sync)
      audioEl.removeEventListener('seeked', sync)
    }
  }, [audioEl, tokens])

  return (
    <>
      {tokens.map((token, i) => {
        const spoken = i < spokenCount
        const text = i === 0 ? token.text.trimStart() : i === tokens.length - 1 ? token.text.trimEnd() : token.text
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: inline karaoke text seek
          <span
            key={`${token.start_ms}-${i}`}
            className={cn('cursor-pointer transition-colors duration-150', spoken ? 'text-fg' : 'text-fg/50')}
            onDoubleClick={() => {
              audioEl.currentTime = token.start_ms / 1000
              if (audioEl.paused) audioEl.play()
            }}
          >
            {highlights.length > 0 ? <HighlightedText text={text} highlights={highlights} /> : text}
          </span>
        )
      })}
    </>
  )
}

const SegmentRow = memo(function SegmentRow({
  seg,
  showLabel,
  colorClass,
  displayName,
  showHours,
  highlights,
  isActive,
  allTokens,
  audioEl,
  followActive,
  onRename,
  onSeek,
  onSetActiveClipBound,
}: {
  seg: TranscriptSegment
  showLabel: boolean
  colorClass: string
  displayName: string
  showHours: boolean
  highlights: string[]
  isActive?: boolean
  allTokens?: TranscriptToken[]
  audioEl?: HTMLMediaElement | null
  followActive?: boolean
  onRename: (speaker: string, name: string) => void
  onSeek?: (ms: number) => void
  onSetActiveClipBound?: (field: 'startSec' | 'endSec', sec: number) => void
}) {
  const rowRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isActive && followActive) {
      rowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [isActive, followActive])

  return (
    <div ref={rowRef} className={cn('p-3 transition-colors duration-400', isActive && 'bg-ac/10 transition-none')}>
      <div className='flex h-6 items-center gap-2'>
        {onSeek ? (
          <button
            type='button'
            onClick={() => onSeek(seg.startMs)}
            className={cn(
              'focus-ring cursor-pointer font-mono text-sm underline-offset-2 hover:text-ac hover:underline',
              isActive ? 'text-ac' : 'text-fg'
            )}
          >
            <Timestamp ms={seg.startMs} showHours={showHours} />
          </button>
        ) : (
          <Timestamp ms={seg.startMs} showHours={showHours} className='font-mono text-sm' />
        )}
        {showLabel && seg.speaker && (
          <SpeakerLabel speaker={seg.speaker} colorClass={colorClass} displayName={displayName} onRename={onRename} />
        )}
        {onSetActiveClipBound && (
          <div className='flex items-center gap-1'>
            <Button
              size='icon-sm'
              className='size-5'
              variant='ghost'
              title='Set active clip start to this timestamp start'
              onClick={() => onSetActiveClipBound('startSec', seg.startMs / 1000)}
            >
              <IconArrowLeftDashed />
            </Button>
            <Button
              size='icon-sm'
              className='size-5'
              variant='ghost'
              title='Set active clip end to this timestamp end'
              onClick={() => {
                const endMs = allTokens?.[seg.tokenEndIdx - 1]?.end_ms ?? seg.startMs
                onSetActiveClipBound('endSec', endMs / 1000)
              }}
            >
              <IconArrowRightDashed />
            </Button>
          </div>
        )}
      </div>
      <p
        className={cn(
          'leading-relaxed',
          isActive && !(allTokens && audioEl) && 'text-fg',
          !isActive && onSeek && 'text-fg/70'
        )}
        onDoubleClick={!isActive && onSeek ? () => onSeek(seg.startMs) : undefined}
      >
        {isActive && allTokens && audioEl ? (
          <KaraokeText
            allTokens={allTokens}
            startIdx={seg.id}
            endIdx={seg.tokenEndIdx}
            audioEl={audioEl}
            highlights={highlights}
          />
        ) : (
          <HighlightedText text={seg.text.trim()} highlights={highlights} />
        )}
      </p>
    </div>
  )
})

function loadSpeakerNames(transcriptId: string): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const stored = localStorage.getItem(`speaker-names:${transcriptId}`)
    return stored ? JSON.parse(stored) : {}
  } catch {
    return {}
  }
}

function saveSpeakerNames(transcriptId: string, names: Record<string, string>) {
  try {
    if (Object.keys(names).length === 0) {
      localStorage.removeItem(`speaker-names:${transcriptId}`)
    } else {
      localStorage.setItem(`speaker-names:${transcriptId}`, JSON.stringify(names))
    }
  } catch {}
}

function SpeakerLabel({
  speaker,
  colorClass,
  displayName,
  onRename,
}: {
  speaker: string
  colorClass: string
  displayName: string
  onRename: (speaker: string, name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const handleOpen = (isOpen: boolean) => {
    if (isOpen) setValue(displayName === formatSpeakerLabel(speaker) ? '' : displayName)
    setOpen(isOpen)
  }

  const handleSave = () => {
    onRename(speaker, value)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={handleOpen}>
      <PopoverTrigger asChild>
        <button
          type='button'
          className={cn(
            'focus-ring cursor-pointer font-bold text-xs tracking-wide underline-offset-2 hover:underline',
            colorClass
          )}
        >
          {displayName}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align='start'
        onOpenAutoFocus={e => {
          e.preventDefault()
          requestAnimationFrame(() => {
            inputRef.current?.focus()
            inputRef.current?.select()
          })
        }}
      >
        <Field orientation='vertical'>
          <FieldLabel htmlFor={`speaker-name-${speaker}`}>
            Rename <code>{formatSpeakerLabel(speaker)}</code>
          </FieldLabel>
          <InputGroup>
            <InputGroupInput
              id={`speaker-name-${speaker}`}
              ref={inputRef}
              value={value}
              onChange={e => setValue(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleSave()
                if (e.key === 'Escape') setOpen(false)
              }}
              placeholder={formatSpeakerLabel(speaker)}
            />
            <InputGroupAddon align='inline-end'>
              <InputGroupButton onClick={handleSave}>Save</InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Field>
      </PopoverContent>
    </Popover>
  )
}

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
  const llcInputRef = useRef<HTMLInputElement>(null)

  // Internal SRT state (standalone mode)
  const [srtFile, setSrtFile] = useState<File | null>(null)
  const [internalTranscript, setInternalTranscript] = useState<TranscriptResult | null>(null)
  const handleSrtFile = useCallback((file: File) => {
    setSrtFile(file)
    file.text().then(text => {
      const tokens = parseSRT(text)
      setInternalTranscript({
        id: `local-${file.name}-${Date.now()}`,
        text: tokens.map(t => t.text).join(''),
        tokens,
      })
    })
  }, [])

  const { effectiveAudioUrl, hasManualMedia, manualMediaFile, loadFile, clearFile } = useLocalMedia(
    audioUrl,
    localMediaUrl
  )

  const transcript = externalTranscript ?? internalTranscript
  const filename = externalFilename ?? manualMediaFile?.name ?? localMediaFile?.name ?? 'Untitled'
  const baseName = filename.replace(/\.[^.]+$/, '')

  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery] = useDebouncedValue(searchQuery, 200)
  const [audioEl, setAudioEl] = useState<HTMLMediaElement | null>(null)
  const audioElRef = useRef<HTMLMediaElement | null>(null)
  const handleAudioRef = useCallback((el: HTMLMediaElement | null) => {
    audioElRef.current = el
    setAudioEl(el)
  }, [])

  const [mediaFrameRate, setMediaFrameRate] = useState<number | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when media source changes
  useEffect(() => {
    setMediaFrameRate(null)
  }, [effectiveAudioUrl])

  const showSpeakerPerChunk = useSettings(s => s.transcriptShowSpeakerPerChunk)
  const setShowSpeakerPerChunk = useSettings(s => s.setTranscriptShowSpeakerPerChunk)
  const followActive = useSettings(s => s.transcriptFollowActive)
  const setFollowActive = useSettings(s => s.setTranscriptFollowActive)

  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'media-editor-layout',
    storage: typeof window !== 'undefined' ? localStorage : undefined,
  })

  const seekTo = useCallback((ms: number) => {
    const el = audioElRef.current
    if (!el) return
    el.currentTime = ms / 1000
    if (el.paused) el.play()
  }, [])

  const [activeSegId, setActiveSegId] = useState<number | null>(null)
  const activeSegIdRef = useRef<number | null>(null)

  const tokens = useMemo(() => transcript?.tokens ?? [], [transcript?.tokens])

  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>(() =>
    transcript ? loadSpeakerNames(transcript.id) : {}
  )

  const hasSpeakers = useMemo(() => tokens.some(t => t.speaker != null && t.speaker !== ''), [tokens])

  const isLocalSrt = !externalTranscript && !!internalTranscript
  const segments = useMemo(
    () => groupTokensIntoSegments(tokens, hasSpeakers, isLocalSrt),
    [hasSpeakers, tokens, isLocalSrt]
  )

  const showHours = useMemo(() => {
    const last = tokens.at(-1)
    return last ? last.end_ms >= 3_600_000 : false
  }, [tokens])

  const getDisplayName = useCallback(
    (speaker: string): string => speakerNames[speaker] || formatSpeakerLabel(speaker),
    [speakerNames]
  )

  const { filtered, highlights } = useMemo(
    () => filterSegments(segments, debouncedQuery, getDisplayName),
    [segments, debouncedQuery, getDisplayName]
  )

  const filteredIds = useMemo(() => new Set(filtered.map(s => s.id)), [filtered])

  useEffect(() => {
    if (!audioEl) return

    const onTimeUpdate = () => {
      const currentMs = audioEl.currentTime * 1000
      let found: number | null = null
      for (let i = segments.length - 1; i >= 0; i--) {
        if (currentMs >= segments[i].startMs) {
          found = segments[i].id
          break
        }
      }
      if (found !== null && !filteredIds.has(found)) {
        found = null
      }
      if (found !== activeSegIdRef.current) {
        activeSegIdRef.current = found
        setActiveSegId(found)
      }
    }

    const onEnded = () => {
      activeSegIdRef.current = null
      setActiveSegId(null)
    }

    audioEl.addEventListener('timeupdate', onTimeUpdate)
    audioEl.addEventListener('ended', onEnded)
    return () => {
      audioEl.removeEventListener('timeupdate', onTimeUpdate)
      audioEl.removeEventListener('ended', onEnded)
    }
  }, [audioEl, segments, filteredIds])

  const handleRenameSpeaker = useCallback(
    (speaker: string, name: string) => {
      setSpeakerNames(prev => {
        const next = { ...prev }
        if (name.trim()) {
          next[speaker] = name.trim()
        } else {
          delete next[speaker]
        }
        if (transcript) saveSpeakerNames(transcript.id, next)
        return next
      })
    },
    [transcript]
  )

  const handleDownloadSRT = () => {
    const srt = tokensToSRT(tokens)
    downloadBlob(srt, `${baseName}.srt`, 'text/srt')
  }

  const handleDownloadTXT = () => {
    if (segments.length === 0) {
      downloadBlob(transcript?.text ?? '', `${baseName}.txt`, 'text/plain')
      return
    }
    const lines: string[] = []
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]
      const ts = formatTimestamp(seg.startMs, showHours)
      if (hasSpeakers && seg.speaker != null) {
        const showLabel = showSpeakerPerChunk || i === 0 || segments[i - 1].speaker !== seg.speaker
        lines.push(showLabel ? `${ts}  ${getDisplayName(seg.speaker)}` : ts)
      } else {
        lines.push(ts)
      }
      lines.push(seg.text.trim(), '')
    }
    downloadBlob(lines.join('\n'), `${baseName}.txt`, 'text/plain')
  }

  const clipSource = useMemo<ClipSource | null>(() => {
    if (manualMediaFile) return { type: 'local', file: manualMediaFile }
    if (localMediaFile) return { type: 'local', file: localMediaFile }
    if (audioUrl) return { type: 'remote', url: audioUrl }
    return null
  }, [manualMediaFile, localMediaFile, audioUrl])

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
  const [playerPortalEl, setPlayerPortalEl] = useState<HTMLDivElement | null>(null)
  const undoClipRef = useRef<(() => void) | null>(null)
  const redoClipRef = useRef<(() => void) | null>(null)
  const updateClipRef = useRef<((id: string, patch: Partial<Omit<Clip, 'id'>>) => void) | null>(null)

  const handleImportLosslessCut = useCallback(
    (file: File) => {
      if (!sourceKey) return
      file.text().then(text => {
        try {
          const project = JSON.parse(text)
          const segments = project.cutSegments
          if (!Array.isArray(segments)) return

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
          }
        } catch {
          // invalid project file
        }
      })
    },
    [sourceKey, clips]
  )

  useHotkeys('meta+z, ctrl+z', () => undoClipRef.current?.(), { preventDefault: true, enabled: open })
  useHotkeys('meta+shift+z, ctrl+shift+z', () => redoClipRef.current?.(), { preventDefault: true, enabled: open })

  const totalDurationSec = useMemo(() => {
    const last = tokens.at(-1)
    return last ? last.end_ms / 1000 : 0
  }, [tokens])

  const handleSetActiveClipBound = useCallback(
    (field: 'startSec' | 'endSec', sec: number) => {
      if (!activeClipId) return
      updateClipRef.current?.(activeClipId, { [field]: sec })
    },
    [activeClipId]
  )

  const isFiltering = debouncedQuery.trim().length > 0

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
    <div className='fixed inset-0 z-50 flex flex-col bg-bg'>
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

      {/* Header */}
      <header className='flex shrink-0 items-center gap-2 border-fg/10 border-b px-4'>
        <h1 className='font-logo font-semibold text-xl tracking-tight'>LAPLACE Cap</h1>
        <Menubar className='border-none'>
          <MenubarMenu>
            <MenubarTrigger>File</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onClick={() => mediaInputRef.current?.click()}>Load Media…</MenubarItem>
              {audioUrl && (
                <MenubarItem asChild>
                  <a href={audioUrl} download={filename} target='_blank'>
                    Download Media
                  </a>
                </MenubarItem>
              )}
              {hasManualMedia && (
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
              <MenubarItem onClick={() => srtInputRef.current?.click()}>Load Subtitles…</MenubarItem>
              {srtFile && (
                <MenubarItem
                  onClick={() => {
                    setSrtFile(null)
                    setInternalTranscript(null)
                  }}
                >
                  Remove Subtitles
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
          {effectiveAudioUrl ? (
            <>
              {/* Audio/Video player */}
              <AudioPlayer
                src={effectiveAudioUrl}
                mediaFile={manualMediaFile ?? localMediaFile}
                audioRef={handleAudioRef}
                clips={clips}
                activeClipId={activeClipId}
                onActiveClipChange={setActiveClipId}
                onSetClipBound={(field: 'startSec' | 'endSec') => {
                  const el = audioElRef.current
                  if (!el || !activeClipId) return
                  updateClipRef.current?.(activeClipId, { [field]: el.currentTime })
                }}
                onFrameRateDetected={setMediaFrameRate}
                controlsPortal={playerPortalEl}
              />

              {/* Toolbar */}
            </>
          ) : (
            <FileDropZone
              accept={ACCEPTED_MEDIA_FORMATS}
              file={manualMediaFile}
              onFileSelect={loadFile}
              description='Drop a video or audio file here, or click to browse'
              hint='Supported: MP4, WebM, MOV, MKV, and audio formats'
            />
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
          <div className='flex-1 overflow-y-auto'>
            {segments.length > 0 ? (
              isFiltering && filtered.length === 0 ? (
                <p className='py-8 text-center text-fg/40 text-sm'>No matching segments found.</p>
              ) : (
                <div>
                  {filtered.map((seg, idx) => {
                    const showLabel =
                      hasSpeakers &&
                      seg.speaker != null &&
                      (showSpeakerPerChunk || idx === 0 || filtered[idx - 1].speaker !== seg.speaker)
                    const colorClass = seg.speaker
                      ? SPEAKER_COLORS[getSpeakerColorIndex(seg.speaker) % SPEAKER_COLORS.length]
                      : ''
                    return (
                      <SegmentRow
                        key={seg.id}
                        seg={seg}
                        showLabel={showLabel}
                        colorClass={colorClass}
                        displayName={seg.speaker ? getDisplayName(seg.speaker) : ''}
                        showHours={showHours}
                        highlights={highlights}
                        isActive={activeSegId === seg.id}
                        allTokens={tokens}
                        audioEl={audioEl}
                        followActive={followActive}
                        onRename={handleRenameSpeaker}
                        onSeek={effectiveAudioUrl ? seekTo : undefined}
                        onSetActiveClipBound={activeClipId ? handleSetActiveClipBound : undefined}
                      />
                    )
                  })}
                </div>
              )
            ) : transcript ? (
              <p className='whitespace-pre-wrap text-sm leading-relaxed'>{transcript.text}</p>
            ) : (
              <div className='p-3'>
                <FileDropZone
                  accept='.srt,text/srt,application/x-subrip'
                  file={srtFile}
                  onFileSelect={handleSrtFile}
                  description='Drop an SRT subtitle file here, or click to browse'
                  hint='Optional — load subtitles for the media'
                />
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
            audioEl={audioEl}
            totalDurationSec={totalDurationSec}
            mediaFileName={filename}
            baseName={baseName}
            showHours={showHours}
            tokens={tokens}
            exportRef={exportAllClipsRef}
            exportLosslessCutRef={exportLosslessCutRef}
            onExportingChange={setIsExportingClips}
            activeClipId={activeClipId}
            onActiveClipChange={setActiveClipId}
            updateClipRef={updateClipRef}
            undoRef={undoClipRef}
            redoRef={redoClipRef}
            clipsSettingsOpen={clipsSettingsOpen}
            onClipsSettingsOpenChange={setClipsSettingsOpen}
          />
        </ResizablePanel>
      </ResizableGroup>

      <div ref={setPlayerPortalEl} className='border-fg/10 border-t px-3 pb-2 empty:hidden' />

      {/* Status bar */}
      <footer className='flex shrink-0 items-center gap-4 border-fg/10 border-t px-4 py-1 text-fg/50 text-xs'>
        <span>
          Media:{' '}
          {hasManualMedia
            ? (manualMediaFile?.name ?? 'Local file')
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
              ? `SRT — ${srtFile?.name} (${nf.format(tokens.length)} cues)`
              : 'None'}
        </span>
        {mediaFrameRate !== null && <span>Framerate: {mediaFrameRate} fps</span>}
        {clips.length > 0 && (
          <span>
            Clips: {nf.format(clips.length)} — Total:{' '}
            <Timestamp seconds={clips.reduce((sum, c) => sum + (c.endSec - c.startSec), 0)} showHours={showHours} />
          </span>
        )}
      </footer>
    </div>
  )
}
