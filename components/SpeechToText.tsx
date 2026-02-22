'use client'

import { SonioxProvider, useMicrophonePermission } from '@soniox/react'
import { IconMicrophone, IconPlayerStopFilled } from '@tabler/icons-react'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

import { LANGUAGES, useSpeechToText } from '@/app/hooks/useSpeechToText'
import CaptionPanel from './CaptionPanel'

export default function SpeechToText() {
  return (
    <SonioxProvider apiKey={process.env.NEXT_PUBLIC_SONIOX_API_KEY || ''}>
      <SpeechToTextContent />
    </SonioxProvider>
  )
}

function SpeechToTextContent() {
  const {
    state,
    error,
    originalCaption,
    translationCaption,
    translationEnabled,
    setTranslationEnabled,
    targetLanguage,
    setTargetLanguage,
    handleStart,
    handleStop,
    handleCancel,
  } = useSpeechToText()

  const mic = useMicrophonePermission({ autoCheck: true })
  const targetLangName = LANGUAGES.find(l => l.code === targetLanguage)?.name

  return (
    <div className='flex w-full flex-col gap-6'>
      {/* Translation Settings - only visible when idle */}
      {state === 'idle' && (
        <div className='flex flex-wrap items-center gap-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900'>
          <Field orientation='horizontal'>
            <Switch id='translation-toggle' checked={translationEnabled} onCheckedChange={setTranslationEnabled} />
            <FieldLabel htmlFor='translation-toggle'>Enable Translation</FieldLabel>
          </Field>

          {translationEnabled && (
            <Field orientation='horizontal'>
              <FieldLabel htmlFor='target-lang'>Translate to:</FieldLabel>
              <Select value={targetLanguage} onValueChange={setTargetLanguage}>
                <SelectTrigger id='target-lang' className='w-40'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map(lang => (
                    <SelectItem key={lang.code} value={lang.code}>
                      {lang.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </div>
      )}

      {/* Microphone permission banner */}
      {mic.isDenied && (
        <Alert tint='warning' label='Microphone access denied'>
          <p className='text-sm'>
            {mic.canRequest
              ? 'Click the button below to grant microphone access.'
              : 'Please enable microphone access in your browser settings and reload the page.'}
          </p>
          {mic.canRequest && (
            <Button variant='solid' tint='amber' onClick={mic.check}>
              Request Permission
            </Button>
          )}
        </Alert>
      )}

      {/* Controls */}
      <div className='flex items-center gap-4'>
        {state === 'idle' ? (
          <Button variant='solid' tint='red' onClick={handleStart} disabled={mic.isDenied && !mic.canRequest}>
            <IconMicrophone />
            Start Recording
          </Button>
        ) : (
          <>
            <Button variant='solid' onClick={handleStop} disabled={state === 'stopping'}>
              <IconPlayerStopFilled />
              {state === 'stopping' ? 'Stopping…' : 'Stop'}
            </Button>
            <Button variant='outline' onClick={handleCancel}>
              Cancel
            </Button>
          </>
        )}

        {/* Status indicator */}
        <div className='flex items-center gap-2'>
          {state === 'recording' && (
            <>
              <span className='relative flex h-3 w-3'>
                <span className='absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-75'></span>
                <span className='relative inline-flex h-3 w-3 rounded-full bg-rose-500'></span>
              </span>
              <span className='text-sm text-zinc-600 dark:text-zinc-400'>
                Recording
                {translationEnabled ? ` (translating to ${targetLangName})` : ''}…
              </span>
            </>
          )}
          {state === 'starting' && <span className='text-sm text-zinc-600 dark:text-zinc-400'>Starting…</span>}
          {state === 'stopping' && (
            <span className='text-sm text-zinc-600 dark:text-zinc-400'>Processing final results…</span>
          )}
        </div>
      </div>

      {/* Error display */}
      {error && (
        <Alert tint='danger' label='Error'>
          <p className='text-sm'>{error}</p>
        </Alert>
      )}

      {/* Captions Display */}
      <div className='flex flex-col gap-4'>
        <CaptionPanel
          title={translationEnabled ? 'Original' : 'Transcription'}
          caption={originalCaption}
          emptyText={state === 'idle' ? "Click 'Start Recording' and speak into your microphone…" : 'Listening…'}
        />

        {translationEnabled && (
          <CaptionPanel
            title={`Translation (${targetLangName})`}
            caption={translationCaption}
            emptyText={state === 'idle' ? 'Translation will appear here…' : 'Translating…'}
            variant='blue'
          />
        )}
      </div>
    </div>
  )
}
