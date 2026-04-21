/**
 * Lightweight site descriptors with zero runtime dependencies. Imported
 * by:
 *
 *   - `helper/vite.config.ts` at build time → flattened into the
 *     userscript's `@match` list so Tampermonkey injects on the right
 *     pages.
 *   - `helper/src/main.ts` at runtime → picks the right adapter for the
 *     current `location.href`.
 *
 * Each manifest must stay free of `unsafeWindow` / `GM_*` / DOM imports
 * so it can be evaluated under Node during config loading.
 */
export interface SiteManifest {
  /** Stable identifier; matches the adapter's `id`. */
  id: string
  /** URL globs (`*` is the only special character). */
  matches: string[]
}

export const SITE_MANIFESTS: SiteManifest[] = [
  {
    id: 'bilibili',
    matches: [
      // Main VOD player iframe.
      'https://player.bilibili.com/player.html*',
      // Mobile fallback that the player.html bootstrap redirects to on
      // phones.
      'https://www.bilibili.com/blackboard/webplayer/mbplayer.html*',
    ],
  },
]
