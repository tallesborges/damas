/**
 * Service Worker: guarda os arquivos do jogo para ele abrir sem internet.
 *
 * Só grava durante a instalação, e só a lista fechada que o build escreve em `__FILES__`, pedida
 * sem cookies. Nenhuma resposta de uso passa pelo cache: nem /api, nem links de sala.
 */
export {}
declare const self: ServiceWorkerGlobalScope
/** Endereço e hash de cada arquivo. O build preenche; veja vite.config.ts. */
declare const __FILES__: [url: string, integrity: string][]
/** Muda quando muda qualquer arquivo da lista ou este código. */
declare const __VERSION__: string

const PREFIX = 'damas-'
const CACHE = PREFIX + __VERSION__
const SHELL = '/'
/** Com sinal fraco, não vale esperar a rede mais do que isto para abrir a página. */
const PATIENCE = 4000

const files = __FILES__
const paths = new Set(files.map(([url]) => url))

/**
 * O hash é indispensável: para um arquivo que não existe, o servidor responde 200 com a página
 * inicial. Sem conferir, uma visita no meio de uma publicação guardaria um jogo quebrado.
 */
async function store() {
  const cache = await caches.open(CACHE)
  try {
    await cache.addAll(
      files.map(([url, integrity]) => new Request(url, { integrity, cache: 'no-cache', credentials: 'omit' })),
    )
  } catch (error) {
    await caches.delete(CACHE)
    throw error
  }
}

/** Fica também a versão anterior, para uma página que ainda está aberta com ela. */
async function tidy() {
  const old = (await caches.keys()).filter((key) => key.startsWith(PREFIX) && key !== CACHE)
  await Promise.all(old.slice(0, -1).map((key) => caches.delete(key)))
}

async function stored(path: string): Promise<Response | undefined> {
  const cache = await caches.open(CACHE)
  return (await cache.match(path, { ignoreVary: true })) ?? (await caches.match(path, { ignoreVary: true }))
}

/** Com internet, a página é sempre a mais nova. Sem internet, a guardada. */
async function page(request: Request): Promise<Response> {
  const live = fetch(request).then((response) => {
    if (response.status >= 400) throw new Error(`resposta ${response.status}`)
    return response
  })
  const late = new Promise<never>((_, reject) => setTimeout(reject, PATIENCE, new Error('rede lenta')))
  try {
    return await Promise.race([live, late])
  } catch {
    return (await stored(SHELL)) ?? fetch(request)
  }
}

self.addEventListener('install', (event) => event.waitUntil(store().then(() => self.skipWaiting())))
self.addEventListener('activate', (event) => event.waitUntil(tidy().then(() => self.clients.claim())))

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate') event.respondWith(page(request))
  else if (paths.has(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith(stored(url.pathname).then((hit) => hit ?? fetch(request)))
  }
})
