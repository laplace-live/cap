import type { CaptionDisplay } from '@/app/hooks/useSpeechToText'

type ColorVariant = 'neutral' | 'blue'

const variantStyles: Record<
  ColorVariant,
  {
    title: string
    border: string
    bg: string
    lang: string
    empty: string
    textFinal: string
    textPending: string
  }
> = {
  neutral: {
    title: 'text-zinc-500 dark:text-zinc-400',
    border: 'border-zinc-200 dark:border-zinc-800',
    bg: 'bg-white dark:bg-zinc-900',
    lang: 'text-zinc-400 dark:text-zinc-500',
    empty: 'text-zinc-400 dark:text-zinc-600',
    textFinal: 'text-zinc-900 dark:text-zinc-100',
    textPending: 'text-zinc-500 dark:text-zinc-400',
  },
  blue: {
    title: 'text-blue-600 dark:text-blue-400',
    border: 'border-blue-200 dark:border-blue-900',
    bg: 'bg-blue-50/50 dark:bg-blue-950/30',
    lang: 'text-blue-400 dark:text-blue-500',
    empty: 'text-blue-400 dark:text-blue-600',
    textFinal: 'text-blue-900 dark:text-blue-100',
    textPending: 'text-blue-500 dark:text-blue-400',
  },
}

type CaptionPanelProps = {
  title: string
  caption: CaptionDisplay | null
  emptyText: string
  variant?: ColorVariant
}

export default function CaptionPanel({ title, caption, emptyText, variant = 'neutral' }: CaptionPanelProps) {
  const s = variantStyles[variant]

  return (
    <div className='flex flex-col gap-2'>
      <h3 className={`font-medium text-sm ${s.title}`}>{title}</h3>
      <div className={`min-h-[120px] rounded-lg border p-4 ${s.border} ${s.bg}`}>
        {!caption ? (
          <p className={s.empty}>{emptyText}</p>
        ) : (
          <div className='flex items-start gap-3'>
            {caption.language && <span className={`shrink-0 text-sm ${s.lang}`}>{caption.language}</span>}
            <p className={`flex-1 text-lg leading-relaxed ${caption.hasPending ? s.textPending : s.textFinal}`}>
              {caption.text}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
