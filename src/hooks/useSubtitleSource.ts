'use client'

import { useCallback, useState } from 'react'
import { toast } from 'sonner'

import type { TranscriptResult } from '@/hooks/useAsyncTranscription'

import { type BilibiliSubtitleJson, isBilibiliSubtitle, parseBilibiliSubtitle } from '@/lib/bilibili-subtitle'
import { parseSRT } from '@/lib/srt'

function parseJsonSubtitle(text: string, id: string) {
  const data = JSON.parse(text)
  if (isBilibiliSubtitle(data)) {
    const tokens = parseBilibiliSubtitle(data)
    return {
      preserveSegments: true,
      transcript: { id, text: tokens.map(t => t.text).join(''), tokens } as TranscriptResult,
    }
  }
  const result = data as TranscriptResult
  return {
    preserveSegments: false,
    transcript: {
      id: result.id ?? id,
      text: result.text ?? '',
      tokens: result.tokens ?? [],
    } as TranscriptResult,
  }
}

function parseSrtSubtitle(text: string, id: string) {
  const tokens = parseSRT(text)
  return {
    preserveSegments: true,
    transcript: { id, text: tokens.map(t => t.text).join(''), tokens } as TranscriptResult,
  }
}

export function useSubtitleSource() {
  const [sourceName, setSourceName] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<TranscriptResult | null>(null)
  const [preserveSegments, setPreserveSegments] = useState(false)

  const applyParsed = useCallback((result: { preserveSegments: boolean; transcript: TranscriptResult }) => {
    setPreserveSegments(result.preserveSegments)
    setTranscript(result.transcript)
  }, [])

  const clear = useCallback(() => {
    setSourceName(null)
    setTranscript(null)
    setPreserveSegments(false)
  }, [])

  const loadFile = useCallback(
    (file: File) => {
      setSourceName(file.name)
      const isJson = file.name.endsWith('.json')
      file.text().then(text => {
        try {
          applyParsed(
            isJson
              ? parseJsonSubtitle(text, `local-${file.name}-${Date.now()}`)
              : parseSrtSubtitle(text, `local-${file.name}-${Date.now()}`)
          )
        } catch {
          toast.error('Failed to parse subtitle file')
          clear()
        }
      })
    },
    [applyParsed, clear]
  )

  const loadUrl = useCallback(
    (url: string) => {
      const name = url.split('/').pop()?.split('?')[0] || 'Remote subtitle'
      const isJson = name.endsWith('.json')
      setSourceName(name)
      fetch(url)
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.text()
        })
        .then(text => {
          applyParsed(
            isJson
              ? parseJsonSubtitle(text, `remote-${name}-${Date.now()}`)
              : parseSrtSubtitle(text, `remote-${name}-${Date.now()}`)
          )
        })
        .catch(err => {
          toast.error(`Failed to fetch subtitle: ${err.message}`)
          clear()
        })
    },
    [applyParsed, clear]
  )

  /**
   * Load a Bilibili subtitle JSON that was already fetched and parsed
   * upstream — used by the helper-bridge import flow where the body is
   * delivered through `postMessage` rather than `fetch` (CORS forces the
   * fetch to happen inside the player iframe).
   */
  const loadBilibiliSubtitle = useCallback(
    (sourceLabel: string, data: BilibiliSubtitleJson) => {
      try {
        const tokens = parseBilibiliSubtitle(data)
        setSourceName(sourceLabel)
        applyParsed({
          preserveSegments: true,
          transcript: {
            id: `bili-${sourceLabel}-${Date.now()}`,
            text: tokens.map(t => t.text).join(''),
            tokens,
          },
        })
      } catch {
        toast.error('Failed to parse Bilibili subtitle')
        clear()
      }
    },
    [applyParsed, clear]
  )

  return { transcript, sourceName, preserveSegments, loadFile, loadUrl, loadBilibiliSubtitle, clear }
}
