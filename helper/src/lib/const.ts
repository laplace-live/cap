import { GM_info } from '$'

/** Namespace tag attached to every postMessage payload, both directions. */
export const NS = 'laplace-cap'

/**
 * Userscript version, sourced from the `// @version` header that
 * vite-plugin-monkey generates from `helper/package.json`. Importing
 * `GM_info` from `$` lets vite-plugin-monkey track the dependency and add
 * the matching `@grant`.
 */
export const VERSION = GM_info.script.version

/**
 * Origins the helper will accept commands from. Locked down on purpose so
 * a random page that happens to embed the same target site can't poke at
 * the user's account or trigger unexpected behavior.
 */
export const ALLOWED_ORIGINS = new Set<string>([
  'http://localhost:3000',
  'http://localhost:5001',
  'http://localhost:5173',
  'https://cap.laplace.live',
])
