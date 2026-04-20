'use client'

import {
  IconBrandBilibili,
  IconCut,
  IconDownload,
  IconExternalLink,
  IconHighlight,
  IconMovie,
  IconPuzzle,
  IconSearch,
  IconSubtask,
  IconUserCircle,
  IconWaveSine,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'

const HELPER_USERSCRIPT_URL = '/laplace-cap-helper.user.js'
const TAMPERMONKEY_URL = 'https://tampermonkey.net'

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
    desc: 'Batch export clips to files in browser, with LosslessCut compatibility',
  },
  {
    icon: IconBrandBilibili,
    title: 'Bilibili Source Support',
    desc: 'Embed any Bilibili VOD and drive playback through the LAPLACE Cap Helper userscript',
  },
] as const

export default function MediaEditorTab() {
  return (
    <div className='space-y-3'>
      <p>
        A browser-native media editor for reviewing transcripts, managing speakers, creating clips, and exporting
        subtitles — all inside the browser.
      </p>

      <Button asChild variant='solid' tint='accent'>
        <Link to='/editor' target='_blank'>
          <IconMovie />
          Open Media Editor
        </Link>
      </Button>

      <p className='text-fg/60 text-sm'>
        Tip: pass <code className='rounded bg-fg/10 px-1'>?mediaUrl=</code>,{' '}
        <code className='rounded bg-fg/10 px-1'>?subtitleUrl=</code>, or{' '}
        <code className='rounded bg-fg/10 px-1'>?clipsUrl=</code> on{' '}
        <code className='rounded bg-fg/10 px-1'>/editor</code> to deep-link a project.
      </p>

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

      {/* Optional helper userscript — only needed for Bilibili sources, but
          we surface it here so users can install it once before they ever
          paste a Bilibili URL into the editor. The same install URL is also
          offered as a one-shot toast inside the editor footer when a
          Bilibili source is detected without the helper present. */}
      <div className='flex items-start gap-3 rounded-lg border border-fg/10 bg-fg/5 p-3'>
        <IconPuzzle className='mt-0.5 size-5 shrink-0 text-fg/50' />
        <div className='flex-1 space-y-2'>
          <div className='space-y-1'>
            <p className='font-medium text-sm'>LAPLACE Cap Helper</p>
            <p className='text-fg/60 text-xs'>
              Recommended — install once to enable two-way playback control of embedded Bilibili videos (play/pause,
              seek, transcript sync, clip markers). Without it, the editor still renders the Bilibili player but
              commands won't reach it.
            </p>
            <p className='text-fg/60 text-xs'>
              Requires a userscript manager such as{' '}
              <a
                href={TAMPERMONKEY_URL}
                target='_blank'
                rel='noopener noreferrer'
                className='underline underline-offset-2 hover:text-ac'
              >
                Tampermonkey
              </a>
              .
            </p>
          </div>
          <div className='flex flex-wrap items-center gap-2'>
            <Button asChild variant='outline' size='sm'>
              <a href={HELPER_USERSCRIPT_URL} target='_blank' rel='noopener noreferrer'>
                <IconDownload />
                Install Helper Userscript
              </a>
            </Button>
            <Button asChild variant='ghost' size='sm'>
              <a href={TAMPERMONKEY_URL} target='_blank' rel='noopener noreferrer'>
                <IconExternalLink />
                Get Tampermonkey
              </a>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
