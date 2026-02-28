'use client'

import {
  IconCut,
  IconDownload,
  IconHighlight,
  IconMovie,
  IconSearch,
  IconSubtask,
  IconUserCircle,
  IconWaveSine,
} from '@tabler/icons-react'
import { useState } from 'react'

import MediaEditor from '@/components/media-editor'
import { Button } from '@/components/ui/button'

const FEATURES = [
  {
    icon: IconWaveSine,
    title: 'Media Playback',
    desc: 'Play/pause, frame stepping, keyboard shortcuts, and waveform progress bar',
  },
  {
    icon: IconSubtask,
    title: 'Transcript Viewer',
    desc: 'Token-grouped segments with timestamps, auto-scroll follow, and resizable panels',
  },
  {
    icon: IconHighlight,
    title: 'Karaoke Sync',
    desc: 'Real-time word-level highlighting that tracks playback position',
  },
  { icon: IconSearch, title: 'Search & Filter', desc: 'Full-text and speaker:name search with match highlighting' },
  { icon: IconUserCircle, title: 'Speaker Management', desc: 'Color-coded speaker labels with inline rename' },
  { icon: IconCut, title: 'Clip Management', desc: 'Create, edit, and delete time-range clips with undo/redo' },
  {
    icon: IconMovie,
    title: 'Subtitle Import/Export',
    desc: 'Load SRT files, export as SRT or plain TXT for LLM processing',
  },
  {
    icon: IconDownload,
    title: 'Clip Export',
    desc: 'Batch export clips to files in browser, plus LosslessCut project support',
  },
] as const

export default function MediaEditorTab() {
  const [editorOpen, setEditorOpen] = useState(false)

  return (
    <div className='space-y-3'>
      <p>
        A browser-native media editor for reviewing transcripts, managing speakers, creating clips, and exporting
        subtitles — all inside the browser.
      </p>

      <Button variant='solid' tint='accent' onClick={() => setEditorOpen(true)}>
        <IconMovie />
        Open Media Editor
      </Button>

      <ul className='grid gap-3 sm:grid-cols-2'>
        {FEATURES.map(({ icon: Icon, title, desc }) => (
          <li key={title} className='flex items-start gap-3 rounded-lg border border-fg/10 p-3'>
            <Icon className='mt-0.5 size-5 shrink-0 text-fg/50' />
            <div>
              <p className='font-medium text-sm'>{title}</p>
              <p className='text-fg/50 text-xs'>{desc}</p>
            </div>
          </li>
        ))}
      </ul>

      <MediaEditor open={editorOpen} onOpenChange={setEditorOpen} />
    </div>
  )
}
