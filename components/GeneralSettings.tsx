'use client'

import { IconEye, IconEyeOff } from '@tabler/icons-react'
import { useState } from 'react'

import { LoginSyncTokenInput } from '@/components/LoginSyncTokenInput'
import { ModelSelector } from '@/components/ModelSelector'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Separator } from '@/components/ui/separator'

import { useSettings } from '@/app/hooks/useSettings'

export default function GeneralSettings() {
  const {
    sonioxApiKey,
    setSonioxApiKey,
    aiChatterLlmApiKey,
    setAiChatterLlmApiKey,
    aiChatterLlmEndpoint,
    setAiChatterLlmEndpoint,
    aiChatterLlmModel,
    setAiChatterLlmModel,
    aiChatterContextMaxChars,
    setAiChatterContextMaxChars,
  } = useSettings()
  const [showSonioxKey, setShowSonioxKey] = useState(false)
  const [showLlmKey, setShowLlmKey] = useState(false)

  return (
    <div className='space-y-3'>
      <Separator>Soniox Settings</Separator>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
        <Field orientation='vertical'>
          <FieldLabel htmlFor='api-key'>Soniox API Key</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id='api-key'
              type={showSonioxKey ? 'text' : 'password'}
              placeholder='Enter your Soniox API key'
              value={sonioxApiKey}
              onChange={e => setSonioxApiKey(e.target.value)}
              className='font-mono'
            />
            <InputGroupAddon align='inline-end'>
              <InputGroupButton
                size='icon-xs'
                onClick={() => setShowSonioxKey(prev => !prev)}
                aria-label={showSonioxKey ? 'Hide API key' : 'Show API key'}
              >
                {showSonioxKey ? <IconEyeOff /> : <IconEye />}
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
      </div>

      <Separator>LLM Settings</Separator>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
        <Field orientation='vertical'>
          <FieldLabel htmlFor='llm-api-key'>LLM API Key</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id='llm-api-key'
              type={showLlmKey ? 'text' : 'password'}
              placeholder='Enter your OpenAI-compatible API key'
              value={aiChatterLlmApiKey}
              onChange={e => setAiChatterLlmApiKey(e.target.value)}
              className='font-mono'
            />
            <InputGroupAddon align='inline-end'>
              <InputGroupButton
                size='icon-xs'
                onClick={() => setShowLlmKey(prev => !prev)}
                aria-label={showLlmKey ? 'Hide API key' : 'Show API key'}
              >
                {showLlmKey ? <IconEyeOff /> : <IconEye />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Field>
      </div>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
        <Field orientation='vertical'>
          <FieldLabel htmlFor='llm-endpoint'>API Endpoint</FieldLabel>
          <Input
            id='llm-endpoint'
            type='text'
            placeholder='https://api.openai.com/v1'
            value={aiChatterLlmEndpoint}
            onChange={e => setAiChatterLlmEndpoint(e.target.value)}
            className='font-mono'
          />
        </Field>

        <Field orientation='vertical'>
          <FieldLabel htmlFor='llm-model'>Model</FieldLabel>
          <ModelSelector
            id='llm-model'
            endpoint={aiChatterLlmEndpoint}
            apiKey={aiChatterLlmApiKey}
            value={aiChatterLlmModel}
            onChange={setAiChatterLlmModel}
          />
        </Field>

        <Field orientation='vertical'>
          <FieldLabel htmlFor='llm-context-max-chars'>Context Window</FieldLabel>
          <Input
            id='llm-context-max-chars'
            type='number'
            min={256}
            step={256}
            placeholder='2048'
            value={aiChatterContextMaxChars}
            onChange={e => setAiChatterContextMaxChars(Number(e.target.value))}
            className='font-mono'
          />
        </Field>
      </div>

      <Separator>LAPLACE Login Sync</Separator>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
        <Field orientation='vertical'>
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
    </div>
  )
}
