import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Fora do cache offline: só servem para prévia de link, ícone de atalho e configuração. */
const ONLINE_ONLY = new Set(['/sw.js', '/_headers', '/convite.png', '/icone-180.png'])

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data)

/** Escreve em sw.js a lista dos arquivos prontos, com o hash de cada um, e a versão. */
function offline(): Plugin {
  let out = ''
  return {
    name: 'damas-offline',
    apply: 'build',
    configResolved: (config) => {
      out = resolve(config.root, config.build.outDir)
    },
    closeBundle: async () => {
      const names = (await readdir(out, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
        .map((entry) => join(entry.parentPath, entry.name).slice(out.length))
        .filter((path) => !ONLINE_ONLY.has(path))
        .sort()
      const files = await Promise.all(
        names.map(async (path) => {
          const integrity = `sha256-${sha256(await readFile(out + path)).digest('base64')}`
          return [path === '/index.html' ? '/' : path, integrity]
        }),
      )
      const list = JSON.stringify(files)
      const code = await readFile(`${out}/sw.js`, 'utf8')
      const version = sha256(code + list).digest('hex').slice(0, 12)
      const filled = code.replaceAll('__FILES__', () => list).replaceAll('__VERSION__', JSON.stringify(version))
      if (filled === code || /^\s*(import|export)\b/m.test(filled)) throw new Error('sw.js saiu do build em formato inesperado')
      await writeFile(`${out}/sw.js`, filled)
      console.log(`offline: versão ${version}, ${files.length} arquivos`)
    },
  }
}

export default defineConfig({
  plugins: [react(), offline()],
  build: {
    target: 'es2022',
    rollupOptions: {
      input: { index: 'index.html', sw: 'src/offline/sw.ts' },
      output: { entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') },
    },
  },
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true } } },
})
