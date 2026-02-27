import SearchString from 'search-string'

import type { TranscriptToken } from '@/hooks/useAsyncTranscription'

export type TranscriptSegment = {
  text: string
  startMs: number
  id: number
  tokenEndIdx: number
  speaker?: string
}

const SENTENCE_END = /[.?!。？！]\s*$/
const STARTS_WITH_PUNCT = /^\s*[.?!。？！，、；：,;:…—·]/

/**
 * Group flat transcript tokens into display segments.
 *
 * @param tokens - Raw transcript tokens to segment.
 * @param splitOnSpeaker - When `true`, force a segment break on speaker change.
 * @param preserveSegments - When `true`, map each token 1:1 to its own segment
 *   (used for local SRT files where cues should not be merged).
 */
export function groupTokensIntoSegments(
  tokens: TranscriptToken[],
  splitOnSpeaker: boolean,
  preserveSegments = false
): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []

  if (preserveSegments) {
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (token.translation_status === 'translation') continue
      segments.push({
        text: token.text,
        startMs: token.start_ms,
        id: i,
        tokenEndIdx: i + 1,
        ...(token.speaker ? { speaker: token.speaker } : {}),
      })
    }
    return segments
  }

  let current: TranscriptSegment | null = null
  let prevEndMs = 0

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.translation_status === 'translation') continue
    const speaker = token.speaker ?? ''
    const gap = current ? token.start_ms - prevEndMs : 0
    const isPunct = STARTS_WITH_PUNCT.test(token.text)

    const shouldSplit =
      !current ||
      (splitOnSpeaker && current.speaker !== speaker) ||
      (!isPunct && gap > 2000) ||
      (!isPunct && gap > 600 && current.text.length > 60 && SENTENCE_END.test(current.text))

    if (shouldSplit) {
      if (current) segments.push(current)
      current = {
        text: token.text,
        startMs: token.start_ms,
        id: i,
        tokenEndIdx: i + 1,
        ...(splitOnSpeaker && { speaker }),
      }
    } else if (current) {
      current.text += token.text
      current.tokenEndIdx = i + 1
    }

    prevEndMs = token.end_ms
  }

  if (current) segments.push(current)
  return segments
}

/**
 * Filter segments by a search query with support for speaker conditions
 * (e.g. `speaker:name`) and negation via `search-string` syntax.
 */
export function filterSegments(
  segments: TranscriptSegment[],
  query: string,
  getDisplayName: (speaker: string) => string
): { filtered: TranscriptSegment[]; highlights: string[] } {
  if (!query.trim()) return { filtered: segments, highlights: [] }

  const parsed = SearchString.parse(query)
  const textSegs = parsed.getTextSegments()
  const conditions = parsed.getConditionArray()

  const positiveTexts = textSegs.filter(t => !t.negated).map(t => t.text.toLowerCase())
  const negativeTexts = textSegs.filter(t => t.negated).map(t => t.text.toLowerCase())

  const speakerConds = conditions.filter(c => c.keyword === 'speaker')
  const positiveSpeakers = speakerConds.filter(c => !c.negated).map(c => c.value.toLowerCase())
  const negativeSpeakers = speakerConds.filter(c => c.negated).map(c => c.value.toLowerCase())

  const filtered = segments.filter(seg => {
    const textLower = seg.text.toLowerCase()
    const speakerDisplay = seg.speaker ? getDisplayName(seg.speaker).toLowerCase() : ''
    const speakerRaw = seg.speaker?.toLowerCase() ?? ''

    for (const neg of negativeTexts) {
      if (textLower.includes(neg)) return false
    }
    for (const neg of negativeSpeakers) {
      if (speakerDisplay.includes(neg) || speakerRaw.includes(neg)) return false
    }
    if (positiveSpeakers.length > 0) {
      if (!positiveSpeakers.some(s => speakerDisplay.includes(s) || speakerRaw.includes(s))) return false
    }
    for (const pos of positiveTexts) {
      if (!textLower.includes(pos)) return false
    }
    return true
  })

  return { filtered, highlights: positiveTexts.filter(t => t.length > 0) }
}
