import {
  type BoxKind,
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

function createReader(source: ClipSource): SourceReader {
  if (source.type === 'local') {
    return {
      totalSize: async () => source.file.size,
      readRange: async (start, end) => source.file.slice(start, end).arrayBuffer(),
    }
  }
  let cachedSize: number | undefined
  return {
    async totalSize() {
      if (cachedSize !== undefined) return cachedSize
      const resp = await fetch(source.url, { method: 'HEAD' })
      cachedSize = Number(resp.headers.get('content-length') || 0)
      return cachedSize
    },
    async readRange(start, end) {
      const resp = await fetch(source.url, {
        headers: { Range: `bytes=${start}-${end - 1}` },
      })
      return resp.arrayBuffer()
    },
  }
}

const MOOV_PROBE_SIZE = 2 * 1024 * 1024
const DATA_CHUNK_SIZE = 1024 * 1024

/**
 * Extract a time-range clip from an MP4 source using only the bytes needed.
 *
 * For remote sources, HTTP Range requests fetch the moov atom first, then only
 * the mdat bytes covering the requested interval. For local files, Blob.slice()
 * provides the same efficiency with zero network cost.
 */
export async function extractMp4Clip(
  source: ClipSource,
  startSec: number,
  endSec: number,
  onProgress?: (ratio: number) => void
): Promise<Blob> {
  const reader = createReader(source)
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
  // appendBuffer returns the file offset where mp4box expects data next
  // (i.e. right after the mdat body), so we read forward from there in
  // chunks until the full moov has been consumed.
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

  // onReady fires synchronously inside appendBuffer, so movieInfo is set by now.
  const info = movieInfo as Movie

  onProgress?.(0.1)

  // --- Phase 2: identify samples in the requested time range ---
  const moov = mp4.getBox('moov')
  if (!moov) throw new Error('moov box missing after parse.')

  type TrackWork = { trackInfo: Track; trak: (typeof moov.traks)[number]; samples: Sample[] }
  const trackWork: TrackWork[] = []

  for (const trak of moov.traks) {
    const trackId = trak.tkhd.track_id
    const trackInfo = info.tracks.find(t => t.id === trackId)
    if (!trackInfo || (trackInfo.type !== 'video' && trackInfo.type !== 'audio')) continue

    const allSamples = trak.samples
    if (allSamples.length === 0) continue

    const ts = trackInfo.timescale

    // Walk forward to find the last sync sample (keyframe) at or before startSec
    let startIdx = 0
    for (let i = 0; i < allSamples.length; i++) {
      if (allSamples[i].dts / ts > startSec) break
      if (allSamples[i].is_sync) startIdx = i
    }

    // Collect until we pass endSec (with a small DTS buffer for B‑frame reorder)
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

  // Align track start times for A/V sync: the video track snaps back to its
  // preceding keyframe (potentially seconds before startSec) while audio
  // starts right at startSec. Extend audio backward to the earliest start
  // across tracks so both cover the same span and rebase cleanly to DTS=0.
  let refTimeSec = Number.POSITIVE_INFINITY
  for (const { trackInfo, samples } of trackWork) {
    const t = samples[0].dts / trackInfo.timescale
    if (t < refTimeSec) refTimeSec = t
  }
  for (const tw of trackWork) {
    if (tw.trackInfo.type !== 'audio') continue
    const ts = tw.trackInfo.timescale
    if (tw.samples[0].dts / ts <= refTimeSec) continue
    const allSamples = tw.trak.samples
    const firstIdx = allSamples.indexOf(tw.samples[0])
    if (firstIdx <= 0) continue
    const prepend: Sample[] = []
    for (let i = firstIdx - 1; i >= 0; i--) {
      prepend.push(allSamples[i])
      if (allSamples[i].dts / ts <= refTimeSec) break
    }
    prepend.reverse()
    tw.samples = [...prepend, ...tw.samples]
  }

  onProgress?.(0.2)

  // --- Phase 3: download only the byte range that covers the needed samples ---
  let minOffset = Number.POSITIVE_INFINITY
  let maxOffset = 0
  for (const { samples } of trackWork) {
    for (const s of samples) {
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

  // --- Phase 4: build the output MP4 via addTrack / addSample ---
  const output = createFile()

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

    for (const sample of samples) {
      const off = sample.offset - minOffset
      const bytes = allData.slice(off, off + sample.size)

      output.addSample(newTrackId, bytes, {
        duration: sample.duration,
        dts: sample.dts - firstDts,
        cts: sample.cts - firstDts,
        is_sync: sample.is_sync,
      })
    }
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

  return new Blob([result], { type: 'video/mp4' })
}
