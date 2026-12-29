/**
 * Uso: bun run test:browser. Com BASE_URL, testa o site publicado; com BROWSER=webkit, o motor do Safari.
 * Um nome no fim roda só aquele arquivo: bun run test:browser school. Com SAIDA, grava em outra pasta.
 */
import { mkdir } from 'node:fs/promises'
import { Browser, output } from './cli'

const base = process.env.BASE_URL ?? 'http://localhost:8787'
const engine = process.env.BROWSER ?? 'chrome'
const shots = `${output}/telas-${engine}${process.env.BASE_URL ? '-publicado' : ''}`
await mkdir(shots, { recursive: true })

const everywhere = ['tests/training.ts', 'tests/school.ts', 'tests/browser.ts']
const all = base.startsWith('http://localhost') ? ['tests/open-rooms.ts', ...everywhere] : everywhere
const only = process.argv[2]
const entries = only ? all.filter((entry) => entry.includes(only)) : all
for (const entry of entries) {
  const browser = new Browser('damas', entry)
  browser.open(`--browser=${engine}`)
  const passed = await browser.run(base, shots)
  browser.close()
  if (!passed) process.exit(1)
}
