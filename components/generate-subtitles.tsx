'use client'

import { IconDownload, IconEye, IconX } from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'

import { SONIOX_API_BASE } from '@/lib/const'
import { downloadBlob } from '@/lib/download'

import { ACCEPTED_AUDIO_FORMATS, useAsyncTranscription } from '@/hooks/useAsyncTranscription'
import { isS3Configured, useSettings } from '@/hooks/useSettings'
import { useTranscriptionList } from '@/hooks/useTranscriptionList'

import ContextSettings, { buildTranscriptionContext } from '@/components/context-settings'
import { FileDropZone } from '@/components/file-dropzone'
import LanguageHintsDropdown from '@/components/language-hints-dropdown'
import MediaEditor from '@/components/media-editor'
import { ModelSelector } from '@/components/model-selector'
import TranscriptionList from '@/components/transcription-list'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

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
  const { step, error, transcript, audioUrl, progress, jobCreatedCount, start, cancel, reset } = useAsyncTranscription()
  const { mutate: mutateList } = useTranscriptionList()

  useEffect(() => {
    if (step === 'transcribing' || step === 'completed') {
      mutateList()
    }
  }, [step, mutateList])

  useEffect(() => {
    if (jobCreatedCount > 0) mutateList()
  }, [jobCreatedCount, mutateList])

  const s3Ready = useSettings(isS3Configured)
  const [useExternalStorage, setUseExternalStorage] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [viewerOpen, setViewerOpen] = useState(false)

  const localMediaUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => {
    return () => {
      if (localMediaUrl) URL.revokeObjectURL(localMediaUrl)
    }
  }, [localMediaUrl])

  const busy = step === 'uploading' || step === 'transcribing'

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

      {step === 'idle' && (
        <FileDropZone
          accept={ACCEPTED_AUDIO_FORMATS}
          file={file}
          onFileSelect={setFile}
          description='Drop an audio file here, or click to browse'
          hint='Supported: AAC, AIFF, FLAC, MP3, OGG, WAV, WebM, M4A, MP4'
        />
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
            <Button
              variant='outline'
              onClick={() => {
                const baseName = file?.name?.replace(/\.[^.]+$/, '') ?? 'transcript'
                downloadBlob(JSON.stringify(transcript, null, 2), `${baseName}_transcript.json`, 'application/json')
              }}
            >
              <IconDownload />
              Download Raw JSON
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
        <MediaEditor
          transcript={transcript}
          filename={file?.name ?? 'transcript'}
          audioUrl={audioUrl}
          localMediaUrl={localMediaUrl}
          localMediaFile={file}
          open={viewerOpen}
          onOpenChange={setViewerOpen}
        />
      )}

      <TranscriptionList />
    </div>
  )
}
