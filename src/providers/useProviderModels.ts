'use client'

import useSWR from 'swr'

import type { AsyncTranscriptionProvider, StreamingSttProvider } from './types'

import { type ProviderId, useSettings } from '@/stores/useSettings'

type ModelOption = { id: string; label: string }

type AnyProvider = StreamingSttProvider | AsyncTranscriptionProvider

function staticFallback(provider: AnyProvider): ModelOption[] {
  return provider.availableModels ?? [{ id: provider.defaultModel, label: provider.defaultModel }]
}

/**
 * Fetch the model list from a provider's `listModels()` if available, with
 * SWR caching keyed on provider + apiKey. Falls back to the provider's static
 * `availableModels` (or the default model alone) when the dynamic call returns
 * empty / hasn't run yet.
 */
export function useProviderModels(provider: AnyProvider): { models: ModelOption[]; isLoading: boolean } {
  const apiKey = useSettings(s => s.providers[provider.info.id as ProviderId]?.apiKey ?? '')

  const canFetch = !!provider.listModels && (!provider.info.needsApiKey || !!apiKey)

  const { data, isLoading } = useSWR(
    canFetch ? ['provider-models', provider.info.id, apiKey] : null,
    () => provider.listModels?.() ?? Promise.resolve([] as ModelOption[]),
    {
      revalidateOnFocus: false,
      dedupingInterval: 60_000,
      errorRetryCount: 1,
    }
  )

  const models = data && data.length > 0 ? data : staticFallback(provider)
  return { models, isLoading }
}
