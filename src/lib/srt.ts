import type { TranscriptToken } from '@/hooks/useAsyncTranscription'

function parseSrtTimestamp(ts: string): number {
  const match = ts.trim().match(/^(\d+):(\d+):(\d+)[,.](\d+)$/)
  if (!match) return 0
  const [, h, m, s, ms] = match
  return Number(h) * 3_600_000 + Number(m) * 60_000 + Number(s) * 1000 + Number(ms)
}

/**
 * Parse an SRT string into TranscriptTokens.
 * Each SRT cue becomes a single token with the full cue text.
 */
export function parseSRT(srt: string): TranscriptToken[] {
  const blocks = srt.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().split(/\n\n+/)

  const tokens: TranscriptToken[] = []

  for (const block of blocks) {
    const lines = block.split('\n')
    // Find the timestamp line (contains " --> ")
    const tsIdx = lines.findIndex(l => l.includes(' --> '))
    if (tsIdx === -1) continue

    const [startStr, endStr] = lines[tsIdx].split(' --> ')
    const startMs = parseSrtTimestamp(startStr)
    const endMs = parseSrtTimestamp(endStr)
    const text = lines
      .slice(tsIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')

    if (!text.trim()) continue

    tokens.push({
      text: `${text.trim()} `,
      start_ms: startMs,
      end_ms: endMs,
      confidence: 1,
    })
  }

  return tokens
}
