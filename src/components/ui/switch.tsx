'use client'

import { Switch as SwitchPrimitive } from 'radix-ui'
import type * as React from 'react'

import { cn } from '@/lib/cn'

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot='switch'
      className={cn(
        'peer focus-ring inline-flex h-[calc(1rem+2px)] w-8 shrink-0 items-center rounded-full border border-transparent outline-none transition-all disabled:cursor-not-allowed disabled:opacity-50 data-checked:bg-ac data-unchecked:bg-fg/20',
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot='switch-thumb'
        className={cn(
          'pointer-events-none block size-4 rounded-full bg-bg shadow ring-0 transition-transform data-checked:translate-x-[calc(100%-2px)] data-unchecked:translate-x-0'
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
