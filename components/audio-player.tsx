'use client'

import { IconLoader2, IconPlayerPauseFilled, IconPlayerPlayFilled } from '@tabler/icons-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { cn } from '@/lib/cn'
import { formatTime } from '@/lib/time'

type ClipRange = {
  id: string
  startSec: number
  endSec: number
}

const CLIP_OVERLAY_COLORS = [
  'bg-sky-500/30',
  'bg-green-500/30',
  'bg-amber-500/30',
  'bg-purple-500/30',
  'bg-rose-500/30',
  'bg-teal-500/30',
  'bg-indigo-500/30',
  'bg-orange-500/30',
]

type AudioPlayerProps = {
  src: string
  preload?: 'none' | 'metadata' | 'auto'
  /** Callback ref to access the underlying media element */
  audioRef?: (el: HTMLMediaElement | null) => void
  className?: string
  clips?: ClipRange[]
}

export function AudioPlayer({ src, preload = 'metadata', audioRef, className, clips }: AudioPlayerProps) {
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

  const seekFromPointer = (e: React.PointerEvent) => {
    const bar = barRef.current
    const el = elRef.current
    if (!bar || !el || !duration) return
    const rect = bar.getBoundingClientRect()
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const time = fraction * duration
    el.currentTime = time
    setCurrentTime(time)
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return
    draggingRef.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    seekFromPointer(e)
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

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {/* biome-ignore lint/a11y/useMediaCaption: captions are handled externally by the consumer */}
      <video
        ref={handleRef}
        src={src}
        preload={preload}
        playsInline
        className={hasVideo ? 'max-h-96 w-full self-center rounded-md object-contain' : 'hidden'}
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
          <div className='relative h-6 w-full overflow-hidden bg-fg/10'>
            <div className='absolute inset-y-0 left-0 bg-fg/20' style={{ width: `${bufferProgress * 100}%` }} />
            {/* <div className='absolute inset-y-0 left-0 bg-ac/80' style={{ width: `${progress * 100}%` }} /> */}

            {/* Clip ranges */}
            {duration > 0 &&
              clips?.map((clip, idx) => {
                const left = Math.max(0, (clip.startSec / duration) * 100)
                const right = Math.min(100, (clip.endSec / duration) * 100)
                const width = right - left
                if (width <= 0) return null
                return (
                  <div
                    key={clip.id}
                    className={cn('absolute inset-y-0', CLIP_OVERLAY_COLORS[idx % CLIP_OVERLAY_COLORS.length])}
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

        <div data-slot='audio-player-controls' className='flex items-center justify-center gap-2'>
          <span className='shrink-0 font-mono text-fg/60 text-xs tabular-nums'>{formatTime(currentTime)}</span>

          <button
            type='button'
            onClick={togglePlay}
            className='focus-ring flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-fg hover:text-ac'
          >
            {buffering ? (
              <IconLoader2 className='size-4 animate-spin' />
            ) : playing ? (
              <IconPlayerPauseFilled className='size-4' />
            ) : (
              <IconPlayerPlayFilled className='size-4' />
            )}
          </button>

          <span className='shrink-0 font-mono text-fg/60 text-xs tabular-nums'>{formatTime(duration)}</span>
        </div>
      </div>
    </div>
  )
}
