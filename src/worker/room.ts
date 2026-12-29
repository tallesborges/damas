import { DurableObject } from 'cloudflare:workers'
import {
  type ApiError,
  type ClientMessage,
  HELD_MINUTES,
  LEFT,
  type PlayerView,
  type RefusedAction,
  ROOM_DAYS,
  type RoomInfo,
  type RoomView,
  type ServerMessage,
} from '../shared/protocol'
import { type Color, drawIn, findMove, type Game, newGame, other, play } from '../shared/rules'
import type { Env } from './index'
import { LOBBY } from './lobby'

type SeatIndex = 0 | 1

interface Seat {
  /** Hash do segredo do navegador. `null` depois que a vaga foi liberada. */
  key: string | null
  name: string
  wins: number
  /** Último sinal conhecido, para medir há quanto tempo a pessoa sumiu. */
  seen?: number
}

interface Password {
  salt: Uint8Array
  hash: Uint8Array
}

interface RoomRecord {
  code: string
  password: Password | null
  seats: [Seat, Seat | null]
  white: SeatIndex
  round: number
  game: Game
  rematch: SeatIndex | null
  lastActive: number
  /** O anfitrião quer a sala na lista, e ninguém entrou ainda. Falta nas salas anteriores à lista: elas são privadas. */
  listed?: boolean
  /** O Lobby pode ter um registro desta sala. */
  posted?: boolean
  /** O anfitrião saiu da mesa de propósito e ainda não voltou. */
  gone?: boolean
  /**
   * O lugar do anfitrião fica reservado por um tempo quando ele some: a sala já apareceu na lista,
   * ou a outra pessoa chegou enquanto ele estava fora. Neste segundo caso, só até ele voltar.
   */
  shield?: 'lista' | 'ausencia'
}

interface Attempts {
  fails: number
  until: number
}

const DAY = 86_400_000
const EXPIRES_AFTER = ROOM_DAYS * DAY
/** O navegador manda um ping a cada 20 s, ou a cada minuto em segundo plano. Sem sinal por este tempo, a pessoa conta como ausente. */
const SILENT_AFTER = 90_000
const HELD_FOR = HELD_MINUTES * 60_000
/** De quanto em quanto tempo o último sinal do anfitrião vai para o disco: um reinício não avisa que a conexão caiu. */
const SEEN_EVERY = 60_000
const PBKDF2_ROUNDS = 100_000

/** Erros de senha: por endereço e para a sala toda. */
const LIMITS = {
  address: { fails: 5, window: 5 * 60_000 },
  room: { fails: 30, window: 15 * 60_000 },
}

async function derive(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ROUNDS }, key, 256)
  return new Uint8Array(bits)
}

export class Room extends DurableObject<Env> {
  private cached: RoomRecord | null = null
  private announcing: Promise<void> = Promise.resolve()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  private get room(): RoomRecord | null {
    this.cached ??= this.ctx.storage.kv.get<RoomRecord>('room') ?? null
    return this.cached
  }

  private save(room: RoomRecord) {
    room.lastActive = Date.now()
    this.cached = room
    this.store(room)
  }

  private store(room: RoomRecord) {
    this.ctx.storage.kv.put('room', room)
  }

  async open(code: string, key: string, name: string, password: string | null, listed: boolean): Promise<boolean> {
    if (this.room) return false
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const secured = password === null ? null : { salt, hash: await derive(password, salt) }
    if (this.room) return false
    this.save({
      code,
      password: secured,
      seats: [{ key, name, wins: 0, seen: Date.now() }, null],
      white: 0,
      round: 1,
      game: newGame(),
      rematch: null,
      lastActive: 0,
      listed,
    })
    await this.ctx.storage.setAlarm(Date.now() + EXPIRES_AFTER)
    return true
  }

  async info(key: string): Promise<RoomInfo | null> {
    const room = this.room
    if (!room) return null
    const seat = this.seatOf(room, key)
    return {
      code: room.code,
      locked: room.password !== null,
      full: this.isFull(room),
      listed: room.listed === true,
      room: seat === null ? null : this.view(room, seat),
    }
  }

  async join(key: string, name: string, password: string, address: string): Promise<ApiError | null> {
    let room = this.room
    if (!room) return 'sala-inexistente'
    if (this.seatOf(room, key) !== null) return null
    if (this.isFull(room)) return 'sala-cheia'
    if (room.password) {
      if (!password) return 'senha-obrigatoria'
      const error = await this.checkPassword(room.password, password, address)
      if (error) return error
    }

    // A conferência da senha é assíncrona: outra pessoa pode ter ocupado a vaga nesse meio-tempo.
    room = this.room
    if (!room) return 'sala-inexistente'
    if (this.seatOf(room, key) !== null) return null
    const free = room.seats.findIndex((s) => !s?.key)
    if (free < 0) return 'sala-cheia'
    if (free === 0) room.shield = undefined
    else if (!this.isOnline(room.seats[0].key!)) {
      room.shield ??= 'ausencia'
      room.seats[0].seen ??= Date.now()
    }
    room.listed = false
    room.seats[free as SeatIndex] = { key, name, wins: room.seats[free]?.wins ?? 0 }
    this.save(room)
    this.broadcast(room)
    this.announce()
    return null
  }

  /**
   * Põe a sala na lista, renova ou tira, conforme a situação dela. Um aviso por vez, na ordem, e
   * ninguém espera por ele: se a lista falhar, a sala segue, e o próximo sinal tenta de novo.
   */
  private announce(here = false) {
    if (!this.room?.listed && !this.room?.posted) return
    const now = Date.now()
    this.announcing = this.announcing.then(async () => {
      const room = this.room
      if (!room) return
      const lobby = this.env.LOBBY.getByName(LOBBY)
      if (room.listed && !room.gone) {
        if (!room.posted) {
          room.posted = true
          room.shield = 'lista'
          this.store(room)
        }
        await lobby.show(room.code, room.password !== null, here, here ? now : (room.seats[0].seen ?? 0))
      } else if (room.posted) {
        const forever = !room.listed
        await lobby.hide(room.code, forever)
        if (this.cached !== room) return
        // Se alguém entrou enquanto este aviso ia, ainda falta encerrar de vez.
        room.posted = !forever && !room.listed
        this.store(room)
      }
    }).catch(() => {})
    this.ctx.waitUntil(this.announcing)
  }

  private async checkPassword(expected: Password, password: string, address: string): Promise<ApiError | null> {
    const kv = this.ctx.storage.kv
    const now = Date.now()
    const live = Object.entries(kv.get<Record<string, Attempts>>('fails') ?? {}).filter(([, a]) => a.until > now)
    const fails = Object.fromEntries(live)
    const counters = [
      { id: `de ${address}`, limit: LIMITS.address },
      { id: 'sala', limit: LIMITS.room },
    ]
    if (counters.some(({ id, limit }) => (fails[id]?.fails ?? 0) >= limit.fails)) return 'muitas-tentativas'

    // Conta antes de conferir, para que pedidos simultâneos não escapem do limite.
    for (const { id, limit } of counters) {
      fails[id] = { fails: (fails[id]?.fails ?? 0) + 1, until: fails[id]?.until ?? now + limit.window }
    }
    kv.put('fails', fails)
    const given = await derive(password, expected.salt)
    if (!crypto.subtle.timingSafeEqual(given, expected.hash)) return 'senha-incorreta'
    kv.delete('fails')
    return null
  }

  override async fetch(request: Request): Promise<Response> {
    const room = this.room
    if (!room) return new Response(null, { status: 404 })
    const key = request.headers.get('X-Seat-Key') ?? ''
    const seat = this.seatOf(room, key)
    if (seat === null) return new Response(null, { status: 403 })

    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server, [key])
    server.serializeAttachment(Date.now())
    this.arrived(room, seat)
    this.save(room)
    this.broadcast(room)
    this.announce(true)
    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const room = this.room
    const seat = room && this.seatOf(room, this.ctx.getTags(ws)[0] ?? '')
    if (!room || seat === null) return ws.close(4403, 'sem assento')

    const wasOnline = this.isOnline(room.seats[seat]!.key!)
    ws.serializeAttachment(Date.now())
    const back = this.arrived(room, seat)
    if (back || !wasOnline) this.broadcast(room)

    const refuse = (why: RefusedAction) => this.send(ws, { t: 'refused', why, room: this.view(room, seat) })
    let message: ClientMessage
    try {
      if (typeof raw !== 'string' || raw.length > 1000) throw new Error('grande demais')
      message = JSON.parse(raw)
      if (!message || typeof message !== 'object') throw new Error('sem objeto')
    } catch {
      return refuse('invalida')
    }

    if (message.t === 'sync') {
      this.announce(true)
      return this.send(ws, { t: 'room', room: this.view(room, seat) })
    }

    const why = this.act(room, seat, message)
    if (why) return refuse(why)
    this.save(room)
    this.broadcast(room)
    if (message.t === 'unlist') this.announce()
  }

  /** O anfitrião deu sinal: guarda a hora e desfaz o que valia só na ausência dele. Diz se ele estava ausente. */
  private arrived(room: RoomRecord, seat: SeatIndex): boolean {
    if (seat !== 0) return false
    const host = room.seats[0]
    const back = room.gone === true || room.shield === 'ausencia'
    if (!back && Date.now() - (host.seen ?? 0) < SEEN_EVERY) return false
    host.seen = Date.now()
    room.gone = false
    if (room.shield === 'ausencia') room.shield = undefined
    this.store(room)
    return back
  }

  /** Valida e aplica uma ação. Devolve o motivo quando ela é recusada, sem mudar a sala. */
  private act(room: RoomRecord, seat: SeatIndex, message: Exclude<ClientMessage, { t: 'sync' }>): RefusedAction | null {
    const rival = (1 - seat) as SeatIndex
    const color = this.colorOf(room, seat)
    if (message.t === 'release') {
      const seatThere = room.seats[rival]
      if (!seatThere?.key) return 'esperando'
      if (this.isOnline(seatThere.key)) return 'conectada'
      if (!this.mayRelease(room, seat)) return 'reservada'
      for (const ws of this.ctx.getWebSockets(seatThere.key)) ws.close(4403, 'vaga liberada')
      seatThere.key = null
      room.rematch = null
      return null
    }

    if (message.t === 'unlist') {
      if (!room.listed) return 'invalida'
      room.listed = false
      return null
    }

    if (message.round !== room.round) return 'desatualizada'
    if (!room.seats[rival]?.key) return 'esperando'

    if (message.t === 'rematch') {
      if (!room.game.result) return 'invalida'
      if (room.rematch === null || room.rematch === seat) {
        room.rematch = seat
        return null
      }
      room.white = (1 - room.white) as SeatIndex
      room.round++
      room.game = newGame()
      room.rematch = null
      return null
    }

    if (room.game.result) return 'encerrada'

    if (message.t === 'resign') {
      room.game = { ...room.game, result: { winner: other(color), reason: 'desistencia' } }
    } else if (message.t === 'move') {
      if (message.ply !== room.game.ply) return 'desatualizada'
      if (room.game.turn !== color) return 'fora-da-vez'
      const move = Array.isArray(message.path) ? findMove(room.game.board, color, message.path) : null
      if (!move) return 'lance-ilegal'
      room.game = play(room.game, move)
    } else {
      return 'invalida'
    }

    const winner = room.game.result?.winner
    if (winner) room.seats[winner === color ? seat : rival]!.wins++
    return null
  }

  override async webSocketClose(ws: WebSocket, code: number) {
    this.left(ws, code === LEFT)
  }

  override async webSocketError(ws: WebSocket) {
    this.left(ws)
  }

  private left(ws: WebSocket, onPurpose = false) {
    const room = this.room
    if (!room) return
    const seat = this.seatOf(room, this.ctx.getTags(ws)[0] ?? '')
    if (seat === 0) {
      const host = room.seats[0]
      const away = !this.isOnline(host.key!, ws)
      host.seen = onPurpose ? Date.now() : this.lastSeen(host, ws)
      if (away && onPurpose) room.gone = true
      this.store(room)
      if (away) this.announce()
    }
    this.broadcast(room, ws)
  }

  override async alarm() {
    const room = this.room
    if (!room) return
    if (room.seats.some((s) => s?.key && this.isOnline(s.key))) this.save(room)
    const expires = room.lastActive + EXPIRES_AFTER
    if (Date.now() < expires) return this.ctx.storage.setAlarm(expires)
    this.cached = null
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
    // Por último: ao fechar, a sala guarda o último sinal, e isso não pode recriar o registro apagado.
    for (const ws of this.ctx.getWebSockets()) ws.close(4404, 'sala expirada')
  }

  private isFull(room: RoomRecord): boolean {
    return room.seats.every((s) => s?.key)
  }

  private seatOf(room: RoomRecord, key: string): SeatIndex | null {
    const index = key ? room.seats.findIndex((s) => s?.key === key) : -1
    return index < 0 ? null : (index as SeatIndex)
  }

  private colorOf(room: RoomRecord, seat: SeatIndex): Color {
    return seat === room.white ? 'w' : 'b'
  }

  private isOnline(key: string, leaving?: WebSocket): boolean {
    return this.ctx.getWebSockets(key).some((ws) => {
      if (ws === leaving || ws.readyState !== WebSocket.READY_STATE_OPEN) return false
      return Date.now() - this.lastSignal(ws) < SILENT_AFTER
    })
  }

  private lastSignal(ws: WebSocket): number {
    const pong = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0
    return Math.max(pong, ws.deserializeAttachment() as number)
  }

  /** O sinal mais recente de um assento, em qualquer das conexões dele. */
  private lastSeen(seat: Seat, closing?: WebSocket): number {
    const signals = [...this.ctx.getWebSockets(seat.key!), ...(closing ? [closing] : [])].map((ws) => this.lastSignal(ws))
    return Math.max(seat.seen ?? 0, ...signals)
  }

  private mayRelease(room: RoomRecord, seat: SeatIndex, leaving?: WebSocket): boolean {
    const rival = room.seats[1 - seat]
    if (!rival?.key || this.isOnline(rival.key, leaving)) return false
    if (seat === 0 || !room.shield) return true
    return Date.now() - this.lastSeen(rival) >= HELD_FOR
  }

  private view(room: RoomRecord, seat: SeatIndex, leaving?: WebSocket): RoomView {
    const { board, turn, ply, lastMove, result } = room.game
    const player = (index: SeatIndex): PlayerView | null => {
      const s = room.seats[index]
      return s?.key ? { name: s.name, wins: s.wins, online: this.isOnline(s.key, leaving) } : null
    }
    const white = player(room.white)
    const black = player((1 - room.white) as SeatIndex)
    return {
      code: room.code,
      locked: room.password !== null,
      you: this.colorOf(room, seat),
      players: { w: white, b: black },
      round: room.round,
      ply,
      board,
      turn,
      lastMove,
      result,
      rematch: room.rematch === null ? null : this.colorOf(room, room.rematch),
      drawIn: drawIn(room.game),
      lastActive: room.lastActive,
      listed: room.listed === true,
      mayRelease: this.mayRelease(room, seat, leaving),
    }
  }

  private send(ws: WebSocket, message: ServerMessage) {
    try {
      ws.send(JSON.stringify(message))
    } catch {
      // O soquete caiu entre a leitura da lista e o envio. O navegador se reconecta sozinho.
    }
  }

  private broadcast(room: RoomRecord, leaving?: WebSocket) {
    for (const index of [0, 1] as const) {
      const key = room.seats[index]?.key
      if (!key) continue
      const message: ServerMessage = { t: 'room', room: this.view(room, index, leaving) }
      for (const ws of this.ctx.getWebSockets(key)) if (ws !== leaving) this.send(ws, message)
    }
  }
}
