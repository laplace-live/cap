'use client'

import type { ClipStreamMode } from '@/lib/mp4-clip'

import { useSettings } from '@/hooks/useSettings'

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

type ClipsSettingsProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ClipsSettings({ open, onOpenChange, hasSubtitles }: ClipsSettingsProps & { hasSubtitles?: boolean }) {
  const {
    clipPreciseMode,
    setClipPreciseMode,
    clipStreamMode,
    setClipStreamMode,
    clipExportSubtitles,
    setClipExportSubtitles,
  } = useSettings()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Clips Settings</DialogTitle>
        </DialogHeader>
        <Field orientation='horizontal'>
          <FieldContent>
            <FieldLabel htmlFor='clip-precise-mode'>Precise Trim</FieldLabel>
            <FieldDescription>
              Trim clips to exact start time using fMP4 edit lists. May cause audio issues in some players (e.g. VLC).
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
        <Field orientation='horizontal' data-disabled={!hasSubtitles || undefined}>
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
      </DialogContent>
    </Dialog>
  )
}
