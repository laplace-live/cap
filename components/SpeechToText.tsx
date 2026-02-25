'use client'

import { SonioxProvider, useMicrophonePermission } from '@soniox/react'
import { IconMicrophone, IconPlayerStopFilled } from '@tabler/icons-react'

import { SONIOX_API_BASE } from '@/lib/const'

import { CaptionBar } from '@/components/CaptionOverlay'
import ContextSettings from '@/components/ContextSettings'
import LanguageHintsDropdown from '@/components/LanguageHintsDropdown'
import { ModelSelector } from '@/components/ModelSelector'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

import { BG_OPTIONS, useSettings } from '@/app/hooks/useSettings'
import { LANGUAGES, useSpeechToText } from '@/app/hooks/useSpeechToText'

// Async key resolver: the SDK calls this once per recording session,
// reading the latest user-provided key from the Zustand store.
// Defined outside the component so the reference is stable and won't
// cause SonioxProvider to re-initialize on every render.
const getApiKey = () => Promise.resolve(useSettings.getState().sonioxApiKey)

export default function SpeechToText() {
  return (
    <SonioxProvider apiKey={getApiKey}>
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
  const {
    sonioxApiKey,
    sonioxSttModel,
    setSonioxSttModel,
    activeTab,
    bgColor,
    setBgColor,
    sttLanguageHints,
    setSttLanguageHints,
    sttContextDomain,
    setSttContextDomain,
    sttContextTopic,
    setSttContextTopic,
    sttContextTerms,
    setSttContextTerms,
    sttContextText,
    setSttContextText,
  } = useSettings()
  const bgValue = BG_OPTIONS.find(o => o.id === bgColor)?.value ?? BG_OPTIONS[0].value

  return (
    <>
      {activeTab === 'stt' && (
        <div className='space-y-4 pt-4'>
          {/* Settings - only visible when idle */}
          {state === 'idle' && (
            <div className='space-y-4'>
              <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
                <Field orientation='vertical'>
                  <FieldLabel htmlFor='stt-model'>Model</FieldLabel>
                  <ModelSelector
                    id='stt-model'
                    endpoint={SONIOX_API_BASE}
                    apiKey={sonioxApiKey}
                    value={sonioxSttModel}
                    onChange={setSonioxSttModel}
                  />
                </Field>

                <LanguageHintsDropdown value={sttLanguageHints} onChange={setSttLanguageHints} />
              </div>

              <div className='space-y-2'>
                <Field orientation='horizontal'>
                  <Switch
                    id='translation-toggle'
                    checked={translationEnabled}
                    onCheckedChange={setTranslationEnabled}
                  />
                  <FieldLabel htmlFor='translation-toggle'>Enable Translation</FieldLabel>
                </Field>

                <Field orientation='vertical' className='max-w-xs' data-disabled={!translationEnabled}>
                  <FieldLabel htmlFor='target-lang'>Translate to</FieldLabel>
                  <Select value={targetLanguage} onValueChange={setTargetLanguage} disabled={!translationEnabled}>
                    <SelectTrigger id='target-lang'>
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
              </div>

              <ContextSettings
                domain={sttContextDomain}
                onDomainChange={setSttContextDomain}
                topic={sttContextTopic}
                onTopicChange={setSttContextTopic}
                terms={sttContextTerms}
                onTermsChange={setSttContextTerms}
                text={sttContextText}
                onTextChange={setSttContextText}
                idPrefix='stt-ctx'
              />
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
              <Button
                variant='solid'
                tint='red'
                onClick={handleStart}
                disabled={!sonioxApiKey || (mic.isDenied && !mic.canRequest)}
              >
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
                  <span className='text-sm text-zinc-600'>
                    Recording
                    {translationEnabled ? ` (translating to ${targetLangName})` : ''}…
                  </span>
                </>
              )}
              {state === 'starting' && <span className='text-sm text-zinc-600'>Starting…</span>}
              {state === 'stopping' && <span className='text-sm text-zinc-600'>Processing final results…</span>}
            </div>

            <div className='ml-auto'>
              <Select value={bgColor} onValueChange={setBgColor}>
                <SelectTrigger className='w-36'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BG_OPTIONS.map(opt => (
                    <SelectItem key={opt.id} value={opt.id}>
                      <div className='flex items-center gap-2'>
                        <span className='inline-block size-3 rounded-full' style={{ backgroundColor: opt.value }} />
                        {opt.label}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Error display */}
          {error && (
            <Alert tint='danger' label='Error'>
              <p className='text-sm'>{error}</p>
            </Alert>
          )}
        </div>
      )}

      {/* Caption overlay — always rendered regardless of active tab */}
      {state !== 'idle' && (
        <div
          data-slot='caption-bar'
          className='fixed inset-x-0 bottom-0 z-50 flex min-h-[120px] flex-col items-start justify-center'
          style={{ backgroundColor: bgValue }}
        >
          <CaptionBar
            originalCaption={originalCaption}
            translationCaption={translationCaption}
            translationEnabled={translationEnabled}
          />
          {!originalCaption && !translationCaption && <div className='min-h-[1em]' />}
        </div>
      )}
    </>
  )
}
