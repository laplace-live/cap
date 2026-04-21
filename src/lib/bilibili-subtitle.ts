import type { TranscriptToken } from '@/hooks/useAsyncTranscription'

type BilibiliSubtitleEntry = {
  from: number
  to: number
  sid: number
  location: number
  content: string
  music?: number
}

export type BilibiliSubtitleJson = {
  body: BilibiliSubtitleEntry[]
  font_size?: number
  font_color?: string
  background_alpha?: number
  background_color?: string
  Stroke?: string
  type?: string
  lang?: string
  version?: string
}

export function isBilibiliSubtitle(data: unknown): data is BilibiliSubtitleJson {
  return (
    typeof data === 'object' && data !== null && 'body' in data && Array.isArray((data as BilibiliSubtitleJson).body)
  )
}

export function parseBilibiliSubtitle(data: BilibiliSubtitleJson): TranscriptToken[] {
  return data.body
    .filter(entry => entry.content?.trim())
    .map(entry => ({
      text: `${entry.content.trim()} `,
      start_ms: Math.round(entry.from * 1000),
      end_ms: Math.round(entry.to * 1000),
      confidence: 1,
    }))
}
