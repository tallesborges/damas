/** Sem toque, tecla ou movimento por este tempo, a pessoa saiu de perto. */
export const IDLE = 60_000

/** Conta só o tempo de raciocínio: para com a página escondida, com a vez das pretas e quando a pessoa some. */
export class ThinkingClock {
  private since: number | null = null
  private touched = 0

  constructor(
    private total: number,
    private now: () => number,
  ) {}

  run(on: boolean) {
    this.settle()
    this.since = on ? this.now() : null
    this.touched = this.now()
  }

  /** A pessoa deu sinal de vida. */
  touch() {
    this.settle()
    if (this.since !== null) this.since = this.now()
    this.touched = this.now()
  }

  /** Outra aba já contou até aqui neste exercício. */
  raise(total: number) {
    this.settle()
    this.total = Math.max(this.total, total)
  }

  read(): number {
    this.settle()
    return Math.round(this.total)
  }

  private settle() {
    if (this.since === null) return
    const until = Math.min(this.now(), this.touched + IDLE)
    this.total += Math.max(0, until - this.since)
    this.since = Math.max(this.since, until)
  }
}
