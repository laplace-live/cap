'use client'

import {
  IconAlertHexagon,
  IconEye,
  IconEyeOff,
  IconLink,
  IconLinkOff,
  IconPlayerStopFilled,
  IconPlus,
  IconRocket,
  IconTrash,
} from '@tabler/icons-react'
import { useState } from 'react'

import { useSettings } from '@/stores/useSettings'

import { type AiChatterLogEntry, useAiChatter } from '@/hooks/useAiChatter'
import { useViewerChat } from '@/hooks/useViewerChat'

import { RoomSelect } from '@/components/room-select'
import { Alert } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'

function statusBadge(status: AiChatterLogEntry['status']) {
  switch (status) {
    case 'generating':
      return <Badge tint='blue'>Generating</Badge>
    case 'sending':
      return <Badge tint='amber'>Sending</Badge>
    case 'sent':
      return <Badge tint='green'>Sent</Badge>
    case 'skipped':
      return <Badge tint='default'>Skipped</Badge>
    case 'error':
      return <Badge tint='red'>Error</Badge>
  }
}

export default function AiChatter() {
  const {
    activeTab,
    setAiChatterSystemPrompt,
    aiChatterPromptPresets,
    setAiChatterPromptPresets,
    aiChatterActivePresetId,
    setAiChatterActivePresetId,
    aiChatterLlmApiKey,
    aiChatterRoomId,
    setAiChatterRoomId,
    loginSyncToken,
    loginSyncTokenHistory,
    aiChatterLebUrl,
    setAiChatterLebUrl,
    aiChatterLebToken,
    setAiChatterLebToken,
    aiChatterLebRoomIds,
    setAiChatterLebRoomIds,
    aiChatterViewerChatInterval,
    setAiChatterViewerChatInterval,
  } = useSettings()

  const {
    connectionState,
    messages: viewerMessages,
    totalReceived: viewerChatTotalReceived,
    isConnected: lebConnected,
    connect: lebConnect,
    disconnect: lebDisconnect,
  } = useViewerChat()

  const activeTokenUid = loginSyncTokenHistory.find(item => item.token === loginSyncToken)?.uid
  const viewerChats = viewerMessages
    .filter(m => !activeTokenUid || m.uid.toString() !== activeTokenUid)
    .map(m => ({
      username: m.username,
      message: m.message,
    }))

  const { enabled, setEnabled, processing, log, clearLog } = useAiChatter(
    lebConnected ? viewerChats : undefined,
    lebConnected ? viewerChatTotalReceived : 0
  )

  const canEnable = !!aiChatterLlmApiKey && !!aiChatterRoomId && !!loginSyncToken

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [showLebToken, setShowLebToken] = useState(false)
  const activePreset = aiChatterPromptPresets.find(p => p.id === aiChatterActivePresetId) || aiChatterPromptPresets[0]

  const handlePresetChange = (presetId: string) => {
    setAiChatterActivePresetId(presetId)
    const preset = aiChatterPromptPresets.find(p => p.id === presetId)
    if (preset) setAiChatterSystemPrompt(preset.content)
  }

  const handleAddPreset = () => {
    const id = crypto.randomUUID()
    setAiChatterPromptPresets(prev => [...prev, { id, title: 'New Preset', content: '' }])
    setAiChatterActivePresetId(id)
    setAiChatterSystemPrompt('')
  }

  const handleDeletePreset = () => {
    const remaining = aiChatterPromptPresets.filter(p => p.id !== aiChatterActivePresetId)
    setAiChatterPromptPresets(remaining)
    if (remaining.length > 0) {
      setAiChatterActivePresetId(remaining[0].id)
      setAiChatterSystemPrompt(remaining[0].content)
    }
    setDeleteDialogOpen(false)
  }

  const handleRenamePreset = (title: string) => {
    setAiChatterPromptPresets(prev => prev.map(p => (p.id === aiChatterActivePresetId ? { ...p, title } : p)))
  }

  const handleContentChange = (content: string) => {
    setAiChatterSystemPrompt(content)
    setAiChatterPromptPresets(prev => prev.map(p => (p.id === aiChatterActivePresetId ? { ...p, content } : p)))
  }

  if (activeTab !== 'ai-chatter') return null

  return (
    <div className='space-y-3 pt-4'>
      <Alert tint='warning' label='AI Chatter is deprecated'>
        <p className='text-sm'>
          This proof-of-concept feature is no longer actively maintained and will be removed in a future release.
          We&rsquo;ve built a dedicated successor with better personas, and richer viewer-chat context. Check out{' '}
          <a
            href='https://subspace.institute/docs/laplace-chatterbox'
            target='_blank'
            rel='noopener'
            className='font-medium underline underline-offset-2'
          >
            LAPLACE Chatterbox
          </a>
          .
        </p>
      </Alert>

      {!aiChatterLlmApiKey && (
        <Alert tint='warning' label='LLM API Key required'>
          <p className='text-sm'>
            Please set an LLM API Key in the <strong>General</strong> tab to use AI Chatter.
          </p>
        </Alert>
      )}

      {!loginSyncToken && (
        <Alert tint='warning' label='Login Sync Token required'>
          <p className='text-sm'>
            Please set a Login Sync Token in the <strong>General</strong> tab to send chat messages.
          </p>
        </Alert>
      )}

      <div className='flex flex-col gap-4'>
        <Field orientation='vertical'>
          <FieldLabel>System Prompt</FieldLabel>

          <div className='flex items-center gap-2'>
            <Select value={activePreset?.id ?? ''} onValueChange={handlePresetChange}>
              <SelectTrigger>
                <SelectValue placeholder='Select a preset' />
              </SelectTrigger>
              <SelectContent>
                {aiChatterPromptPresets.map(preset => (
                  <SelectItem key={preset.id} value={preset.id}>
                    {preset.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button variant='outline' onClick={handleAddPreset}>
              <IconPlus className='size-4' />
              Add
            </Button>

            <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
              <AlertDialogTrigger asChild>
                <Button variant='outline' disabled={aiChatterPromptPresets.length <= 1}>
                  <IconTrash className='size-4' />
                  Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent size='sm'>
                <AlertDialogHeader>
                  <AlertDialogMedia className='bg-rose-500/10 text-rose-500'>
                    <IconAlertHexagon />
                  </AlertDialogMedia>
                  <AlertDialogTitle>Delete Preset</AlertDialogTitle>
                  <AlertDialogDescription>
                    Are you sure you want to delete &ldquo;{activePreset?.title}&rdquo;? This action cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction tint='red' onClick={handleDeletePreset}>
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          <Input
            placeholder='Preset title'
            value={activePreset?.title ?? ''}
            onChange={e => handleRenamePreset(e.target.value)}
          />

          <Textarea
            id='ai-chatter-system-prompt'
            placeholder='Describe the personality and behavior of the AI chatter...'
            value={activePreset?.content ?? ''}
            onChange={e => handleContentChange(e.target.value)}
            rows={3}
            className='max-h-96'
          />
          <FieldDescription>
            Defines the character and style of generated chat messages. Output is enforced to max 40 characters via
            structured output.
          </FieldDescription>
        </Field>

        <Field orientation='vertical'>
          <FieldLabel>Target Room</FieldLabel>
          <RoomSelect value={aiChatterRoomId} onValueChange={setAiChatterRoomId} disabled={enabled} />
        </Field>

        <Separator>Viewer Chat Context</Separator>

        <FieldDescription>
          This feature is powered by{' '}
          <a href='https://subspace.institute/docs/laplace-chat/event-bridge' target='_blank' rel='noopener'>
            LAPLACE Event Bridge
          </a>
        </FieldDescription>

        <div className='space-y-4'>
          <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
            <Field orientation='vertical'>
              <FieldLabel htmlFor='ai-chatter-leb-url'>LEB URL</FieldLabel>
              <Input
                id='ai-chatter-leb-url'
                type='text'
                placeholder='wss://event-fetcher.laplace.cn/'
                value={aiChatterLebUrl}
                onChange={e => setAiChatterLebUrl(e.target.value)}
                disabled={lebConnected}
                className='font-mono'
              />
            </Field>

            <Field orientation='vertical'>
              <FieldLabel htmlFor='ai-chatter-leb-token'>Token</FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id='ai-chatter-leb-token'
                  type={showLebToken ? 'text' : 'password'}
                  placeholder='Auth token'
                  value={aiChatterLebToken}
                  onChange={e => setAiChatterLebToken(e.target.value)}
                  disabled={lebConnected}
                  className='font-mono'
                />
                <InputGroupAddon align='inline-end'>
                  <InputGroupButton
                    size='icon-xs'
                    onClick={() => setShowLebToken(prev => !prev)}
                    aria-label={showLebToken ? 'Hide token' : 'Show token'}
                  >
                    {showLebToken ? <IconEyeOff /> : <IconEye />}
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </Field>
          </div>

          <div className='grid gap-4 sm:grid-cols-2 md:grid-cols-3'>
            <Field orientation='vertical'>
              <FieldLabel htmlFor='ai-chatter-leb-room-ids'>LEB Context Room ID</FieldLabel>
              <Input
                id='ai-chatter-leb-room-ids'
                type='text'
                placeholder='e.g. 12345, 67890'
                value={aiChatterLebRoomIds}
                onChange={e => setAiChatterLebRoomIds(e.target.value.replace(/[^0-9,\s]/g, ''))}
                disabled={lebConnected}
              />
              <FieldDescription>
                Comma-separated room IDs to pull viewer chat from. Leave empty to receive from all rooms.
              </FieldDescription>
            </Field>

            <Field orientation='vertical'>
              <FieldLabel htmlFor='ai-chatter-viewer-chat-interval'>Context Interval</FieldLabel>
              <Input
                id='ai-chatter-viewer-chat-interval'
                type='number'
                min={1}
                value={aiChatterViewerChatInterval}
                onChange={e => setAiChatterViewerChatInterval(Math.max(1, Number.parseInt(e.target.value, 10) || 10))}
              />
              <FieldDescription>Send viewer chat context to LLM every N messages.</FieldDescription>
            </Field>
          </div>

          <div className='flex items-center gap-3'>
            {!lebConnected ? (
              <Button variant='outline' onClick={lebConnect} disabled={!aiChatterLebUrl}>
                <IconLink className='size-4' />
                Connect
              </Button>
            ) : (
              <Button variant='outline' onClick={lebDisconnect}>
                <IconLinkOff className='size-4' />
                Disconnect
              </Button>
            )}
            <Badge tint={lebConnected ? 'green' : connectionState === 'reconnecting' ? 'amber' : 'default'}>
              {connectionState}
            </Badge>
            {lebConnected && viewerMessages.length > 0 && (
              <span className='text-xs text-zinc-400'>
                {viewerMessages.length} message{viewerMessages.length !== 1 ? 's' : ''} buffered
              </span>
            )}
          </div>
        </div>
      </div>

      <div className='flex items-center gap-4'>
        {!enabled ? (
          <Button variant='solid' tint='accent' onClick={() => setEnabled(true)} disabled={!canEnable}>
            <IconRocket />
            Enable AI Chatter
          </Button>
        ) : (
          <Button variant='solid' onClick={() => setEnabled(false)}>
            <IconPlayerStopFilled />
            {processing ? 'Processing…' : 'Stop AI Chatter'}
          </Button>
        )}

        {enabled && (
          <div className='flex items-center gap-2'>
            <span className='relative flex h-3 w-3'>
              <span className='absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-500 opacity-75' />
              <span className='relative inline-flex h-3 w-3 rounded-full bg-blue-500' />
            </span>
            <span className='text-sm'>{processing ? 'Generating chat message…' : 'Listening for transcript…'}</span>
          </div>
        )}
      </div>

      {log.length > 0 && (
        <div className='flex flex-col gap-2'>
          <div className='flex items-center justify-between'>
            <h3 className='font-medium text-sm'>Chat Log</h3>
            <Button variant='ghost' size='sm' onClick={clearLog}>
              <IconTrash className='size-4' />
              Clear
            </Button>
          </div>

          <ScrollArea className='rounded-md border border-fg/20'>
            <div className='max-h-128 divide-y divide-fg/10'>
              {log.map(entry => (
                <div key={entry.id} className='flex flex-col gap-1 px-3 py-2 text-sm'>
                  <div className='flex items-center justify-between gap-2'>
                    <span className='truncate text-fg/60 text-xs'>
                      {new Date(entry.timestamp).toLocaleTimeString()}

                      {(entry.durationMs !== undefined || entry.usage) && (
                        <span>
                          {' · '}
                          {[
                            entry.durationMs !== undefined && `${(entry.durationMs / 1000).toFixed(1)}s`,
                            entry.usage &&
                              `${entry.usage.prompt_tokens}+${entry.usage.completion_tokens}=${entry.usage.total_tokens} tokens`,
                            entry.usage?.cost !== undefined && `$${entry.usage.cost.toFixed(4)}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </span>
                    {statusBadge(entry.status)}
                  </div>
                  <p className='text-fg/80'>
                    {entry.source === 'chat-context' ? 'Chat Context' : 'STT'}: {entry.sourceText}
                  </p>
                  {entry.generatedMessage && <p className='font-medium'>Chat: {entry.generatedMessage}</p>}
                  {entry.reason && <p className='text-fg/60 text-xs'>Reason: {entry.reason}</p>}
                  {entry.error && <p className='text-rose-500 text-xs'>{entry.error}</p>}
                </div>
              ))}
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  )
}
