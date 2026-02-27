'use client'

import { IconMovie } from '@tabler/icons-react'
import { useState } from 'react'

import MediaEditor from '@/components/media-editor'
import { Button } from '@/components/ui/button'

export default function MediaEditorTab() {
  const [editorOpen, setEditorOpen] = useState(false)

  return (
    <div className='space-y-4'>
      <Button variant='solid' tint='accent' onClick={() => setEditorOpen(true)}>
        <IconMovie />
        Open Media Editor
      </Button>

      <MediaEditor open={editorOpen} onOpenChange={setEditorOpen} />
    </div>
  )
}
