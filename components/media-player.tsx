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
import { createPortal } from 'react-dom'
import { useHotkeys } from 'react-hotkeys-hook'
import WaveSurfer from 'wavesurfer.js'

import type { Clip } from '@/lib/db'

import { computeFallbackPeaks, computeStreamingPeaks } from '@/lib/audio-peaks'
import { clipOverlayActiveVariants, clipOverlayVariants, getClipColor } from '@/lib/clip-colors'
import { cn } from '@/lib/cn'
import { formatTime, parseTimeInput } from '@/lib/time'

import { Button } from '@/components/ui/button'
import { Timestamp } from '@/components/ui/timestamp'

import { Input } from './ui/input'

type AudioPlayerProps = {
  src: string
  preload?: 'none' | 'metadata' | 'auto'
  /** Callback ref to access the underlying media element */
  audioRef?: (el: HTMLMediaElement | null) => void
  /** Local File object for memory-efficient streaming waveform extraction. */
  mediaFile?: File | null
  className?: string
  clips?: Clip[]
  /** The currently active (selected) clip ID. */
  activeClipId?: string | null
  /** Callback fired when the active clip changes (e.g. on seek into a clip range). */
  onActiveClipChange?: (id: string | null) => void
  /** Set the active clip's start or end to the current playhead position. */
  onSetClipBound?: (field: 'startSec' | 'endSec') => void
  /** Called when the video framerate is detected during playback. */
  onFrameRateDetected?: (fps: number) => void
  /** When provided, the audio-player controls are portalled into this element. */
  controlsPortal?: HTMLElement | null
}

export function AudioPlayer({
  src,
  preload = 'metadata',
  audioRef,
  mediaFile,
  className,
  clips,
  activeClipId,
  onActiveClipChange,
  onSetClipBound,
  onFrameRateDetected,
  controlsPortal,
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
  const [editingTime, setEditingTime] = useState(false)
  const [timeInputValue, setTimeInputValue] = useState('')
  const timeInputRef = useRef<HTMLInputElement>(null)
  const timeCancelledRef = useRef(false)
  const [editingFrame, setEditingFrame] = useState(false)
  const [frameInputValue, setFrameInputValue] = useState('')
  const frameInputRef = useRef<HTMLInputElement>(null)
  const frameCancelledRef = useRef(false)
  const rafRef = useRef(0)
  const barRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const waveformRef = useRef<HTMLDivElement>(null)
  const wavesurferRef = useRef<WaveSurfer | null>(null)
  const [detectedFps, setDetectedFps] = useState<number | null>(null)
  const effectiveFps = detectedFps ?? 30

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
      setDetectedFps(null)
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

  useEffect(() => {
    if (!audioEl || !hasVideo || detectedFps !== null) return

    if (typeof audioEl.requestVideoFrameCallback !== 'function') return

    let cancelled = false
    let lastMediaTime = -1
    const deltas: number[] = []
    let cbId: number

    const sample: VideoFrameRequestCallback = (_now, meta) => {
      if (cancelled) return

      if (lastMediaTime >= 0) {
        const dt = meta.mediaTime - lastMediaTime
        if (dt > 0 && dt < 0.5) deltas.push(dt)
      }
      lastMediaTime = meta.mediaTime

      if (deltas.length >= 10) {
        const sorted = [...deltas].sort((a, b) => a - b)
        const median = sorted[Math.floor(sorted.length / 2)]
        const raw = 1 / median
        const common = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120]
        const snapped = common.reduce((prev, cur) => (Math.abs(cur - raw) < Math.abs(prev - raw) ? cur : prev))
        setDetectedFps(snapped)
        onFrameRateDetected?.(snapped)
        return
      }

      cbId = audioEl.requestVideoFrameCallback(sample)
    }

    cbId = audioEl.requestVideoFrameCallback(sample)
    return () => {
      cancelled = true
      audioEl.cancelVideoFrameCallback(cbId)
    }
  }, [audioEl, hasVideo, detectedFps, onFrameRateDetected])

  useEffect(() => {
    const container = waveformRef.current
    if (!audioEl || !container || !duration) return

    const controller = new AbortController()

    const renderPeaks = (peaks: Float32Array, dur: number) => {
      if (controller.signal.aborted) return
      wavesurferRef.current?.destroy()

      wavesurferRef.current = WaveSurfer.create({
        container,
        // peaks are computed from audio-peaks.ts, not from the media element
        // media: audioEl,
        peaks: [peaks],
        duration: dur,
        interact: false,
        cursorWidth: 0,
        height: 40,
        waveColor: 'rgba(128, 128, 128, 0.3)',
        progressColor: 'rgba(128, 128, 128, 0.5)',
        normalize: false,
        barWidth: 2,
        barGap: 1,
        barRadius: 1,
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
  }, [audioEl, src, duration, mediaFile])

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
    const step = 1 / effectiveFps
    const newTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + direction * step))
    el.currentTime = newTime
    setCurrentTime(newTime)
  }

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
    const el = elRef.current
    if (!el) return
    const parsed = parseTimeInput(timeInputValue)
    if (parsed === null) return
    const clamped = Math.max(0, Math.min(el.duration || 0, parsed))
    if (!el.paused) el.pause()
    el.currentTime = clamped
    setCurrentTime(clamped)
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
    const el = elRef.current
    if (!el) return
    const frame = Number.parseInt(frameInputValue, 10)
    if (Number.isNaN(frame)) return
    const maxFrame = Math.floor((el.duration || 0) * effectiveFps)
    const clamped = Math.max(0, Math.min(maxFrame, frame))
    const newTime = clamped / effectiveFps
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

  const handleWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault()
      const el = elRef.current
      if (!el) return
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (delta === 0) return
      const absDelta = Math.abs(delta)
      const frameStep = 1 / effectiveFps
      const seconds = absDelta < 10 ? frameStep : (absDelta / 100) * 1
      const newTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + (delta > 0 ? -seconds : seconds)))
      el.currentTime = newTime
      setCurrentTime(newTime)
    },
    [effectiveFps]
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
  const currentFrame = Math.floor(currentTime * effectiveFps)
  const totalFrames = Math.floor(duration * effectiveFps)

  const audioPlayerControls = (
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
          {/* <div className='absolute inset-y-0 left-0 bg-ac/80' style={{ width: `${progress * 100}%` }} /> */}

          <div ref={waveformRef} className='pointer-events-none absolute inset-0' />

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
            / {totalFrames}f
          </span>
        )}
      </div>
    </div>
  )

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {/* biome-ignore lint/a11y/useMediaCaption: captions are handled externally by the consumer */}
      <video
        ref={handleRef}
        src={src}
        preload={preload}
        playsInline
        className={hasVideo ? 'w-full self-center rounded-md object-contain' : 'hidden'}
        onClick={togglePlay}
      />
      {controlsPortal ? createPortal(audioPlayerControls, controlsPortal) : audioPlayerControls}
    </div>
  )
}
