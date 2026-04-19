/**
 * Format milliseconds into h:mm:ss.mmm.
 * Hours are always shown (e.g. 0:00:12.847).
 */
export function formatTimestamp(ms: number): string {
  const rounded = Math.round(ms)
  const totalSec = Math.floor(rounded / 1000)
  const frac = rounded % 1000
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(frac).padStart(3, '0')}`
}

/**
 * Return the main time string and the millisecond suffix as separate parts,
 * so callers can style them independently.
 */
export function formatTimestampParts(ms: number): { time: string; ms: string } {
  const rounded = Math.round(ms)
  const totalSec = Math.floor(rounded / 1000)
  const frac = rounded % 1000
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  return {
    time: `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
    ms: `.${String(frac).padStart(3, '0')}`,
  }
}

/**
 * Format seconds into h:mm:ss.mmm. Clamps negative values to 0.
 */
export function formatTime(seconds: number): string {
  return formatTimestamp(Math.max(0, seconds) * 1000)
}

/**
 * Return parts for seconds (convenience wrapper around formatTimestampParts).
 */
export function formatTimeParts(seconds: number) {
  return formatTimestampParts(Math.max(0, seconds) * 1000)
}

/**
 * Format milliseconds into human-readable duration (e.g., "2m 30s").
 */
export function formatDuration(ms: number): string {
  const totalSec = Math.round(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return m > 0 ? `${m}m ${s}s` : `${s}s`
}

/**
 * Parse a time string like "m:ss", "h:mm:ss", or raw seconds into total seconds.
 * Supports decimal seconds (e.g., "1:30.5" → 90.5).
 * Returns null for invalid input.
 */
export function parseTimeInput(input: string): number | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  const parts = trimmed.split(':')
  if (parts.length === 0 || parts.length > 3) return null

  const nums = parts.map(Number)
  if (nums.some(n => !Number.isFinite(n) || n < 0)) return null

  if (parts.length === 3) return nums[0] * 3600 + nums[1] * 60 + nums[2]
  if (parts.length === 2) return nums[0] * 60 + nums[1]
  return nums[0]
}
