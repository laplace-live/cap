import type { TranscriptResult, TranscriptToken } from '@/hooks/useAsyncTranscription'

import { type ClipSource, extractMp4Clip } from '@/lib/mp4-clip'

export const SONIOX_MAX_DURATION_SEC = 300 * 60 // 5 hours — hard Soniox API limit
export const CHUNK_DURATION_SEC = 270 * 60 // 4.5 hours — 30 min buffer below the API limit
export const CHUNK_OVERLAP_SEC = 30

export type ChunkRange = { startSec: number; endSec: number }

/**
 * Compute non-overlapping chunk boundaries with a small overlap at each seam
 * so words straddling the boundary are captured by both adjacent chunks.
 */
export function computeChunkRanges(
  durationSec: number,
  chunkSizeSec = CHUNK_DURATION_SEC,
  overlapSec = CHUNK_OVERLAP_SEC
): ChunkRange[] {
  if (durationSec <= chunkSizeSec) return [{ startSec: 0, endSec: durationSec }]

  const ranges: ChunkRange[] = []
  let cursor = 0
  while (cursor < durationSec) {
    const endSec = Math.min(cursor + chunkSizeSec + overlapSec, durationSec)
    ranges.push({ startSec: cursor, endSec })
    cursor += chunkSizeSec
  }
  return ranges
}

/**
 * Extract an audio-only clip from an MP4/M4A file for the given time range.
 * Wraps {@link extractMp4Clip} with `streamMode: 'audio'`.
 */
export async function extractAudioChunk(
  file: File,
  startSec: number,
  endSec: number,
  signal?: AbortSignal
): Promise<File> {
  const source: ClipSource = { type: 'local', file }
  const blob = await extractMp4Clip(source, startSec, endSec, undefined, signal, false, 'audio')

  const chunkName = `${file.name}_chunk_${Math.round(startSec)}-${Math.round(endSec)}.m4a`
  return new File([blob], chunkName, { type: 'audio/mp4' })
}

export type ChunkResult = {
  offsetMs: number
  result: TranscriptResult
}

/**
 * Merge transcription results from multiple chunks into a single result.
 *
 * For each chunk the token timestamps are offset by the chunk's start time.
 * Tokens inside the overlap zone that were already covered by the previous
 * chunk are dropped to avoid duplicates.
 */
export function mergeChunkedResults(chunks: ChunkResult[], overlapMs = CHUNK_OVERLAP_SEC * 1000): TranscriptResult {
  if (chunks.length === 0) {
    return { id: 'merged', text: '', tokens: [] }
  }
  if (chunks.length === 1) {
    const { offsetMs, result } = chunks[0]
    if (offsetMs === 0) return { ...result, id: 'merged' }
    return {
      id: 'merged',
      text: result.text,
      tokens: result.tokens.map(t => offsetToken(t, offsetMs)),
    }
  }

  const sorted = [...chunks].sort((a, b) => a.offsetMs - b.offsetMs)
  const allTokens: TranscriptToken[] = []

  for (let ci = 0; ci < sorted.length; ci++) {
    const { offsetMs, result } = sorted[ci]
    const prevEndMs = ci > 0 ? lastTokenEndMs(allTokens) : -1

    for (const token of result.tokens) {
      const adjusted = offsetToken(token, offsetMs)

      // Drop tokens from the overlap zone that the previous chunk already covers
      if (ci > 0 && overlapMs > 0 && adjusted.start_ms < prevEndMs) {
        continue
      }

      allTokens.push(adjusted)
    }
  }

  const text = allTokens
    .filter(t => t.translation_status !== 'translation')
    .map(t => t.text)
    .join('')

  return { id: 'merged', text, tokens: allTokens }
}

function offsetToken(token: TranscriptToken, offsetMs: number): TranscriptToken {
  return {
    ...token,
    start_ms: token.start_ms + offsetMs,
    end_ms: token.end_ms + offsetMs,
  }
}

function lastTokenEndMs(tokens: TranscriptToken[]): number {
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (tokens[i].translation_status !== 'translation') {
      return tokens[i].end_ms
    }
  }
  return -1
}
