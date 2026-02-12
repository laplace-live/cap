import type { CaptionDisplayEntry } from "@/app/hooks/useSpeechToText";

type ColorVariant = "neutral" | "blue";

const variantStyles: Record<
  ColorVariant,
  {
    title: string;
    border: string;
    bg: string;
    badge: string;
    badgeText: string;
    badgeLang: string;
    empty: string;
    textFinal: string;
    textPending: string;
  }
> = {
  neutral: {
    title: "text-zinc-500 dark:text-zinc-400",
    border: "border-zinc-200 dark:border-zinc-800",
    bg: "bg-white dark:bg-zinc-900",
    badge: "bg-zinc-100 dark:bg-zinc-800",
    badgeText: "text-zinc-600 dark:text-zinc-400",
    badgeLang: "text-zinc-400 dark:text-zinc-500",
    empty: "text-zinc-400 dark:text-zinc-600",
    textFinal: "text-zinc-900 dark:text-zinc-100",
    textPending: "text-zinc-500 dark:text-zinc-400",
  },
  blue: {
    title: "text-blue-600 dark:text-blue-400",
    border: "border-blue-200 dark:border-blue-900",
    bg: "bg-blue-50/50 dark:bg-blue-950/30",
    badge: "bg-blue-100 dark:bg-blue-900",
    badgeText: "text-blue-600 dark:text-blue-400",
    badgeLang: "text-blue-400 dark:text-blue-500",
    empty: "text-blue-400 dark:text-blue-600",
    textFinal: "text-blue-900 dark:text-blue-100",
    textPending: "text-blue-500 dark:text-blue-400",
  },
};

type CaptionPanelProps = {
  title: string;
  captions: CaptionDisplayEntry[];
  emptyText: string;
  variant?: ColorVariant;
};

export default function CaptionPanel({
  title,
  captions,
  emptyText,
  variant = "neutral",
}: CaptionPanelProps) {
  const s = variantStyles[variant];

  return (
    <div className="flex flex-col gap-2">
      <h3 className={`text-sm font-medium ${s.title}`}>{title}</h3>
      <div
        className={`min-h-[120px] rounded-lg border p-4 ${s.border} ${s.bg}`}
      >
        {captions.length === 0 ? (
          <p className={s.empty}>{emptyText}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {captions.map((caption) => (
              <div key={caption.speaker} className="flex items-start gap-3">
                <span
                  className={`shrink-0 rounded px-2 py-1 text-xs font-medium ${s.badge} ${s.badgeText}`}
                >
                  Speaker {caption.speaker + 1}
                  {caption.language && (
                    <span className={`ml-1 ${s.badgeLang}`}>
                      {caption.language}
                    </span>
                  )}
                </span>
                <p
                  className={`flex-1 text-lg leading-relaxed ${
                    caption.hasPending ? s.textPending : s.textFinal
                  }`}
                >
                  {caption.text}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
