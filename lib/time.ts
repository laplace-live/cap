/**
 * Format milliseconds into h:mm:ss or m:ss.
 * When showHours is omitted, hours are shown only if the value is >= 1 hour.
 */
export function formatTimestamp(ms: number, showHours?: boolean): string {
  const totalSec = Math.floor(ms / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (showHours ?? h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * Format seconds into h:mm:ss or m:ss, auto-detecting hours.
 * Clamps negative values to 0.
 */
export function formatTime(seconds: number): string {
  return formatTimestamp(Math.max(0, seconds) * 1000)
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
