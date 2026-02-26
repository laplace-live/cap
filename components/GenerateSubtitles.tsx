'use client'

import { IconEye, IconUpload, IconX } from '@tabler/icons-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { cn } from '@/lib/cn'
import { SONIOX_API_BASE } from '@/lib/const'

import ContextSettings, { buildTranscriptionContext } from '@/components/ContextSettings'
import LanguageHintsDropdown from '@/components/LanguageHintsDropdown'
import { ModelSelector } from '@/components/ModelSelector'
import TranscriptionList from '@/components/TranscriptionList'
import TranscriptViewer from '@/components/TranscriptViewer'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

import { ACCEPTED_AUDIO_FORMATS, useAsyncTranscription } from '@/app/hooks/useAsyncTranscription'
import { isS3Configured, useSettings } from '@/app/hooks/useSettings'
import { useTranscriptionList } from '@/app/hooks/useTranscriptionList'
import Loading from './ui/loading'

export default function GenerateSubtitles() {
  const {
    sonioxApiKey,
    sonioxAsyncModel,
    setSonioxAsyncModel,
    speakerDiarization,
    setSpeakerDiarization,
    languageId,
    setLanguageId,
    subtitleLanguageHints,
    setSubtitleLanguageHints,
    subtitleContextDomain,
    setSubtitleContextDomain,
    subtitleContextTopic,
    setSubtitleContextTopic,
    subtitleContextTerms,
    setSubtitleContextTerms,
    subtitleContextText,
    setSubtitleContextText,
  } = useSettings()
  const { step, error, transcript, audioUrl, progress, start, cancel, reset } = useAsyncTranscription()
  const { mutate: mutateList } = useTranscriptionList()

  useEffect(() => {
    if (step === 'transcribing' || step === 'completed') {
      mutateList()
    }
  }, [step, mutateList])

  const s3Ready = useSettings(isS3Configured)
  const [useExternalStorage, setUseExternalStorage] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [viewerOpen, setViewerOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const localMediaUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => {
    return () => {
      if (localMediaUrl) URL.revokeObjectURL(localMediaUrl)
    }
  }, [localMediaUrl])

  const busy = step === 'uploading' || step === 'transcribing'

  const handleFiles = useCallback((files: FileList | null) => {
    if (!files?.length) return
    setFile(files[0])
  }, [])

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      handleFiles(e.dataTransfer.files)
    },
    [handleFiles]
  )

  const handleGenerate = async () => {
    if (!file) return
    await start(file, {
      enableSpeakerDiarization: speakerDiarization,
      enableLanguageIdentification: languageId,
      languageHints: subtitleLanguageHints,
      useExternalStorage,
      context: buildTranscriptionContext({
        domain: subtitleContextDomain,
        topic: subtitleContextTopic,
        terms: subtitleContextTerms,
        text: subtitleContextText,
      }),
    })
  }

  const handleReset = () => {
    reset()
    setFile(null)
    setViewerOpen(false)
  }

  return (
    <div className='space-y-4'>
      {/* Settings */}
      {step === 'idle' && (
        <div className='space-y-4'>
          {/* Models */}
          <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
            <Field orientation='vertical'>
              <FieldLabel htmlFor='async-model'>Model</FieldLabel>
              <ModelSelector
                id='async-model'
                endpoint={SONIOX_API_BASE}
                apiKey={sonioxApiKey}
                value={sonioxAsyncModel}
                onChange={setSonioxAsyncModel}
              />
            </Field>

            <LanguageHintsDropdown value={subtitleLanguageHints} onChange={setSubtitleLanguageHints} />
          </div>

          <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
            <Field orientation='horizontal'>
              <Switch id='speaker-diarization' checked={speakerDiarization} onCheckedChange={setSpeakerDiarization} />
              <FieldLabel htmlFor='speaker-diarization'>Speaker Diarization</FieldLabel>
            </Field>

            <Field orientation='horizontal'>
              <Switch id='language-id' checked={languageId} onCheckedChange={setLanguageId} />
              <FieldLabel htmlFor='language-id'>Language Identification</FieldLabel>
            </Field>
          </div>
        </div>
      )}

      {step === 'idle' && (
        <ContextSettings
          domain={subtitleContextDomain}
          onDomainChange={setSubtitleContextDomain}
          topic={subtitleContextTopic}
          onTopicChange={setSubtitleContextTopic}
          terms={subtitleContextTerms}
          onTermsChange={setSubtitleContextTerms}
          text={subtitleContextText}
          onTextChange={setSubtitleContextText}
          idPrefix='sub-ctx'
        />
      )}

      {/* File picker */}
      {step === 'idle' && (
        <div>
          <input
            ref={inputRef}
            type='file'
            accept={ACCEPTED_AUDIO_FORMATS}
            className='hidden'
            onChange={e => handleFiles(e.target.files)}
          />

          <button
            type='button'
            onClick={() => inputRef.current?.click()}
            onDragOver={e => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={cn(
              'flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 transition-colors',
              dragOver ? 'border-blue-400 bg-blue-50' : 'border-zinc-300 hover:border-zinc-400'
            )}
          >
            <IconUpload className='size-8 text-zinc-400' />
            {file ? (
              <p className='text-sm text-zinc-700'>
                <span className='font-medium'>{file.name}</span>{' '}
                <span className='text-zinc-400'>({(file.size / 1_048_576).toFixed(1)} MB)</span>
              </p>
            ) : (
              <p className='text-sm text-zinc-500'>Drop an audio file here, or click to browse</p>
            )}
            <p className='text-xs text-zinc-400'>Supported: AAC, AIFF, FLAC, MP3, OGG, WAV, WebM, M4A, MP4</p>
          </button>
        </div>
      )}

      {/* Actions */}
      <div className='flex items-center gap-3'>
        {step === 'idle' && (
          <>
            <Button variant='solid' tint='accent' onClick={handleGenerate} disabled={!file || !sonioxApiKey}>
              Generate Subtitles
            </Button>
            {s3Ready && (
              <span className='flex items-center gap-1.5'>
                <Switch
                  id='use-external-storage'
                  checked={useExternalStorage}
                  onCheckedChange={setUseExternalStorage}
                />
                <Label htmlFor='use-external-storage' className='text-xs'>
                  Use External Storage
                </Label>
              </span>
            )}
          </>
        )}

        {busy && (
          <>
            <Button variant='outline' onClick={cancel}>
              <IconX />
              Cancel
            </Button>
            <div className='flex items-center gap-2 text-sm text-zinc-600'>
              <Loading />
              {progress}
            </div>
          </>
        )}

        {step === 'completed' && transcript && (
          <>
            <Button variant='outline' onClick={() => setViewerOpen(true)}>
              <IconEye />
              View Transcript
            </Button>
            <Button variant='ghost' onClick={handleReset}>
              Start Over
            </Button>
          </>
        )}

        {step === 'error' && (
          <Button variant='outline' onClick={handleReset}>
            Try Again
          </Button>
        )}
      </div>

      {/* Error */}
      {error && (
        <Alert tint='danger' label='Error'>
          <p className='text-sm'>{error}</p>
        </Alert>
      )}

      {transcript && (
        <TranscriptViewer
          transcript={transcript}
          filename={file?.name ?? 'transcript'}
          audioUrl={audioUrl}
          localMediaUrl={localMediaUrl}
          open={viewerOpen}
          onOpenChange={setViewerOpen}
        />
      )}

      <TranscriptionList />
    </div>
  )
}
