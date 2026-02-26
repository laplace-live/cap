'use client'

import { IconDownload, IconScissors, IconSearch, IconSettings, IconX } from '@tabler/icons-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SearchString from 'search-string'

import { cn } from '@/lib/cn'
import { downloadBlob, downloadBlobData } from '@/lib/download'
import { type ClipSource, extractMp4Clip } from '@/lib/mp4-clip'
import { formatTimestamp, parseTimeInput } from '@/lib/time'

import { type TranscriptResult, type TranscriptToken, tokensToSRT } from '@/hooks/useAsyncTranscription'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useLocalMedia } from '@/hooks/useLocalMedia'
import { useSettings } from '@/hooks/useSettings'

import { AudioPlayer } from '@/components/AudioPlayer'
import { LocalMediaPicker } from '@/components/LocalMediaPicker'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'

type TranscriptSegment = {
  text: string
  startMs: number
  id: number
  tokenEndIdx: number
  speaker?: string
}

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

const SENTENCE_END = /[.?!。？！]\s*$/
const STARTS_WITH_PUNCT = /^\s*[.?!。？！，、；：,;:…—·]/

function groupTokensIntoSegments(tokens: TranscriptToken[], splitOnSpeaker: boolean): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []
  let current: TranscriptSegment | null = null
  let prevEndMs = 0

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.translation_status === 'translation') continue
    const speaker = token.speaker ?? ''
    const gap = current ? token.start_ms - prevEndMs : 0
    const isPunct = STARTS_WITH_PUNCT.test(token.text)

    const shouldSplit =
      !current ||
      (splitOnSpeaker && current.speaker !== speaker) ||
      (!isPunct && gap > 2000) ||
      (!isPunct && gap > 600 && current.text.length > 60 && SENTENCE_END.test(current.text))

    if (shouldSplit) {
      if (current) segments.push(current)
      current = {
        text: token.text,
        startMs: token.start_ms,
        id: i,
        tokenEndIdx: i + 1,
        ...(splitOnSpeaker && { speaker }),
      }
    } else if (current) {
      current.text += token.text
      current.tokenEndIdx = i + 1
    }

    prevEndMs = token.end_ms
  }

  if (current) segments.push(current)
  return segments
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function filterSegments(
  segments: TranscriptSegment[],
  query: string,
  getDisplayName: (speaker: string) => string
): { filtered: TranscriptSegment[]; highlights: string[] } {
  if (!query.trim()) return { filtered: segments, highlights: [] }

  const parsed = SearchString.parse(query)
  const textSegs = parsed.getTextSegments()
  const conditions = parsed.getConditionArray()

  const positiveTexts = textSegs.filter(t => !t.negated).map(t => t.text.toLowerCase())
  const negativeTexts = textSegs.filter(t => t.negated).map(t => t.text.toLowerCase())

  const speakerConds = conditions.filter(c => c.keyword === 'speaker')
  const positiveSpeakers = speakerConds.filter(c => !c.negated).map(c => c.value.toLowerCase())
  const negativeSpeakers = speakerConds.filter(c => c.negated).map(c => c.value.toLowerCase())

  const filtered = segments.filter(seg => {
    const textLower = seg.text.toLowerCase()
    const speakerDisplay = seg.speaker ? getDisplayName(seg.speaker).toLowerCase() : ''
    const speakerRaw = seg.speaker?.toLowerCase() ?? ''

    for (const neg of negativeTexts) {
      if (textLower.includes(neg)) return false
    }
    for (const neg of negativeSpeakers) {
      if (speakerDisplay.includes(neg) || speakerRaw.includes(neg)) return false
    }
    if (positiveSpeakers.length > 0) {
      if (!positiveSpeakers.some(s => speakerDisplay.includes(s) || speakerRaw.includes(s))) return false
    }
    for (const pos of positiveTexts) {
      if (!textLower.includes(pos)) return false
    }
    return true
  })

  return { filtered, highlights: positiveTexts.filter(t => t.length > 0) }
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
            className={cn('cursor-pointer transition-colors duration-150', spoken ? 'text-fg' : 'text-fg/40')}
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
}) {
  const rowRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isActive && followActive) {
      rowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [isActive, followActive])

  return (
    <div
      ref={rowRef}
      className={cn(
        '-mx-2 rounded-md px-2 py-1 transition-colors duration-400',
        isActive && 'bg-ac/10 transition-none'
      )}
    >
      <div className='flex h-5 items-center gap-2'>
        {onSeek ? (
          <button
            type='button'
            onClick={() => onSeek(seg.startMs)}
            className={cn(
              'focus-ring cursor-pointer font-mono text-xs underline-offset-2 hover:text-ac hover:underline',
              isActive ? 'text-ac' : 'text-fg/60'
            )}
          >
            {formatTimestamp(seg.startMs, showHours)}
          </button>
        ) : (
          <span className='font-mono text-fg/60 text-xs'>{formatTimestamp(seg.startMs, showHours)}</span>
        )}
        {showLabel && seg.speaker && (
          <SpeakerLabel speaker={seg.speaker} colorClass={colorClass} displayName={displayName} onRename={onRename} />
        )}
      </div>
      <p
        className={cn(
          'text-sm leading-relaxed',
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

type TranscriptViewerProps = {
  transcript: TranscriptResult
  filename: string
  audioUrl?: string | null
  localMediaUrl?: string | null
  localMediaFile?: File | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function TranscriptViewer({
  transcript,
  filename,
  audioUrl,
  localMediaUrl,
  localMediaFile,
  open,
  onOpenChange,
}: TranscriptViewerProps) {
  const baseName = filename.replace(/\.[^.]+$/, '')
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery] = useDebouncedValue(searchQuery, 200)
  const [audioEl, setAudioEl] = useState<HTMLMediaElement | null>(null)
  const audioElRef = useRef<HTMLMediaElement | null>(null)
  const handleAudioRef = useCallback((el: HTMLMediaElement | null) => {
    audioElRef.current = el
    setAudioEl(el)
  }, [])

  console.log(`localMediaFile`, localMediaFile)

  const { effectiveAudioUrl, hasManualMedia, manualMediaFile, loadFile, clearFile } = useLocalMedia(
    audioUrl,
    localMediaUrl
  )

  const showSpeakerPerChunk = useSettings(s => s.transcriptShowSpeakerPerChunk)
  const setShowSpeakerPerChunk = useSettings(s => s.setTranscriptShowSpeakerPerChunk)
  const followActive = useSettings(s => s.transcriptFollowActive)
  const setFollowActive = useSettings(s => s.setTranscriptFollowActive)

  const seekTo = useCallback((ms: number) => {
    const el = audioElRef.current
    if (!el) return
    el.currentTime = ms / 1000
    if (el.paused) el.play()
  }, [])

  const [activeSegId, setActiveSegId] = useState<number | null>(null)
  const activeSegIdRef = useRef<number | null>(null)

  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>(() => loadSpeakerNames(transcript.id))

  const hasSpeakers = useMemo(
    () => transcript.tokens.some(t => t.speaker != null && t.speaker !== ''),
    [transcript.tokens]
  )

  const segments = useMemo(
    () => groupTokensIntoSegments(transcript.tokens, hasSpeakers),
    [hasSpeakers, transcript.tokens]
  )

  const showHours = useMemo(() => {
    const last = transcript.tokens.at(-1)
    return last ? last.end_ms >= 3_600_000 : false
  }, [transcript.tokens])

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
        saveSpeakerNames(transcript.id, next)
        return next
      })
    },
    [transcript.id]
  )

  const handleDownloadSRT = () => {
    const srt = tokensToSRT(transcript.tokens)
    downloadBlob(srt, `${baseName}.srt`, 'text/srt')
  }

  const handleDownloadTXT = () => {
    if (segments.length === 0) {
      downloadBlob(transcript.text, `${baseName}.txt`, 'text/plain')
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

  // --- Clip download ---
  const [clipStart, setClipStart] = useState('')
  const [clipEnd, setClipEnd] = useState('')
  const [clipProgress, setClipProgress] = useState<number | null>(null)
  const [clipError, setClipError] = useState<string | null>(null)

  const clipSource = useMemo<ClipSource | null>(() => {
    if (manualMediaFile) return { type: 'local', file: manualMediaFile }
    if (localMediaFile) return { type: 'local', file: localMediaFile }
    if (audioUrl) return { type: 'remote', url: audioUrl }
    return null
  }, [manualMediaFile, localMediaFile, audioUrl])

  const totalDurationSec = useMemo(() => {
    const last = transcript.tokens.at(-1)
    return last ? last.end_ms / 1000 : 0
  }, [transcript.tokens])

  const handleClipDownload = useCallback(async () => {
    if (!clipSource) return

    const startSec = clipStart.trim() ? parseTimeInput(clipStart) : 0
    const endSec = clipEnd.trim() ? parseTimeInput(clipEnd) : totalDurationSec

    if (startSec === null || endSec === null || endSec <= startSec) {
      setClipError('Invalid time range. End must be after start.')
      return
    }
    if (startSec < 0) {
      setClipError('Start time cannot be negative.')
      return
    }

    setClipError(null)
    setClipProgress(0)

    try {
      const blob = await extractMp4Clip(clipSource, startSec, endSec, setClipProgress)
      const startTag = (clipStart || '0').replace(/:/g, '')
      const endTag = (clipEnd || String(Math.round(totalDurationSec))).replace(/:/g, '')
      downloadBlobData(blob, `${baseName}_clip_${startTag}-${endTag}.mp4`)
    } catch (err) {
      setClipError(err instanceof Error ? err.message : 'Clip extraction failed.')
    } finally {
      setClipProgress(null)
    }
  }, [clipSource, clipStart, clipEnd, totalDurationSec, baseName])

  const isFiltering = debouncedQuery.trim().length > 0

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className='flex w-full max-w-2xl flex-col gap-0'>
        <SheetHeader>
          <SheetTitle className='truncate pr-8'>{filename}</SheetTitle>
          <SheetDescription className='sr-only'>Transcription viewer for {filename}</SheetDescription>
        </SheetHeader>

        <div className='mb-4 space-y-2'>
          <span className='flex items-center gap-2'>
            <Button variant='ghost' size='sm' onClick={handleDownloadSRT}>
              <IconDownload />
              SRT
            </Button>
            <Button variant='ghost' size='sm' onClick={handleDownloadTXT}>
              <IconDownload />
              TXT
            </Button>
            {audioUrl && (
              <Button variant='ghost' size='sm' asChild>
                <a href={audioUrl} download={filename} target='_blank'>
                  <IconDownload />
                  Audio
                </a>
              </Button>
            )}

            {clipSource && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant='ghost' size='sm'>
                    <IconScissors />
                    Clip
                  </Button>
                </PopoverTrigger>
                <PopoverContent className='w-72' align='start'>
                  <div className='space-y-3'>
                    <p className='font-medium text-sm'>Download Video Clip</p>
                    <div className='flex items-center gap-2'>
                      <div className='flex-1'>
                        <label htmlFor='clip-start' className='mb-1 block text-fg/60 text-xs'>
                          Start
                        </label>
                        <Input
                          id='clip-start'
                          inputSize='sm'
                          value={clipStart}
                          onChange={e => {
                            setClipStart(e.target.value)
                            setClipError(null)
                          }}
                          placeholder='0:00'
                        />
                      </div>
                      <span className='mt-4 text-fg/40'>–</span>
                      <div className='flex-1'>
                        <label htmlFor='clip-end' className='mb-1 block text-fg/60 text-xs'>
                          End
                        </label>
                        <Input
                          id='clip-end'
                          inputSize='sm'
                          value={clipEnd}
                          onChange={e => {
                            setClipEnd(e.target.value)
                            setClipError(null)
                          }}
                          placeholder={formatTimestamp(totalDurationSec * 1000, showHours)}
                        />
                      </div>
                    </div>

                    {clipError && <p className='text-red-500 text-xs'>{clipError}</p>}

                    {clipProgress !== null && (
                      <div className='h-1.5 w-full overflow-hidden rounded-full bg-fg/10'>
                        <div
                          className='h-full rounded-full bg-ac transition-all duration-300'
                          style={{ width: `${Math.round(clipProgress * 100)}%` }}
                        />
                      </div>
                    )}

                    <Button size='sm' className='w-full' onClick={handleClipDownload} disabled={clipProgress !== null}>
                      {clipProgress !== null ? (
                        `Processing… ${Math.round(clipProgress * 100)}%`
                      ) : (
                        <>
                          <IconDownload />
                          Download Clip
                        </>
                      )}
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
            )}

            <LocalMediaPicker hasMedia={hasManualMedia} onFileSelect={loadFile} onClear={clearFile} />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant='ghost' size='sm' className='ml-auto'>
                  <IconSettings />
                  Settings
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                <DropdownMenuLabel>Display</DropdownMenuLabel>
                <DropdownMenuCheckboxItem checked={followActive} onCheckedChange={setFollowActive}>
                  Follow Active Segment
                </DropdownMenuCheckboxItem>
                {hasSpeakers && (
                  <DropdownMenuCheckboxItem checked={showSpeakerPerChunk} onCheckedChange={setShowSpeakerPerChunk}>
                    Always Show Speaker Labels
                  </DropdownMenuCheckboxItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </span>

          {effectiveAudioUrl && <AudioPlayer src={effectiveAudioUrl} audioRef={handleAudioRef} />}

          {segments.length > 0 && (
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
          )}
        </div>

        <div className='-mx-4 -mb-4 flex-1 overflow-y-auto border-t border-t-fg/30 bg-bg p-4'>
          {segments.length > 0 ? (
            isFiltering && filtered.length === 0 ? (
              <p className='py-8 text-center text-fg/40 text-sm'>No matching segments found.</p>
            ) : (
              <div className='space-y-4'>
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
                      allTokens={transcript.tokens}
                      audioEl={audioEl}
                      followActive={followActive}
                      onRename={handleRenameSpeaker}
                      onSeek={effectiveAudioUrl ? seekTo : undefined}
                    />
                  )
                })}
              </div>
            )
          ) : (
            <p className='whitespace-pre-wrap text-sm leading-relaxed'>{transcript.text}</p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
