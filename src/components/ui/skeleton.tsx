import type * as React from 'react'

import { cn } from '@/lib/cn'

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='skeleton'
      className={cn('relative h-4 w-full animate-pulse rounded-sm bg-fg/10 leading-[inherit]', className)}
      {...props}
    />
  )
}

export { Skeleton }
