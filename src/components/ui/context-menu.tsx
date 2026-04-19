'use client'

import { IconCheck, IconChevronRight, IconCircleFilled } from '@tabler/icons-react'
import { ContextMenu as ContextMenuPrimitive } from 'radix-ui'
import type * as React from 'react'

import { cn } from '@/lib/cn'

function ContextMenu({ ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Root>) {
  return <ContextMenuPrimitive.Root data-slot='context-menu' {...props} />
}

function ContextMenuTrigger({ ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Trigger>) {
  return <ContextMenuPrimitive.Trigger data-slot='context-menu-trigger' {...props} />
}

function ContextMenuGroup({ ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Group>) {
  return <ContextMenuPrimitive.Group data-slot='context-menu-group' {...props} />
}

function ContextMenuPortal({ ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Portal>) {
  return <ContextMenuPrimitive.Portal data-slot='context-menu-portal' {...props} />
}

function ContextMenuSub({ ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Sub>) {
  return <ContextMenuPrimitive.Sub data-slot='context-menu-sub' {...props} />
}

function ContextMenuRadioGroup({ ...props }: React.ComponentProps<typeof ContextMenuPrimitive.RadioGroup>) {
  return <ContextMenuPrimitive.RadioGroup data-slot='context-menu-radio-group' {...props} />
}

function ContextMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.SubTrigger> & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.SubTrigger
      data-slot='context-menu-sub-trigger'
      data-inset={inset}
      // Copied from dropdown.tsx
      className={cn(
        'flex cursor-default select-none gap-1.5 px-3 py-1.5 text-sm outline-hidden focus:bg-ac/10 focus:text-ac data-inset:pl-8',
        'data-open:bg-fg/5',
        'data-open:data-[highlighted]:bg-ac/10 data-open:data-[highlighted]:text-ac',

        // Icon
        "[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:mt-0.5 [&_svg]:-ml-0.5 [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {children}
      <IconChevronRight className='ml-auto' />
    </ContextMenuPrimitive.SubTrigger>
  )
}

function ContextMenuSubContent({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.SubContent>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.SubContent
        data-slot='context-menu-sub-content'
        className={cn(
          'floating z-50 min-w-32 origin-(--radix-context-menu-content-transform-origin) overflow-hidden rounded-md py-1 text-fg',
          'data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-closed:animate-out data-open:animate-in',
          className
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  )
}

function ContextMenuContent({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        data-slot='context-menu-content'
        className={cn(
          'floating z-50 max-h-(--radix-context-menu-content-available-height) min-w-32 origin-(--radix-context-menu-content-transform-origin) overflow-y-auto overflow-x-hidden rounded-md py-1 text-fg',
          'data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-closed:animate-out data-open:animate-in',
          className
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  )
}

function ContextMenuItem({
  className,
  inset,
  tint = 'accent',
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Item> & {
  inset?: boolean
  tint?: 'accent' | 'rose'
}) {
  return (
    <ContextMenuPrimitive.Item
      data-slot='context-menu-item'
      data-inset={inset}
      data-tint={tint}
      // Copied from dropdown.tsx
      className={cn(
        'relative flex cursor-default select-none gap-1.5 px-3 py-1.5 text-sm outline-hidden focus:bg-ac/10 focus:text-ac data-disabled:pointer-events-none data-inset:pl-8 data-disabled:opacity-50',

        // Icon
        "[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:mt-0.5 [&_svg]:-ml-0.5 [&_svg]:shrink-0",

        // Tint Rose
        // Mapped to shadcn variant=destructive
        'data-[tint=rose]:*:[svg]:!text-rose-500 data-[tint=rose]:text-rose-500 data-[tint=rose]:focus:bg-rose-500/10 data-[tint=rose]:focus:text-rose-500',
        className
      )}
      {...props}
    />
  )
}

function ContextMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.CheckboxItem>) {
  return (
    <ContextMenuPrimitive.CheckboxItem
      data-slot='context-menu-checkbox-item'
      // Copied from dropdown.tsx
      className={cn(
        'relative flex cursor-default select-none gap-1.5 py-1.5 pr-3 pl-8 text-sm outline-hidden focus:bg-ac/10 focus:text-ac data-disabled:pointer-events-none data-disabled:opacity-50',

        // Icon
        "[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:mt-0.5 [&_svg]:-ml-0.5 [&_svg]:shrink-0",
        className
      )}
      checked={checked}
      {...props}
    >
      <ContextMenuPrimitive.ItemIndicator className='pointer-events-none absolute top-1.5 left-2.5 flex size-4 justify-center'>
        <IconCheck className='size-4' />
      </ContextMenuPrimitive.ItemIndicator>
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  )
}

function ContextMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.RadioItem>) {
  return (
    <ContextMenuPrimitive.RadioItem
      data-slot='context-menu-radio-item'
      // Copied from dropdown.tsx
      className={cn(
        'relative flex cursor-default select-none gap-1.5 py-1.5 pr-3 pl-8 text-sm outline-hidden focus:bg-ac/10 focus:text-ac data-disabled:pointer-events-none data-disabled:opacity-50',

        // Icon
        "[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:mt-0.5 [&_svg]:-ml-0.5 [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      <ContextMenuPrimitive.ItemIndicator className='pointer-events-none absolute top-2.5 left-2.5 flex size-4 justify-center'>
        <IconCircleFilled className='size-2' />
      </ContextMenuPrimitive.ItemIndicator>
      {children}
    </ContextMenuPrimitive.RadioItem>
  )
}

function ContextMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Label> & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.Label
      data-slot='context-menu-label'
      data-inset={inset}
      // Copied from dropdown.tsx
      className={cn('px-3 py-1.5 text-fg/60 text-xs uppercase leading-none data-inset:pl-8', className)}
      {...props}
    />
  )
}

function ContextMenuSeparator({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot='context-menu-separator'
      // Copied from dropdown.tsx
      className={cn('-mx-1 h-1 bg-fg/5', className)}
      {...props}
    />
  )
}

function ContextMenuShortcut({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot='context-menu-shortcut'
      // Copied from dropdown.tsx
      className={cn('mt-0.5 ml-auto text-xs tracking-widest opacity-60', className)}
      {...props}
    />
  )
}

export {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
}
