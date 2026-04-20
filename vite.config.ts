import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Expose the userscript built by `helper/` at well-known root paths so users
// can install via `http://localhost:5001/laplace-cap-helper.user.js` and
// Tampermonkey can poll `…/laplace-cap-helper.meta.js` for updates.
//
// In dev (`vite`)   → served via middleware from `helper/dist/`.
// In build (`vite build`) → emitted as build assets into the parent `dist/`.
function helperUserscriptPlugin(): Plugin {
  const helperDist = path.resolve(import.meta.dirname, './helper/dist')
  const files: Record<string, string> = {
    '/laplace-cap-helper.user.js': path.join(helperDist, 'laplace-cap-helper.user.js'),
    '/laplace-cap-helper.meta.js': path.join(helperDist, 'laplace-cap-helper.meta.js'),
  }
  return {
    name: 'laplace-cap-helper-userscript',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0]
        if (!url || !files[url]) return next()
        const file = files[url]
        if (!existsSync(file)) {
          res.statusCode = 503
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(`LAPLACE Cap Helper userscript is not built yet.\nRun: bun run helper:build\nExpected at: ${file}\n`)
          return
        }
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const [route, file] of Object.entries(files)) {
        if (!existsSync(file)) {
          this.warn(
            `Helper userscript missing at ${file} — run "bun run helper:build" before "vite build" so ${route} is published.`
          )
          continue
        }
        this.emitFile({
          type: 'asset',
          fileName: route.replace(/^\//, ''),
          source: readFileSync(file),
        })
      }
    },
  }
}

export default defineConfig({
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    helperUserscriptPlugin(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 5001,
  },
  preview: {
    port: 5001,
  },
})
