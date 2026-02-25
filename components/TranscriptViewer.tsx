'use client'

import { IconDownload } from '@tabler/icons-react'
import { useCallback, useMemo, useRef, useState } from 'react'

import { cn } from '@/lib/cn'

import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'

import { type TranscriptResult, type TranscriptToken, tokensToSRT } from '@/app/hooks/useAsyncTranscription'

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

type TranscriptSegment = {
  text: string
  startMs: number
  id: number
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

function formatTimestamp(ms: number, showHours: boolean): string {
  const totalSec = Math.floor(ms / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (showHours) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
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
      current = { text: token.text, startMs: token.start_ms, id: i, ...(splitOnSpeaker && { speaker }) }
    } else if (current) {
      current.text += token.text
    }

    prevEndMs = token.end_ms
  }

  if (current) segments.push(current)
  return segments
}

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
          className={cn('focus-ring cursor-pointer font-bold text-xs tracking-wide hover:underline', colorClass)}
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
          <FieldLabel htmlFor='speaker-name-input'>
            Rename <code>{formatSpeakerLabel(speaker)}</code>
          </FieldLabel>
          <InputGroup>
            <InputGroupInput
              id='speaker-name-input'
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
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function TranscriptViewer({ transcript, filename, open, onOpenChange }: TranscriptViewerProps) {
  const baseName = filename.replace(/\.[^.]+$/, '')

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
        const showLabel = i === 0 || segments[i - 1].speaker !== seg.speaker
        lines.push(showLabel ? `${ts}  ${getDisplayName(seg.speaker)}` : ts)
      } else {
        lines.push(ts)
      }
      lines.push(seg.text.trim(), '')
    }
    downloadBlob(lines.join('\n'), `${baseName}.txt`, 'text/plain')
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className='flex w-full max-w-2xl flex-col'>
        <SheetHeader>
          <SheetTitle className='truncate pr-8'>{filename}</SheetTitle>
          <SheetDescription>
            <span className='flex items-center gap-2'>
              <Button variant='ghost' size='sm' onClick={handleDownloadSRT}>
                <IconDownload />
                SRT
              </Button>
              <Button variant='ghost' size='sm' onClick={handleDownloadTXT}>
                <IconDownload />
                TXT
              </Button>
            </span>
          </SheetDescription>
        </SheetHeader>
        <div className='flex-1 overflow-y-auto rounded-md border border-zinc-200 bg-white p-4'>
          {segments.length > 0 ? (
            <div className='space-y-4'>
              {segments.map((seg, idx) => {
                const showLabel =
                  hasSpeakers && seg.speaker != null && (idx === 0 || segments[idx - 1].speaker !== seg.speaker)
                const colorClass = seg.speaker
                  ? SPEAKER_COLORS[getSpeakerColorIndex(seg.speaker) % SPEAKER_COLORS.length]
                  : ''
                return (
                  <div key={seg.id}>
                    <div className='flex items-baseline gap-2'>
                      <span className='font-mono text-xs text-zinc-400'>{formatTimestamp(seg.startMs, showHours)}</span>
                      {showLabel && seg.speaker && (
                        <SpeakerLabel
                          speaker={seg.speaker}
                          colorClass={colorClass}
                          displayName={getDisplayName(seg.speaker)}
                          onRename={handleRenameSpeaker}
                        />
                      )}
                    </div>
                    <p className='text-sm text-zinc-800 leading-relaxed'>{seg.text.trim()}</p>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className='whitespace-pre-wrap text-sm text-zinc-800 leading-relaxed'>{transcript.text}</p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
