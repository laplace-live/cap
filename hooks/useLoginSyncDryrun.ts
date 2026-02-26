import type { BilibiliInternal } from '@laplace.live/internal'
import useSWR from 'swr'

import { WORKERS_BASE_URL } from '@/lib/const'

const endpoint = `${WORKERS_BASE_URL}/bilibili/validate-login-sync-v2`

type LoginSyncDryrunBody = {
  token: string
  loginSyncServer?: string
}

const fetcher = async ([url, body]: [string, LoginSyncDryrunBody]) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw new Error('An error occurred while fetching login sync data')
  }
  return response.json() as Promise<BilibiliInternal.HTTPS.Prod.Nav>
}

function useLoginSyncDryrun(syncToken: string, syncServer: string) {
  const token = syncToken.trim()
  const body: LoginSyncDryrunBody = {
    token: token || '',
    ...(syncServer && { loginSyncServer: syncServer }),
  }

  const { data, error, isLoading, mutate, isValidating } = useSWR(token ? [endpoint, body] : null, fetcher, {
    refreshInterval: 0,
    revalidateOnFocus: false,
  })

  return {
    dataFromLoginSyncDryrun: data,
    isLoginSyncDryrunLoading: isLoading,
    isLoginSyncDryrunError: error,
    isLoginSyncDryrunValidating: isValidating,
    loginSyncDryrunMutate: mutate,
  }
}

export default useLoginSyncDryrun
