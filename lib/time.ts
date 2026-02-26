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
