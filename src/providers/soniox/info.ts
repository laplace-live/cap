// src/providers/soniox/info.ts
import type { ProviderCapabilities, ProviderInfo } from '../types'

export const SONIOX_INFO: ProviderInfo = {
  id: 'soniox',
  label: 'Soniox',
  needsApiKey: true,
  configFields: [
    {
      key: 'apiKey',
      label: 'Soniox API Key',
      type: 'apiKey',
      placeholder: 'Enter your Soniox API key',
      description: 'Get one from https://console.soniox.com',
    },
  ],
}

export const SONIOX_STREAMING_CAPABILITIES: ProviderCapabilities = {
  translation: true,
  diarization: false, // Streaming Soniox doesn't expose diarization the same way as async
  languageHints: true,
  languageId: true,
  context: true,
  endpointDetection: true,
  serverHistory: false, // streaming has no concept of history
}

export const SONIOX_ASYNC_CAPABILITIES: ProviderCapabilities = {
  translation: false, // not exposed in async flow currently
  diarization: true,
  languageHints: true,
  languageId: true,
  context: true,
  endpointDetection: false,
  serverHistory: true,
  maxDurationSec: 5 * 60 * 60, // 5 hour limit
}
