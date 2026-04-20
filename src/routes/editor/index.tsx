import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo } from 'react'
import { z } from 'zod'

import { useEditorPayload } from '@/stores/useEditorPayload'

import MediaEditor from '@/components/media-editor'

const editorSearchSchema = z.object({
  mediaUrl: z.url().optional().catch(undefined),
  subtitleUrl: z.url().optional().catch(undefined),
  clipsUrl: z.url().optional().catch(undefined),
  filename: z.string().optional().catch(undefined),
})

export type EditorSearch = z.infer<typeof editorSearchSchema>

export const Route = createFileRoute('/editor/')({
  validateSearch: editorSearchSchema,
  component: EditorRoute,
})

function EditorRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate()

  const payload = useEditorPayload(s => s.payload)
  const clearPayload = useEditorPayload(s => s.clearPayload)

  const mediaBlobUrl = useMemo(() => {
    if (!payload.localMediaFile) return null
    return URL.createObjectURL(payload.localMediaFile)
  }, [payload.localMediaFile])

  useEffect(() => {
    return () => {
      if (mediaBlobUrl) URL.revokeObjectURL(mediaBlobUrl)
    }
  }, [mediaBlobUrl])

  // Drop the in-memory payload when leaving /editor so a later visit doesn't
  // resurface stale data. Deep-link visits with only URL search params still work.
  useEffect(() => {
    return () => clearPayload()
  }, [clearPayload])

  return (
    <MediaEditor
      open
      onOpenChange={open => {
        if (!open) navigate({ to: '/' })
      }}
      transcript={payload.transcript}
      filename={payload.filename ?? search.filename}
      mediaUrl={payload.mediaUrl ?? search.mediaUrl ?? null}
      subtitleUrl={search.subtitleUrl ?? null}
      clipsUrl={search.clipsUrl ?? null}
      mediaBlobUrl={mediaBlobUrl}
      localMediaFile={payload.localMediaFile}
    />
  )
}
