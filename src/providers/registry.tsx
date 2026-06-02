// src/providers/registry.tsx
// Central registry that maps the active provider id (from settings) to
// the corresponding adapter. Hooks below subscribe to settings so swapping
// the active provider in the store triggers a re-render through React.

import type { ReactNode } from 'react'

import type { ProviderId } from '@/stores/useSettings'
import type { AsyncTranscriptionProvider, StreamingSttProvider } from './types'

import { useSettings } from '@/stores/useSettings'

import { sonioxAsyncProvider, sonioxStreamingProvider } from './soniox'

// ---------------------------------------------------------------------------
// Provider maps — Phase 1: Soniox only.
// Phase 2+ adds entries here without touching anything else.
// ---------------------------------------------------------------------------

export const STREAMING_PROVIDERS: Partial<Record<ProviderId, StreamingSttProvider>> = {
  soniox: sonioxStreamingProvider,
}

export const ASYNC_PROVIDERS: Partial<Record<ProviderId, AsyncTranscriptionProvider>> = {
  soniox: sonioxAsyncProvider,
}

// Fallback provider used when the active id from settings has no adapter
// registered yet (e.g. a Phase 2+ provider persisted before it shipped).
const DEFAULT_PROVIDER_ID: ProviderId = 'soniox'

export function getStreamingProvider(id: ProviderId): StreamingSttProvider {
  const p = STREAMING_PROVIDERS[id] ?? STREAMING_PROVIDERS[DEFAULT_PROVIDER_ID]
  if (!p) throw new Error(`No streaming provider registered for id "${id}" or default "${DEFAULT_PROVIDER_ID}"`)
  if (!STREAMING_PROVIDERS[id])
    console.warn(`No streaming provider for "${id}", falling back to "${DEFAULT_PROVIDER_ID}"`)
  return p
}

export function getAsyncProvider(id: ProviderId): AsyncTranscriptionProvider {
  const p = ASYNC_PROVIDERS[id] ?? ASYNC_PROVIDERS[DEFAULT_PROVIDER_ID]
  if (!p) throw new Error(`No async provider registered for id "${id}" or default "${DEFAULT_PROVIDER_ID}"`)
  if (!ASYNC_PROVIDERS[id]) console.warn(`No async provider for "${id}", falling back to "${DEFAULT_PROVIDER_ID}"`)
  return p
}

// ---------------------------------------------------------------------------
// React hooks
// ---------------------------------------------------------------------------

export function useActiveStreamingProvider(): StreamingSttProvider {
  const id = useSettings(s => s.activeSttProviderId)
  return getStreamingProvider(id)
}

export function useActiveAsyncProvider(): AsyncTranscriptionProvider {
  const id = useSettings(s => s.activeAsyncProviderId)
  return getAsyncProvider(id)
}

// ---------------------------------------------------------------------------
// Wrapper component — renders the active streaming provider's required
// React context (e.g. <SonioxProvider>). Used at the top of SpeechToText.
// ---------------------------------------------------------------------------

export function ActiveStreamingProviderWrapper({ children }: { children: ReactNode }) {
  const provider = useActiveStreamingProvider()
  const Wrapper = provider.Wrapper
  return <Wrapper>{children}</Wrapper>
}

/** Lists of registered providers, for use in settings dropdowns. */
export function listStreamingProviders(): StreamingSttProvider[] {
  return Object.values(STREAMING_PROVIDERS).filter((p): p is StreamingSttProvider => !!p)
}

export function listAsyncProviders(): AsyncTranscriptionProvider[] {
  return Object.values(ASYNC_PROVIDERS).filter((p): p is AsyncTranscriptionProvider => !!p)
}
