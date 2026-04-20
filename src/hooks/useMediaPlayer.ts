'use client'

/**
 * Core media playback state management hook.
 * Owns the media element ref, playback state, RAF sync loop,
 * frame rate detection, and seeking/stepping commands.
 * Used by MediaControls for the transport UI and by consumers
 * for playback status.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

export type UseMediaPlayerOptions = {
  /** Callback fired when the video framerate is detected during playback. */
  onFrameRateDetected?: (fps: number) => void
}

/**
 * Structural contract every playback driver in the app implements.
 * Lets `MediaControls`, `ClipsManager`, `useTranscriptViewer`, and
 * `KaraokeText` work interchangeably with `<video>`-backed playback
 * (`useMediaPlayer`) and remote-iframe playback (`useBiliBridge`).
 *
 * Notes for non-`<video>` implementations:
 * - `mediaEl` may be `null` (e.g. when driving a Bilibili iframe).
 * - `handleRef` is typed loosely so an iframe ref can satisfy it.
 * - `requestVideoFrameCallback`-derived state (`detectedFps`, `rawFps`)
 *   stays `null` when not available; consumers fall back to `effectiveFps = 30`.
 * - `buffered` may stay at `0` when the source doesn't expose buffer info.
 */
export interface MediaPlayerHandle {
  handleRef: (el: HTMLVideoElement | HTMLIFrameElement | null) => void
  mediaEl: HTMLVideoElement | null
  playing: boolean
  buffering: boolean
  currentTime: number
  duration: number
  buffered: number
  hasVideo: boolean
  detectedFps: number | null
  rawFps: number | null
  effectiveFps: number
  togglePlay: () => void
  stepFrame: (direction: -1 | 1) => void
  seekTo: (time: number, opts?: { pause?: boolean }) => void
  seekBySeconds: (seconds: number) => void
  startDrag: () => void
  endDrag: () => void
}

export function useMediaPlayer(options: UseMediaPlayerOptions = {}): MediaPlayerHandle {
  const { onFrameRateDetected } = options

  const elRef = useRef<HTMLVideoElement | null>(null)
  const [mediaEl, setMediaEl] = useState<HTMLVideoElement | null>(null)
  const [hasVideo, setHasVideo] = useState(false)

  const handleRef = useCallback((el: HTMLVideoElement | HTMLIFrameElement | null) => {
    // The handle's ref signature is loosened so an iframe-backed driver can
    // satisfy `MediaPlayerHandle`. The `<video>`-backed implementation only
    // ever receives video elements (or `null`) from React.
    const videoEl = el && el instanceof HTMLVideoElement ? el : null
    elRef.current = videoEl
    setMediaEl(videoEl)
  }, [])

  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const rafRef = useRef(0)
  const draggingRef = useRef(false)
  const [detectedFps, setDetectedFps] = useState<number | null>(null)
  const [rawFps, setRawFps] = useState<number | null>(null)
  const effectiveFps = detectedFps ?? 30

  useEffect(() => {
    if (!mediaEl) return

    const syncBuffer = () => {
      if (mediaEl.buffered.length > 0) {
        setBuffered(mediaEl.buffered.end(mediaEl.buffered.length - 1))
      }
    }

    const sync = () => {
      if (draggingRef.current) return
      setCurrentTime(mediaEl.currentTime)
      const dur = mediaEl.duration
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
    if (!mediaEl.paused) startLoop()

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
      const dur = mediaEl.duration
      if (Number.isFinite(dur)) setDuration(dur)
      setHasVideo(mediaEl.videoWidth > 0 && mediaEl.videoHeight > 0)
      setDetectedFps(null)
      setRawFps(null)
    }

    mediaEl.addEventListener('play', onPlay)
    mediaEl.addEventListener('playing', onPlaying)
    mediaEl.addEventListener('pause', onPause)
    mediaEl.addEventListener('ended', onEnded)
    mediaEl.addEventListener('waiting', onWaiting)
    mediaEl.addEventListener('durationchange', onMeta)
    mediaEl.addEventListener('loadedmetadata', onMeta)
    mediaEl.addEventListener('progress', syncBuffer)
    mediaEl.addEventListener('timeupdate', sync)
    return () => {
      stopLoop()
      mediaEl.removeEventListener('play', onPlay)
      mediaEl.removeEventListener('playing', onPlaying)
      mediaEl.removeEventListener('pause', onPause)
      mediaEl.removeEventListener('ended', onEnded)
      mediaEl.removeEventListener('waiting', onWaiting)
      mediaEl.removeEventListener('durationchange', onMeta)
      mediaEl.removeEventListener('loadedmetadata', onMeta)
      mediaEl.removeEventListener('progress', syncBuffer)
      mediaEl.removeEventListener('timeupdate', sync)
    }
  }, [mediaEl])

  useEffect(() => {
    if (!mediaEl || !hasVideo || detectedFps !== null) return
    if (typeof mediaEl.requestVideoFrameCallback !== 'function') return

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
        const common = [10, 12, 15, 20, 23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120]
        const snapped = common.reduce((prev, cur) => (Math.abs(cur - raw) < Math.abs(prev - raw) ? cur : prev))
        const rounded = Math.round(raw * 100) / 100
        const fps = Math.abs(snapped - raw) < 2 ? snapped : rounded
        setRawFps(rounded)
        setDetectedFps(fps)
        onFrameRateDetected?.(fps)
        return
      }

      cbId = mediaEl.requestVideoFrameCallback(sample)
    }

    cbId = mediaEl.requestVideoFrameCallback(sample)
    return () => {
      cancelled = true
      mediaEl.cancelVideoFrameCallback(cbId)
    }
  }, [mediaEl, hasVideo, detectedFps, onFrameRateDetected])

  const togglePlay = useCallback(() => {
    const el = elRef.current
    if (!el) return
    if (el.paused) el.play()
    else el.pause()
  }, [])

  const seekTo = useCallback((time: number, opts?: { pause?: boolean }) => {
    const el = elRef.current
    if (!el) return
    const clamped = Math.max(0, Math.min(el.duration || 0, time))
    if (opts?.pause && !el.paused) el.pause()
    el.currentTime = clamped
    setCurrentTime(clamped)
  }, [])

  const stepFrame = useCallback(
    (direction: -1 | 1) => {
      const el = elRef.current
      if (!el) return
      if (!el.paused) el.pause()
      const step = 1 / effectiveFps
      const newTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + direction * step))
      el.currentTime = newTime
      setCurrentTime(newTime)
    },
    [effectiveFps]
  )

  const seekBySeconds = useCallback((seconds: number) => {
    const el = elRef.current
    if (!el) return
    const newTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + seconds))
    el.currentTime = newTime
    setCurrentTime(newTime)
  }, [])

  const startDrag = useCallback(() => {
    draggingRef.current = true
  }, [])

  const endDrag = useCallback(() => {
    draggingRef.current = false
  }, [])

  return {
    handleRef,
    mediaEl,
    playing,
    buffering,
    currentTime,
    duration,
    buffered,
    hasVideo,
    detectedFps,
    rawFps,
    effectiveFps,
    togglePlay,
    stepFrame,
    seekTo,
    seekBySeconds,
    startDrag,
    endDrag,
  }
}
