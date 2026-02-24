'use client'

import { IconEye, IconLanguage, IconLoader2, IconRefresh, IconTrash, IconUsers } from '@tabler/icons-react'
import { useState } from 'react'

import { cn } from '@/lib/cn'
import { getLanguageName } from '@/lib/languages'

import TranscriptViewer from '@/components/TranscriptViewer'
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

import { deleteTranscriptionById, getTranscriptById, type TranscriptResult } from '@/app/hooks/useAsyncTranscription'
import { useSettings } from '@/app/hooks/useSettings'
import { useTranscriptionList } from '@/app/hooks/useTranscriptionList'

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

export default function TranscriptionList() {
  const { sonioxApiKey } = useSettings()
  const { transcriptions, isValidating: listValidating, error: listError, mutate: mutateList } = useTranscriptionList()

  const [viewingTranscript, setViewingTranscript] = useState<{
    id: string
    filename: string
    data: TranscriptResult
  } | null>(null)
  const [viewLoading, setViewLoading] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null)

  const handleViewTranscript = async (t: { id: string; filename: string }) => {
    if (!sonioxApiKey) return
    setViewLoading(t.id)
    try {
      const data = await getTranscriptById(sonioxApiKey, t.id)
      setViewingTranscript({ id: t.id, filename: t.filename, data })
    } catch {
    } finally {
      setViewLoading(null)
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
    } catch {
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
                <div className='mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-400'>
                  <span>{t.model}</span>
                  {t.enable_speaker_diarization && (
                    <span className='inline-flex items-center gap-0.5 rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-500'>
                      <IconUsers className='size-3' />
                      Speakers
                    </span>
                  )}
                  {t.enable_language_identification && (
                    <span className='inline-flex items-center gap-0.5 rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-500'>
                      <IconLanguage className='size-3' />
                      Lang ID
                    </span>
                  )}
                  {t.language_hints && t.language_hints.length > 0 && (
                    <span className='text-zinc-400'>
                      Hints: {t.language_hints.map(c => getLanguageName(c)).join(', ')}
                    </span>
                  )}
                </div>
                {t.status === 'error' && t.error_message && (
                  <p className='mt-0.5 text-red-500 text-xs'>{t.error_message}</p>
                )}
              </div>

              <div className='flex shrink-0 items-center gap-1'>
                {t.status === 'completed' && (
                  <Button
                    variant='ghost'
                    size='sm'
                    onClick={() => handleViewTranscript(t)}
                    disabled={viewLoading === t.id}
                  >
                    {viewLoading === t.id ? <IconLoader2 className='animate-spin' /> : <IconEye />}
                    View Transcript
                  </Button>
                )}
                <Button
                  variant='ghost'
                  tint='red'
                  size='icon-sm'
                  onClick={() => setDeleteConfirmId(t.id)}
                  disabled={deletingId === t.id || t.status === 'processing'}
                >
                  {deletingId === t.id ? <IconLoader2 className='animate-spin' /> : <IconTrash />}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {viewingTranscript && (
        <TranscriptViewer
          transcript={viewingTranscript.data}
          filename={viewingTranscript.filename}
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
