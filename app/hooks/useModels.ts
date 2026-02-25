import useSWR from 'swr'

type ModelsResponse = {
  data: Array<{ id: string }>
}

export function useModels(endpoint: string, apiKey: string) {
  const { data, error, isLoading } = useSWR(
    endpoint && apiKey ? [`${endpoint}/models`, apiKey] : null,
    async ([url, key]: [string, string]) => {
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${key}` },
      })
      if (!resp.ok) throw new Error(`${resp.status}`)
      const json = (await resp.json()) as ModelsResponse
      if (!json.data || !Array.isArray(json.data)) return []
      return json.data.map(m => m.id).sort()
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 60_000,
      errorRetryCount: 1,
    }
  )

  return {
    models: data ?? [],
    isModelsLoading: isLoading,
    isModelsError: !!error,
  }
}
