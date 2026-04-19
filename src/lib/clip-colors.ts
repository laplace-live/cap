/**
 * Clip color palette and CVA variant maps shared across the clips manager
 * sidebar and the waveform/timeline overlay in the media player.
 */

import { cva } from 'class-variance-authority'

export const CLIP_COLOR_NAMES = ['sky', 'green', 'amber', 'purple', 'rose', 'teal', 'indigo', 'orange'] as const
export type ClipColor = (typeof CLIP_COLOR_NAMES)[number]

/** Map a clip's list index to a rotating color from the palette. */
export const getClipColor = (index: number): ClipColor => CLIP_COLOR_NAMES[index % CLIP_COLOR_NAMES.length]

/** Background fill for clip range highlights on the waveform. */
export const clipBgVariants = cva('', {
  variants: {
    color: {
      sky: 'bg-sky-500/40',
      green: 'bg-green-500/40',
      amber: 'bg-amber-500/40',
      purple: 'bg-purple-500/40',
      rose: 'bg-rose-500/40',
      teal: 'bg-teal-500/40',
      indigo: 'bg-indigo-500/40',
      orange: 'bg-orange-500/40',
    },
  },
})

/** Small colored dot shown next to each clip name in the sidebar list. */
export const clipDotVariants = cva('', {
  variants: {
    color: {
      sky: 'bg-sky-500/80',
      green: 'bg-green-500/80',
      amber: 'bg-amber-500/80',
      purple: 'bg-purple-500/80',
      rose: 'bg-rose-500/80',
      teal: 'bg-teal-500/80',
      indigo: 'bg-indigo-500/80',
      orange: 'bg-orange-500/80',
    },
  },
})

/** Semi-transparent overlay for inactive clip regions on the timeline. */
export const clipOverlayVariants = cva('', {
  variants: {
    color: {
      sky: 'bg-sky-500/30',
      green: 'bg-green-500/30',
      amber: 'bg-amber-500/30',
      purple: 'bg-purple-500/30',
      rose: 'bg-rose-500/30',
      teal: 'bg-teal-500/30',
      indigo: 'bg-indigo-500/30',
      orange: 'bg-orange-500/30',
    },
  },
})

/** Higher-opacity overlay for the currently selected clip on the timeline. */
export const clipOverlayActiveVariants = cva('', {
  variants: {
    color: {
      sky: 'bg-sky-500/60',
      green: 'bg-green-500/60',
      amber: 'bg-amber-500/60',
      purple: 'bg-purple-500/60',
      rose: 'bg-rose-500/60',
      teal: 'bg-teal-500/60',
      indigo: 'bg-indigo-500/60',
      orange: 'bg-orange-500/60',
    },
  },
})
