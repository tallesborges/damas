import { type ApiError, cleanName, parseCode, PASSWORD_MAX, PASSWORD_MIN, randomCode } from '../shared/protocol'
import { LOBBY, type Lobby } from './lobby'
import { network } from './network'
import type { Room } from './room'

export { Lobby } from './lobby'
export { Room } from './room'

export interface Env {
  ASSETS: Fetcher
  ROOM: DurableObjectNamespace<Room>
  LOBBY: DurableObjectNamespace<Lobby>
  CREATE_LIMIT: RateLimit
  API_LIMIT: RateLimit
  LIST_LIMIT: RateLimit
}

const COOKIE_DAYS = 400
const STATUS: Record<ApiError, number> = {
  'nome-obrigatorio': 400,
  'senha-curta': 400,
  'pedido-invalido': 400,
  'senha-obrigatoria': 401,
  'senha-incorreta': 401,
  'sala-inexistente': 404,
  'sala-cheia': 409,
  'muitas-tentativas': 429,
  'sem-cookie': 428,
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  })
}

const fail = (error: ApiError) => json({ error }, STATUS[error])

const hex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

/**
 * Cada navegador tem um segredo aleatório em cookie HttpOnly. A sala guarda só o hash dele,
 * diferente em cada sala, e é esse hash que prova quem é dono de um assento.
 */
function device(request: Request, url: URL) {
  const secure = url.protocol === 'https:'
  const name = secure ? '__Host-damas' : 'damas'
  const found = (request.headers.get('Cookie') ?? '')
    .split(';')
    .map((part) => part.trim().split('='))
    .find(([key, value]) => key === name && /^[0-9a-f]{64}$/.test(value ?? ''))?.[1]
  const secret = found ?? hex(crypto.getRandomValues(new Uint8Array(32)))
  return {
    known: found !== undefined,
    cookie: `${name}=${secret}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_DAYS * 86400}${secure ? '; Secure' : ''}`,
    keyFor: async (code: string) =>
      hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${code}:${secret}`))),
  }
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return null
  const text = await request.text()
  if (text.length > 2000) return null
  try {
    const body: unknown = JSON.parse(text)
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)

    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) return json({ error: 'pedido-invalido' }, 403)

    const [, , resource, rawCode, action] = url.pathname.split('/')
    const listing = resource === 'rooms' && rawCode === undefined && request.method === 'GET'
    // A lista se atualiza sozinha em toda página inicial aberta: com limite próprio, ela não gasta o das partidas.
    const ip = request.headers.get('CF-Connecting-IP') ?? 'local'
    const limiter = listing ? env.LIST_LIMIT : env.API_LIMIT
    if (!(await limiter.limit({ key: ip })).success) return fail('muitas-tentativas')

    if (listing) return json({ rooms: await env.LOBBY.getByName(LOBBY).list() })
    if (resource !== 'rooms') return json({ error: 'pedido-invalido' }, 404)
    const me = device(request, url)

    // Só ocupa um assento quem já provou que guarda o cookie. Se a resposta se perdesse depois de
    // ocupar a vaga, ninguém mais conseguiria usá-la. O navegador repete o pedido uma vez.
    if (request.method === 'POST' && !me.known) {
      return json({ error: 'sem-cookie' }, STATUS['sem-cookie'], { 'Set-Cookie': me.cookie })
    }

    if (rawCode === undefined) {
      if (request.method !== 'POST') return json({ error: 'pedido-invalido' }, 405)
      if (!(await env.CREATE_LIMIT.limit({ key: ip })).success) return fail('muitas-tentativas')
      const body = await readBody(request)
      if (!body) return fail('pedido-invalido')
      const name = cleanName(body.name)
      if (!name) return fail('nome-obrigatorio')
      const password = typeof body.password === 'string' && body.password !== '' ? body.password : null
      if (password !== null && password.length < PASSWORD_MIN) return fail('senha-curta')
      if (password !== null && password.length > PASSWORD_MAX) return fail('pedido-invalido')
      // Páginas anteriores à lista não mandam `listed` nem avisam que a sala aparece: elas criam salas privadas.
      const listed = body.listed === true
      for (;;) {
        const code = randomCode()
        const created = await env.ROOM.getByName(code).open(code, await me.keyFor(code), name, password, listed)
        if (created) return json({ code }, 201, { 'Set-Cookie': me.cookie })
      }
    }

    const code = parseCode(rawCode)
    if (!code) return fail('sala-inexistente')
    const room = env.ROOM.getByName(code)
    const key = await me.keyFor(code)

    if (action === undefined && request.method === 'GET') {
      const info = await room.info(key)
      return info ? json(info) : fail('sala-inexistente')
    }

    if (action === 'join' && request.method === 'POST') {
      const body = await readBody(request)
      if (!body) return fail('pedido-invalido')
      const name = cleanName(body.name)
      if (!name) return fail('nome-obrigatorio')
      const password = typeof body.password === 'string' ? body.password.slice(0, PASSWORD_MAX + 1) : ''
      const error = await room.join(key, name, password, network(ip))
      return error ? fail(error) : json({ code }, 200, { 'Set-Cookie': me.cookie })
    }

    if (action === 'ws' && request.method === 'GET') {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'pedido-invalido' }, 426)
      if (!origin || !me.known) return json({ error: 'pedido-invalido' }, 403)
      const headers = new Headers(request.headers)
      headers.set('X-Seat-Key', key)
      return room.fetch(new Request(request, { headers }))
    }

    return json({ error: 'pedido-invalido' }, 404)
  },
} satisfies ExportedHandler<Env>
