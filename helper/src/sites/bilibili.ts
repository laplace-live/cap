/**
 * Bilibili VOD player adapter.
 *
 * The Bilibili VOD player has no public postMessage API of its own, but
 * it does attach its full controller to `window.player` (set by the
 * page's `nano.createPlayer(config)` bootstrap). Since the userscript
 * runs in the same origin as the iframe we have direct access to that
 * controller and can translate parent-frame messages into method calls
 * on it.
 */

import type { Bridge, SiteAdapter } from '../lib/types'

import { pageWindow } from '../lib/pageWindow'
import { SITE_MANIFESTS } from './manifests'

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

let cachedPlayer: PlayerLike | null = null
let playerReadyPromise: Promise<PlayerLike> | null = null

/**
 * Resolve once `window.player` (the Bilibili nano-player controller)
 * exposes the methods we need. Polls every 100 ms until the timeout.
 * Result is memoized so each command can `await waitForPlayer()`
 * without reintroducing the polling cost.
 */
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

/**
 * Hide the Bilibili player's social/promo overlays so the editor's
 * video panel shows the actual frame content unobstructed. The
 * selectors target stable substrings of the player's class names —
 * Bilibili hashes the outer prefix (`bpx-player-…`) but keeps these
 * suffixes intact across releases (verified against the
 * `embedded-helper` chunk's string table).
 *
 * What gets hidden:
 *   - `relation-*`     pause/end recommendation grid (the four-thumbnail
 *                      panel that drops over the video on pause / end).
 *   - `top-buttons`    upper-right like / reply / share / more buttons.
 *   - `enter-button`   "进入哔哩哔哩，观看更高清" CTA in the centre.
 *   - `feedback-btn`   anonymous-feedback link in the player chrome.
 *   - `follow-*`       follow-author overlay near the avatar.
 *
 * Presentational only — the player's transport controls (play/pause,
 * timeline, volume, fullscreen) are not affected.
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
  // documentElement is always safe and is later moved into <head> by
  // the parser (no flicker either way because the sheet only hides
  // things).
  ;(pageWindow.document.head ?? pageWindow.document.documentElement).appendChild(style)
}

function registerCommands(bridge: Bridge): void {
  bridge.register('play', async (_data, reply) => {
    const player = await waitForPlayer()
    player.play()
    reply({ ok: true })
  })

  bridge.register('pause', async (_data, reply) => {
    const player = await waitForPlayer()
    player.pause()
    reply({ ok: true })
  })

  bridge.register('seek', async (data, reply) => {
    const time = Number(data.time)
    const pause = Boolean(data.pause ?? false)
    if (!Number.isFinite(time) || time < 0) {
      reply({ ok: false, error: 'invalid time' })
      return
    }
    const player = await waitForPlayer()
    try {
      await player.seek(time, pause)
    } catch (err) {
      reply({ ok: false, error: String(err) })
      return
    }
    reply({ ok: true })
  })

  bridge.register('getCurrentTime', async (_data, reply) => {
    const player = await waitForPlayer()
    reply({ ok: true, value: player.getCurrentTime() })
  })

  bridge.register('getDuration', async (_data, reply) => {
    const player = await waitForPlayer()
    reply({ ok: true, value: player.getDuration() })
  })

  bridge.register('setVolume', async (data, reply) => {
    const v = Number(data.value)
    const player = await waitForPlayer()
    if (!Number.isFinite(v) || !player.setVolume) {
      reply({ ok: false, error: 'invalid value or unsupported' })
      return
    }
    player.setVolume(v)
    reply({ ok: true })
  })

  bridge.register('setMuted', async (data, reply) => {
    const player = await waitForPlayer()
    player.setMuted?.(Boolean(data.value))
    reply({ ok: true })
  })
}

const manifest = SITE_MANIFESTS.find(m => m.id === 'bilibili')
if (!manifest) {
  // Compile-time dev-mistake guard: keeps adapter and manifest in sync.
  throw new Error('bilibili manifest missing from SITE_MANIFESTS')
}

export const bilibiliAdapter: SiteAdapter = {
  id: manifest.id,
  matches: manifest.matches,
  async activate(bridge) {
    injectOverlayCss()
    registerCommands(bridge)
    try {
      await waitForPlayer()
      bridge.markReady()
    } catch (err) {
      bridge.log('failed to detect window.player', err)
    }
  },
}
