/**
 * Get the duration of a media file (audio or video) using the browser's
 * built-in HTMLMediaElement decoder.  Works for every format the browser
 * can play — MP4, M4A, MP3, WAV, FLAC, WebM, OGG, etc.
 *
 * Returns duration in **seconds**.
 */
export function getMediaDuration(file: File): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const el = file.type.startsWith('video/') ? document.createElement('video') : document.createElement('audio')

    const cleanup = () => {
      el.removeAttribute('src')
      el.load()
      URL.revokeObjectURL(url)
    }

    el.preload = 'metadata'

    el.addEventListener(
      'loadedmetadata',
      () => {
        const dur = el.duration
        cleanup()
        if (!Number.isFinite(dur) || dur <= 0) {
          reject(new Error('Could not determine media duration'))
        } else {
          resolve(dur)
        }
      },
      { once: true }
    )

    el.addEventListener(
      'error',
      () => {
        cleanup()
        reject(new Error('Failed to load media metadata'))
      },
      { once: true }
    )

    el.src = url
  })
}

const MP4_EXTENSIONS = new Set(['.mp4', '.m4a', '.m4v', '.mov'])

export function isMp4Like(file: File): boolean {
  const name = file.name.toLowerCase()
  return MP4_EXTENSIONS.has(name.slice(name.lastIndexOf('.')))
}
