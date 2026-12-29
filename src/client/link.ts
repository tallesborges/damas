import { type ClientMessage, LEFT, type ServerMessage } from '../shared/protocol'

const BEAT = 20_000
const SILENCE = 45_000
const CONNECT_TIMEOUT = 10_000

interface Handlers {
  opened(): void
  message(message: ServerMessage): void
  dropped(): void
  /** Confere se ainda há sala e assento. `false` encerra as tentativas. */
  canRetry(): Promise<boolean>
}

/** Conexão com a sala que se refaz sozinha depois de queda, troca de rede ou celular bloqueado. */
export class RoomLink {
  private ws: WebSocket | null = null
  private tries = 0
  private beats = 0
  private heard = 0
  private stopped = false
  private retryTimer = 0
  private beatTimer = 0

  constructor(
    private code: string,
    private on: Handlers,
  ) {
    document.addEventListener('visibilitychange', this.wake)
    window.addEventListener('online', this.wake)
    window.addEventListener('pageshow', this.wake)
    this.beatTimer = window.setInterval(this.beat, BEAT)
    this.connect()
  }

  send(message: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(message))
    return true
  }

  stop() {
    this.stopped = true
    clearTimeout(this.retryTimer)
    clearInterval(this.beatTimer)
    document.removeEventListener('visibilitychange', this.wake)
    window.removeEventListener('online', this.wake)
    window.removeEventListener('pageshow', this.wake)
    const ws = this.ws
    this.ws = null
    ws?.close(LEFT)
  }

  private connect() {
    clearTimeout(this.retryTimer)
    if (this.stopped) return
    const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/rooms/${this.code}/ws`)
    this.ws = ws
    this.heard = Date.now()
    const slow = setTimeout(() => this.ws === ws && this.drop(), CONNECT_TIMEOUT)
    ws.onopen = () => {
      clearTimeout(slow)
      if (this.ws !== ws) return
      this.tries = 0
      this.heard = Date.now()
      this.on.opened()
    }
    ws.onmessage = (event) => {
      if (this.ws !== ws) return
      this.heard = Date.now()
      if (event.data !== 'pong') this.on.message(JSON.parse(event.data))
    }
    ws.onclose = () => {
      clearTimeout(slow)
      if (this.ws === ws) this.drop()
    }
  }

  private async drop() {
    const ws = this.ws
    this.ws = null
    ws?.close()
    this.on.dropped()
    const again = await this.on.canRetry()
    if (this.stopped || this.ws) return
    if (!again) return this.stop()
    const wait = Math.min(8000, 400 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6)
    this.retryTimer = window.setTimeout(() => this.connect(), wait)
  }

  private beat = () => {
    if (this.ws?.readyState !== WebSocket.OPEN) return
    if (Date.now() - this.heard > SILENCE && document.visibilityState === 'visible') return this.drop()
    this.ws.send('ping')
    // Também em segundo plano: é o que mantém na lista a sala de quem espera em outra aba.
    if (++this.beats % 2 === 0) this.send({ t: 'sync' })
  }

  private wake = () => {
    if (this.stopped || document.visibilityState !== 'visible') return
    const ws = this.ws
    if (!ws) {
      this.tries = 0
      this.connect()
    } else if (ws.readyState === WebSocket.OPEN) {
      const asked = Date.now()
      this.send({ t: 'sync' })
      setTimeout(() => this.ws === ws && this.heard < asked && this.drop(), 4000)
    }
  }
}
