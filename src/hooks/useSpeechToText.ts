'use client'

import { MicrophoneSource } from '@soniox/client'
import { useRecording } from '@soniox/react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { SONIOX_DEFAULT_STT_MODEL } from '@/lib/const'

import { useSettings } from '@/stores/useSettings'
import { useTranscript } from '@/stores/useTranscript'

import { buildTranscriptionContext } from '@/components/context-settings'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TranscriptionState = 'idle' | 'starting' | 'recording' | 'stopping'

type CaptionSegment = {
  text: string
  timestamp: number
}

type CaptionData = {
  segments: CaptionSegment[]
  pendingText: string
  language?: string
}

type CaptionState = {
  original: CaptionData
  translation: CaptionData
}

/** A caption entry ready for display */
export type CaptionDisplay = {
  finalizedText: string
  pendingText: string
  language?: string
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** How long to show each caption segment (in milliseconds) */
const SEGMENT_TIMEOUT_MS = 4000

/** Maximum segments to keep (prevents too much text) */
const MAX_SEGMENTS = 2

/** Auto-reconnect: max consecutive retry attempts before giving up */
const MAX_RETRIES = 10

/** Auto-reconnect: base delay in ms (doubled on each attempt) */
const RETRY_BASE_DELAY_MS = 1000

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
const EMPTY_CAPTIONS: CaptionState = { original: { ...EMPTY_CAPTION }, translation: { ...EMPTY_CAPTION } }

function buildCaptionDisplay(caption: CaptionData): CaptionDisplay | null {
  const finalizedText = caption.segments.map(s => s.text).join('')
  const { pendingText } = caption

  if (!finalizedText && !pendingText) return null

  return {
    finalizedText,
    pendingText,
    language: caption.language,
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
  timestamp: number
): CaptionData {
  const segments = [...existing.segments]
  if (finalText) {
    segments.push({ text: finalText, timestamp })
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

export function useSpeechToText() {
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
    sonioxSttModel,
    sttMicDeviceId,
  } = useSettings()

  const sttContext = buildTranscriptionContext({
    domain: sttContextDomain,
    topic: sttContextTopic,
    terms: sttContextTerms,
    text: sttContextText,
  })

  // Build a custom MicrophoneSource only when the user picks a specific input.
  // An empty deviceId means "system default" — let the SDK create its own source.
  // The instance is keyed on deviceId so it is reused across recordings until
  // the user picks a different mic (the SDK calls source.start() / .stop() per session).
  //
  // We use `ideal` (not `exact`) so getUserMedia gracefully falls back to whatever
  // device is available if the saved one has been disconnected. With `exact`, the
  // request would throw OverconstrainedError; the user's selection is preserved
  // and reused automatically once the device reconnects.
  const audioSource = useMemo(() => {
    if (!sttMicDeviceId) return undefined
    return new MicrophoneSource({
      constraints: {
        deviceId: { ideal: sttMicDeviceId },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
        sampleRate: 44100,
      },
    })
  }, [sttMicDeviceId])

  // ---- Auto-reconnect state ----

  const [reconnecting, setReconnecting] = useState(false)
  /** Whether auto-reconnect is armed (true between user start and stop/cancel) */
  const shouldReconnectRef = useRef(false)
  const retryCountRef = useRef(0)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  const recording = useRecording({
    model: sonioxSttModel || SONIOX_DEFAULT_STT_MODEL,
    ...(sttLanguageHints.length > 0 && { language_hints: sttLanguageHints }),
    ...(sttContext && { context: sttContext }),
    ...(audioSource && { source: audioSource }),
    enable_language_identification: true,
    enable_endpoint_detection: true,
    ...(translationEnabled && {
      translation: {
        type: 'one_way' as const,
        target_language: targetLanguage,
      },
    }),
    onConnected: () => {
      retryCountRef.current = 0
      setReconnecting(false)
      setError(null)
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

      if (originalFinal) {
        useTranscript.getState().appendToBuffer(originalFinal)
      }
    },
    onEndpoint: () => {
      useTranscript.getState().markEndpoint()
    },
    onError: err => {
      const statusCode = (err as { statusCode?: number }).statusCode
      const isNonRetryable = statusCode === 400 || statusCode === 401 || statusCode === 402

      if (isNonRetryable) {
        shouldReconnectRef.current = false
        setReconnecting(false)
        setError(err.message)
        return
      }

      if (shouldReconnectRef.current && retryCountRef.current < MAX_RETRIES) {
        const attempt = retryCountRef.current + 1
        const delay = RETRY_BASE_DELAY_MS * 2 ** retryCountRef.current
        retryCountRef.current = attempt
        setReconnecting(true)
        setError(`Connection interrupted, reconnecting (${attempt}/${MAX_RETRIES})…`)
        retryTimerRef.current = setTimeout(() => {
          recording.start()
        }, delay)
      } else {
        shouldReconnectRef.current = false
        setReconnecting(false)
        setError(
          retryCountRef.current >= MAX_RETRIES
            ? `Connection lost after ${MAX_RETRIES} attempts. Please try again.`
            : err.message
        )
      }
    },
  })

  // ---- Derived state ----

  const state: TranscriptionState = useMemo(() => {
    if (reconnecting) return 'starting'
    switch (recording.state) {
      case 'recording':
      case 'paused':
        return 'recording'
      case 'starting':
      case 'connecting':
        return 'starting'
      case 'stopping':
        return 'stopping'
      default:
        return 'idle'
    }
  }, [recording.state, reconnecting])

  // ---- Actions ----

  const handleStart = () => {
    setError(null)
    setCaptions(EMPTY_CAPTIONS)
    shouldReconnectRef.current = true
    retryCountRef.current = 0
    recording.start()
  }

  const handleStop = () => {
    shouldReconnectRef.current = false
    clearTimeout(retryTimerRef.current)
    setReconnecting(false)
    void recording.stop()
  }

  const handleCancel = () => {
    shouldReconnectRef.current = false
    clearTimeout(retryTimerRef.current)
    setReconnecting(false)
    recording.cancel()
  }

  // Clean up retry timer on unmount
  useEffect(() => {
    return () => clearTimeout(retryTimerRef.current)
  }, [])

  // ---- Segment expiry ----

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
          ? {
              original: newOriginal || prev.original,
              translation: newTranslation || prev.translation,
            }
          : prev
      })
    }, delay)

    return () => clearTimeout(timer)
  }, [captions])

  // ---- Display ----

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
  }
}
