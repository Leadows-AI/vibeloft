import { resolve } from 'node:path'
import { defineConfig, runnerImport, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Chizmo's format guide as a plain file next to its page, for the links in its AI panel.
const guide = async (): Promise<string> =>
  (await runnerImport<typeof import('./src/renderer/chizmo/src/guide')>(resolve('src/renderer/chizmo/src/guide.ts'))).module.instructions()
const chizmoGuide: Plugin = {
  name: 'chizmo-guide',
  configureServer(server) {
    server.middlewares.use('/chizmo/ai-guide.txt', async (_req, res) => {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end(await guide())
    })
  },
  async generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'chizmo/ai-guide.txt', source: await guide() })
  }
}

// The React UI, built for the Tauri shell (src-tauri). Chizmo (the diagram editor) is a second page.
export default defineConfig({
  root: 'src/renderer',
  base: './',
  clearScreen: false,
  server: { port: 5199, strictPort: true },
  build: {
    outDir: resolve('out/tauri'),
    emptyOutDir: true,
    minify: true,
    reportCompressedSize: false,
    // elkjs is one large chunk, loaded the first time a diagram is arranged.
    chunkSizeWarningLimit: 1600,
    assetsInlineLimit: (file: string) => (file.includes('material-icon-theme') ? false : undefined),
    rollupOptions: { input: { main: resolve('src/renderer/index.html'), chizmo: resolve('src/renderer/chizmo/index.html') } }
  },
  resolve: { alias: { '@shared': resolve('src/shared') } },
  plugins: [react(), chizmoGuide]
})
