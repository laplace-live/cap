'use client'

/**
 * Self-contained audio/video player with waveform, transport controls,
 * and clip overlays. For split layout (e.g. video in one panel, controls
 * in another), use useMediaPlayer + MediaControls directly.
 */

import { useEffect } from 'react'

import type { Clip } from '@/lib/db'

import { cn } from '@/lib/cn'

import { useMediaPlayer } from '@/hooks/useMediaPlayer'

import { MediaControls } from '@/components/media-controls'

type AudioPlayerProps = {
  src: string
  preload?: 'none' | 'metadata' | 'auto'
  /** Callback ref to access the underlying media element. */
  audioRef?: (el: HTMLMediaElement | null) => void
  /** Local File object for memory-efficient streaming waveform extraction. */
  mediaFile?: File | null
  className?: string
  clips?: Clip[]
  /** The currently active (selected) clip ID. */
  activeClipId?: string | null
  /** Callback fired when the active clip changes (e.g. on seek into a clip range). */
  onActiveClipChange?: (id: string | null) => void
  /** Set the active clip's start or end to the current playhead position. */
  onSetClipBound?: (field: 'startSec' | 'endSec') => void
  /** Called when the video framerate is detected during playback. */
  onFrameRateDetected?: (fps: number) => void
}

export function AudioPlayer({
  src,
  preload = 'metadata',
  audioRef,
  mediaFile,
  className,
  clips,
  activeClipId,
  onActiveClipChange,
  onSetClipBound,
  onFrameRateDetected,
}: AudioPlayerProps) {
  const player = useMediaPlayer({ onFrameRateDetected })
  const { handleRef, mediaEl, hasVideo, togglePlay } = player

  useEffect(() => {
    audioRef?.(mediaEl)
  }, [audioRef, mediaEl])

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {/* biome-ignore lint/a11y/useMediaCaption: captions are handled externally by the consumer */}
      <video
        ref={handleRef}
        src={src}
        preload={preload}
        playsInline
        className={hasVideo ? 'w-full self-center rounded-md object-contain' : 'hidden'}
        onClick={togglePlay}
      />
      <MediaControls
        player={player}
        src={src}
        mediaFile={mediaFile}
        clips={clips}
        activeClipId={activeClipId}
        onActiveClipChange={onActiveClipChange}
        onSetClipBound={onSetClipBound}
      />
    </div>
  )
}
