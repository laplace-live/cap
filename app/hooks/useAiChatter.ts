'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { ORBIT_WORKERS_BASE_URL } from '@/lib/const'

import { useSettings } from '@/app/hooks/useSettings'
import { useTranscriptStore } from '@/app/hooks/useTranscriptStore'

const DEBOUNCE_MS = 3000
const ENDPOINT_DELAY_MS = 500
const FALLBACK_TIMEOUT_MS = 8000
const MAX_BUFFER_LENGTH = 200
const SENTENCE_END_RE = /[。！？!?.…~～\n]$/
const MAX_LOG_ENTRIES = 100
const MAX_MESSAGE_LENGTH = 40
const DEFAULT_MAX_CONTEXT_CHARS = 2048

export type AiChatterUsage = {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  cost?: number
}

export type AiChatterLogEntry = {
  id: string
  timestamp: number
  sourceText: string
  generatedMessage: string
  status: 'generating' | 'sending' | 'sent' | 'skipped' | 'error'
  reason?: string
  error?: string
  durationMs?: number
  usage?: AiChatterUsage
}

type LlmResult = {
  send: boolean
  message: string
  reason: string
  usage?: AiChatterUsage
}

const RESPONSE_FORMAT = {
  type: 'json_schema' as const,
  json_schema: {
    name: 'chat_message',
    strict: true,
    schema: {
      type: 'object' as const,
      properties: {
        send: { type: 'boolean' as const, description: 'Whether the message should be sent' },
        message: {
          type: 'string' as const,
          description: 'The chat message to send (max 40 characters). Empty string if send is false.',
        },
        reason: { type: 'string' as const, description: 'Brief reason for sending or not sending the message' },
      },
      required: ['send', 'message', 'reason'],
      additionalProperties: false,
    },
  },
}

type ContextEntry = {
  transcript: string
  chat: string
}

export type ViewerChatEntry = {
  username: string
  message: string
}

function buildContextSummary(
  history: ContextEntry[],
  maxContextChars: number,
  viewerChats?: ViewerChatEntry[]
): string {
  const combined: string[] = []
  let totalLength = 0

  if (viewerChats && viewerChats.length > 0) {
    const chatLines = viewerChats.map(c => `  ${c.username}: ${c.message}`).join('\n')
    const viewerBlock = `[Recent viewer chat messages]:\n${chatLines}`
    if (viewerBlock.length < maxContextChars / 2) {
      combined.push(viewerBlock)
      totalLength += viewerBlock.length
    }
  }

  for (let i = history.length - 1; i >= 0; i--) {
    const { transcript, chat } = history[i]
    const block = `[Streamer]: ${transcript}\n[You sent]: ${chat}`
    if (totalLength + block.length > maxContextChars) break
    combined.unshift(block)
    totalLength += block.length
  }

  return combined.join('\n\n')
}

async function generateChatMessage(
  sourceText: string,
  conversationHistory: ContextEntry[],
  systemPrompt: string,
  apiKey: string,
  endpoint: string,
  model: string,
  maxContextChars: number,
  viewerChats?: ViewerChatEntry[]
): Promise<LlmResult> {
  const context = buildContextSummary(conversationHistory, maxContextChars, viewerChats)

  const userContent = context
    ? `Previous transcript context:\n"""\n${context}\n"""\n\nLatest transcript:\n"""\n${sourceText}\n"""\n`
    : `The streamer said: "${sourceText}"`

  const viewerChatInstruction =
    viewerChats && viewerChats.length > 0
      ? 'You are provided with recent viewer chat messages. ' +
        'Observe their tone, language, slang, emoji usage, and message length to blend in naturally. ' +
        'Match the chat room atmosphere — if viewers are hyped, be hyped; if they are chill, be chill. ' +
        'Do not copy their messages directly but adopt a similar style.\n\n'
      : ''

  const systemContent =
    `${systemPrompt}\n\n` +
    `Current date and time (CST): ${new Date().toLocaleString('en-US', { timeZone: 'Asia/Shanghai' })}\n\n` +
    viewerChatInstruction +
    `The transcript is delivered in short, real-time segments from speech-to-text. ` +
    `Each segment may appear incomplete on its own. Always combine the latest transcript ` +
    `with previous transcript context to understand the full topic before deciding. ` +
    `Do not skip just because a single segment seems fragmented — look at the bigger picture.\n\n` +
    `You MUST respond with a JSON object containing three fields:\n` +
    `- "send" (boolean): whether this message is worth sending as a chat message\n` +
    `- "message" (string): the chat message, no longer than ${MAX_MESSAGE_LENGTH} characters. Empty string if send is false\n` +
    `- "reason" (string): brief reason for your decision\n\n` +
    `Set "send" to false only if, even after considering the full context, there is genuinely nothing ` +
    `meaningful to react to (e.g. prolonged silence, pure filler sounds like "嗯", "啊", or identical repetition).`

  const resp = await fetch(`${endpoint}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: systemContent,
        },
        {
          role: 'user',
          content: userContent,
        },
      ],
      response_format: RESPONSE_FORMAT,
    }),
  })

  if (!resp.ok) {
    let message = `LLM API error: ${resp.status}`
    try {
      const body = await resp.json()
      if (body.error?.message) message = body.error.message
    } catch {}
    throw new Error(message)
  }

  const data = await resp.json()
  const content = data.choices?.[0]?.message?.content
  if (!content) throw new Error('No content in LLM response')

  const parsed = JSON.parse(content)
  if (typeof parsed?.send !== 'boolean' || typeof parsed?.message !== 'string' || typeof parsed?.reason !== 'string') {
    throw new Error('Invalid structured output')
  }

  const usage: AiChatterUsage | undefined = data.usage
    ? {
        prompt_tokens: data.usage.prompt_tokens ?? 0,
        completion_tokens: data.usage.completion_tokens ?? 0,
        total_tokens: data.usage.total_tokens ?? 0,
        cost: data.usage.cost,
      }
    : undefined

  return {
    send: parsed.send,
    message: parsed.message.slice(0, MAX_MESSAGE_LENGTH),
    reason: parsed.reason,
    usage,
  }
}

async function sendLiveDanmaku(message: string, roomId: string, token: string): Promise<void> {
  const resp = await fetch(`${ORBIT_WORKERS_BASE_URL}/bilibili/live-send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId, content: message, loginSyncToken: token }),
  })

  if (!resp.ok) {
    let errorMsg = `Send failed: ${resp.status}`
    try {
      const body = await resp.json()
      if (body.message) errorMsg = body.message
    } catch {}
    throw new Error(errorMsg)
  }
}

export function useAiChatter(viewerChats?: ViewerChatEntry[]) {
  const buffer = useTranscriptStore(s => s.buffer)
  const endpointReached = useTranscriptStore(s => s.endpointReached)
  const [enabled, setEnabled] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [log, setLog] = useState<AiChatterLogEntry[]>([])
  const processingRef = useRef(false)
  const conversationHistoryRef = useRef<ContextEntry[]>([])
  const viewerChatsRef = useRef<ViewerChatEntry[]>([])

  useEffect(() => {
    viewerChatsRef.current = viewerChats ?? []
  }, [viewerChats])

  const updateLogEntry = useCallback((id: string, patch: Partial<AiChatterLogEntry>) => {
    setLog(prev => prev.map(e => (e.id === id ? { ...e, ...patch } : e)))
  }, [])

  const processBuffer = useCallback(async () => {
    if (processingRef.current) return

    const {
      aiChatterSystemPrompt,
      aiChatterLlmApiKey,
      aiChatterLlmEndpoint,
      aiChatterLlmModel,
      aiChatterRoomId,
      loginSyncToken,
      aiChatterContextMaxChars,
    } = useSettings.getState()

    if (!aiChatterLlmApiKey || !aiChatterRoomId || !loginSyncToken) return

    const text = useTranscriptStore.getState().consumeBuffer()
    if (!text.trim()) return

    processingRef.current = true
    setProcessing(true)

    const entryId = crypto.randomUUID()
    const entry: AiChatterLogEntry = {
      id: entryId,
      timestamp: Date.now(),
      sourceText: text.trim(),
      generatedMessage: '',
      status: 'generating',
    }
    setLog(prev => [entry, ...prev].slice(0, MAX_LOG_ENTRIES))

    try {
      const startTime = performance.now()
      const result = await generateChatMessage(
        text,
        conversationHistoryRef.current,
        aiChatterSystemPrompt,
        aiChatterLlmApiKey,
        aiChatterLlmEndpoint,
        aiChatterLlmModel,
        aiChatterContextMaxChars || DEFAULT_MAX_CONTEXT_CHARS,
        viewerChatsRef.current.length > 0 ? viewerChatsRef.current : undefined
      )
      const durationMs = Math.round(performance.now() - startTime)

      if (!result.send) {
        conversationHistoryRef.current = [
          ...conversationHistoryRef.current,
          { transcript: text.trim(), chat: `[skipped: ${result.reason}]` },
        ]
        updateLogEntry(entryId, {
          generatedMessage: '',
          status: 'skipped',
          reason: result.reason,
          durationMs,
          usage: result.usage,
        })
      } else {
        updateLogEntry(entryId, {
          generatedMessage: result.message,
          status: 'sending',
          reason: result.reason,
          durationMs,
          usage: result.usage,
        })

        await sendLiveDanmaku(result.message, aiChatterRoomId, loginSyncToken)

        conversationHistoryRef.current = [
          ...conversationHistoryRef.current,
          { transcript: text.trim(), chat: result.message },
        ]
        updateLogEntry(entryId, { status: 'sent' })
      }
    } catch (error) {
      updateLogEntry(entryId, {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      processingRef.current = false
      setProcessing(false)

      const { buffer: remaining, endpointReached: hasEndpoint } = useTranscriptStore.getState()
      if (remaining.trim()) {
        const ready = hasEndpoint || SENTENCE_END_RE.test(remaining.trim()) || remaining.length > MAX_BUFFER_LENGTH
        setTimeout(() => processBuffer(), ready ? ENDPOINT_DELAY_MS : DEBOUNCE_MS)
      }
    }
  }, [updateLogEntry])

  useEffect(() => {
    if (!enabled || !buffer.trim()) return

    const bufferReady = endpointReached || SENTENCE_END_RE.test(buffer.trim()) || buffer.length > MAX_BUFFER_LENGTH

    const delay = bufferReady ? ENDPOINT_DELAY_MS : FALLBACK_TIMEOUT_MS
    const timer = setTimeout(() => processBuffer(), delay)

    return () => clearTimeout(timer)
  }, [buffer, endpointReached, enabled, processBuffer])

  useEffect(() => {
    if (!enabled) {
      useTranscriptStore.getState().clearBuffer()
      conversationHistoryRef.current = []
    }
  }, [enabled])

  return {
    enabled,
    setEnabled,
    processing,
    log,
    clearLog: useCallback(() => setLog([]), []),
  }
}
