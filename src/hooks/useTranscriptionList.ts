'use client'

import useSWR from 'swr'

import { useSettings } from '@/stores/useSettings'

import { useActiveAsyncProvider } from '@/providers/registry'

const SWR_KEY_PREFIX = 'transcriptions:'

export function useTranscriptionList() {
  const provider = useActiveAsyncProvider()
  const activeId = useSettings(s => s.activeAsyncProviderId)
  const apiKey = useSettings(s => s.providers[s.activeAsyncProviderId]?.apiKey ?? '')

  // Only fetch when the active provider needs (and has) credentials.
  const enabled = !provider.info.needsApiKey || !!apiKey

  const { data, error, isLoading, isValidating, mutate } = useSWR(
    enabled ? [SWR_KEY_PREFIX + activeId, apiKey] : null,
    () => provider.listJobs()
  )

  return {
    transcriptions: data ?? [],
    isLoading,
    isValidating,
    error: error as Error | undefined,
    mutate,
  }
}
