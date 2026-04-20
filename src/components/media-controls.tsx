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
  IconScissors,
} from '@tabler/icons-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useHotkeys } from 'react-hotkeys-hook'

import type { MediaPlayerHandle } from '@/hooks/useMediaPlayer'
import type { Clip } from '@/lib/db'

import { computeFallbackPeaks, computeStreamingPeaks } from '@/lib/audio-peaks'
import { clipOverlayActiveVariants, clipOverlayVariants, getClipColor } from '@/lib/clip-colors'
import { cn } from '@/lib/cn'
import { db } from '@/lib/db'
import { formatTime, parseTimeInput } from '@/lib/time'
import { createPeakScheduler } from '@/lib/waveform'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Timestamp } from '@/components/ui/timestamp'
import { Tooltip } from '@/components/ui/tooltip'

export type MediaControlsProps = {
  /** Player state and commands from useMediaPlayer. */
  player: MediaPlayerHandle
  /** Media source URL, used for fallback waveform extraction. */
  src: string
  /** Local File for streaming waveform extraction. */
  mediaFile?: File | null
  /** Stable key identifying the media source for waveform caching. */
  sourceKey?: string | null
  /** Clip ranges to overlay on the progress bar. */
  clips?: Clip[]
  /** Currently active clip ID. */
  activeClipId?: string | null
  /** Fired when the user clicks a clip range on the progress bar. */
  onActiveClipChange?: (id: string | null) => void
  /** Set the active clip's start or end to the current playhead position. */
  onSetClipBound?: (field: 'startSec' | 'endSec') => void
  /** Slice the active clip at the current playhead position. */
  onSliceClip?: () => void
  /**
   * When set, frame-stepping (and the keyboard shortcut) are disabled and the
   * relevant buttons display this string as a tooltip. Used for Bilibili
   * sources where `requestVideoFrameCallback` isn't reachable through the
   * postMessage bridge.
   */
  frameSteppingDisabledReason?: string | null
  /**
   * When true, the progress bar still renders (background + playhead + clip
   * overlays) but the waveform-peaks layer is skipped. Use for sources whose
   * raw bytes can't be fetched/decoded by the parent page (e.g. Bilibili
   * iframe sources whose `src` is an HTML page URL, not an audio stream).
   */
  peaksDisabled?: boolean
}

export function MediaControls({
  player,
  src,
  mediaFile,
  sourceKey,
  clips,
  activeClipId,
  onActiveClipChange,
  onSetClipBound,
  onSliceClip,
  frameSteppingDisabledReason,
  peaksDisabled,
}: MediaControlsProps) {
  const frameStepDisabled = !!frameSteppingDisabledReason
  const {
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
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const draggingRef = useRef(false)
  const panningRef = useRef(false)
  const panOriginRef = useRef({ scrollLeft: 0, clientX: 0 })

  const [zoom, setZoom] = useState(1)
  const pendingScrollRef = useRef<number | null>(null)
  const schedulerRef = useRef<ReturnType<typeof createPeakScheduler> | null>(null)
  const zoomRef = useRef(zoom)
  useLayoutEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  const [editingTime, setEditingTime] = useState(false)
  const [timeInputValue, setTimeInputValue] = useState('')
  const timeInputRef = useRef<HTMLInputElement>(null)
  const timeCancelledRef = useRef(false)

  const [editingFrame, setEditingFrame] = useState(false)
  const [frameInputValue, setFrameInputValue] = useState('')
  const frameInputRef = useRef<HTMLInputElement>(null)
  const frameCancelledRef = useRef(false)

  const syncCanvas = useCallback(() => {
    const bar = barRef.current
    const canvas = canvasRef.current
    if (!bar || !canvas) return
    const viewportWidth = bar.clientWidth
    if (viewportWidth === 0) return
    const innerWidth = viewportWidth * zoomRef.current
    canvas.style.width = `${viewportWidth}px`
    canvas.style.left = `${bar.scrollLeft}px`
    const start = bar.scrollLeft / innerWidth
    const end = (bar.scrollLeft + viewportWidth) / innerWidth
    schedulerRef.current?.setRange({ start, end })
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !duration || peaksDisabled) return

    const controller = new AbortController()
    const scheduler = createPeakScheduler(canvas)
    schedulerRef.current = scheduler
    syncCanvas()

    const compute = async () => {
      if (sourceKey) {
        try {
          const cached = await db.waveforms.get(sourceKey)
          if (cached) {
            const peaks = new Float32Array(cached.peaks)
            scheduler.schedule(peaks, false)
            return
          }
        } catch {
          // cache miss or DB error — fall through to compute
        }
      }

      let result: { peaks: Float32Array; duration: number } | null = null

      if (mediaFile) {
        result = await computeStreamingPeaks(mediaFile, 200000, controller.signal, peaks => {
          scheduler.schedule(peaks, true)
        })
      }

      if (!result && !controller.signal.aborted) {
        result = await computeFallbackPeaks(src, duration)
      }

      if (controller.signal.aborted || !result) return
      scheduler.schedule(result.peaks, false)

      if (sourceKey) {
        const buf = new Float32Array(result.peaks).buffer
        db.waveforms
          .put({
            sourceKey,
            peaks: buf,
            peakCount: result.peaks.length,
            duration: result.duration,
            createdAt: Date.now(),
          })
          .catch(() => {})
      }
    }

    compute()

    return () => {
      controller.abort()
      scheduler.dispose()
      schedulerRef.current = null
    }
  }, [src, duration, mediaFile, sourceKey, syncCanvas, peaksDisabled])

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

  // Mirror the live playhead into a ref so the wheel handler can read its
  // latest value without listing `currentTime` in its `useCallback` deps.
  // `currentTime` ticks every animation frame, so depending on it would
  // recreate `handleWheel` on every render, which in turn would force the
  // wheel-listener `useEffect` to detach + re-attach the listener at RAF
  // rate. Mutating a ref during render is an explicitly supported React
  // pattern for syncing external state into stable callbacks.
  // (`duration` is left in deps because `setDuration` only ever fires with
  // a *new* value, so it doesn't churn the same way.)
  const currentTimeRef = useRef(currentTime)
  currentTimeRef.current = currentTime

  const handleWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault()
      if (!duration) return

      if (e.metaKey || e.ctrlKey) {
        const bar = barRef.current
        if (!bar) return

        const rect = bar.getBoundingClientRect()
        const cursorX = e.clientX - rect.left
        const clientWidth = bar.clientWidth
        const innerWidth = clientWidth * zoom
        const timelinePos = (bar.scrollLeft + cursorX) / innerWidth

        const raw = zoom * Math.exp(-e.deltaY * 0.003)
        const clamped = Math.max(1, Math.min(200, raw))
        const newZoom = clamped < 1.01 ? 1 : clamped

        const newInnerWidth = newZoom * clientWidth
        const newScrollLeft = timelinePos * newInnerWidth - cursorX
        pendingScrollRef.current = Math.max(0, Math.min(newInnerWidth - clientWidth, newScrollLeft))

        setZoom(newZoom)
        return
      }

      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (delta === 0) return
      const absDelta = Math.abs(delta)
      const frameStep = 1 / effectiveFps
      const seconds = absDelta < 10 ? frameStep : (absDelta / 100) * 1
      const newTime = Math.max(0, Math.min(duration, currentTimeRef.current + (delta > 0 ? -seconds : seconds)))
      seekTo(newTime)
    },
    [effectiveFps, duration, seekTo, zoom]
  )

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    bar.addEventListener('wheel', handleWheel, { passive: false })
    return () => bar.removeEventListener('wheel', handleWheel)
  }, [handleWheel])

  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) return

    if (pendingScrollRef.current !== null) {
      bar.scrollLeft = pendingScrollRef.current
      pendingScrollRef.current = null
      return
    }

    if (draggingRef.current || panningRef.current) return
    if (zoom <= 1 || !duration) return

    const frac = currentTime / duration
    const clientWidth = bar.clientWidth
    const innerWidth = clientWidth * zoom
    const playheadX = frac * innerWidth
    const padding = clientWidth * 0.2

    if (playheadX < bar.scrollLeft + padding) {
      bar.scrollLeft = Math.max(0, playheadX - padding)
    } else if (playheadX > bar.scrollLeft + clientWidth - padding) {
      bar.scrollLeft = Math.min(innerWidth - clientWidth, playheadX - clientWidth + padding)
    }
  }, [currentTime, duration, zoom])

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-sync canvas when scroll-affecting state changes
  useLayoutEffect(syncCanvas, [syncCanvas, currentTime, zoom, duration])

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const observer = new ResizeObserver(syncCanvas)
    observer.observe(bar)
    bar.addEventListener('scroll', syncCanvas, { passive: true })
    return () => {
      observer.disconnect()
      bar.removeEventListener('scroll', syncCanvas)
    }
  }, [syncCanvas])

  useHotkeys('left', () => seekBySeconds(-1), { preventDefault: true })
  useHotkeys('right', () => seekBySeconds(1), { preventDefault: true })
  useHotkeys('alt+left', () => !frameStepDisabled && stepFrame(-1), { preventDefault: true })
  useHotkeys('alt+right', () => !frameStepDisabled && stepFrame(1), { preventDefault: true })
  useHotkeys('ctrl+left, meta+left', () => seekBySeconds(-5), { preventDefault: true })
  useHotkeys('ctrl+right, meta+right', () => seekBySeconds(5), { preventDefault: true })
  useHotkeys('space', () => togglePlay(), { preventDefault: true })

  const seekFromPointer = (e: React.PointerEvent, activateClip = false) => {
    const bar = barRef.current
    if (!bar || !duration) return
    const rect = bar.getBoundingClientRect()
    const pixelX = bar.scrollLeft + (e.clientX - rect.left)
    const innerWidth = bar.scrollWidth
    const fraction = Math.max(0, Math.min(1, pixelX / innerWidth))
    const time = fraction * duration
    seekTo(time)

    if (activateClip && onActiveClipChange && clips) {
      const hit = clips.find(c => time >= c.startSec && time <= c.endSec)
      if (hit) onActiveClipChange(hit.id)
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return
    e.currentTarget.setPointerCapture(e.pointerId)

    if ((e.metaKey || e.ctrlKey) && zoom > 1) {
      panningRef.current = true
      panOriginRef.current = { scrollLeft: barRef.current?.scrollLeft ?? 0, clientX: e.clientX }
      e.currentTarget.style.cursor = 'grabbing'
      return
    }

    draggingRef.current = true
    startDrag()
    seekFromPointer(e, true)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panningRef.current) {
      const bar = barRef.current
      if (!bar) return
      const dx = e.clientX - panOriginRef.current.clientX
      const maxScroll = bar.scrollWidth - bar.clientWidth
      bar.scrollLeft = Math.max(0, Math.min(maxScroll, panOriginRef.current.scrollLeft - dx))
      return
    }
    if (!draggingRef.current) return
    seekFromPointer(e)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panningRef.current) {
      panningRef.current = false
      e.currentTarget.style.cursor = ''
      return
    }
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
        className='group relative h-full flex-1 cursor-text touch-none select-none overflow-hidden'
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <div className='relative py-1' style={{ width: `${zoom * 100}%` }}>
          <div className='relative h-10 w-full bg-fg/5'>
            <div className='absolute inset-y-0 left-0 bg-fg/5' style={{ width: `${bufferProgress * 100}%` }} />

            <canvas ref={canvasRef} className='pointer-events-none absolute inset-y-0 h-full' />

            {duration > 0 &&
              clips?.map((clip, idx) => {
                const left = Math.max(0, (clip.startSec / duration) * 100)
                const right = Math.min(100, (clip.endSec / duration) * 100)
                const width = right - left
                if (width <= 0) return null
                const color = getClipColor(idx)
                const isActive = clip.id === activeClipId
                return (
                  <Tooltip key={clip.id} label={clip.name}>
                    <div
                      className={cn(
                        'absolute inset-y-0',
                        isActive ? clipOverlayActiveVariants({ color }) : clipOverlayVariants({ color })
                      )}
                      style={{ left: `${left}%`, width: `${width}%` }}
                    />
                  </Tooltip>
                )
              })}
          </div>
          <div
            data-slot='audio-player-thumb'
            className='pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-fg transition-colors duration-150 group-hover:bg-ac'
            style={{ left: `${progress * 100}%` }}
          />
        </div>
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

        <Tooltip label={frameSteppingDisabledReason ?? 'Previous frame'} triggerOptions={{ asChild: true }}>
          {/* Wrapper span receives pointer events so the tooltip works even
              while the button is disabled. */}
          <span className='inline-flex'>
            <Button
              size='icon-sm'
              variant='ghost'
              onClick={() => stepFrame(-1)}
              disabled={frameStepDisabled}
              aria-label='Previous frame'
            >
              <IconCaretLeftFilled />
            </Button>
          </span>
        </Tooltip>

        <Button size='icon-sm' variant='ghost' onClick={togglePlay}>
          {buffering ? (
            <IconLoader2 className='size-4 animate-spin' />
          ) : playing ? (
            <IconPlayerPauseFilled className='size-4' />
          ) : (
            <IconPlayerPlayFilled className='size-4' />
          )}
        </Button>

        <Tooltip label={frameSteppingDisabledReason ?? 'Next frame'} triggerOptions={{ asChild: true }}>
          <span className='inline-flex'>
            <Button
              onClick={() => stepFrame(1)}
              size='icon-sm'
              variant='ghost'
              disabled={frameStepDisabled}
              aria-label='Next frame'
            >
              <IconCaretRightFilled />
            </Button>
          </span>
        </Tooltip>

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
            {onSliceClip &&
              (() => {
                const clip = activeClipId ? clips?.find(c => c.id === activeClipId) : null
                const canSlice = clip != null && currentTime > clip.startSec && currentTime < clip.endSec
                return (
                  <Button
                    size='sm'
                    variant='ghost'
                    onClick={onSliceClip}
                    disabled={!canSlice}
                    title='Slice active clip at playhead (S)'
                  >
                    <IconScissors className='size-3' />
                    Slice
                  </Button>
                )
              })()}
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

        {zoom > 1 && (
          <>
            <span className='mx-1 h-4 w-px bg-fg/10' />
            <button
              type='button'
              onClick={() => setZoom(1)}
              className='shrink-0 cursor-pointer font-mono text-fg/40 text-xs hover:text-ac'
              title='Reset zoom'
            >
              {zoom.toFixed(1)}x
            </button>
          </>
        )}
      </div>
    </div>
  )
}
