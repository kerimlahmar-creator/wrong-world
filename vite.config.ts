import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** Puts the program, the styles and the fonts inside index.html, so the whole whiteboard is one file. */
const oneFile: Plugin = {
  name: 'one-file',
  enforce: 'post',
  apply: 'build',
  generateBundle(_, files) {
    const page = files['index.html']
    if (page?.type !== 'asset') return
    let html = String(page.source)
    for (const [name, file] of Object.entries(files)) {
      if (file.type === 'chunk') html = html.replace(new RegExp(`<script[^>]*${file.fileName}[^>]*></script>`), () => `<script type="module">\n${file.code.replace(/<\/script/g, '<\\/script')}</script>`)
      else if (name.endsWith('.css')) html = html.replace(new RegExp(`<link[^>]*${file.fileName}[^>]*>`), () => `<style>\n${String(file.source)}</style>`)
      else continue
      delete files[name]
    }
    page.source = html
  },
}

export default defineConfig({
  base: './',
  plugins: [oneFile],
  server: { port: 5173 },
  preview: { port: 5173 },
  // Left readable, so anyone who opens the page's source can follow it.
  build: { target: 'es2022', minify: false, assetsInlineLimit: 1_000_000, modulePreload: false },
  test: { include: ['tests/**/*.test.ts'] },
})
