// https://github.com/mantinedev/mantine/blob/master/packages/@mantine/hooks/src/use-debounced-value/use-debounced-value.ts
'use client'

import * as React from 'react'

export function useDebouncedValue<T = unknown>(value: T, wait: number, options = { leading: false }) {
  const [_value, setValue] = React.useState(value)
  const mountedRef = React.useRef(false)
  const timeoutRef = React.useRef<number | null>(null)
  const cooldownRef = React.useRef(false)

  const cancel = React.useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current)
    }
  }, [])

  React.useEffect(() => {
    if (mountedRef.current) {
      if (!cooldownRef.current && options.leading) {
        cooldownRef.current = true
        setValue(value)
      } else {
        cancel()
        timeoutRef.current = window.setTimeout(() => {
          cooldownRef.current = false
          setValue(value)
        }, wait)
      }
    }
  }, [value, options.leading, wait, cancel])

  React.useEffect(() => {
    mountedRef.current = true
    return cancel
  }, [cancel])

  return [_value, cancel] as const
}
