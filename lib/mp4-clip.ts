import {
  type BoxKind,
  BoxParser,
  createFile,
  DataStream,
  Endianness,
  type IsoFileOptions,
  type Movie,
  MP4BoxBuffer,
  type Sample,
  type SampleEntryFourCC,
  type Track,
} from 'mp4box'

export type ClipSource = { type: 'remote'; url: string } | { type: 'local'; file: File }

export type ClipStreamMode = 'both' | 'video' | 'audio'

interface SourceReader {
  readRange(start: number, end: number): Promise<ArrayBuffer>
  totalSize(): Promise<number>
}

function createReader(source: ClipSource, signal?: AbortSignal): SourceReader {
  if (source.type === 'local') {
    return {
      totalSize: async () => source.file.size,
      readRange: async (start, end) => {
        signal?.throwIfAborted()
        return source.file.slice(start, end).arrayBuffer()
      },
    }
  }
  let cachedSize: number | undefined
  return {
    async totalSize() {
      if (cachedSize !== undefined) return cachedSize
      const resp = await fetch(source.url, { method: 'HEAD', signal })
      cachedSize = Number(resp.headers.get('content-length') || 0)
      return cachedSize
    },
    async readRange(start, end) {
      const resp = await fetch(source.url, {
        headers: { Range: `bytes=${start}-${end - 1}` },
        signal,
      })
      return resp.arrayBuffer()
    },
  }
}

const MOOV_PROBE_SIZE = 2 * 1024 * 1024
const DATA_CHUNK_SIZE = 1024 * 1024
const STREAM_BATCH_SIZE = 16 * 1024 * 1024

export const FALLBACK_SIZE_LIMIT = 500 * 1024 * 1024

type TrackBatch = {
  newTrackId: number
  sampleObjs: Sample[]
  originalSamples: Sample[]
  totalDataSize: number
}

type ClipPrepResult = {
  reader: SourceReader
  output: ReturnType<typeof createFile>
  trackBatches: TrackBatch[]
}

/**
 * Rough estimate of how many bytes a clip will contain, derived from
 * the source file size and the ratio of clip duration to total duration.
 * Returns `null` for remote sources (file size not cheaply available).
 */
export function estimateClipDataSize(
  source: ClipSource,
  totalDurationSec: number,
  startSec: number,
  endSec: number
): number | null {
  if (source.type !== 'local' || totalDurationSec <= 0) return null
  return Math.round(((endSec - startSec) / totalDurationSec) * source.file.size)
}

function serializeBox(box: { write(ds: DataStream): void }): ArrayBuffer {
  const ds = new DataStream()
  ds.endianness = Endianness.BIG_ENDIAN
  box.write(ds)
  const pos = ds.getPosition()
  const buf: ArrayBuffer = ds._buffer ?? ds.buffer
  return buf.slice(0, pos)
}

function makeMdatHeader(dataSize: number): ArrayBuffer {
  const totalBoxSize = dataSize + 8
  if (totalBoxSize <= 0xffffffff) {
    const buf = new ArrayBuffer(8)
    const view = new DataView(buf)
    view.setUint32(0, totalBoxSize)
    view.setUint8(4, 0x6d) // m
    view.setUint8(5, 0x64) // d
    view.setUint8(6, 0x61) // a
    view.setUint8(7, 0x74) // t
    return buf
  }
  const buf = new ArrayBuffer(16)
  const view = new DataView(buf)
  view.setUint32(0, 1)
  view.setUint8(4, 0x6d)
  view.setUint8(5, 0x64)
  view.setUint8(6, 0x61)
  view.setUint8(7, 0x74)
  view.setBigUint64(8, BigInt(dataSize + 16))
  return buf
}

/**
 * Parse the moov atom, identify samples in the requested time range,
 * and build the output ISOFile skeleton (ftyp + moov with tracks and
 * edit lists, but no moof/mdat yet).
 */
async function prepareMp4Clip(
  source: ClipSource,
  startSec: number,
  endSec: number,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
  preciseMode?: boolean,
  streamMode: ClipStreamMode = 'both'
): Promise<ClipPrepResult> {
  const reader = createReader(source, signal)
  const fileSize = await reader.totalSize()

  onProgress?.(0)

  // --- Phase 1: locate and parse the moov atom ---
  const mp4 = createFile()
  let movieInfo: Movie | null = null
  mp4.onReady = (info: Movie) => {
    movieInfo = info
  }

  const probeSize = Math.min(MOOV_PROBE_SIZE, fileSize)
  const headBuf = await reader.readRange(0, probeSize)
  let nextPos: number = mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(headBuf, 0))

  // moov is often at the end of the file, after a large mdat.
  if (!movieInfo && nextPos >= probeSize && nextPos < fileSize) {
    const MOOV_CHUNK = 4 * 1024 * 1024
    let offset = nextPos
    while (!movieInfo && offset < fileSize) {
      const end = Math.min(offset + MOOV_CHUNK, fileSize)
      const buf = await reader.readRange(offset, end)
      nextPos = mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, offset))
      offset = end
    }
  }

  if (!movieInfo) {
    throw new Error('Could not find MP4 metadata. The file may not be a valid MP4.')
  }

  const info = movieInfo as Movie

  onProgress?.(0.1)
  signal?.throwIfAborted()

  // --- Phase 2: identify samples in the requested time range ---
  const moov = mp4.getBox('moov')
  if (!moov) throw new Error('moov box missing after parse.')

  type TrackWork = { trackInfo: Track; trak: (typeof moov.traks)[number]; samples: Sample[] }
  const trackWork: TrackWork[] = []

  // All tracks must start from the same point in the original timeline so
  // DTS=0 represents the same moment for every track. Without this, video
  // snaps back to a keyframe (potentially seconds before startSec) while
  // audio starts right at startSec — causing desync in players that ignore
  // edit lists (Chrome, Firefox).
  // For audio-only exports, no keyframe snapping is needed.
  let anchorTimeSec = startSec
  if (streamMode !== 'audio') {
    for (const trak of moov.traks) {
      const trackId = trak.tkhd.track_id
      const trackInfo = info.tracks.find(t => t.id === trackId)
      if (!trackInfo || trackInfo.type !== 'video') continue

      const allSamples = trak.samples
      if (allSamples.length === 0) continue

      const ts = trackInfo.timescale
      let keyframeIdx = 0
      for (let i = 0; i < allSamples.length; i++) {
        if (allSamples[i].dts / ts > startSec) break
        if (allSamples[i].is_sync) keyframeIdx = i
      }
      anchorTimeSec = allSamples[keyframeIdx].dts / ts
      break
    }
  }

  for (const trak of moov.traks) {
    const trackId = trak.tkhd.track_id
    const trackInfo = info.tracks.find(t => t.id === trackId)
    if (!trackInfo || (trackInfo.type !== 'video' && trackInfo.type !== 'audio')) continue
    if (streamMode === 'video' && trackInfo.type !== 'video') continue
    if (streamMode === 'audio' && trackInfo.type !== 'audio') continue

    const allSamples = trak.samples
    if (allSamples.length === 0) continue

    const ts = trackInfo.timescale

    let startIdx = 0
    for (let i = 0; i < allSamples.length; i++) {
      if (allSamples[i].dts / ts > anchorTimeSec) break
      if (allSamples[i].is_sync) startIdx = i
    }

    const selected: Sample[] = []
    for (let i = startIdx; i < allSamples.length; i++) {
      if (allSamples[i].dts / ts > endSec + 1) break
      selected.push(allSamples[i])
    }

    if (selected.length > 0) {
      trackWork.push({ trackInfo, trak, samples: selected })
    }
  }

  if (trackWork.length === 0) {
    if (streamMode === 'video' && !info.tracks.some(t => t.type === 'video')) {
      throw new Error('No video track found. The source file may be audio-only.')
    }
    if (streamMode === 'audio' && !info.tracks.some(t => t.type === 'audio')) {
      throw new Error('No audio track found. The source file may be video-only.')
    }
    throw new Error('No media samples found in the specified time range.')
  }

  onProgress?.(0.2)
  signal?.throwIfAborted()

  // --- Build the output ISOFile with tracks and edit lists ---
  const output = createFile()
  const trackBatches: TrackBatch[] = []

  for (const { trackInfo, trak, samples } of trackWork) {
    const stsd = trak.mdia.minf.stbl.stsd
    const stsdEntry = stsd?.entries?.[0]

    const opts: IsoFileOptions = {
      timescale: trackInfo.timescale,
      duration: 0,
      type: stsdEntry?.type as SampleEntryFourCC | undefined,
      description_boxes: stsdEntry?.boxes?.length ? (stsdEntry.boxes as BoxKind[]) : undefined,
    }

    if (trackInfo.type === 'video' && trackInfo.video) {
      opts.hdlr = 'vide'
      opts.width = trackInfo.video.width
      opts.height = trackInfo.video.height
    } else if (trackInfo.type === 'audio' && trackInfo.audio) {
      opts.hdlr = 'soun'
      opts.width = 0
      opts.height = 0
      opts.samplerate = trackInfo.audio.sample_rate
      opts.channel_count = trackInfo.audio.channel_count
      opts.samplesize = trackInfo.audio.sample_size
    }

    const newTrackId = output.addTrack(opts)
    const firstDts = samples[0].dts

    const outTrak = output.getTrackById(newTrackId)
    outTrak.first_dts = 0

    const description = outTrak.mdia.minf.stbl.stsd.entries[0]
    const sampleObjs: Sample[] = []
    let totalDataSize = 0
    for (const sample of samples) {
      sampleObjs.push({
        number: sampleObjs.length,
        track_id: newTrackId,
        timescale: trackInfo.timescale,
        description_index: 0,
        description,
        size: sample.size,
        alreadyRead: sample.size,
        duration: sample.duration,
        dts: sample.dts - firstDts,
        cts: sample.cts - firstDts,
        is_sync: sample.is_sync,
        is_leading: 0,
        depends_on: 0,
        is_depended_on: 0,
        has_redundancy: 0,
        degradation_priority: 0,
        offset: 0,
      })
      totalDataSize += sample.size
    }

    trackBatches.push({ newTrackId, sampleObjs, originalSamples: samples, totalDataSize })

    // Edit lists (edts/elst) trim clips to the exact requested start time
    // but are incompatible with fragmented MP4 in some players (VLC, older
    // browsers). Only added when the user opts in via "Precise Trim".
    if (preciseMode) {
      const outputMoov = output.getBox('moov')
      if (outputMoov) {
        const outTrakForEdts = outputMoov.traks?.find(t => t.tkhd?.track_id === newTrackId)
        if (outTrakForEdts) {
          const movieTimescale = outputMoov.mvhd?.timescale || trackInfo.timescale
          const ts = trackInfo.timescale
          const mediaTime = Math.round(startSec * ts - firstDts)
          const segmentDuration = Math.round((endSec - startSec) * movieTimescale)

          const edts = new BoxParser.box.edts()
          const elst = new BoxParser.box.elst()
          elst.version = 0
          elst.flags = 0
          elst.entries = [
            {
              segment_duration: segmentDuration,
              media_time: mediaTime,
              media_rate_integer: 1,
              media_rate_fraction: 0,
            },
          ]
          edts.addBox(elst)
          outTrakForEdts.addBox(edts)
        }
      }
    }
  }

  return { reader, output, trackBatches }
}

/**
 * Extract a time-range clip from an MP4 source, returning a Blob.
 *
 * This holds the entire clip data in memory. For large clips (>500 MB),
 * prefer {@link extractMp4ClipToStream} with the File System Access API.
 */
export async function extractMp4Clip(
  source: ClipSource,
  startSec: number,
  endSec: number,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
  preciseMode?: boolean,
  streamMode: ClipStreamMode = 'both'
): Promise<Blob> {
  const { reader, output, trackBatches } = await prepareMp4Clip(
    source,
    startSec,
    endSec,
    onProgress,
    signal,
    preciseMode,
    streamMode
  )

  // --- Phase 3: download only the byte range that covers the needed samples ---
  let minOffset = Number.POSITIVE_INFINITY
  let maxOffset = 0
  for (const { originalSamples } of trackBatches) {
    for (const s of originalSamples) {
      if (s.offset < minOffset) minOffset = s.offset
      const end = s.offset + s.size
      if (end > maxOffset) maxOffset = end
    }
  }

  const totalDataBytes = maxOffset - minOffset
  const chunks: Uint8Array[] = []
  let downloaded = 0
  let readPos = minOffset

  while (readPos < maxOffset) {
    signal?.throwIfAborted()
    const end = Math.min(readPos + DATA_CHUNK_SIZE, maxOffset)
    const chunk = await reader.readRange(readPos, end)
    chunks.push(new Uint8Array(chunk))
    downloaded += end - readPos
    onProgress?.(0.2 + 0.6 * (downloaded / totalDataBytes))
    readPos = end
  }

  const allData = new Uint8Array(totalDataBytes)
  let writePos = 0
  for (const c of chunks) {
    allData.set(c, writePos)
    writePos += c.byteLength
  }

  onProgress?.(0.85)

  // --- Phase 4: build the output MP4 ---
  for (const { sampleObjs, originalSamples, totalDataSize } of trackBatches) {
    const moof = output.addBox(output.createMoof(sampleObjs))
    moof.computeSize()
    const mdatHdrSize = totalDataSize + 8 > 0xffffffff ? 16 : 8
    moof.trafs[0].truns[0].data_offset = moof.size + mdatHdrSize

    const mdatData = new Uint8Array(totalDataSize)
    let pos = 0
    for (const sample of originalSamples) {
      const off = sample.offset - minOffset
      mdatData.set(allData.subarray(off, off + sample.size), pos)
      pos += sample.size
    }

    const mdat = output.addBox(new BoxParser.box.mdat())
    mdat.data = mdatData
  }

  onProgress?.(0.95)

  // --- Phase 5: serialize to an ArrayBuffer ---
  const ds = new DataStream()
  ds.endianness = Endianness.BIG_ENDIAN

  for (const box of output.boxes) {
    box.write(ds)
  }

  const written = ds.getPosition()
  const rawBuf: ArrayBuffer = ds._buffer ?? ds.buffer
  const result = rawBuf.slice(0, written)

  onProgress?.(1)

  return new Blob([result], { type: streamMode === 'audio' ? 'audio/mp4' : 'video/mp4' })
}

/**
 * Extract a time-range clip and stream it directly to a
 * {@link FileSystemWritableFileStream}, keeping peak memory under ~32 MB
 * regardless of clip size (two {@link STREAM_BATCH_SIZE} buffers for
 * pipelined read/write).
 *
 * The stream is closed on success and aborted on error.
 */
export async function extractMp4ClipToStream(
  source: ClipSource,
  startSec: number,
  endSec: number,
  writable: FileSystemWritableFileStream,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
  preciseMode?: boolean,
  streamMode: ClipStreamMode = 'both'
): Promise<void> {
  try {
    const { reader, output, trackBatches } = await prepareMp4Clip(
      source,
      startSec,
      endSec,
      onProgress,
      signal,
      preciseMode,
      streamMode
    )

    for (const box of output.boxes) {
      await writable.write(serializeBox(box))
    }

    let totalBytes = 0
    for (const { totalDataSize } of trackBatches) {
      totalBytes += totalDataSize
    }
    let bytesWritten = 0

    for (const { sampleObjs, originalSamples, totalDataSize } of trackBatches) {
      signal?.throwIfAborted()

      const moof = output.createMoof(sampleObjs)
      moof.computeSize()

      const mdatHeaderSize = totalDataSize + 8 > 0xffffffff ? 16 : 8
      moof.trafs[0].truns[0].data_offset = moof.size + mdatHeaderSize

      await writable.write(serializeBox(moof))
      await writable.write(makeMdatHeader(totalDataSize))

      let sampleIdx = 0
      let prevWrite: Promise<void> = Promise.resolve()

      while (sampleIdx < originalSamples.length) {
        signal?.throwIfAborted()

        // Group consecutive DTS-order samples whose byte span fits in one batch.
        // Samples within a track have roughly monotonic offsets, so this
        // typically reads a contiguous range covering many samples.
        const batchStart = originalSamples[sampleIdx].offset
        let batchEnd = batchStart + originalSamples[sampleIdx].size
        let batchLimit = sampleIdx + 1
        while (batchLimit < originalSamples.length) {
          const nextEnd = originalSamples[batchLimit].offset + originalSamples[batchLimit].size
          if (nextEnd - batchStart > STREAM_BATCH_SIZE) break
          batchEnd = Math.max(batchEnd, nextEnd)
          batchLimit++
        }

        // Read the next batch while the previous write is still flushing.
        const [rangeBuf] = await Promise.all([reader.readRange(batchStart, batchEnd), prevWrite])

        // If every sample byte is contiguous (no inter-track gaps), write the
        // read buffer directly and skip the copy into a separate write buffer.
        let batchWriteBytes = 0
        for (let k = sampleIdx; k < batchLimit; k++) {
          batchWriteBytes += originalSamples[k].size
        }

        const rangeBytes = batchEnd - batchStart
        if (batchWriteBytes === rangeBytes) {
          prevWrite = writable.write(rangeBuf)
        } else {
          const writeBuf = new ArrayBuffer(batchWriteBytes)
          const writeView = new Uint8Array(writeBuf)
          const rangeView = new Uint8Array(rangeBuf)
          let writeOff = 0
          for (let k = sampleIdx; k < batchLimit; k++) {
            const s = originalSamples[k]
            const srcOff = s.offset - batchStart
            writeView.set(rangeView.subarray(srcOff, srcOff + s.size), writeOff)
            writeOff += s.size
          }
          prevWrite = writable.write(writeBuf)
        }

        bytesWritten += batchWriteBytes
        sampleIdx = batchLimit
        onProgress?.(0.2 + 0.8 * (bytesWritten / totalBytes))
      }

      await prevWrite
    }

    await writable.close()
    onProgress?.(1)
  } catch (err) {
    try {
      await writable.abort()
    } catch {}
    throw err
  }
}
