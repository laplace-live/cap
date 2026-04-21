'use client'

import { IconArrowDown, IconArrowUp, IconSearch, IconX } from '@tabler/icons-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHotkeys } from 'react-hotkeys-hook'
import { useDefaultLayout } from 'react-resizable-panels'
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso'
import { toast } from 'sonner'

import type { TranscriptResult } from '@/hooks/useAsyncTranscription'
import type { BiliSubtitleMeta } from '@/hooks/useBiliBridge'
import type { BilibiliSubtitleJson } from '@/lib/bilibili-subtitle'
import type { ClipSource } from '@/lib/mp4-clip'

import { buildBilibiliPlayerSrc, isBilibiliUrl, parseBilibiliUrl } from '@/lib/bilibili'
import { ACCEPTED_MEDIA_FORMATS, DEMO_CLIPS_URL, DEMO_MEDIA_URL, DEMO_SUBTITLE_URL } from '@/lib/const'
import { type Clip, db } from '@/lib/db'
import { nf } from '@/lib/numbers'

import { useSettings } from '@/stores/useSettings'

import { useBiliBridge } from '@/hooks/useBiliBridge'
import { type PendingClipImport, useClipSource } from '@/hooks/useClipSource'
import { useMediaPlayer } from '@/hooks/useMediaPlayer'
import { useMediaSource } from '@/hooks/useMediaSource'
import { useRecentMedia } from '@/hooks/useRecentMedia'
import { useSubtitleSource } from '@/hooks/useSubtitleSource'
import { useTranscriptViewer } from '@/hooks/useTranscriptViewer'

import { ClipsManager } from '@/components/clips-manager'
import { DropOverlay } from '@/components/drop-overlay'
import { MediaControls } from '@/components/media-controls'
import { SegmentRow } from '@/components/transcript-segment'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group'
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from '@/components/ui/menubar'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ResizableGroup, ResizablePanel, ResizableSeparator } from '@/components/ui/resizable'
import { Timestamp } from '@/components/ui/timestamp'

const pluralizeClips = (n: number) => `${nf.format(n)} ${n === 1 ? 'clip' : 'clips'}`

function describePendingClipImport(p: PendingClipImport): string {
  const dupeCount = p.allSegments.length - p.newSegments.length
  const sourceLabel = p.source === 'url' ? 'URL' : 'file'
  const breakdown =
    dupeCount > 0 ? ` (${nf.format(p.newSegments.length)} new, ${nf.format(dupeCount)} already exist)` : ''
  return `The ${sourceLabel} contains ${pluralizeClips(p.allSegments.length)}${breakdown}. You currently have ${pluralizeClips(p.existingCount)} for this media.`
}

/**
 * AI-generated tracks identify themselves with `aiType === 0` and a
 * `lan` prefixed `ai-` (e.g. `ai-zh`). Everything else is treated as a
 * manual upload by the publisher.
 */
function isAiBilibiliSubtitle(s: BiliSubtitleMeta): boolean {
  return s.aiType === 0 && s.lan.startsWith('ai-')
}

/**
 * Decide whether a subtitle entry returned by the helper is something
 * the user can actually import right now. Used by both the auto-prompt
 * effect and the manual "Import from Bilibili…" menu entry — keeping
 * the predicate in one place avoids the auto-prompt and the menu
 * disagreeing about which tracks count (which would manifest as the
 * dialog opening from the menu but not from the auto-prompt, or vice
 * versa).
 *
 * For AI tracks (`/bfs/ai_subtitle/prod/${aid}${cid}…`), validates the
 * filename embeds the right `aid+cid` as a final safety net in case the
 * helper's own retry loop exhausted itself with a flaky API and
 * returned a wrong-video URL. Manual uploads live at `/bfs/subtitle/`
 * with no per-video identifier in the filename, so the prefix check
 * doesn't apply and they're accepted at face value.
 */
function isImportableBilibiliSubtitle(
  s: BiliSubtitleMeta,
  manifest: { aid: string | null; cid: string | null }
): boolean {
  if (!s.url) return false
  if (manifest.aid && manifest.cid && s.url.includes('/bfs/ai_subtitle/')) {
    const filename = s.url.split('/').pop()?.split('?')[0] ?? ''
    if (!filename.startsWith(`${manifest.aid}${manifest.cid}`)) return false
  }
  // For AI tracks, only accept ones Bilibili has finished generating.
  // Manual uploads have `aiStatus === 0` and are always importable.
  return isAiBilibiliSubtitle(s) ? s.aiStatus === 2 : true
}

/**
 * Human-readable label for a Bilibili subtitle entry shown in the import
 * dialog.
 */
function describeBilibiliSubtitle(s: BiliSubtitleMeta): string {
  const langLabel = s.lanDoc || s.lan || 'Unknown language'
  const tag = isAiBilibiliSubtitle(s) ? 'AI-generated' : 'Manual upload'
  return `${tag} · ${langLabel}`
}

/**
 * Sanitises a Bilibili subtitle's language code into a filename-safe
 * label that gets shown in the editor footer (so the user can tell which
 * track they imported at a glance). `ai-zh` → `Bilibili AI · zh`,
 * `zh-Hans` → `Bilibili · zh-Hans`.
 */
function bilibiliSubtitleSourceLabel(s: BiliSubtitleMeta): string {
  const lang = s.lan.replace(/^ai-/, '')
  return isAiBilibiliSubtitle(s) ? `Bilibili AI · ${lang || s.lanDoc}` : `Bilibili · ${s.lan || s.lanDoc}`
}

type MediaEditorProps = {
  transcript?: TranscriptResult | null
  filename?: string
  mediaUrl?: string | null
  /** URL to a remote subtitle file (.srt or .json), loaded on mount when set. */
  subtitleUrl?: string | null
  /** URL to a remote clips/LosslessCut project file, loaded on mount when set. */
  clipsUrl?: string | null
  /**
   * `blob:` URL for `localMediaFile`, used as the playback source for `<video>`
   * (which can't accept a `File` directly). Always derived from `localMediaFile`
   * by the caller; pass both together. The caller owns the `URL.createObjectURL`
   * /`revokeObjectURL` lifecycle.
   */
  mediaBlobUrl?: string | null
  /**
   * The underlying `File` for the local media. Needed alongside `mediaBlobUrl`
   * because clip export, source-key derivation, and filename display all need
   * the actual `File` (its name, size, and bytes), which a blob URL can't
   * provide.
   */
  localMediaFile?: File | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function MediaEditor({
  transcript: externalTranscript,
  filename: externalFilename,
  mediaUrl,
  subtitleUrl,
  clipsUrl,
  mediaBlobUrl,
  localMediaFile,
  open,
  onOpenChange,
}: MediaEditorProps) {
  const mediaInputRef = useRef<HTMLInputElement>(null)
  const subtitleInputRef = useRef<HTMLInputElement>(null)
  const clipsFileInputRef = useRef<HTMLInputElement>(null)

  const [urlDialogOpen, setUrlDialogOpen] = useState(false)
  const [urlInput, setUrlInput] = useState('')

  const [subtitleUrlDialogOpen, setSubtitleUrlDialogOpen] = useState(false)
  const [subtitleUrlInput, setSubtitleUrlInput] = useState('')

  const [clipsUrlDialogOpen, setClipsUrlDialogOpen] = useState(false)
  const [clipsUrlInput, setClipsUrlInput] = useState('')

  // Bilibili AI-subtitle import flow. Triggered automatically once the
  // helper-bridge becomes ready and discovers an importable track for the
  // current `cid`. Tracked per-`biliSrc` (not per-render) so the dialog
  // only opens once per video per session — even if the user dismisses
  // and the iframe re-renders for unrelated reasons.
  const [biliSubtitleDialogOpen, setBiliSubtitleDialogOpen] = useState(false)
  const [biliSubtitlesAvailable, setBiliSubtitlesAvailable] = useState<BiliSubtitleMeta[]>([])
  const [biliSubtitleSelectedId, setBiliSubtitleSelectedId] = useState<string | null>(null)
  const [biliSubtitleImporting, setBiliSubtitleImporting] = useState(false)
  const biliSubtitlePromptedSrcsRef = useRef<Set<string>>(new Set())

  const [demoPromptOpen, setDemoPromptOpen] = useState(
    () =>
      !externalTranscript &&
      !mediaUrl &&
      !subtitleUrl &&
      !clipsUrl &&
      !mediaBlobUrl &&
      !localMediaFile &&
      typeof window !== 'undefined' &&
      !localStorage.getItem('laplace-cap-demo-dismissed')
  )
  const dismissDemo = useCallback(() => {
    localStorage.setItem('laplace-cap-demo-dismissed', '1')
    setDemoPromptOpen(false)
  }, [])

  const {
    transcript: internalTranscript,
    sourceName: subtitleSourceName,
    preserveSegments: preserveSubtitleSegments,
    loadFile: handleSubtitleFile,
    loadUrl: handleSubtitleUrl,
    loadBilibiliSubtitle: handleBilibiliSubtitleData,
    clear: clearSubtitle,
  } = useSubtitleSource()

  // `mediaBlobUrl` is the only way to play a caller-provided `localMediaFile`
  // through `<video>` — it's threaded into `resolvedUrl` as a fallback below
  // any in-editor override.
  const { resolvedUrl, hasOverride, overrideFile, loadFile, loadUrl, clearFile } = useMediaSource(
    mediaUrl,
    mediaBlobUrl
  )

  const triggerMediaInputFallback = useCallback(() => {
    mediaInputRef.current?.click()
  }, [])

  const {
    recents,
    loadFileAndRecord,
    loadUrlAndRecord,
    pickLocalMedia,
    openRecentItem,
    clearConfirmOpen: clearRecentsConfirmOpen,
    setClearConfirmOpen: setClearRecentsConfirmOpen,
    confirmClear: confirmClearRecents,
  } = useRecentMedia({
    loadFile,
    loadUrl,
    fallbackOpenPicker: triggerMediaInputFallback,
    externalMediaUrl: mediaUrl,
    externalLocalFile: localMediaFile,
  })

  const transcript = externalTranscript ?? internalTranscript
  const filename = externalFilename ?? overrideFile?.name ?? localMediaFile?.name ?? 'Untitled'
  const baseName = filename.replace(/\.[^.]+$/, '')

  // --- Source routing ---
  // Bilibili URLs go through `useBiliBridge` (postMessage to the helper
  // userscript inside the iframe). Everything else uses the `<video>`-backed
  // `useMediaPlayer`. We always call both hooks (Rules of Hooks), then
  // pick one as the active `MediaPlayerHandle` for the editor.
  const biliRef = useMemo(() => parseBilibiliUrl(resolvedUrl), [resolvedUrl])
  const isBili = biliRef != null
  const biliSrc = useMemo(
    () =>
      biliRef
        ? buildBilibiliPlayerSrc({
            bvid: biliRef.bvid,
            aid: biliRef.aid,
            page: biliRef.page,
            startSec: biliRef.startSec,
            // Match the local-`<video>` UX: load metadata only, wait for the
            // user to press Play. The bridge still polls `currentTime` once
            // playback starts, so transcript sync kicks in the moment the
            // user hits play (or seeks via the timeline).
            autoplay: false,
            muted: false,
          })
        : null,
    [biliRef]
  )

  const nativePlayer = useMediaPlayer()
  const biliBridge = useBiliBridge(isBili)
  const player = isBili ? biliBridge : nativePlayer
  const { handleRef } = player

  const showSpeakerPerChunk = useSettings(s => s.transcriptShowSpeakerPerChunk)
  const setShowSpeakerPerChunk = useSettings(s => s.setTranscriptShowSpeakerPerChunk)
  const followActive = useSettings(s => s.transcriptFollowActive)
  const setFollowActive = useSettings(s => s.setTranscriptFollowActive)

  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'media-editor-layout',
    storage: typeof window !== 'undefined' ? localStorage : undefined,
  })

  const isLocalSrt = !externalTranscript && !!internalTranscript && preserveSubtitleSegments

  const {
    tokens,
    segments,
    hasSpeakers,
    getDisplayName,
    handleRenameSpeaker,
    searchQuery,
    setSearchQuery,
    filtered,
    highlights,
    isFiltering,
    activeSegId,
    seekTo,
    handleDownloadSRT,
    handleDownloadTXT,
    handleDownloadLLM,
  } = useTranscriptViewer({
    transcript,
    player,
    showSpeakerPerChunk,
    baseName,
    isLocalSrt,
  })

  // --- Clips state ---

  // Local-file branches win over remote-URL branches at the same precedence
  // level so clip export can stream-copy bytes directly from the `File` —
  // remote `mediaUrl` would force a network re-fetch (and CORS) for every cut.
  //
  // Bilibili sources are intentionally *not* turned into a `ClipSource`: the
  // page URL isn't a directly fetchable MP4. Clip metadata (markers,
  // LosslessCut JSON) still works because that path uses `sourceKey` —
  // computed below from the page URL — to namespace the clips. The MP4
  // export flow checks `!!clipSource` and stays disabled.
  const clipSource = useMemo<ClipSource | null>(() => {
    if (overrideFile) return { type: 'local', file: overrideFile }
    if (hasOverride && resolvedUrl && !isBilibiliUrl(resolvedUrl)) return { type: 'remote', url: resolvedUrl }
    if (localMediaFile) return { type: 'local', file: localMediaFile }
    if (mediaUrl && !isBilibiliUrl(mediaUrl)) return { type: 'remote', url: mediaUrl }
    return null
  }, [overrideFile, hasOverride, resolvedUrl, localMediaFile, mediaUrl])

  const sourceKey = useMemo(() => {
    // Bilibili sources have no `clipSource` but still benefit from
    // clip-metadata persistence keyed off the page URL so re-opening the
    // same video re-loads its markers.
    if (!clipSource) {
      if (isBili && resolvedUrl) return resolvedUrl
      return null
    }
    if (clipSource.type === 'remote') return clipSource.url
    return `${clipSource.file.name}:${clipSource.file.size}`
  }, [clipSource, isBili, resolvedUrl])

  const clips = useLiveQuery(
    () => (sourceKey ? db.clips.where('sourceKey').equals(sourceKey).sortBy('createdAt') : []),
    [sourceKey],
    []
  )
  const exportAllClipsRef = useRef<(() => void) | null>(null)
  const exportClipsProjectRef = useRef<(() => void) | null>(null)
  const [isExportingClips, setIsExportingClips] = useState(false)
  const [clipsSettingsOpen, setClipsSettingsOpen] = useState(false)
  const [activeClipId, setActiveClipId] = useState<string | null>(null)
  const addClipRef = useRef<(() => void) | null>(null)
  const sliceClipRef = useRef<(() => void) | null>(null)
  const undoClipRef = useRef<(() => void) | null>(null)
  const redoClipRef = useRef<(() => void) | null>(null)
  const updateClipRef = useRef<((id: string, patch: Partial<Omit<Clip, 'id'>>) => void) | null>(null)

  const {
    loadFile: loadClipFile,
    loadUrl: loadClipUrl,
    pendingImport: pendingClipImport,
    confirmAddPendingImport: confirmAddClipImport,
    confirmReplacePendingImport: confirmReplaceClipImport,
    cancelPendingImport: cancelClipImport,
  } = useClipSource({
    sourceKey,
    onImported: setActiveClipId,
  })

  // Load initial subtitle/clips URLs (e.g. from /editor?subtitleUrl=&clipsUrl=). Audio URL is
  // already wired through `useMediaSource` as a fallback so it doesn't need an effect here.
  useEffect(() => {
    if (subtitleUrl) handleSubtitleUrl(subtitleUrl)
  }, [subtitleUrl, handleSubtitleUrl])

  useEffect(() => {
    if (clipsUrl) loadClipUrl(clipsUrl)
  }, [clipsUrl, loadClipUrl])

  // Helper-missing prompt: when a Bilibili source is loaded but the
  // userscript hasn't responded to the handshake within 5 s, surface a
  // single, dismissable toast with a one-click install link. The stable
  // `id` keeps re-renders from spamming the same toast.
  useEffect(() => {
    if (!isBili) return
    if (biliBridge.bridgeStatus !== 'missing') return
    toast.message('Install LAPLACE Cap Helper to control Bilibili playback', {
      id: 'laplace-cap-helper-install',
      description:
        'Without the helper userscript, the editor can show the Bilibili player but cannot drive playback for transcript sync.',
      duration: Number.POSITIVE_INFINITY,
      action: {
        label: 'Install',
        onClick: () => {
          window.open('/laplace-cap-helper.user.js', '_blank', 'noopener,noreferrer')
        },
      },
    })
    return () => {
      toast.dismiss('laplace-cap-helper-install')
    }
  }, [isBili, biliBridge.bridgeStatus])

  // Pull the bridge entry points into stable locals — the underlying
  // useCallbacks already memoize them, so destructuring here lets the
  // exhaustive-deps lint statically check the effect's dependencies
  // without resorting to a `// eslint-disable-…` comment.
  const {
    listSubtitles: bridgeListSubtitles,
    fetchSubtitle: bridgeFetchSubtitle,
    playerReady: bridgePlayerReady,
  } = biliBridge

  // Auto-discover Bilibili AI subtitles once the helper bridge reports
  // the player is ready. We only prompt when no transcript is already
  // loaded (`externalTranscript`/`internalTranscript`) and we've never
  // prompted for this `biliSrc` before — pressing Skip in the dialog
  // counts as "asked" too, so users aren't badgered.
  //
  // The helper does the actual `fetch` (CORS forces it to live on the
  // player.bilibili.com origin); we just consume the metadata listing
  // here and pop the dialog if anything is importable. The check
  // `s.aiStatus === 2` excludes tracks that are still being generated
  // by Bilibili's server-side ASR pipeline.
  useEffect(() => {
    if (!isBili || !biliSrc) return
    if (!bridgePlayerReady) return
    if (transcript) return
    if (biliSubtitlePromptedSrcsRef.current.has(biliSrc)) return
    biliSubtitlePromptedSrcsRef.current.add(biliSrc)

    let cancelled = false
    void (async () => {
      const listing = await bridgeListSubtitles()
      if (cancelled || !listing) return
      const importable = listing.subtitles.filter(s => isImportableBilibiliSubtitle(s, listing.manifest))
      if (importable.length === 0) return
      setBiliSubtitlesAvailable(importable)
      setBiliSubtitleSelectedId(importable[0].id)
      setBiliSubtitleDialogOpen(true)
    })()
    return () => {
      cancelled = true
    }
  }, [isBili, biliSrc, bridgePlayerReady, bridgeListSubtitles, transcript])

  const handleConfirmBiliSubtitleImport = useCallback(async () => {
    const sub = biliSubtitlesAvailable.find(s => s.id === biliSubtitleSelectedId)
    if (!sub) return
    setBiliSubtitleImporting(true)
    try {
      const data = await bridgeFetchSubtitle(sub.url)
      if (!data) {
        toast.error('Failed to fetch Bilibili subtitle')
        return
      }
      handleBilibiliSubtitleData(bilibiliSubtitleSourceLabel(sub), data as BilibiliSubtitleJson)
      setBiliSubtitleDialogOpen(false)
    } finally {
      setBiliSubtitleImporting(false)
    }
  }, [bridgeFetchSubtitle, biliSubtitlesAvailable, biliSubtitleSelectedId, handleBilibiliSubtitleData])

  /**
   * Manual re-trigger for the AI-subtitle import dialog. Re-asks the
   * helper for the current subtitle list (the URLs are pre-signed and
   * expire after a few hours, so we don't reuse stale `availableSubtitles`).
   * Used by the menu item under Subtitles → Import from Bilibili….
   *
   * Bilibili's `/x/player/v2` API is flaky: the helper retries on bad
   * URLs, but it can occasionally still return a list that fails our
   * client-side validation. When that happens we surface a more honest
   * "try again" message instead of pretending no subtitles exist.
   */
  const handleOpenBiliSubtitleDialog = useCallback(async () => {
    if (!bridgePlayerReady) {
      toast.error('Bilibili player is not ready yet')
      return
    }
    const listing = await bridgeListSubtitles()
    if (!listing) {
      toast.error('Could not reach the Bilibili player. Is the helper userscript installed?')
      return
    }
    if (listing.subtitles.length === 0) {
      toast.message('No subtitles available for this Bilibili video', {
        description: 'AI subtitles take a few minutes to generate after a video is uploaded.',
      })
      return
    }
    const importable = listing.subtitles.filter(s => isImportableBilibiliSubtitle(s, listing.manifest))
    if (importable.length === 0) {
      toast.error("Couldn't fetch a valid Bilibili subtitle URL", {
        description: 'Bilibili returned a stale or mismatched response. Try the menu again in a moment.',
      })
      return
    }
    setBiliSubtitlesAvailable(importable)
    setBiliSubtitleSelectedId(importable[0].id)
    setBiliSubtitleDialogOpen(true)
  }, [bridgePlayerReady, bridgeListSubtitles])

  const loadDemoProject = useCallback(() => {
    loadUrl(DEMO_MEDIA_URL)
    handleSubtitleUrl(DEMO_SUBTITLE_URL)
    loadClipUrl(DEMO_CLIPS_URL)
  }, [loadUrl, handleSubtitleUrl, loadClipUrl])

  const handleDroppedFiles = useCallback(
    (files: File[]) => {
      const mediaFiles: File[] = []
      const subtitleFiles: File[] = []
      const clipProjectFiles: File[] = []

      for (const f of files) {
        const type = f.type.toLowerCase()
        const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
        if (
          type.startsWith('video/') ||
          type.startsWith('audio/') ||
          ['mp4', 'webm', 'mov', 'mkv', 'mp3', 'wav', 'flac', 'ogg', 'm4a', 'm4v'].includes(ext)
        ) {
          mediaFiles.push(f)
        } else if (ext === 'llc') {
          clipProjectFiles.push(f)
        } else if (ext === 'srt' || ext === 'json') {
          subtitleFiles.push(f)
        }
      }

      const mediaFile = mediaFiles[0]
      if (mediaFile) {
        loadFileAndRecord(mediaFile)
      }

      if (!externalTranscript && subtitleFiles.length > 0) {
        let transcriptFile: File | undefined

        if (mediaFile) {
          const base = mediaFile.name.replace(/\.[^.]+$/, '')
          transcriptFile = subtitleFiles.find(
            f => f.name === `${base}_transcript.srt` || f.name === `${base}_transcript.json`
          )
        }

        if (!transcriptFile) {
          transcriptFile = subtitleFiles[0]
        }

        if (transcriptFile) {
          handleSubtitleFile(transcriptFile)
        }
      }

      const clipProjectFile = clipProjectFiles[0]
      if (clipProjectFile) {
        loadClipFile(clipProjectFile)
      }
    },
    [loadFileAndRecord, handleSubtitleFile, externalTranscript, loadClipFile]
  )

  useHotkeys('c', () => addClipRef.current?.(), { enabled: open })
  useHotkeys('s', () => sliceClipRef.current?.(), { enabled: open && !!activeClipId })
  useHotkeys('meta+z, ctrl+z', () => undoClipRef.current?.(), { preventDefault: true, enabled: open })
  useHotkeys('meta+shift+z, ctrl+shift+z', () => redoClipRef.current?.(), { preventDefault: true, enabled: open })
  useHotkeys(
    'alt+f',
    () => {
      const next = !followActive
      setFollowActive(next)
      toast(next ? 'Follow Active Segment enabled' : 'Follow Active Segment disabled', {
        id: 'follow-active-toggle',
      })
    },
    { preventDefault: true, enabled: open }
  )

  const totalDurationSec = useMemo(() => {
    const last = tokens.at(-1)
    return last ? last.end_ms / 1000 : 0
  }, [tokens])

  const activeClip = useMemo(
    () => (activeClipId ? (clips.find(c => c.id === activeClipId) ?? null) : null),
    [clips, activeClipId]
  )

  const handleSetActiveClipBound = useCallback(
    (field: 'startSec' | 'endSec', sec: number) => {
      if (!activeClipId) return
      updateClipRef.current?.(activeClipId, { [field]: sec })
    },
    [activeClipId]
  )

  // --- Virtuoso follow-active scroll ---
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const [visibleRange, setVisibleRange] = useState({ startIndex: 0, endIndex: 0 })

  const activeSegIdx = useMemo(() => {
    if (activeSegId == null) return -1
    return filtered.findIndex(s => s.id === activeSegId)
  }, [activeSegId, filtered])

  const activeAboveView = activeSegIdx >= 0 && activeSegIdx < visibleRange.startIndex
  const activeBelowView = activeSegIdx >= 0 && activeSegIdx > visibleRange.endIndex
  const activeOutOfView = activeAboveView || activeBelowView

  const scrollToActive = useCallback(() => {
    if (activeSegIdx >= 0) {
      virtuosoRef.current?.scrollToIndex({ index: activeSegIdx, align: 'center', behavior: 'smooth' })
    }
  }, [activeSegIdx])

  useEffect(() => {
    if (!followActive || activeSegId == null) return
    const idx = filtered.findIndex(s => s.id === activeSegId)
    if (idx >= 0) {
      virtuosoRef.current?.scrollToIndex({ index: idx, align: 'center', behavior: 'smooth' })
    }
  }, [followActive, activeSegId, filtered])

  // --- Scroll lock when editor is open ---

  useEffect(() => {
    if (!open) return
    const html = document.documentElement
    const prevHtml = html.style.overflow
    html.style.overflow = 'hidden'
    return () => {
      html.style.overflow = prevHtml
    }
  }, [open])

  if (!open) return null

  return (
    <DropOverlay
      className='fixed inset-0 z-50 flex flex-col bg-bg'
      onFileDrop={handleDroppedFiles}
      description='Video, audio, SRT subtitles, JSON transcripts, or LosslessCut projects'
    >
      {/* Hidden file inputs for menubar actions */}
      <input
        ref={mediaInputRef}
        type='file'
        accept={ACCEPTED_MEDIA_FORMATS}
        className='hidden'
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) loadFileAndRecord(f)
          e.target.value = ''
        }}
      />
      <input
        ref={subtitleInputRef}
        type='file'
        accept='.srt,.json,text/srt,application/x-subrip,application/json'
        className='hidden'
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) handleSubtitleFile(f)
          e.target.value = ''
        }}
      />
      <input
        ref={clipsFileInputRef}
        type='file'
        accept='.llc,application/json'
        className='hidden'
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) loadClipFile(f)
          e.target.value = ''
        }}
      />

      <Dialog
        open={urlDialogOpen}
        onOpenChange={open => {
          setUrlDialogOpen(open)
          if (!open) setUrlInput('')
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <form
            className='contents'
            onSubmit={e => {
              e.preventDefault()
              if (urlInput.trim()) {
                loadUrlAndRecord(urlInput.trim())
                setUrlDialogOpen(false)
                setUrlInput('')
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>Load Media from URL</DialogTitle>
              <DialogDescription>
                Direct video URLs (.mp4 / .webm / .mov) require CORS headers on the remote server. Bilibili video URLs
                are supported via the LAPLACE Cap Helper userscript.
              </DialogDescription>
            </DialogHeader>
            <Input
              placeholder='https://domain.tld/video.mp4 or https://b23.tv/BV1CtQkBRE9w'
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              autoFocus
            />
            <DialogFooter>
              <Button type='submit' variant='solid' disabled={!urlInput.trim()}>
                Load
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={subtitleUrlDialogOpen}
        onOpenChange={open => {
          setSubtitleUrlDialogOpen(open)
          if (!open) setSubtitleUrlInput('')
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <form
            className='contents'
            onSubmit={e => {
              e.preventDefault()
              if (subtitleUrlInput.trim()) {
                handleSubtitleUrl(subtitleUrlInput.trim())
                setSubtitleUrlDialogOpen(false)
                setSubtitleUrlInput('')
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>Load Subtitle from URL</DialogTitle>
              <DialogDescription>
                Supports SRT and JSON subtitle formats. The remote server must have proper CORS headers configured.
              </DialogDescription>
            </DialogHeader>
            <Input
              placeholder='https://example.com/subtitles.srt'
              value={subtitleUrlInput}
              onChange={e => setSubtitleUrlInput(e.target.value)}
              autoFocus
            />
            <DialogFooter>
              <Button type='submit' variant='solid' disabled={!subtitleUrlInput.trim()}>
                Load
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={clipsUrlDialogOpen}
        onOpenChange={open => {
          setClipsUrlDialogOpen(open)
          if (!open) setClipsUrlInput('')
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <form
            className='contents'
            onSubmit={e => {
              e.preventDefault()
              if (clipsUrlInput.trim()) {
                loadClipUrl(clipsUrlInput.trim())
                setClipsUrlDialogOpen(false)
                setClipsUrlInput('')
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>Load Clips from URL</DialogTitle>
              <DialogDescription>
                Supports LosslessCut project files (.llc) and JSON. The remote server must have proper CORS headers
                configured.
              </DialogDescription>
            </DialogHeader>
            <Input
              placeholder='https://example.com/project.llc'
              value={clipsUrlInput}
              onChange={e => setClipsUrlInput(e.target.value)}
              autoFocus
            />
            <DialogFooter>
              <Button type='submit' variant='solid' disabled={!clipsUrlInput.trim()}>
                Load
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={biliSubtitleDialogOpen}
        onOpenChange={open => {
          if (biliSubtitleImporting) return
          setBiliSubtitleDialogOpen(open)
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Import Bilibili subtitles?</DialogTitle>
            <DialogDescription>
              {biliSubtitlesAvailable.length === 1
                ? 'Bilibili has a subtitle track for this video. Importing will replace any subtitles currently loaded.'
                : `Bilibili has ${nf.format(biliSubtitlesAvailable.length)} subtitle tracks for this video. Pick one to import.`}
            </DialogDescription>
          </DialogHeader>

          {biliSubtitlesAvailable.length === 1 ? (
            <p className='text-fg/80 text-sm'>{describeBilibiliSubtitle(biliSubtitlesAvailable[0])}</p>
          ) : (
            <RadioGroup
              value={biliSubtitleSelectedId ?? undefined}
              onValueChange={setBiliSubtitleSelectedId}
              className='gap-1'
            >
              {biliSubtitlesAvailable.map(s => (
                <label
                  key={s.id}
                  htmlFor={`bili-subtitle-${s.id}`}
                  className='flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-fg/5'
                >
                  <RadioGroupItem id={`bili-subtitle-${s.id}`} value={s.id} />
                  <span>{describeBilibiliSubtitle(s)}</span>
                </label>
              ))}
            </RadioGroup>
          )}

          <DialogFooter>
            <Button variant='ghost' onClick={() => setBiliSubtitleDialogOpen(false)} disabled={biliSubtitleImporting}>
              Skip
            </Button>
            <Button
              variant='solid'
              tint='accent'
              onClick={() => {
                void handleConfirmBiliSubtitleImport()
              }}
              disabled={biliSubtitleImporting || !biliSubtitleSelectedId}
            >
              {biliSubtitleImporting ? 'Importing…' : 'Import'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={demoPromptOpen} onOpenChange={open => !open && dismissDemo()}>
        <DialogContent className='sm:max-w-md' showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Welcome to LAPLACE Cap Media Editor</DialogTitle>
            <DialogDescription>
              Want to explore the editor with a sample project? This will load a demo video, subtitles, and clip
              markers. You can always reload the demo later from File &gt; Load Demo Project.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant='ghost' onClick={dismissDemo}>
              Skip
            </Button>
            <Button
              variant='solid'
              onClick={() => {
                dismissDemo()
                loadDemoProject()
              }}
            >
              Load Demo Project
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={clearRecentsConfirmOpen} onOpenChange={setClearRecentsConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear recently opened items?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes every URL and local-file entry from the Open Recent menu. The currently loaded media stays
              open. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant='ghost'>Cancel</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant='solid' tint='rose' onClick={confirmClearRecents}>
                Clear
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!pendingClipImport} onOpenChange={open => !open && cancelClipImport()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import clips into existing project?</AlertDialogTitle>
            <AlertDialogDescription className='space-y-2'>
              {pendingClipImport && (
                <>
                  <span className='block'>{describePendingClipImport(pendingClipImport)}</span>
                  <span
                    className='block truncate whitespace-break-spaces font-mono text-xs'
                    title={pendingClipImport.sourceName}
                  >
                    {pendingClipImport.sourceName}
                  </span>
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant='ghost'>Cancel</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant='outline' tint='rose' onClick={confirmReplaceClipImport}>
                Replace Existing
              </Button>
            </AlertDialogAction>
            <AlertDialogAction asChild>
              <Button
                variant='solid'
                tint='accent'
                onClick={confirmAddClipImport}
                disabled={!pendingClipImport?.newSegments.length}
              >
                Add{pendingClipImport ? ` (${nf.format(pendingClipImport.newSegments.length)} new)` : ''}
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Header */}
      <header className='flex shrink-0 items-center gap-2 border-fg/10 border-b px-3'>
        <h1 className='font-logo font-semibold text-xl tracking-tight'>LAPLACE Cap</h1>
        <Menubar className='border-none'>
          <MenubarMenu>
            <MenubarTrigger>File</MenubarTrigger>
            <MenubarContent>
              <MenubarItem
                onClick={() => {
                  void pickLocalMedia()
                }}
              >
                Load Local Media…
              </MenubarItem>
              <MenubarItem onClick={() => setUrlDialogOpen(true)}>Load Media from URL…</MenubarItem>
              <MenubarSub>
                <MenubarSubTrigger disabled={recents.length === 0}>Open Recent…</MenubarSubTrigger>
                <MenubarSubContent className='max-w-lg'>
                  {recents.map(item => (
                    <MenubarItem
                      key={item.id}
                      onClick={() => {
                        void openRecentItem(item)
                      }}
                    >
                      <span className='truncate'>{item.label}</span>
                    </MenubarItem>
                  ))}
                  {recents.length > 0 && <MenubarSeparator />}
                  <MenubarItem
                    tint='rose'
                    disabled={recents.length === 0}
                    onClick={() => setClearRecentsConfirmOpen(true)}
                  >
                    Clear Recently Opened…
                  </MenubarItem>
                </MenubarSubContent>
              </MenubarSub>
              {mediaUrl &&
                (isBili ? (
                  // The Bilibili page URL isn't a directly downloadable
                  // stream, so the menu item would 404 / show an HTML page
                  // dump. Surface the limitation rather than hiding it.
                  <MenubarItem disabled>Download Media (not available for Bilibili)</MenubarItem>
                ) : (
                  <MenubarItem asChild>
                    <a href={mediaUrl} download={filename} target='_blank' rel='noopener'>
                      Download Media
                    </a>
                  </MenubarItem>
                ))}
              <MenubarItem onClick={clearFile} disabled={!hasOverride}>
                Unload Media
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onClick={loadDemoProject}>Load Demo Project</MenubarItem>
              <MenubarSeparator />
              <MenubarItem onClick={() => onOpenChange(false)}>Close Editor</MenubarItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>View</MenubarTrigger>
            <MenubarContent>
              <MenubarCheckboxItem checked={followActive} onCheckedChange={setFollowActive}>
                Follow Active Segment
                <MenubarShortcut>⌥F</MenubarShortcut>
              </MenubarCheckboxItem>
              <MenubarCheckboxItem
                checked={showSpeakerPerChunk}
                onCheckedChange={setShowSpeakerPerChunk}
                disabled={!transcript}
              >
                Always Show Speaker Labels
              </MenubarCheckboxItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>Subtitles</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onClick={() => subtitleInputRef.current?.click()}>Load Local Subtitle…</MenubarItem>
              <MenubarItem onClick={() => setSubtitleUrlDialogOpen(true)}>Load Subtitle from URL…</MenubarItem>
              <MenubarItem
                onClick={() => {
                  void handleOpenBiliSubtitleDialog()
                }}
                disabled={!isBili || !bridgePlayerReady}
              >
                Import from Bilibili…
              </MenubarItem>
              <MenubarItem
                onClick={() => {
                  clearSubtitle()
                }}
                disabled={!internalTranscript}
              >
                Unload Subtitles
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem disabled={tokens.length === 0} onClick={handleDownloadSRT}>
                Export SRT
              </MenubarItem>
              <MenubarItem disabled={tokens.length === 0} onClick={handleDownloadTXT}>
                Export TXT
              </MenubarItem>
              <MenubarItem disabled={tokens.length === 0} onClick={handleDownloadLLM}>
                Export TXT for LLM
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>Clips</MenubarTrigger>
            <MenubarContent>
              <MenubarItem disabled={!sourceKey} onClick={() => clipsFileInputRef.current?.click()}>
                Load Local Clips…
              </MenubarItem>
              <MenubarItem disabled={!sourceKey} onClick={() => setClipsUrlDialogOpen(true)}>
                Load Clips from URL…
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem
                disabled={isExportingClips || !clipSource || clips.length === 0}
                onClick={() => exportAllClipsRef.current?.()}
              >
                {isBili
                  ? 'Export All Clips (not available for Bilibili)'
                  : `Export All Clips${clips.length > 0 ? ` (${clips.length})` : ''}`}
              </MenubarItem>
              <MenubarItem disabled={clips.length === 0} onClick={() => exportClipsProjectRef.current?.()}>
                Export as LosslessCut Project
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onClick={() => setClipsSettingsOpen(true)}>Clips Settings…</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>

        <div className='flex-1' />

        <Button variant='ghost' size='icon-sm' onClick={() => onOpenChange(false)} aria-label='Close editor'>
          <IconX />
        </Button>
      </header>

      <ResizableGroup defaultLayout={defaultLayout} onLayoutChanged={onLayoutChanged}>
        {/* Left: Media + Toolbar */}
        <ResizablePanel id='media' defaultSize='55%' minSize='20%' className='overflow-y-auto p-3'>
          {resolvedUrl ? (
            isBili && biliSrc ? (
              // Bilibili source: render the official iframe player. The
              // helper userscript inside that iframe drives playback through
              // `useBiliBridge` (the active `player` in scope). The iframe
              // is `key`'d on its src so re-loading a different video forces
              // a fresh handshake.
              <div className='size-full overflow-hidden rounded-md bg-black'>
                <iframe
                  ref={handleRef}
                  title='Bilibili Player'
                  src={biliSrc}
                  key={biliSrc}
                  className='size-full'
                  allow='autoplay; fullscreen; encrypted-media'
                  allowFullScreen
                  referrerPolicy='no-referrer'
                />
              </div>
            ) : (
              <>
                {/* biome-ignore lint/a11y/useMediaCaption: captions are handled externally */}
                <video
                  ref={handleRef}
                  src={resolvedUrl}
                  preload='metadata'
                  playsInline
                  className={player.hasVideo ? 'size-full self-center rounded-md object-contain' : 'hidden'}
                  onClick={player.togglePlay}
                />
              </>
            )
          ) : (
            <div className='flex size-full items-center justify-center'>
              <p className='text-center text-fg/30 text-sm'>
                Drag media files onto the editor
                <br />
                or use File &gt; Load Media… (local file or Bilibili URL)
              </p>
            </div>
          )}
        </ResizablePanel>

        <ResizableSeparator />

        {/* Middle: Search + Transcript */}
        <ResizablePanel id='transcript' defaultSize='25%' minSize='15%' className='flex flex-col overflow-hidden'>
          {/* Search */}
          {segments.length > 0 && (
            <div className='shrink-0 border-fg/10 border-b p-3'>
              <InputGroup>
                <InputGroupAddon>
                  <IconSearch />
                </InputGroupAddon>
                <InputGroupInput
                  placeholder={hasSpeakers ? 'Search text or speaker:name…' : 'Search transcript…'}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
                {isFiltering && (
                  <InputGroupAddon align='inline-end'>
                    <InputGroupText>
                      {filtered.length}/{segments.length}
                    </InputGroupText>
                  </InputGroupAddon>
                )}

                {searchQuery && (
                  <InputGroupAddon align='inline-end'>
                    <InputGroupButton size='icon-xs' onClick={() => setSearchQuery('')} aria-label='Clear search'>
                      <IconX />
                    </InputGroupButton>
                  </InputGroupAddon>
                )}
              </InputGroup>
            </div>
          )}

          {/* Transcript segments */}
          <div className='relative flex min-h-0 flex-1 flex-col'>
            {segments.length > 0 ? (
              isFiltering && filtered.length === 0 ? (
                <p className='py-8 text-center text-fg/40 text-sm'>No matching segments found.</p>
              ) : (
                <>
                  <Virtuoso
                    ref={virtuosoRef}
                    className='flex-1'
                    totalCount={filtered.length}
                    computeItemKey={idx => filtered[idx].id}
                    rangeChanged={setVisibleRange}
                    overscan={30}
                    itemContent={idx => {
                      const seg = filtered[idx]
                      const showLabel =
                        hasSpeakers &&
                        seg.speaker != null &&
                        (showSpeakerPerChunk || idx === 0 || filtered[idx - 1].speaker !== seg.speaker)
                      const segEndMs = tokens?.[seg.tokenEndIdx - 1]?.end_ms ?? seg.startMs
                      const isClipCovered = activeClip
                        ? seg.startMs < activeClip.endSec * 1000 && segEndMs > activeClip.startSec * 1000
                        : false
                      const isActive = activeSegId === seg.id
                      // `currentTimeMs` ticks at RAF rate, so passing it to every
                      // visible row would defeat `SegmentRow`'s `memo` shallow
                      // comparison and re-render the entire visible viewport on
                      // every frame. Only the *active* row needs the live value
                      // (for karaoke highlighting); everyone else gets a stable
                      // `null` and stays memo'd until their other props change.
                      return (
                        <SegmentRow
                          seg={seg}
                          showLabel={showLabel}
                          displayName={seg.speaker ? getDisplayName(seg.speaker) : ''}
                          highlights={highlights}
                          isActive={isActive}
                          isClipCovered={isClipCovered}
                          allTokens={tokens}
                          currentTimeMs={isActive && resolvedUrl ? player.currentTime * 1000 : null}
                          onRename={handleRenameSpeaker}
                          onSeek={resolvedUrl ? seekTo : undefined}
                          onSetActiveClipBound={activeClipId ? handleSetActiveClipBound : undefined}
                        />
                      )
                    }}
                  />
                  {activeOutOfView && (
                    <Button
                      onClick={scrollToActive}
                      size='icon-sm'
                      variant='outline'
                      className='absolute right-3 bottom-3'
                      title='Scroll to active segment'
                    >
                      {activeAboveView ? <IconArrowUp /> : <IconArrowDown />}
                    </Button>
                  )}
                </>
              )
            ) : transcript ? (
              <div className='flex-1 overflow-y-auto'>
                <p className='whitespace-pre-wrap text-sm leading-relaxed'>{transcript.text}</p>
              </div>
            ) : (
              <div className='flex flex-1 items-center justify-center p-3'>
                <p className='text-center text-fg/30 text-sm'>
                  Drag subtitle files onto the editor
                  <br />
                  or use the Subtitles menu
                </p>
              </div>
            )}
          </div>
        </ResizablePanel>

        <ResizableSeparator withHandle />

        {/* Right: Clips Manager */}
        <ResizablePanel id='clips' defaultSize='20%' minSize='15%' className='flex flex-col overflow-hidden'>
          <ClipsManager
            clips={clips}
            sourceKey={sourceKey}
            clipSource={clipSource}
            player={player}
            totalDurationSec={totalDurationSec}
            mediaFileName={filename}
            baseName={baseName}
            tokens={tokens}
            exportRef={exportAllClipsRef}
            exportClipsProjectRef={exportClipsProjectRef}
            onExportingChange={setIsExportingClips}
            activeClipId={activeClipId}
            onActiveClipChange={setActiveClipId}
            addClipRef={addClipRef}
            sliceClipRef={sliceClipRef}
            updateClipRef={updateClipRef}
            undoRef={undoClipRef}
            redoRef={redoClipRef}
            clipsSettingsOpen={clipsSettingsOpen}
            onClipsSettingsOpenChange={setClipsSettingsOpen}
          />
        </ResizablePanel>
      </ResizableGroup>

      {resolvedUrl && (
        <div className='border-fg/10 border-t px-3 pb-2'>
          <MediaControls
            player={player}
            src={resolvedUrl}
            mediaFile={overrideFile ?? localMediaFile}
            sourceKey={sourceKey}
            clips={clips}
            activeClipId={activeClipId}
            onActiveClipChange={setActiveClipId}
            onSetClipBound={(field: 'startSec' | 'endSec') => {
              if (!activeClipId || !resolvedUrl) return
              updateClipRef.current?.(activeClipId, { [field]: player.currentTime })
            }}
            onSliceClip={() => sliceClipRef.current?.()}
            frameSteppingDisabledReason={
              isBili
                ? 'Frame stepping is not available for Bilibili sources — load a local file or non-Bilibili URL to enable.'
                : null
            }
            // Bilibili page URLs aren't fetchable as audio bytes, so the
            // waveform-peaks layer can't be computed. The progress bar
            // itself (background, playhead, clip overlays) still renders.
            peaksDisabled={isBili}
          />
        </div>
      )}

      {/* Status bar */}
      <footer className='flex shrink-0 items-center gap-4 border-fg/10 border-t px-4 py-1 text-fg/50 text-xs'>
        <span>
          Media:{' '}
          {hasOverride
            ? (overrideFile?.name ?? 'Remote URL')
            : mediaBlobUrl
              ? (localMediaFile?.name ?? 'Local file')
              : mediaUrl
                ? `Remote — ${filename}`
                : 'None'}
        </span>
        {isBili && <BiliBridgeStatus bridge={biliBridge} />}
        <span>
          Subtitles:{' '}
          {externalTranscript
            ? `Soniox (${nf.format(tokens.length)} tokens)`
            : internalTranscript
              ? subtitleSourceName?.endsWith('.json')
                ? `JSON — ${subtitleSourceName} (${nf.format(tokens.length)} tokens)`
                : `SRT — ${subtitleSourceName} (${nf.format(tokens.length)} cues)`
              : 'None'}
        </span>
        {player.detectedFps !== null && (
          <span>
            Framerate: {player.detectedFps} fps
            {player.rawFps !== null && player.rawFps !== player.detectedFps && <> (raw: {player.rawFps})</>}
          </span>
        )}
        {clips.length > 0 && (
          <span>
            Clips: {nf.format(clips.length)} — Total:{' '}
            <Timestamp seconds={clips.reduce((sum, c) => sum + (c.endSec - c.startSec), 0)} />
          </span>
        )}
      </footer>
    </DropOverlay>
  )
}

/**
 * Footer status pill for the LAPLACE Cap Helper bridge. Mirrors the same
 * color scheme as the `/bili-probe` page so users see consistent feedback.
 */
function BiliBridgeStatus({ bridge }: { bridge: ReturnType<typeof useBiliBridge> }) {
  const dot = (() => {
    switch (bridge.bridgeStatus) {
      case 'detected':
        return bridge.playerReady ? 'bg-emerald-500' : 'bg-amber-500'
      case 'pinging':
        return 'bg-blue-500 animate-pulse'
      case 'missing':
        return 'bg-rose-500'
      default:
        return 'bg-fg/30'
    }
  })()
  const label = (() => {
    switch (bridge.bridgeStatus) {
      case 'idle':
        return 'Helper: idle'
      case 'pinging':
        return 'Helper: pinging…'
      case 'detected':
        return `Helper v${bridge.helperVersion ?? '?'}${bridge.playerReady ? ' · ready' : ' · waiting'}`
      case 'missing':
        return 'Helper: not detected'
    }
  })()
  return (
    <span className='flex items-center gap-1.5'>
      <span className={`size-2 rounded-full ${dot}`} aria-hidden />
      <span>{label}</span>
    </span>
  )
}
