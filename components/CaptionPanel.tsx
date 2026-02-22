import { cva, type VariantProps } from 'class-variance-authority'

import type { CaptionDisplay } from '@/app/hooks/useSpeechToText'

import { Badge } from '@/components/ui/badge'

const titleVariants = cva('font-medium text-sm', {
  variants: {
    tint: {
      neutral: 'text-zinc-500',
      blue: 'text-blue-500',
    },
  },
  defaultVariants: { tint: 'neutral' },
})

const panelVariants = cva('min-h-[120px] rounded-lg border p-4', {
  variants: {
    tint: {
      neutral: 'border-fg/30 bg-bg',
      blue: 'border-blue-200 bg-blue-500/10',
    },
  },
  defaultVariants: { tint: 'neutral' },
})

const captionTextVariants = cva('flex-1 text-lg leading-relaxed', {
  variants: {
    tint: {
      neutral: 'text-fg',
      blue: 'text-blue-900',
    },
  },
  defaultVariants: { tint: 'neutral' },
})

const pendingTextVariants = cva('', {
  variants: {
    tint: {
      neutral: 'text-fg/60',
      blue: 'text-blue-500',
    },
  },
  defaultVariants: { tint: 'neutral' },
})

type CaptionPanelProps = {
  title: string
  caption: CaptionDisplay | null
  emptyText: string
  tint?: VariantProps<typeof panelVariants>['tint']
}

export default function CaptionPanel({ title, caption, emptyText, tint = 'neutral' }: CaptionPanelProps) {
  return (
    <div className='flex flex-col gap-2'>
      <h3 className={titleVariants({ tint })}>{title}</h3>
      <div className={panelVariants({ tint })}>
        {!caption ? (
          <p className={titleVariants({ tint })}>{emptyText}</p>
        ) : (
          <div className='flex items-start gap-3'>
            {caption.language && (
              <Badge tint={tint === 'blue' ? 'blue' : 'default'} size='sm' className='shrink-0'>
                {caption.language}
              </Badge>
            )}
            <p className={captionTextVariants({ tint })}>
              {caption.finalizedText}
              {caption.pendingText && <span className={pendingTextVariants({ tint })}>{caption.pendingText}</span>}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
