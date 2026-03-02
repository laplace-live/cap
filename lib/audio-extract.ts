import type { ClipSource } from '@/lib/mp4-clip'

import { extractMp4Clip } from '@/lib/mp4-clip'

const SHAZAM_SAMPLE_RATE = 16000
export const SHAZAM_MAX_DURATION_SEC = 12

/**
 * Extract a clip's audio, decode it to PCM, resample to 16 kHz mono,
 * and return the raw signed-16-bit LE samples as an Int16Array.
 *
 * The caller is responsible for choosing a range that is at most
 * {@link SHAZAM_MAX_DURATION_SEC} long.
 */
export async function extractClipPcmForShazam(
  source: ClipSource,
  startSec: number,
  endSec: number,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal
): Promise<Int16Array> {
  const duration = Math.min(endSec - startSec, SHAZAM_MAX_DURATION_SEC)

  const audioBlob = await extractMp4Clip(
    source,
    startSec,
    startSec + duration,
    ratio => onProgress?.(ratio * 0.5),
    signal,
    false,
    'audio'
  )

  signal?.throwIfAborted()
  onProgress?.(0.5)

  const maxSamples = Math.ceil(SHAZAM_SAMPLE_RATE * duration)
  const ctx = new OfflineAudioContext(1, maxSamples, SHAZAM_SAMPLE_RATE)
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
