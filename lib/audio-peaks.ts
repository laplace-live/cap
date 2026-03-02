import { createFile, type Movie, MP4BoxBuffer, type Sample, type Track } from 'mp4box'

const MOOV_PROBE_SIZE = 2 * 1024 * 1024
const MOOV_CHUNK_SIZE = 4 * 1024 * 1024

function getAudioDescription(mp4File: ReturnType<typeof createFile>, trackId: number): Uint8Array | undefined {
  const trak = mp4File.getTrackById(trackId)
  const entry = trak?.mdia?.minf?.stbl?.stsd?.entries?.[0]
  if (!entry || !('esds' in entry)) return undefined

  const { esds } = entry
  if (!esds || typeof esds !== 'object' || !('esd' in esds)) return undefined

  const { esd } = esds
  if (!esd || typeof esd !== 'object' || !('descs' in esd) || !Array.isArray(esd.descs)) return undefined

  for (const desc of esd.descs) {
    if (desc?.tag !== 4 || !Array.isArray(desc.descs)) continue
    for (const sub of desc.descs) {
      if (sub?.tag === 5 && sub.data) return new Uint8Array(sub.data)
    }
  }
  return undefined
}

/**
 * Downsample a fixed-length intermediate peak array into the final
 * output via max-pooling. Regions where no audio was decoded remain
 * zero, which naturally renders as silence in the waveform.
 */
function resamplePeaks(src: Float32Array, numPeaks: number): Float32Array {
  const peaks = new Float32Array(numPeaks)
  if (src.length === 0) return peaks

  const ratio = src.length / numPeaks
  for (let i = 0; i < numPeaks; i++) {
    const start = Math.floor(i * ratio)
    const end = Math.min(Math.floor((i + 1) * ratio), src.length)
    let max = 0
    for (let j = start; j < end; j++) {
      if (src[j] > max) max = src[j]
    }
    peaks[i] = max
  }

  return peaks
}

/**
 * Compute waveform peaks by streaming audio samples through mp4box + WebCodecs.
 * Only reads audio track data from the file, keeping memory under ~20 MB
 * regardless of total file size or duration.
 *
 * When {@link onProgress} is provided, partial peaks are emitted periodically
 * so the waveform can render progressively (fills left-to-right).
 *
 * Returns null if the file is not MP4, WebCodecs is unavailable, or the
 * audio codec is unsupported.
 */
export async function computeStreamingPeaks(
  file: File,
  numPeaks = 10000,
  signal?: AbortSignal,
  onProgress?: (peaks: Float32Array, duration: number) => void
): Promise<{ peaks: Float32Array; duration: number } | null> {
  if (typeof AudioDecoder === 'undefined') return null
  if (signal?.aborted) return null

  try {
    const mp4 = createFile()
    const parsedMovies: Movie[] = []
    mp4.onReady = (info: Movie) => {
      parsedMovies.push(info)
    }

    const probeSize = Math.min(MOOV_PROBE_SIZE, file.size)
    const headBuf = await file.slice(0, probeSize).arrayBuffer()
    if (signal?.aborted) return null
    let nextPos = mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(headBuf, 0))

    if (parsedMovies.length === 0 && nextPos >= probeSize && nextPos < file.size) {
      let offset = nextPos
      while (parsedMovies.length === 0 && offset < file.size) {
        if (signal?.aborted) return null
        const end = Math.min(offset + MOOV_CHUNK_SIZE, file.size)
        const buf = await file.slice(offset, end).arrayBuffer()
        nextPos = mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, offset))
        offset = end
      }
    }

    const info = parsedMovies[0]
    if (!info) return null

    const audioTrack = info.tracks.find((t: Track) => t.type === 'audio')
    if (!audioTrack?.codec) return null

    const trak = mp4.getTrackById(audioTrack.id)
    if (!trak?.samples?.length) return null

    const movieDuration = audioTrack.movie_duration / audioTrack.movie_timescale
    const totalDuration = movieDuration > 0 ? movieDuration : audioTrack.duration / audioTrack.timescale

    // Parse edit list to map media-time → movie-time.
    // Handles encoder delay (media_time > 0) and delayed audio start (empty edits).
    let mediaTimeStart = 0
    let movieTimeStart = 0
    if (audioTrack.edits?.length) {
      for (const edit of audioTrack.edits) {
        if (edit.media_time < 0) {
          movieTimeStart += edit.segment_duration / audioTrack.movie_timescale
        } else {
          mediaTimeStart = edit.media_time / audioTrack.timescale
          break
        }
      }
    }
    const timeOffset = movieTimeStart - mediaTimeStart

    const sampleRate = audioTrack.audio?.sample_rate || 44100
    const samples: Sample[] = [...trak.samples]
    const description = getAudioDescription(mp4, audioTrack.id)

    const config: AudioDecoderConfig = {
      codec: audioTrack.codec,
      sampleRate,
      numberOfChannels: audioTrack.audio?.channel_count || 2,
    }
    if (description) config.description = description

    const supported = await AudioDecoder.isConfigSupported(config)
    if (!supported.supported) return null

    const intermediateCount = numPeaks * 4
    const intermediatePeaks = new Float32Array(intermediateCount)
    const bucketDuration = totalDuration / intermediateCount
    const invBucketRate = 1 / (sampleRate * bucketDuration)

    const decoder = new AudioDecoder({
      output: frame => {
        const movieTimeSec = frame.timestamp / 1_000_000 + timeOffset
        const buf = new Float32Array(frame.numberOfFrames)
        frame.copyTo(buf, { planeIndex: 0, format: 'f32-planar' })
        frame.close()

        let bucketPos = movieTimeSec / bucketDuration
        for (let i = 0; i < buf.length; i++) {
          const idx = Math.floor(bucketPos)
          if (idx >= 0 && idx < intermediateCount) {
            const abs = Math.abs(buf[i])
            if (abs > intermediatePeaks[idx]) {
              intermediatePeaks[idx] = abs
            }
          }
          bucketPos += invBucketRate
        }
      },
      error: () => {},
    })

    decoder.configure(config)

    const BATCH = 200
    for (let i = 0; i < samples.length; i += BATCH) {
      if (signal?.aborted) {
        decoder.close()
        return null
      }

      const batch = samples.slice(i, i + BATCH)
      let minOff = Number.POSITIVE_INFINITY
      let maxOff = 0
      for (const s of batch) {
        if (s.offset < minOff) minOff = s.offset
        const end = s.offset + s.size
        if (end > maxOff) maxOff = end
      }

      const chunk = await file.slice(minOff, maxOff).arrayBuffer()
      const view = new Uint8Array(chunk)

      for (const s of batch) {
        const off = s.offset - minOff
        decoder.decode(
          new EncodedAudioChunk({
            type: s.is_sync ? 'key' : 'delta',
            timestamp: Math.round((s.cts / s.timescale) * 1_000_000),
            duration: Math.round((s.duration / s.timescale) * 1_000_000),
            data: view.subarray(off, off + s.size),
          })
        )
      }

      if (i > 0 && i % (BATCH * 5) === 0) {
        if (onProgress) {
          onProgress(resamplePeaks(intermediatePeaks, numPeaks), totalDuration)
        }
        await new Promise(r => setTimeout(r, 0))
      }
    }

    await decoder.flush()
    decoder.close()

    let hasData = false
    for (let i = 0; i < intermediatePeaks.length; i++) {
      if (intermediatePeaks[i] > 0) {
        hasData = true
        break
      }
    }
    if (!hasData) return null

    return { peaks: resamplePeaks(intermediatePeaks, numPeaks), duration: totalDuration }
  } catch {
    return null
  }
}

// Remote URL download limit — prevents fetching multi-GB video files
// just for waveform rendering. Local blob URLs bypass this check.
const FALLBACK_MAX_FETCH_BYTES = 200 * 1024 * 1024

/**
 * Fallback peak computation for non-MP4 files or remote URLs without
 * a File object. Loads the entire file via fetch and decodes with
 * AudioContext at 8 kHz to reduce memory. Falls back to the browser's
 * default sample rate (~48 kHz) for short media (≤ 5 min) when 8 kHz
 * is unsupported.
 */
export async function computeFallbackPeaks(
  src: string,
  mediaDuration: number,
  numPeaks = 10000
): Promise<{ peaks: Float32Array; duration: number } | null> {
  try {
    if (!mediaDuration || mediaDuration <= 0) return null

    const response = await fetch(src)

    // For remote URLs, bail early if the file exceeds the download
    // limit. Local blob URLs skip this — the file is already on disk.
    if (!src.startsWith('blob:')) {
      const contentLength = Number(response.headers.get('content-length') || 0)
      if (contentLength > FALLBACK_MAX_FETCH_BYTES) {
        response.body?.cancel()
        return null
      }
    }

    const arrayBuffer = await response.arrayBuffer()
    if (arrayBuffer.byteLength === 0) return null

    // Decode at 8 kHz to keep the AudioBuffer small (~32 KB/s vs
    // ~384 KB/s at 48 kHz stereo). If the browser rejects 8 kHz
    // (older Safari), fall back to the default rate but only for
    // short media (≤ 5 min) to avoid OOM at full sample rate.
    let ctx: AudioContext
    try {
      ctx = new AudioContext({ sampleRate: 8000 })
    } catch {
      if (mediaDuration > 300) return null
      ctx = new AudioContext()
    }

    let audioBuffer: AudioBuffer
    try {
      audioBuffer = await ctx.decodeAudioData(arrayBuffer)
    } finally {
      ctx.close()
    }

    const channelData = audioBuffer.getChannelData(0)
    const { duration } = audioBuffer
    const peaks = new Float32Array(numPeaks)
    const ratio = channelData.length / numPeaks

    for (let i = 0; i < numPeaks; i++) {
      const start = Math.floor(i * ratio)
      if (start >= channelData.length) break
      const end = Math.min(Math.ceil((i + 1) * ratio), channelData.length)
      let max = 0
      for (let j = start; j < end; j++) {
        const abs = Math.abs(channelData[j])
        if (abs > max) max = abs
      }
      peaks[i] = max
    }

    return { peaks, duration }
  } catch {
    return null
  }
}
