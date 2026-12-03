import { execSync } from 'node:child_process'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Which BrainWaves this is: the commit it was built from (GIT_SHA from the Docker build, else
// git), and when. The app compares it with the server's /version.json and with GitHub.
const sha =
  process.env.GIT_SHA?.trim() ||
  (() => {
    try {
      return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    } catch {
      return 'dev'
    }
  })()
const builtAt = new Date().toISOString()
/** /version.json: what the server serves now (an open app may be older). */
const versionFile = (): Plugin => ({
  name: 'bw-version',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ sha, builtAt }) })
  },
})

const host = process.env.TAURI_DEV_HOST

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  plugins: [react(), versionFile()],
  define: { __BUILD_SHA__: JSON.stringify(sha), __BUILD_TIME__: JSON.stringify(builtAt) },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
    // In a browser, the core runs as `pnpm core` (bw-devserver) and is reached through /api.
    proxy: { '/api': { target: 'http://127.0.0.1:1430', changeOrigin: false } },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari13',
    minify: !process.env.TAURI_ENV_DEBUG ? 'esbuild' : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    // The app, and the table's screen (a popup window the DM puts on a TV).
    rollupOptions: { input: { main: 'index.html', screen: 'screen.html' } },
  },
})
