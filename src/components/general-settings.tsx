'use client'

import { IconEye, IconEyeOff } from '@tabler/icons-react'
import { useState } from 'react'

import { isS3Configured, useSettings } from '@/stores/useSettings'

import { LoginSyncTokenInput } from '@/components/login-sync-token-input'
import { ModelSelector } from '@/components/model-selector'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'

import { listAsyncProviders, listStreamingProviders } from '@/providers/registry'
import { Badge } from './ui/badge'

export default function GeneralSettings() {
  const {
    aiChatterLlmApiKey,
    setAiChatterLlmApiKey,
    aiChatterLlmEndpoint,
    setAiChatterLlmEndpoint,
    aiChatterLlmModel,
    setAiChatterLlmModel,
    aiChatterContextMaxChars,
    setAiChatterContextMaxChars,
    s3Endpoint,
    setS3Endpoint,
    s3AccessKeyId,
    setS3AccessKeyId,
    s3SecretAccessKey,
    setS3SecretAccessKey,
    s3BucketName,
    setS3BucketName,
    s3PublicUrl,
    setS3PublicUrl,
    activeSttProviderId,
    setActiveSttProviderId,
    activeAsyncProviderId,
    setActiveAsyncProviderId,
    providers,
    setProviderConfig,
  } = useSettings()
  const s3Active = useSettings(isS3Configured)
  const streamingProviders = listStreamingProviders()
  const asyncProviders = listAsyncProviders()
  const sonioxApiKey = providers.soniox?.apiKey ?? ''
  const setSonioxApiKey = (apiKey: string) => setProviderConfig('soniox', { apiKey })
  const [showSonioxKey, setShowSonioxKey] = useState(false)
  const [showLlmKey, setShowLlmKey] = useState(false)
  const [showS3AccessKey, setShowS3AccessKey] = useState(false)
  const [showS3SecretKey, setShowS3SecretKey] = useState(false)

  return (
    <div className='space-y-3'>
      <Separator>STT Provider</Separator>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
        <Field orientation='vertical'>
          <FieldLabel htmlFor='active-stt-provider'>Real-time provider</FieldLabel>
          <Select
            value={activeSttProviderId}
            onValueChange={v => setActiveSttProviderId(v as typeof activeSttProviderId)}
          >
            <SelectTrigger id='active-stt-provider'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {streamingProviders.map(p => (
                <SelectItem key={p.info.id} value={p.info.id}>
                  {p.info.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field orientation='vertical'>
          <FieldLabel htmlFor='active-async-provider'>Async (subtitle) provider</FieldLabel>
          <Select
            value={activeAsyncProviderId}
            onValueChange={v => setActiveAsyncProviderId(v as typeof activeAsyncProviderId)}
          >
            <SelectTrigger id='active-async-provider'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {asyncProviders.map(p => (
                <SelectItem key={p.info.id} value={p.info.id}>
                  {p.info.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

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

      <Separator>
        S3-Compatible Storage
        {s3Active && (
          <Badge size='sm' tint='green'>
            Active
          </Badge>
        )}
      </Separator>

      <Accordion type='single' collapsible>
        <AccordionItem value='s3-setup'>
          <AccordionTrigger>Setup Instructions</AccordionTrigger>
          <AccordionContent className='space-y-3 text-sm'>
            <p>
              Connect an S3-compatible storage provider (Cloudflare R2, AWS S3, MinIO, Backblaze B2, DigitalOcean
              Spaces, etc.) to enable two features:
            </p>
            <ul className='list-disc space-y-1 pl-4'>
              <li>
                <strong className='text-fg/80'>Audio playback</strong> — uploaded audio files are stored in your bucket
                and accessible via a public URL, allowing in-browser playback alongside the transcript with
                click-to-seek.
              </li>
              <li>
                <strong className='text-fg/80'>URL-based transcription</strong> — instead of uploading files to Soniox
                directly, the public URL is passed via the <code className='text-fg/80'>audio_url</code> parameter,
                keeping a permanent copy of the audio in your storage.
              </li>
            </ul>
            <p>Fill in all 5 fields below to activate. When not configured, files are uploaded directly to Soniox.</p>
            <h3 className='font-bold'>Required CORS policy</h3>
            <p>Add this CORS configuration to your bucket to allow browser uploads:</p>
            <pre className='overflow-x-auto rounded-md bg-fg/5 p-3 font-mono leading-relaxed'>
              {`[
  {
    "AllowedOrigins": [
      "https://cap.laplace.live"
    ],
    "AllowedMethods": [
      "GET",
      "PUT",
      "POST",
      "DELETE",
      "HEAD"
    ],
    "AllowedHeaders": [
      "*"
    ],
    "ExposeHeaders": [
      "ETag"
    ]
  }
]`}
            </pre>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
        <Field orientation='vertical'>
          <FieldLabel htmlFor='s3-endpoint'>Endpoint</FieldLabel>
          <Input
            id='s3-endpoint'
            type='text'
            placeholder='https://<account>.r2.cloudflarestorage.com'
            value={s3Endpoint}
            onChange={e => setS3Endpoint(e.target.value)}
            className='font-mono'
          />
        </Field>

        <Field orientation='vertical'>
          <FieldLabel htmlFor='s3-access-key'>Access Key ID</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id='s3-access-key'
              type={showS3AccessKey ? 'text' : 'password'}
              placeholder='Access Key ID'
              value={s3AccessKeyId}
              onChange={e => setS3AccessKeyId(e.target.value)}
              className='font-mono'
            />
            <InputGroupAddon align='inline-end'>
              <InputGroupButton
                size='icon-xs'
                onClick={() => setShowS3AccessKey(prev => !prev)}
                aria-label={showS3AccessKey ? 'Hide access key' : 'Show access key'}
              >
                {showS3AccessKey ? <IconEyeOff /> : <IconEye />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Field>

        <Field orientation='vertical'>
          <FieldLabel htmlFor='s3-secret-key'>Secret Access Key</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id='s3-secret-key'
              type={showS3SecretKey ? 'text' : 'password'}
              placeholder='Secret Access Key'
              value={s3SecretAccessKey}
              onChange={e => setS3SecretAccessKey(e.target.value)}
              className='font-mono'
            />
            <InputGroupAddon align='inline-end'>
              <InputGroupButton
                size='icon-xs'
                onClick={() => setShowS3SecretKey(prev => !prev)}
                aria-label={showS3SecretKey ? 'Hide secret key' : 'Show secret key'}
              >
                {showS3SecretKey ? <IconEyeOff /> : <IconEye />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Field>
      </div>

      <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
        <Field orientation='vertical'>
          <FieldLabel htmlFor='s3-bucket'>Bucket Name</FieldLabel>
          <Input
            id='s3-bucket'
            type='text'
            placeholder='my-audio-bucket'
            value={s3BucketName}
            onChange={e => setS3BucketName(e.target.value)}
            className='font-mono'
          />
        </Field>

        <Field orientation='vertical'>
          <FieldLabel htmlFor='s3-public-url'>Public URL Prefix</FieldLabel>
          <Input
            id='s3-public-url'
            type='text'
            placeholder='https://pub-xxx.r2.dev'
            value={s3PublicUrl}
            onChange={e => setS3PublicUrl(e.target.value)}
            className='font-mono'
          />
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
