'use client'

import { IconFile, IconX } from '@tabler/icons-react'
import { useCallback, useRef } from 'react'

import { Button } from '@/components/ui/button'

type LocalMediaPickerProps = {
  hasMedia: boolean
  onFileSelect: (file: File) => void
  onClear: () => void
}

export function LocalMediaPicker({ hasMedia, onFileSelect, onClear }: LocalMediaPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (file) onFileSelect(file)
    },
    [onFileSelect]
  )

  const handleClear = useCallback(() => {
    onClear()
    if (inputRef.current) inputRef.current.value = ''
  }, [onClear])

  return (
    <>
      <input ref={inputRef} type='file' accept='audio/*,video/*' className='hidden' onChange={handleChange} />
      <Button variant='ghost' size='sm' onClick={() => inputRef.current?.click()}>
        <IconFile />
        Local Media
      </Button>
      {hasMedia && (
        <Button variant='ghost' size='icon-sm' onClick={handleClear} aria-label='Clear local media'>
          <IconX />
        </Button>
      )}
    </>
  )
}
