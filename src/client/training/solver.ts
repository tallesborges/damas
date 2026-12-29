/**
 * O juiz dos exercícios de treino. As brancas jogam, e um lance só serve se levar ao objetivo contra
 * todas as respostas legais das pretas. Tudo sai de `legalMoves`: não há lista de respostas, então
 * qualquer solução equivalente vale.
 */
import { boardAfter, type Color, legalMoves, type Move, other, squareName } from '../../shared/rules'

/**
 * - `win`: as pretas ficam sem peças ou sem lances.
 * - `gain`: `need` peças a mais no saldo, sem captura das pretas pendente.
 * - `crown`: uma dama nova, sem captura das pretas pendente.
 * - `hold`: nenhuma peça a menos no saldo e nenhuma dama nova das pretas em `within` lances delas.
 * - `centre`: `need` peças a mais que as pretas nas casas do centro, sem perder peça em seguida.
 *
 * Vencer vale por qualquer objetivo. Em `hold` e `centre`, uma troca que começou no último lance pode
 * terminar depois dele.
 */
export type Aim = 'win' | 'gain' | 'crown' | 'hold' | 'centre'

export interface Task {
  /** 64 casas, brancas na vez. */
  board: string
  aim: Aim
  need: number
  /** Em quantos lances das brancas. */
  within: number
}

export interface Option {
  move: Move
  after: string
}

/** d4, f4, c5 e e5: as mesmas casas da lição “Dono do meio”. */
export const CENTRE = [35, 37, 26, 28]
/** Depois de ocupar o centro, as pretas têm 2 lances para tentar ganhar peça. */
const CENTRE_LOOK = 3

const tally = (board: string, cells: string) => {
  let n = 0
  for (const cell of board) if (cells.includes(cell)) n++
  return n
}

/** Peças brancas menos peças pretas. */
export function balance(board: string): number {
  let n = 0
  for (const cell of board) if (cell === 'w' || cell === 'W') n++
    else if (cell === 'b' || cell === 'B') n--
  return n
}

/** Peças brancas menos pretas nas quatro casas do centro. */
export function centreLead(board: string): number {
  let n = 0
  for (const sq of CENTRE) {
    const cell = board[sq]
    if (cell === 'w' || cell === 'W') n++
    else if (cell === 'b' || cell === 'B') n--
  }
  return n
}

export const kings = (board: string, color: Color) => tally(board, color === 'w' ? 'W' : 'B')
export const pieceCount = (board: string) => tally(board, 'wbWB')

/** Um por posição resultante: a ordem das capturas não muda nada. */
export function optionsFor(board: string, turn: Color): Option[] {
  const moves = legalMoves(board, turn)
  const found = new Map<string, Option>()
  for (const move of moves) {
    const after = boardAfter(board, move)
    if (!found.has(after)) found.set(after, { move, after })
  }
  return [...found.values()]
}

/** Quantas peças `color` captura agora. */
export const captures = (board: string, color: Color) => legalMoves(board, color)[0]?.captures.length ?? 0
export const calm = (board: string) => captures(board, 'b') === 0
export const moveName = (move: Move) => move.path.map(squareName).join(move.captures.length > 0 ? 'x' : '-')

/** Dama vale três: serve para escolher a linha que melhor mostra um erro. */
const worth = (board: string) => balance(board) + 2 * (kings(board, 'w') - kings(board, 'b'))
const LOST = 99

/** Passou do limite de posições: a resposta não é conhecida. */
export const TOO_MANY = Symbol('posições demais')

export class Solver {
  private reached = new Map<string, boolean>()
  private kept = new Map<string, boolean>()
  private floor: number
  private rivals: number
  private crowned: number
  /** Posições examinadas até agora. */
  visited = 0

  constructor(
    readonly task: Task,
    /** Limite de posições; passar dele lança `TOO_MANY`. */
    private limit = Infinity,
  ) {
    this.floor = balance(task.board)
    this.rivals = kings(task.board, 'b')
    this.crowned = kings(task.board, 'w')
  }

  private visit() {
    if (++this.visited > this.limit) throw TOO_MANY
  }

  /** Nenhuma peça a menos no saldo e nenhuma dama preta nova. */
  private whole(board: string): boolean {
    return balance(board) >= this.floor && kings(board, 'b') <= this.rivals
  }

  /**
   * As brancas não ficam com peça a menos, nem com uma dama preta nova, por `plies` meios-lances. A conta
   * vale sempre que as capturas acabam: uma troca igual serve, ficar devendo para recuperar depois não.
   */
  keeps(board: string, turn: Color, plies: number): boolean {
    const depth = Math.max(plies, 0)
    const key = `${turn}${depth}${board}`
    const known = this.kept.get(key)
    if (known !== undefined) return known
    this.visit()
    const options = optionsFor(board, turn)
    const quiet = options[0]?.move.captures.length === 0
    let answer: boolean
    if (options.length === 0) answer = turn === 'b'
    else if (quiet && !this.whole(board)) answer = false
    else if (quiet && plies <= 0) answer = true
    else {
      const next = other(turn)
      answer = turn === 'w'
        ? options.some(({ after }) => this.keeps(after, next, plies - 1))
        : options.every(({ after }) => this.keeps(after, next, plies - 1))
    }
    this.kept.set(key, answer)
    return answer
  }

  /** O lance que chega a `after` cumpre o objetivo agora. `left` conta com ele. */
  met(after: string, left: number): boolean {
    const { aim, need } = this.task
    if (legalMoves(after, 'b').length === 0) return true
    if (aim === 'win' || !calm(after)) return false
    if (aim === 'gain') return balance(after) - this.floor >= need
    if (aim === 'crown') return kings(after, 'w') > this.crowned
    if (aim === 'centre') return centreLead(after) >= need && this.keeps(after, 'b', CENTRE_LOOK)
    return left <= 1 && this.keeps(after, 'b', 2 * left - 1)
  }

  /** A troca que passou do último lance acabou na vez das brancas, com o objetivo cumprido. */
  settled(board: string, left: number): boolean {
    const { aim, need } = this.task
    if (left > 0 || captures(board, 'w') > 0) return false
    if (aim === 'hold') return this.keeps(board, 'w', 0)
    return aim === 'centre' && centreLead(board) >= need && this.keeps(board, 'w', CENTRE_LOOK - 1)
  }

  /** As brancas jogam em `board` e cumprem o objetivo em até `left` lances, seja qual for a resposta. */
  reachable(board: string, left: number): boolean {
    if (left <= 0 && captures(board, 'w') === 0) return false
    const key = `${left}${board}`
    let answer = this.reached.get(key)
    if (answer === undefined) {
      answer = optionsFor(board, 'w').some(({ after }) => this.serves(after, left))
      this.reached.set(key, answer)
    }
    return answer
  }

  /** O lance que chega a `after` cumpre o objetivo ou mantém o caminho em `left` lances, contando com ele. */
  serves(after: string, left: number): boolean {
    this.visit()
    const { aim } = this.task
    if (aim === 'hold') return this.keeps(after, 'b', 2 * left - 1)
    if (this.met(after, left)) return true
    if (left <= 1 && (aim !== 'centre' || calm(after))) return false
    return optionsFor(after, 'b').every((reply) => this.settled(reply.after, left - 1) || this.reachable(reply.after, left - 1))
  }

  /** Os lances que servem agora. */
  good(board: string, left: number): Option[] {
    return optionsFor(board, 'w').filter(({ after }) => this.serves(after, left))
  }

  /** Melhor valor para as brancas, em pedras, com as capturas seguidas até o fim. Dama vale três. */
  value(board: string, turn: Color, plies: number, low = -Infinity, high = Infinity): number {
    this.visit()
    const options = optionsFor(board, turn)
    if (options.length === 0) return turn === 'b' ? LOST : -LOST
    if (plies <= 0 && options[0]!.move.captures.length === 0) return worth(board)
    let best = turn === 'w' ? -Infinity : Infinity
    for (const { after } of options) {
      const score = this.value(after, other(turn), plies - 1, low, high)
      if (turn === 'w') low = Math.max(low, (best = Math.max(best, score)))
      else high = Math.min(high, (best = Math.min(best, score)))
      if (low >= high) break
    }
    return best
  }
}
