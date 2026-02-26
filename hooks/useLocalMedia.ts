'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export function useLocalMedia(audioUrl?: string | null, localMediaUrl?: string | null) {
  const [manualMediaUrl, setManualMediaUrl] = useState<string | null>(null)
  const [manualMediaFile, setManualMediaFile] = useState<File | null>(null)
  const manualMediaUrlRef = useRef<string | null>(null)

  const effectiveAudioUrl = manualMediaUrl ?? localMediaUrl ?? audioUrl ?? null
  const hasManualMedia = !!manualMediaUrl

  const loadFile = useCallback((file: File) => {
    if (manualMediaUrlRef.current) URL.revokeObjectURL(manualMediaUrlRef.current)
    const url = URL.createObjectURL(file)
    manualMediaUrlRef.current = url
    setManualMediaUrl(url)
    setManualMediaFile(file)
  }, [])

  const clearFile = useCallback(() => {
    if (manualMediaUrlRef.current) URL.revokeObjectURL(manualMediaUrlRef.current)
    manualMediaUrlRef.current = null
    setManualMediaUrl(null)
    setManualMediaFile(null)
  }, [])

  useEffect(() => {
    return () => {
      if (manualMediaUrlRef.current) URL.revokeObjectURL(manualMediaUrlRef.current)
    }
  }, [])

  return { effectiveAudioUrl, hasManualMedia, manualMediaFile, loadFile, clearFile }
}
