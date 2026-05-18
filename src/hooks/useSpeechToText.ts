'use client'

import { MicrophoneSource } from '@soniox/client'
import { useRecording } from '@soniox/react'
import { useEffect, useMemo, useState } from 'react'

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

/** SDK auto-reconnect: max consecutive retry attempts before giving up */
const MAX_RECONNECT_ATTEMPTS = 10

/** SDK auto-reconnect: base delay in ms (exponentially backed off per attempt) */
const RECONNECT_BASE_DELAY_MS = 1000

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
  // We use `exact` (not `ideal`) because Chrome silently substitutes the system
  // default device when `deviceId: { ideal }` is set, ignoring the requested id
  // entirely. With `exact`, getUserMedia honors the selection; if the device has
  // been disconnected it throws OverconstrainedError, which surfaces as a recording
  // error and the upstream UI already shows a "Selected microphone is no longer
  // available" banner so the user can switch back to system default.
  const audioSource = useMemo(() => {
    if (!sttMicDeviceId) return undefined
    return new MicrophoneSource({
      constraints: {
        deviceId: { exact: sttMicDeviceId },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
        sampleRate: 44100,
      },
    })
  }, [sttMicDeviceId])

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
    // Built-in reconnection: SDK tears down only the WebSocket on retriable
    // errors (ConnectionError, NetworkError) while keeping the mic stream
    // running and buffering audio across the reconnect window.
    auto_reconnect: true,
    max_reconnect_attempts: MAX_RECONNECT_ATTEMPTS,
    reconnect_base_delay_ms: RECONNECT_BASE_DELAY_MS,
    onConnected: () => {
      setError(null)
    },
    onReconnecting: event => {
      setError(`Connection interrupted, reconnecting (${event.attempt}/${event.max_attempts})…`)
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
    // SDK only fires onError for terminal failures: either a non-retriable
    // error (Auth/BadRequest/Quota) or after `max_reconnect_attempts` retries
    // on a retriable error are exhausted.
    onError: err => {
      setError(err.message)
    },
  })

  // ---- Derived state ----

  const state: TranscriptionState = useMemo(() => {
    switch (recording.state) {
      case 'recording':
      case 'paused':
        return 'recording'
      case 'starting':
      case 'connecting':
      case 'reconnecting':
        return 'starting'
      case 'stopping':
        return 'stopping'
      default:
        return 'idle'
    }
  }, [recording.state])

  // ---- Actions ----

  const handleStart = () => {
    setError(null)
    setCaptions(EMPTY_CAPTIONS)
    recording.start()
  }

  const handleStop = () => {
    void recording.stop()
  }

  const handleCancel = () => {
    recording.cancel()
  }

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
