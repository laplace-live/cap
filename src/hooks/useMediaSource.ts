'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export function useMediaSource(audioUrl?: string | null, localMediaUrl?: string | null) {
  const [overrideUrl, setOverrideUrl] = useState<string | null>(null)
  const [overrideFile, setOverrideFile] = useState<File | null>(null)
  const overrideUrlRef = useRef<string | null>(null)

  const resolvedUrl = overrideUrl ?? localMediaUrl ?? audioUrl ?? null
  const hasOverride = !!overrideUrl

  const loadFile = useCallback((file: File) => {
    if (overrideUrlRef.current) URL.revokeObjectURL(overrideUrlRef.current)
    const url = URL.createObjectURL(file)
    overrideUrlRef.current = url
    setOverrideUrl(url)
    setOverrideFile(file)
  }, [])

  const loadUrl = useCallback((url: string) => {
    if (overrideUrlRef.current) URL.revokeObjectURL(overrideUrlRef.current)
    overrideUrlRef.current = null
    setOverrideUrl(url)
    setOverrideFile(null)
  }, [])

  const clearFile = useCallback(() => {
    if (overrideUrlRef.current) URL.revokeObjectURL(overrideUrlRef.current)
    overrideUrlRef.current = null
    setOverrideUrl(null)
    setOverrideFile(null)
  }, [])

  useEffect(() => {
    return () => {
      if (overrideUrlRef.current) URL.revokeObjectURL(overrideUrlRef.current)
    }
  }, [])

  return { resolvedUrl, hasOverride, overrideFile, loadFile, loadUrl, clearFile }
}
