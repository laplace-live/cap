import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'

import type { TranscriptToken } from '@/hooks/useAsyncTranscription'
import type { Clip } from '@/lib/db'

import { detectSongFromSubtitles, generateClipTitle } from '@/lib/llm'

import { useSettings } from '@/stores/useSettings'

const AI_BATCH_CONCURRENCY = 10

type UseBatchAiOptions = {
  clips: Clip[]
  tokens: TranscriptToken[]
  updateClip: (id: string, patch: Partial<Omit<Clip, 'id'>>) => void
}

export function useBatchAi({ clips, tokens, updateClip }: UseBatchAiOptions) {
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const runIdRef = useRef(0)

  const isRunning = progress !== null

  const getSubtitleText = useCallback(
    (clip: Clip) => {
      if (tokens.length === 0) return ''
      const startMs = clip.startSec * 1000
      const endMs = clip.endSec * 1000
      return tokens
        .filter(t => t.start_ms < endMs && t.end_ms > startMs && t.translation_status !== 'translation')
        .map(t => t.text)
        .join('')
        .trim()
    },
    [tokens]
  )

  const run = useCallback(
    async (action: 'title' | 'song') => {
      const {
        aiChatterLlmApiKey: apiKey,
        aiChatterLlmEndpoint: endpoint,
        aiChatterLlmModel: model,
        clipAiTitlePrompt,
        clipAiSongPrompt,
      } = useSettings.getState()
      if (!apiKey) {
        toast.error('API key required for AI actions')
        return
      }
      const config = { endpoint, apiKey, model }
      const eligible = clips.filter(c => getSubtitleText(c).length > 0)
      if (eligible.length === 0) {
        toast.info('No clips with subtitles to process')
        return
      }

      const myRunId = ++runIdRef.current
      const isStale = () => runIdRef.current !== myRunId

      setProgress({ done: 0, total: eligible.length })
      let done = 0

      for (let i = 0; i < eligible.length; i += AI_BATCH_CONCURRENCY) {
        if (isStale()) break
        const batch = eligible.slice(i, i + AI_BATCH_CONCURRENCY)
        setProcessingIds(new Set(batch.map(c => c.id)))

        await Promise.allSettled(
          batch.map(async clip => {
            if (isStale()) return
            const text = getSubtitleText(clip)
            try {
              if (action === 'title') {
                const title = await generateClipTitle(text, { ...config, systemPrompt: clipAiTitlePrompt })
                if (title && !isStale()) updateClip(clip.id, { name: title })
              } else {
                const result = await detectSongFromSubtitles(text, { ...config, systemPrompt: clipAiSongPrompt })
                if (result && !isStale()) updateClip(clip.id, { name: result })
              }
            } catch (error) {
              console.error(`Batch AI failed for clip ${clip.id}:`, error)
            }
          })
        )

        done += batch.length
        if (!isStale()) setProgress({ done, total: eligible.length })
      }

      if (isStale()) return
      setProcessingIds(new Set())
      setProgress(null)
      toast.success(
        `${action === 'title' ? 'Title generation' : 'Song detection'} complete (${done}/${eligible.length})`
      )
    },
    [clips, getSubtitleText, updateClip]
  )

  const cancel = useCallback(() => {
    runIdRef.current++
    setProcessingIds(new Set())
    setProgress(null)
  }, [])

  return { processingIds, progress, isRunning, run, cancel }
}
