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
 * Fix stco (chunk offset) entries in every track so they point to the
 * correct byte positions in the final flat MP4.  Must be called after
 * stbl tables are fully populated but before the mdat box is added.
 */
function fixChunkOffsets(output: ReturnType<typeof createFile>, trackBatches: TrackBatch[]) {
  const ftyp = output.getBox('ftyp')
  const moov = output.getBox('moov')
  if (!ftyp || !moov) return

  const ftypSize = serializeBox(ftyp).byteLength
  const moovSize = serializeBox(moov).byteLength

  const totalMdatData = trackBatches.reduce((sum, t) => sum + t.totalDataSize, 0)
  const mdatHeaderSize = totalMdatData + 8 > 0xffffffff ? 16 : 8
  const mdatDataStart = ftypSize + moovSize + mdatHeaderSize

  let trackDataOffset = 0
  for (const { newTrackId, totalDataSize } of trackBatches) {
    const trak = output.getTrackById(newTrackId)
    trak.mdia.minf.stbl.stco.chunk_offsets = [mdatDataStart + trackDataOffset]
    trackDataOffset += totalDataSize
  }
}

/**
 * Parse the moov atom, identify samples in the requested time range,
 * and build the output ISOFile as a non-fragmented (flat) MP4 with
 * populated stbl tables and edit lists for precise start/end times.
 */
async function prepareMp4Clip(
  source: ClipSource,
  startSec: number,
  endSec: number,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal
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
  let anchorTimeSec = startSec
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

  for (const trak of moov.traks) {
    const trackId = trak.tkhd.track_id
    const trackInfo = info.tracks.find(t => t.id === trackId)
    if (!trackInfo || (trackInfo.type !== 'video' && trackInfo.type !== 'audio')) continue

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

    // --- Populate stbl tables for flat (non-fragmented) MP4 output ---
    const stbl = outTrak.mdia.minf.stbl

    stbl.stsz.sample_sizes = sampleObjs.map(s => s.size)

    stbl.stts.sample_counts = []
    stbl.stts.sample_deltas = []
    for (const s of sampleObjs) {
      const n = stbl.stts.sample_deltas.length
      if (n > 0 && stbl.stts.sample_deltas[n - 1] === s.duration) {
        stbl.stts.sample_counts[n - 1]++
      } else {
        stbl.stts.sample_counts.push(1)
        stbl.stts.sample_deltas.push(s.duration)
      }
    }

    const hasCtts = sampleObjs.some(s => s.cts !== s.dts)
    if (hasCtts) {
      const ctts = new BoxParser.box.ctts()
      ctts.sample_counts = []
      ctts.sample_offsets = []
      for (const s of sampleObjs) {
        const offset = s.cts - s.dts
        const n = ctts.sample_offsets.length
        if (n > 0 && ctts.sample_offsets[n - 1] === offset) {
          ctts.sample_counts[n - 1]++
        } else {
          ctts.sample_counts.push(1)
          ctts.sample_offsets.push(offset)
        }
      }
      stbl.addBox(ctts)
    }

    const syncNumbers: number[] = []
    for (let i = 0; i < sampleObjs.length; i++) {
      if (sampleObjs[i].is_sync) syncNumbers.push(i + 1)
    }
    if (syncNumbers.length > 0 && syncNumbers.length < sampleObjs.length) {
      const stss = new BoxParser.box.stss()
      stss.sample_numbers = syncNumbers
      stbl.addBox(stss)
    }

    stbl.stsc.first_chunk = [1]
    stbl.stsc.samples_per_chunk = [sampleObjs.length]
    stbl.stsc.sample_description_index = [1]

    stbl.stco.chunk_offsets = [0]

    const trackDuration = sampleObjs.reduce((sum, s) => sum + s.duration, 0)
    outTrak.mdia.mdhd.duration = trackDuration
    const movieTs = output.getBox('moov')?.mvhd?.timescale || trackInfo.timescale
    outTrak.tkhd.duration = Math.round((trackDuration / trackInfo.timescale) * movieTs)

    // Edit list for precise start/end time trimming (works in flat MP4)
    const outputMoov = output.getBox('moov')
    if (outputMoov) {
      const outTrakForEdts = outputMoov.traks?.find(t => t.tkhd?.track_id === newTrackId)
      if (outTrakForEdts) {
        const mvTimescale = outputMoov.mvhd?.timescale || trackInfo.timescale
        const ts = trackInfo.timescale
        const mediaTime = Math.round(startSec * ts - firstDts)
        const segmentDuration = Math.round((endSec - startSec) * mvTimescale)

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

  // Remove mvex (fragment movie extends) — output is non-fragmented
  const outMoov = output.getBox('moov')
  if (outMoov?.mvex && outMoov.boxes) {
    const idx = outMoov.boxes.indexOf(outMoov.mvex)
    if (idx >= 0) outMoov.boxes.splice(idx, 1)
  }
  if (outMoov?.mvhd) {
    outMoov.mvhd.duration = Math.max(...outMoov.traks.map(t => t.tkhd.duration))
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
  signal?: AbortSignal
): Promise<Blob> {
  const { reader, output, trackBatches } = await prepareMp4Clip(source, startSec, endSec, onProgress, signal)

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

  // --- Phase 4: build the flat (non-fragmented) MP4 ---
  const totalMdatSize = trackBatches.reduce((sum, t) => sum + t.totalDataSize, 0)
  const mdatData = new Uint8Array(totalMdatSize)
  let mdatPos = 0
  for (const { originalSamples } of trackBatches) {
    for (const sample of originalSamples) {
      const off = sample.offset - minOffset
      mdatData.set(allData.subarray(off, off + sample.size), mdatPos)
      mdatPos += sample.size
    }
  }

  fixChunkOffsets(output, trackBatches)

  const mdat = output.addBox(new BoxParser.box.mdat())
  mdat.data = mdatData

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

  return new Blob([result], { type: 'video/mp4' })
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
  signal?: AbortSignal
): Promise<void> {
  try {
    const { reader, output, trackBatches } = await prepareMp4Clip(source, startSec, endSec, onProgress, signal)

    fixChunkOffsets(output, trackBatches)

    for (const box of output.boxes) {
      await writable.write(serializeBox(box))
    }

    let totalBytes = 0
    for (const { totalDataSize } of trackBatches) {
      totalBytes += totalDataSize
    }
    await writable.write(makeMdatHeader(totalBytes))

    let bytesWritten = 0

    for (const { originalSamples } of trackBatches) {
      signal?.throwIfAborted()

      let sampleIdx = 0
      let prevWrite: Promise<void> = Promise.resolve()

      while (sampleIdx < originalSamples.length) {
        signal?.throwIfAborted()

        const batchStart = originalSamples[sampleIdx].offset
        let batchEnd = batchStart + originalSamples[sampleIdx].size
        let batchLimit = sampleIdx + 1
        while (batchLimit < originalSamples.length) {
          const nextEnd = originalSamples[batchLimit].offset + originalSamples[batchLimit].size
          if (nextEnd - batchStart > STREAM_BATCH_SIZE) break
          batchEnd = Math.max(batchEnd, nextEnd)
          batchLimit++
        }

        const [rangeBuf] = await Promise.all([reader.readRange(batchStart, batchEnd), prevWrite])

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
