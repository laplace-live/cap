'use client'

import { ConnectionState, LaplaceEventBridgeClient } from '@laplace.live/event-bridge-sdk'
import { useCallback, useRef, useState } from 'react'

import { useSettings } from '@/stores/useSettings'

const MAX_VIEWER_MESSAGES = 50

export type ViewerChatMessage = {
  id: string
  uid: number
  username: string
  message: string
  roomId: number
  timestamp: number
}

export function useViewerChat() {
  const { aiChatterLebUrl, aiChatterLebToken, aiChatterLebRoomIds } = useSettings()

  const [connectionState, setConnectionState] = useState<ConnectionState>(ConnectionState.DISCONNECTED)
  const [messages, setMessages] = useState<ViewerChatMessage[]>([])
  const [totalReceived, setTotalReceived] = useState(0)
  const clientRef = useRef<LaplaceEventBridgeClient | null>(null)
  const seenIdsRef = useRef<Set<string>>(new Set())

  const clearMessages = useCallback(() => setMessages([]), [])

  const connect = useCallback(() => {
    if (clientRef.current) {
      clientRef.current.disconnect()
      clientRef.current = null
    }

    if (!aiChatterLebUrl) return

    const roomIds = aiChatterLebRoomIds
      .split(/[,\s]+/)
      .map(s => Number.parseInt(s.trim(), 10))
      .filter(n => !Number.isNaN(n) && n > 0)

    let url = aiChatterLebUrl
    if (roomIds.length > 0) {
      const urlObj = new URL(aiChatterLebUrl)
      urlObj.searchParams.set('rooms', roomIds.join(','))
      url = urlObj.toString()
    }

    const client = new LaplaceEventBridgeClient({
      url,
      token: aiChatterLebToken || undefined,
      reconnect: true,
      reconnectInterval: 5000,
      maxReconnectAttempts: 100,
    })

    clientRef.current = client
    seenIdsRef.current = new Set()
    setMessages([])
    setTotalReceived(0)

    client.onConnectionStateChange(state => {
      if (clientRef.current !== client) return
      setConnectionState(state)
    })

    client.on('message', event => {
      if (clientRef.current !== client) return
      if (roomIds.length > 0 && !roomIds.includes(event.origin)) {
        return
      }

      if (seenIdsRef.current.has(event.id)) return
      seenIdsRef.current.add(event.id)

      const msg: ViewerChatMessage = {
        id: event.id,
        uid: event.uid,
        username: event.username,
        message: event.message,
        roomId: event.origin,
        timestamp: event.timestamp,
      }

      setMessages(prev => [msg, ...prev].slice(0, MAX_VIEWER_MESSAGES))
      setTotalReceived(prev => prev + 1)
    })

    client.connect().catch(err => {
      console.error('Failed to connect to LEB:', err)
    })
  }, [aiChatterLebUrl, aiChatterLebToken, aiChatterLebRoomIds])

  const disconnect = useCallback(() => {
    if (clientRef.current) {
      clientRef.current.disconnect()
      clientRef.current = null
    }
    setConnectionState(ConnectionState.DISCONNECTED)
    setMessages([])
    setTotalReceived(0)
    seenIdsRef.current = new Set()
  }, [])

  return {
    connectionState,
    messages,
    totalReceived,
    clearMessages,
    connect,
    disconnect,
    isConnected: connectionState === ConnectionState.CONNECTED,
  }
}
