import type { SiteAdapter } from '../lib/types'

import { bilibiliAdapter } from './bilibili'

/**
 * All registered site adapters, in priority order. The runtime entry
 * point picks the *first* adapter whose `matches` covers the current
 * `location.href`.
 *
 * Adding a new site:
 *   1. Add the URL globs to `sites/manifests.ts` (so the userscript's
 *      `@match` header picks them up at build time).
 *   2. Implement a `SiteAdapter` in `sites/<name>.ts`.
 *   3. List the adapter here.
 */
export const ADAPTERS: SiteAdapter[] = [bilibiliAdapter]
