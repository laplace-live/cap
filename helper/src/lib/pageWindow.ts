import { unsafeWindow } from '$'

/**
 * The host page's actual `window` object — the one where page scripts
 * assign globals like `window.player`. Under Tampermonkey's default
 * sandbox the script's own `window` is a wrapper that does NOT see those
 * page globals; `unsafeWindow` is the only way to read/write them.
 *
 * Importing `unsafeWindow` from `$` also makes vite-plugin-monkey
 * auto-add `// @grant unsafeWindow` to the userscript header.
 */
export const pageWindow = unsafeWindow as Window & typeof globalThis
