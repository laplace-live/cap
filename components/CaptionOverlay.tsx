import type { CaptionDisplay } from '@/app/hooks/useSpeechToText'

type CaptionBarProps = {
  originalCaption: CaptionDisplay | null
  translationCaption: CaptionDisplay | null
  translationEnabled: boolean
}

export function CaptionBar({ originalCaption, translationCaption, translationEnabled }: CaptionBarProps) {
  if (!originalCaption && !translationCaption) return null

  return (
    <div className='flex flex-col items-center gap-2 px-6 py-6'>
      {originalCaption && (
        <div className='inline-flex max-w-5xl items-center gap-3 rounded-lg bg-black/75 px-4'>
          <p className='font-medium text-3xl text-white leading-relaxed drop-shadow-md'>
            {originalCaption.finalizedText}
            {originalCaption.pendingText && <span className='opacity-70'>{originalCaption.pendingText}</span>}
          </p>
        </div>
      )}

      {translationEnabled && translationCaption && (
        <div className='inline-flex max-w-5xl items-center gap-3 rounded-lg bg-blue-600/75 px-4'>
          <p className='font-medium text-3xl text-white leading-relaxed drop-shadow-md'>
            {translationCaption.finalizedText}
            {translationCaption.pendingText && <span className='opacity-70'>{translationCaption.pendingText}</span>}
          </p>
        </div>
      )}
    </div>
  )
}
