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

/**
 * Subset of the manifest shape `window.player.getManifest()` exposes. We
 * only care about the identifiers we need to call the public subtitle
 * API (`/x/player/v2`).
 */
type PlayerManifest = {
  bvid?: string
  aid?: number | string
  cid?: number | string
  p?: number
}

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
  getManifest?: () => PlayerManifest | undefined
}

declare global {
  interface Window {
    player?: PlayerLike
  }
}

/**
 * Subtitle metadata as returned by `https://api.bilibili.com/x/player/v2`.
 * Both AI-generated and human-uploaded subtitles use the same shape.
 *
 * Notable fields:
 *   - `lan`        BCP-47-ish language code, prefixed with `ai-` for the
 *                  AI-generated track (e.g. `ai-zh`, `ai-en`).
 *   - `lan_doc`    Localised display name (e.g. `中文`, `English`).
 *   - `ai_type`    0 = AI-generated, non-zero = something else (rare).
 *   - `ai_status`  Generation pipeline status. `2` = ready; other values
 *                  mean still generating / failed / not eligible.
 *   - `subtitle_url` Pre-signed `aisubtitle.hdslb.com` URL with an
 *                  `auth_key` query string. Expires after a few hours, so
 *                  callers must fetch it shortly after listing.
 */
type BiliSubtitleApiEntry = {
  id?: number | string
  id_str?: string
  lan?: string
  lan_doc?: string
  is_lock?: boolean
  subtitle_url?: string
  type?: number
  ai_type?: number
  ai_status?: number
}

/**
 * Normalised subtitle metadata returned to the parent via the bridge.
 * Keeps key names camelCased for ergonomic React consumption.
 */
type BiliSubtitleMeta = {
  id: string
  lan: string
  lanDoc: string
  url: string
  type: number
  aiType: number
  aiStatus: number
  isLocked: boolean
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

/**
 * Resolve the current video's identifiers from `window.player.getManifest()`.
 * Falls back to URL-derived `bvid` (the `?bvid=` query param) when the
 * manifest isn't available yet, since the player calls `getManifest` only
 * after its initial request succeeds.
 */
function readManifest(player: PlayerLike): PlayerManifest {
  const m = player.getManifest?.() ?? {}
  if (!m.bvid) {
    const params = new URLSearchParams(pageWindow.location.search)
    const bvid = params.get('bvid')
    if (bvid) m.bvid = bvid
  }
  if (!m.aid) {
    const params = new URLSearchParams(pageWindow.location.search)
    const aid = params.get('aid')
    if (aid) m.aid = aid
  }
  return m
}

/**
 * `getManifest()` returns the right `bvid`/`aid` immediately, but `cid`
 * (the per-page chapter id we need to call `/x/player/v2`) is populated
 * only after the player's initial stream request completes — usually
 * 200–800 ms after `window.player` first appears. Poll on a short
 * interval until `cid` shows up; bail with the partial manifest after
 * `timeoutMs` so the caller still gets a useful error.
 */
async function waitForManifestCid(player: PlayerLike, timeoutMs = 8_000): Promise<PlayerManifest> {
  const start = Date.now()
  while (true) {
    const m = readManifest(player)
    if (m.cid != null) return m
    if (Date.now() - start > timeoutMs) return m
    await new Promise(r => setTimeout(r, 100))
  }
}

/**
 * Bilibili's `/x/player/v2` API has an annoying server-side bug where
 * AI `subtitle_url`s sometimes point at the wrong video's AI subtitle
 * JSON (a mix-up that seems to be triggered by a stale CDN cache layer).
 * Roughly 60–80% of responses for the same `bvid+cid` return the right
 * URL; the rest point at unrelated videos.
 *
 * AI URLs live at `/bfs/ai_subtitle/prod/${aid}${cid}<hash>` so we can
 * detect the swap by checking the filename prefix — and retry the API
 * call when it doesn't match. Manual (publisher-uploaded) tracks live
 * at `/bfs/subtitle/<hash>.json` and have no per-video identifier in
 * their filename, so this validation simply doesn't apply to them; we
 * accept any non-empty URL on that path.
 */
function subtitleUrlMatchesManifest(url: string, manifest: PlayerManifest): boolean {
  if (!manifest.aid || !manifest.cid) return true
  // Only AI subtitle filenames embed `${aid}${cid}`. Manual uploads
  // (`/bfs/subtitle/<hash>.json`) and any future path we don't know
  // about are accepted at face value.
  if (!url.includes('/bfs/ai_subtitle/')) return true
  const filename = url.split('/').pop()?.split('?')[0] ?? ''
  const expectedPrefix = `${manifest.aid}${manifest.cid}`
  return filename.startsWith(expectedPrefix)
}

async function fetchSubtitleListOnce(manifest: PlayerManifest): Promise<BiliSubtitleApiEntry[]> {
  const params = new URLSearchParams()
  if (manifest.bvid) params.set('bvid', manifest.bvid)
  else if (manifest.aid) params.set('aid', String(manifest.aid))
  else throw new Error('manifest bvid/aid not available')
  params.set('cid', String(manifest.cid))
  const url = `https://api.bilibili.com/x/player/v2?${params.toString()}`
  const res = await pageWindow.fetch(url, { credentials: 'include' })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`)
  const json = (await res.json()) as {
    code: number
    message?: string
    data?: { subtitle?: { subtitles?: BiliSubtitleApiEntry[] } }
  }
  if (json.code !== 0) throw new Error(json.message || `bilibili api code=${json.code}`)
  return json.data?.subtitle?.subtitles ?? []
}

/**
 * Decide whether a single API entry is "good" — meaning it has a URL,
 * that URL matches the requested `aid+cid`, and the AI track (if any)
 * has finished generating. Used as the retry-loop predicate: any entry
 * that's "bad" means the API gave us a flaky response and we should ask
 * again.
 *
 * What counts as "bad" (worth retrying):
 *   - `subtitle_url` is missing / empty string. Bilibili occasionally
 *     returns an entry with `ai_status: 2` but `subtitle_url: ""` for
 *     videos that *do* have AI subtitles ready. Subsequent calls for
 *     the same `cid` usually return the URL.
 *   - `subtitle_url` doesn't embed `${aid}${cid}` (the wrong-video bug
 *     described on `subtitleUrlMatchesManifest`).
 *
 * What does NOT count as bad:
 *   - AI track with `ai_status !== 2` (still generating). Retrying won't
 *     help — the subtitle isn't ready yet. We expose it to the parent
 *     anyway and the parent's filter decides what to surface.
 */
function isApiSubtitleEntryReady(s: BiliSubtitleApiEntry, manifest: PlayerManifest): boolean {
  const lan = s.lan ?? ''
  const isAi = (s.ai_type ?? 0) === 0 && lan.startsWith('ai-')
  if (isAi && s.ai_status !== 2) {
    // Still generating; not a flaky API, no point retrying.
    return true
  }
  if (typeof s.subtitle_url !== 'string' || s.subtitle_url.length === 0) {
    return false
  }
  return subtitleUrlMatchesManifest(s.subtitle_url, manifest)
}

function projectSubtitleList(list: BiliSubtitleApiEntry[]): BiliSubtitleMeta[] {
  return list
    .filter(s => typeof s.subtitle_url === 'string' && s.subtitle_url.length > 0)
    .map(s => ({
      id: s.id_str ?? String(s.id ?? ''),
      lan: s.lan ?? '',
      lanDoc: s.lan_doc ?? '',
      url: s.subtitle_url ?? '',
      type: typeof s.type === 'number' ? s.type : 0,
      aiType: typeof s.ai_type === 'number' ? s.ai_type : 0,
      aiStatus: typeof s.ai_status === 'number' ? s.ai_status : 0,
      isLocked: !!s.is_lock,
    }))
}

/**
 * Per-`cid` cache for the subtitle list. Bilibili's pre-signed
 * `subtitle_url`s carry an `auth_key` valid for hours, so once we've
 * resolved a good URL for a given video we can reuse it without paying
 * the retry cost again. Time-bounded at 30 min to keep auth_key staleness
 * comfortably under the documented expiry; cache size is bounded at 32
 * entries to keep this map from accreting forever as the user opens
 * different videos.
 */
type SubtitleListCacheEntry = { list: BiliSubtitleMeta[]; expiresAt: number }
const SUBTITLE_LIST_CACHE_TTL_MS = 30 * 60 * 1000
const SUBTITLE_LIST_CACHE_MAX = 32
const subtitleListCache = new Map<string, SubtitleListCacheEntry>()

function cacheKey(manifest: PlayerManifest): string {
  return `${manifest.aid ?? '?'}-${manifest.cid ?? '?'}`
}

function getCachedSubtitleList(manifest: PlayerManifest): BiliSubtitleMeta[] | null {
  const entry = subtitleListCache.get(cacheKey(manifest))
  if (!entry) return null
  if (entry.expiresAt < Date.now()) {
    subtitleListCache.delete(cacheKey(manifest))
    return null
  }
  return entry.list
}

function setCachedSubtitleList(manifest: PlayerManifest, list: BiliSubtitleMeta[]): void {
  // Naive LRU-ish: when full, drop the oldest entry by insertion order.
  if (subtitleListCache.size >= SUBTITLE_LIST_CACHE_MAX) {
    const oldestKey = subtitleListCache.keys().next().value
    if (oldestKey) subtitleListCache.delete(oldestKey)
  }
  subtitleListCache.set(cacheKey(manifest), { list, expiresAt: Date.now() + SUBTITLE_LIST_CACHE_TTL_MS })
}

/**
 * Hit Bilibili's public player-info endpoint and pull out the subtitle list.
 * The unsigned `/x/player/v2` endpoint suffices for this use case (the
 * WBI-signed `/x/player/wbi/v2` returns the same `data.subtitle.subtitles`
 * payload but requires per-request signing the parent doesn't have).
 *
 * Cookies are sent via `credentials: 'include'` so videos that require
 * login to expose AI subtitles still work for signed-in users.
 *
 * Why all the ceremony:
 *   The endpoint is *very* flaky — measured ~80% bad-response rate for
 *   the same `bvid+cid` (empty `subtitle_url` ~30%, wrong video's URL
 *   ~50%, correct ~20%). To compensate:
 *     1. Cache hit serves immediately — once the first auto-prompt
 *        resolves a good URL, the menu's manual re-trigger reuses it
 *        rather than re-hitting the dice-roll API.
 *     2. Sequential retries up to `MAX_ATTEMPTS` with no inter-call
 *        sleep keep latency low (~6 s worst case at 12 calls × 500 ms)
 *        while pushing the failure rate to (~0.8 ^ 12) ≈ 7%.
 *
 * An empty `list` is treated as a real "no subtitles" answer (no retry):
 * Bilibili returns `subtitles: []` for videos with no track at all and
 * those legitimately should fall through to the parent's empty-state UI.
 */
async function fetchSubtitleList(
  manifest: PlayerManifest,
  log?: (...args: unknown[]) => void
): Promise<BiliSubtitleMeta[]> {
  if (!manifest.cid) throw new Error('manifest cid not available yet')

  const cached = getCachedSubtitleList(manifest)
  if (cached) {
    log?.(`subtitle list cache hit (${cacheKey(manifest)})`)
    return cached
  }

  const MAX_ATTEMPTS = 12
  let lastList: BiliSubtitleApiEntry[] = []
  let succeeded = false
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const list = await fetchSubtitleListOnce(manifest)
    lastList = list
    if (list.length === 0 || list.every(s => isApiSubtitleEntryReady(s, manifest))) {
      if (log && attempt > 0) log(`subtitle list valid after ${attempt + 1} attempts`)
      succeeded = true
      break
    }
    log?.(
      `subtitle attempt ${attempt + 1}/${MAX_ATTEMPTS}: bad url(s)`,
      list.map(s => s.subtitle_url || '<empty>')
    )
  }

  const projected = projectSubtitleList(lastList)
  // Only cache when retries actually converged on a good response;
  // caching a known-bad response would just propagate the API's flakiness
  // for the next 30 minutes.
  if (succeeded && projected.length > 0) setCachedSubtitleList(manifest, projected)
  return projected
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

  /**
   * List the subtitle tracks Bilibili has on file for the currently
   * loaded video (page). Includes AI-generated tracks (`lan` prefixed
   * with `ai-`, `aiStatus === 2` means ready to download). The reply
   * also echoes the manifest so the parent can key prompts off `cid`.
   */
  bridge.register('listSubtitles', async (_data, reply) => {
    bridge.log('listSubtitles: waiting for player')
    const player = await waitForPlayer()
    bridge.log('listSubtitles: waiting for manifest cid')
    const manifest = await waitForManifestCid(player)
    bridge.log('listSubtitles: fetching list', manifest)
    try {
      const subtitles = await fetchSubtitleList(manifest, bridge.log)
      bridge.log(`listSubtitles: replying with ${subtitles.length} entry/entries`)
      reply({
        ok: true,
        value: {
          manifest: {
            bvid: manifest.bvid ?? null,
            aid: manifest.aid != null ? String(manifest.aid) : null,
            cid: manifest.cid != null ? String(manifest.cid) : null,
            page: typeof manifest.p === 'number' ? manifest.p : null,
          },
          subtitles,
        },
      })
    } catch (err) {
      bridge.log('listSubtitles: failed', err)
      reply({ ok: false, error: String((err as Error)?.message ?? err) })
    }
  })

  /**
   * Fetch the actual subtitle JSON for a given pre-signed Bilibili
   * subtitle URL (the `subtitle_url` returned by `listSubtitles`). The
   * URL carries an `auth_key` that expires after a few hours, so the
   * parent should `fetchSubtitle` shortly after `listSubtitles`.
   *
   * The body matches the shape `parseBilibiliSubtitle` in the parent app
   * already understands: `{ body: [{ from, to, content, ... }], ... }`.
   *
   * Bilibili serves these from `aisubtitle.hdslb.com` without CORS, so
   * doing the fetch from inside the player iframe is the only way the
   * cap.laplace.live origin can read them.
   */
  bridge.register('fetchSubtitle', async (data, reply) => {
    const raw = typeof data.url === 'string' ? data.url : ''
    if (!raw) {
      reply({ ok: false, error: 'missing url' })
      return
    }
    const url = raw.startsWith('//') ? `https:${raw}` : raw
    try {
      const target = new URL(url)
      // Lock down to the public subtitle CDNs we expect — guards against
      // a malicious parent tricking the helper into fetching arbitrary
      // URLs with the user's bilibili cookies attached.
      const allowedHosts = new Set(['aisubtitle.hdslb.com', 'subtitle.bilibili.com', 's1.hdslb.com', 'i0.hdslb.com'])
      if (!allowedHosts.has(target.hostname)) {
        reply({ ok: false, error: `host not allowed: ${target.hostname}` })
        return
      }
      const res = await pageWindow.fetch(url)
      if (!res.ok) {
        reply({ ok: false, error: `HTTP ${res.status}` })
        return
      }
      const body = (await res.json()) as unknown
      reply({ ok: true, value: body })
    } catch (err) {
      reply({ ok: false, error: String((err as Error)?.message ?? err) })
    }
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
