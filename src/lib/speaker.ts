/** Speaker display utilities — color mapping, label formatting, and localStorage persistence. */

import { toast } from 'sonner'

export const SPEAKER_COLORS = [
  'text-sky-600',
  'text-green-600',
  'text-amber-600',
  'text-purple-600',
  'text-rose-600',
  'text-teal-600',
  'text-indigo-600',
  'text-orange-600',
]

export function formatSpeakerLabel(speaker: string): string {
  const match = speaker.match(/(\d+)/)
  if (match) return `SPEAKER ${match[1]}`
  return speaker.toUpperCase()
}

export function getSpeakerColorIndex(speaker: string): number {
  const match = speaker.match(/(\d+)/)
  if (match) return Math.max(0, Number.parseInt(match[1], 10) - 1)
  return 0
}

export function loadSpeakerNames(transcriptId: string): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const stored = localStorage.getItem(`speaker-names:${transcriptId}`)
    return stored ? JSON.parse(stored) : {}
  } catch {
    return {}
  }
}

export function saveSpeakerNames(transcriptId: string, names: Record<string, string>) {
  try {
    if (Object.keys(names).length === 0) {
      localStorage.removeItem(`speaker-names:${transcriptId}`)
    } else {
      localStorage.setItem(`speaker-names:${transcriptId}`, JSON.stringify(names))
    }
  } catch (err) {
    toast.error(
      `Failed to save speaker names to local storage: ${err instanceof Error ? err.message : 'Unknown error'}`
    )
  }
}
