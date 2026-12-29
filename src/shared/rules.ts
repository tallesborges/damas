/**
 * Damas brasileiras (64 casas). Fonte das regras: CBJD, "Regras Oficiais de Jogo de Damas".
 *
 * O tabuleiro é uma string de 64 casas, da esquerda para a direita e de cima para baixo,
 * vista pelo lado das brancas. a1 (casa escura) é o índice 56.
 */
export type Color = 'w' | 'b'
export type Cell = '.' | 'w' | 'b' | 'W' | 'B'

/** `path` começa na casa de origem. `captures[i]` fica entre `path[i]` e `path[i + 1]`. */
export interface Move {
  path: number[]
  captures: number[]
}

export type EndReason = 'sem-pecas' | 'sem-lances' | 'desistencia' | 'vinte-lances' | 'final-empatado' | 'repeticao'

export interface Result {
  winner: Color | null
  reason: EndReason
}

export interface Game {
  board: string
  turn: Color
  ply: number
  lastMove: Move | null
  result: Result | null
  /** Meios-lances seguidos só de damas, sem captura. */
  quiet: number
  /** Meios-lances desde que um final teoricamente empatado apareceu. */
  ending: number
  /** Posições desde o último lance irreversível, para a tríplice repetição. */
  seen: string[]
}

const START = [
  '.b.b.b.b',
  'b.b.b.b.',
  '.b.b.b.b',
  '........',
  '........',
  'w.w.w.w.',
  '.w.w.w.w',
  'w.w.w.w.',
].join('')

const DIAGONALS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
] as const

/** 20 lances de cada jogador. */
export const QUIET_LIMIT = 40
/** 5 lances de cada jogador. */
export const ENDING_LIMIT = 10

export const rowOf = (sq: number) => sq >> 3
export const colOf = (sq: number) => sq & 7
export const isDark = (sq: number) => (rowOf(sq) + colOf(sq)) % 2 === 1
export const other = (color: Color): Color => (color === 'w' ? 'b' : 'w')
export const isKing = (cell: string) => cell === 'W' || cell === 'B'
export const squareName = (sq: number) => 'abcdefgh'[colOf(sq)]! + (8 - rowOf(sq))

export function colorOf(cell: string | undefined): Color | null {
  if (cell === 'w' || cell === 'W') return 'w'
  if (cell === 'b' || cell === 'B') return 'b'
  return null
}

function step(sq: number, dr: number, dc: number): number {
  const r = rowOf(sq) + dr
  const c = colOf(sq) + dc
  return r < 0 || r > 7 || c < 0 || c > 7 ? -1 : r * 8 + c
}

function slides(board: string, from: number): Move[] {
  const cell = board[from]!
  const color = colorOf(cell)
  const forward = color === 'w' ? -1 : 1
  const moves: Move[] = []
  for (const [dr, dc] of DIAGONALS) {
    if (!isKing(cell) && dr !== forward) continue
    let to = step(from, dr, dc)
    while (to >= 0 && board[to] === '.') {
      moves.push({ path: [from, to], captures: [] })
      if (!isKing(cell)) break
      to = step(to, dr, dc)
    }
  }
  return moves
}

/**
 * Todas as sequências completas de captura de uma peça. As peças capturadas continuam no
 * tabuleiro até o fim do lance: não podem ser saltadas de novo e bloqueiam a passagem.
 */
function captureRoutes(board: string, from: number): Move[] {
  const cell = board[from]!
  const enemy = other(colorOf(cell)!)
  const flying = isKing(cell)
  const cells = [...board]
  cells[from] = '.'
  const routes: Move[] = []

  const walk = (sq: number, path: number[], captures: number[]) => {
    let extended = false
    for (const [dr, dc] of DIAGONALS) {
      let over = step(sq, dr, dc)
      while (flying && over >= 0 && cells[over] === '.') over = step(over, dr, dc)
      if (over < 0 || colorOf(cells[over]) !== enemy || captures.includes(over)) continue
      let land = step(over, dr, dc)
      while (land >= 0 && cells[land] === '.') {
        extended = true
        walk(land, [...path, land], [...captures, over])
        if (!flying) break
        land = step(land, dr, dc)
      }
    }
    if (!extended && captures.length > 0) routes.push({ path, captures })
  }

  walk(from, [from], [])
  return routes
}

function piecesOf(board: string, color: Color): number[] {
  const squares: number[] = []
  for (let sq = 0; sq < 64; sq++) if (colorOf(board[sq]) === color) squares.push(sq)
  return squares
}

/** Lances legais, já com captura obrigatória e lei da maioria. */
export function legalMoves(board: string, turn: Color): Move[] {
  const pieces = piecesOf(board, turn)
  const routes = pieces.flatMap((sq) => captureRoutes(board, sq))
  if (routes.length > 0) {
    const most = Math.max(...routes.map((m) => m.captures.length))
    return routes.filter((m) => m.captures.length === most)
  }
  return pieces.flatMap((sq) => slides(board, sq))
}

/** Tabuleiro depois do lance. A pedra só é promovida quando termina o lance na última linha. */
export function boardAfter(board: string, move: Move): string {
  const cells = [...board]
  const from = move.path[0]!
  const to = move.path.at(-1)!
  const cell = cells[from]!
  cells[from] = '.'
  for (const sq of move.captures) cells[sq] = '.'
  const crowned = (cell === 'w' && rowOf(to) === 0) || (cell === 'b' && rowOf(to) === 7)
  cells[to] = crowned ? cell.toUpperCase() : cell
  return cells.join('')
}

const onLongDiagonal = (sq: number) => rowOf(sq) + colOf(sq) === 7

/** Finais que a regra oficial declara empatados depois de 5 lances de cada jogador. */
export function isDrawnEnding(board: string): boolean {
  const count = { w: 0, b: 0, W: 0, B: 0 }
  for (const cell of board) if (cell !== '.') count[cell as keyof typeof count]++
  const white = { kings: count.W, total: count.W + count.w }
  const black = { kings: count.B, total: count.B + count.b }
  if (white.kings === 0 || black.kings === 0) return false
  const [strong, weak] = white.total >= black.total ? [white, black] : [black, white]
  if (strong.total === 2 && weak.total === 2) return strong.kings + weak.kings >= 3
  if (strong.total <= 2 && weak.total === 1) return true
  if (strong.total === 3 && weak.total === 1) {
    return onLongDiagonal(board.indexOf(weak === white ? 'W' : 'B'))
  }
  return false
}

export function newGame(): Game {
  return {
    board: START,
    turn: 'w',
    ply: 0,
    lastMove: null,
    result: null,
    quiet: 0,
    ending: 0,
    seen: [START + 'w'],
  }
}

export function findMove(board: string, turn: Color, path: readonly number[]): Move | null {
  return (
    legalMoves(board, turn).find((m) => m.path.length === path.length && m.path.every((sq, i) => sq === path[i])) ??
    null
  )
}

/** Aplica um lance que veio de `legalMoves` ou `findMove`. */
export function play(game: Game, move: Move): Game {
  const board = boardAfter(game.board, move)
  const turn = other(game.turn)
  const irreversible = move.captures.length > 0 || !isKing(game.board[move.path[0]!]!)
  const key = board + turn
  const seen = irreversible ? [key] : [...game.seen, key]
  const quiet = irreversible ? 0 : game.quiet + 1
  const ending = isDrawnEnding(board) ? (isDrawnEnding(game.board) ? game.ending + 1 : 0) : 0

  let result: Result | null = null
  if (piecesOf(board, turn).length === 0) result = { winner: game.turn, reason: 'sem-pecas' }
  else if (legalMoves(board, turn).length === 0) result = { winner: game.turn, reason: 'sem-lances' }
  else if (seen.filter((k) => k === key).length >= 3) result = { winner: null, reason: 'repeticao' }
  else if (ending >= ENDING_LIMIT) result = { winner: null, reason: 'final-empatado' }
  else if (quiet >= QUIET_LIMIT) result = { winner: null, reason: 'vinte-lances' }

  return { board, turn, ply: game.ply + 1, lastMove: move, result, quiet, ending, seen }
}

/** Lances que faltam para cada lado até o empate por contagem, ou `null` enquanto está longe. */
export function drawIn({ result, quiet, ending }: Game): number | null {
  const plies = Math.min(QUIET_LIMIT - quiet, ending > 0 ? ENDING_LIMIT - ending : Infinity)
  return !result && plies <= ENDING_LIMIT ? Math.ceil(plies / 2) : null
}

export type Refusal =
  | { why: 'casa-clara' | 'ocupada' | 'para-tras' | 'uma-casa' | 'diagonal' | 'bloqueado' | 'sem-saida' }
  | { why: 'captura-obrigatoria' }
  | { why: 'maioria'; most: number; here: number }
  | { why: 'continue' }

/** Por que esta peça da vez não pode jogar agora. `null` quando ela pode. */
export function whyNotPiece(board: string, turn: Color, from: number): Refusal | null {
  const moves = legalMoves(board, turn)
  if (moves.some((m) => m.path[0] === from)) return null
  const most = moves[0]?.captures.length ?? 0
  if (most === 0) return { why: 'sem-saida' }
  const here = Math.max(0, ...captureRoutes(board, from).map((m) => m.captures.length))
  return here > 0 ? { why: 'maioria', most, here } : { why: 'captura-obrigatoria' }
}

/** Por que a peça em `from` não pode ir para `to`. Só faz sentido para destinos ilegais. */
export function whyNotSquare(board: string, turn: Color, from: number, to: number): Refusal {
  if (!isDark(to)) return { why: 'casa-clara' }
  if (board[to] !== '.') return { why: 'ocupada' }
  const most = legalMoves(board, turn)[0]?.captures.length ?? 0
  if (most > 0) {
    const here = Math.max(
      0,
      ...captureRoutes(board, from)
        .filter((m) => m.path.includes(to))
        .map((m) => m.captures.length),
    )
    return here > 0 && here < most ? { why: 'maioria', most, here } : { why: 'captura-obrigatoria' }
  }
  const dr = rowOf(to) - rowOf(from)
  const dc = colOf(to) - colOf(from)
  if (Math.abs(dr) !== Math.abs(dc)) return { why: 'diagonal' }
  if (isKing(board[from]!)) return { why: 'bloqueado' }
  if (Math.sign(dr) !== (turn === 'w' ? -1 : 1)) return { why: 'para-tras' }
  return { why: 'uma-casa' }
}
