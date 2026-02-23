import type { CaptionDisplay } from '@/app/hooks/useSpeechToText'

// ---------------------------------------------------------------------------
// Per-character animated text
//
// Each character is wrapped in its own <span> keyed by index. When new
// characters are appended, React mounts fresh spans at new indices, which
// triggers the CSS blurIn animation. Existing characters keep their index
// key and stay mounted (no re-animation). This is the same principle as
// Streamdown's `sep: "char"` mode.
//
// On segment expiry (text removed from front), index-based keys cause React
// to update existing spans' text content in place — no re-animation flash,
// just a smooth shift.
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
// CaptionLine / CaptionBar
// ---------------------------------------------------------------------------

function CaptionLine({ caption }: { caption: CaptionDisplay }) {
  return (
    <div className='inline-flex max-w-5xl items-center gap-3 rounded-lg bg-black/75 px-4'>
      <p className='font-medium text-3xl text-white leading-relaxed drop-shadow-md'>
        <AnimatedText text={caption.finalizedText} />
        <AnimatedText text={caption.pendingText} className='opacity-70' />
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
    <div className='flex flex-col items-center gap-2 px-6 py-6'>
      {originalCaption && <CaptionLine caption={originalCaption} />}
      {translationEnabled && translationCaption && <CaptionLine caption={translationCaption} />}
    </div>
  )
}
