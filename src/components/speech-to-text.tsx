'use client'

import { IconMicrophone, IconPlayerStopFilled, IconRefresh } from '@tabler/icons-react'

import { cn } from '@/lib/cn'

import { BG_OPTIONS, useSettings } from '@/stores/useSettings'

import { useAudioInputs } from '@/hooks/useAudioInputs'
import { LANGUAGES, useSpeechToText } from '@/hooks/useSpeechToText'

import { CaptionBar } from '@/components/caption-overlay'
import ContextSettings from '@/components/context-settings'
import LanguageHintsDropdown from '@/components/language-hints-dropdown'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

import { ActiveStreamingProviderWrapper, useActiveStreamingProvider } from '@/providers/registry'

// Sentinel value for "system default" mic — radix Select disallows empty values.
const DEFAULT_DEVICE = '__default__'

export default function SpeechToText() {
  return (
    <ActiveStreamingProviderWrapper>
      <SpeechToTextContent />
    </ActiveStreamingProviderWrapper>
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

  const audioInputs = useAudioInputs()
  const targetLangName = LANGUAGES.find(l => l.code === targetLanguage)?.name
  const provider = useActiveStreamingProvider()
  const {
    sttMicDeviceId,
    setSttMicDeviceId,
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
    activeSttProviderId,
    providers,
    setProviderConfig,
  } = useSettings()

  const apiKey = providers[activeSttProviderId]?.apiKey ?? ''
  const sttModel = providers[activeSttProviderId]?.sttModel || provider.defaultModel
  const setSttModel = (model: string) => setProviderConfig(activeSttProviderId, { sttModel: model })
  const requiresApiKey = provider.info.needsApiKey
  const caps = provider.capabilities
  const bgValue = BG_OPTIONS.find(o => o.id === bgColor)?.value ?? BG_OPTIONS[0].value

  const permissionGranted = audioInputs.permission === 'granted'
  const permissionDenied = audioInputs.permission === 'denied'
  const permissionUnavailable = audioInputs.permission === 'unavailable'
  const canPromptPermission =
    !permissionGranted && !permissionDenied && !permissionUnavailable && audioInputs.isSupported

  const selectValue = sttMicDeviceId || DEFAULT_DEVICE
  const handleDeviceChange = (value: string) => {
    setSttMicDeviceId(value === DEFAULT_DEVICE ? '' : value)
  }

  // The user may have picked a device that has since been disconnected.
  const selectedDeviceMissing =
    !!sttMicDeviceId && permissionGranted && !audioInputs.devices.some(d => d.deviceId === sttMicDeviceId)

  return (
    <>
      {activeTab === 'stt' && (
        <div className='space-y-4 pt-4'>
          {/* Settings - only visible when idle */}
          {state === 'idle' && (
            <div className='space-y-4'>
              <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
                <Field orientation='vertical'>
                  <FieldLabel htmlFor='stt-model'>Model ({provider.info.label})</FieldLabel>
                  <Select value={sttModel} onValueChange={setSttModel}>
                    <SelectTrigger id='stt-model'>
                      <SelectValue placeholder={provider.defaultModel} />
                    </SelectTrigger>
                    <SelectContent>
                      {(provider.availableModels ?? [{ id: provider.defaultModel, label: provider.defaultModel }]).map(
                        m => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.label}
                          </SelectItem>
                        )
                      )}
                    </SelectContent>
                  </Select>
                </Field>

                <div title={caps.languageHints ? undefined : `${provider.info.label} does not support language hints.`}>
                  <LanguageHintsDropdown
                    value={sttLanguageHints}
                    onChange={setSttLanguageHints}
                    disabled={!caps.languageHints}
                  />
                </div>

                <Field orientation='vertical'>
                  <FieldLabel htmlFor='stt-mic'>Microphone</FieldLabel>
                  <div className='flex gap-2'>
                    <Select
                      value={selectValue}
                      onValueChange={handleDeviceChange}
                      disabled={!permissionGranted && !sttMicDeviceId}
                    >
                      <SelectTrigger id='stt-mic' className='min-w-0 flex-1'>
                        <SelectValue
                          placeholder={
                            permissionDenied
                              ? 'Permission denied'
                              : permissionUnavailable
                                ? 'Not supported'
                                : 'Allow access to list devices'
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={DEFAULT_DEVICE}>System default</SelectItem>
                        {audioInputs.devices
                          .filter(d => d.deviceId)
                          .map((d, idx) => (
                            <SelectItem key={d.deviceId} value={d.deviceId}>
                              {d.label || `Microphone ${idx + 1}`}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    {canPromptPermission ? (
                      <Button
                        variant='outline'
                        tint='accent'
                        onClick={() => audioInputs.requestPermission()}
                        loading={audioInputs.isLoading}
                      >
                        <IconMicrophone />
                        Allow
                      </Button>
                    ) : permissionGranted ? (
                      <Button
                        variant='outline'
                        size='icon'
                        onClick={() => audioInputs.refresh()}
                        title='Refresh device list'
                        aria-label='Refresh device list'
                        disabled={audioInputs.isLoading}
                      >
                        <IconRefresh className={cn(audioInputs.isLoading && 'animate-spin')} />
                      </Button>
                    ) : null}
                  </div>
                  {selectedDeviceMissing && (
                    <FieldDescription className='text-amber-500'>
                      Selected microphone is no longer available — using system default.
                    </FieldDescription>
                  )}
                </Field>
              </div>

              <div className='space-y-2'>
                <Field
                  orientation='horizontal'
                  title={caps.translation ? undefined : `${provider.info.label} does not support live translation.`}
                >
                  <Switch
                    id='translation-toggle'
                    checked={translationEnabled && caps.translation}
                    onCheckedChange={setTranslationEnabled}
                    disabled={!caps.translation}
                  />
                  <FieldLabel htmlFor='translation-toggle'>Enable Translation</FieldLabel>
                </Field>

                <Field
                  orientation='vertical'
                  className='max-w-xs'
                  data-disabled={!translationEnabled || !caps.translation}
                >
                  <FieldLabel htmlFor='target-lang'>Translate to</FieldLabel>
                  <Select
                    value={targetLanguage}
                    onValueChange={setTargetLanguage}
                    disabled={!translationEnabled || !caps.translation}
                  >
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

          {/* Microphone permission banners */}
          {permissionDenied && (
            <Alert tint='warning' label='Microphone access denied'>
              <p className='text-sm'>Enable microphone access in your browser settings, then reload the page.</p>
            </Alert>
          )}
          {permissionUnavailable && (
            <Alert tint='warning' label='Microphone unavailable'>
              <p className='text-sm'>
                Your browser does not expose microphone access. Make sure the page is served over HTTPS and you are
                using a supported browser.
              </p>
            </Alert>
          )}

          {/* Controls */}
          <div className='flex items-center gap-4'>
            {state === 'idle' ? (
              <Button
                variant='solid'
                tint='red'
                onClick={handleStart}
                disabled={(requiresApiKey && !apiKey) || permissionDenied || permissionUnavailable}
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
