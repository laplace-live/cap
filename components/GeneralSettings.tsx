'use client'

import { IconEye, IconEyeOff } from '@tabler/icons-react'
import { useState } from 'react'

import { LoginSyncTokenInput } from '@/components/LoginSyncTokenInput'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'

import { useSettings } from '@/app/hooks/useSettings'

export default function GeneralSettings() {
  const { sonioxApiKey, setSonioxApiKey } = useSettings()
  const [showApiKey, setShowApiKey] = useState(false)

  return (
    <div className='flex w-full flex-col gap-6'>
      <Field orientation='vertical' className='max-w-sm'>
        <FieldLabel htmlFor='api-key'>Soniox API Key</FieldLabel>
        <InputGroup>
          <InputGroupInput
            id='api-key'
            type={showApiKey ? 'text' : 'password'}
            placeholder='Enter your Soniox API key'
            value={sonioxApiKey}
            onChange={e => setSonioxApiKey(e.target.value)}
            className='font-mono'
          />
          <InputGroupAddon align='inline-end'>
            <InputGroupButton
              size='icon-xs'
              onClick={() => setShowApiKey(prev => !prev)}
              aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
            >
              {showApiKey ? <IconEyeOff /> : <IconEye />}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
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
