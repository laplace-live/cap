/**
 * A single row in the clips sidebar list. Displays the clip name (inline-
 * editable), start/end time inputs, play and delete actions, and the
 * computed clip duration.
 *
 * @module ClipRow
 */

import {
  IconBrandNeteaseMusic,
  IconBrandShazam,
  IconDownload,
  IconMusic,
  IconPlayerPlayFilled,
  IconSparkles,
  IconTrash,
  IconViewportWide,
} from '@tabler/icons-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import type { TranscriptToken } from '@/hooks/useAsyncTranscription'
import type { Clip } from '@/lib/db'
import type { ClipSource } from '@/lib/mp4-clip'

import { clipDotVariants, getClipColor } from '@/lib/clip-colors'
import { cn } from '@/lib/cn'
import { detectSongFromSubtitles, generateClipTitle } from '@/lib/llm'
import { detectNcm } from '@/lib/ncm'
import { detectShazam } from '@/lib/shazam'
import { formatTimestamp, parseTimeInput } from '@/lib/time'

import { useSettings } from '@/stores/useSettings'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner-logo'
import { Timestamp } from '@/components/ui/timestamp'
import { Tooltip } from '@/components/ui/tooltip'

export type ClipRowProps = {
  /** The clip data to render. */
  clip: Clip
  /** Position in the clip list, used for color assignment. */
  index: number
  /** Total media duration in seconds, shown as the end-time placeholder. */
  totalDurationSec: number
  /** When true, editing and action buttons are disabled. */
  isExporting: boolean
  /** Whether this row is the currently selected clip. */
  isActive: boolean
  /** Transcript tokens for extracting subtitle text within the clip range. */
  tokens: TranscriptToken[]
  /** Whether this clip is currently being processed in a batch AI operation. */
  isBatchAiProcessing?: boolean
  /** Fired when the row is clicked to select it. */
  onActivate: () => void
  /** Fired when the clip's name or time range is edited. */
  onUpdate: (id: string, patch: Partial<Omit<Clip, 'id'>>) => void
  /** Fired when the delete button is clicked. */
  onRemove: (id: string) => void
  /** Seek the media element to the given second. */
  onSeek: (sec: number) => void
  /** Fired when the export button is clicked. */
  onExport: (clip: Clip, index: number) => void
  /** Whether the clip source is available for export. */
  canExport: boolean
  /** The clip source (local file or remote URL). Needed for Shazam detection. */
  clipSource: ClipSource | null
}

export function ClipRow({
  clip,
  index,
  totalDurationSec,
  isExporting,
  isActive,
  tokens,
  isBatchAiProcessing,
  onActivate,
  onUpdate,
  onRemove,
  onSeek,
  onExport,
  canExport,
  clipSource,
}: ClipRowProps) {
  const [editingName, setEditingName] = useState(false)
  const [aiGenerating, setAiGenerating] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  const color = getClipColor(index)
  const hasLlm = useSettings(s => !!s.aiChatterLlmApiKey)
  const shazamLanguage = useSettings(s => s.clipShazamLanguage)

  const subtitleTextContext = useMemo(() => {
    if (tokens.length === 0) return ''
    const startMs = clip.startSec * 1000
    const endMs = clip.endSec * 1000
    return tokens
      .filter(t => t.start_ms < endMs && t.end_ms > startMs && t.translation_status !== 'translation')
      .map(t => t.text)
      .join('')
      .trim()
  }, [tokens, clip.startSec, clip.endSec])

  const getLlmConfig = () => {
    const {
      aiChatterLlmApiKey: apiKey,
      aiChatterLlmEndpoint: endpoint,
      aiChatterLlmModel: model,
      clipAiTitlePrompt,
      clipAiSongPrompt,
    } = useSettings.getState()
    if (!apiKey) return null
    return { endpoint, apiKey, model, clipAiTitlePrompt, clipAiSongPrompt }
  }

  const handleGenerateTitle = async () => {
    if (!subtitleTextContext || aiGenerating) return
    const config = getLlmConfig()
    if (!config) return
    setAiGenerating(true)
    try {
      const title = await generateClipTitle(subtitleTextContext, {
        ...config,
        systemPrompt: config.clipAiTitlePrompt,
      })
      if (title) onUpdate(clip.id, { name: title })
    } catch (error) {
      console.error('Failed to generate AI title:', error)
    } finally {
      setAiGenerating(false)
    }
  }

  const handleDetectSong = async () => {
    if (!subtitleTextContext || aiGenerating) return
    const config = getLlmConfig()
    if (!config) return
    setAiGenerating(true)
    try {
      const result = await detectSongFromSubtitles(subtitleTextContext, {
        ...config,
        systemPrompt: config.clipAiSongPrompt,
      })
      if (result) {
        onUpdate(clip.id, { name: result })
      } else {
        toast.info('No song detected in this clip')
      }
    } catch (error) {
      console.error('Failed to detect song:', error)
    } finally {
      setAiGenerating(false)
    }
  }

  const isLocalSource = clipSource?.type === 'local'

  const handleDetectShazam = async () => {
    if (!clipSource || clipSource.type !== 'local' || aiGenerating) return
    if (clip.endSec <= clip.startSec) return
    setAiGenerating(true)
    try {
      const result = await detectShazam(clipSource, clip.startSec, clip.endSec, { language: shazamLanguage })
      if (result) {
        onUpdate(clip.id, { name: `${result.subtitle} - ${result.title}` })
      } else {
        toast.info('No song detected by Shazam in this clip')
      }
    } catch (error) {
      console.error('Shazam detection failed:', error)
      toast.error(`Shazam detection failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setAiGenerating(false)
    }
  }

  const handleDetectNcm = async () => {
    if (!clipSource || clipSource.type !== 'local' || aiGenerating) return
    if (clip.endSec <= clip.startSec) return
    setAiGenerating(true)
    try {
      const result = await detectNcm(clipSource, clip.startSec, clip.endSec)
      if (result) {
        const artists = result.song.artists.map(a => a.name).join('/')
        onUpdate(clip.id, { name: `${artists} - ${result.song.name}` })
      } else {
        toast.info('No song detected by Netease Music in this clip')
      }
    } catch (error) {
      console.error('NCM detection failed:', error)
      toast.error(`Netease Music detection failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setAiGenerating(false)
    }
  }

  const handleStartChange = (value: string) => {
    const sec = parseTimeInput(value)
    if (sec !== null && sec >= 0) onUpdate(clip.id, { startSec: sec })
  }

  const handleEndChange = (value: string) => {
    const sec = parseTimeInput(value)
    if (sec !== null && sec >= 0) onUpdate(clip.id, { endSec: sec })
  }

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: click-to-select clip row
    // biome-ignore lint/a11y/noStaticElementInteractions: click-to-select clip row
    <div className={cn('cursor-pointer space-y-1 px-3 py-2', isActive && 'bg-ac/10')} onClick={onActivate}>
      <div className='flex items-center gap-1.5'>
        <div className={cn('size-2.5 shrink-0 rounded-full', clipDotVariants({ color }))} />

        {editingName ? (
          <Input
            ref={nameRef}
            inputSize='sm'
            className='flex-1'
            defaultValue={clip.name}
            autoFocus
            onBlur={e => {
              const v = e.target.value.trim()
              if (v) onUpdate(clip.id, { name: v })
              setEditingName(false)
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                const v = e.currentTarget.value.trim()
                if (v) onUpdate(clip.id, { name: v })
                setEditingName(false)
              }
              if (e.key === 'Escape') setEditingName(false)
            }}
          />
        ) : (
          <button
            type='button'
            className='flex-1 cursor-pointer truncate text-left font-medium text-sm hover:text-ac'
            onClick={() => setEditingName(true)}
          >
            {clip.name}
          </button>
        )}

        <DropdownMenu>
          <Tooltip label='AI actions'>
            <DropdownMenuTrigger asChild>
              <Button
                variant='ghost'
                size='icon-sm'
                onClick={e => e.stopPropagation()}
                aria-label='AI actions'
                disabled={isExporting || aiGenerating || isBatchAiProcessing}
              >
                {aiGenerating || isBatchAiProcessing ? <Spinner /> : <IconSparkles />}
              </Button>
            </DropdownMenuTrigger>
          </Tooltip>
          <DropdownMenuContent align='start' onClick={e => e.stopPropagation()}>
            <DropdownMenuItem disabled={!subtitleTextContext || !hasLlm} onClick={handleGenerateTitle}>
              <IconSparkles />
              {hasLlm ? 'Generate Title from Subtitles' : 'Generate Title (API Key Required)'}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!subtitleTextContext || !hasLlm} onClick={handleDetectSong}>
              <IconMusic />
              {hasLlm ? 'Detect Song from Subtitles' : 'Detect Song (API Key Required)'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!isLocalSource || clip.endSec <= clip.startSec} onClick={handleDetectShazam}>
              <IconBrandShazam />
              {isLocalSource ? 'Detect with Shazam' : 'Detect with Shazam (Local Media Only)'}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!isLocalSource || clip.endSec <= clip.startSec} onClick={handleDetectNcm}>
              <IconBrandNeteaseMusic />
              {isLocalSource ? 'Detect with Netease Music' : 'Detect with Netease Music (Local Media Only)'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip label='Play clip'>
          <Button variant='ghost' size='icon-sm' onClick={() => onSeek(clip.startSec)} aria-label='Play clip'>
            <IconPlayerPlayFilled />
          </Button>
        </Tooltip>
        <Tooltip label='Export clip'>
          <Button
            variant='ghost'
            size='icon-sm'
            onClick={e => {
              e.stopPropagation()
              onExport(clip, index)
            }}
            aria-label='Export clip'
            disabled={isExporting || !canExport || clip.endSec <= clip.startSec}
          >
            <IconDownload />
          </Button>
        </Tooltip>
        <Tooltip label='Remove clip'>
          <Button
            variant='ghost'
            size='icon-sm'
            tint='red'
            onClick={e => {
              e.stopPropagation()
              onRemove(clip.id)
            }}
            aria-label='Remove clip'
            disabled={isExporting}
          >
            <IconTrash />
          </Button>
        </Tooltip>
      </div>

      <div className='flex items-center gap-1.5'>
        <Input
          inputSize='sm'
          className='flex-1 font-mono'
          defaultValue={formatTimestamp(clip.startSec * 1000)}
          key={`start-${clip.startSec}`}
          placeholder='0:00'
          onBlur={e => handleStartChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') handleStartChange(e.currentTarget.value)
          }}
        />

        <span className='text-fg/30 text-xs'>–</span>

        <Input
          inputSize='sm'
          className='flex-1 font-mono'
          defaultValue={formatTimestamp(clip.endSec * 1000)}
          key={`end-${clip.endSec}`}
          placeholder={formatTimestamp(totalDurationSec * 1000)}
          onBlur={e => handleEndChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') handleEndChange(e.currentTarget.value)
          }}
        />
      </div>

      {clip.endSec > clip.startSec && (
        <p className='mt-1.5 flex items-center gap-1 text-xs'>
          <IconViewportWide className='size-3 opacity-50' />
          <Timestamp ms={(clip.endSec - clip.startSec) * 1000} />
        </p>
      )}
      {clip.endSec <= clip.startSec && <p className='mt-1.5 text-red-500 text-xs'>End must be after start</p>}
    </div>
  )
}
