/**
 * Manages transcript viewing state: speaker names, search/filter, active
 * segment tracking, seeking, and subtitle export. Used by MediaEditor.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { TranscriptResult } from '@/hooks/useAsyncTranscription'

import { downloadBlob } from '@/lib/download'
import { formatSpeakerLabel, loadSpeakerNames, saveSpeakerNames } from '@/lib/speaker'
import { formatTimestamp } from '@/lib/time'
import { filterSegments, groupTokensIntoSegments } from '@/lib/transcript'

import { tokensToSRT } from '@/hooks/useAsyncTranscription'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'

export type UseTranscriptViewerOpts = {
  transcript: TranscriptResult | null | undefined
  mediaEl: HTMLMediaElement | null | undefined
  showSpeakerPerChunk: boolean
  baseName: string
  isLocalSrt: boolean
}

export function useTranscriptViewer({
  transcript,
  mediaEl,
  showSpeakerPerChunk,
  baseName,
  isLocalSrt,
}: UseTranscriptViewerOpts) {
  const mediaElRef = useRef(mediaEl)
  useEffect(() => {
    mediaElRef.current = mediaEl
  }, [mediaEl])

  const tokens = useMemo(() => transcript?.tokens ?? [], [transcript?.tokens])

  const hasSpeakers = useMemo(() => tokens.some(t => t.speaker != null && t.speaker !== ''), [tokens])

  const segments = useMemo(
    () => groupTokensIntoSegments(tokens, hasSpeakers, isLocalSrt),
    [hasSpeakers, tokens, isLocalSrt]
  )

  const showHours = useMemo(() => {
    const last = tokens.at(-1)
    return last ? last.end_ms >= 3_600_000 : false
  }, [tokens])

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

  const [activeSegId, setActiveSegId] = useState<number | null>(null)
  const activeSegIdRef = useRef<number | null>(null)

  useEffect(() => {
    if (!mediaEl) return

    const onTimeUpdate = () => {
      const currentMs = mediaEl.currentTime * 1000
      let found: number | null = null
      for (let i = segments.length - 1; i >= 0; i--) {
        if (currentMs >= segments[i].startMs) {
          found = segments[i].id
          break
        }
      }
      if (found !== null && !filteredIds.has(found)) {
        found = null
      }
      if (found !== activeSegIdRef.current) {
        activeSegIdRef.current = found
        setActiveSegId(found)
      }
    }

    const onEnded = () => {
      activeSegIdRef.current = null
      setActiveSegId(null)
    }

    mediaEl.addEventListener('timeupdate', onTimeUpdate)
    mediaEl.addEventListener('ended', onEnded)
    return () => {
      mediaEl.removeEventListener('timeupdate', onTimeUpdate)
      mediaEl.removeEventListener('ended', onEnded)
    }
  }, [mediaEl, segments, filteredIds])

  // --- Seek ---

  const seekTo = useCallback((ms: number) => {
    const el = mediaElRef.current
    if (!el) return
    el.currentTime = ms / 1000
    if (el.paused) el.play()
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
      const ts = formatTimestamp(seg.startMs, showHours)
      if (hasSpeakers && seg.speaker != null) {
        const showLabel = showSpeakerPerChunk || i === 0 || segments[i - 1].speaker !== seg.speaker
        lines.push(showLabel ? `${ts}  ${getDisplayName(seg.speaker)}` : ts)
      } else {
        lines.push(ts)
      }
      lines.push(seg.text.trim(), '')
    }
    downloadBlob(lines.join('\n'), `${baseName}.txt`, 'text/plain')
  }, [segments, transcript?.text, baseName, showHours, hasSpeakers, showSpeakerPerChunk, getDisplayName])

  return {
    tokens,
    segments,
    hasSpeakers,
    showHours,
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
  }
}
