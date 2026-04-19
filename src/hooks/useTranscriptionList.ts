'use client'

import useSWR from 'swr'

import { useSettings } from '@/stores/useSettings'

import { listTranscriptions } from '@/hooks/useAsyncTranscription'

const SWR_KEY = 'soniox-transcriptions'

export function useTranscriptionList() {
  const sonioxApiKey = useSettings(s => s.sonioxApiKey)

  const { data, error, isLoading, isValidating, mutate } = useSWR(
    sonioxApiKey ? [SWR_KEY, sonioxApiKey] : null,
    ([, apiKey]) => listTranscriptions(apiKey)
  )

  return {
    transcriptions: data ?? [],
    isLoading,
    isValidating,
    error: error as Error | undefined,
    mutate,
  }
}
