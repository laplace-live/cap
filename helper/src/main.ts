/**
 * LAPLACE Cap Helper userscript — runs inside the Bilibili player iframe and
 * exposes a postMessage bridge so the parent editor can drive playback.
 *
 * The Bilibili VOD player has no public postMessage API of its own, but it
 * does attach its full controller to `window.player` (set by the page's
 * `nano.createPlayer(config)` bootstrap). Since the userscript runs in the
 * same origin as the iframe, we have direct access to that controller and
 * can translate parent-frame messages into method calls on it.
 *
 * IMPORTANT: under Tampermonkey's default sandbox, the script's `window` is
 * a wrapper that does NOT see page globals like `window.player`. We have to
 * read/write the *actual* page window via `unsafeWindow`. The helper is
 * authored against `unsafeWindow` end-to-end so it works the same whether
 * Tampermonkey runs us in sandbox or page-context mode.
 *
 * Protocol: every message — both directions — has shape:
 *
 *   { ns: 'laplace-cap', type: '<command>', id?: number, ...args }
 *
 * Replies use `type: '<command>:reply'` and echo the original `id` so the
 * parent can correlate concurrent requests.
 */

import { GM_info, unsafeWindow } from '$'

const NS = 'laplace-cap'
// Sourced from the userscript's own `// @version` header (which vite-plugin-
// monkey generates from helper/package.json). `GM_info` is implicitly
// available under `@grant none`, but importing it from `$` lets
// vite-plugin-monkey track the dependency and add the matching `@grant`.
const VERSION = GM_info.script.version

// `unsafeWindow` is the host page's actual `window` object (the one where
// `nano.createPlayer(...)` assigns `window.player`). vite-plugin-monkey will
// auto-add `// @grant unsafeWindow` because this symbol is imported.
const pageWindow = unsafeWindow as Window & typeof globalThis

// Origins the helper will accept commands from. Locked down on purpose so a
// random page that happens to embed the same Bilibili player can't poke at
// the user's account or trigger unexpected playback.
const ALLOWED_ORIGINS = new Set<string>([
  'http://localhost:3000',
  'http://localhost:5001',
  'http://localhost:5173',
  'https://cap.laplace.live',
])

type PlayerLike = {
  play: () => void
  pause: () => void
  seek: (time: number, pause?: boolean) => Promise<unknown> | undefined
  getCurrentTime: (useFake?: boolean) => number
  getDuration: (useFake?: boolean) => number
  setVolume?: (value: number, ...rest: unknown[]) => void
  setMuted?: (value: boolean, ...rest: unknown[]) => void
  on?: (event: string, cb: (...args: unknown[]) => void) => void
  off?: (event: string, cb: (...args: unknown[]) => void) => void
}

declare global {
  interface Window {
    player?: PlayerLike
  }
}

const log = (...args: unknown[]) => {
  console.log('%c[laplace-cap-helper]', 'color:#10b981;font-weight:bold', ...args)
}

let cachedPlayer: PlayerLike | null = null
let playerReadyPromise: Promise<PlayerLike> | null = null

function waitForPlayer(timeoutMs = 30_000): Promise<PlayerLike> {
  if (cachedPlayer) return Promise.resolve(cachedPlayer)
  if (playerReadyPromise) return playerReadyPromise
  playerReadyPromise = new Promise<PlayerLike>((resolve, reject) => {
    const start = Date.now()
    const tick = () => {
      const p = pageWindow.player
      if (p && typeof p.play === 'function' && typeof p.pause === 'function') {
        cachedPlayer = p
        resolve(p)
        return
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`window.player did not appear within ${timeoutMs}ms`))
        return
      }
      setTimeout(tick, 100)
    }
    tick()
  })
  return playerReadyPromise
}

type Reply = (extra: Record<string, unknown>) => void

function send(target: Window, origin: string, payload: Record<string, unknown>) {
  try {
    target.postMessage({ ns: NS, ...payload }, origin)
  } catch (err) {
    log('postMessage failed', err)
  }
}

async function dispatch(type: string, data: Record<string, unknown>, reply: Reply): Promise<void> {
  // `ping` is the only command that does not require the player to be ready —
  // we want the parent to be able to detect the helper as soon as it loads.
  if (type === 'ping') {
    reply({ ok: true, version: VERSION, ready: !!cachedPlayer })
    return
  }

  const player = await waitForPlayer()
  switch (type) {
    case 'play':
      player.play()
      reply({ ok: true })
      return
    case 'pause':
      player.pause()
      reply({ ok: true })
      return
    case 'seek': {
      const time = Number(data.time)
      const pause = Boolean(data.pause ?? false)
      if (!Number.isFinite(time) || time < 0) {
        reply({ ok: false, error: 'invalid time' })
        return
      }
      try {
        await player.seek(time, pause)
      } catch (err) {
        reply({ ok: false, error: String(err) })
        return
      }
      reply({ ok: true })
      return
    }
    case 'getCurrentTime':
      reply({ ok: true, value: player.getCurrentTime() })
      return
    case 'getDuration':
      reply({ ok: true, value: player.getDuration() })
      return
    case 'setVolume': {
      const v = Number(data.value)
      if (!Number.isFinite(v) || !player.setVolume) {
        reply({ ok: false, error: 'invalid value or unsupported' })
        return
      }
      player.setVolume(v)
      reply({ ok: true })
      return
    }
    case 'setMuted':
      player.setMuted?.(Boolean(data.value))
      reply({ ok: true })
      return
    default:
      reply({ ok: false, error: `unknown type: ${type}` })
      return
  }
}

function onMessage(e: MessageEvent) {
  const data = e.data as Record<string, unknown> | null | undefined
  if (!data || typeof data !== 'object' || (data as { ns?: unknown }).ns !== NS) return
  if (!ALLOWED_ORIGINS.has(e.origin)) {
    log('rejected message from origin', e.origin)
    return
  }
  const type = String((data as { type?: unknown }).type ?? '')
  const id = (data as { id?: unknown }).id
  const reply: Reply = extra => {
    if (e.source) {
      send(e.source as Window, e.origin, { type: `${type}:reply`, id, ...extra })
    }
  }
  dispatch(type, data, reply).catch(err => {
    reply({ ok: false, error: String(err) })
  })
}

function announceReady(): void {
  if (pageWindow.parent && pageWindow.parent !== pageWindow) {
    // We don't know the parent's origin from cross-origin context, so use '*'.
    // The payload is namespaced + carries no secrets, so this is safe.
    send(pageWindow.parent, '*', { type: 'ready', version: VERSION })
  }
}

/**
 * Hide the Bilibili player's social/promo overlays so the editor's video
 * panel shows the actual frame content unobstructed. The selectors target
 * stable substrings of the player's class names — Bilibili hashes the
 * outer prefix (`bpx-player-…`) but keeps these suffixes intact across
 * releases (verified against the `embedded-helper` chunk's string table).
 *
 * What gets hidden:
 *   - `relation-*`     pause/end recommendation grid (the four-thumbnail
 *                      panel that drops over the video on pause / end).
 *   - `top-buttons`    upper-right like / reply / share / more buttons.
 *   - `enter-button`   "进入哔哩哔哩，观看更高清" CTA in the centre.
 *   - `feedback-btn`   anonymous-feedback link in the player chrome.
 *   - `follow-*`       follow-author overlay near the avatar.
 *
 * This is presentational only — the player's transport controls
 * (play/pause, timeline, volume, fullscreen) are not affected.
 */
function injectOverlayCss(): void {
  const css = `
    /* LAPLACE Cap Helper — hide social/promo overlays for editor use */
    [class*="-relation-wrap"],
    [class*="-relation-context"],
    [class*="-relation-button"],
    [class*="-top-buttons"],
    [class*="-top-button-menu"],
    [class*="-enter-button"],
    [class*="-follow-face"],
    [class*="-follow-name"],
    [class*="-follow-text"],
    [class*="-follow-icon"],
    [class*="-follow-button"],
    [class*="feedback-btn"] {
      display: none !important;
    }
  `
  const style = pageWindow.document.createElement('style')
  style.dataset.laplaceCapHelper = 'overlay-css'
  style.textContent = css
  // `document-start` fires before <head> exists; appending to
  // documentElement is always safe and is later moved into <head> by the
  // parser (no flicker either way because the sheet only hides things).
  ;(pageWindow.document.head ?? pageWindow.document.documentElement).appendChild(style)
}

function init(): void {
  log(`v${VERSION} loaded; URL = ${location.href}`)
  // Listen on the *page's* window so we receive postMessage events from the
  // parent frame regardless of Tampermonkey's sandbox / page-context mode.
  pageWindow.addEventListener('message', onMessage, false)
  injectOverlayCss()
  waitForPlayer()
    .then(() => {
      log('window.player ready, announcing to parent')
      announceReady()
    })
    .catch(err => {
      log('failed to detect window.player', err)
    })
}

init()
