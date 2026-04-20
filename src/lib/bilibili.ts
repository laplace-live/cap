/**
 * Helpers for detecting and rendering Bilibili VOD URLs.
 *
 * The Bilibili player iframe (`player.bilibili.com/player.html`) has no
 * public postMessage API of its own — controlling playback from a parent
 * page requires the LAPLACE Cap Helper userscript (see `helper/`).
 * These helpers are concerned only with URL parsing and iframe-src
 * construction; the live bridge protocol lives in `src/hooks/useBiliBridge.ts`.
 */

const BV_REGEX = /BV[0-9A-Za-z]{10}/
// `av/aid` only appears with a digit body when paired with a separator
// (`?`, `&`, `/`) or at the very start of the input — guards against false
// positives from arbitrary words containing "av".
const AV_REGEX = /(?:^|[?&/])(?:av|aid)[=/]?(\d{1,12})/i
// Optional `?p=N` (page) and `?t=N` (start time in seconds), both common in
// shareable bilibili URLs and in the iframe player itself.
const PAGE_REGEX = /[?&]p=(\d+)/i
const START_TIME_REGEX = /[?&]t=(\d+)/i

const PLAYER_HOSTS = new Set(['player.bilibili.com', 'www.bilibili.com', 'm.bilibili.com', 'b23.tv'])

/** Discriminated identifier for a single Bilibili video. */
export type BilibiliIds = { bvid?: string; aid?: string }

/** Parsed playback context derived from a Bilibili URL. */
export type BilibiliVideoRef = BilibiliIds & {
  /** Page index for multi-part videos (defaults to 1). */
  page: number
  /** Start time in seconds (defaults to 0). */
  startSec: number
}

/** Returns true if the URL looks like a Bilibili video link the helper can drive. */
export function isBilibiliUrl(input: string | null | undefined): boolean {
  if (!input) return false
  // Cheap textual check first — avoids constructing a URL for the common
  // case of obviously-non-Bilibili sources (e.g. blob: URLs, .mp4 paths).
  const lower = input.toLowerCase()
  if (
    !lower.includes('bilibili.com') &&
    !lower.includes('b23.tv') &&
    !lower.startsWith('bv') &&
    !lower.startsWith('av')
  ) {
    return false
  }
  try {
    const url = new URL(input.includes('://') ? input : `https://${input}`)
    if (!PLAYER_HOSTS.has(url.hostname)) {
      // Fall back to ID-based matching so bare `BV…` / `av…` still work.
      return BV_REGEX.test(input) || AV_REGEX.test(input)
    }
  } catch {
    // Not a parseable URL — fall through to ID matching.
  }
  return BV_REGEX.test(input) || AV_REGEX.test(input)
}

/** Extracts BV/AV ids from any string that contains them. */
export function extractBilibiliIds(input: string): BilibiliIds {
  const trimmed = input.trim()
  if (!trimmed) return {}
  const bvMatch = trimmed.match(BV_REGEX)
  if (bvMatch) return { bvid: bvMatch[0] }
  const avMatch = trimmed.match(AV_REGEX)
  if (avMatch) return { aid: avMatch[1] }
  return {}
}

/**
 * Parses a full Bilibili URL into the playback context the iframe player
 * needs. Returns `null` when the URL doesn't reference a recognisable video.
 */
export function parseBilibiliUrl(input: string | null | undefined): BilibiliVideoRef | null {
  if (!input) return null
  const ids = extractBilibiliIds(input)
  if (!ids.bvid && !ids.aid) return null
  const pageMatch = input.match(PAGE_REGEX)
  const tMatch = input.match(START_TIME_REGEX)
  return {
    ...ids,
    page: pageMatch ? Math.max(1, Number(pageMatch[1]) || 1) : 1,
    startSec: tMatch ? Math.max(0, Number(tMatch[1]) || 0) : 0,
  }
}

export type BilibiliPlayerSrcOptions = {
  bvid?: string
  aid?: string
  /** Multi-part page index. Defaults to 1. */
  page?: number
  /** Initial seek position in seconds. Defaults to 0 (omitted from URL). */
  startSec?: number
  /** Auto-start playback. Browser muted-autoplay policies still apply. */
  autoplay?: boolean
  /** Start muted (required for unattended autoplay in most browsers). */
  muted?: boolean
  /** Show danmaku (subtitle) layer. Defaults to false for editor use. */
  danmaku?: boolean
  /** Wide-screen UI layout. Defaults to true. */
  asWide?: boolean
  /** High-quality stream. Defaults to true. */
  highQuality?: boolean
}

/**
 * Builds a `https://player.bilibili.com/player.html?…` iframe src URL with
 * the parameters Bilibili's own embed widget supports. Returns `null` if
 * neither a `bvid` nor an `aid` is supplied.
 */
export function buildBilibiliPlayerSrc(opts: BilibiliPlayerSrcOptions): string | null {
  if (!opts.bvid && !opts.aid) return null
  const params = new URLSearchParams()
  if (opts.bvid) params.set('bvid', opts.bvid)
  if (opts.aid) params.set('aid', opts.aid)
  params.set('p', String(opts.page ?? 1))
  if (opts.startSec && opts.startSec > 0) params.set('t', String(opts.startSec))
  params.set('autoplay', opts.autoplay ? '1' : '0')
  params.set('muted', opts.muted ? '1' : '0')
  params.set('danmaku', opts.danmaku ? '1' : '0')
  params.set('as_wide', (opts.asWide ?? true) ? '1' : '0')
  params.set('high_quality', (opts.highQuality ?? true) ? '1' : '0')
  return `https://player.bilibili.com/player.html?${params.toString()}`
}
