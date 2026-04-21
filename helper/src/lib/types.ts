/** Tagged `console.log` — see `core/logger.ts`. */
export type Logger = (...args: unknown[]) => void

/** Reply callback handed to every command handler. */
export type Reply = (extra: Record<string, unknown>) => void

/**
 * A single command implementation. Receives the raw payload (already
 * validated to have `ns === NS` and an allowed origin) and a `reply`
 * function that posts a correlated `<type>:reply` back to the sender.
 *
 * Handlers may be async. Any thrown error is caught by the bridge and
 * surfaced to the parent as `{ ok: false, error }`.
 */
export type CommandHandler = (data: Record<string, unknown>, reply: Reply) => void | Promise<void>

/**
 * Transport layer exposed to site adapters. The bridge owns the
 * postMessage listener, request/reply correlation, the always-on `ping`
 * command, and the `ready` notification — adapters just register their
 * site-specific commands and call `markReady()` once they're set up.
 */
export interface Bridge {
  /** Adapter-scoped logger (`[laplace-cap-helper:<adapter>]`). */
  log: Logger
  /**
   * Register a command handler. Replaces any previously registered
   * handler for the same `type` (a warning is logged in that case).
   */
  register(type: string, handler: CommandHandler): void
  /**
   * Mark the adapter as ready. Causes subsequent `ping` replies to carry
   * `ready: true` and sends a one-shot `ready` notification to the parent
   * window. Idempotent.
   */
  markReady(): void
  /** Send an arbitrary one-way message to the parent window. */
  notify(type: string, payload?: Record<string, unknown>): void
}

/**
 * A single site integration. The runtime entry point picks the adapter
 * whose `matches` covers the current `location.href` and calls
 * `activate(bridge)`.
 *
 * `matches` are mirrored from `sites/manifests.ts` (the single source of
 * truth that vite.config.ts also reads) so the runtime selection logic
 * uses the same globs as the userscript's `@match` header.
 */
export interface SiteAdapter {
  id: string
  matches: string[]
  /**
   * One-time setup: register commands, inject CSS, find the player, etc.
   * Should ultimately call `bridge.markReady()` when the underlying site
   * has reached a usable state. The bridge stays responsive to `ping`
   * regardless, so adapters are free to take their time here.
   */
  activate(bridge: Bridge): void | Promise<void>
}
