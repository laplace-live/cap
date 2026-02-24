'use client'

import { ConnectionState, LaplaceEventBridgeClient } from '@laplace.live/event-bridge-sdk'
import { useCallback, useEffect, useRef, useState } from 'react'

import { useSettings } from '@/app/hooks/useSettings'

const MAX_VIEWER_MESSAGES = 50

export type ViewerChatMessage = {
  uid: number
  username: string
  message: string
  roomId: number
  timestamp: number
}

export function useViewerChat() {
  const { aiChatterLebEnabled, aiChatterLebUrl, aiChatterLebToken, aiChatterLebRoomIds } = useSettings()

  const [connectionState, setConnectionState] = useState<ConnectionState>(ConnectionState.DISCONNECTED)
  const [messages, setMessages] = useState<ViewerChatMessage[]>([])
  const clientRef = useRef<LaplaceEventBridgeClient | null>(null)

  const clearMessages = useCallback(() => setMessages([]), [])

  const getRecentMessages = useCallback(
    (limit = 20): ViewerChatMessage[] => {
      return messages.slice(0, limit)
    },
    [messages]
  )

  useEffect(() => {
    if (!aiChatterLebEnabled || !aiChatterLebUrl) {
      return
    }

    const roomIds = aiChatterLebRoomIds
      .split(/[,\s]+/)
      .map(s => Number.parseInt(s.trim(), 10))
      .filter(n => !Number.isNaN(n) && n > 0)

    const client = new LaplaceEventBridgeClient({
      url: aiChatterLebUrl,
      token: aiChatterLebToken || undefined,
      reconnect: true,
      reconnectInterval: 5000,
      maxReconnectAttempts: 100,
    })

    clientRef.current = client

    client.onConnectionStateChange(state => {
      setConnectionState(state)
    })

    client.on('message', event => {
      if (roomIds.length > 0 && !roomIds.includes(event.origin)) {
        return
      }

      const msg: ViewerChatMessage = {
        uid: event.uid,
        username: event.username,
        message: event.message,
        roomId: event.origin,
        timestamp: event.timestamp,
      }

      setMessages(prev => [msg, ...prev].slice(0, MAX_VIEWER_MESSAGES))
    })

    client.connect().catch(err => {
      console.error('Failed to connect to LEB:', err)
    })

    return () => {
      client.disconnect()
      clientRef.current = null
    }
  }, [aiChatterLebEnabled, aiChatterLebUrl, aiChatterLebToken, aiChatterLebRoomIds])

  return {
    connectionState,
    messages,
    clearMessages,
    getRecentMessages,
    isConnected: connectionState === ConnectionState.CONNECTED,
  }
}
