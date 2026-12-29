/**
 * Testes de caixa-preta do servidor, por HTTP e WebSocket reais.
 * Rode com `bun run dev` em outro terminal, ou aponte BASE_URL para o site publicado.
 * Os testes da lista só rodam no servidor local, para não mostrar salas de teste a quem visita o site.
 * Com PRAZOS=1, espera também os prazos reais da lista e da vaga reservada, por cerca de 11 minutos.
 */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { type ClientMessage, HELD_MINUTES, LEFT, LISTED_MINUTES, type OpenRoom, type RoomInfo, type RoomView, type ServerMessage } from '../src/shared/protocol'
import { type Color, legalMoves } from '../src/shared/rules'

const BASE = process.env.BASE_URL ?? 'http://localhost:8787'
setDefaultTimeout(90_000)

const LOCAL = BASE.startsWith('http://localhost')

interface Answer {
  status: number
  set: string | null
  body: Record<string, unknown>
}

class Person {
  cookie = ''

  /** Como o navegador: guarda o cookie e repete uma vez quando o servidor pede. */
  async call(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
    const first = await this.once(path, body, headers)
    return first.status === 428 ? { ...(await this.once(path, body, headers)), set: first.set } : first
  }

  async once(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
    const res = await fetch(`${BASE}/api/rooms${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Origin: BASE, Cookie: this.cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const set = res.headers.get('Set-Cookie')
    if (set) this.cookie = set.split(';')[0]!
    return { status: res.status, set, body: (await res.json()) as Record<string, unknown> }
  }

  async create(name: string, password?: string, listed?: boolean) {
    let res = await this.call('', { name, password, listed })
    // O limite de criação por endereço vale também para os testes.
    while (res.status === 429) {
      await Bun.sleep(5000)
      res = await this.call('', { name, password, listed })
    }
    expect(res.status).toBe(201)
    return res.body.code as string
  }

  info = async (code: string) => (await this.call(`/${code}`)).body as unknown as RoomInfo
  join = (code: string, name: string, password?: string) => this.call(`/${code}/join`, { name, password })
}

class Line {
  room!: RoomView
  refused: string[] = []
  closed = false
  private wake: (() => void)[] = []

  private constructor(private ws: WebSocket) {
    ws.onmessage = (event) => {
      if (event.data === 'pong') return
      const message = JSON.parse(event.data) as ServerMessage
      this.room = message.room
      if (message.t === 'refused') this.refused.push(message.why)
      for (const wake of this.wake.splice(0)) wake()
    }
    ws.onclose = () => {
      this.closed = true
      for (const wake of this.wake.splice(0)) wake()
    }
  }

  static async open(person: Person, code: string): Promise<Line> {
    const line = new Line(
      new WebSocket(`${BASE.replace(/^http/, 'ws')}/api/rooms/${code}/ws`, {
        headers: { Cookie: person.cookie, Origin: BASE },
      } as unknown as string[]),
    )
    await line.until(() => line.room !== undefined || line.closed)
    return line
  }

  async until(ready: () => boolean) {
    const limit = Date.now() + 8000
    while (!ready()) {
      if (Date.now() > limit) throw new Error('tempo esgotado')
      await Promise.race([new Promise<void>((r) => this.wake.push(r)), Bun.sleep(200)])
    }
  }

  send = (message: ClientMessage | Record<string, unknown>) => this.ws.send(JSON.stringify(message))
  move = (path: number[]) => this.send({ t: 'move', round: this.room.round, ply: this.room.ply, path })
  ping = () => this.ws.send('ping')
  close = () => this.ws.close()
  /** Sai pela seta do topo, de propósito. */
  leave = () => this.ws.close(LEFT)
  /** A conexão some sem despedida, como em um celular bloqueado ou sem sinal. */
  drop = () => (this.ws as unknown as { terminate(): void }).terminate()
}

async function table(password?: string) {
  const ana = new Person()
  const beto = new Person()
  const code = await ana.create('Ana', password)
  expect((await beto.join(code, 'Beto', password)).status).toBe(200)
  const a = await Line.open(ana, code)
  const b = await Line.open(beto, code)
  await a.until(() => a.room.players.b?.online === true)
  return { code, ana, beto, a, b }
}

const upgrade = (person: Person, code: string, origin = BASE) =>
  fetch(`${BASE}/api/rooms/${code}/ws`, {
    headers: {
      Cookie: person.cookie,
      Origin: origin,
      Upgrade: 'websocket',
      Connection: 'Upgrade',
      'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
      'Sec-WebSocket-Version': '13',
    },
  })

describe('salas', () => {
  test('o cookie é HttpOnly e nenhum segredo volta no corpo', async () => {
    const ana = new Person()
    const res = await ana.call('', { name: 'Ana', password: 'jabuticaba' })
    expect(res.set).toContain('HttpOnly')
    expect(res.set).toContain('SameSite=Strict')
    if (!LOCAL) expect(res.set).toMatch(/^__Host-damas=.*; Secure/)
    expect(Object.keys(res.body)).toEqual(['code'])
    const info = JSON.stringify(await ana.info(res.body.code as string))
    expect(info).not.toContain('jabuticaba')
    expect(info).not.toContain(ana.cookie.split('=')[1]!)
  })

  test('abrir o link não ocupa a vaga', async () => {
    const ana = new Person()
    const code = await ana.create('Ana')
    for (let i = 0; i < 3; i++) {
      const page = await fetch(`${BASE}/sala/${code}`, { headers: { 'User-Agent': 'WhatsApp/2.24' } })
      expect(page.status).toBe(200)
      expect(await new Person().info(code)).toEqual({ code, locked: false, full: false, listed: false, room: null })
    }
    expect((await new Person().join(code, 'Beto')).status).toBe(200)
  })

  test('só cabem duas pessoas, e quem já está na sala volta para o mesmo lugar', async () => {
    const { code, ana, beto, a, b } = await table()
    const extra = new Person()
    expect(await extra.join(code, 'Caio')).toMatchObject({ status: 409, body: { error: 'sala-cheia' } })
    expect((await beto.join(code, 'Beto')).status).toBe(200)
    expect((await beto.info(code)).room?.you).toBe('b')
    expect((await ana.info(code)).room?.you).toBe('w')
    expect((await extra.info(code)).room).toBeNull()
    a.close()
    b.close()
  })

  test('quem não guarda cookie não ocupa a vaga', async () => {
    const code = await new Person().create('Ana')
    const beto = new Person()
    const lost = await beto.once(`/${code}/join`, { name: 'Beto' })
    expect(lost).toMatchObject({ status: 428, body: { error: 'sem-cookie' } })
    expect((await beto.info(code)).full).toBe(false)
    expect((await beto.join(code, 'Beto')).status).toBe(200)
  })

  test('duas pessoas tentando a última vaga ao mesmo tempo: só uma entra', async () => {
    const code = await new Person().create('Ana', 'pitanga')
    const all = await Promise.all(['Beto', 'Caio', 'Duda'].map((n) => new Person().join(code, n, 'pitanga')))
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409])
  })

  test('sala inexistente, nome vazio e pedidos malformados são recusados', async () => {
    const p = new Person()
    expect((await p.call('/zzzzzzzz')).status).toBe(404)
    expect((await p.call('/x')).status).toBe(404)
    expect((await p.join('zzzzzzzz', 'Ana')).status).toBe(404)
    expect((await p.call('', { name: '   ' })).body.error).toBe('nome-obrigatorio')
    expect((await p.call('', { name: 'Ana', password: '123' })).body.error).toBe('senha-curta')
    expect((await p.call('', { name: 'Ana' }, { Origin: 'https://outro.example' })).status).toBe(403)
  })
})

describe('senha', () => {
  test('a sala avisa que tem senha, sem revelar nomes, e recusa senha errada ou vazia', async () => {
    const ana = new Person()
    const beto = new Person()
    const code = await ana.create('Ana', 'maracujá 7')
    expect(await beto.info(code)).toEqual({ code, locked: true, full: false, listed: false, room: null })
    expect(await beto.join(code, 'Beto')).toMatchObject({ status: 401, body: { error: 'senha-obrigatoria' } })
    expect(await beto.join(code, 'Beto', 'maracuja 7')).toMatchObject({ status: 401, body: { error: 'senha-incorreta' } })
    expect((await beto.info(code)).full).toBe(false)
    expect((await beto.join(code, 'Beto', 'maracujá 7')).status).toBe(200)
    expect((await beto.info(code)).room?.you).toBe('b')
    // Sala cheia não serve para testar senhas.
    expect((await new Person().join(code, 'Caio', 'errada')).body.error).toBe('sala-cheia')
    expect((await new Person().join(code, 'Caio', 'maracujá 7')).body.error).toBe('sala-cheia')
  })

  test('bloqueia depois de cinco erros, mesmo em paralelo e com a senha certa', async () => {
    const code = await new Person().create('Ana', 'goiabada')
    const tries = await Promise.all(Array.from({ length: 8 }, (_, i) => new Person().join(code, 'X', `errada${i}`)))
    expect(tries.filter((r) => r.status === 401)).toHaveLength(5)
    expect(tries.filter((r) => r.status === 429)).toHaveLength(3)
    expect((await new Person().join(code, 'Beto', 'goiabada')).status).toBe(429)
  })

  test('sem assento não há conexão em tempo real', async () => {
    const ana = new Person()
    const code = await ana.create('Ana', 'goiabada')
    const beto = new Person()
    expect((await upgrade(beto, code)).status).toBe(403)
    beto.cookie = ana.cookie.replace(/[0-9a-f]{64}/, 'a'.repeat(64))
    expect((await upgrade(beto, code)).status).toBe(403)
    expect((await upgrade(ana, code, 'https://outro.example')).status).toBe(403)
  })
})

describe('partida', () => {
  test('lances chegam aos dois lados; o servidor recusa lance ilegal, fora da vez e repetido', async () => {
    const { a, b } = await table()
    const [first] = legalMoves(a.room.board, 'w')
    b.move(legalMoves(b.room.board, 'b')[0]!.path)
    await b.until(() => b.refused.length === 1)
    a.move([42, 26])
    await a.until(() => a.refused.length === 1)
    a.send({ t: 'move', round: 1, ply: 0, path: 'c3d4' })
    await a.until(() => a.refused.length === 2)
    expect(b.refused).toEqual(['fora-da-vez'])
    expect(a.refused).toEqual(['lance-ilegal', 'lance-ilegal'])
    expect(a.room.ply).toBe(0)

    a.move(first!.path)
    await b.until(() => b.room.ply === 1)
    await a.until(() => a.room.ply === 1)
    expect(b.room.board).toBe(a.room.board)
    expect(b.room.lastMove).toEqual(first!)
    a.send({ t: 'move', round: 1, ply: 0, path: first!.path })
    await a.until(() => a.refused.length === 3)
    expect(a.refused[2]).toBe('desatualizada')
    a.close()
    b.close()
  })

  test('mensagens inválidas não derrubam a sala', async () => {
    const { a, b } = await table()
    for (const junk of [{}, { t: 'nada', round: 1 }, { t: 'move' }, { t: 'rematch', round: 1 }]) a.send(junk)
    await a.until(() => a.refused.length === 4)
    a.send({ t: 'move', round: 1, ply: 0, path: 'x'.repeat(5000) })
    await a.until(() => a.refused.length === 5)
    expect(a.room.ply).toBe(0)
    a.close()
    b.close()
  })

  test('quem cai volta para a mesma posição, e o outro vê a ausência', async () => {
    const { code, beto, a, b } = await table('araucária')
    a.move(legalMoves(a.room.board, 'w')[0]!.path)
    await b.until(() => b.room.ply === 1)
    b.close()
    await a.until(() => a.room.players.b?.online === false)
    const back = await Line.open(beto, code)
    expect(back.room).toMatchObject({ you: 'b', ply: 1, turn: 'b', board: a.room.board })
    await a.until(() => a.room.players.b?.online === true)
    back.move(legalMoves(back.room.board, 'b')[0]!.path)
    await a.until(() => a.room.ply === 2)
    a.close()
    back.close()
  })

  test('partida completa até o fim, revanche com cores trocadas e placar mantido', async () => {
    const { a, b } = await table()
    const lines = [a, b]
    const mover = () => lines.find((l) => l.room.you === l.room.turn)!
    let seed = 7
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % n
    }
    while (!a.room.result) {
      const line = mover()
      const moves = legalMoves(line.room.board, line.room.turn)
      const ply = line.room.ply
      line.move(moves[random(moves.length)]!.path)
      await Promise.all(lines.map((l) => l.until(() => l.room.ply === ply + 1)))
    }
    expect(b.room.result).toEqual(a.room.result)
    const winner = a.room.result.winner
    const before = a.room.board
    a.move([42, 33])
    await a.until(() => a.refused.length === 1)
    expect(a.refused).toEqual(['encerrada'])
    expect(a.room.board).toBe(before)

    a.send({ t: 'rematch', round: 1 })
    await b.until(() => b.room.rematch === 'w')
    expect(b.room.round).toBe(1)
    b.send({ t: 'rematch', round: 1 })
    await Promise.all(lines.map((l) => l.until(() => l.room.round === 2)))
    expect(a.room.you).toBe('b')
    expect(b.room.you).toBe('w')
    expect(a.room.ply).toBe(0)
    const wins = (color: Color) => (winner === color ? 1 : 0)
    expect(a.room.players.b?.wins).toBe(wins('w'))
    expect(a.room.players.w?.wins).toBe(wins('b'))
    a.close()
    b.close()
  })

  test('desistência dá a vitória ao outro', async () => {
    const { a, b } = await table()
    b.send({ t: 'resign', round: 1 })
    await a.until(() => a.room.result !== null)
    expect(a.room.result).toEqual({ winner: 'w', reason: 'desistencia' })
    expect(a.room.players.w?.wins).toBe(1)
    a.close()
    b.close()
  })

  test('a vaga só é liberada quando a outra pessoa está fora, e a posição continua', async () => {
    const { code, beto, a, b } = await table()
    a.move(legalMoves(a.room.board, 'w')[0]!.path)
    await b.until(() => b.room.ply === 1)
    a.send({ t: 'release' })
    await a.until(() => a.refused.length === 1)
    expect(a.refused).toEqual(['conectada'])
    b.close()
    await a.until(() => a.room.players.b?.online === false)
    a.send({ t: 'release' })
    await a.until(() => a.room.players.b === null)
    expect((await beto.info(code)).room).toBeNull()

    const phone = new Person()
    expect((await phone.join(code, 'Beto')).status).toBe(200)
    const back = await Line.open(phone, code)
    expect(back.room).toMatchObject({ you: 'b', ply: 1, board: a.room.board })
    a.close()
    back.close()
  })
})

const listed = async () => (await new Person().call('')).body.rooms as OpenRoom[]
const find = async (code: string) => (await listed()).find((room) => room.code === code)

/** Os avisos da sala para a lista não são esperados por ninguém: aqui se dá um instante a eles. */
async function eventually<T>(read: () => Promise<T>, ready: (value: T) => boolean): Promise<T> {
  const limit = Date.now() + 3000
  for (;;) {
    const value = await read()
    if (ready(value)) return value
    if (Date.now() > limit) throw new Error(`tempo esgotado, último valor: ${JSON.stringify(value)}`)
    await Bun.sleep(30)
  }
}
const shows = (code: string, here = true) => eventually(() => find(code), (room) => room?.here === here)
const hides = (code: string) => eventually(() => find(code), (room) => room === undefined)

async function waiting(password?: string) {
  const ana = new Person()
  const code = await ana.create('Ana', password, true)
  const a = await Line.open(ana, code)
  await shows(code)
  return { ana, code, a }
}

describe.skipIf(!LOCAL)('lista', () => {
  test('só mostra sala criada para a lista, com o anfitrião presente, e nunca nomes ou segredos', async () => {
    const ana = new Person()
    const old = await ana.create('Ana')
    const closed = await ana.create('Ana', undefined, false)
    const code = await ana.create('Ana', undefined, true)
    const lines = [await Line.open(ana, old), await Line.open(ana, closed)]
    expect(lines.map((line) => line.room.listed)).toEqual([false, false])
    expect(await find(code)).toBeUndefined()

    lines.push(await Line.open(ana, code))
    expect(await shows(code)).toEqual({ code, locked: false, here: true })
    const all = await listed()
    expect(all.some((room) => room.code === old || room.code === closed)).toBe(false)
    expect(all.every((room) => Object.keys(room).join() === 'code,locked,here')).toBe(true)
    expect(JSON.stringify(all)).not.toContain('Ana')
    for (const line of lines) line.leave()
    await hides(code)
  })

  test('antes de entrar, ninguém vê o nome do anfitrião; depois, os dois se veem', async () => {
    const { code, a } = await waiting()
    const beto = new Person()
    expect(await beto.info(code)).toEqual({ code, locked: false, full: false, listed: true, room: null })
    await beto.join(code, 'Beto')
    const { room } = await beto.info(code)
    expect([room?.players.w?.name, room?.players.b?.name]).toEqual(['Ana', 'Beto'])
    expect(JSON.stringify(await new Person().info(code))).not.toMatch(/Ana|Beto/)
    a.close()
  })

  test('sai quando alguém entra e não volta, nem com a vaga liberada', async () => {
    const { ana, code, a } = await waiting()
    const beto = new Person()
    await beto.join(code, 'Beto')
    await hides(code)
    const b = await Line.open(beto, code)
    b.drop()
    await a.until(() => a.room.mayRelease)
    a.send({ t: 'release' })
    await a.until(() => a.room.players.b === null)
    a.send({ t: 'sync' })
    a.leave()
    const again = await Line.open(ana, code)
    again.send({ t: 'sync' })
    await Bun.sleep(300)
    expect(await find(code)).toBeUndefined()
    expect(again.room.listed).toBe(false)
    again.close()
  })

  test('sala com senha aparece com cadeado, recusa senha errada e continua na lista', async () => {
    const { code, a } = await waiting('jabuticaba')
    expect(await find(code)).toEqual({ code, locked: true, here: true })
    const beto = new Person()
    expect((await beto.join(code, 'Beto')).body.error).toBe('senha-obrigatoria')
    expect((await beto.join(code, 'Beto', 'pitanga')).body.error).toBe('senha-incorreta')
    expect(await find(code)).toBeDefined()
    expect((await beto.join(code, 'Beto', 'jabuticaba')).status).toBe(200)
    await hides(code)
    a.close()
  })

  test('seis pessoas tocando na mesma sala: uma entra', async () => {
    const { code, a } = await waiting()
    const all = await Promise.all(Array.from({ length: 6 }, (_, i) => new Person().join(code, `P${i}`)))
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409, 409])
    await hides(code)
    a.close()
  })

  test('tirar da lista vale na hora e para sempre, e o link continua funcionando', async () => {
    const { ana, code, a } = await waiting()
    a.send({ t: 'unlist' })
    await a.until(() => !a.room.listed)
    await hides(code)
    a.send({ t: 'unlist' })
    await a.until(() => a.refused.length === 1)
    a.drop()
    const back = await Line.open(ana, code)
    back.send({ t: 'sync' })
    await Bun.sleep(300)
    expect(await find(code)).toBeUndefined()
    expect((await new Person().join(code, 'Beto')).status).toBe(200)
    back.close()
  })

  test('sair de propósito tira da lista; queda deixa como ausente; voltar põe de novo', async () => {
    const { ana, code, a } = await waiting()
    a.leave()
    await hides(code)
    const b = await Line.open(ana, code)
    await shows(code)
    b.drop()
    await shows(code, false)
    const c = await Line.open(ana, code)
    await shows(code)
    const other = await Line.open(ana, code)
    c.leave()
    await Bun.sleep(300)
    expect(await find(code)).toMatchObject({ here: true })
    other.leave()
    await hides(code)
    expect((await new Person().join(code, 'Beto')).status).toBe(200)
  })
})

describe('anfitrião ausente', () => {
  test.skipIf(!LOCAL)('quem veio da lista não tira o lugar dele, que volta e joga', async () => {
    const { ana, code, a } = await waiting()
    a.drop()
    await shows(code, false)
    const beto = new Person()
    expect((await beto.join(code, 'Beto')).status).toBe(200)
    const b = await Line.open(beto, code)
    expect(b.room).toMatchObject({ mayRelease: false, players: { w: { name: 'Ana', online: false } } })
    b.send({ t: 'release' })
    await b.until(() => b.refused.length === 1)
    expect(b.refused).toEqual(['reservada'])

    const back = await Line.open(ana, code)
    expect(back.room.you).toBe('w')
    back.move(legalMoves(back.room.board, 'w')[0]!.path)
    await b.until(() => b.room.ply === 1)
    // Nem depois de os dois se encontrarem: eles não se conhecem.
    back.drop()
    await b.until(() => b.room.players.w?.online === false)
    expect(b.room.mayRelease).toBe(false)
    b.close()
  })

  test.skipIf(!LOCAL)('tirar da lista enquanto alguém escreve o nome não desfaz a reserva', async () => {
    const { code, a } = await waiting()
    a.send({ t: 'unlist' })
    await a.until(() => !a.room.listed)
    const beto = new Person()
    await beto.join(code, 'Beto')
    const b = await Line.open(beto, code)
    a.drop()
    await b.until(() => b.room.players.w?.online === false)
    expect(b.room.mayRelease).toBe(false)
    b.close()
  })

  test('em sala só por convite, a reserva dura até ele voltar; depois, trocar de aparelho é na hora', async () => {
    const ana = new Person()
    const code = await ana.create('Ana')
    const beto = new Person()
    await beto.join(code, 'Beto')
    const b = await Line.open(beto, code)
    b.send({ t: 'release' })
    await b.until(() => b.refused.length === 1)
    expect(b.refused).toEqual(['reservada'])
    const a = await Line.open(ana, code)
    await b.until(() => b.room.players.w?.online === true)
    a.drop()
    await b.until(() => b.room.mayRelease)
    b.send({ t: 'release' })
    await b.until(() => b.room.players.w === null)
    expect((await new Person().join(code, 'Ana')).status).toBe(200)
    b.close()
  })
})

describe.skipIf(!LOCAL || !process.env.PRAZOS)('prazos reais', () => {
  const minutes = (n: number) => n * 60_000

  test('sem sinal, a sala sai da lista; mesmo com a conexão aberta e muda', async () => {
    const dropped = await waiting()
    const mute = await waiting()
    const alive = await waiting()
    const start = Date.now()
    dropped.a.drop()
    await shows(dropped.code, false)
    const at = async (ms: number) => {
      while (Date.now() - start < ms) {
        await Bun.sleep(Math.min(40_000, ms - (Date.now() - start)))
        alive.a.send({ t: 'sync' })
      }
      return [await find(dropped.code), await find(mute.code), await find(alive.code)].map((room) => room?.here)
    }
    expect(await at(minutes(2))).toEqual([false, true, true])
    expect(await at(minutes(LISTED_MINUTES) - 15_000)).toEqual([false, false, true])
    expect(await at(minutes(LISTED_MINUTES) + 5_000)).toEqual([undefined, undefined, true])
    alive.a.leave()
  }, minutes(LISTED_MINUTES + 2))

  test('uma aba antiga e muda que cai depois não traz de volta a sala de quem saiu', async () => {
    const { ana, code, a } = await waiting()
    await Bun.sleep(95_000)
    const b = await Line.open(ana, code)
    await shows(code)
    b.leave()
    await hides(code)
    a.drop()
    await Bun.sleep(500)
    expect(await find(code)).toBeUndefined()
    const beto = new Person()
    await beto.join(code, 'Beto')
    const c = await Line.open(beto, code)
    expect(c.room.mayRelease).toBe(false)
    c.close()
  }, minutes(3))

  test('em sala só por convite, o anfitrião que volta pela mesma conexão encerra a reserva', async () => {
    const ana = new Person()
    const code = await ana.create('Ana')
    const a = await Line.open(ana, code)
    await Bun.sleep(95_000)
    const beto = new Person()
    await beto.join(code, 'Beto')
    const b = await Line.open(beto, code)
    expect(b.room.mayRelease).toBe(false)
    a.ping()
    a.send({ t: 'sync' })
    await b.until(() => b.room.players.w?.online === true)
    a.drop()
    await b.until(() => b.room.mayRelease)
    b.close()
  }, minutes(3))

  test('a vaga do anfitrião que não volta pode ser liberada depois da reserva', async () => {
    const { code, a } = await waiting()
    a.drop()
    const start = Date.now()
    const beto = new Person()
    await beto.join(code, 'Beto')
    const b = await Line.open(beto, code)
    while (Date.now() - start < minutes(HELD_MINUTES) - 20_000) {
      await Bun.sleep(20_000)
      b.send({ t: 'sync' })
    }
    expect(b.room.mayRelease).toBe(false)
    await Bun.sleep(minutes(HELD_MINUTES) - (Date.now() - start) + 2000)
    b.send({ t: 'sync' })
    await b.until(() => b.room.mayRelease)
    b.send({ t: 'release' })
    await b.until(() => b.room.players.w === null)
    b.close()
  }, minutes(HELD_MINUTES + 2))
})
