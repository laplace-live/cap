'use client'

import { IconUpload } from '@tabler/icons-react'
import { useCallback, useRef, useState } from 'react'

import { cn } from '@/lib/cn'

type DropOverlayProps = {
  children: React.ReactNode
  onFileDrop: (files: File[]) => void
  title?: string
  description?: string
  className?: string
  disabled?: boolean
}

export function DropOverlay({
  children,
  onFileDrop,
  title = 'Drop files to load',
  description,
  className,
  disabled,
}: DropOverlayProps) {
  const counterRef = useRef(0)
  const [dragOver, setDragOver] = useState(false)

  const handleDragEnter = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      if (disabled) return
      counterRef.current++
      if (counterRef.current === 1) setDragOver(true)
    },
    [disabled]
  )

  const handleDragLeave = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      if (disabled) return
      counterRef.current = Math.max(0, counterRef.current - 1)
      if (counterRef.current === 0) setDragOver(false)
    },
    [disabled]
  )

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      if (!disabled) e.dataTransfer.dropEffect = 'copy'
    },
    [disabled]
  )

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      counterRef.current = 0
      setDragOver(false)
      if (disabled) return
      const files = Array.from(e.dataTransfer.files)
      if (files.length > 0) onFileDrop(files)
    },
    [onFileDrop, disabled]
  )

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: drag-and-drop target
    <div
      className={cn('relative', className)}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {children}

      {dragOver && (
        <div className='pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-bg/80 backdrop-blur-sm'>
          <div className='flex flex-col items-center gap-3'>
            <IconUpload className='size-12 text-ac' />
            <p className='font-medium text-lg'>{title}</p>
            {description && <p className='text-fg/50 text-sm'>{description}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
