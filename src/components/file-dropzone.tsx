'use client'

import { IconUpload } from '@tabler/icons-react'
import { useCallback, useRef, useState } from 'react'

import { cn } from '@/lib/cn'

type FileDropZoneProps = {
  accept?: string
  multiple?: boolean
  file?: File | null
  onFileSelect: (file: File) => void
  onFilesSelect?: (files: File[]) => void
  description?: string
  hint?: string
  disabled?: boolean
  className?: string
}

export function FileDropZone({
  accept,
  multiple,
  file,
  onFileSelect,
  onFilesSelect,
  description = 'Drop a file here, or click to browse',
  hint,
  disabled,
  className,
}: FileDropZoneProps) {
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return
      if (onFilesSelect) {
        onFilesSelect(Array.from(files))
      } else {
        const f = files[0]
        if (f) onFileSelect(f)
      }
    },
    [onFileSelect, onFilesSelect]
  )

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      handleFiles(e.dataTransfer.files)
    },
    [handleFiles]
  )

  return (
    <div>
      <input
        ref={inputRef}
        type='file'
        accept={accept}
        multiple={multiple}
        className='hidden'
        onChange={e => handleFiles(e.target.files)}
        disabled={disabled}
      />

      <button
        type='button'
        onClick={() => inputRef.current?.click()}
        onDragOver={e => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        disabled={disabled}
        className={cn(
          'focus-ring flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 transition-colors',
          dragOver ? 'border-ac bg-ac/10' : 'border-fg/30 hover:border-fg/40',
          disabled && 'pointer-events-none opacity-50',
          className
        )}
      >
        <IconUpload className='size-8 text-fg' />
        {file ? (
          <p className='text-fg text-sm'>
            <span className='font-medium'>{file.name}</span>{' '}
            <span className='text-fg/60'>({(file.size / 1_048_576).toFixed(1)} MB)</span>
          </p>
        ) : (
          <p className='text-sm'>{description}</p>
        )}
        {hint && <p className='text-fg/60 text-xs'>{hint}</p>}
      </button>
    </div>
  )
}
