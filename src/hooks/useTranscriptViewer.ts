/**
 * Manages transcript viewing state: speaker names, search/filter, active
 * segment tracking, seeking, and subtitle export. Used by MediaEditor.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { TranscriptResult } from '@/hooks/useAsyncTranscription'
import type { MediaPlayerHandle } from '@/hooks/useMediaPlayer'

import { downloadBlob } from '@/lib/download'
import { formatSpeakerLabel, loadSpeakerNames, saveSpeakerNames } from '@/lib/speaker'
import { formatTimestamp, formatTimestampParts } from '@/lib/time'
import { filterSegments, groupTokensIntoSegments } from '@/lib/transcript'

import { tokensToSRT } from '@/hooks/useAsyncTranscription'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'

export type UseTranscriptViewerOpts = {
  transcript: TranscriptResult | null | undefined
  /**
   * Player handle whose `currentTime`/`seekTo` drive active-segment tracking.
   * `null` when no media is loaded yet.
   */
  player: MediaPlayerHandle | null
  showSpeakerPerChunk: boolean
  baseName: string
  isLocalSrt: boolean
}

export function useTranscriptViewer({
  transcript,
  player,
  showSpeakerPerChunk,
  baseName,
  isLocalSrt,
}: UseTranscriptViewerOpts) {
  const playerRef = useRef(player)
  useEffect(() => {
    playerRef.current = player
  }, [player])

  const tokens = useMemo(() => transcript?.tokens ?? [], [transcript?.tokens])

  const hasSpeakers = useMemo(() => tokens.some(t => t.speaker != null && t.speaker !== ''), [tokens])

  const segments = useMemo(
    () => groupTokensIntoSegments(tokens, hasSpeakers, isLocalSrt),
    [hasSpeakers, tokens, isLocalSrt]
  )

  // --- Speaker names ---

  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>(() =>
    transcript ? loadSpeakerNames(transcript.id) : {}
  )

  const getDisplayName = useCallback(
    (speaker: string): string => speakerNames[speaker] || formatSpeakerLabel(speaker),
    [speakerNames]
  )

  const handleRenameSpeaker = useCallback(
    (speaker: string, name: string) => {
      setSpeakerNames(prev => {
        const next = { ...prev }
        if (name.trim()) {
          next[speaker] = name.trim()
        } else {
          delete next[speaker]
        }
        if (transcript) saveSpeakerNames(transcript.id, next)
        return next
      })
    },
    [transcript]
  )

  // --- Search / filter ---

  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery] = useDebouncedValue(searchQuery, 200)

  const { filtered, highlights } = useMemo(
    () => filterSegments(segments, debouncedQuery, getDisplayName),
    [segments, debouncedQuery, getDisplayName]
  )

  const filteredIds = useMemo(() => new Set(filtered.map(s => s.id)), [filtered])
  const isFiltering = debouncedQuery.trim().length > 0

  // --- Active segment tracking ---

  // Driven by `player.currentTime`, which is RAF-cadenced for `<video>` and
  // poll-cadenced for the Bilibili bridge. The previous implementation
  // attached `timeupdate`/`ended` listeners directly to the media element,
  // which is no longer possible when the source is an iframe.
  const playerCurrentTime = player?.currentTime ?? 0
  const playerDuration = player?.duration ?? 0

  const activeSegId = useMemo<number | null>(() => {
    if (!player) return null
    // Treat a position at (or beyond) the end as "no active segment", matching
    // the old `ended` handler's behaviour.
    if (playerDuration > 0 && playerCurrentTime >= playerDuration) return null
    const currentMs = playerCurrentTime * 1000
    let found: number | null = null
    for (let i = segments.length - 1; i >= 0; i--) {
      if (currentMs >= segments[i].startMs) {
        found = segments[i].id
        break
      }
    }
    if (found !== null && !filteredIds.has(found)) return null
    return found
  }, [player, playerCurrentTime, playerDuration, segments, filteredIds])

  // --- Seek ---

  const seekTo = useCallback((ms: number) => {
    const p = playerRef.current
    if (!p) return
    p.seekTo(ms / 1000)
    if (!p.playing) p.togglePlay()
  }, [])

  // --- Export ---

  const handleDownloadSRT = useCallback(() => {
    const srt = tokensToSRT(tokens)
    downloadBlob(srt, `${baseName}.srt`, 'text/srt')
  }, [tokens, baseName])

  const handleDownloadTXT = useCallback(() => {
    if (segments.length === 0) {
      downloadBlob(transcript?.text ?? '', `${baseName}.txt`, 'text/plain')
      return
    }
    const lines: string[] = []
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]
      const ts = formatTimestamp(seg.startMs)
      if (hasSpeakers && seg.speaker != null) {
        const showLabel = showSpeakerPerChunk || i === 0 || segments[i - 1].speaker !== seg.speaker
        lines.push(showLabel ? `${ts}  ${getDisplayName(seg.speaker)}` : ts)
      } else {
        lines.push(ts)
      }
      lines.push(seg.text.trim(), '')
    }
    downloadBlob(lines.join('\n'), `${baseName}.txt`, 'text/plain')
  }, [segments, transcript?.text, baseName, hasSpeakers, showSpeakerPerChunk, getDisplayName])

  // Emits a Markdown-flavoured TXT optimised for LLM context windows:
  // a single header line for document context, one paragraph per speaker
  // turn (consecutive same-speaker segments merged), and coarse
  // `[h:mm:ss]` timestamps so the model can cite moments without
  // millisecond noise polluting the prose.
  const handleDownloadLLM = useCallback(() => {
    const header = `# Transcript: ${baseName}`

    if (segments.length === 0) {
      const body = transcript?.text?.trim() ?? ''
      const content = body ? `${header}\n\n${body}\n` : `${header}\n`
      downloadBlob(content, `${baseName}.llm.txt`, 'text/plain')
      return
    }

    type Turn = { startMs: number; speaker: string | null; parts: string[] }
    const turns: Turn[] = []

    for (const seg of segments) {
      const speaker = hasSpeakers ? (seg.speaker ?? null) : null
      const last = turns[turns.length - 1]
      const text = seg.text.trim()
      if (!text) continue

      if (last && last.speaker === speaker) {
        last.parts.push(text)
      } else {
        turns.push({ startMs: seg.startMs, speaker, parts: [text] })
      }
    }

    const lines: string[] = [header, '']
    for (const turn of turns) {
      const ts = formatTimestampParts(turn.startMs).time
      const body = turn.parts.join(' ')
      if (turn.speaker != null) {
        lines.push(`[${ts}] ${getDisplayName(turn.speaker)}: ${body}`)
      } else {
        lines.push(`[${ts}] ${body}`)
      }
      lines.push('')
    }

    downloadBlob(`${lines.join('\n').trimEnd()}\n`, `${baseName}.llm.txt`, 'text/plain')
  }, [segments, transcript?.text, baseName, hasSpeakers, getDisplayName])

  return {
    tokens,
    segments,
    hasSpeakers,
    speakerNames,
    getDisplayName,
    handleRenameSpeaker,
    searchQuery,
    setSearchQuery,
    filtered,
    highlights,
    isFiltering,
    activeSegId,
    seekTo,
    handleDownloadSRT,
    handleDownloadTXT,
    handleDownloadLLM,
  }
}
