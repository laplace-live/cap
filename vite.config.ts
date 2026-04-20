import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Note: the LAPLACE Cap Helper userscript is built by `helper/` and emitted
// straight into this app's `public/` directory (see `helper/vite.config.ts`).
// Vite auto-serves `public/*` at the root URL in both `dev` and `build`,
// so `/laplace-cap-helper.user.js` and `/laplace-cap-helper.meta.js` Just
// Work without any plugin glue here.

export default defineConfig({
  plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react(), tailwindcss()],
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
