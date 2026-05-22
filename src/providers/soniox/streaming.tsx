// src/providers/soniox/streaming.tsx
import { MicrophoneSource } from '@soniox/client'
import { SonioxProvider, useRecording } from '@soniox/react'
import { useMemo } from 'react'

import type { StreamingSession, StreamingStartOpts, StreamingSttProvider, TranscriptionState } from '../types'

import { SONIOX_DEFAULT_STT_MODEL } from '@/lib/const'

import { useSettings } from '@/stores/useSettings'

import { listSonioxModels } from './async'
import { SONIOX_INFO, SONIOX_STREAMING_CAPABILITIES } from './info'

const MAX_RECONNECT_ATTEMPTS = 10
const RECONNECT_BASE_DELAY_MS = 1000

// Stable reference so SonioxProvider doesn't re-initialize on every render.
const getConfig = async () => ({ api_key: useSettings.getState().providers.soniox?.apiKey ?? '' })

function SonioxStreamingWrapper({ children }: { children: React.ReactNode }) {
  return <SonioxProvider config={getConfig}>{children}</SonioxProvider>
}

function mapRecordingState(state: string): TranscriptionState {
  switch (state) {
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
}

function useSonioxSession(opts: StreamingStartOpts): StreamingSession {
  // Build a custom MicrophoneSource only when the user picks a specific input.
  // Empty deviceId means "system default" — let the SDK create its own source.
  // We use `exact` (not `ideal`) because Chrome silently substitutes the system
  // default device when `deviceId: { ideal }` is set, ignoring the requested id.
  const audioSource = useMemo(() => {
    if (!opts.micDeviceId) return undefined
    return new MicrophoneSource({
      constraints: {
        deviceId: { exact: opts.micDeviceId },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
        sampleRate: 44100,
      },
    })
  }, [opts.micDeviceId])

  const recording = useRecording({
    model: opts.model || SONIOX_DEFAULT_STT_MODEL,
    ...(opts.languageHints?.length && { language_hints: opts.languageHints }),
    ...(opts.context && { context: opts.context }),
    ...(audioSource && { source: audioSource }),
    enable_language_identification: true,
    enable_endpoint_detection: true,
    ...(opts.translationEnabled &&
      opts.targetLanguage && {
        translation: { type: 'one_way' as const, target_language: opts.targetLanguage },
      }),
    auto_reconnect: true,
    max_reconnect_attempts: MAX_RECONNECT_ATTEMPTS,
    reconnect_base_delay_ms: RECONNECT_BASE_DELAY_MS,
    onConnected: () => opts.onConnected?.(),
    onReconnecting: event => opts.onReconnecting?.({ attempt: event.attempt, maxAttempts: event.max_attempts }),
    onResult: result =>
      opts.onResult({
        tokens: result.tokens.map(t => ({
          text: t.text,
          start_ms: t.start_ms ?? 0,
          end_ms: t.end_ms ?? 0,
          confidence: t.confidence,
          is_final: t.is_final,
          speaker: t.speaker ?? null,
          language: t.language ?? null,
          translation_status: t.translation_status ?? null,
        })),
      }),
    onEndpoint: () => opts.onEndpoint?.(),
    onError: err => opts.onError?.({ message: err.message }),
  })

  return {
    state: mapRecordingState(recording.state),
    start: () => recording.start(),
    stop: () => recording.stop(),
    cancel: () => recording.cancel(),
  }
}

export const sonioxStreamingProvider: StreamingSttProvider = {
  info: SONIOX_INFO,
  capabilities: SONIOX_STREAMING_CAPABILITIES,
  defaultModel: SONIOX_DEFAULT_STT_MODEL,
  Wrapper: SonioxStreamingWrapper,
  useSession: useSonioxSession,
  listModels: listSonioxModels,
}
