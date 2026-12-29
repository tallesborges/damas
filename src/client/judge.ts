/**
 * O professor da Escola: diz se um lance ainda leva ao objetivo da lição, escolhe a resposta das
 * pretas e explica o erro. Tudo sai de `legalMoves`, testando todas as respostas possíveis.
 */
import { boardAfter, type Color, findMove, isDark, isKing, legalMoves, type Move, squareName } from '../shared/rules'
import type { Goal, Lesson } from './lessons'

const squareAt = (name: string) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]!)
export const moveName = (move: Move) => move.path.map(squareName).join(move.captures.length > 0 ? 'x' : '-')

export function placed({ white, black }: Lesson): string {
  const cells = Array<string>(64).fill('.')
  for (const [side, color] of [[white, 'w'], [black, 'b']] as const) {
    for (const piece of side.split(' ').filter(Boolean)) {
      const king = piece.startsWith('D')
      const sq = squareAt(king ? piece.slice(1) : piece)
      if (!isDark(sq) || cells[sq] !== '.') throw new Error(`peça mal colocada: ${piece}`)
      cells[sq] = king ? color.toUpperCase() : color
    }
  }
  return cells.join('')
}

export const goalSquares = ({ goal }: Lesson) => (goal.land ?? []).map(squareAt)

interface Option {
  move: Move
  after: string
}

/** Um por posição resultante: a ordem das capturas não muda nada. */
function optionsFor(board: string, turn: Color): Option[] {
  const found = new Map<string, Option>()
  for (const move of legalMoves(board, turn)) {
    const after = boardAfter(board, move)
    if (!found.has(after)) found.set(after, { move, after })
  }
  return [...found.values()]
}

/** Quantas peças as pretas capturam agora. */
const threat = (board: string) => legalMoves(board, 'b')[0]?.captures.length ?? 0

function meets({ land, take, crown, safe, win }: Goal, board: string, { move, after }: Option): boolean {
  const from = move.path[0]!
  const to = move.path.at(-1)!
  return (
    (!land || land.includes(squareName(to))) &&
    (!take || move.captures.length >= take) &&
    (!crown || (board[from] === 'w' && after[to] === 'W')) &&
    (!safe || threat(after) === 0) &&
    (!win || legalMoves(after, 'b').length === 0)
  )
}

const known = new Map<string, boolean>()

/** As brancas jogam e cumprem o objetivo em até `left` lances, seja qual for a resposta. */
function reachable(lesson: Lesson, board: string, left: number): boolean {
  if (left <= 0) return false
  const key = `${lesson.id} ${left} ${board}`
  let answer = known.get(key)
  if (answer === undefined) {
    answer = optionsFor(board, 'w').some((option) => serves(lesson, board, option, left))
    known.set(key, answer)
  }
  return answer
}

/** O lance cumpre o objetivo agora ou mantém o caminho dentro de `left` lances, contando com ele. */
function serves(lesson: Lesson, board: string, option: Option, left: number): boolean {
  if (meets(lesson.goal, board, option)) return true
  if (left <= 1) return false
  if (lesson.solo) return reachable(lesson, option.after, left - 1)
  const replies = optionsFor(option.after, 'b')
  return replies.length > 0 && replies.every(({ after }) => reachable(lesson, after, left - 1))
}

export type Status = 'sua-vez' | 'resposta' | 'errou' | 'certo'

export interface Attempt {
  board: string
  turn: Color
  lastMove: Move | null
  /** Quantos lances certos as brancas já fizeram. */
  step: number
  status: Status
  /** Por que o último lance das brancas não serve. `null` enquanto está tudo certo. */
  miss: string | null
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const inMoves = (n: number) => `em ${count(n, 'lance', 'lances')}`

/** Quantos lances além do combinado ainda vale procurar antes de dizer que o caminho se perdeu. */
const SLOWER = 2

function explainMiss(lesson: Lesson, step: number, board: string, option: Option): string {
  const own = lesson.misses?.[step]?.[moveName(option.move)]
  const { goal, solo, within } = lesson
  const left = within - step
  if (solo) {
    if (left <= 1) return 'Os lances acabaram antes da casa marcada.'
    const far = `Dessa casa não se chega à marcada ${inMoves(left - 1)}.`
    return isKing(board[option.move.path[0]!]!) ? far : `${far} Pedra não volta.`
  }
  const lost = threat(option.after)
  const why = lost > 0 ? `As pretas capturaram ${count(lost, 'peça', 'peças')}.` : 'Nada obrigava as pretas a capturar, e elas jogaram livres.'
  if (goal.win) {
    const slower = serves(lesson, board, option, left + SLOWER)
    if (slower) return `${own ?? why} Ainda dá para vencer, mas em mais lances.`
    return own ?? `${why} A vitória ${inMoves(within)} escapou.`
  }
  return own ?? `${why} O objetivo não sai a tempo.`
}

/** As pretas só mostram a resposta ao erro quando ela explica alguma coisa. */
const repliesToMiss = ({ goal, within, solo }: Lesson, after: string) =>
  !solo && (goal.win || within > 1 || threat(after) > 0) && legalMoves(after, 'b').length > 0

/**
 * Refaz uma tentativa a partir dos lances, brancas e pretas, pelo motor de regras.
 * Devolve `null` se algum lance não couber: um registro estragado não abre posição impossível.
 */
export function follow(lesson: Lesson, moves: readonly number[][]): Attempt | null {
  let now: Attempt = { board: placed(lesson), turn: 'w', lastMove: null, step: 0, status: 'sua-vez', miss: null }
  for (const path of moves) {
    if (now.status === 'errou' || now.status === 'certo' || !Array.isArray(path)) return null
    const move = findMove(now.board, now.turn, path)
    if (!move) return null
    const after = boardAfter(now.board, move)
    if (now.turn === 'b') {
      now = { ...now, board: after, turn: 'w', lastMove: move, status: now.miss ? 'errou' : 'sua-vez' }
      continue
    }
    const option = { move, after }
    const left = lesson.within - now.step
    if (meets(lesson.goal, now.board, option)) {
      now = { ...now, board: after, lastMove: move, step: now.step + 1, status: 'certo' }
    } else if (serves(lesson, now.board, option, left)) {
      const status = lesson.solo ? 'sua-vez' : 'resposta'
      now = { ...now, board: after, turn: lesson.solo ? 'w' : 'b', lastMove: move, step: now.step + 1, status }
    } else {
      const miss = explainMiss(lesson, now.step, now.board, option)
      const reply = repliesToMiss(lesson, after)
      now = { ...now, board: after, turn: reply ? 'b' : 'w', lastMove: move, status: reply ? 'resposta' : 'errou', miss }
    }
  }
  return now
}

/**
 * A resposta das pretas. Depois de um erro, a que o aproveita. Depois de um acerto, a que resiste
 * mais; entre iguais, `round` alterna, para uma nova tentativa mostrar outra.
 */
export function answer(lesson: Lesson, { board, step, miss }: Attempt, round: number): number[] {
  const replies = optionsFor(board, 'b')
  const left = lesson.within - step
  if (miss) {
    const spoilers = replies.filter(({ after }) => !reachable(lesson, after, left - 1))
    // Se der, uma que não entregue peça: assim o tabuleiro mostra por que o lance não servia.
    return (spoilers.find(({ after }) => legalMoves(after, 'w')[0]?.captures.length === 0) ?? spoilers[0]!).move.path
  }
  const lasts = replies.map(({ after }) => {
    let needed = 1
    while (needed < left && !reachable(lesson, after, needed)) needed++
    return needed
  })
  const toughest = replies.filter((_, i) => lasts[i] === Math.max(...lasts))
  return toughest[(round - 1) % toughest.length]!.move.path
}

/** Os lances que servem agora, para as dicas que mostram a peça e a casa. */
export const goodMoves = (lesson: Lesson, { board, step }: Attempt): Move[] =>
  optionsFor(board, 'w')
    .filter((option) => serves(lesson, board, option, lesson.within - step))
    .map((option) => option.move)
