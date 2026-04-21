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

/**
 * Subtitle metadata as returned by the helper's `listSubtitles` command.
 * Mirrors `BiliSubtitleMeta` in `helper/src/sites/bilibili.ts` — keep
 * the two in sync.
 *
 * - `lan`        BCP-47-ish code, prefixed with `ai-` for AI-generated.
 * - `lanDoc`     Localised display name (`中文`, `English`, …).
 * - `aiType`     0 = AI-generated, non-zero = something else.
 * - `aiStatus`   2 = ready, anything else = pending / failed.
 * - `url`        Pre-signed `aisubtitle.hdslb.com` URL with auth_key.
 */
export type BiliSubtitleMeta = {
  id: string
  lan: string
  lanDoc: string
  url: string
  type: number
  aiType: number
  aiStatus: number
  isLocked: boolean
}

/** Manifest echoed back by `listSubtitles` so the parent can key by `cid`. */
export type BiliSubtitleManifest = {
  bvid: string | null
  aid: string | null
  cid: string | null
  page: number | null
}

export type BiliSubtitleListing = {
  manifest: BiliSubtitleManifest
  subtitles: BiliSubtitleMeta[]
}

/**
 * Raw subtitle JSON shape fetched from `aisubtitle.hdslb.com`. Matches the
 * `BilibiliSubtitleJson` type in `src/lib/bilibili-subtitle.ts`.
 */
export type BiliSubtitleBody = {
  body: Array<{ from: number; to: number; sid?: number; content: string; location?: number }>
  font_size?: number
  font_color?: string
  background_alpha?: number
  background_color?: string
  Stroke?: string
  type?: string
  lang?: string
  version?: string
}

export type UseBiliBridgeResult = MediaPlayerHandle & {
  /** Helper detection state machine. */
  bridgeStatus: BridgeStatus
  /** Helper userscript version reported by `ping:reply` / `ready`. */
  helperVersion: string | null
  /** True once the helper reports `window.player` is up. */
  playerReady: boolean
  /**
   * Ask the helper for the subtitle list of the currently loaded video.
   * Resolves to `null` when the helper rejects or the bridge is offline
   * (e.g. older helper without the command). Errors are surfaced to the
   * console rather than thrown so callers can use `.then(list => …)`.
   */
  listSubtitles: () => Promise<BiliSubtitleListing | null>
  /**
   * Ask the helper to fetch a specific subtitle URL (returned by
   * `listSubtitles`) and parse the JSON. Resolves to `null` on failure.
   */
  fetchSubtitle: (url: string) => Promise<BiliSubtitleBody | null>
}

type ReplyPayload = { ok: boolean; value?: unknown; error?: string }

type PendingResolver = {
  resolve: (payload: ReplyPayload) => void
  timer: ReturnType<typeof setTimeout>
  /**
   * Most recent `unknown type: …` reply seen so far. When two helpers
   * co-reside (e.g. a stale dev install alongside the production one),
   * the stale helper fires a synchronous `unknown type` rejection
   * *before* the real helper has finished its work. We can't tell yet
   * whether a better reply is still coming, so we stash this one as a
   * fallback and keep the caller's original timeout running. If the
   * real reply shows up first we use it; otherwise the original timer
   * surfaces `bestReply` when it fires.
   */
  bestReply?: ReplyPayload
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
          const pending = pendingRef.current.get(id)
          pendingRef.current.delete(id)
          // Hand back whatever we had collected so the caller still sees
          // a useful error string when both replies happened to fail.
          resolve(pending?.bestReply ?? { ok: false, error: `timeout waiting for ${type}:reply` })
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
      //
      // Multi-helper races: when a stale co-resident helper (e.g. a dev
      // install alongside the production userscript) doesn't recognise a
      // command, it replies `unknown type: …` *before* the helper that
      // does. We don't want that opportunistic failure to short-circuit
      // the eventual real reply, but we also can't cap the wait with a
      // fixed grace window — commands like `listSubtitles` intentionally
      // have long timeouts (12 s) to cover Bilibili's flaky API retries
      // and would routinely produce a real reply *after* any short grace
      // had already fired. Instead: keep the caller's original timeout
      // running and stash the stale error as `bestReply`. Whichever of
      // (a) a better reply, (b) a real non-`unknown-type` failure, or
      // (c) the original timeout wins, resolves the promise — the
      // timeout path surfaces `bestReply` so the caller sees a useful
      // error string rather than an opaque timeout.
      //
      // IMPORTANT: `ping:reply` is also correlated by `id`, but
      // `sendPing()` deliberately bypasses `request()` to avoid armoring
      // the handshake with its own timer — so `ping:reply` lookups here
      // always miss `pendingRef` and must fall through to the dedicated
      // `ping:reply` handler below. Hence no `return`s inside this block
      // (an earlier refactor had an `if (!pending) return` that silently
      // swallowed every ping reply and left the bridge stuck in
      // `pinging` until the helper's proactive `ready` notification or
      // the handshake timeout fired).
      if (type.endsWith(':reply') && typeof data.id === 'number') {
        const pending = pendingRef.current.get(data.id)
        if (pending) {
          const payload = data as ReplyPayload & { type: string; id: number }
          const reply: ReplyPayload = { ok: !!payload.ok, value: payload.value, error: payload.error }

          if (reply.ok) {
            // Success wins immediately.
            clearTimeout(pending.timer)
            pendingRef.current.delete(data.id)
            pending.resolve(reply)
          } else if ((reply.error ?? '').startsWith('unknown type:')) {
            // Stale helper talking. Stash as fallback and keep waiting
            // on the caller's original timer.
            pending.bestReply = reply
          } else {
            // Authoritative failure (validation error, runtime error,
            // etc.) from the real helper. Resolve now — no point paying
            // the timeout cost on a definite error.
            clearTimeout(pending.timer)
            pendingRef.current.delete(data.id)
            pending.resolve(reply)
          }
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

  // Subtitles round-trip through the iframe because `aisubtitle.hdslb.com`
  // doesn't send CORS headers — only the player.bilibili.com origin can
  // read them. The helper's `listSubtitles` / `fetchSubtitle` commands do
  // that for us. The list timeout is generous (12 s) because the helper
  // may need to wait for `getManifest().cid` to populate after the player
  // first appears; the body call is shorter (8 s) since the URL is
  // already known.
  const listSubtitles = useCallback(async (): Promise<BiliSubtitleListing | null> => {
    if (!playerReady) return null
    const reply = await request('listSubtitles', {}, 12_000)
    if (!reply.ok) {
      if (reply.error) console.warn('[bili-bridge] listSubtitles failed:', reply.error)
      return null
    }
    return (reply.value as BiliSubtitleListing | undefined) ?? null
  }, [playerReady, request])

  const fetchSubtitle = useCallback(
    async (url: string): Promise<BiliSubtitleBody | null> => {
      if (!playerReady) return null
      if (!url) return null
      const reply = await request('fetchSubtitle', { url }, 8000)
      if (!reply.ok) {
        if (reply.error) console.warn('[bili-bridge] fetchSubtitle failed:', reply.error)
        return null
      }
      return (reply.value as BiliSubtitleBody | undefined) ?? null
    },
    [playerReady, request]
  )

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
      listSubtitles,
      fetchSubtitle,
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
      listSubtitles,
      fetchSubtitle,
    ]
  )
}
