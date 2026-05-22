'use client'

import { useEffect, useMemo, useState } from 'react'

import type { CaptionDisplay, TranscriptionState } from '@/providers/types'

import { useSettings } from '@/stores/useSettings'
import { useTranscript } from '@/stores/useTranscript'

import { buildTranscriptionContext } from '@/components/context-settings'

import { useActiveStreamingProvider } from '@/providers/registry'

// Re-exports for component-layer consumers.
export type { CaptionDisplay, TranscriptionState } from '@/providers/types'

// ---------------------------------------------------------------------------
// Caption presentation types and helpers (unchanged behaviour)
// ---------------------------------------------------------------------------

type CaptionSegment = { text: string; timestamp: number }
type CaptionData = { segments: CaptionSegment[]; pendingText: string; language?: string }
type CaptionState = { original: CaptionData; translation: CaptionData }

const SEGMENT_TIMEOUT_MS = 4000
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

const EMPTY_CAPTION: CaptionData = { segments: [], pendingText: '' }
const EMPTY_CAPTIONS: CaptionState = { original: { ...EMPTY_CAPTION }, translation: { ...EMPTY_CAPTION } }

function buildCaptionDisplay(caption: CaptionData): CaptionDisplay | null {
  const finalizedText = caption.segments.map(s => s.text).join('')
  const { pendingText } = caption
  if (!finalizedText && !pendingText) return null
  return { finalizedText, pendingText, language: caption.language }
}

function getEarliestSegmentTimestamp(captions: CaptionState): number | null {
  let earliest: number | null = null
  for (const caption of [captions.original, captions.translation]) {
    for (const seg of caption.segments) {
      if (earliest === null || seg.timestamp < earliest) earliest = seg.timestamp
    }
  }
  return earliest
}

function cleanupExpiredCaption(caption: CaptionData, currentTime: number): CaptionData | null {
  const validSegments = caption.segments.filter(seg => currentTime - seg.timestamp < SEGMENT_TIMEOUT_MS)
  if (validSegments.length !== caption.segments.length) return { ...caption, segments: validSegments }
  return null
}

function updateCaption(
  existing: CaptionData,
  finalText: string,
  pendingText: string,
  language: string | undefined,
  timestamp: number
): CaptionData {
  const segments = [...existing.segments]
  if (finalText) {
    segments.push({ text: finalText, timestamp })
    while (segments.length > MAX_SEGMENTS) segments.shift()
  }
  return { segments, pendingText, language: language || existing.language }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useSpeechToText() {
  const provider = useActiveStreamingProvider()
  const [captions, setCaptions] = useState<CaptionState>(EMPTY_CAPTIONS)
  const [error, setError] = useState<string | null>(null)
  const {
    translationEnabled,
    setTranslationEnabled,
    targetLanguage,
    setTargetLanguage,
    sttLanguageHints,
    sttContextDomain,
    sttContextTopic,
    sttContextTerms,
    sttContextText,
    sttMicDeviceId,
    activeSttProviderId,
    providers,
  } = useSettings()

  const sttContext = buildTranscriptionContext({
    domain: sttContextDomain,
    topic: sttContextTopic,
    terms: sttContextTerms,
    text: sttContextText,
  })

  const model = providers[activeSttProviderId]?.sttModel || provider.defaultModel

  // Provider capability gates — pass features only if the provider supports them.
  const caps = provider.capabilities
  const effectiveTranslation = translationEnabled && caps.translation

  const session = provider.useSession({
    model,
    ...(caps.languageHints && sttLanguageHints.length > 0 && { languageHints: sttLanguageHints }),
    ...(caps.context && sttContext && { context: sttContext }),
    ...(caps.translation && {
      translationEnabled: effectiveTranslation,
      targetLanguage,
    }),
    micDeviceId: sttMicDeviceId || undefined,
    onConnected: () => setError(null),
    onReconnecting: event => {
      setError(`Connection interrupted, reconnecting (${event.attempt}/${event.maxAttempts})…`)
    },
    onResult: result => {
      const timestamp = Date.now()
      let originalFinal = ''
      let originalPending = ''
      let originalLang: string | undefined
      let translationFinal = ''
      let translationPending = ''
      let translationLang: string | undefined

      for (const token of result.tokens) {
        const text = token.text.trim()
        if (text === '<end>' || text === '<eos>' || text.startsWith('<')) continue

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

      if (originalFinal) useTranscript.getState().appendToBuffer(originalFinal)
    },
    onEndpoint: () => useTranscript.getState().markEndpoint(),
    onError: err => setError(err.message),
  })

  const state: TranscriptionState = useMemo(() => session.state, [session.state])

  const handleStart = () => {
    setError(null)
    setCaptions(EMPTY_CAPTIONS)
    session.start()
  }

  const handleStop = () => {
    void session.stop()
  }

  const handleCancel = () => {
    session.cancel()
  }

  useEffect(() => {
    const earliest = getEarliestSegmentTimestamp(captions)
    if (earliest === null) return

    const expiresAt = earliest + SEGMENT_TIMEOUT_MS
    const delay = Math.max(0, expiresAt - Date.now())

    const timer = setTimeout(() => {
      const currentTime = Date.now()
      setCaptions(prev => {
        const newOriginal = cleanupExpiredCaption(prev.original, currentTime)
        const newTranslation = cleanupExpiredCaption(prev.translation, currentTime)
        return newOriginal || newTranslation
          ? { original: newOriginal || prev.original, translation: newTranslation || prev.translation }
          : prev
      })
    }, delay)

    return () => clearTimeout(timer)
  }, [captions])

  const originalCaption = useMemo(() => buildCaptionDisplay(captions.original), [captions.original])
  const translationCaption = useMemo(() => buildCaptionDisplay(captions.translation), [captions.translation])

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
    /** Exposed for the UI to decide which controls to disable. */
    capabilities: caps,
  }
}
