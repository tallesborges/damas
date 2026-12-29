/**
 * O adversário do modo contra o computador. Os lances vêm sempre de `legalMoves`: aqui só se
 * decide qual deles jogar.
 */
import {
  boardAfter,
  type Color,
  colOf,
  ENDING_LIMIT,
  type Game,
  isDrawnEnding,
  isKing,
  legalMoves,
  type Move,
  other,
  QUIET_LIMIT,
  rowOf,
} from '../shared/rules'

export const LEVELS = ['facil', 'medio', 'dificil'] as const
export type Level = (typeof LEVELS)[number]

interface Skill {
  /** Quantos lances à frente, contando os dois lados. As capturas em aberto são sempre seguidas até o fim. */
  depth: number
  /** Chance de jogar qualquer lance legal, sem pensar. */
  slip: number
  /** Escolhe por sorteio entre os lances que perdem até isto para o melhor. Uma pedra vale 100. */
  margin: number
  /** Limite de posições, para a força ser a mesma em aparelhos diferentes. */
  nodes: number
}

/** Conferido em tests/bot.test.ts, com partidas entre os níveis. */
const SKILLS: Record<Level, Skill> = {
  facil: { depth: 1, slip: 0.3, margin: 40, nodes: Infinity },
  medio: { depth: 4, slip: 0, margin: 10, nodes: Infinity },
  dificil: { depth: 40, slip: 0, margin: 3, nodes: 40_000 },
}

/** Em aparelho lento o tempo acaba antes das posições. Até `SURE_DEPTH` a busca sempre termina. */
const TIME_LIMIT = 1500
const SURE_DEPTH = 5

const MAN = 100
const KING = 300
const WIN = 100_000
const SURE_WIN = WIN / 2

const LONG_DIAGONAL = 7
const ADVANCE = [0, 2, 4, 7, 11, 17, 28, 0]

/** Valor da posição para as brancas. */
function weigh(board: string): number {
  let score = 0
  let material = 0
  let pieces = 0
  for (let sq = 0; sq < 64; sq++) {
    const cell = board[sq]!
    if (cell === '.') continue
    pieces++
    const side = cell === 'w' || cell === 'W' ? 1 : -1
    if (isKing(cell)) {
      material += side * KING
      if (rowOf(sq) + colOf(sq) === LONG_DIAGONAL) score += side * 15
      continue
    }
    material += side * MAN
    const walked = side === 1 ? 7 - rowOf(sq) : rowOf(sq)
    score += side * ADVANCE[walked]!
    if (walked === 0) score += side * 8
    if (colOf(sq) > 1 && colOf(sq) < 6 && walked > 1 && walked < 6) score += side * 4
  }
  // Com vantagem, trocar peças aproxima da vitória.
  score += material + (material * (24 - pieces)) / 120
  return pieces <= 4 && isDrawnEnding(board) ? score / 10 : score
}

const STOP = Symbol('fim do tempo')

interface Known {
  depth: number
  score: number
  /** 0: exato; 1: pelo menos; -1: no máximo. */
  bound: -1 | 0 | 1
  best: string
}

interface Branch {
  move: Move
  board: string
  irreversible: boolean
}

/** Um ramo por posição resultante: a ordem em que as peças são capturadas não muda nada. */
function branches(board: string, turn: Color): Branch[] {
  const found = new Map<string, Branch>()
  for (const move of legalMoves(board, turn)) {
    const next = boardAfter(board, move)
    if (found.has(next)) continue
    const irreversible = move.captures.length > 0 || !isKing(board[move.path[0]!]!)
    found.set(next, { move, board: next, irreversible })
  }
  return [...found.values()]
}

class Search {
  private known = new Map<string, Known>()
  private path: Set<string>
  private visited = 0
  /** `false` enquanto a busca ainda está na profundidade garantida. */
  limited = false

  constructor(
    seen: string[],
    private skill: Skill,
    private late: () => boolean,
  ) {
    this.path = new Set(seen)
  }

  /** Valor de um lance para quem o joga. */
  after(branch: Branch, turn: Color, depth: number, low: number, high: number, ply: number, quiet: number, ending: number) {
    const next = other(turn)
    const key = branch.board + next
    // Repetir uma posição conta como empate já na segunda vez: quem está ganhando evita, quem está perdendo procura.
    if (!branch.irreversible && this.path.has(key)) return 0
    const calm = branch.irreversible ? 0 : quiet + 1
    const closing = isDrawnEnding(branch.board) ? ending + 1 : 0
    this.path.add(key)
    const score = -this.value(branch.board, next, depth, -high, -low, ply + 1, calm, closing)
    this.path.delete(key)
    return score
  }

  private value(board: string, turn: Color, depth: number, low: number, high: number, ply: number, quiet: number, ending: number): number {
    this.visited++
    if (this.limited && (this.visited > this.skill.nodes || (this.visited % 256 === 0 && this.late()))) throw STOP

    const options = branches(board, turn)
    if (options.length === 0) return ply - WIN
    if (quiet >= QUIET_LIMIT || ending > ENDING_LIMIT) return 0
    if (depth <= 0 && options[0]!.move.captures.length === 0) return turn === 'w' ? weigh(board) : -weigh(board)

    const key = board + turn
    // Perto do empate por contagem, o valor depende de como se chegou aqui e não pode ser reaproveitado.
    const reusable = quiet < QUIET_LIMIT / 2 && ending === 0
    const known = this.known.get(key)
    if (known && reusable && known.depth >= depth) {
      const score = known.score > SURE_WIN ? known.score - ply : known.score < -SURE_WIN ? known.score + ply : known.score
      if (known.bound === 0 || (known.bound === 1 && score >= high) || (known.bound === -1 && score <= low)) return score
    }
    if (known) {
      const at = options.findIndex((o) => o.board === known.best)
      if (at > 0) options.unshift(...options.splice(at, 1))
    }

    let best = -Infinity
    let choice = options[0]!
    let floor = low
    for (const option of options) {
      const score = this.after(option, turn, depth - 1, floor, high, ply, quiet, ending)
      if (score > best) {
        best = score
        choice = option
      }
      floor = Math.max(floor, best)
      if (floor >= high) break
    }
    if (reusable) {
      const stored = best > SURE_WIN ? best + ply : best < -SURE_WIN ? best - ply : best
      this.known.set(key, { depth, score: stored, bound: best >= high ? 1 : best <= low ? -1 : 0, best: choice.board })
    }
    return best
  }
}

interface Options {
  random?: () => number
  now?: () => number
}

/** Escolhe um lance legal para quem está na vez. A partida não pode ter acabado. */
export function think(game: Game, level: Level, { random = Math.random, now = () => performance.now() }: Options = {}): Move {
  const skill = SKILLS[level]
  const { board, turn, quiet, ending } = game
  const any = <T>(list: T[]) => list[Math.floor(random() * list.length)]!

  let ranked = branches(board, turn).map((branch) => ({ branch, score: 0, lot: random() }))
  if (ranked.length === 1) return ranked[0]!.branch.move
  if (random() < skill.slip) return any(ranked).branch.move
  ranked.sort((a, b) => a.lot - b.lot)

  const deadline = now() + TIME_LIMIT
  const search = new Search(game.seen, skill, () => now() > deadline)
  try {
    for (let depth = 1; depth <= skill.depth; depth++) {
      search.limited = depth > SURE_DEPTH
      let best = -Infinity
      const scores = ranked.map(({ branch, lot }) => {
        const low = best - skill.margin - 1
        const score = search.after(branch, turn, depth - 1, low, Infinity, 0, quiet, ending)
        best = Math.max(best, score)
        return { branch, score, lot }
      })
      ranked = scores.sort((a, b) => b.score - a.score)
      if (Math.abs(best) > SURE_WIN) break
    }
  } catch (reason) {
    // A profundidade incompleta é descartada: vale a última que terminou.
    if (reason !== STOP) throw reason
  }

  const best = ranked[0]!.score
  const margin = Math.abs(best) > SURE_WIN ? 0 : skill.margin
  return any(ranked.filter((r) => r.score >= best - margin)).branch.move
}
