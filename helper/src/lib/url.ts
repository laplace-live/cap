/**
 * Match a URL against a userscript-style glob where `*` is the only
 * special character. Tampermonkey already filters which pages the script
 * runs on (via the `@match` header), so this is purely used at runtime
 * to pick *which* adapter handles the current URL when several are
 * registered.
 */
export function urlMatches(pattern: string, url: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^${escaped.replace(/\*/g, '.*')}$`)
  return re.test(url)
}
