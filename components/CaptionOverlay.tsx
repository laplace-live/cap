'use client'

import { SonioxProvider } from '@soniox/react'
import { useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'

import { LANGUAGES, useSpeechToText } from '@/app/hooks/useSpeechToText'

const DEFAULT_CHROMA_COLOR = '00FF00'

export default function CaptionOverlay() {
  const searchParams = useSearchParams()
  const bgColor = `#${searchParams.get('bg') || DEFAULT_CHROMA_COLOR}`

  return (
    <div className='fixed inset-0 flex flex-col justify-end font-sans' style={{ backgroundColor: bgColor }}>
      <SonioxProvider apiKey={process.env.NEXT_PUBLIC_SONIOX_API_KEY || ''}>
        <OverlayContent />
      </SonioxProvider>
    </div>
  )
}

function OverlayContent() {
  const searchParams = useSearchParams()
  const translateTo = searchParams.get('translate')

  const {
    state,
    originalCaption,
    translationCaption,
    translationEnabled,
    setTranslationEnabled,
    setTargetLanguage,
    handleStart,
  } = useSpeechToText()

  const initRef = useRef(false)
  const pendingStartRef = useRef(false)

  useEffect(() => {
    if (initRef.current) return
    initRef.current = true

    if (translateTo && LANGUAGES.some(l => l.code === translateTo)) {
      setTranslationEnabled(true)
      setTargetLanguage(translateTo)
      pendingStartRef.current = true
    } else {
      handleStart()
    }
  }, [translateTo, setTranslationEnabled, setTargetLanguage, handleStart])

  useEffect(() => {
    if (pendingStartRef.current && translationEnabled) {
      pendingStartRef.current = false
      handleStart()
    }
  }, [translationEnabled, handleStart])

  if (state === 'starting') {
    return (
      <div className='absolute inset-0 flex items-center justify-center'>
        <p className='animate-pulse font-medium text-white text-xl drop-shadow-lg'>Connecting…</p>
      </div>
    )
  }

  const hasContent = originalCaption || translationCaption
  if (!hasContent) return null

  return (
    <div className='flex flex-col items-center gap-2 px-6 pb-10'>
      {originalCaption && (
        <div className='inline-flex max-w-5xl items-center gap-3 rounded-lg bg-black/75 px-4'>
          <p className='font-medium text-3xl text-white leading-relaxed drop-shadow-md'>
            {originalCaption.finalizedText}
            {originalCaption.pendingText && <span className='opacity-70'>{originalCaption.pendingText}</span>}
          </p>
        </div>
      )}

      {translationEnabled && translationCaption && (
        <div className='inline-flex max-w-5xl items-center gap-3 rounded-lg bg-blue-700/80 px-4'>
          <p className='font-medium text-3xl text-white leading-relaxed drop-shadow-md'>
            {translationCaption.finalizedText}
            {translationCaption.pendingText && <span className='opacity-70'>{translationCaption.pendingText}</span>}
          </p>
        </div>
      )}
    </div>
  )
}
