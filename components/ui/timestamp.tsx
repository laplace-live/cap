import type { HTMLAttributes } from 'react'

import { cn } from '@/lib/cn'
import { formatTimeParts, formatTimestampParts } from '@/lib/time'

type TimestampProps = HTMLAttributes<HTMLSpanElement> & {
  /** Time value in milliseconds when using `ms`, or seconds when using `seconds`. */
  ms?: number
  seconds?: number
  showHours?: boolean
}

export function Timestamp({ ms, seconds, showHours, className, ...props }: TimestampProps) {
  const parts = ms !== undefined ? formatTimestampParts(ms, showHours) : formatTimeParts(seconds ?? 0, showHours)

  return (
    <span className={cn('tabular-nums', className)} {...props}>
      {parts.time}
      <span className='opacity-50'>{parts.ms}</span>
    </span>
  )
}
