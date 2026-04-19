'use client'

import { IconDownload, IconLanguage, IconPlayerPlay, IconRefresh, IconTrash, IconUsers } from '@tabler/icons-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { cn } from '@/lib/cn'
import { downloadBlob } from '@/lib/download'
import { getLanguageName } from '@/lib/languages'
import { formatDuration } from '@/lib/time'

import { deleteTranscriptionById, getTranscriptById, type TranscriptResult } from '@/hooks/useAsyncTranscription'
import { useSettings } from '@/hooks/useSettings'
import { useTranscriptionList } from '@/hooks/useTranscriptionList'

import MediaEditor from '@/components/media-editor'
import { Alert } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'

import { Badge, type badgeVariantsConfig } from './ui/badge'
import Loading from './ui/loading'

const STATUS_STYLES: Record<string, keyof typeof badgeVariantsConfig.tint> = {
  queued: 'yellow',
  processing: 'blue',
  completed: 'green',
  error: 'red',
}

export default function TranscriptionList() {
  const { sonioxApiKey } = useSettings()
  const { transcriptions, isValidating: listValidating, error: listError, mutate: mutateList } = useTranscriptionList()

  const [viewingTranscript, setViewingTranscript] = useState<{
    id: string
    filename: string
    audioUrl: string | null
    data: TranscriptResult
  } | null>(null)
  const [viewLoading, setViewLoading] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  const handleViewTranscript = async (t: { id: string; filename: string; audio_url: string | null }) => {
    if (!sonioxApiKey) return
    setViewLoading(t.id)
    try {
      const data = await getTranscriptById(sonioxApiKey, t.id)
      setViewingTranscript({ id: t.id, filename: t.filename, audioUrl: t.audio_url, data })
    } catch (err) {
      toast.error(`Failed to load transcript: ${err instanceof Error ? err.message : 'Unknown error'}`)
    } finally {
      setViewLoading(null)
    }
  }

  const handleDownloadJson = async (t: { id: string; filename: string }) => {
    if (!sonioxApiKey) return
    setDownloadingId(t.id)
    try {
      const data = await getTranscriptById(sonioxApiKey, t.id)
      downloadBlob(
        JSON.stringify(data, null, 2),
        `${t.filename.replace(/\.[^.]+$/, '')}_transcript.json`,
        'application/json'
      )
    } catch (err) {
      toast.error(`Failed to download transcript JSON: ${err instanceof Error ? err.message : 'Unknown error'}`)
    } finally {
      setDownloadingId(null)
    }
  }

  const handleDelete = async () => {
    if (!sonioxApiKey || !deleteConfirmId) return
    const id = deleteConfirmId
    setDeleteConfirmId(null)
    setDeletingId(id)
    try {
      await deleteTranscriptionById(sonioxApiKey, id)
      if (viewingTranscript?.id === id) setViewingTranscript(null)
      mutateList()
    } catch (err) {
      toast.error(`Failed to delete transcription: ${err instanceof Error ? err.message : 'Unknown error'}`)
    } finally {
      setDeletingId(null)
    }
  }

  if (!sonioxApiKey) return null

  return (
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
              <div className='min-w-0 flex-1 space-y-1'>
                <p className='truncate font-medium text-sm'>
                  {t.status === 'completed' ? (
                    <button
                      type='button'
                      className='flex cursor-pointer items-center gap-1.5 truncate hover:text-ac'
                      onClick={() => handleViewTranscript(t)}
                      disabled={viewLoading === t.id}
                    >
                      {t.filename}
                      {viewLoading === t.id && <Loading className='size-3' />}
                    </button>
                  ) : (
                    <span>{t.filename}</span>
                  )}
                </p>
                <div className='flex items-center gap-2 text-fg/60 text-xs'>
                  <span>{new Date(t.created_at).toLocaleString()}</span>
                  {t.audio_duration_ms != null && t.audio_duration_ms > 0 && (
                    <>
                      <span>·</span>
                      <span>{formatDuration(t.audio_duration_ms)}</span>
                    </>
                  )}
                </div>
                <div className='flex flex-wrap items-center gap-x-2 gap-y-1 text-fg/60 text-xs'>
                  <Badge size='sm' tint={STATUS_STYLES[t.status]} variant='solid'>
                    {t.status}
                  </Badge>
                  <Badge size='sm' tint='accent' className='border-transparent'>
                    {t.model}
                  </Badge>
                  {t.enable_speaker_diarization && (
                    <Badge size='sm' className='border-transparent'>
                      <IconUsers className='mr-1 size-2' />
                      Speakers
                    </Badge>
                  )}
                  {t.enable_language_identification && (
                    <Badge size='sm' className='border-transparent'>
                      <IconLanguage className='mr-1 size-2' />
                      Lang ID
                    </Badge>
                  )}
                  {t.audio_url && (
                    <Badge size='sm' tint='orange' className='border-transparent'>
                      <IconPlayerPlay className='mr-1 size-2' />
                      Media
                    </Badge>
                  )}
                  {t.language_hints && t.language_hints.length > 0 && (
                    <span className='text-fg/60'>
                      Hints: {t.language_hints.map(c => getLanguageName(c)).join(', ')}
                    </span>
                  )}
                </div>
                {t.status === 'error' && t.error_message && (
                  <p className='mt-0.5 text-red-500 text-xs'>{t.error_message}</p>
                )}
              </div>

              {t.status === 'completed' && (
                <Button
                  variant='ghost'
                  size='icon-sm'
                  onClick={() => handleDownloadJson(t)}
                  disabled={downloadingId === t.id}
                  title='Download raw JSON'
                >
                  {downloadingId === t.id ? <Loading /> : <IconDownload />}
                </Button>
              )}

              {t.status === 'completed' && t.audio_url && (
                <Button variant='ghost' size='icon-sm' asChild title='Download media'>
                  <a href={t.audio_url} download={t.filename} target='_blank' rel='noopener noreferrer'>
                    <IconPlayerPlay />
                  </a>
                </Button>
              )}

              <Button
                variant='ghost'
                tint='red'
                size='icon-sm'
                onClick={() => setDeleteConfirmId(t.id)}
                disabled={deletingId === t.id || t.status === 'processing'}
              >
                {deletingId === t.id ? <Loading /> : <IconTrash />}
              </Button>
            </div>
          ))}
        </div>
      )}

      {viewingTranscript && (
        <MediaEditor
          transcript={viewingTranscript.data}
          filename={viewingTranscript.filename}
          audioUrl={viewingTranscript.audioUrl}
          open={true}
          onOpenChange={open => {
            if (!open) setViewingTranscript(null)
          }}
        />
      )}

      <AlertDialog
        open={!!deleteConfirmId}
        onOpenChange={open => {
          if (!open) setDeleteConfirmId(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Transcription</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this transcription? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant='outline'>Cancel</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant='solid' tint='red' onClick={handleDelete}>
                Delete
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
