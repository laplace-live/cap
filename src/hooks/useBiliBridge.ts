'use client'

/**
 * Drives a Bilibili player iframe via the LAPLACE Cap Helper userscript
 * (`helper/src/main.ts`). Returns a `MediaPlayerHandle` so consumers like
 * `MediaControls`, `ClipsManager`, `useTranscriptViewer`, and `KaraokeText`
 * can drive Bilibili playback identically to a local `<HTMLVideoElement>`.
 *
 * Protocol summary (see helper for the source of truth):
 *
 *   parent → iframe   { ns: 'laplace-cap', type: '<cmd>', id, ...args }
 *   iframe → parent   { ns: 'laplace-cap', type: '<cmd>:reply', id, ok, value?, error? }
 *   iframe → parent   { ns: 'laplace-cap', type: 'ready', version }   (proactive)
 *
 * The handshake fires automatically on iframe `onLoad`; if no `ping:reply`
 * arrives within ~5 s we fall into the `missing` state and surface the
 * install prompt at the call site.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { MediaPlayerHandle } from '@/hooks/useMediaPlayer'

const NS = 'laplace-cap'

/** Origin the helper userscript is hosted under (cross-origin postMessage). */
const HELPER_ORIGIN = 'https://player.bilibili.com'

/** Default cadence at which we re-poll `currentTime` while the player is playing. */
const POLL_INTERVAL_MS = 100

/** Max time we wait between sending the first ping and giving up. */
const HANDSHAKE_TIMEOUT_MS = 5000

export type BridgeStatus = 'idle' | 'pinging' | 'detected' | 'missing'

export type UseBiliBridgeResult = MediaPlayerHandle & {
  /** Helper detection state machine. */
  bridgeStatus: BridgeStatus
  /** Helper userscript version reported by `ping:reply` / `ready`. */
  helperVersion: string | null
  /** True once the helper reports `window.player` is up. */
  playerReady: boolean
}

type ReplyPayload = { ok: boolean; value?: unknown; error?: string }

type PendingResolver = {
  resolve: (payload: ReplyPayload) => void
  timer: ReturnType<typeof setTimeout>
}

/**
 * Builds a `MediaPlayerHandle` over the LAPLACE Cap Helper postMessage bridge.
 *
 * Pass `null` while no Bilibili source is loaded; the hook still returns a
 * valid handle but with the iframe ref disconnected. Once a source is loaded,
 * mount an `<iframe>` in the DOM and forward its element to `handleRef`.
 */
export function useBiliBridge(enabled: boolean): UseBiliBridgeResult {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  // The last *non-null* iframe element we handshake'd with. Used to ignore
  // null-flicker in inline ref callbacks (see `handleRef` for context).
  const lastBoundIframeRef = useRef<HTMLIFrameElement | null>(null)
  const requestIdRef = useRef(0)
  const pendingRef = useRef<Map<number, PendingResolver>>(new Map())
  const pingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>('idle')
  const [helperVersion, setHelperVersion] = useState<string | null>(null)
  const [playerReady, setPlayerReady] = useState(false)

  // Player state mirrored from the bridge.
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  const playingRef = useRef(playing)
  useEffect(() => {
    playingRef.current = playing
  }, [playing])

  // --- Low-level postMessage primitives ---

  const send = useCallback((payload: Record<string, unknown>): number | null => {
    const win = iframeRef.current?.contentWindow
    if (!win) return null
    const id = ++requestIdRef.current
    try {
      win.postMessage({ ns: NS, id, ...payload }, '*')
    } catch {
      return null
    }
    return id
  }, [])

  const request = useCallback(
    (type: string, args: Record<string, unknown> = {}, timeoutMs = 3000): Promise<ReplyPayload> => {
      const id = send({ type, ...args })
      if (id == null) {
        return Promise.resolve({ ok: false, error: 'iframe not available' })
      }
      return new Promise<ReplyPayload>(resolve => {
        const timer = setTimeout(() => {
          pendingRef.current.delete(id)
          resolve({ ok: false, error: `timeout waiting for ${type}:reply` })
        }, timeoutMs)
        pendingRef.current.set(id, { resolve, timer })
      })
    },
    [send]
  )

  // --- Inbound message handler ---

  useEffect(() => {
    if (!enabled) return
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== HELPER_ORIGIN) return
      const data = e.data as { ns?: unknown; type?: unknown; id?: unknown; version?: unknown } | null | undefined
      if (!data || typeof data !== 'object' || data.ns !== NS) return

      const type = String(data.type ?? '')

      // Correlated reply path — resolve any outstanding request promise.
      if (type.endsWith(':reply') && typeof data.id === 'number') {
        const pending = pendingRef.current.get(data.id)
        if (pending) {
          clearTimeout(pending.timer)
          pendingRef.current.delete(data.id)
          const payload = data as ReplyPayload & { type: string; id: number }
          pending.resolve({ ok: !!payload.ok, value: payload.value, error: payload.error })
        }
      }

      // Bridge state events — ping replies and proactive `ready`.
      if (type === 'ping:reply') {
        if (pingTimeoutRef.current) {
          clearTimeout(pingTimeoutRef.current)
          pingTimeoutRef.current = null
        }
        const ready = (data as { ready?: unknown }).ready === true
        setBridgeStatus('detected')
        setHelperVersion(typeof data.version === 'string' ? data.version : null)
        setPlayerReady(ready)
      } else if (type === 'ready') {
        if (pingTimeoutRef.current) {
          clearTimeout(pingTimeoutRef.current)
          pingTimeoutRef.current = null
        }
        setBridgeStatus('detected')
        setHelperVersion(typeof data.version === 'string' ? data.version : null)
        setPlayerReady(true)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [enabled])

  // --- Reset bridge state when disabled (no source) ---

  useEffect(() => {
    if (enabled) return
    setBridgeStatus('idle')
    setHelperVersion(null)
    setPlayerReady(false)
    setPlaying(false)
    setCurrentTime(0)
    setDuration(0)
    lastBoundIframeRef.current = null
    if (pingTimeoutRef.current) {
      clearTimeout(pingTimeoutRef.current)
      pingTimeoutRef.current = null
    }
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current)
      pollIntervalRef.current = null
    }
    // Resolve any outstanding requests as failed so awaiting callers don't hang.
    for (const [id, { timer, resolve }] of pendingRef.current) {
      clearTimeout(timer)
      resolve({ ok: false, error: 'bridge disabled' })
      pendingRef.current.delete(id)
    }
  }, [enabled])

  // --- Drop in-flight requests on unmount ---

  useEffect(() => {
    // Snapshot the Map identity at mount so the cleanup closes over a stable
    // reference (lint: react-hooks/exhaustive-deps). Mutations made during
    // the hook's lifetime are still visible because we mutate the same Map
    // in place. The two timer refs intentionally stay live-read in cleanup
    // so we clear whatever ID is currently armed at unmount, not whatever
    // was armed at mount.
    const pending = pendingRef.current
    const pingTimeout = pingTimeoutRef
    const pollInterval = pollIntervalRef
    return () => {
      for (const [, { timer }] of pending) clearTimeout(timer)
      pending.clear()
      if (pingTimeout.current) clearTimeout(pingTimeout.current)
      if (pollInterval.current) clearInterval(pollInterval.current)
    }
  }, [])

  // --- Poll currentTime / duration once the player is ready ---
  //
  // `getDuration` can return `null` for the first few seconds after `ready`
  // (the Bilibili player needs a beat after `window.player` shows up before
  // its `mediaStore.video.duration` is populated). We re-poll it on every
  // tick until we get a finite, positive number, then stop — keeping the
  // steady-state cost down to one `getCurrentTime` round-trip per interval.
  useEffect(() => {
    if (!enabled || !playerReady) return

    let cancelled = false
    let durationKnown = false

    const tick = async () => {
      const requests: Promise<unknown>[] = [
        request('getCurrentTime', {}).then(reply => {
          if (cancelled) return
          if (reply.ok && typeof reply.value === 'number' && Number.isFinite(reply.value)) {
            setCurrentTime(reply.value)
          }
        }),
      ]
      if (!durationKnown) {
        requests.push(
          request('getDuration', {}).then(reply => {
            if (cancelled) return
            if (reply.ok && typeof reply.value === 'number' && Number.isFinite(reply.value) && reply.value > 0) {
              durationKnown = true
              setDuration(reply.value)
            }
          })
        )
      }
      await Promise.all(requests)
    }
    void tick()
    pollIntervalRef.current = setInterval(tick, POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current)
        pollIntervalRef.current = null
      }
    }
  }, [enabled, playerReady, request])

  // --- Iframe ref + handshake ---

  const handleRef = useCallback((el: HTMLVideoElement | HTMLIFrameElement | null) => {
    const iframe = el && el instanceof HTMLIFrameElement ? el : null
    iframeRef.current = iframe

    // Inline ref callbacks (`ref={el => ...}`) are recreated each render,
    // so React invokes them with `null → element` on every parent
    // re-render even when the underlying DOM element didn't change. We use
    // `lastBoundIframeRef` to detect "we already handshaked with this
    // iframe" and avoid stomping the bridge state on each re-render.
    if (iframe === lastBoundIframeRef.current) return

    // Null call (the React null-flicker phase). Keep the previously-
    // handshaked iframe remembered so the follow-up call with the same
    // element early-returns above.
    if (!iframe) return

    // Genuinely a new iframe — reset bridge state and arm the handshake.
    lastBoundIframeRef.current = iframe
    setBridgeStatus('pinging')
    setPlayerReady(false)
    setHelperVersion(null)
    setPlaying(false)
    setCurrentTime(0)
    setDuration(0)
    requestIdRef.current = 0
    // Drop any stale pending requests bound to a previous iframe.
    for (const [, { timer, resolve }] of pendingRef.current) {
      clearTimeout(timer)
      resolve({ ok: false, error: 'iframe replaced' })
    }
    pendingRef.current.clear()

    const sendPing = () => {
      const id = ++requestIdRef.current
      try {
        iframe.contentWindow?.postMessage({ ns: NS, type: 'ping', id }, '*')
      } catch {
        // ignore; the timeout will surface the missing state
      }
    }

    // The userscript runs at `document-start`, so its message listener is
    // already up by the time `onload` fires. We still send a few retry pings
    // on a short cadence in case the helper is in the middle of binding.
    const onLoad = () => {
      sendPing()
      const r1 = setTimeout(sendPing, 1000)
      const r2 = setTimeout(sendPing, 2500)
      if (pingTimeoutRef.current) clearTimeout(pingTimeoutRef.current)
      pingTimeoutRef.current = setTimeout(() => {
        // Only flip to `missing` if no `detected` came in by now.
        setBridgeStatus(prev => (prev === 'pinging' ? 'missing' : prev))
      }, HANDSHAKE_TIMEOUT_MS)
      // Stash retries so `iframe.onload` re-fires (re-mount) cancels them.
      iframe.dataset.laplaceCapPingRetries = `${r1};${r2}`
      const cleanup = () => {
        clearTimeout(r1)
        clearTimeout(r2)
      }
      iframe.addEventListener('error', cleanup, { once: true })
    }
    iframe.addEventListener('load', onLoad)
    // Edge case: src already loaded synchronously (cached). Run once.
    if (iframe.contentDocument?.readyState === 'complete') {
      onLoad()
    }
  }, [])

  // --- Commands ---

  const togglePlay = useCallback(() => {
    if (!playerReady) return
    if (playingRef.current) {
      setPlaying(false)
      void request('pause', {})
    } else {
      setPlaying(true)
      void request('play', {})
    }
  }, [playerReady, request])

  const seekTo = useCallback(
    (time: number, opts?: { pause?: boolean }) => {
      if (!playerReady) return
      const clamped = Math.max(0, time)
      setCurrentTime(clamped)
      if (opts?.pause) setPlaying(false)
      void request('seek', { time: clamped, pause: !!opts?.pause })
    },
    [playerReady, request]
  )

  const seekBySeconds = useCallback(
    (seconds: number) => {
      if (!playerReady) return
      const next = Math.max(0, Math.min(duration || Number.POSITIVE_INFINITY, currentTime + seconds))
      seekTo(next)
    },
    [playerReady, currentTime, duration, seekTo]
  )

  // Frame stepping isn't reachable through the bridge (no
  // `requestVideoFrameCallback` from the parent frame). The interface still
  // requires the method, so we expose a no-op; the editor disables the
  // associated UI for Bilibili sources and shows an explanatory tooltip.
  const stepFrame = useCallback(() => {}, [])
  const startDrag = useCallback(() => {}, [])
  const endDrag = useCallback(() => {}, [])

  return useMemo<UseBiliBridgeResult>(
    () => ({
      handleRef,
      mediaEl: null,
      playing,
      buffering: false,
      currentTime,
      duration,
      buffered: 0,
      // We *do* render a video, but it's inside an iframe — the editor uses
      // `hasVideo` to decide whether to show frame counters in `MediaControls`.
      // Bilibili sources have no FPS / frame counter support, so report false
      // here to keep the UI clean.
      hasVideo: false,
      detectedFps: null,
      rawFps: null,
      effectiveFps: 30,
      togglePlay,
      stepFrame,
      seekTo,
      seekBySeconds,
      startDrag,
      endDrag,
      bridgeStatus,
      helperVersion,
      playerReady,
    }),
    [
      handleRef,
      playing,
      currentTime,
      duration,
      togglePlay,
      stepFrame,
      seekTo,
      seekBySeconds,
      startDrag,
      endDrag,
      bridgeStatus,
      helperVersion,
      playerReady,
    ]
  )
}
