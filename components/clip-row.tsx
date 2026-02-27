/**
 * A single row in the clips sidebar list. Displays the clip name (inline-
 * editable), start/end time inputs with "Set from playhead" buttons, play
 * and delete actions, and the computed clip duration.
 *
 * @module ClipRow
 */

import { IconDownload, IconPlayerPlayFilled, IconTrash, IconViewportWide } from '@tabler/icons-react'
import { useRef, useState } from 'react'

import type { Clip } from '@/lib/db'

import { clipDotVariants, getClipColor } from '@/lib/clip-colors'
import { cn } from '@/lib/cn'
import { formatTimestamp, parseTimeInput } from '@/lib/time'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Timestamp } from '@/components/ui/timestamp'

export type ClipRowProps = {
  /** The clip data to render. */
  clip: Clip
  /** Position in the clip list, used for color assignment. */
  index: number
  /** Whether to display timestamps with an hours component. */
  showHours: boolean
  /** Total media duration in seconds, shown as the end-time placeholder. */
  totalDurationSec: number
  /** When true, editing and action buttons are disabled. */
  isExporting: boolean
  /** Whether this row is the currently selected clip. */
  isActive: boolean
  /** Fired when the row is clicked to select it. */
  onActivate: () => void
  /** Fired when the clip's name or time range is edited. */
  onUpdate: (id: string, patch: Partial<Omit<Clip, 'id'>>) => void
  /** Fired when the delete button is clicked. */
  onRemove: (id: string) => void
  /** Seek the media element to the given second. */
  onSeek: (sec: number) => void
  /** Set a clip boundary from the current playhead position. */
  onSetFromPlayhead: (id: string, field: 'startSec' | 'endSec') => void
  /** Fired when the export button is clicked. */
  onExport: (clip: Clip, index: number) => void
  /** Whether the clip source is available for export. */
  canExport: boolean
}

export function ClipRow({
  clip,
  index,
  showHours,
  totalDurationSec,
  isExporting,
  isActive,
  onActivate,
  onUpdate,
  onRemove,
  onSeek,
  onSetFromPlayhead,
  onExport,
  canExport,
}: ClipRowProps) {
  const [editingName, setEditingName] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  const color = getClipColor(index)

  const handleStartChange = (value: string) => {
    const sec = parseTimeInput(value)
    if (sec !== null && sec >= 0) onUpdate(clip.id, { startSec: sec })
  }

  const handleEndChange = (value: string) => {
    const sec = parseTimeInput(value)
    if (sec !== null && sec >= 0) onUpdate(clip.id, { endSec: sec })
  }

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: click-to-select clip row
    // biome-ignore lint/a11y/noStaticElementInteractions: click-to-select clip row
    <div className={cn('cursor-pointer px-3 py-2', isActive && 'bg-ac/10')} onClick={onActivate}>
      <div className='mb-2 flex items-center gap-1.5'>
        <div className={cn('size-2.5 shrink-0 rounded-full', clipDotVariants({ color }))} />

        {editingName ? (
          <Input
            ref={nameRef}
            inputSize='sm'
            className='flex-1'
            defaultValue={clip.name}
            autoFocus
            onBlur={e => {
              const v = e.target.value.trim()
              if (v) onUpdate(clip.id, { name: v })
              setEditingName(false)
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                const v = e.currentTarget.value.trim()
                if (v) onUpdate(clip.id, { name: v })
                setEditingName(false)
              }
              if (e.key === 'Escape') setEditingName(false)
            }}
          />
        ) : (
          <button
            type='button'
            className='flex-1 cursor-pointer truncate text-left font-medium text-sm hover:text-ac'
            onClick={() => setEditingName(true)}
          >
            {clip.name}
          </button>
        )}

        <Button
          variant='ghost'
          size='icon-sm'
          onClick={() => onSeek(clip.startSec)}
          aria-label='Play clip'
          disabled={isExporting}
        >
          <IconPlayerPlayFilled className='size-3' />
        </Button>
        <Button
          variant='ghost'
          size='icon-sm'
          onClick={e => {
            e.stopPropagation()
            onExport(clip, index)
          }}
          aria-label='Export clip'
          disabled={isExporting || !canExport || clip.endSec <= clip.startSec}
        >
          <IconDownload className='size-3' />
        </Button>
        <Button
          variant='ghost'
          size='icon-sm'
          tint='red'
          onClick={e => {
            e.stopPropagation()
            onRemove(clip.id)
          }}
          aria-label='Remove clip'
          disabled={isExporting}
        >
          <IconTrash className='size-3' />
        </Button>
      </div>

      <div className='flex items-center gap-1.5'>
        <div className='flex-1 space-y-1'>
          <div className='flex items-center gap-1'>
            <Input
              inputSize='sm'
              className='flex-1 font-mono'
              defaultValue={formatTimestamp(clip.startSec * 1000, showHours)}
              key={`start-${clip.startSec}`}
              placeholder='0:00'
              onBlur={e => handleStartChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleStartChange(e.currentTarget.value)
              }}
            />
            <Button
              variant='ghost'
              size='sm'
              className='shrink-0 text-[10px]'
              onClick={() => onSetFromPlayhead(clip.id, 'startSec')}
              disabled={isExporting}
              title='Set start to current playhead position'
            >
              Set
            </Button>
          </div>
        </div>

        <span className='text-fg/30 text-xs'>–</span>

        <div className='flex-1 space-y-1'>
          <div className='flex items-center gap-1'>
            <Input
              inputSize='sm'
              className='flex-1 font-mono'
              defaultValue={formatTimestamp(clip.endSec * 1000, showHours)}
              key={`end-${clip.endSec}`}
              placeholder={formatTimestamp(totalDurationSec * 1000, showHours)}
              onBlur={e => handleEndChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleEndChange(e.currentTarget.value)
              }}
            />
            <Button
              variant='ghost'
              size='sm'
              className='shrink-0 text-[10px]'
              onClick={() => onSetFromPlayhead(clip.id, 'endSec')}
              disabled={isExporting}
              title='Set end to current playhead position'
            >
              Set
            </Button>
          </div>
        </div>
      </div>

      {clip.endSec > clip.startSec && (
        <p className='mt-1.5 flex items-center gap-1 text-xs'>
          <IconViewportWide className='size-3 opacity-50' />
          <Timestamp ms={(clip.endSec - clip.startSec) * 1000} showHours={showHours} />
        </p>
      )}
      {clip.endSec <= clip.startSec && <p className='mt-1.5 text-red-500 text-xs'>End must be after start</p>}
    </div>
  )
}
