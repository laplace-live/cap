'use client'

import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'

import { cn } from '@/lib/cn'

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

// Use useLayoutEffect on client, useEffect on server to avoid SSR warnings
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect

const segmentedControlVariants = cva('gap-0 bg-fg/5', {
  variants: {
    size: {
      sm: 'rounded-sm',
      default: 'rounded-md',
      lg: 'rounded-md',
      icon: 'rounded-md',
      'icon-sm': 'rounded-md',
      'icon-lg': 'rounded-md',
    },
  },
  defaultVariants: {
    size: 'default',
  },
})

const segmentedControlItemVariants = cva(
  'relative z-10 border border-transparent bg-transparent text-fg/60 hover:bg-transparent hover:text-fg data-[state=on]:bg-transparent',
  {
    variants: {
      tint: {
        default: 'data-[state=on]:text-fg',
        accent: 'data-[state=on]:text-bg',
      },
    },
    defaultVariants: {
      tint: 'default',
    },
  }
)

const SegmentedControlContext = React.createContext<{
  tint?: VariantProps<typeof segmentedControlItemVariants>['tint']
}>({})

function SegmentedControl({
  className,
  size,
  variant = 'default',
  tint = 'default',
  children,
  value: controlledValue,
  defaultValue,
  onValueChange,
  ...props
}: Omit<React.ComponentProps<typeof ToggleGroup>, 'type' | 'value' | 'defaultValue' | 'onValueChange'> & {
  tint?: VariantProps<typeof segmentedControlItemVariants>['tint']
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
}) {
  const [internalValue, setInternalValue] = React.useState<string | undefined>(defaultValue)
  const isControlled = controlledValue !== undefined
  const value = isControlled ? controlledValue : internalValue

  const containerRef = React.useRef<HTMLDivElement>(null)
  const [indicatorStyle, setIndicatorStyle] = React.useState<React.CSSProperties>({})

  const handleValueChange = React.useCallback(
    (newValue: string) => {
      // Prevent deselection - only update if newValue is not empty
      if (newValue) {
        if (!isControlled) {
          setInternalValue(newValue)
        }
        onValueChange?.(newValue)
      }
    },
    [onValueChange, isControlled]
  )

  // Memoized function to update indicator position
  const updateIndicator = React.useCallback(() => {
    const activeButton = containerRef.current?.querySelector('[data-state="on"]')
    if (activeButton && containerRef.current) {
      const containerRect = containerRef.current.getBoundingClientRect()
      const buttonRect = activeButton.getBoundingClientRect()

      setIndicatorStyle({
        left: buttonRect.left - containerRect.left,
        width: buttonRect.width,
        height: buttonRect.height,
      })
    }
  }, [])

  // Update indicator position when value changes
  useIsomorphicLayoutEffect(() => {
    if (!containerRef.current || !value) return

    // Small delay to ensure DOM is updated
    const timer = setTimeout(updateIndicator, 0)
    return () => clearTimeout(timer)
  }, [value, updateIndicator])

  // Observe size changes (e.g., when language changes and text width changes)
  React.useEffect(() => {
    if (!containerRef.current || !value) return

    const container = containerRef.current
    let resizeObserver: ResizeObserver | null = null
    let mutationObserver: MutationObserver | null = null

    // Use ResizeObserver to detect size changes
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        updateIndicator()
      })

      // Observe the container for size changes
      resizeObserver.observe(container)

      // Also observe all children (buttons) for size changes
      const buttons = container.querySelectorAll('[data-slot="segmented-control-item"]')
      buttons.forEach(button => {
        resizeObserver?.observe(button)
      })
    }

    // Use MutationObserver to detect content changes (like text updates)
    mutationObserver = new MutationObserver(() => {
      updateIndicator()
    })

    mutationObserver.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
    })

    return () => {
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
    }
  }, [value, updateIndicator])

  return (
    <SegmentedControlContext.Provider value={{ tint }}>
      <ToggleGroup
        data-slot='segmented-control'
        ref={containerRef}
        type='single'
        className={cn(segmentedControlVariants({ size }), 'relative', className)}
        size={size}
        variant={variant}
        value={value}
        onValueChange={handleValueChange}
        {...props}
      >
        {/* Animated indicator */}
        {value && indicatorStyle.width && (
          <div
            data-slot='segmented-control-indicator'
            className={cn(
              'pointer-events-none absolute top-0 z-0 border shadow-xs transition-all duration-200 ease-out',
              tint === 'accent' ? 'border-transparent bg-ac' : 'border-fg/30 bg-bg',
              size === 'sm' ? 'rounded-sm' : 'rounded-md'
            )}
            style={indicatorStyle}
          />
        )}
        {children}
      </ToggleGroup>
    </SegmentedControlContext.Provider>
  )
}

function SegmentedControlItem({
  className,
  children,
  tint,
  ...props
}: React.ComponentProps<typeof ToggleGroupItem> & {
  tint?: VariantProps<typeof segmentedControlItemVariants>['tint']
}) {
  const context = React.useContext(SegmentedControlContext)
  const itemTint = tint || context.tint

  return (
    <ToggleGroupItem
      data-slot='segmented-control-item'
      className={cn(
        segmentedControlItemVariants({
          tint: itemTint,
        }),
        className
      )}
      {...props}
    >
      {children}
    </ToggleGroupItem>
  )
}

export { SegmentedControl, SegmentedControlItem }
