'use client'

import { IconDownload, IconScissors } from '@tabler/icons-react'
import { useCallback, useState } from 'react'

import { downloadBlobData } from '@/lib/download'
import { type ClipSource, extractMp4Clip } from '@/lib/mp4-clip'
import { formatTimestamp, parseTimeInput } from '@/lib/time'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

type ClipDownloadProps = {
  /** Remote URL or local File to extract the clip from. */
  clipSource: ClipSource
  /** Full media duration in seconds, used as the default end time and input placeholder. */
  totalDurationSec: number
  /** Filename stem (without extension) used to construct the downloaded clip filename. */
  baseName: string
  /** When true, timestamp placeholders include the hours component (e.g. 1:02:30 vs 2:30). */
  showHours: boolean
}

export function ClipDownload({ clipSource, totalDurationSec, baseName, showHours }: ClipDownloadProps) {
  const [clipStart, setClipStart] = useState('')
  const [clipEnd, setClipEnd] = useState('')
  const [clipProgress, setClipProgress] = useState<number | null>(null)
  const [clipError, setClipError] = useState<string | null>(null)

  const handleClipDownload = useCallback(async () => {
    const startSec = clipStart.trim() ? parseTimeInput(clipStart) : 0
    const endSec = clipEnd.trim() ? parseTimeInput(clipEnd) : totalDurationSec

    if (startSec === null || endSec === null || endSec <= startSec) {
      setClipError('Invalid time range. End must be after start.')
      return
    }
    if (startSec < 0) {
      setClipError('Start time cannot be negative.')
      return
    }

    setClipError(null)
    setClipProgress(0)

    try {
      const blob = await extractMp4Clip(clipSource, startSec, endSec, setClipProgress)
      const startTag = (clipStart || '0').replace(/:/g, '')
      const endTag = (clipEnd || String(Math.round(totalDurationSec))).replace(/:/g, '')
      downloadBlobData(blob, `${baseName}_clip_${startTag}-${endTag}.mp4`)
    } catch (err) {
      setClipError(err instanceof Error ? err.message : 'Clip extraction failed.')
    } finally {
      setClipProgress(null)
    }
  }, [clipSource, clipStart, clipEnd, totalDurationSec, baseName])

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant='ghost' size='sm'>
          <IconScissors />
          Clip
        </Button>
      </PopoverTrigger>
      <PopoverContent className='w-72' align='start'>
        <div className='space-y-3'>
          <p className='font-medium text-sm'>Download Video Clip</p>
          <div className='flex items-center gap-2'>
            <div className='flex-1'>
              <label htmlFor='clip-start' className='mb-1 block text-fg/60 text-xs'>
                Start
              </label>
              <Input
                id='clip-start'
                inputSize='sm'
                value={clipStart}
                onChange={e => {
                  setClipStart(e.target.value)
                  setClipError(null)
                }}
                placeholder='0:00'
              />
            </div>
            <span className='mt-4 text-fg/40'>–</span>
            <div className='flex-1'>
              <label htmlFor='clip-end' className='mb-1 block text-fg/60 text-xs'>
                End
              </label>
              <Input
                id='clip-end'
                inputSize='sm'
                value={clipEnd}
                onChange={e => {
                  setClipEnd(e.target.value)
                  setClipError(null)
                }}
                placeholder={formatTimestamp(totalDurationSec * 1000, showHours)}
              />
            </div>
          </div>

          {clipError && <p className='text-red-500 text-xs'>{clipError}</p>}

          {clipProgress !== null && (
            <div className='h-1.5 w-full overflow-hidden rounded-full bg-fg/10'>
              <div
                className='h-full rounded-full bg-ac transition-all duration-300'
                style={{ width: `${Math.round(clipProgress * 100)}%` }}
              />
            </div>
          )}

          <Button size='sm' className='w-full' onClick={handleClipDownload} disabled={clipProgress !== null}>
            {clipProgress !== null ? (
              `Processing… ${Math.round(clipProgress * 100)}%`
            ) : (
              <>
                <IconDownload />
                Download Clip
              </>
            )}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
