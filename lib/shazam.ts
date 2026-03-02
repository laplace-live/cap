import type { ClipSource } from '@/lib/mp4-clip'

import { extractClipPcmForShazam } from '@/lib/audio-extract'

export type ShazamResult = {
  title: string
  artist: string
  album?: string
  year?: string
}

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
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal
): Promise<ShazamResult | null> {
  if (source.type !== 'local') {
    throw new Error('Shazam detection only works with local media files')
  }

  const pcm = await extractClipPcmForShazam(source, startSec, endSec, ratio => onProgress?.(ratio * 0.7), signal)

  signal?.throwIfAborted()
  onProgress?.(0.7)

  const resp = await fetch('/api/shazam/detect', {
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

  const data: { match: ShazamResult | null } = await resp.json()
  onProgress?.(1)
  return data.match
}
