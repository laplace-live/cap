// src/lib/transcript-srt.ts
// SRT rendering helpers — provider-agnostic.

import type { TranscriptToken } from '@/providers/types'

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0')
}

function formatSRTTime(ms: number): string {
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  const s = Math.floor((ms % 60_000) / 1_000)
  const ml = ms % 1_000
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)},${pad(ml, 3)}`
}

const SRT_MAX_CHARS = 42
const SRT_MAX_DURATION_MS = 7_000
const SRT_MIN_DISPLAY_MS = 1_200
const SRT_GAP_SPLIT_MS = 1_000
const SRT_SENTENCE_END = /[.?!。？！]\s*$/
const SRT_LEADING_PUNCT = /^\s*[.?!。？！，、；：,;:…—·]/
const SRT_TRAILING_PUNCT = /[.。，、；：,;:…—·\s]+$/

export function tokensToSRT(tokens: TranscriptToken[]): string {
  const segments: { startMs: number; endMs: number; text: string }[] = []
  let cur = { startMs: 0, endMs: 0, text: '' }
  let prevSpeaker: string | null = null
  let hasPrevToken = false

  for (const token of tokens) {
    if (token.translation_status === 'translation') continue

    const speaker = token.speaker ?? null
    const gap = cur.text ? token.start_ms - cur.endMs : 0
    const speakerChanged = hasPrevToken && speaker !== prevSpeaker
    const isPunct = SRT_LEADING_PUNCT.test(token.text)

    if (isPunct && !cur.text && segments.length > 0) {
      const prev = segments[segments.length - 1]
      prev.text += token.text
      prev.endMs = token.end_ms
      prevSpeaker = speaker
      hasPrevToken = true
      continue
    }

    if (cur.text && !isPunct && (speakerChanged || gap > SRT_GAP_SPLIT_MS)) {
      segments.push({ ...cur })
      cur = { startMs: 0, endMs: 0, text: '' }
    }

    if (!cur.text) cur.startMs = token.start_ms
    cur.endMs = token.end_ms
    cur.text += token.text
    prevSpeaker = speaker
    hasPrevToken = true

    if (
      (!isPunct && (cur.text.length >= SRT_MAX_CHARS || cur.endMs - cur.startMs >= SRT_MAX_DURATION_MS)) ||
      SRT_SENTENCE_END.test(cur.text)
    ) {
      segments.push({ ...cur })
      cur = { startMs: 0, endMs: 0, text: '' }
    }
  }
  if (cur.text) segments.push(cur)

  const cues: { startMs: number; endMs: number; text: string }[] = []
  for (const seg of segments) {
    const text = seg.text.trim().replace(SRT_TRAILING_PUNCT, '')
    if (text) cues.push({ startMs: seg.startMs, endMs: seg.endMs, text })
  }

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]
    const minEnd = cue.startMs + SRT_MIN_DISPLAY_MS
    if (cue.endMs < minEnd) {
      const ceiling = i + 1 < cues.length ? cues[i + 1].startMs : minEnd
      cue.endMs = Math.min(minEnd, ceiling)
    }
  }

  return cues
    .map((cue, i) => `${i + 1}\n${formatSRTTime(cue.startMs)} --> ${formatSRTTime(cue.endMs)}\n${cue.text}\n`)
    .join('\n')
}
