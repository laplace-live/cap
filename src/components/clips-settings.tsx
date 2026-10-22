'use client'

import { useMemo } from 'react'

import type { Clip } from '@/lib/db'
import type { ClipStreamMode } from '@/lib/mp4-clip'

import {
  DEFAULT_CLIP_FILENAME_TEMPLATE,
  DEFAULT_CLIP_SONG_PROMPT,
  DEFAULT_CLIP_TITLE_PROMPT,
  useSettings,
} from '@/stores/useSettings'

import { formatClipFilename, formatFilenameTimestamp } from '@/hooks/useClipExport'

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

type ClipsSettingsProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  hasSubtitles?: boolean
  baseName?: string
  firstClip?: Clip | null
}

export function ClipsSettings({ open, onOpenChange, hasSubtitles, baseName, firstClip }: ClipsSettingsProps) {
  const {
    clipPreciseMode,
    setClipPreciseMode,
    clipStreamMode,
    setClipStreamMode,
    clipExportSubtitles,
    setClipExportSubtitles,
    clipFilenameTemplate,
    setClipFilenameTemplate,
    clipAiTitlePrompt,
    setClipAiTitlePrompt,
    clipAiSongPrompt,
    setClipAiSongPrompt,
    clipShazamLanguage,
    setClipShazamLanguage,
  } = useSettings()

  const mediaExt = clipStreamMode === 'audio' ? 'm4a' : 'mp4'

  const previewFilename = useMemo(() => {
    const template = clipFilenameTemplate || DEFAULT_CLIP_FILENAME_TEMPLATE
    const vars = firstClip
      ? {
          filename: baseName || 'video',
          index: 1,
          name: firstClip.name,
          cut_from: formatFilenameTimestamp(firstClip.startSec),
          cut_to: formatFilenameTimestamp(firstClip.endSec),
        }
      : {
          filename: baseName || 'video',
          index: 1,
          name: 'Clip 1',
          cut_from: formatFilenameTimestamp(0),
          cut_to: formatFilenameTimestamp(10),
        }
    return `${formatClipFilename(template, vars)}.${mediaExt}`
  }, [clipFilenameTemplate, firstClip, baseName, mediaExt])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Clips Settings</DialogTitle>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor='clip-filename-template'>Filename Template</FieldLabel>
          <Input
            id='clip-filename-template'
            value={clipFilenameTemplate}
            placeholder={DEFAULT_CLIP_FILENAME_TEMPLATE}
            onChange={e => setClipFilenameTemplate(e.target.value)}
          />
          <FieldDescription>
            Available variables: {'{filename}'}, {'{index}'}, {'{name}'}, {'{cut_from}'}, {'{cut_to}'}
          </FieldDescription>
          <p className='truncate font-mono text-xs break-all whitespace-break-spaces text-fg/40'>{previewFilename}</p>
        </Field>
        <Field orientation='horizontal' className='w-full'>
          <FieldContent>
            <FieldLabel htmlFor='clip-precise-mode'>Precise Trim</FieldLabel>
            <FieldDescription>
              Trim clips to exact start time using fMP4 edit lists. May cause audio issues in some very old players.
              Enable recommended.
            </FieldDescription>
          </FieldContent>
          <Switch id='clip-precise-mode' checked={clipPreciseMode} onCheckedChange={setClipPreciseMode} />
        </Field>
        <Field orientation='horizontal'>
          <FieldContent>
            <FieldLabel>Export Streams</FieldLabel>
            <FieldDescription>Choose which streams to include in exported clips.</FieldDescription>
          </FieldContent>
          <Select value={clipStreamMode} onValueChange={v => setClipStreamMode(v as ClipStreamMode)}>
            <SelectTrigger className='w-36'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='both'>Video + Audio</SelectItem>
              <SelectItem value='video'>Video Only</SelectItem>
              <SelectItem value='audio'>Audio Only</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field orientation='horizontal' className='w-full' data-disabled={!hasSubtitles || undefined}>
          <FieldContent>
            <FieldLabel htmlFor='clip-export-subtitles'>Export Subtitles</FieldLabel>
            <FieldDescription>
              Export a matching SRT subtitle file alongside each clip, with timestamps adjusted to the clip.
            </FieldDescription>
          </FieldContent>
          <Switch
            id='clip-export-subtitles'
            disabled={!hasSubtitles}
            checked={clipExportSubtitles}
            onCheckedChange={setClipExportSubtitles}
          />
        </Field>

        <Separator />

        <p className='text-sm font-medium'>Shazam</p>
        <Field orientation='horizontal' className='w-full'>
          <FieldContent>
            <FieldLabel>Shazam Language</FieldLabel>
            <FieldDescription>Language for Shazam song detection results.</FieldDescription>
          </FieldContent>
          <Select value={clipShazamLanguage} onValueChange={setClipShazamLanguage}>
            <SelectTrigger className='w-36'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='en-US'>English</SelectItem>
              <SelectItem value='zh-CN'>简体中文</SelectItem>
              <SelectItem value='zh-TW'>繁體中文</SelectItem>
              <SelectItem value='ja-JP'>日本語</SelectItem>
              <SelectItem value='ko-KR'>한국어</SelectItem>
              <SelectItem value='es-ES'>Español</SelectItem>
              <SelectItem value='fr-FR'>Français</SelectItem>
              <SelectItem value='de-DE'>Deutsch</SelectItem>
              <SelectItem value='pt-BR'>Português</SelectItem>
              <SelectItem value='ru-RU'>Русский</SelectItem>
              <SelectItem value='ar-SA'>العربية</SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <Separator />

        <p className='text-sm font-medium'>AI Prompts</p>
        <Field>
          <FieldLabel htmlFor='clip-ai-title-prompt'>Title Generation Prompt</FieldLabel>
          <Textarea
            id='clip-ai-title-prompt'
            rows={3}
            value={clipAiTitlePrompt}
            placeholder={DEFAULT_CLIP_TITLE_PROMPT}
            onChange={e => setClipAiTitlePrompt(e.target.value)}
          />
          <FieldDescription>
            System prompt for AI title generation.{' '}
            {clipAiTitlePrompt !== DEFAULT_CLIP_TITLE_PROMPT && (
              <button
                type='button'
                className='cursor-pointer text-ac hover:underline'
                onClick={() => setClipAiTitlePrompt(DEFAULT_CLIP_TITLE_PROMPT)}
              >
                Reset to default
              </button>
            )}
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor='clip-ai-song-prompt'>Song Detection Prompt</FieldLabel>
          <Textarea
            id='clip-ai-song-prompt'
            rows={3}
            value={clipAiSongPrompt}
            placeholder={DEFAULT_CLIP_SONG_PROMPT}
            onChange={e => setClipAiSongPrompt(e.target.value)}
          />
          <FieldDescription>
            System prompt for AI song detection.{' '}
            {clipAiSongPrompt !== DEFAULT_CLIP_SONG_PROMPT && (
              <button
                type='button'
                className='cursor-pointer text-ac hover:underline'
                onClick={() => setClipAiSongPrompt(DEFAULT_CLIP_SONG_PROMPT)}
              >
                Reset to default
              </button>
            )}
          </FieldDescription>
        </Field>
      </DialogContent>
    </Dialog>
  )
}
