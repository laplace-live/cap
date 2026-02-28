'use client'

/**
 * Audio/video transport controls: waveform progress bar, play/pause,
 * frame stepping, inline time/frame editing, and clip bound buttons.
 * Receives playback state from useMediaPlayer and manages its own
 * UI state (editing, pointer dragging, waveform rendering).
 */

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
import WaveSurfer from 'wavesurfer.js'

import type { MediaPlayerHandle } from '@/hooks/useMediaPlayer'
import type { Clip } from '@/lib/db'

import { computeFallbackPeaks, computeStreamingPeaks } from '@/lib/audio-peaks'
import { clipOverlayActiveVariants, clipOverlayVariants, getClipColor } from '@/lib/clip-colors'
import { cn } from '@/lib/cn'
import { formatTime, parseTimeInput } from '@/lib/time'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Timestamp } from '@/components/ui/timestamp'

export type MediaControlsProps = {
  /** Player state and commands from useMediaPlayer. */
  player: MediaPlayerHandle
  /** Media source URL, used for fallback waveform extraction. */
  src: string
  /** Local File for streaming waveform extraction. */
  mediaFile?: File | null
  /** Clip ranges to overlay on the progress bar. */
  clips?: Clip[]
  /** Currently active clip ID. */
  activeClipId?: string | null
  /** Fired when the user clicks a clip range on the progress bar. */
  onActiveClipChange?: (id: string | null) => void
  /** Set the active clip's start or end to the current playhead position. */
  onSetClipBound?: (field: 'startSec' | 'endSec') => void
}

export function MediaControls({
  player,
  src,
  mediaFile,
  clips,
  activeClipId,
  onActiveClipChange,
  onSetClipBound,
}: MediaControlsProps) {
  const {
    mediaEl,
    playing,
    buffering,
    currentTime,
    duration,
    buffered,
    hasVideo,
    effectiveFps,
    togglePlay,
    stepFrame,
    seekTo,
    seekBySeconds,
    startDrag,
    endDrag,
  } = player

  const barRef = useRef<HTMLDivElement>(null)
  const waveformRef = useRef<HTMLDivElement>(null)
  const wavesurferRef = useRef<WaveSurfer | null>(null)
  const draggingRef = useRef(false)

  const [editingTime, setEditingTime] = useState(false)
  const [timeInputValue, setTimeInputValue] = useState('')
  const timeInputRef = useRef<HTMLInputElement>(null)
  const timeCancelledRef = useRef(false)

  const [editingFrame, setEditingFrame] = useState(false)
  const [frameInputValue, setFrameInputValue] = useState('')
  const frameInputRef = useRef<HTMLInputElement>(null)
  const frameCancelledRef = useRef(false)

  useEffect(() => {
    const container = waveformRef.current
    if (!mediaEl || !container || !duration) return

    const controller = new AbortController()

    const renderPeaks = (peaks: Float32Array, dur: number) => {
      if (controller.signal.aborted) return
      wavesurferRef.current?.destroy()

      wavesurferRef.current = WaveSurfer.create({
        container,
        peaks: [peaks],
        duration: dur,
        interact: false,
        cursorWidth: 0,
        height: 40,
        waveColor: 'rgba(128, 128, 128, 0.3)',
        progressColor: 'rgba(128, 128, 128, 0.5)',
        normalize: false,
        // barWidth: 2,
        // barGap: 1,
        // barRadius: 1,
      })
    }

    const compute = async () => {
      let result: { peaks: Float32Array; duration: number } | null = null

      if (mediaFile) {
        result = await computeStreamingPeaks(mediaFile, 1000, controller.signal, renderPeaks)
      }

      if (!result && !controller.signal.aborted) {
        result = await computeFallbackPeaks(src, duration)
      }

      if (controller.signal.aborted || !result) return
      renderPeaks(result.peaks, result.duration)
    }

    compute()

    return () => {
      controller.abort()
      wavesurferRef.current?.destroy()
      wavesurferRef.current = null
    }
  }, [mediaEl, src, duration, mediaFile])

  const startEditingTime = () => {
    setTimeInputValue(formatTime(currentTime))
    setEditingTime(true)
    requestAnimationFrame(() => {
      timeInputRef.current?.select()
    })
  }

  const commitTimeInput = () => {
    if (timeCancelledRef.current) {
      timeCancelledRef.current = false
      return
    }
    setEditingTime(false)
    const parsed = parseTimeInput(timeInputValue)
    if (parsed === null) return
    seekTo(parsed, { pause: true })
  }

  const cancelEditingTime = () => {
    timeCancelledRef.current = true
    setEditingTime(false)
  }

  const startEditingFrame = () => {
    const frame = Math.floor(currentTime * effectiveFps)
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
    const frame = Number.parseInt(frameInputValue, 10)
    if (Number.isNaN(frame)) return
    const maxFrame = Math.floor((duration || 0) * effectiveFps)
    const clamped = Math.max(0, Math.min(maxFrame, frame))
    seekTo(clamped / effectiveFps, { pause: true })
  }

  const cancelEditingFrame = () => {
    frameCancelledRef.current = true
    setEditingFrame(false)
  }

  const handleWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault()
      if (!mediaEl) return
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (delta === 0) return
      const absDelta = Math.abs(delta)
      const frameStep = 1 / effectiveFps
      const seconds = absDelta < 10 ? frameStep : (absDelta / 100) * 1
      const newTime = Math.max(
        0,
        Math.min(mediaEl.duration || 0, mediaEl.currentTime + (delta > 0 ? -seconds : seconds))
      )
      seekTo(newTime)
    },
    [effectiveFps, mediaEl, seekTo]
  )

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    bar.addEventListener('wheel', handleWheel, { passive: false })
    return () => bar.removeEventListener('wheel', handleWheel)
  }, [handleWheel])

  useHotkeys('left', () => seekBySeconds(-1), { preventDefault: true })
  useHotkeys('right', () => seekBySeconds(1), { preventDefault: true })
  useHotkeys('alt+left', () => stepFrame(-1), { preventDefault: true })
  useHotkeys('alt+right', () => stepFrame(1), { preventDefault: true })
  useHotkeys('ctrl+left, meta+left', () => seekBySeconds(-5), { preventDefault: true })
  useHotkeys('ctrl+right, meta+right', () => seekBySeconds(5), { preventDefault: true })
  useHotkeys('space', () => togglePlay(), { preventDefault: true })

  const seekFromPointer = (e: React.PointerEvent, activateClip = false) => {
    const bar = barRef.current
    if (!bar || !duration) return
    const rect = bar.getBoundingClientRect()
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const time = fraction * duration
    seekTo(time)

    if (activateClip && onActiveClipChange && clips) {
      const hit = clips.find(c => time >= c.startSec && time <= c.endSec)
      if (hit) onActiveClipChange(hit.id)
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return
    draggingRef.current = true
    startDrag()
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
    endDrag()
    seekFromPointer(e)
  }

  const progress = duration > 0 ? currentTime / duration : 0
  const bufferProgress = duration > 0 ? buffered / duration : 0
  const currentFrame = Math.floor(currentTime * effectiveFps)
  const totalFrames = Math.floor(duration * effectiveFps)

  return (
    <div data-slot='audio-player' className='space-y-2'>
      <div
        data-slot='audio-player-progress'
        ref={barRef}
        className='group relative flex h-full flex-1 cursor-text touch-none select-none items-center'
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <div className='relative h-10 w-full overflow-hidden bg-fg/5'>
          <div className='absolute inset-y-0 left-0 bg-fg/5' style={{ width: `${bufferProgress * 100}%` }} />

          <div ref={waveformRef} className='pointer-events-none absolute inset-0' />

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
          className='absolute h-12 w-px -translate-x-1/2 bg-fg transition-colors duration-150 group-hover:bg-ac'
          style={{ left: `${progress * 100}%` }}
        />
      </div>

      <div data-slot='audio-player-controls' className='flex flex-wrap items-center justify-center gap-x-2'>
        {editingTime ? (
          <Input
            ref={timeInputRef}
            inputSize='sm'
            type='text'
            value={timeInputValue}
            onChange={e => setTimeInputValue(e.target.value)}
            onBlur={commitTimeInput}
            onKeyDown={e => {
              if (e.key === 'Enter') commitTimeInput()
              if (e.key === 'Escape') cancelEditingTime()
            }}
            className='h-4 w-24 font-mono'
          />
        ) : (
          <button
            type='button'
            onClick={startEditingTime}
            className='flex shrink-0 cursor-pointer items-center hover:text-ac'
            title='Click to jump to time'
          >
            <Timestamp seconds={currentTime} className='font-mono text-xs' />
          </button>
        )}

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
                className='h-4 w-20 text-right font-mono'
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
            / {totalFrames}
          </span>
        )}
      </div>
    </div>
  )
}
