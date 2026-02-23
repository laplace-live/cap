'use client'

import { IconDownload } from '@tabler/icons-react'

import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'

import { type TranscriptResult, tokensToSRT } from '@/app/hooks/useAsyncTranscription'

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

type TranscriptViewerProps = {
  transcript: TranscriptResult
  filename: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function TranscriptViewer({ transcript, filename, open, onOpenChange }: TranscriptViewerProps) {
  const baseName = filename.replace(/\.[^.]+$/, '')

  const handleDownloadSRT = () => {
    const srt = tokensToSRT(transcript.tokens)
    downloadBlob(srt, `${baseName}.srt`, 'text/srt')
  }

  const handleDownloadTXT = () => {
    downloadBlob(transcript.text, `${baseName}.txt`, 'text/plain')
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className='flex w-full max-w-2xl flex-col'>
        <SheetHeader>
          <SheetTitle className='truncate pr-8'>{filename}</SheetTitle>
          <SheetDescription>
            <span className='flex items-center gap-2'>
              <Button variant='ghost' size='sm' onClick={handleDownloadSRT}>
                <IconDownload />
                SRT
              </Button>
              <Button variant='ghost' size='sm' onClick={handleDownloadTXT}>
                <IconDownload />
                TXT
              </Button>
            </span>
          </SheetDescription>
        </SheetHeader>
        <div className='flex-1 overflow-y-auto rounded-md border border-zinc-200 bg-white p-4'>
          <p className='whitespace-pre-wrap text-sm text-zinc-800 leading-relaxed'>{transcript.text}</p>
        </div>
      </SheetContent>
    </Sheet>
  )
}
