'use client'

import {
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

import { BilibiliUserWithRoom, BilibiliUserWithRoomSkeleton } from '@/components/bilibili-user-with-room'
import { ModelSelector } from '@/components/ModelSelector'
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

import { type AiChatterLogEntry, useAiChatter } from '@/app/hooks/useAiChatter'
import { useDebouncedValue } from '@/app/hooks/useDebouncedValue'
import useRoomInfo from '@/app/hooks/useRoomInfo'
import { useSettings } from '@/app/hooks/useSettings'
import { useViewerChat } from '@/app/hooks/useViewerChat'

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
    setAiChatterLlmApiKey,
    aiChatterLlmEndpoint,
    setAiChatterLlmEndpoint,
    aiChatterLlmModel,
    setAiChatterLlmModel,
    aiChatterRoomId,
    setAiChatterRoomId,
    loginSyncToken,
    aiChatterLebUrl,
    setAiChatterLebUrl,
    aiChatterLebToken,
    setAiChatterLebToken,
    aiChatterLebRoomIds,
    setAiChatterLebRoomIds,
    aiChatterContextMaxChars,
    setAiChatterContextMaxChars,
  } = useSettings()

  const {
    connectionState,
    messages: viewerMessages,
    isConnected: lebConnected,
    connect: lebConnect,
    disconnect: lebDisconnect,
  } = useViewerChat()

  const viewerChats = viewerMessages.map(m => ({
    username: m.username,
    message: m.message,
  }))

  const { enabled, setEnabled, processing, log, clearLog } = useAiChatter(lebConnected ? viewerChats : undefined)

  const [debouncedRoomId] = useDebouncedValue(aiChatterRoomId, 400)
  const { roomInfo, isRoomInfoLoading } = useRoomInfo(debouncedRoomId)

  const canEnable = !!aiChatterLlmApiKey && !!aiChatterRoomId && !!loginSyncToken

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [showLlmApiKey, setShowLlmApiKey] = useState(false)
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
    <div className='flex w-full flex-col gap-6 pt-4'>
      {!loginSyncToken && (
        <Alert tint='warning' label='Login Sync Token required'>
          <p className='text-sm'>
            Please set a Login Sync Token in the <strong>General</strong> tab to send chat messages.
          </p>
        </Alert>
      )}

      <div className='flex flex-col gap-4'>
        <Field orientation='vertical' className='max-w-sm'>
          <FieldLabel htmlFor='ai-chatter-api-key'>LLM API Key</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id='ai-chatter-api-key'
              type={showLlmApiKey ? 'text' : 'password'}
              placeholder='Enter your OpenAI-compatible API key'
              value={aiChatterLlmApiKey}
              onChange={e => setAiChatterLlmApiKey(e.target.value)}
              disabled={enabled}
              className='font-mono'
            />
            <InputGroupAddon align='inline-end'>
              <InputGroupButton
                size='icon-xs'
                onClick={() => setShowLlmApiKey(prev => !prev)}
                aria-label={showLlmApiKey ? 'Hide API key' : 'Show API key'}
              >
                {showLlmApiKey ? <IconEyeOff /> : <IconEye />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Field>

        <div className='flex gap-4'>
          <Field orientation='vertical' className='max-w-sm flex-1'>
            <FieldLabel htmlFor='ai-chatter-endpoint'>API Endpoint</FieldLabel>
            <Input
              id='ai-chatter-endpoint'
              type='text'
              placeholder='https://api.openai.com/v1'
              value={aiChatterLlmEndpoint}
              onChange={e => setAiChatterLlmEndpoint(e.target.value)}
              disabled={enabled}
              className='font-mono'
            />
          </Field>

          <Field orientation='vertical' className='max-w-sm'>
            <FieldLabel htmlFor='ai-chatter-model'>Model</FieldLabel>
            <ModelSelector
              id='ai-chatter-model'
              endpoint={aiChatterLlmEndpoint}
              apiKey={aiChatterLlmApiKey}
              value={aiChatterLlmModel}
              onChange={setAiChatterLlmModel}
              disabled={enabled}
            />
          </Field>

          <Field orientation='vertical' className='max-w-sm'>
            <FieldLabel htmlFor='ai-chatter-context-max-chars'>Context Window</FieldLabel>
            <Input
              id='ai-chatter-context-max-chars'
              type='number'
              min={256}
              step={256}
              placeholder='2048'
              value={aiChatterContextMaxChars}
              onChange={e => setAiChatterContextMaxChars(Number(e.target.value))}
              disabled={enabled}
              className='font-mono'
            />
            <FieldDescription>Max characters for conversation context sent to LLM.</FieldDescription>
          </Field>
        </div>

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
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete Preset</AlertDialogTitle>
                  <AlertDialogDescription>
                    Are you sure you want to delete &ldquo;{activePreset?.title}&rdquo;? This action cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel asChild>
                    <Button variant='outline'>Cancel</Button>
                  </AlertDialogCancel>
                  <AlertDialogAction asChild>
                    <Button variant='solid' tint='red' onClick={handleDeletePreset}>
                      Delete
                    </Button>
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

        <Field orientation='vertical' className='max-w-sm'>
          <FieldLabel htmlFor='ai-chatter-room-id'>Target Room ID</FieldLabel>
          <Input
            id='ai-chatter-room-id'
            type='text'
            inputMode='numeric'
            placeholder='Enter Bilibili live room ID'
            value={aiChatterRoomId}
            onChange={e => setAiChatterRoomId(e.target.value.replace(/[^0-9]/g, ''))}
            disabled={enabled}
          />
          {aiChatterRoomId && isRoomInfoLoading && <BilibiliUserWithRoomSkeleton />}
          {aiChatterRoomId &&
            roomInfo?.code === 0 &&
            roomInfo.data?.room_info &&
            roomInfo.data?.anchor_info?.base_info && (
              <div className='text-green-600 text-sm'>
                <BilibiliUserWithRoom
                  uid={roomInfo.data.room_info.uid}
                  username={roomInfo.data.anchor_info.base_info.uname}
                  roomId={
                    <>
                      {roomInfo.data.room_info.room_id}
                      {roomInfo.data.room_info.short_id !== 0 && ` (short: ${roomInfo.data.room_info.short_id})`}
                    </>
                  }
                />
              </div>
            )}
          {aiChatterRoomId && roomInfo?.code !== undefined && roomInfo.code > 0 && (
            <p className='text-rose-500 text-sm'>Invalid room ID</p>
          )}
        </Field>

        <div className='flex flex-col gap-4 border-fg/10 border-t pt-4'>
          <FieldLabel>Viewer Chat Context (LEB)</FieldLabel>

          <div className='flex gap-4'>
            <Field orientation='vertical' className='max-w-sm flex-1'>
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

            <Field orientation='vertical' className='max-w-48'>
              <FieldLabel htmlFor='ai-chatter-leb-token'>Token</FieldLabel>
              <Input
                id='ai-chatter-leb-token'
                type='password'
                placeholder='Auth token'
                value={aiChatterLebToken}
                onChange={e => setAiChatterLebToken(e.target.value)}
                disabled={lebConnected}
                className='font-mono'
              />
            </Field>
          </div>

          <Field orientation='vertical' className='max-w-sm'>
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
          <Button variant='solid' tint='blue' onClick={() => setEnabled(true)} disabled={!canEnable}>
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
            <span className='text-sm text-zinc-600'>
              {processing ? 'Generating chat message…' : 'Listening for transcript…'}
            </span>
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
                    <span className='truncate text-xs text-zinc-400'>
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                    {statusBadge(entry.status)}
                  </div>
                  <p className='truncate text-xs text-zinc-500'>STT: {entry.sourceText}</p>
                  {entry.generatedMessage && <p className='font-medium'>Chat: {entry.generatedMessage}</p>}
                  {entry.reason && <p className='text-xs text-zinc-400'>Reason: {entry.reason}</p>}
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
