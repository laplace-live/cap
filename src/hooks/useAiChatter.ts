'use client'

import type OpenAI from 'openai'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { ORBIT_WORKERS_BASE_URL } from '@/lib/const'
import { chatCompletion, type LlmUsage } from '@/lib/llm'

import { useSettings } from '@/hooks/useSettings'
import { useTranscriptStore } from '@/hooks/useTranscriptStore'

const DEBOUNCE_MS = 3000
const ENDPOINT_DELAY_MS = 500
const FALLBACK_TIMEOUT_MS = 8000
const MAX_BUFFER_LENGTH = 200
const SENTENCE_END_RE = /[。！？!?.…~～\n]$/
const MAX_LOG_ENTRIES = 100
const MAX_MESSAGE_LENGTH = 40
const DEFAULT_MAX_CONTEXT_CHARS = 2048
const SEND_COOLDOWN_MS = 2000

export type AiChatterLogEntry = {
  id: string
  timestamp: number
  source: 'stt' | 'chat-context'
  sourceText: string
  generatedMessage: string
  status: 'generating' | 'sending' | 'sent' | 'skipped' | 'error'
  reason?: string
  error?: string
  durationMs?: number
  usage?: LlmUsage
}

type LlmResult = {
  send: boolean
  message: string
  reason: string
  usage?: LlmUsage
}

const RESPONSE_FORMAT: OpenAI.ResponseFormatJSONSchema = {
  type: 'json_schema',
  json_schema: {
    name: 'chat_message',
    strict: true,
    schema: {
      type: 'object',
      properties: {
        send: { type: 'boolean', description: 'Whether the message should be sent' },
        message: {
          type: 'string',
          description: 'The chat message to send (max 40 characters). Empty string if send is false.',
        },
        reason: { type: 'string', description: 'Brief reason for sending or not sending the message' },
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
    const chatLines = viewerChats.map(c => `  ${c.message}`).join('\n')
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
        'You can copy their messages directly or adopt a similar style.\n\n'
      : ''

  const systemContent =
    `${systemPrompt}\n\n` +
    `Current date and time (CST): ${new Date().toLocaleString('en-US', { timeZone: 'Asia/Shanghai' })}\n\n` +
    viewerChatInstruction +
    `The transcript is delivered in short, real-time segments from speech-to-text. ` +
    `Each segment may appear incomplete on its own. Always combine the latest transcript ` +
    `with previous transcript context to understand the full topic before deciding. ` +
    `Do not skip just because a single segment seems fragmented — conbine with previous conversation history to make a bigger picture.\n\n` +
    `You MUST respond with a JSON object containing three fields:\n` +
    `- "send" (boolean): whether this message is worth sending as a chat message. Determined by user prompt\n` +
    `- "message" (string): the chat message, no longer than ${MAX_MESSAGE_LENGTH} characters. Empty string if send is false\n` +
    `- "reason" (string): brief reason for your decision.\n`

  const { content, usage } = await chatCompletion({
    endpoint,
    apiKey,
    model,
    messages: [
      { role: 'system', content: systemContent },
      { role: 'user', content: userContent },
    ],
    responseFormat: RESPONSE_FORMAT,
  })

  const parsed = JSON.parse(content)
  if (typeof parsed?.send !== 'boolean' || typeof parsed?.message !== 'string' || typeof parsed?.reason !== 'string') {
    throw new Error('Invalid structured output')
  }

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
    } catch {
      toast.warning(`Failed to parse Bilibili send error response (status ${resp.status})`)
    }
    throw new Error(errorMsg)
  }
}

function createSendQueue() {
  let lastSentAt = 0
  const queue: Array<{ resolve: () => void; reject: (err: Error) => void; fn: () => Promise<void> }> = []
  let draining = false

  async function drain() {
    if (draining) return
    draining = true
    while (queue.length > 0) {
      const elapsed = Date.now() - lastSentAt
      if (elapsed < SEND_COOLDOWN_MS) {
        await new Promise(r => setTimeout(r, SEND_COOLDOWN_MS - elapsed))
      }
      const item = queue.shift()
      if (!item) break
      try {
        await item.fn()
        lastSentAt = Date.now()
        item.resolve()
      } catch (err) {
        item.reject(err instanceof Error ? err : new Error(String(err)))
      }
    }
    draining = false
  }

  return function enqueue(fn: () => Promise<void>): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      queue.push({ resolve, reject, fn })
      drain()
    })
  }
}

export function useAiChatter(viewerChats?: ViewerChatEntry[], viewerChatTotalReceived = 0) {
  const buffer = useTranscriptStore(s => s.buffer)
  const endpointReached = useTranscriptStore(s => s.endpointReached)
  const [enabled, setEnabled] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [log, setLog] = useState<AiChatterLogEntry[]>([])
  const sttProcessingRef = useRef(false)
  const chatContextProcessingRef = useRef(false)
  const enqueueSendRef = useRef(createSendQueue())
  const conversationHistoryRef = useRef<ContextEntry[]>([])
  const viewerChatsRef = useRef<ViewerChatEntry[]>([])
  const viewerChatCountRef = useRef(0)
  const lastViewerContextSentRef = useRef(0)

  useEffect(() => {
    viewerChatsRef.current = viewerChats ?? []
    viewerChatCountRef.current = viewerChatTotalReceived
  }, [viewerChats, viewerChatTotalReceived])

  const updateLogEntry = useCallback((id: string, patch: Partial<AiChatterLogEntry>) => {
    setLog(prev => prev.map(e => (e.id === id ? { ...e, ...patch } : e)))
  }, [])

  const processBuffer = useCallback(async () => {
    if (sttProcessingRef.current) return

    const {
      aiChatterSystemPrompt,
      aiChatterLlmApiKey,
      aiChatterLlmEndpoint,
      aiChatterLlmModel,
      aiChatterRoomId,
      loginSyncToken,
      aiChatterContextMaxChars,
      aiChatterViewerChatInterval,
    } = useSettings.getState()

    if (!aiChatterLlmApiKey || !aiChatterRoomId || !loginSyncToken) return

    const text = useTranscriptStore.getState().consumeBuffer()
    if (!text.trim()) return

    sttProcessingRef.current = true
    setProcessing(true)

    const entryId = crypto.randomUUID()
    const entry: AiChatterLogEntry = {
      id: entryId,
      timestamp: Date.now(),
      source: 'stt',
      sourceText: text.trim(),
      generatedMessage: '',
      status: 'generating',
    }
    setLog(prev => [entry, ...prev].slice(0, MAX_LOG_ENTRIES))

    try {
      const startTime = performance.now()
      const includeViewerChats =
        viewerChatsRef.current.length > 0 &&
        viewerChatCountRef.current - lastViewerContextSentRef.current >= aiChatterViewerChatInterval
      const result = await generateChatMessage(
        text,
        conversationHistoryRef.current,
        aiChatterSystemPrompt,
        aiChatterLlmApiKey,
        aiChatterLlmEndpoint,
        aiChatterLlmModel,
        aiChatterContextMaxChars || DEFAULT_MAX_CONTEXT_CHARS,
        includeViewerChats ? viewerChatsRef.current : undefined
      )
      if (includeViewerChats) {
        lastViewerContextSentRef.current = viewerChatCountRef.current
      }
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

        await enqueueSendRef.current(() => sendLiveDanmaku(result.message, aiChatterRoomId, loginSyncToken))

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
      sttProcessingRef.current = false
      if (!chatContextProcessingRef.current) setProcessing(false)

      const { buffer: remaining, endpointReached: hasEndpoint } = useTranscriptStore.getState()
      if (remaining.trim()) {
        const ready = hasEndpoint || SENTENCE_END_RE.test(remaining.trim()) || remaining.length > MAX_BUFFER_LENGTH
        setTimeout(() => processBuffer(), ready ? ENDPOINT_DELAY_MS : DEBOUNCE_MS)
      }
    }
  }, [updateLogEntry])

  const processViewerChatContext = useCallback(async () => {
    if (chatContextProcessingRef.current) return

    const chats = viewerChatsRef.current
    if (chats.length === 0) return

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

    chatContextProcessingRef.current = true
    setProcessing(true)
    lastViewerContextSentRef.current = viewerChatCountRef.current

    const sourceText = chats.map(c => c.message).join('; ')
    const entryId = crypto.randomUUID()
    const entry: AiChatterLogEntry = {
      id: entryId,
      timestamp: Date.now(),
      source: 'chat-context',
      sourceText,
      generatedMessage: '',
      status: 'generating',
    }
    setLog(prev => [entry, ...prev].slice(0, MAX_LOG_ENTRIES))

    try {
      const startTime = performance.now()
      const result = await generateChatMessage(
        sourceText,
        conversationHistoryRef.current,
        aiChatterSystemPrompt,
        aiChatterLlmApiKey,
        aiChatterLlmEndpoint,
        aiChatterLlmModel,
        aiChatterContextMaxChars || DEFAULT_MAX_CONTEXT_CHARS,
        chats
      )
      const durationMs = Math.round(performance.now() - startTime)

      if (!result.send) {
        conversationHistoryRef.current = [
          ...conversationHistoryRef.current,
          { transcript: `[chat-context] ${sourceText}`, chat: `[skipped: ${result.reason}]` },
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

        await enqueueSendRef.current(() => sendLiveDanmaku(result.message, aiChatterRoomId, loginSyncToken))

        conversationHistoryRef.current = [
          ...conversationHistoryRef.current,
          { transcript: `[chat-context] ${sourceText}`, chat: result.message },
        ]
        updateLogEntry(entryId, { status: 'sent' })
      }
    } catch (error) {
      updateLogEntry(entryId, {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      chatContextProcessingRef.current = false
      if (!sttProcessingRef.current) setProcessing(false)

      const { buffer: remaining, endpointReached: hasEndpoint } = useTranscriptStore.getState()
      if (remaining.trim()) {
        const ready = hasEndpoint || SENTENCE_END_RE.test(remaining.trim()) || remaining.length > MAX_BUFFER_LENGTH
        setTimeout(() => processBuffer(), ready ? ENDPOINT_DELAY_MS : DEBOUNCE_MS)
      }
    }
  }, [updateLogEntry, processBuffer])

  useEffect(() => {
    if (!enabled || !buffer.trim()) return

    const bufferReady = endpointReached || SENTENCE_END_RE.test(buffer.trim()) || buffer.length > MAX_BUFFER_LENGTH

    const delay = bufferReady ? ENDPOINT_DELAY_MS : FALLBACK_TIMEOUT_MS
    const timer = setTimeout(() => processBuffer(), delay)

    return () => clearTimeout(timer)
  }, [buffer, endpointReached, enabled, processBuffer])

  const aiChatterViewerChatInterval = useSettings(s => s.aiChatterViewerChatInterval)

  useEffect(() => {
    if (!enabled) return
    if (viewerChatTotalReceived === 0) return
    if (viewerChatTotalReceived - lastViewerContextSentRef.current >= aiChatterViewerChatInterval) {
      processViewerChatContext()
    }
  }, [enabled, viewerChatTotalReceived, aiChatterViewerChatInterval, processViewerChatContext])

  useEffect(() => {
    if (!enabled) {
      useTranscriptStore.getState().clearBuffer()
      conversationHistoryRef.current = []
      lastViewerContextSentRef.current = 0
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
