/**
 * LAPLACE Cap Helper userscript — entry point.
 *
 * The helper exposes a postMessage bridge (see `core/bridge.ts`) that
 * lets the parent editor drive features inside same-origin iframes.
 * The bridge itself is site-agnostic — actual site-specific behavior
 * lives under `sites/`, and each site's URL globs are listed in
 * `sites/manifests.ts` (which doubles as the source of truth for the
 * userscript's `@match` list, see `helper/vite.config.ts`).
 *
 * IMPORTANT: under Tampermonkey's default sandbox, the script's
 * `window` is a wrapper that does NOT see page globals. We use
 * `unsafeWindow` (re-exported as `pageWindow`) end-to-end so the helper
 * works the same whether Tampermonkey runs us in sandbox or
 * page-context mode.
 *
 * Wire-protocol summary (see `core/bridge.ts` for the source of truth):
 *
 *   parent → iframe   { ns: 'laplace-cap', type: '<command>', id?, ...args }
 *   iframe → parent   { ns: 'laplace-cap', type: '<command>:reply', id?, ok, ... }
 *   iframe → parent   { ns: 'laplace-cap', type: 'ready', version }       (proactive)
 */

import { startBridge } from './lib/bridge'
import { VERSION } from './lib/const'
import { urlMatches } from './lib/url'
import { ADAPTERS } from './sites'

function pickAdapter(): (typeof ADAPTERS)[number] | null {
  const url = location.href
  for (const adapter of ADAPTERS) {
    if (adapter.matches.some(pattern => urlMatches(pattern, url))) {
      return adapter
    }
  }
  return null
}

function init(): void {
  const adapter = pickAdapter()
  if (!adapter) {
    // Shouldn't happen in practice — Tampermonkey only injects on URLs
    // listed in the `@match` header (which is itself derived from the
    // adapters' manifests). Log loudly so we notice if the two ever
    // drift apart.
    console.warn(
      `[laplace-cap-helper] no adapter matched ${location.href}; ` + `registered: ${ADAPTERS.map(a => a.id).join(', ')}`
    )
    return
  }

  const bridge = startBridge(adapter.id)
  bridge.log(`v${VERSION} loaded; URL = ${location.href}`)
  Promise.resolve()
    .then(() => adapter.activate(bridge))
    .catch(err => bridge.log('adapter activation failed', err))
}

init()
