'use client'

import {
  IconArrowLeftDashed,
  IconArrowRightDashed,
  IconCaretLeftFilled,
  IconCaretRightFilled,
  IconLoader2,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
} from '@tabler/icons-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useHotkeys } from 'react-hotkeys-hook'

import type { Clip } from '@/lib/db'

import { clipOverlayActiveVariants, clipOverlayVariants, getClipColor } from '@/lib/clip-colors'
import { cn } from '@/lib/cn'

import { Button } from '@/components/ui/button'
import { Timestamp } from '@/components/ui/timestamp'

import { Input } from './ui/input'

type AudioPlayerProps = {
  src: string
  preload?: 'none' | 'metadata' | 'auto'
  /** Callback ref to access the underlying media element */
  audioRef?: (el: HTMLMediaElement | null) => void
  className?: string
  clips?: Clip[]
  /** Frame rate used for frame stepping (default 30) */
  frameRate?: number
  /** The currently active (selected) clip ID. */
  activeClipId?: string | null
  /** Callback fired when the active clip changes (e.g. on seek into a clip range). */
  onActiveClipChange?: (id: string | null) => void
  /** Set the active clip's start or end to the current playhead position. */
  onSetClipBound?: (field: 'startSec' | 'endSec') => void
}

export function AudioPlayer({
  src,
  preload = 'metadata',
  audioRef,
  className,
  clips,
  frameRate = 30,
  activeClipId,
  onActiveClipChange,
  onSetClipBound,
}: AudioPlayerProps) {
  const elRef = useRef<HTMLVideoElement | null>(null)
  const [audioEl, setAudioEl] = useState<HTMLVideoElement | null>(null)
  const [hasVideo, setHasVideo] = useState(false)

  const handleRef = useCallback(
    (el: HTMLVideoElement | null) => {
      elRef.current = el
      setAudioEl(el)
      audioRef?.(el)
    },
    [audioRef]
  )

  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [editingFrame, setEditingFrame] = useState(false)
  const [frameInputValue, setFrameInputValue] = useState('')
  const frameInputRef = useRef<HTMLInputElement>(null)
  const frameCancelledRef = useRef(false)
  const rafRef = useRef(0)
  const barRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)

  useEffect(() => {
    if (!audioEl) return

    const syncBuffer = () => {
      if (audioEl.buffered.length > 0) {
        setBuffered(audioEl.buffered.end(audioEl.buffered.length - 1))
      }
    }

    const sync = () => {
      if (draggingRef.current) return
      setCurrentTime(audioEl.currentTime)
      const dur = audioEl.duration
      if (Number.isFinite(dur)) setDuration(dur)
      syncBuffer()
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

    const onPlay = () => {
      setPlaying(true)
      startLoop()
    }
    const onPlaying = () => {
      setPlaying(true)
      setBuffering(false)
      startLoop()
    }
    const onPause = () => {
      setPlaying(false)
      setBuffering(false)
      stopLoop()
      sync()
    }
    const onEnded = () => {
      setPlaying(false)
      setBuffering(false)
      stopLoop()
      sync()
    }
    const onWaiting = () => {
      setBuffering(true)
    }
    const onMeta = () => {
      const dur = audioEl.duration
      if (Number.isFinite(dur)) setDuration(dur)
      setHasVideo(audioEl.videoWidth > 0 && audioEl.videoHeight > 0)
    }

    audioEl.addEventListener('play', onPlay)
    audioEl.addEventListener('playing', onPlaying)
    audioEl.addEventListener('pause', onPause)
    audioEl.addEventListener('ended', onEnded)
    audioEl.addEventListener('waiting', onWaiting)
    audioEl.addEventListener('durationchange', onMeta)
    audioEl.addEventListener('loadedmetadata', onMeta)
    audioEl.addEventListener('progress', syncBuffer)
    audioEl.addEventListener('timeupdate', sync)
    return () => {
      stopLoop()
      audioEl.removeEventListener('play', onPlay)
      audioEl.removeEventListener('playing', onPlaying)
      audioEl.removeEventListener('pause', onPause)
      audioEl.removeEventListener('ended', onEnded)
      audioEl.removeEventListener('waiting', onWaiting)
      audioEl.removeEventListener('durationchange', onMeta)
      audioEl.removeEventListener('loadedmetadata', onMeta)
      audioEl.removeEventListener('progress', syncBuffer)
      audioEl.removeEventListener('timeupdate', sync)
    }
  }, [audioEl])

  const togglePlay = () => {
    const el = elRef.current
    if (!el) return
    if (el.paused) el.play()
    else el.pause()
  }

  const stepFrame = (direction: -1 | 1) => {
    const el = elRef.current
    if (!el) return
    if (!el.paused) el.pause()
    const step = 1 / frameRate
    const newTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + direction * step))
    el.currentTime = newTime
    setCurrentTime(newTime)
  }

  const startEditingFrame = () => {
    const frame = Math.floor(currentTime * frameRate)
    setFrameInputValue(String(frame))
    setEditingFrame(true)
    requestAnimationFrame(() => {
      frameInputRef.current?.select()
    })
  }

  const commitFrameInput = () => {
    if (frameCancelledRef.current) {
      frameCancelledRef.current = false
      return
    }
    setEditingFrame(false)
    const el = elRef.current
    if (!el) return
    const frame = Number.parseInt(frameInputValue, 10)
    if (Number.isNaN(frame)) return
    const maxFrame = Math.floor((el.duration || 0) * frameRate)
    const clamped = Math.max(0, Math.min(maxFrame, frame))
    const newTime = clamped / frameRate
    if (!el.paused) el.pause()
    el.currentTime = newTime
    setCurrentTime(newTime)
  }

  const cancelEditingFrame = () => {
    frameCancelledRef.current = true
    setEditingFrame(false)
  }

  const seekBySeconds = useCallback((seconds: number) => {
    const el = elRef.current
    if (!el) return
    const newTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + seconds))
    el.currentTime = newTime
    setCurrentTime(newTime)
  }, [])

  useHotkeys('left', () => seekBySeconds(-1), { preventDefault: true })
  useHotkeys('right', () => seekBySeconds(1), { preventDefault: true })
  useHotkeys('alt+left', () => stepFrame(-1), { preventDefault: true })
  useHotkeys('alt+right', () => stepFrame(1), { preventDefault: true })
  useHotkeys('ctrl+left, meta+left', () => seekBySeconds(-5), { preventDefault: true })
  useHotkeys('ctrl+right, meta+right', () => seekBySeconds(5), { preventDefault: true })
  useHotkeys('space', () => togglePlay(), { preventDefault: true })

  const seekFromPointer = (e: React.PointerEvent, activateClip = false) => {
    const bar = barRef.current
    const el = elRef.current
    if (!bar || !el || !duration) return
    const rect = bar.getBoundingClientRect()
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const time = fraction * duration
    el.currentTime = time
    setCurrentTime(time)

    if (activateClip && onActiveClipChange && clips) {
      const hit = clips.find(c => time >= c.startSec && time <= c.endSec)
      if (hit) onActiveClipChange(hit.id)
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return
    draggingRef.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    seekFromPointer(e, true)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return
    seekFromPointer(e)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    seekFromPointer(e)
  }

  const progress = duration > 0 ? currentTime / duration : 0
  const bufferProgress = duration > 0 ? buffered / duration : 0
  const currentFrame = Math.floor(currentTime * frameRate)
  const totalFrames = Math.floor(duration * frameRate)

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {/* biome-ignore lint/a11y/useMediaCaption: captions are handled externally by the consumer */}
      <video
        ref={handleRef}
        src={src}
        preload={preload}
        playsInline
        className={hasVideo ? 'max-h-128 w-full self-center rounded-md object-contain' : 'hidden'}
        onClick={togglePlay}
      />
      <div data-slot='audio-player' className='space-y-2'>
        <div
          data-slot='audio-player-progress'
          ref={barRef}
          className='group relative flex h-full flex-1 cursor-text touch-none select-none items-center'
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          <div className='relative h-6 w-full overflow-hidden bg-fg/5'>
            <div className='absolute inset-y-0 left-0 bg-fg/5' style={{ width: `${bufferProgress * 100}%` }} />
            {/* <div className='absolute inset-y-0 left-0 bg-ac/80' style={{ width: `${progress * 100}%` }} /> */}

            {/* Clip ranges */}
            {duration > 0 &&
              clips?.map((clip, idx) => {
                const left = Math.max(0, (clip.startSec / duration) * 100)
                const right = Math.min(100, (clip.endSec / duration) * 100)
                const width = right - left
                if (width <= 0) return null
                const color = getClipColor(idx)
                const isActive = clip.id === activeClipId
                return (
                  <div
                    key={clip.id}
                    className={cn(
                      'absolute inset-y-0',
                      isActive ? clipOverlayActiveVariants({ color }) : clipOverlayVariants({ color })
                    )}
                    style={{ left: `${left}%`, width: `${width}%` }}
                  />
                )
              })}
          </div>
          <div
            data-slot='audio-player-thumb'
            className='absolute h-8 w-px -translate-x-1/2 bg-fg transition-colors duration-150 group-hover:bg-ac'
            style={{ left: `${progress * 100}%` }}
          />
        </div>

        <div data-slot='audio-player-controls' className='flex flex-wrap items-center justify-center gap-x-2'>
          <Timestamp seconds={currentTime} className='shrink-0 font-mono text-xs' />

          <Button size='icon-sm' variant='ghost' onClick={() => stepFrame(-1)} title='Previous frame'>
            <IconCaretLeftFilled />
          </Button>

          <Button size='icon-sm' variant='ghost' onClick={togglePlay}>
            {buffering ? (
              <IconLoader2 className='size-4 animate-spin' />
            ) : playing ? (
              <IconPlayerPauseFilled className='size-4' />
            ) : (
              <IconPlayerPlayFilled className='size-4' />
            )}
          </Button>

          <Button onClick={() => stepFrame(1)} size='icon-sm' variant='ghost' title='Next frame'>
            <IconCaretRightFilled />
          </Button>

          <Timestamp seconds={duration} className='shrink-0 font-mono text-xs' />

          {onSetClipBound && (
            <>
              <span className='mx-1 h-4 w-px bg-fg/10' />
              <Button
                size='sm'
                variant='ghost'
                onClick={() => onSetClipBound('startSec')}
                disabled={!activeClipId}
                title='Set active clip start to current playhead'
              >
                <IconArrowLeftDashed className='size-3' />
                Set Start
              </Button>
              <Button
                size='sm'
                variant='ghost'
                onClick={() => onSetClipBound('endSec')}
                disabled={!activeClipId}
                title='Set active clip end to current playhead'
              >
                Set End
                <IconArrowRightDashed className='size-3' />
              </Button>
            </>
          )}

          {hasVideo && (
            <span className='shrink-0 font-mono text-fg/40 text-xs tabular-nums'>
              {editingFrame ? (
                <Input
                  ref={frameInputRef}
                  type='text'
                  inputSize='sm'
                  inputMode='numeric'
                  value={frameInputValue}
                  onChange={e => setFrameInputValue(e.target.value)}
                  onBlur={commitFrameInput}
                  onKeyDown={e => {
                    if (e.key === 'Enter') commitFrameInput()
                    if (e.key === 'Escape') cancelEditingFrame()
                  }}
                  className='h-5 w-20 text-right font-mono'
                />
              ) : (
                <button
                  type='button'
                  onClick={startEditingFrame}
                  className='cursor-pointer hover:text-ac'
                  title='Click to jump to frame'
                >
                  {currentFrame}
                </button>
              )}{' '}
              / {totalFrames}f
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
