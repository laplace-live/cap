/**
 * Lightweight canvas-based waveform renderer.
 * Draws peak data as a filled polygon path on a <canvas>, handling
 * retina scaling, progressive throttled updates, viewport-aware
 * rendering, and resize.
 */

export type WaveformColors = {
  wave?: string
}

export type VisibleRange = {
  start: number
  end: number
}

const DEFAULT_COLORS: Required<WaveformColors> = {
  wave: 'rgba(128, 128, 128, 0.3)',
}

/**
 * Draw peaks as a filled polygon on a canvas.
 * When `range` is provided, only the peaks within [start, end]
 * (fractions 0..1) are drawn, filling the full canvas width.
 * This allows a viewport-sized canvas to render a zoomed-in
 * portion at full retina resolution.
 */
export function drawPeaks(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  peaks: Float32Array,
  colors?: WaveformColors,
  range?: VisibleRange
) {
  if (peaks.length === 0) return

  const MAX_CANVAS_DIM = 16000
  const rawDpr = window.devicePixelRatio || 1
  const { width: w, height: h } = canvas.getBoundingClientRect()
  if (w === 0 || h === 0) return

  const dpr = Math.min(rawDpr, MAX_CANVAS_DIM / Math.max(w, h))
  const bufW = Math.round(w * dpr)
  const bufH = Math.round(h * dpr)
  const resized = canvas.width !== bufW || canvas.height !== bufH
  if (resized) {
    canvas.width = bufW
    canvas.height = bufH
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  if (!resized) ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = colors?.wave ?? DEFAULT_COLORS.wave

  const half = h / 2
  const rs = range ? Math.max(0, range.start) : 0
  const re = range ? Math.min(1, range.end) : 1
  const firstIdx = Math.floor(rs * peaks.length)
  const lastIdx = Math.min(Math.ceil(re * peaks.length), peaks.length)
  const count = lastIdx - firstIdx
  if (count <= 0) return

  const step = w / count

  ctx.beginPath()
  ctx.moveTo(0, half)

  for (let i = 0; i < count; i++) {
    const x = i * step + step / 2
    ctx.lineTo(x, half - peaks[firstIdx + i] * half)
  }

  ctx.lineTo(w, half)

  for (let i = count - 1; i >= 0; i--) {
    const x = i * step + step / 2
    ctx.lineTo(x, half + peaks[firstIdx + i] * half)
  }

  ctx.closePath()
  ctx.fill()
}

/**
 * Creates a throttled render scheduler that batches peak updates
 * into `requestAnimationFrame` calls, skipping intermediate
 * redraws when they arrive faster than `minInterval` ms.
 *
 * `setRange` triggers a synchronous draw so viewport-locked
 * canvases update without a frame delay.
 */
export function createPeakScheduler(canvas: HTMLCanvasElement, colors?: WaveformColors, minInterval = 200) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D context unavailable')

  let rafId = 0
  let lastRenderTime = 0
  let currentPeaks: Float32Array | null = null
  let currentRange: VisibleRange | undefined

  const draw = () => {
    if (currentPeaks) drawPeaks(ctx, canvas, currentPeaks, colors, currentRange)
  }

  const schedule = (peaks: Float32Array, throttle: boolean) => {
    currentPeaks = peaks
    if (throttle) {
      const now = performance.now()
      if (now - lastRenderTime < minInterval) return
      lastRenderTime = now
    }
    cancelAnimationFrame(rafId)
    rafId = requestAnimationFrame(draw)
  }

  const setRange = (range?: VisibleRange) => {
    if (currentRange?.start === range?.start && currentRange?.end === range?.end) return
    currentRange = range
    cancelAnimationFrame(rafId)
    draw()
  }

  const dispose = () => {
    cancelAnimationFrame(rafId)
    currentPeaks = null
  }

  return { schedule, setRange, draw, dispose }
}
