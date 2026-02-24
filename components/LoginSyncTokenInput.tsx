'use client'

import { IconCopy, IconRefresh, IconSearch, IconTrash, IconX } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Loading } from '@/components/ui/loading'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip } from '@/components/ui/tooltip'

import { useCopyToClipboard } from '@/app/hooks/use-copy-to-clipboard'
import { useDebouncedValue } from '@/app/hooks/useDebouncedValue'
import useLoginSyncDryrun from '@/app/hooks/useLoginSyncDryrun'
import { useSettings } from '@/app/hooks/useSettings'

export function LoginSyncTokenInput() {
  const [open, setOpen] = useState(false)
  const [tokenInput, setTokenInput] = useState('')
  const { copyToClipboard } = useCopyToClipboard()

  const {
    loginSyncToken: activeToken,
    setLoginSyncToken: setActiveToken,
    loginSyncTokenHistory: tokenHistory,
    setLoginSyncTokenHistory: setTokenHistory,
  } = useSettings()

  const [debouncedTokenInput] = useDebouncedValue(tokenInput, 400)
  const { dataFromLoginSyncDryrun, isLoginSyncDryrunLoading, isLoginSyncDryrunValidating, isLoginSyncDryrunError } =
    useLoginSyncDryrun(debouncedTokenInput, '')

  const {
    dataFromLoginSyncDryrun: activeTokenData,
    isLoginSyncDryrunLoading: activeTokenLoading,
    isLoginSyncDryrunValidating: activeTokenValidating,
    loginSyncDryrunMutate: activeTokenMutate,
  } = useLoginSyncDryrun(activeToken, '')

  const activeTokenInfo = tokenHistory.find(item => item.token === activeToken)
  const filteredTokenHistory = tokenHistory.filter(item => item.token !== activeToken)

  useEffect(() => {
    if (activeTokenData?.code === 0 && activeTokenInfo) {
      const updatedInfo = {
        ...activeTokenInfo,
        uname: activeTokenData.data.uname,
      }

      if (updatedInfo.uname !== activeTokenInfo.uname) {
        setTokenHistory(prev => prev.map(item => (item.token === activeToken ? updatedInfo : item)))
      }
    }
  }, [activeTokenData, activeTokenInfo, activeToken, setTokenHistory])

  return (
    <div className='space-y-2'>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <div
            role='button'
            tabIndex={0}
            className='focus-ring flex cursor-default flex-wrap gap-1 rounded-md border border-fg/30 p-1 text-sm data-[state=open]:border-ac'
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.click()
              }
            }}
          >
            {activeTokenInfo ? (
              <div className='flex w-full items-center justify-between rounded-sm border border-fg/30 bg-bg/40 px-2 py-1 shadow-xs'>
                <div className='grid items-center'>
                  <div className='text-sm'>{activeTokenInfo.uname || 'Unknown'}</div>
                  <div className='truncate text-xs opacity-60'>UID:{activeTokenInfo.uid}</div>
                </div>
                <div className='flex items-center'>
                  <Tooltip label='Copy token'>
                    <Button
                      className='p-1 opacity-50 hover:opacity-100'
                      variant='link'
                      onClick={e => {
                        e.stopPropagation()
                        copyToClipboard(activeTokenInfo.token)
                        toast.success('Token copied to clipboard', {
                          id: 'login-sync-token-copy',
                        })
                      }}
                    >
                      <IconCopy size='1rem' />
                    </Button>
                  </Tooltip>
                  <Tooltip label='Refresh status'>
                    <Button
                      className='p-1 opacity-50 hover:opacity-100'
                      variant='link'
                      onClick={e => {
                        e.stopPropagation()
                        activeTokenMutate()
                      }}
                      disabled={
                        isLoginSyncDryrunLoading ||
                        isLoginSyncDryrunValidating ||
                        activeTokenLoading ||
                        activeTokenValidating
                      }
                    >
                      {isLoginSyncDryrunLoading ||
                      isLoginSyncDryrunValidating ||
                      activeTokenLoading ||
                      activeTokenValidating ? (
                        <Loading size='1rem' />
                      ) : (
                        <IconRefresh size='1rem' />
                      )}
                    </Button>
                  </Tooltip>
                  <Button
                    className='-mr-1 p-1 opacity-50 hover:opacity-100'
                    variant='link'
                    onClick={e => {
                      e.stopPropagation()
                      setActiveToken('')
                    }}
                  >
                    <IconX size='1rem' />
                  </Button>
                </div>
              </div>
            ) : (
              <div className='px-1.5 py-0.5 text-fg/40'>Select or add a sync token</div>
            )}
          </div>
        </PopoverTrigger>
        <PopoverContent className='max-h-[min(var(--radix-popover-content-available-height),350px)] w-(--radix-popover-trigger-width) p-0'>
          <div className='relative z-50 shadow-border-b'>
            <InputGroup className='border-none shadow-none has-[[data-slot=input-group-control]:focus-visible]:ring-0'>
              <InputGroupInput
                placeholder='Enter a new sync token'
                value={tokenInput}
                onChange={e => setTokenInput(e.target.value)}
                type='text'
                className='font-mono'
              />
              <InputGroupAddon>
                <IconSearch />
              </InputGroupAddon>
            </InputGroup>
          </div>
          <ScrollArea
            className='z-40'
            viewportProps={{
              className: 'max-h-[calc(min(var(--radix-popover-content-available-height),350px)-40px-5px)]',
            }}
          >
            <div>
              {tokenInput && isLoginSyncDryrunError && (
                <div className='p-2 text-rose-500 text-sm'>Validation failed</div>
              )}
              {tokenInput && !dataFromLoginSyncDryrun && isLoginSyncDryrunLoading && (
                <div className='flex items-center gap-2 px-3 py-2 text-fg/60 text-sm'>
                  <Loading size='1rem' />
                  Validating...
                </div>
              )}
              {tokenInput && dataFromLoginSyncDryrun && tokenHistory.some(item => item.token === tokenInput) && (
                <div className='p-2 text-amber-500/60 text-sm'>This token already exists</div>
              )}
              {tokenInput &&
                dataFromLoginSyncDryrun &&
                dataFromLoginSyncDryrun.code === 0 &&
                !tokenHistory.some(item => item.token === tokenInput) && (
                  <button
                    type='button'
                    className='flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-ac/10'
                    onClick={() => {
                      const newToken = {
                        token: tokenInput.trim(),
                        uname: dataFromLoginSyncDryrun.data.uname,
                        uid: dataFromLoginSyncDryrun.data.fetcher?.toString(),
                        addedDate: Date.now(),
                      }

                      setTokenHistory(prev => {
                        if (prev.some(item => item.token === newToken.token)) {
                          return prev
                        }
                        return [...prev, newToken]
                      })
                      setActiveToken(newToken.token)
                      setTokenInput('')
                      setOpen(false)
                    }}
                  >
                    <div className='grid w-full items-center'>
                      <div>{dataFromLoginSyncDryrun.data.uname}</div>
                      <div className='truncate text-xs opacity-60'>UID:{dataFromLoginSyncDryrun.data.fetcher}</div>
                    </div>
                  </button>
                )}
              {tokenInput &&
                dataFromLoginSyncDryrun &&
                dataFromLoginSyncDryrun.code !== 0 &&
                !tokenHistory.some(item => item.token === tokenInput) && (
                  <div className='p-2 text-rose-500 text-sm'>
                    {(() => {
                      switch (dataFromLoginSyncDryrun.code) {
                        case 404:
                          return 'Sync token not found, please check login status and re-sync'
                        case -101:
                          return 'Sync token not logged in, please check login status and re-sync'
                        default:
                          return `Unknown error ${dataFromLoginSyncDryrun.code}${
                            dataFromLoginSyncDryrun.message ? `: ${dataFromLoginSyncDryrun.message}` : ''
                          }`
                      }
                    })()}
                  </div>
                )}
              {filteredTokenHistory.length > 0 &&
                filteredTokenHistory.map(item => (
                  <div
                    role='button'
                    tabIndex={0}
                    key={item.token}
                    className='focus-ring flex cursor-default items-center gap-2 px-3 py-2 hover:bg-ac/10'
                    onClick={() => {
                      setActiveToken(item.token)
                      setOpen(false)
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        e.currentTarget.click()
                      }
                    }}
                  >
                    <div className='grid w-full items-center'>
                      <div className='text-sm'>{item.uname || 'Unknown'}</div>
                      <div className='truncate text-xs opacity-60'>UID:{item.uid}</div>
                    </div>
                    <Button
                      onClick={e => {
                        e.stopPropagation()
                        setTokenHistory(prev => prev.filter(t => t.token !== item.token))
                      }}
                      className='p-1.5'
                      size='sm'
                      aria-label='Remove'
                    >
                      <IconTrash className='size-4' />
                    </Button>
                  </div>
                ))}
            </div>
          </ScrollArea>
        </PopoverContent>
      </Popover>

      {activeToken && !isLoginSyncDryrunValidating && !activeTokenValidating && activeTokenData && (
        <div className='text-sm'>
          {(() => {
            switch (activeTokenData.code) {
              case 0:
                return (
                  <span className='flex items-center text-green-500'>
                    Token active: <code className='ml-1'>{activeTokenData.data.uname}</code>
                  </span>
                )
              case 404:
                return <span className='text-rose-500'>Token not found, please check login status and re-sync</span>
              case -101:
                return (
                  <span className='text-orange-500'>Token not logged in, please check login status and re-sync</span>
                )
              default:
                return (
                  <span className='text-rose-500'>
                    Unknown error {activeTokenData.code}
                    {activeTokenData.message && `: ${activeTokenData.message}`}
                  </span>
                )
            }
          })()}
        </div>
      )}
    </div>
  )
}
