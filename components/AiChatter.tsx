'use client'

import { IconPlayerStopFilled, IconRocket, IconTrash } from '@tabler/icons-react'

import { BilibiliUserWithRoom, BilibiliUserWithRoomSkeleton } from '@/components/bilibili-user-with-room'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'

import { type AiChatterLogEntry, useAiChatter } from '@/app/hooks/useAiChatter'
import { useDebouncedValue } from '@/app/hooks/useDebouncedValue'
import useRoomInfo from '@/app/hooks/useRoomInfo'
import { useSettings } from '@/app/hooks/useSettings'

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
    aiChatterSystemPrompt,
    setAiChatterSystemPrompt,
    aiChatterLlmApiKey,
    setAiChatterLlmApiKey,
    aiChatterLlmEndpoint,
    setAiChatterLlmEndpoint,
    aiChatterLlmModel,
    setAiChatterLlmModel,
    aiChatterRoomId,
    setAiChatterRoomId,
    loginSyncToken,
  } = useSettings()

  const { enabled, setEnabled, processing, log, clearLog } = useAiChatter()

  const [debouncedRoomId] = useDebouncedValue(aiChatterRoomId, 400)
  const { roomInfo, isRoomInfoLoading } = useRoomInfo(debouncedRoomId)

  const canEnable = !!aiChatterLlmApiKey && !!aiChatterRoomId && !!loginSyncToken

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
          <Input
            id='ai-chatter-api-key'
            type='password'
            placeholder='Enter your OpenAI-compatible API key'
            value={aiChatterLlmApiKey}
            onChange={e => setAiChatterLlmApiKey(e.target.value)}
            disabled={enabled}
            className='font-mono'
          />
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

          <Field orientation='vertical' className='max-w-48'>
            <FieldLabel htmlFor='ai-chatter-model'>Model</FieldLabel>
            <Input
              id='ai-chatter-model'
              type='text'
              placeholder='gpt-4o-mini'
              value={aiChatterLlmModel}
              onChange={e => setAiChatterLlmModel(e.target.value)}
              disabled={enabled}
              className='font-mono'
            />
          </Field>
        </div>

        <Field orientation='vertical'>
          <FieldLabel htmlFor='ai-chatter-system-prompt'>System Prompt</FieldLabel>
          <Textarea
            id='ai-chatter-system-prompt'
            placeholder='Describe the personality and behavior of the AI chatter...'
            value={aiChatterSystemPrompt}
            onChange={e => setAiChatterSystemPrompt(e.target.value)}
            rows={3}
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
            <div className='max-h-64 divide-y divide-fg/10'>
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
