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
 * Downsample intermediate peaks into a fixed-length output array via
 * max-pooling. Only the first `fraction` of the output is filled —
 * the rest stays zero — so during progressive rendering the waveform
 * grows left-to-right while keeping a consistent shape with the final
 * result.
 *
 * The fill fraction is derived from the *actual* intermediate peak
 * count (not the sample loop index) to stay in sync with the async
 * AudioDecoder output.
 */
function resamplePeaks(intermediatePeaks: number[], numPeaks: number, expectedTotal: number): Float32Array {
  const peaks = new Float32Array(numPeaks)
  if (intermediatePeaks.length === 0) return peaks

  const fraction = Math.min(1, intermediatePeaks.length / expectedTotal)
  const filledCount = Math.max(1, Math.round(fraction * numPeaks))
  const ratio = intermediatePeaks.length / filledCount

  for (let i = 0; i < filledCount && i < numPeaks; i++) {
    const start = Math.floor(i * ratio)
    const end = Math.min(Math.floor((i + 1) * ratio), intermediatePeaks.length)
    let max = 0
    for (let j = start; j < end; j++) {
      if (intermediatePeaks[j] > max) max = intermediatePeaks[j]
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
  numPeaks = 1000,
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

    const sampleRate = audioTrack.audio?.sample_rate || 44100
    const samples: Sample[] = [...trak.samples]
    const description = getAudioDescription(mp4, audioTrack.id)

    // Parse edit list to account for encoder priming and initial silence.
    // The browser applies the edit list during playback, so the waveform
    // must match by skipping priming frames and inserting silence gaps.
    let mediaStartSec = 0
    let gapBeforeAudioSec = 0
    if (audioTrack.edits?.length) {
      for (const edit of audioTrack.edits) {
        if (edit.media_time < 0) {
          gapBeforeAudioSec += edit.segment_duration / audioTrack.movie_timescale
        } else {
          mediaStartSec = edit.media_time / audioTrack.timescale
          break
        }
      }
    }

    // Presentation duration (tkhd) matches what the browser reports;
    // fall back to raw media duration (mdhd) when movie_timescale is missing.
    const totalDuration =
      audioTrack.movie_timescale > 0
        ? audioTrack.movie_duration / audioTrack.movie_timescale
        : audioTrack.duration / audioTrack.timescale

    const config: AudioDecoderConfig = {
      codec: audioTrack.codec,
      sampleRate,
      numberOfChannels: audioTrack.audio?.channel_count || 2,
    }
    if (description) config.description = description

    const supported = await AudioDecoder.isConfigSupported(config)
    if (!supported.supported) return null

    const audioContentDuration = totalDuration - gapBeforeAudioSec
    const totalFrames = audioContentDuration * sampleRate
    const intermediateCount = numPeaks * 4
    const framesPerPeak = Math.max(1, Math.floor(totalFrames / intermediateCount))

    const gapPeakCount =
      gapBeforeAudioSec > 0 ? Math.round((gapBeforeAudioSec / audioContentDuration) * intermediateCount) : 0
    const intermediatePeaks: number[] = new Array(gapPeakCount).fill(0)
    const expectedIntermediateTotal = intermediateCount + gapPeakCount

    let peakMax = 0
    let peakFrames = 0

    const decoder = new AudioDecoder({
      output: frame => {
        const frameTimeSec = frame.timestamp / 1_000_000
        const frameDurSec = frame.numberOfFrames / sampleRate

        if (frameTimeSec + frameDurSec <= mediaStartSec) {
          frame.close()
          return
        }

        const buf = new Float32Array(frame.numberOfFrames)
        frame.copyTo(buf, { planeIndex: 0, format: 'f32-planar' })
        frame.close()

        const startIdx = frameTimeSec < mediaStartSec ? Math.round((mediaStartSec - frameTimeSec) * sampleRate) : 0

        for (let i = startIdx; i < buf.length; i++) {
          const abs = Math.abs(buf[i])
          if (abs > peakMax) peakMax = abs
          peakFrames++
          if (peakFrames >= framesPerPeak) {
            intermediatePeaks.push(peakMax)
            peakMax = 0
            peakFrames = 0
          }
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
        if (onProgress && intermediatePeaks.length > 0) {
          onProgress(resamplePeaks(intermediatePeaks, numPeaks, expectedIntermediateTotal), totalDuration)
        }
        await new Promise(r => setTimeout(r, 0))
      }
    }

    await decoder.flush()
    decoder.close()

    if (peakFrames > 0) intermediatePeaks.push(peakMax)
    if (intermediatePeaks.length === 0) return null

    return { peaks: resamplePeaks(intermediatePeaks, numPeaks, intermediatePeaks.length), duration: totalDuration }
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
  numPeaks = 1000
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
    const samplesPerPeak = Math.max(1, Math.floor(channelData.length / numPeaks))

    for (let i = 0; i < numPeaks; i++) {
      let max = 0
      const start = i * samplesPerPeak
      const end = Math.min(start + samplesPerPeak, channelData.length)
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
