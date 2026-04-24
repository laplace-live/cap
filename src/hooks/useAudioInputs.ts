'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export type MicPermission = 'unknown' | 'granted' | 'denied' | 'prompt' | 'unavailable'

export type AudioInputDevice = {
  deviceId: string
  label: string
  groupId: string
}

type State = {
  devices: AudioInputDevice[]
  permission: MicPermission
  error: string | null
  isLoading: boolean
}

const INITIAL_STATE: State = {
  devices: [],
  permission: 'unknown',
  error: null,
  isLoading: false,
}

function isSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.enumerateDevices
}

async function readPermission(): Promise<MicPermission> {
  if (!isSupported()) return 'unavailable'
  // navigator.permissions is not available in all browsers (e.g. Safari < 16)
  const permissions = (
    navigator as Navigator & { permissions?: { query: (q: { name: string }) => Promise<PermissionStatus> } }
  ).permissions
  if (!permissions?.query) return 'unknown'
  try {
    const status = await permissions.query({ name: 'microphone' as PermissionName })
    if (status.state === 'granted') return 'granted'
    if (status.state === 'denied') return 'denied'
    return 'prompt'
  } catch {
    return 'unknown'
  }
}

async function listDevices(): Promise<AudioInputDevice[]> {
  if (!isSupported()) return []
  const all = await navigator.mediaDevices.enumerateDevices()
  return all
    .filter(d => d.kind === 'audioinput')
    .map(d => ({
      deviceId: d.deviceId,
      label: d.label,
      groupId: d.groupId,
    }))
}

/**
 * Enumerate audio input devices and manage the microphone permission flow.
 *
 * - Auto-enumerates on mount and on `devicechange` events.
 * - Reactively tracks the browser's permission status when supported, so the
 *   UI updates if the user changes the setting outside the app.
 * - `requestPermission()` actively prompts via `getUserMedia` (the only way to
 *   trigger the browser permission dialog) and immediately stops the stream.
 *   Device labels become populated only after permission is granted, so we
 *   re-enumerate after a successful request.
 */
export function useAudioInputs() {
  const [state, setState] = useState<State>(INITIAL_STATE)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    if (!isSupported()) {
      if (mounted.current) {
        setState(prev => ({ ...prev, permission: 'unavailable', isLoading: false }))
      }
      return
    }
    setState(prev => ({ ...prev, isLoading: true }))
    try {
      const [devices, permission] = await Promise.all([listDevices(), readPermission()])
      if (!mounted.current) return
      setState(prev => ({
        ...prev,
        devices,
        permission,
        error: null,
        isLoading: false,
      }))
    } catch (err) {
      if (!mounted.current) return
      setState(prev => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Failed to list audio devices',
        isLoading: false,
      }))
    }
  }, [])

  const requestPermission = useCallback(async () => {
    if (!isSupported()) {
      setState(prev => ({ ...prev, permission: 'unavailable' }))
      return false
    }
    setState(prev => ({ ...prev, isLoading: true, error: null }))
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      // Release the temporary stream — we only needed the prompt.
      for (const track of stream.getTracks()) track.stop()
      const devices = await listDevices()
      if (!mounted.current) return true
      setState(prev => ({
        ...prev,
        devices,
        permission: 'granted',
        error: null,
        isLoading: false,
      }))
      return true
    } catch (err) {
      if (!mounted.current) return false
      const isDenied =
        err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
      setState(prev => ({
        ...prev,
        permission: isDenied ? 'denied' : prev.permission,
        error: err instanceof Error ? err.message : 'Failed to request microphone access',
        isLoading: false,
      }))
      return false
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void refresh()

    if (!isSupported()) {
      return () => {
        mounted.current = false
      }
    }

    const onChange = () => {
      void refresh()
    }
    navigator.mediaDevices.addEventListener('devicechange', onChange)

    // Subscribe to permission state transitions when supported. This lets the UI
    // react to system-level changes (e.g. user revokes access) without a manual refresh.
    let permStatus: PermissionStatus | null = null
    let onPermChange: (() => void) | null = null
    const permissions = (
      navigator as Navigator & { permissions?: { query: (q: { name: string }) => Promise<PermissionStatus> } }
    ).permissions
    if (permissions?.query) {
      permissions
        .query({ name: 'microphone' as PermissionName })
        .then(status => {
          if (!mounted.current) return
          permStatus = status
          onPermChange = () => {
            void refresh()
          }
          status.addEventListener('change', onPermChange)
        })
        .catch(() => {
          // Permissions API not supported for 'microphone' — ignore.
        })
    }

    return () => {
      mounted.current = false
      navigator.mediaDevices.removeEventListener('devicechange', onChange)
      if (permStatus && onPermChange) {
        permStatus.removeEventListener('change', onPermChange)
      }
    }
  }, [refresh])

  return {
    ...state,
    isSupported: isSupported(),
    refresh,
    requestPermission,
  }
}
