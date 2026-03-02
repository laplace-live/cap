import type { ShazamTrack } from 'shazam-api/dist/types'

import type { ClipSource } from '@/lib/mp4-clip'

import { extractClipPcmForShazam } from '@/lib/audio-extract'

export type { ShazamTrack }

/**
 * End-to-end Shazam recognition for a clip:
 * 1. Extract audio-only MP4 for the clip range
 * 2. Decode to 16 kHz mono PCM (Int16)
 * 3. POST to our server-side Shazam API route
 * 4. Return the match (or null)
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

  const pcm = await extractClipPcmForShazam(source, startSec, endSec, ratio => onProgress?.(ratio * 0.7), signal)

  signal?.throwIfAborted()
  onProgress?.(0.7)

  const resp = await fetch(`/api/shazam/detect?lang=${encodeURIComponent(language)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: new Uint8Array(pcm.buffer as ArrayBuffer),
    signal,
  })

  onProgress?.(0.9)

  if (!resp.ok) {
    const data = await resp.json().catch(() => null)
    throw new Error(data?.error ?? `Shazam API error: ${resp.status}`)
  }

  const data: { match: ShazamTrack | null } = await resp.json()
  onProgress?.(1)
  return data.match
}
