import type { ClipSource } from '@/lib/mp4-clip'

import { extractMp4Clip } from '@/lib/mp4-clip'

const SHAZAM_SAMPLE_RATE = 16000
const SHAZAM_MAX_DURATION_SEC = 12

/**
 * Extract a clip's audio, decode it to PCM, resample to 16 kHz mono,
 * and return the raw signed-16-bit LE samples as an Int16Array.
 *
 * At most {@link SHAZAM_MAX_DURATION_SEC} seconds from the centre of
 * the clip are kept — Shazam only needs ~5-12 s to identify a track.
 */
export async function extractClipPcmForShazam(
  source: ClipSource,
  startSec: number,
  endSec: number,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal
): Promise<Int16Array> {
  const clipDuration = endSec - startSec
  let effectiveStart = startSec
  let effectiveEnd = endSec

  if (clipDuration > SHAZAM_MAX_DURATION_SEC) {
    const mid = (startSec + endSec) / 2
    effectiveStart = mid - SHAZAM_MAX_DURATION_SEC / 2
    effectiveEnd = mid + SHAZAM_MAX_DURATION_SEC / 2
  }

  const audioBlob = await extractMp4Clip(
    source,
    effectiveStart,
    effectiveEnd,
    ratio => onProgress?.(ratio * 0.5),
    signal,
    false,
    'audio'
  )

  signal?.throwIfAborted()
  onProgress?.(0.5)

  const ctx = new OfflineAudioContext(1, SHAZAM_SAMPLE_RATE * SHAZAM_MAX_DURATION_SEC, SHAZAM_SAMPLE_RATE)
  const arrayBuffer = await audioBlob.arrayBuffer()
  const decoded = await ctx.decodeAudioData(arrayBuffer)

  signal?.throwIfAborted()
  onProgress?.(0.8)

  const float32 = decoded.getChannelData(0)
  const samples = new Int16Array(float32.length)
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]))
    samples[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }

  onProgress?.(1)
  return samples
}
