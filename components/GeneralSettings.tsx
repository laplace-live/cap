'use client'

import { LoginSyncTokenInput } from '@/components/LoginSyncTokenInput'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { useSettings } from '@/app/hooks/useSettings'

export default function GeneralSettings() {
  const { sonioxApiKey, setSonioxApiKey } = useSettings()

  return (
    <div className='flex w-full flex-col gap-6'>
      <Field orientation='vertical' className='max-w-sm'>
        <FieldLabel htmlFor='api-key'>Soniox API Key</FieldLabel>
        <Input
          id='api-key'
          type='password'
          placeholder='Enter your Soniox API key'
          value={sonioxApiKey}
          onChange={e => setSonioxApiKey(e.target.value)}
          className='font-mono'
        />
        <FieldDescription>
          You can get your API key from{' '}
          <a href='https://console.soniox.com' target='_blank' rel='noopener noreferrer'>
            Soniox Dashboard
          </a>
          .
        </FieldDescription>
      </Field>

      <Field orientation='vertical' className='max-w-sm'>
        <FieldLabel>Login Sync Token</FieldLabel>
        <LoginSyncTokenInput />
        <FieldDescription>
          Securely sync your login state via{' '}
          <a href='https://laplace.live/login-sync' target='_blank' rel='noopener'>
            LAPLACE Login Sync
          </a>{' '}
          browser extension.
        </FieldDescription>
      </Field>
    </div>
  )
}
