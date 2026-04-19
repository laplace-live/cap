import type { ClipSource } from '@/lib/mp4-clip'

import { CDN_BASE_URL } from '@/lib/const'
import { extractMp4Clip } from '@/lib/mp4-clip'

import { EDGE_WORKERS_BASE_URL } from './const'

export interface NcmArtist {
  name: string
  id: number
}

export interface NcmAlbum {
  name: string
  id: number
}

export interface NcmSong {
  name: string
  id: number
  artists: NcmArtist[]
  album: NcmAlbum
}

export interface NcmMatch {
  song: NcmSong
}

const NCM_FINGERPRINT_RATE = 8000
const NCM_FINGERPRINT_SECS = 6
const NCM_FINGERPRINT_SAMPLES = NCM_FINGERPRINT_RATE * NCM_FINGERPRINT_SECS
const NCM_MAX_DURATION_SEC = 12
const MIN_SEGMENT_OFFSET = 3

// ---------------------------------------------------------------------------
// Worker singleton
// ---------------------------------------------------------------------------

interface MatchResult {
  result: ArrayBuffer
  times: number
  duration: number
  sessionId: string
}

let worker: Worker | null = null

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(`/ncm/afp.worker.js?cdnBase=${encodeURIComponent(CDN_BASE_URL)}`)
  }
  return worker
}

function workerSend<T>(type: string, data?: unknown, timeoutMs = 15_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const w = getWorker()
    const timer = setTimeout(() => {
      w.removeEventListener('message', handler)
      reject(new Error(`Worker: ${type} timed out`))
    }, timeoutMs)

    const handler = (e: MessageEvent) => {
      if (e.data?.type === `${type}CallBack`) {
        clearTimeout(timer)
        w.removeEventListener('message', handler)
        resolve(e.data.data as T)
      }
    }

    w.addEventListener('message', handler)
    w.postMessage({ type, data })
  })
}

// ---------------------------------------------------------------------------
// WASM readiness – probe with a silent buffer until the module responds
// ---------------------------------------------------------------------------

let initPromise: Promise<void> | null = null

async function waitForWasm(): Promise<void> {
  const probe = new Float32Array(NCM_FINGERPRINT_SAMPLES)

  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      await workerSend('reset', undefined, 2_000)
      const result = await workerSend<MatchResult | undefined>('record', [probe], 2_000)
      if (result?.result) {
        await workerSend('reset', undefined, 2_000)
        return
      }
    } catch {
      // timeout → WASM not ready yet, retry
    }
    await new Promise(r => setTimeout(r, 200))
  }
  throw new Error('AFP WASM module failed to initialize')
}

function ensureReady(): Promise<void> {
  if (!initPromise) {
    initPromise = waitForWasm().catch(err => {
      initPromise = null
      throw err
    })
  }
  return initPromise
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

async function resampleTo8k(audioBuffer: AudioBuffer): Promise<Float32Array> {
  const offlineCtx = new OfflineAudioContext(
    1,
    Math.ceil(audioBuffer.duration * NCM_FINGERPRINT_RATE),
    NCM_FINGERPRINT_RATE
  )
  const source = offlineCtx.createBufferSource()
  source.buffer = audioBuffer
  source.connect(offlineCtx.destination)
  source.start()
  const rendered = await offlineCtx.startRendering()
  return rendered.getChannelData(0)
}

/**
 * Serialize worker access. The WASM worker is stateful (reset clears
 * an internal buffer that record appends to), so the reset→record
 * sequence must be atomic across concurrent callers.
 */
let encodeMutex: Promise<void> = Promise.resolve()

/**
 * Encode a clip segment into a base64 fingerprint string using the
 * AFP WASM module running in a Web Worker.
 */
async function encodeSegment(audioBlob: Blob): Promise<string> {
  const prev = encodeMutex
  let release!: () => void
  encodeMutex = new Promise(r => {
    release = r
  })
  await prev

  try {
    await ensureReady()

    const arrayBuffer = await audioBlob.arrayBuffer()
    const audioCtx = new AudioContext()
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer)
    await audioCtx.close()

    const samples = await resampleTo8k(audioBuffer)

    const fromSample = Math.min(4 * NCM_FINGERPRINT_RATE, Math.max(0, samples.length - NCM_FINGERPRINT_SAMPLES))
    const numSamples = Math.min(NCM_FINGERPRINT_SAMPLES, samples.length - fromSample)
    const chunk = samples.slice(fromSample, fromSample + numSamples)

    await workerSend('reset')
    const result = await workerSend<MatchResult>('record', [chunk])

    if (!result?.result) {
      throw new Error('Failed to extract fingerprint — audio may be too short')
    }

    return arrayBufferToBase64(result.result)
  } finally {
    release()
  }
}

// ---------------------------------------------------------------------------
// Segment builder
// ---------------------------------------------------------------------------

function buildSegments(startSec: number, endSec: number): [number, number][] {
  const duration = endSec - startSec
  const segLen = Math.min(duration, NCM_MAX_DURATION_SEC)

  const segments: [number, number][] = [[startSec, startSec + segLen]]

  const endSegStart = endSec - segLen
  if (endSegStart - startSec >= MIN_SEGMENT_OFFSET) {
    segments.push([endSegStart, endSec])
  }

  const mid = (startSec + endSec) / 2
  const centerStart = mid - segLen / 2
  if (segments.every(([s]) => Math.abs(s - centerStart) >= MIN_SEGMENT_OFFSET)) {
    segments.push([centerStart, centerStart + segLen])
  }

  return segments
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * End-to-end NCM (Netease Cloud Music) recognition for a clip with
 * multi-segment retry.
 *
 * Audio fingerprinting runs entirely client-side via a Web Worker +
 * WASM. Only the tiny fingerprint string is sent to the server API
 * route which proxies it to Netease's matching endpoint.
 */
export async function detectNcm(
  source: ClipSource,
  startSec: number,
  endSec: number,
  options?: { onProgress?: (ratio: number) => void; signal?: AbortSignal }
): Promise<NcmMatch | null> {
  const { onProgress, signal } = options ?? {}
  if (source.type !== 'local') {
    throw new Error('NCM detection only works with local media files')
  }

  const segments = buildSegments(startSec, endSec)

  for (let i = 0; i < segments.length; i++) {
    signal?.throwIfAborted()

    const [segStart, segEnd] = segments[i]
    const base = i / segments.length
    const slice = 1 / segments.length
    const progress = (r: number) => onProgress?.(base + r * slice)

    const duration = Math.min(segEnd - segStart, NCM_MAX_DURATION_SEC)

    const audioBlob = await extractMp4Clip(
      source,
      segStart,
      segStart + duration,
      r => progress(r * 0.3),
      signal,
      false,
      'audio'
    )

    signal?.throwIfAborted()
    progress(0.3)

    const fingerprint = await encodeSegment(audioBlob)

    signal?.throwIfAborted()
    progress(0.6)

    const url = `${EDGE_WORKERS_BASE_URL}/laplace/ncm`
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fingerprint }),
      signal,
    })

    progress(0.8)

    if (!resp.ok) {
      const data = await resp.json().catch(() => null)
      throw new Error(data?.error ?? `NCM API error: ${resp.status}`)
    }

    const data: { results: NcmMatch[] } = await resp.json()

    if (data.results?.length > 0) {
      onProgress?.(1)
      return data.results[0]
    }

    progress(1)
  }

  onProgress?.(1)
  return null
}
