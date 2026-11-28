'use client'

import { useLayoutEffect, useRef } from 'react'

import type { CaptionDisplay } from '@/hooks/useSpeechToText'

// Finalized + pending rendered as one flat character list so characters keep
// their key when text is finalized (no unmount → no re-animation flicker).
function CaptionText({ finalizedText, pendingText }: { finalizedText: string; pendingText: string }) {
  const combined = finalizedText + pendingText
  const splitPoint = [...finalizedText].length

  if (!combined) return null

  return (
    <>
      {[...combined].map((char, i) => (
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

  // Keep the background as wide as the text, whether a render or a window resize
  // (e.g. of the picture-in-picture window it's portaled into) changed it. The
  // first write replaces `width: auto`, which can't transition, so a new line's
  // background appears at full width rather than growing in.
  useLayoutEffect(() => {
    const outer = outerRef.current
    const bg = bgRef.current
    if (!outer || !bg) return

    // Take the constructor from the element's own window: an observer created in
    // the opener's realm only runs while the opener renders, which stops while its
    // tab is in the background.
    const view = outer.ownerDocument.defaultView ?? window
    const observer = new view.ResizeObserver(() => {
      bg.style.width = `${outer.getBoundingClientRect().width}px`
    })
    observer.observe(outer)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={outerRef} className='relative inline-flex max-w-5xl'>
      <div ref={bgRef} data-caption-bg className='absolute inset-y-0 left-0 rounded-lg bg-black/75' />
      <p className='relative z-10 px-4 text-3xl leading-relaxed font-medium text-white drop-shadow-md'>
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
