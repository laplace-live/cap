import type { ShazamTrack } from 'shazam-api/dist/types'

import type { ClipSource } from '@/lib/mp4-clip'

import { extractClipPcmForShazam, SHAZAM_MAX_DURATION_SEC } from '@/lib/audio-extract'

import { EDGE_WORKERS_BASE_URL } from './const'

export type { ShazamTrack }

const MIN_SEGMENT_OFFSET = 3

/**
 * Build up to 3 non-redundant segments to try, ordered:
 *   1. start of clip
 *   2. end of clip
 *   3. centre of clip
 *
 * Short clips that would produce overlapping segments are deduplicated.
 */
function buildSegments(startSec: number, endSec: number): [number, number][] {
  const duration = endSec - startSec
  const segLen = Math.min(duration, SHAZAM_MAX_DURATION_SEC)

  const segments: [number, number][] = [[startSec, startSec + segLen]]

  const endSegStart = endSec - segLen
  if (endSegStart - startSec >= MIN_SEGMENT_OFFSET) {
    segments.push([endSegStart, endSec])
  }

  const mid = (startSec + endSec) / 2
  const centerStart = mid - segLen / 2
  if (segments.every(([s]) => Math.abs(s - centerStart) >= MIN_SEGMENT_OFFSET)) {
    segments.push([centerStart, centerStart + segLen])
  }

  return segments
}

/**
 * End-to-end Shazam recognition for a clip with multi-segment retry.
 *
 * Tries up to 3 different segments of the clip (start, end, centre)
 * and returns the first successful match.
 */
export async function detectShazam(
  source: ClipSource,
  startSec: number,
  endSec: number,
  options?: { language?: string; onProgress?: (ratio: number) => void; signal?: AbortSignal }
): Promise<ShazamTrack | null> {
  const { language = 'en-US', onProgress, signal } = options ?? {}
  if (source.type !== 'local') {
    throw new Error('Shazam detection only works with local media files')
  }

  const segments = buildSegments(startSec, endSec)

  for (let i = 0; i < segments.length; i++) {
    signal?.throwIfAborted()

    const [segStart, segEnd] = segments[i]
    const base = i / segments.length
    const slice = 1 / segments.length
    const progress = (r: number) => onProgress?.(base + r * slice)

    const pcm = await extractClipPcmForShazam(source, segStart, segEnd, r => progress(r * 0.7), signal)

    signal?.throwIfAborted()
    progress(0.7)

    const resp = await fetch(`${EDGE_WORKERS_BASE_URL}/laplace/shazam?lang=${encodeURIComponent(language)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(pcm.buffer as ArrayBuffer),
      signal,
    })

    progress(0.9)

    if (!resp.ok) {
      const data = await resp.json().catch(() => null)
      throw new Error(data?.error ?? `Shazam API error: ${resp.status}`)
    }

    const data: { match: ShazamTrack | null } = await resp.json()

    if (data.match) {
      onProgress?.(1)
      return data.match
    }

    progress(1)
  }

  onProgress?.(1)
  return null
}
