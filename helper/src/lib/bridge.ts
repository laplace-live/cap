import type { Bridge, CommandHandler, Logger, Reply } from './types'

import { ALLOWED_ORIGINS, NS, VERSION } from './const'
import { createLogger } from './logger'
import { pageWindow } from './pageWindow'

function rawSend(target: Window, origin: string, payload: Record<string, unknown>, log: Logger) {
  try {
    target.postMessage({ ns: NS, ...payload }, origin)
  } catch (err) {
    log('postMessage failed', err)
  }
}

/**
 * Boot the postMessage transport for one adapter. The returned `Bridge`
 * is the only API surface adapters need — they don't touch
 * `pageWindow.addEventListener('message', …)` or the message envelope
 * themselves.
 *
 * Built-in commands (always handled by the bridge, before any adapter
 * setup completes):
 *   - `ping` → `{ ok: true, version, ready }`
 *
 * Built-in notifications (sent automatically):
 *   - `ready` (the first time `markReady()` is called)
 */
export function startBridge(adapterId: string): Bridge {
  const log = createLogger(adapterId)
  const handlers = new Map<string, CommandHandler>()
  let ready = false

  const notify: Bridge['notify'] = (type, payload) => {
    if (pageWindow.parent && pageWindow.parent !== pageWindow) {
      // Parent origin is unknown from this cross-origin context, so we
      // use '*'. The payload is namespaced + carries no secrets, so this
      // is safe.
      rawSend(pageWindow.parent, '*', { type, ...(payload ?? {}) }, log)
    }
  }

  const markReady: Bridge['markReady'] = () => {
    if (ready) return
    ready = true
    log('marked ready, announcing to parent')
    notify('ready', { version: VERSION })
  }

  const register: Bridge['register'] = (type, handler) => {
    if (handlers.has(type)) log(`overriding handler for "${type}"`)
    handlers.set(type, handler)
  }

  // Built-in: respond to `ping` even before the adapter completes setup,
  // so the parent can detect the helper as soon as the script loads.
  register('ping', (_data, reply) => {
    reply({ ok: true, version: VERSION, ready })
  })

  function onMessage(e: MessageEvent) {
    const data = e.data as Record<string, unknown> | null | undefined
    if (!data || typeof data !== 'object' || (data as { ns?: unknown }).ns !== NS) return
    if (!ALLOWED_ORIGINS.has(e.origin)) {
      log('rejected message from origin', e.origin)
      return
    }
    const type = String((data as { type?: unknown }).type ?? '')
    const id = (data as { id?: unknown }).id
    const reply: Reply = extra => {
      if (e.source) {
        rawSend(e.source as Window, e.origin, { type: `${type}:reply`, id, ...extra }, log)
      }
    }
    const handler = handlers.get(type)
    if (!handler) {
      reply({ ok: false, error: `unknown type: ${type}` })
      return
    }
    Promise.resolve()
      .then(() => handler(data, reply))
      .catch(err => reply({ ok: false, error: String(err) }))
  }

  // Listen on the *page's* window so we receive events regardless of
  // Tampermonkey's sandbox / page-context mode.
  pageWindow.addEventListener('message', onMessage, false)

  return { log, register, markReady, notify }
}
