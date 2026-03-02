import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {
    const arrayBuffer = await request.arrayBuffer()
    if (!arrayBuffer.byteLength) {
      return NextResponse.json({ error: 'No audio data provided' }, { status: 400 })
    }

    const { Shazam, s16LEToSamplesArray } = await import('shazam-api')

    const raw = new Uint8Array(arrayBuffer)
    const samples = s16LEToSamplesArray(raw)
    const shazam = new Shazam()
    const result = await shazam.recognizeSong(samples)

    if (!result) {
      return NextResponse.json({ match: null })
    }

    return NextResponse.json({
      match: {
        title: result.title,
        artist: result.artist,
        album: result.album,
        year: result.year,
      },
    })
  } catch (err) {
    console.error('Shazam detect error:', err)
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
