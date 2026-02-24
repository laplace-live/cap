'use client'

import { useLayoutEffect, useRef } from 'react'

import type { CaptionDisplay } from '@/app/hooks/useSpeechToText'

// ---------------------------------------------------------------------------
// Per-character animated text (Streamdown sep:"char" approach)
// ---------------------------------------------------------------------------

function AnimatedText({ text, className }: { text: string; className?: string }) {
  if (!text) return null
  return (
    <span className={className}>
      {[...text].map((char, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: index IS the stable identity — appended chars mount at new indices triggering animation
        <span key={i} data-caption-animate>
          {char}
        </span>
      ))}
    </span>
  )
}

// ---------------------------------------------------------------------------
// CaptionLine – FLIP-based smooth width transition
//
// On every text change, useLayoutEffect (before paint) measures the natural
// content width, freezes the container at its previous width, then sets the
// new width so the CSS transition can animate the change.
// ---------------------------------------------------------------------------

function CaptionLine({ caption }: { caption: CaptionDisplay }) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return

    const prev = el.style.width

    // Remove explicit width so the element sizes to content
    el.style.width = ''
    const target = `${el.getBoundingClientRect().width}px`

    if (prev === target) {
      el.style.width = prev
      return
    }

    if (!prev) {
      // First render — snap to natural width, no animation
      el.style.width = target
      return
    }

    // FLIP: restore old width without transition, force reflow,
    // then set new width to let the CSS transition animate.
    el.style.transition = 'none'
    el.style.width = prev
    void el.offsetWidth
    el.style.transition = ''
    el.style.width = target
  })

  return (
    <div
      ref={ref}
      data-caption-container
      className='inline-flex max-w-5xl items-center gap-3 overflow-hidden rounded-lg bg-black/75 px-4'
    >
      <p className='font-medium text-3xl text-white leading-relaxed drop-shadow-md'>
        <AnimatedText text={caption.finalizedText} />
        <AnimatedText text={caption.pendingText} className='opacity-70' />
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// CaptionBar
// ---------------------------------------------------------------------------

type CaptionBarProps = {
  originalCaption: CaptionDisplay | null
  translationCaption: CaptionDisplay | null
  translationEnabled: boolean
}

export function CaptionBar({ originalCaption, translationCaption, translationEnabled }: CaptionBarProps) {
  if (!originalCaption && !translationCaption) return null

  return (
    <div className='flex flex-col items-center gap-2 px-6 py-6'>
      {originalCaption && <CaptionLine caption={originalCaption} />}
      {translationEnabled && translationCaption && <CaptionLine caption={translationCaption} />}
    </div>
  )
}
