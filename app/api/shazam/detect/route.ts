import { type NextRequest, NextResponse } from 'next/server'

export async function POST(request: NextRequest) {
  try {
    const arrayBuffer = await request.arrayBuffer()
    if (!arrayBuffer.byteLength) {
      return NextResponse.json({ error: 'No audio data provided' }, { status: 400 })
    }

    const langParam = request.nextUrl.searchParams.get('lang') || 'en-US'
    const [lang, country] = langParam.includes('-') ? langParam.split('-') : [langParam, 'US']

    const { Shazam, s16LEToSamplesArray } = await import('shazam-api')

    const raw = new Uint8Array(arrayBuffer)
    const samples = s16LEToSamplesArray(raw)
    const shazam = new Shazam()

    const origUrl = shazam.endpoint.url.bind(shazam.endpoint)
    shazam.endpoint.url = () => origUrl().replace('/en/US/', `/${lang}/${country}/`)
    const origHeaders = shazam.endpoint.headers.bind(shazam.endpoint)
    shazam.endpoint.headers = () => ({ ...origHeaders(), 'Accept-Language': lang })

    const result = await shazam.fullRecognizeSong(samples)

    if (!result || !result.track) {
      return NextResponse.json({ match: null })
    }

    return NextResponse.json({ match: result.track })
  } catch (err) {
    console.error('Shazam detect error:', err)
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
