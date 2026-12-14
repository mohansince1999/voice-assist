import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { defineConfig, type Plugin } from 'vite'

/**
 * Production Content-Security-Policy. Scripts, styles, fonts and images may
 * only come from the app itself, so the build cannot load anything from the
 * internet. `connect-src` stays open to http(s) because the Ollama URL is
 * user-configurable (localhost by default, optionally a LAN host).
 * Dev mode is left alone: Vite's HMR needs inline scripts and websockets.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'mla-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
          (m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`,
        )
        const policy = [
          "default-src 'self'",
          `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`,
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' blob: data:",
          "media-src 'self' blob:",
          "font-src 'self'",
          "connect-src 'self' http: https:",
          "worker-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'none'",
        ].join('; ')
        return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`)
      },
    },
  }
}

// Ollama allows localhost/127.0.0.1 origins by default, so the browser talks
// to it directly — no proxy or backend involved.
export default defineConfig({
  // Relative asset paths: dist/ works from any folder or static server (e.g. Apache at /demo/ollama/dist/).
  base: './',
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  // The Piper voice worker is an ES module (it imports onnxruntime-web).
  worker: { format: 'es' },
  // Pre-bundling would move onnxruntime-web away from its wasm file in dev.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  server: { host: 'localhost', port: 5173 },
  preview: { host: 'localhost', port: 4173 },
})
