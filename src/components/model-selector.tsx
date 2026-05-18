'use client'

import { IconCheck, IconChevronDown } from '@tabler/icons-react'
import { useRef, useState } from 'react'

import { cn } from '@/lib/cn'

import { useModels } from '@/hooks/useModels'

import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner-logo'

interface ModelSelectorProps {
  endpoint: string
  apiKey: string
  value: string
  onChange: (model: string) => void
  disabled?: boolean
  id?: string
}

export function ModelSelector({ endpoint, apiKey, value, onChange, disabled, id }: ModelSelectorProps) {
  const { models, isModelsLoading } = useModels(endpoint, apiKey)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const hasModels = models.length > 0

  if (!hasModels && !isModelsLoading) {
    return (
      <Input
        id={id}
        type='text'
        placeholder='claude-sonnet-4-6'
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        className='font-mono'
      />
    )
  }

  const filteredModels = search ? models.filter(m => m.toLowerCase().includes(search.toLowerCase())) : models

  const handleSelect = (model: string) => {
    onChange(model)
    setOpen(false)
    setSearch('')
  }

  return (
    <Popover
      open={open && !disabled && hasModels}
      onOpenChange={v => {
        if (!v) {
          setOpen(false)
          setSearch('')
        }
      }}
    >
      <PopoverAnchor asChild>
        <div className='relative'>
          <Input
            ref={inputRef}
            id={id}
            type='text'
            placeholder={isModelsLoading ? 'Loading models…' : 'Select a model'}
            value={open ? search : value}
            onChange={e => {
              const v = e.target.value
              if (open) {
                setSearch(v)
              } else {
                setSearch(v)
                setOpen(true)
              }
            }}
            onClick={() => {
              if (hasModels && !open) {
                setSearch('')
                setOpen(true)
              }
            }}
            onKeyDown={e => {
              if (e.key === 'Escape' && open) {
                setOpen(false)
                setSearch('')
              }
            }}
            disabled={disabled || isModelsLoading}
            className={cn('font-mono', (hasModels || isModelsLoading) && 'pr-7')}
            autoComplete='off'
          />
          {isModelsLoading ? (
            <Spinner className='pointer-events-none absolute top-1/2 right-2 -translate-y-1/2' size='1em' />
          ) : hasModels ? (
            <IconChevronDown
              className={cn(
                'pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-fg/40 transition-transform',
                open && 'rotate-180'
              )}
            />
          ) : null}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align='start'
        sideOffset={4}
        className='w-(--radix-popover-trigger-width) p-0'
        onOpenAutoFocus={e => {
          e.preventDefault()
          inputRef.current?.focus()
        }}
        onInteractOutside={e => {
          if (inputRef.current?.contains(e.target as Node)) {
            e.preventDefault()
          }
        }}
      >
        {filteredModels.length === 0 ? (
          <p className='px-3 py-2 text-center text-fg/60 text-sm'>No matching models</p>
        ) : (
          filteredModels.map(model => (
            <button
              key={model}
              type='button'
              className={cn(
                'flex w-full cursor-default items-center gap-2 px-3 py-1.5 text-left text-sm outline-none hover:bg-ac/10 hover:text-ac',
                model === value && 'font-medium text-ac'
              )}
              onMouseDown={e => {
                e.preventDefault()
                handleSelect(model)
              }}
            >
              <span className='mr-auto truncate font-mono'>{model}</span>
              <IconCheck className={cn('size-3.5 shrink-0', model !== value && 'invisible')} />
            </button>
          ))
        )}
      </PopoverContent>
    </Popover>
  )
}
