'use client'

import { IconDownload } from '@tabler/icons-react'
import { useMemo } from 'react'

import { cn } from '@/lib/cn'

import { Button } from '@/components/ui/button'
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

type SpeakerTurn = {
  speaker: string
  text: string
  startMs: number
  id: number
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

function groupTokensByTurns(tokens: TranscriptToken[]): SpeakerTurn[] {
  const turns: SpeakerTurn[] = []
  let current: SpeakerTurn | null = null
  let prevEndMs = 0

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.translation_status === 'translation') continue
    const speaker = token.speaker ?? ''
    const gap = current ? token.start_ms - prevEndMs : 0
    const isPunct = STARTS_WITH_PUNCT.test(token.text)

    const shouldSplit =
      !current ||
      current.speaker !== speaker ||
      (!isPunct && gap > 2000) ||
      (!isPunct && gap > 600 && current.text.length > 60 && SENTENCE_END.test(current.text))

    if (shouldSplit) {
      if (current) turns.push(current)
      current = { speaker, text: token.text, startMs: token.start_ms, id: i }
    } else if (current) {
      current.text += token.text
    }

    prevEndMs = token.end_ms
  }

  if (current) turns.push(current)
  return turns
}

type TranscriptViewerProps = {
  transcript: TranscriptResult
  filename: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function TranscriptViewer({ transcript, filename, open, onOpenChange }: TranscriptViewerProps) {
  const baseName = filename.replace(/\.[^.]+$/, '')

  const hasSpeakers = useMemo(
    () => transcript.tokens.some(t => t.speaker != null && t.speaker !== ''),
    [transcript.tokens]
  )

  const turns = useMemo(
    () => (hasSpeakers ? groupTokensByTurns(transcript.tokens) : []),
    [hasSpeakers, transcript.tokens]
  )

  const showHours = useMemo(() => {
    const last = transcript.tokens.at(-1)
    return last ? last.end_ms >= 3_600_000 : false
  }, [transcript.tokens])

  const handleDownloadSRT = () => {
    const srt = tokensToSRT(transcript.tokens)
    downloadBlob(srt, `${baseName}.srt`, 'text/srt')
  }

  const handleDownloadTXT = () => {
    let content: string
    if (hasSpeakers && turns.length > 0) {
      const lines: string[] = []
      for (let i = 0; i < turns.length; i++) {
        const turn = turns[i]
        const ts = formatTimestamp(turn.startMs, showHours)
        const label =
          i === 0 || turns[i - 1].speaker !== turn.speaker ? `${ts}  ${formatSpeakerLabel(turn.speaker)}` : ts
        lines.push(label, turn.text.trim(), '')
      }
      content = lines.join('\n')
    } else {
      content = transcript.text
    }
    downloadBlob(content, `${baseName}.txt`, 'text/plain')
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
          {hasSpeakers ? (
            <div className='space-y-4'>
              {turns.map((turn, idx) => {
                const colorClass = SPEAKER_COLORS[getSpeakerColorIndex(turn.speaker) % SPEAKER_COLORS.length]
                const showLabel = idx === 0 || turns[idx - 1].speaker !== turn.speaker
                return (
                  <div key={turn.id}>
                    <div className='flex items-baseline gap-2'>
                      <span className='font-mono text-xs text-zinc-400'>
                        {formatTimestamp(turn.startMs, showHours)}
                      </span>
                      {showLabel && (
                        <span className={cn('font-bold text-xs tracking-wide', colorClass)}>
                          {formatSpeakerLabel(turn.speaker)}
                        </span>
                      )}
                    </div>
                    <p className='text-sm text-zinc-800 leading-relaxed'>{turn.text.trim()}</p>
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
