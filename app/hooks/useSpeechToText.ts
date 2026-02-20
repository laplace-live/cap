'use client'

import type { SonioxClient } from '@soniox/speech-to-text-web'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TranscriptionState = 'idle' | 'starting' | 'recording' | 'stopping'

/** A finalized caption segment with its own expiration */
export type CaptionSegment = {
  text: string
  timestamp: number
  language?: string
}

/** Caption data: segments + pending text */
export type CaptionData = {
  segments: CaptionSegment[]
  pendingText: string
  language?: string
}

/** Caption state: original + optional translation */
export type CaptionState = {
  original: CaptionData
  translation: CaptionData
}

/** A caption entry ready for display */
export type CaptionDisplay = {
  text: string
  language?: string
  hasPending: boolean
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** How long to show each caption segment (in milliseconds) */
const SEGMENT_TIMEOUT_MS = 4000

/** Maximum segments to keep (prevents too much text) */
const MAX_SEGMENTS = 2

export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'zh', name: 'Chinese' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'ar', name: 'Arabic' },
  { code: 'ru', name: 'Russian' },
  { code: 'hi', name: 'Hindi' },
] as const

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

const EMPTY_CAPTION: CaptionData = { segments: [], pendingText: '' }

/** Convert caption data to display format */
function buildCaptionDisplay(caption: CaptionData, now: number): CaptionDisplay | null {
  const validSegments = caption.segments.filter(seg => now - seg.timestamp < SEGMENT_TIMEOUT_MS)
  const segmentText = validSegments.map(s => s.text).join('')
  const fullText = segmentText + caption.pendingText

  if (!fullText) return null

  return {
    text: fullText,
    language: caption.language,
    hasPending: caption.pendingText.length > 0,
  }
}

/** Find the earliest segment timestamp */
function getEarliestSegmentTimestamp(captions: CaptionState): number | null {
  let earliest: number | null = null
  for (const caption of [captions.original, captions.translation]) {
    for (const seg of caption.segments) {
      if (earliest === null || seg.timestamp < earliest) {
        earliest = seg.timestamp
      }
    }
  }
  return earliest
}

/** Remove expired segments (returns new object if changed, null otherwise) */
function cleanupExpiredCaption(caption: CaptionData, currentTime: number): CaptionData | null {
  const validSegments = caption.segments.filter(seg => currentTime - seg.timestamp < SEGMENT_TIMEOUT_MS)
  if (validSegments.length !== caption.segments.length) {
    return { ...caption, segments: validSegments }
  }
  return null
}

/** Merge new token data into existing caption data */
function updateCaption(
  existing: CaptionData,
  finalText: string,
  pendingText: string,
  language: string | undefined,
  timestamp: number,
): CaptionData {
  const segments = [...existing.segments]
  if (finalText) {
    segments.push({ text: finalText, timestamp, language })
    while (segments.length > MAX_SEGMENTS) {
      segments.shift()
    }
  }
  return {
    segments,
    pendingText,
    language: language || existing.language,
  }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export type UseSpeechToTextReturn = {
  state: TranscriptionState
  error: string | null
  originalCaption: CaptionDisplay | null
  translationCaption: CaptionDisplay | null
  translationEnabled: boolean
  setTranslationEnabled: (enabled: boolean) => void
  targetLanguage: string
  setTargetLanguage: (lang: string) => void
  handleStart: () => void
  handleStop: () => void
  handleCancel: () => void
}

export function useSpeechToText(): UseSpeechToTextReturn {
  const [state, setState] = useState<TranscriptionState>('idle')
  const [captions, setCaptions] = useState<CaptionState>({
    original: { ...EMPTY_CAPTION },
    translation: { ...EMPTY_CAPTION },
  })
  const [error, setError] = useState<string | null>(null)
  const [translationEnabled, setTranslationEnabled] = useState(false)
  const [targetLanguage, setTargetLanguage] = useState('en')
  const [now, setNow] = useState(() => Date.now())
  const clientRef = useRef<SonioxClient | null>(null)

  // ---- Actions ----

  const handleStart = useCallback(async () => {
    setError(null)
    setCaptions({ original: { ...EMPTY_CAPTION }, translation: { ...EMPTY_CAPTION } })
    setState('starting')

    const { SonioxClient } = await import('@soniox/speech-to-text-web')

    const client = new SonioxClient({
      apiKey: process.env.NEXT_PUBLIC_SONIOX_API_KEY || '',

      onStarted: () => {
        setState('recording')
      },

      onFinished: () => {
        setState('idle')
      },

      onPartialResult: result => {
        const timestamp = Date.now()

        let originalFinal = ''
        let originalPending = ''
        let originalLang: string | undefined
        let translationFinal = ''
        let translationPending = ''
        let translationLang: string | undefined

        for (const token of result.tokens) {
          const text = token.text.trim()
          if (text === '<end>' || text === '<eos>' || text.startsWith('<')) {
            continue
          }

          const isTranslation = token.translation_status === 'translation'

          if (isTranslation) {
            if (token.is_final) translationFinal += token.text
            else translationPending += token.text
            if (token.language) translationLang = token.language
          } else {
            if (token.is_final) originalFinal += token.text
            else originalPending += token.text
            if (token.language) originalLang = token.language
          }
        }

        setCaptions(prev => {
          const newOriginal =
            originalFinal || originalPending
              ? updateCaption(prev.original, originalFinal, originalPending, originalLang, timestamp)
              : prev.original

          const newTranslation =
            translationFinal || translationPending
              ? updateCaption(prev.translation, translationFinal, translationPending, translationLang, timestamp)
              : prev.translation

          return { original: newOriginal, translation: newTranslation }
        })
      },

      onError: (status, message) => {
        setError(`${status}: ${message}`)
        setState('idle')
      },
    })

    clientRef.current = client

    client.start({
      model: 'stt-rt-v3',
      languageHints: ['zh', 'ja', 'en'],
      enableLanguageIdentification: true,
      enableEndpointDetection: true,
      ...(translationEnabled && {
        translation: {
          type: 'one_way' as const,
          target_language: targetLanguage,
        },
      }),
    })
  }, [translationEnabled, targetLanguage])

  const handleStop = useCallback(() => {
    if (clientRef.current) {
      setState('stopping')
      clientRef.current.stop()
    }
  }, [])

  const handleCancel = useCallback(() => {
    if (clientRef.current) {
      clientRef.current.cancel()
      setState('idle')
    }
  }, [])

  // ---- Effects ----

  useEffect(() => {
    return () => {
      if (clientRef.current) {
        clientRef.current.cancel()
      }
    }
  }, [])

  useEffect(() => {
    const earliest = getEarliestSegmentTimestamp(captions)
    if (earliest === null) return

    const expiresAt = earliest + SEGMENT_TIMEOUT_MS
    const delay = Math.max(0, expiresAt - Date.now())

    const timer = setTimeout(() => {
      const currentTime = Date.now()
      setNow(currentTime)

      setCaptions(prev => {
        const newOriginal = cleanupExpiredCaption(prev.original, currentTime)
        const newTranslation = cleanupExpiredCaption(prev.translation, currentTime)

        return newOriginal || newTranslation
          ? {
              original: newOriginal || prev.original,
              translation: newTranslation || prev.translation,
            }
          : prev
      })
    }, delay)

    return () => clearTimeout(timer)
  }, [captions])

  // ---- Derived data ----

  const originalCaption = useMemo(() => buildCaptionDisplay(captions.original, now), [captions.original, now])
  const translationCaption = useMemo(() => buildCaptionDisplay(captions.translation, now), [captions.translation, now])

  return {
    state,
    error,
    originalCaption,
    translationCaption,
    translationEnabled,
    setTranslationEnabled,
    targetLanguage,
    setTargetLanguage,
    handleStart,
    handleStop,
    handleCancel,
  }
}
