import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'

import type { Clip } from '@/lib/db'
import type { ClipSource } from '@/lib/mp4-clip'

import { detectNcm } from '@/lib/ncm'
import { detectShazam } from '@/lib/shazam'

import { useSettings } from '@/stores/useSettings'

const DETECT_BATCH_CONCURRENCY = 5

type UseBatchDetectOptions = {
  clips: Clip[]
  clipSource: ClipSource | null
  updateClip: (id: string, patch: Partial<Omit<Clip, 'id'>>) => void
}

export function useBatchDetect({ clips, clipSource, updateClip }: UseBatchDetectOptions) {
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [runningAction, setRunningAction] = useState<'shazam' | 'ncm' | null>(null)
  const runIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const isRunning = progress !== null

  const run = useCallback(
    async (action: 'shazam' | 'ncm') => {
      if (!clipSource || clipSource.type !== 'local') {
        toast.error('Local media required for audio detection')
        return
      }

      const eligible = clips.filter(c => c.endSec > c.startSec)
      if (eligible.length === 0) {
        toast.info('No clips with valid time ranges to process')
        return
      }

      const myRunId = ++runIdRef.current
      const isStale = () => runIdRef.current !== myRunId

      const abortController = new AbortController()
      abortRef.current = abortController

      const { clipShazamLanguage } = useSettings.getState()

      setRunningAction(action)
      setProgress({ done: 0, total: eligible.length })
      let done = 0

      for (let i = 0; i < eligible.length; i += DETECT_BATCH_CONCURRENCY) {
        if (isStale()) break
        const batch = eligible.slice(i, i + DETECT_BATCH_CONCURRENCY)
        setProcessingIds(new Set(batch.map(c => c.id)))

        await Promise.allSettled(
          batch.map(async clip => {
            if (isStale()) return
            try {
              if (action === 'shazam') {
                const result = await detectShazam(clipSource, clip.startSec, clip.endSec, {
                  language: clipShazamLanguage,
                  signal: abortController.signal,
                })
                if (result && !isStale()) {
                  updateClip(clip.id, { name: `${result.subtitle} - ${result.title}` })
                }
              } else {
                const result = await detectNcm(clipSource, clip.startSec, clip.endSec, {
                  signal: abortController.signal,
                })
                if (result && !isStale()) {
                  const artists = result.song.artists.map(a => a.name).join('/')
                  updateClip(clip.id, { name: `${artists} - ${result.song.name}` })
                }
              }
            } catch (error) {
              if (!isStale() && !(error instanceof DOMException && error.name === 'AbortError')) {
                console.error(`Batch ${action} failed for clip ${clip.id}:`, error)
              }
            }
          })
        )

        done += batch.length
        if (!isStale()) setProgress({ done, total: eligible.length })
      }

      if (isStale()) return
      abortRef.current = null
      setProcessingIds(new Set())
      setProgress(null)
      setRunningAction(null)
      toast.success(
        `${action === 'shazam' ? 'Shazam' : 'Netease Music'} detection complete (${done}/${eligible.length})`
      )
    },
    [clips, clipSource, updateClip]
  )

  const cancel = useCallback(() => {
    runIdRef.current++
    abortRef.current?.abort()
    abortRef.current = null
    setProcessingIds(new Set())
    setProgress(null)
    setRunningAction(null)
  }, [])

  return { processingIds, progress, isRunning, runningAction, run, cancel }
}
