/**
 * Transcript segment rendering — SegmentRow, KaraokeText, SpeakerLabel,
 * and HighlightedText. Used by MediaEditor to display transcript content.
 */

import { IconArrowLeftDashed, IconArrowRightDashed } from '@tabler/icons-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'

import type { TranscriptToken } from '@/hooks/useAsyncTranscription'
import type { TranscriptSegment } from '@/lib/transcript'

import { cn } from '@/lib/cn'
import { formatSpeakerLabel, getSpeakerColorIndex, SPEAKER_COLORS } from '@/lib/speaker'

import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Timestamp } from '@/components/ui/timestamp'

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

export type SegmentRowProps = {
  /** Transcript segment data (text, timing, speaker). */
  seg: TranscriptSegment
  /** Whether to render the speaker label for this row. */
  showLabel: boolean
  /** Resolved display name for the speaker (custom rename or default). */
  displayName: string
  /** Use `HH:MM:SS` timestamps instead of `MM:SS`. */
  showHours: boolean
  /** Search terms to highlight within the segment text. */
  highlights: string[]
  /** Marks this row as the currently playing segment. */
  isActive?: boolean
  /** Full token list — required for karaoke rendering in the active segment. */
  allTokens?: TranscriptToken[]
  /** Media element — required alongside `allTokens` for karaoke sync. */
  audioEl?: HTMLMediaElement | null
  /** Auto-scroll the active row into view. */
  followActive?: boolean
  /** Called when the user renames a speaker via the inline popover. */
  onRename: (speaker: string, name: string) => void
  /** Seek media to a timestamp. When absent, timestamps are non-interactive. */
  onSeek?: (ms: number) => void
  /** Set the active clip's start or end bound from this segment's timing. */
  onSetActiveClipBound?: (field: 'startSec' | 'endSec', sec: number) => void
}

export const SegmentRow = memo(function SegmentRow({
  seg,
  showLabel,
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
}: SegmentRowProps) {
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
          <SpeakerLabel
            speaker={seg.speaker}
            colorClass={SPEAKER_COLORS[getSpeakerColorIndex(seg.speaker) % SPEAKER_COLORS.length]}
            displayName={displayName}
            onRename={onRename}
          />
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
