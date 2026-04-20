import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { buildBilibiliPlayerSrc, extractBilibiliIds } from '@/lib/bilibili'

import { useBiliBridge } from '@/hooks/useBiliBridge'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export const Route = createFileRoute('/bili-probe')({
  component: BiliProbe,
})

// Probe page for reverse-engineering whether the Bilibili VOD player iframe
// (`player.bilibili.com/player.html`) honours any postMessage protocol the way
// the live player does. Pure experimentation — not wired into the editor.
//
// Two coexisting test surfaces:
//   1. Raw format buttons (A/B/C/D) — fire arbitrary payloads at the iframe
//      to confirm the *native* player ignores postMessage. Kept for posterity.
//   2. Helper Bridge — driven by `useBiliBridge`, which speaks the
//      `ns: 'laplace-cap'` protocol implemented by the LAPLACE Cap Helper
//      userscript (see `helper/src/main.ts`). Detects whether the script is
//      installed and exercises the real control surface.

const HELPER_INSTALL_URL = '/laplace-cap-helper.user.js'

type LogEntry = {
  id: number
  ts: number
  direction: 'in' | 'out'
  origin: string
  dataKind: 'string' | 'object' | 'other'
  raw: unknown
  pretty: string
  note?: string
}

function describeData(data: unknown): { kind: 'string' | 'object' | 'other'; pretty: string } {
  if (typeof data === 'string') {
    // Live-player protocol: "setPlayer-<json>" / "playerOperation-<json>"
    const dashIdx = data.indexOf('-')
    if (dashIdx > 0 && dashIdx < 32) {
      const head = data.slice(0, dashIdx)
      const tail = data.slice(dashIdx + 1)
      try {
        const parsed = JSON.parse(tail)
        return { kind: 'string', pretty: `${head}-\n${JSON.stringify(parsed, null, 2)}` }
      } catch {
        // not JSON — fall through
      }
    }
    return { kind: 'string', pretty: data }
  }
  if (data && typeof data === 'object') {
    try {
      return { kind: 'object', pretty: JSON.stringify(data, null, 2) }
    } catch {
      return { kind: 'object', pretty: String(data) }
    }
  }
  return { kind: 'other', pretty: String(data) }
}

// All the format hypotheses we want to fire at the player. Each produces a
// payload that gets passed verbatim to `iframe.contentWindow.postMessage`.
type Cmd = {
  id: string
  label: string
  group: string
  build: (arg?: number) => unknown
  takesArg?: 'seconds' | 'volume'
}

const COMMANDS: Cmd[] = [
  // -- Format A: live-player string protocol "setPlayer-<json>"
  {
    id: 'A-play',
    group: 'A · setPlayer-<json> (live-player style)',
    label: 'play (true)',
    build: () => `setPlayer-${JSON.stringify({ type: 'play', value: true })}`,
  },
  {
    id: 'A-pause',
    group: 'A · setPlayer-<json> (live-player style)',
    label: 'pause (false)',
    build: () => `setPlayer-${JSON.stringify({ type: 'play', value: false })}`,
  },
  {
    id: 'A-seek',
    group: 'A · setPlayer-<json> (live-player style)',
    label: 'seek N s',
    takesArg: 'seconds',
    build: arg => `setPlayer-${JSON.stringify({ type: 'seek', value: arg ?? 0 })}`,
  },
  {
    id: 'A-vol',
    group: 'A · setPlayer-<json> (live-player style)',
    label: 'changeVolume N',
    takesArg: 'volume',
    build: arg => `setPlayer-${JSON.stringify({ type: 'changeVolume', value: { volume: arg ?? 0 } })}`,
  },

  // -- Format B: plain JSON object {type, value}
  { id: 'B-play', group: 'B · plain object {type,value}', label: 'play', build: () => ({ type: 'play', value: true }) },
  {
    id: 'B-pause',
    group: 'B · plain object {type,value}',
    label: 'pause',
    build: () => ({ type: 'play', value: false }),
  },
  {
    id: 'B-seek',
    group: 'B · plain object {type,value}',
    label: 'seek N s',
    takesArg: 'seconds',
    build: arg => ({ type: 'seek', value: arg ?? 0 }),
  },

  // -- Format C: player.js spec (Embedly / Vimeo-ish convention)
  { id: 'C-play', group: 'C · player.js spec', label: 'play', build: () => ({ context: 'player.js', method: 'play' }) },
  {
    id: 'C-pause',
    group: 'C · player.js spec',
    label: 'pause',
    build: () => ({ context: 'player.js', method: 'pause' }),
  },
  {
    id: 'C-seek',
    group: 'C · player.js spec',
    label: 'setCurrentTime N',
    takesArg: 'seconds',
    build: arg => ({ context: 'player.js', method: 'setCurrentTime', value: arg ?? 0 }),
  },
  {
    id: 'C-getTime',
    group: 'C · player.js spec',
    label: 'getCurrentTime',
    build: () => ({ context: 'player.js', method: 'getCurrentTime' }),
  },
  {
    id: 'C-getDur',
    group: 'C · player.js spec',
    label: 'getDuration',
    build: () => ({ context: 'player.js', method: 'getDuration' }),
  },
  {
    id: 'C-listen-time',
    group: 'C · player.js spec',
    label: 'addEventListener timeupdate',
    build: () => ({ context: 'player.js', method: 'addEventListener', value: 'timeupdate' }),
  },
  {
    id: 'C-listen-play',
    group: 'C · player.js spec',
    label: 'addEventListener play',
    build: () => ({ context: 'player.js', method: 'addEventListener', value: 'play' }),
  },
  {
    id: 'C-listen-pause',
    group: 'C · player.js spec',
    label: 'addEventListener pause',
    build: () => ({ context: 'player.js', method: 'addEventListener', value: 'pause' }),
  },
  {
    id: 'C-listen-ready',
    group: 'C · player.js spec',
    label: 'addEventListener ready',
    build: () => ({ context: 'player.js', method: 'addEventListener', value: 'ready' }),
  },

  // -- Format D: bare strings & misc
  { id: 'D-play-str', group: 'D · misc / bare', label: '"play"', build: () => 'play' },
  { id: 'D-pause-str', group: 'D · misc / bare', label: '"pause"', build: () => 'pause' },
  {
    id: 'D-handshake',
    group: 'D · misc / bare',
    label: 'YouTube-ish handshake',
    build: () => ({ event: 'listening', id: 1, channel: 'widget' }),
  },
  { id: 'D-bili-cmd', group: 'D · misc / bare', label: 'bili-style {cmd,...}', build: () => ({ cmd: 'play' }) },
]

function BridgeStatusBadge({
  status,
  version,
  ready,
}: {
  status: 'idle' | 'pinging' | 'detected' | 'missing'
  version: string | null
  ready: boolean
}) {
  const dotClass = (() => {
    switch (status) {
      case 'detected':
        return ready ? 'bg-emerald-500' : 'bg-amber-500'
      case 'pinging':
        return 'bg-blue-400 animate-pulse'
      case 'missing':
        return 'bg-rose-500'
      default:
        return 'bg-fg/30'
    }
  })()
  const label = (() => {
    switch (status) {
      case 'idle':
        return 'Idle'
      case 'pinging':
        return 'Pinging…'
      case 'detected':
        return `Helper v${version ?? '?'}${ready ? ' · player ready' : ' · waiting for player'}`
      case 'missing':
        return 'Helper not detected'
    }
  })()
  return (
    <span className='flex items-center gap-1.5 text-xs'>
      <span className={`size-2 rounded-full ${dotClass}`} aria-hidden />
      <span className='text-fg/70'>{label}</span>
    </span>
  )
}

function BiliProbe() {
  const [urlInput, setUrlInput] = useState('https://www.bilibili.com/video/BV1y2deBLEWR')
  const [page, setPage] = useState(1)
  const [startSec, setStartSec] = useState(0)
  const [autoplay, setAutoplay] = useState(false)
  const [muted, setMuted] = useState(true)
  const [danmaku, setDanmaku] = useState(false)
  const [asWide, setAsWide] = useState(true)
  const [highQuality, setHighQuality] = useState(true)

  const [mountedSrc, setMountedSrc] = useState<string | null>(null)
  const [argSec, setArgSec] = useState(30)
  const [argVol, setArgVol] = useState(50)
  const [customPayload, setCustomPayload] = useState('setPlayer-{"type":"play","value":true}')
  const [customAsString, setCustomAsString] = useState(true)
  const [filterBili, setFilterBili] = useState(false)

  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const [log, setLog] = useState<LogEntry[]>([])
  const logIdRef = useRef(0)

  // --- Helper Bridge ---
  // The hook owns the iframe ref + ping handshake + currentTime polling.
  // We keep our own `iframeRef` alongside (via a callback ref below) so the
  // raw format-A/B/C/D buttons can still send arbitrary postMessages for
  // protocol-archaeology purposes.
  const bridge = useBiliBridge(!!mountedSrc)

  const { bvid, aid } = useMemo(() => extractBilibiliIds(urlInput), [urlInput])

  const previewSrc = useMemo(
    () =>
      buildBilibiliPlayerSrc({
        bvid,
        aid,
        page,
        startSec,
        autoplay,
        muted,
        danmaku,
        asWide,
        highQuality,
      }),
    [bvid, aid, page, startSec, autoplay, muted, danmaku, asWide, highQuality]
  )

  const appendLog = useCallback((entry: Omit<LogEntry, 'id' | 'ts'>) => {
    setLog(prev => {
      const next: LogEntry = { ...entry, id: ++logIdRef.current, ts: Date.now() }
      const merged = [next, ...prev]
      return merged.length > 500 ? merged.slice(0, 500) : merged
    })
  }, [])

  // Capture every postMessage event the parent receives — this drives the
  // human-readable log on the right side. The hook already handles the
  // protocol state machine separately; this listener is purely diagnostic.
  // We don't restrict by origin so unexpected sub-origins still show up.
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      // Skip messages we sent to ourselves accidentally (e.g. dev tooling).
      if (e.source === window) return
      const { kind, pretty } = describeData(e.data)
      appendLog({ direction: 'in', origin: e.origin || '(no origin)', dataKind: kind, raw: e.data, pretty })
    }
    window.addEventListener('message', handler)
    return () => window.removeEventListener('message', handler)
  }, [appendLog])

  const mount = useCallback(() => {
    if (!previewSrc) return
    setMountedSrc(previewSrc)
    setLog([])
    logIdRef.current = 0
  }, [previewSrc])

  const send = useCallback(
    (payload: unknown, note?: string) => {
      const win = iframeRef.current?.contentWindow
      if (!win) {
        appendLog({
          direction: 'out',
          origin: '(no iframe)',
          dataKind: 'other',
          raw: payload,
          pretty: '— iframe not mounted —',
          note,
        })
        return
      }
      try {
        // targetOrigin '*' so the player at player.bilibili.com always receives.
        win.postMessage(payload, '*')
        const { kind, pretty } = describeData(payload)
        appendLog({
          direction: 'out',
          origin: 'https://player.bilibili.com',
          dataKind: kind,
          raw: payload,
          pretty,
          note,
        })
      } catch (err) {
        appendLog({
          direction: 'out',
          origin: '(error)',
          dataKind: 'other',
          raw: payload,
          pretty: `postMessage threw: ${err instanceof Error ? err.message : String(err)}`,
          note,
        })
      }
    },
    [appendLog]
  )

  // --- Helper Bridge actions ---
  // All bridge commands go through the hook's `MediaPlayerHandle` API — the
  // hook handles request id correlation, timeouts, and reply parsing. Inbound
  // bridge messages still land in the diagnostic log via the global listener
  // above; outbound bridge calls are visible only via the eventual reply.
  const bridgeRing = useCallback(
    (note: string) =>
      appendLog({
        direction: 'out',
        origin: 'https://player.bilibili.com',
        dataKind: 'object',
        raw: { note },
        pretty: `(via useBiliBridge) ${note}`,
        note: `bridge · ${note}`,
      }),
    [appendLog]
  )

  const sendCommand = useCallback(
    (cmd: Cmd) => {
      const arg = cmd.takesArg === 'seconds' ? argSec : cmd.takesArg === 'volume' ? argVol : undefined
      send(cmd.build(arg), `${cmd.group} · ${cmd.label}`)
    },
    [send, argSec, argVol]
  )

  const sendCustom = useCallback(() => {
    const text = customPayload.trim()
    if (!text) return
    if (customAsString) {
      send(text, 'custom · raw string')
      return
    }
    try {
      const parsed = JSON.parse(text)
      send(parsed, 'custom · parsed JSON')
    } catch (err) {
      appendLog({
        direction: 'out',
        origin: '(parse error)',
        dataKind: 'other',
        raw: text,
        pretty: `JSON parse failed: ${err instanceof Error ? err.message : String(err)}\n— sending as raw string instead —`,
      })
      send(text, 'custom · raw string (parse fallback)')
    }
  }, [send, customPayload, customAsString, appendLog])

  const grouped = useMemo(() => {
    const m = new Map<string, Cmd[]>()
    for (const c of COMMANDS) {
      const arr = m.get(c.group) ?? []
      arr.push(c)
      m.set(c.group, arr)
    }
    return Array.from(m.entries())
  }, [])

  const visibleLog = useMemo(
    () => (filterBili ? log.filter(e => e.origin.includes('bilibili')) : log),
    [log, filterBili]
  )

  return (
    <div className='flex h-dvh flex-col bg-bg text-fg'>
      <header className='shrink-0 border-fg/10 border-b px-4 py-3'>
        <h1 className='font-semibold text-lg'>Bilibili player postMessage probe</h1>
        <p className='text-fg/60 text-xs'>
          Mount the VOD iframe, fire commands in every format hypothesis, watch the log for any reply.
        </p>
      </header>

      <div className='grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden p-3 lg:grid-cols-[1fr_1fr]'>
        {/* LEFT: iframe + source config */}
        <section className='flex min-h-0 flex-col gap-3 overflow-y-auto'>
          <div className='shrink-0 space-y-2 rounded-md border border-fg/10 p-3'>
            <Label htmlFor='bili-url' className='text-xs'>
              Bilibili URL or BV/AV id
            </Label>
            <Input
              id='bili-url'
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              placeholder='https://www.bilibili.com/video/BV1y2deBLEWR'
            />
            <div className='flex flex-wrap items-end gap-3'>
              <div className='flex flex-col gap-1'>
                <Label className='text-xs' htmlFor='p'>
                  page (p)
                </Label>
                <Input
                  id='p'
                  type='number'
                  min={1}
                  className='w-20'
                  value={page}
                  onChange={e => setPage(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
              <div className='flex flex-col gap-1'>
                <Label className='text-xs' htmlFor='t'>
                  start t (s)
                </Label>
                <Input
                  id='t'
                  type='number'
                  min={0}
                  className='w-24'
                  value={startSec}
                  onChange={e => setStartSec(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
              <label className='flex items-center gap-1.5 text-xs'>
                <input type='checkbox' checked={autoplay} onChange={e => setAutoplay(e.target.checked)} /> autoplay
              </label>
              <label className='flex items-center gap-1.5 text-xs'>
                <input type='checkbox' checked={muted} onChange={e => setMuted(e.target.checked)} /> muted
              </label>
              <label className='flex items-center gap-1.5 text-xs'>
                <input type='checkbox' checked={danmaku} onChange={e => setDanmaku(e.target.checked)} /> danmaku
              </label>
              <label className='flex items-center gap-1.5 text-xs'>
                <input type='checkbox' checked={asWide} onChange={e => setAsWide(e.target.checked)} /> as_wide
              </label>
              <label className='flex items-center gap-1.5 text-xs'>
                <input type='checkbox' checked={highQuality} onChange={e => setHighQuality(e.target.checked)} />{' '}
                high_quality
              </label>
            </div>
            <div className='flex items-center gap-2 text-fg/60 text-xs'>
              <span>resolved id:</span>
              <code className='rounded bg-fg/5 px-1.5 py-0.5'>{bvid ?? aid ?? '— none —'}</code>
            </div>
            <div className='break-all text-fg/60 text-xs'>
              <span>src: </span>
              <code className='rounded bg-fg/5 px-1.5 py-0.5'>{previewSrc ?? '— invalid input —'}</code>
            </div>
            <div className='flex items-center gap-2 pt-1'>
              <Button onClick={mount} disabled={!previewSrc} variant='solid' tint='accent' size='sm'>
                {mountedSrc ? 'Re-mount iframe' : 'Mount iframe'}
              </Button>
              {mountedSrc && (
                <Button onClick={() => setMountedSrc(null)} variant='outline' size='sm'>
                  Unmount
                </Button>
              )}
            </div>
          </div>

          <div className='aspect-video w-full shrink-0 overflow-hidden rounded-md border border-fg/10 bg-black'>
            {mountedSrc ? (
              <iframe
                ref={el => {
                  // Hand the element to both the bridge hook (for handshake +
                  // command channel) and our local ref (for the legacy
                  // format-button raw postMessages).
                  bridge.handleRef(el)
                  iframeRef.current = el
                }}
                title='Bilibili player'
                src={mountedSrc}
                key={mountedSrc}
                className='h-full w-full'
                allow='autoplay; fullscreen; encrypted-media'
                allowFullScreen
                referrerPolicy='no-referrer'
              />
            ) : (
              <div className='flex h-full items-center justify-center text-fg/40 text-xs'>Iframe not mounted</div>
            )}
          </div>

          {/* Helper Bridge — speaks the userscript protocol via `useBiliBridge`.
              Lives at the top of the command panel because it is the *real*
              control surface; the format buttons below are kept only as
              proof-of-no-native-support evidence. */}
          <div className='shrink-0 space-y-2 rounded-md border border-fg/10 p-3'>
            <div className='flex items-center justify-between gap-2'>
              <h3 className='font-semibold text-sm'>Helper Bridge</h3>
              <BridgeStatusBadge
                status={bridge.bridgeStatus}
                version={bridge.helperVersion}
                ready={bridge.playerReady}
              />
            </div>

            {bridge.bridgeStatus === 'missing' && (
              <div className='rounded-sm bg-amber-500/10 p-2 text-amber-700 text-xs'>
                <div className='font-medium'>LAPLACE Cap Helper not detected.</div>
                <div className='mt-0.5 text-amber-700/80'>
                  Install the helper userscript once to enable two-way control of the Bilibili player.
                </div>
                <div className='mt-1.5 flex gap-1.5'>
                  <Button asChild size='sm' variant='solid' tint='accent'>
                    <a href={HELPER_INSTALL_URL} target='_blank' rel='noopener noreferrer'>
                      Install helper userscript →
                    </a>
                  </Button>
                </div>
              </div>
            )}

            <div className='flex flex-wrap gap-1.5'>
              <Button
                onClick={() => {
                  bridgeRing('play')
                  bridge.togglePlay()
                }}
                disabled={!bridge.playerReady || bridge.playing}
                size='sm'
                variant='solid'
                tint='accent'
              >
                Play
              </Button>
              <Button
                onClick={() => {
                  bridgeRing('pause')
                  bridge.togglePlay()
                }}
                disabled={!bridge.playerReady || !bridge.playing}
                size='sm'
                variant='outline'
              >
                Pause
              </Button>
              <Button
                onClick={() => {
                  bridgeRing(`seek(${argSec})`)
                  bridge.seekTo(argSec)
                }}
                disabled={!bridge.playerReady}
                size='sm'
                variant='outline'
              >
                Seek to {argSec}s
              </Button>
              <Button
                onClick={() => {
                  bridgeRing(`+${argSec}s`)
                  bridge.seekBySeconds(argSec)
                }}
                disabled={!bridge.playerReady}
                size='sm'
                variant='outline'
              >
                +{argSec}s
              </Button>
            </div>

            {bridge.bridgeStatus === 'detected' && (
              <div className='space-y-0.5 text-fg/60 text-xs'>
                <div>
                  currentTime = <code className='rounded bg-fg/5 px-1.5 py-0.5'>{bridge.currentTime.toFixed(2)}s</code>
                </div>
                <div>
                  duration = <code className='rounded bg-fg/5 px-1.5 py-0.5'>{bridge.duration.toFixed(2)}s</code>
                </div>
                <div>
                  playing = <code className='rounded bg-fg/5 px-1.5 py-0.5'>{String(bridge.playing)}</code>
                </div>
              </div>
            )}
          </div>

          <div className='shrink-0 space-y-3 rounded-md border border-fg/10 p-3'>
            <div className='flex items-end gap-3'>
              <div className='flex flex-col gap-1'>
                <Label className='text-xs' htmlFor='argSec'>
                  Seek arg (s)
                </Label>
                <Input
                  id='argSec'
                  type='number'
                  min={0}
                  className='w-24'
                  value={argSec}
                  onChange={e => setArgSec(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
              <div className='flex flex-col gap-1'>
                <Label className='text-xs' htmlFor='argVol'>
                  Volume arg (0–100)
                </Label>
                <Input
                  id='argVol'
                  type='number'
                  min={0}
                  max={100}
                  className='w-24'
                  value={argVol}
                  onChange={e => setArgVol(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                />
              </div>
            </div>

            {grouped.map(([group, cmds]) => (
              <div key={group} className='space-y-1.5'>
                <h3 className='text-fg/60 text-xs uppercase tracking-wide'>{group}</h3>
                <div className='flex flex-wrap gap-1.5'>
                  {cmds.map(cmd => (
                    <Button
                      key={cmd.id}
                      onClick={() => sendCommand(cmd)}
                      disabled={!mountedSrc}
                      size='sm'
                      variant='outline'
                    >
                      {cmd.label}
                    </Button>
                  ))}
                </div>
              </div>
            ))}

            <div className='space-y-1.5'>
              <h3 className='text-fg/60 text-xs uppercase tracking-wide'>Custom</h3>
              <Textarea
                rows={3}
                value={customPayload}
                onChange={e => setCustomPayload(e.target.value)}
                className='font-mono text-xs'
                placeholder='Either a raw string or JSON. Use the toggle below.'
              />
              <div className='flex items-center gap-3'>
                <label className='flex items-center gap-1.5 text-xs'>
                  <input
                    type='radio'
                    name='custom-kind'
                    checked={customAsString}
                    onChange={() => setCustomAsString(true)}
                  />{' '}
                  send as raw string
                </label>
                <label className='flex items-center gap-1.5 text-xs'>
                  <input
                    type='radio'
                    name='custom-kind'
                    checked={!customAsString}
                    onChange={() => setCustomAsString(false)}
                  />{' '}
                  parse as JSON
                </label>
                <Button onClick={sendCustom} disabled={!mountedSrc} size='sm' variant='solid'>
                  Send custom
                </Button>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT: log */}
        <section className='flex min-h-0 flex-col rounded-md border border-fg/10'>
          <div className='flex shrink-0 items-center justify-between border-fg/10 border-b px-3 py-2'>
            <div className='flex items-center gap-2 text-xs'>
              <span className='font-semibold'>Message log</span>
              <span className='text-fg/50'>
                ({visibleLog.length} shown / {log.length} total)
              </span>
              <label className='ml-2 flex items-center gap-1.5'>
                <input type='checkbox' checked={filterBili} onChange={e => setFilterBili(e.target.checked)} />{' '}
                bilibili-only
              </label>
            </div>
            <Button onClick={() => setLog([])} size='sm' variant='ghost'>
              Clear
            </Button>
          </div>
          <div className='min-h-0 flex-1 overflow-y-auto'>
            {visibleLog.length === 0 ? (
              <div className='p-4 text-center text-fg/40 text-xs'>
                No messages yet. Mount the iframe and click commands.
              </div>
            ) : (
              <ul className='divide-y divide-fg/5'>
                {visibleLog.map(entry => (
                  <li key={entry.id} className='p-2.5'>
                    <div className='flex items-center justify-between text-xs'>
                      <div className='flex items-center gap-2'>
                        <span
                          className={
                            entry.direction === 'in'
                              ? 'rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-emerald-600'
                              : 'rounded bg-blue-500/10 px-1.5 py-0.5 font-mono text-blue-600'
                          }
                        >
                          {entry.direction === 'in' ? '← in' : '→ out'}
                        </span>
                        <span className='text-fg/60'>{entry.origin}</span>
                        <span className='text-fg/40'>· {entry.dataKind}</span>
                        {entry.note && <span className='text-fg/40'>· {entry.note}</span>}
                      </div>
                      <span className='font-mono text-fg/40'>
                        {new Date(entry.ts).toISOString().split('T')[1]?.replace('Z', '') ?? ''}
                      </span>
                    </div>
                    <pre className='mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-fg/5 p-2 font-mono text-[11px] leading-tight'>
                      {entry.pretty}
                    </pre>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
