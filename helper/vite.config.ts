import path from 'node:path'
import { defineConfig } from 'vite'
import monkey from 'vite-plugin-monkey'

import pkg from './package.json' with { type: 'json' }
import { SITE_MANIFESTS } from './src/sites/manifests'

// Production URL the userscript is served from. Update if the deployment
// changes — both browser-install and `@updateURL` resolve to this.
const PROD_HOST = 'https://cap.laplace.live'
const FILE_NAME = 'laplace-cap-helper.user.js'
const META_FILE_NAME = 'laplace-cap-helper.meta.js'

// Emit straight into the parent app's `public/` directory. Vite serves
// `public/*` verbatim at the root URL in dev *and* copies it into `dist/`
// on build, so this single output path covers both `bun run dev` and
// `bun run build` without any custom plugin glue in the parent project.
const PARENT_PUBLIC_DIR = path.resolve(import.meta.dirname, '../public')

// Single source of truth: the same `matches` arrays that the runtime
// uses to pick an adapter (see `src/sites/manifests.ts`) become the
// userscript's `@match` list. Adding a site only requires editing
// manifests.ts plus dropping in a new adapter under `src/sites/`.
const MATCH_PATTERNS = SITE_MANIFESTS.flatMap(m => m.matches)

export default defineConfig({
  // `outDir` is shared with the parent app's static-asset directory, so we
  // intentionally allow writing outside the helper package and disable the
  // pre-build `emptyOutDir` clean (which would wipe favicon.svg etc.).
  build: {
    outDir: PARENT_PUBLIC_DIR,
    emptyOutDir: false,
  },
  plugins: [
    monkey({
      entry: 'src/main.ts',
      userscript: {
        name: 'LAPLACE Cap Helper',
        namespace: 'live.laplace.cap.helper',
        version: pkg.version,
        description: pkg.description,
        author: 'LAPLACE Cap',
        license: 'AGPL-3.0',
        icon: `${PROD_HOST}/favicon.svg`,
        match: MATCH_PATTERNS,
        // Inject before the page bundle so our `message` listener is
        // registered before the parent has a chance to ping.
        'run-at': 'document-start',
        homepage: PROD_HOST,
        supportURL: `${PROD_HOST}/editor`,
        updateURL: `${PROD_HOST}/${META_FILE_NAME}`,
        downloadURL: `${PROD_HOST}/${FILE_NAME}`,
      },
      build: {
        fileName: FILE_NAME,
        // Generate a tiny `.meta.js` (header only) that Tampermonkey can
        // poll for cheap version checks instead of redownloading the full
        // bundle every time.
        metaFileName: META_FILE_NAME,
      },
    }),
  ],
})
