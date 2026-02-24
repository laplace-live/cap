'use client'

import { useLayoutEffect, useRef } from 'react'

import type { CaptionDisplay } from '@/app/hooks/useSpeechToText'

// Finalized + pending rendered as one flat character list so characters keep
// their key when text is finalized (no unmount → no re-animation flicker).
function CaptionText({ finalizedText, pendingText }: { finalizedText: string; pendingText: string }) {
  const combined = finalizedText + pendingText
  const splitPoint = [...finalizedText].length

  if (!combined) return null

  return (
    <>
      {[...combined].map((char, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: index IS the stable identity — appended chars mount at new indices triggering animation
        <span key={i} data-caption-animate className={i >= splitPoint ? 'opacity-70' : undefined}>
          {char}
        </span>
      ))}
    </>
  )
}

// Text layer sizes naturally (no width constraint, wraps correctly).
// Background layer has explicit width + CSS transition for smooth growth.
function CaptionLine({ caption }: { caption: CaptionDisplay }) {
  const outerRef = useRef<HTMLDivElement>(null)
  const bgRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const outer = outerRef.current
    const bg = bgRef.current
    if (!outer || !bg) return

    const width = `${outer.getBoundingClientRect().width}px`

    if (!bg.style.width) {
      // First render — snap without transition
      bg.style.transition = 'none'
      bg.style.width = width
      void bg.offsetWidth
      bg.style.transition = ''
      return
    }

    bg.style.width = width
  })

  return (
    <div ref={outerRef} className='relative inline-flex max-w-5xl'>
      <div ref={bgRef} data-caption-bg className='absolute inset-y-0 left-0 rounded-lg bg-black/75' />
      <p className='relative z-10 px-4 font-medium text-3xl text-white leading-relaxed drop-shadow-md'>
        <CaptionText finalizedText={caption.finalizedText} pendingText={caption.pendingText} />
      </p>
    </div>
  )
}

type CaptionBarProps = {
  originalCaption: CaptionDisplay | null
  translationCaption: CaptionDisplay | null
  translationEnabled: boolean
}

export function CaptionBar({ originalCaption, translationCaption, translationEnabled }: CaptionBarProps) {
  if (!originalCaption && !translationCaption) return null

  return (
    <div data-slot='caption-bar-content' className='flex flex-col items-start gap-2 px-6 py-6'>
      {originalCaption && <CaptionLine caption={originalCaption} />}
      {translationEnabled && translationCaption && <CaptionLine caption={translationCaption} />}
    </div>
  )
}
