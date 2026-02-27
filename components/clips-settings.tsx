'use client'

import { useSettings } from '@/hooks/useSettings'

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'

type ClipsSettingsProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ClipsSettings({ open, onOpenChange }: ClipsSettingsProps) {
  const { clipPreciseMode, setClipPreciseMode } = useSettings()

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
              Trim clips to exact start time using MP4 edit lists. May cause audio issues in some players (e.g. VLC).
            </FieldDescription>
          </FieldContent>
          <Switch id='clip-precise-mode' checked={clipPreciseMode} onCheckedChange={setClipPreciseMode} />
        </Field>
      </DialogContent>
    </Dialog>
  )
}
