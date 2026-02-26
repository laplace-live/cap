'use client'

import * as ResizablePrimitive from 'react-resizable-panels'

import { cn } from '@/lib/cn'

const ResizableGroup = ({ className, ...props }: React.ComponentProps<typeof ResizablePrimitive.Group>) => (
  <ResizablePrimitive.Group
    className={cn('flex h-full w-full aria-[orientation=horizontal]:flex-col', className)}
    {...props}
  />
)

const ResizablePanel = ResizablePrimitive.Panel

const ResizableSeparator = ({
  withHandle,
  className,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Separator> & {
  withHandle?: boolean
}) => (
  <ResizablePrimitive.Separator
    className={cn(
      'relative flex w-px items-center justify-center bg-fg/20',
      'after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2',

      // Hover state
      'data-[separator=hover]:bg-ac/60 data-[separator=hover]:[&>[data-slot=handle]]:border-ac/60 data-[separator=hover]:[&>[data-slot=handle]]:bg-ac/20 data-[separator=hover]:[&>[data-slot=handle]]:backdrop-blur-sm',

      // Drag state
      'data-[separator=active]:bg-ac data-[separator=active]:[&>[data-slot=handle]]:border-ac data-[separator=active]:[&>[data-slot=handle]]:bg-ac data-[separator=active]:[&>[data-slot=handle]]:text-fg',

      // Focus state
      'focus-visible:bg-ac focus-visible:outline-none focus-visible:[&>[data-slot=handle]]:border-ac focus-visible:[&>[data-slot=handle]]:bg-ac/20 focus-visible:[&>[data-slot=handle]]:text-ac focus-visible:[&>[data-slot=handle]]:backdrop-blur-sm',

      // Vertical handle
      'aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-1 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2 [&[aria-orientation=horizontal]>[data-slot=handle]]:rotate-90',
      className
    )}
    {...props}
  >
    {withHandle && (
      <div
        data-slot='handle'
        className='z-10 flex h-6 w-2 items-center justify-center rounded-sm border bg-bg text-fg/30'
      >
        <div className='h-6 w-2' />
      </div>
    )}
  </ResizablePrimitive.Separator>
)

export { ResizableGroup, ResizablePanel, ResizableSeparator }
