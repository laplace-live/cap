import { IconX } from '@tabler/icons-react'

import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'

type BatchProgressFooterProps = {
  label?: string
  value?: number
  onCancel?: () => void
  error?: string | null
}

export function BatchProgressFooter({ label, value, onCancel, error }: BatchProgressFooterProps) {
  return (
    <div className='shrink-0 space-y-1 border-fg/10 border-t p-3 pt-2'>
      {error && <p className='text-red-500 text-xs'>{error}</p>}
      {label && (
        <>
          <div className='flex items-center justify-between'>
            <p className='text-fg/60 text-xs'>{label}</p>
            {onCancel && (
              <Button variant='ghost' size='sm' className='h-5 text-xs' onClick={onCancel}>
                <IconX className='size-3' />
                Cancel
              </Button>
            )}
          </div>
          {value !== undefined && <Progress className='h-2' value={value} />}
        </>
      )}
    </div>
  )
}
