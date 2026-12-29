/**
 * Uso: bun run test:offline. Com BROWSER=webkit, o motor do Safari.
 * Sobe um servidor próprio, desliga de verdade, troca de versão e reabre o navegador entre as etapas.
 * Com BASE_URL, testa o site publicado: a visita com rede e a reabertura com toda a rede do navegador cortada.
 */
import { cp, mkdir, rm } from 'node:fs/promises'
import { Browser, output } from './cli'
import type { Step } from './offline'

const PORT = 8799
const LIVE = process.env.BASE_URL
const BASE = LIVE ?? `http://localhost:${PORT}`
const engine = process.env.BROWSER ?? 'chrome'
const root = `${output}/offline`
const profile = `${root}/perfil-${engine}`
const shots = `${output}/telas-offline-${engine}${LIVE ? '-publicado' : ''}`

await rm(root, { recursive: true, force: true })
await mkdir(root, { recursive: true })
await mkdir(shots, { recursive: true })
const contextOptions = { locale: 'pt-BR', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
await Bun.write(`${root}/celular.json`, JSON.stringify({ browser: { contextOptions } }))
// Um proxy que não existe corta a rede do navegador inteiro, service worker incluído.
const launchOptions = { proxy: { server: 'http://127.0.0.1:9' } }
await Bun.write(`${root}/celular-sem-rede.json`, JSON.stringify({ browser: { contextOptions, launchOptions } }))

function build(name: string, options: string[] = [], env: Record<string, string> = {}): string {
  const out = `${root}/${name}`
  const done = Bun.spawnSync(['bunx', 'vite', 'build', '--outDir', out, ...options], { env: { ...process.env, ...env } })
  if (!done.success) throw new Error(done.stderr.toString())
  return out
}

const answers = () => fetch(BASE).then((r) => r.ok, () => false)

async function serve(assets: string) {
  if (await answers()) throw new Error(`a porta ${PORT} já está em uso`)
  const wrangler = Bun.spawn(
    ['node_modules/.bin/wrangler', 'dev', '--port', String(PORT), '--assets', assets, '--persist-to', `${root}/estado`, '--show-interactive-dev-session=false'],
    { stdout: 'ignore', stderr: 'ignore' },
  )
  while (!(await answers())) await Bun.sleep(200)
  return async () => {
    wrangler.kill('SIGTERM')
    await wrangler.exited
    while (await answers()) await Bun.sleep(100)
    console.log('-- servidor desligado')
  }
}

const browser = new Browser('damas-offline', 'tests/offline.ts')
const open = (device = 'celular', where = profile) =>
  browser.open(`--browser=${engine}`, '--persistent', `--profile=${where}`, `--config=${root}/${device}.json`)

async function run(step: Step) {
  if (await browser.run(BASE, shots, step)) return
  browser.close()
  throw new Error(`a etapa ${step} falhou`)
}

async function visit(step: Step, device?: string) {
  open(device)
  await run(step)
  browser.close()
}

if (LIVE) {
  await visit('primeira-visita')
  await visit('sem-servidor', 'celular-sem-rede')
  process.exit(0)
}

const first = build('v1')
const partial = `${root}/v1-parcial`
await cp(first, partial, { recursive: true })
for (const file of new Bun.Glob('assets/thinker-*.js').scanSync(partial)) await rm(`${partial}/${file}`)
const second = build('v2', ['--minify', 'false'])
// O servidor responde 200 com a página inicial no lugar do arquivo que falta, como em produção.
const broken = `${root}/v3`
await cp(build('v3-inteira', [], { VITE_SITE_URL: 'http://outra.versao' }), broken, { recursive: true })
for (const file of new Bun.Glob('assets/index-*.js').scanSync(broken)) await rm(`${broken}/${file}`)

let stop = async () => {}
try {
  // Só esta visita troca de servidor com a página aberta, em um perfil à parte.
  stop = await serve(partial)
  open('celular', `${profile}-publicando`)
  await run('publicando')
  await stop()
  stop = await serve(first)
  await run('publicado')
  browser.close()

  await visit('primeira-visita')
  await stop()
  await visit('sem-servidor')

  stop = await serve(second)
  await visit('versao-nova')
  await stop()
  await visit('versao-nova-sem-servidor')

  stop = await serve(broken)
  await visit('publicacao-quebrada')
  await stop()
  await visit('publicacao-quebrada-sem-servidor')
} catch (error) {
  console.error(String(error))
  await stop()
  process.exit(1)
}
