'use client'

import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { useSettings } from '@/app/hooks/useSettings'

export default function GeneralSettings() {
  const { sonioxApiKey, setSonioxApiKey } = useSettings()

  return (
    <div className='flex w-full flex-col gap-6'>
      <Field orientation='vertical'>
        <FieldLabel htmlFor='api-key'>Soniox API Key</FieldLabel>
        <Input
          id='api-key'
          type='password'
          placeholder='Enter your Soniox API key'
          value={sonioxApiKey}
          onChange={e => setSonioxApiKey(e.target.value)}
          className='max-w-sm font-mono'
        />
      </Field>
    </div>
  )
}
