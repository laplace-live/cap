'use client'

import { IconDownload, IconEye, IconLoader2, IconRefresh, IconTrash, IconUpload, IconX } from '@tabler/icons-react'
import { useCallback, useRef, useState } from 'react'

import { cn } from '@/lib/cn'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'

import {
  ACCEPTED_AUDIO_FORMATS,
  deleteTranscriptionById,
  getTranscriptById,
  type TranscriptResult,
  tokensToSRT,
  useAsyncTranscription,
} from '@/app/hooks/useAsyncTranscription'
import { useSettings } from '@/app/hooks/useSettings'
import { useTranscriptionList } from '@/app/hooks/useTranscriptionList'

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function formatDuration(ms: number): string {
  const totalSec = Math.round(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return m > 0 ? `${m}m ${s}s` : `${s}s`
}

const STATUS_STYLES: Record<string, string> = {
  queued: 'bg-yellow-100 text-yellow-700',
  processing: 'bg-blue-100 text-blue-700',
  completed: 'bg-green-100 text-green-700',
  error: 'bg-red-100 text-red-700',
}

export default function GenerateSubtitles() {
  const { sonioxApiKey, speakerDiarization, setSpeakerDiarization, languageId, setLanguageId } = useSettings()
  const { step, error, transcript, progress, start, cancel, reset } = useAsyncTranscription()

  const [file, setFile] = useState<File | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const { transcriptions, isValidating: listValidating, error: listError, mutate: mutateList } = useTranscriptionList()
  const [viewingTranscript, setViewingTranscript] = useState<{
    id: string
    filename: string
    data: TranscriptResult
  } | null>(null)
  const [viewLoading, setViewLoading] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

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
    })
    mutateList()
  }

  const handleReset = () => {
    reset()
    setFile(null)
  }

  const handleDownloadSRT = (tr: TranscriptResult, filename: string) => {
    const srt = tokensToSRT(tr.tokens)
    const baseName = filename.replace(/\.[^.]+$/, '')
    downloadBlob(srt, `${baseName}.srt`, 'text/srt')
  }

  const handleDownloadTXT = (tr: TranscriptResult, filename: string) => {
    const baseName = filename.replace(/\.[^.]+$/, '')
    downloadBlob(tr.text, `${baseName}.txt`, 'text/plain')
  }

  const handleViewTranscript = async (t: { id: string; filename: string }) => {
    if (!sonioxApiKey) return
    setViewLoading(t.id)
    try {
      const data = await getTranscriptById(sonioxApiKey, t.id)
      setViewingTranscript({ id: t.id, filename: t.filename, data })
    } catch {
      // handled by SWR or silently ignored
    } finally {
      setViewLoading(null)
    }
  }

  const handleDelete = async (id: string) => {
    if (!sonioxApiKey) return
    setDeletingId(id)
    try {
      await deleteTranscriptionById(sonioxApiKey, id)
      if (viewingTranscript?.id === id) setViewingTranscript(null)
      mutateList()
    } catch {
      // will be reflected on next revalidation
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className='flex w-full flex-col gap-6'>
      {/* Settings */}
      {step === 'idle' && (
        <div className='flex flex-wrap items-center gap-4'>
          <Field orientation='horizontal'>
            <Switch id='speaker-diarization' checked={speakerDiarization} onCheckedChange={setSpeakerDiarization} />
            <FieldLabel htmlFor='speaker-diarization'>Speaker Diarization</FieldLabel>
          </Field>

          <Field orientation='horizontal'>
            <Switch id='language-id' checked={languageId} onCheckedChange={setLanguageId} />
            <FieldLabel htmlFor='language-id'>Language Identification</FieldLabel>
          </Field>
        </div>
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
          <Button variant='solid' tint='blue' onClick={handleGenerate} disabled={!file || !sonioxApiKey}>
            Generate Subtitles
          </Button>
        )}

        {busy && (
          <>
            <Button variant='outline' onClick={cancel}>
              <IconX />
              Cancel
            </Button>
            <div className='flex items-center gap-2 text-sm text-zinc-600'>
              <IconLoader2 className='animate-spin' />
              {progress}
            </div>
          </>
        )}

        {step === 'completed' && transcript && (
          <>
            <Button variant='outline' onClick={() => handleDownloadSRT(transcript, file?.name ?? 'transcript')}>
              <IconDownload />
              Download SRT
            </Button>
            <Button variant='outline' onClick={() => handleDownloadTXT(transcript, file?.name ?? 'transcript')}>
              <IconDownload />
              Download TXT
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

      {/* Current transcript result */}
      {transcript && !viewingTranscript && (
        <div className='flex flex-col gap-2'>
          <h3 className='font-medium text-sm text-zinc-700'>Transcript</h3>
          <div className='max-h-96 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-4'>
            <p className='whitespace-pre-wrap text-sm text-zinc-800 leading-relaxed'>{transcript.text}</p>
          </div>
        </div>
      )}

      {/* ----------------------------------------------------------------- */}
      {/* Transcription list                                                */}
      {/* ----------------------------------------------------------------- */}
      {sonioxApiKey && (
        <div className='flex flex-col gap-3 border-zinc-200 border-t pt-6'>
          <div className='flex items-center justify-between'>
            <h3 className='font-medium text-sm text-zinc-700'>Past Transcriptions</h3>
            <Button variant='ghost' size='sm' onClick={() => mutateList()} disabled={listValidating}>
              <IconRefresh className={cn(listValidating && 'animate-spin')} />
              Refresh
            </Button>
          </div>

          {listError && (
            <Alert tint='danger' label='Error'>
              <p className='text-sm'>{listError.message}</p>
            </Alert>
          )}

          {!listValidating && transcriptions.length === 0 && (
            <p className='text-sm text-zinc-400'>No transcriptions found.</p>
          )}

          {transcriptions.length > 0 && (
            <div className='divide-y divide-zinc-100 rounded-lg border border-zinc-200'>
              {transcriptions.map(t => (
                <div key={t.id} className='flex items-center gap-3 px-4 py-3'>
                  <div className='min-w-0 flex-1'>
                    <p className='truncate font-medium text-sm text-zinc-800'>{t.filename}</p>
                    <div className='flex items-center gap-2 text-xs text-zinc-400'>
                      <span>{new Date(t.created_at).toLocaleString()}</span>
                      {t.audio_duration_ms != null && t.audio_duration_ms > 0 && (
                        <>
                          <span>·</span>
                          <span>{formatDuration(t.audio_duration_ms)}</span>
                        </>
                      )}
                      <span>·</span>
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-0.5 font-medium',
                          STATUS_STYLES[t.status] ?? 'bg-zinc-100 text-zinc-600'
                        )}
                      >
                        {t.status}
                      </span>
                    </div>
                    {t.status === 'error' && t.error_message && (
                      <p className='mt-0.5 text-red-500 text-xs'>{t.error_message}</p>
                    )}
                  </div>

                  <div className='flex shrink-0 items-center gap-1'>
                    {t.status === 'completed' && (
                      <Button
                        variant='ghost'
                        size='icon-sm'
                        onClick={() => handleViewTranscript(t)}
                        disabled={viewLoading === t.id}
                      >
                        {viewLoading === t.id ? <IconLoader2 className='animate-spin' /> : <IconEye />}
                      </Button>
                    )}
                    <Button
                      variant='ghost'
                      tint='red'
                      size='icon-sm'
                      onClick={() => handleDelete(t.id)}
                      disabled={deletingId === t.id || t.status === 'processing'}
                    >
                      {deletingId === t.id ? <IconLoader2 className='animate-spin' /> : <IconTrash />}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Viewing a past transcript */}
          {viewingTranscript && (
            <div className='flex flex-col gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-4'>
              <div className='flex items-center justify-between'>
                <h4 className='font-medium text-sm text-zinc-700'>{viewingTranscript.filename}</h4>
                <div className='flex items-center gap-1'>
                  <Button
                    variant='ghost'
                    size='sm'
                    onClick={() => handleDownloadSRT(viewingTranscript.data, viewingTranscript.filename)}
                  >
                    <IconDownload />
                    SRT
                  </Button>
                  <Button
                    variant='ghost'
                    size='sm'
                    onClick={() => handleDownloadTXT(viewingTranscript.data, viewingTranscript.filename)}
                  >
                    <IconDownload />
                    TXT
                  </Button>
                  <Button variant='ghost' size='sm' onClick={() => setViewingTranscript(null)}>
                    <IconX />
                    Close
                  </Button>
                </div>
              </div>
              <div className='max-h-80 overflow-y-auto rounded-md bg-white p-3'>
                <p className='whitespace-pre-wrap text-sm text-zinc-800 leading-relaxed'>
                  {viewingTranscript.data.text}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
