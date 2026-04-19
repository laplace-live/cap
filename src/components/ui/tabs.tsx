// https://ui.shadcn.com/docs/components/tabs
'use client'

import { cva, type VariantProps } from 'class-variance-authority'
import { Tabs as TabsPrimitive } from 'radix-ui'
import * as React from 'react'

import { cn } from '@/lib/cn'

const tabsListVariants = cva(
  cn(
    'max-w-full overflow-x-auto overflow-y-hidden',
    'flex items-center text-fg/60',
    'snap-x snap-mandatory scroll-p-1 scroll-smooth',
    // Hide scrollbar but keep functionality
    '[&::-webkit-scrollbar]:h-0',
    '[&::-webkit-scrollbar-track]:bg-transparent',
    '[&::-webkit-scrollbar-thumb]:bg-transparent',
    '[&::-webkit-scrollbar-thumb]:rounded-full',
    'hover:[&::-webkit-scrollbar-thumb]:bg-transparent'
  ),
  {
    variants: {
      variant: {
        underline: 'rounded-none bg-transparent pb-0 shadow-[inset_0_-2px_0_0] shadow-fg/20',
        segmented: 'rounded-full bg-fg/5 p-[3px]',
      },
    },
    defaultVariants: {
      variant: 'underline',
    },
  }
)

const tabsTriggerVariants = cva(
  cn(
    'focus-ring inline-flex items-center justify-center gap-1 text-fg',
    'whitespace-nowrap px-4 py-1 font-medium',
    'disabled:pointer-events-none disabled:opacity-50',
    "[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    'snap-end'
  ),
  {
    variants: {
      variant: {
        underline: 'rounded-b-none border-transparent border-b-2 data-active:border-b-ac data-active:text-ac',
        segmented: 'rounded-full data-active:bg-bg data-active:text-ac',
      },
    },
    defaultVariants: {
      variant: 'underline',
    },
  }
)

const TabsContext = React.createContext<{ variant?: 'segmented' | 'underline' }>({})

export interface TabsProps
  extends React.ComponentProps<typeof TabsPrimitive.Root>,
    VariantProps<typeof tabsListVariants> {}

function Tabs({ className, variant = 'underline', ...props }: TabsProps) {
  return (
    <TabsContext.Provider value={{ variant: variant || 'underline' }}>
      <TabsPrimitive.Root data-slot='tabs' className={cn(className)} {...props} />
    </TabsContext.Provider>
  )
}

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  const { variant } = React.useContext(TabsContext)

  return (
    <TabsPrimitive.List data-slot='tabs-list' className={cn(tabsListVariants({ variant }), className)} {...props} />
  )
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const { variant } = React.useContext(TabsContext)

  return (
    <TabsPrimitive.Trigger
      data-slot='tabs-trigger'
      className={cn(tabsTriggerVariants({ variant }), className)}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content data-slot='tabs-content' className={cn('focus-ring rounded-md', className)} {...props} />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
