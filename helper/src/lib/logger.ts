import type { Logger } from './types'

/**
 * Build a `console.log` wrapper tagged with a colored
 * `[laplace-cap-helper:<scope>]` prefix. Use one logger per adapter so
 * log lines self-identify when several adapters could plausibly run.
 */
export function createLogger(scope: string): Logger {
  const prefix = `[laplace-cap-helper:${scope}]`
  return (...args: unknown[]) => {
    console.log(`%c${prefix}`, 'color:#10b981;font-weight:bold', ...args)
  }
}
