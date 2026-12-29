/** Os exercícios do Centro de Treinamento: o formato do banco e como cada posição se classifica. */
import { isDark, isKing } from '../../shared/rules'
import { type Aim, calm, captures, kings, optionsFor, Solver, type Task } from './solver'
import type { ThemeId } from './themes'

export const TOP_LEVEL = 5

export interface Drill extends Task {
  /** Sai da posição: continua o mesmo quando o banco é refeito. */
  id: string
  theme: ThemeId
  /** 1 a 5. */
  level: number
  /** Variação dentro do fundamento; veja `kindOf`. */
  kind: string
  /** Desenho da solução, igual para posições que se resolvem com os mesmos movimentos. */
  motif: string
  /** O que se pede no misto, sem falar do fundamento. `null`: esta posição não entra no misto. */
  mixed: Task | null
}

const DARK = Array.from({ length: 64 }, (_, sq) => sq).filter(isDark)
const AIMS: Record<string, Aim> = { v: 'win', g: 'gain', d: 'crown', s: 'hold', c: 'centre' }
const LETTERS = Object.fromEntries(Object.entries(AIMS).map(([letter, aim]) => [aim, letter])) as Record<Aim, string>

const hash = (text: string) => {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0
  return h.toString(36)
}
export const motifCode = (shape: string) => hash(shape).padStart(4, '0').slice(-4)

/** Uma linha do banco: 32 casas escuras, objetivo, saldo pedido, lances, variação, misto e desenho. */
export function encode({ board, aim, need, within, kind, motif, mixed }: Omit<Drill, 'id' | 'theme' | 'level'>): string {
  return DARK.map((sq) => board[sq]).join('') + LETTERS[aim] + need + within + kind + (mixed?.within ?? '-') + motif
}

export function decode(theme: ThemeId, level: number, line: string): Drill {
  const cells = Array<string>(64).fill('.')
  DARK.forEach((sq, i) => {
    cells[sq] = line[i]!
  })
  const board = cells.join('')
  const task: Task = { board, aim: AIMS[line[32]!]!, need: Number(line[33]), within: Number(line[34]) }
  // No misto muda só o prazo. No centro muda também o objetivo, que diria o nome do fundamento.
  const mixed: Task | null = line[36] === '-' ? null : { ...task, ...(theme === 'centro' && { aim: 'hold', need: 0 }), within: Number(line[36]) }
  return { ...task, id: hash(theme + line.slice(0, 35)), theme, level, kind: line[35]!, motif: line.slice(37), mixed }
}

/**
 * A variação do exercício, para o reforço trazer uma posição parecida e a explicação falar do que importa.
 * - iscas: `v` vence, `d` faz dama, `m` entrega mais de uma, `u` entrega uma
 * - capturas: `c` a captura prepara a próxima, `D` com a dama, `p` com a pedra
 * - centro: `p` prepara antes, `t` troca, `o` ocupa
 * - armadilhas: `v` vence, `d` faz dama, `a` ganha peça
 * - defesa: `g` golpe ainda escondido, `t` troca, `u` foge, `f` fecha a casa, `b` outro jeito
 * - finais: `d` contra dama, `p` contra pedras
 */
export function kindOf(theme: ThemeId, task: Task): string {
  const { board, aim, within } = task
  const best = new Solver(task).good(board, within)[0]!
  const from = best.move.path[0]!
  if (theme === 'finais') return kings(board, 'b') > 0 ? 'd' : 'p'
  if (theme === 'capturas') return within > 1 ? 'c' : isKing(board[from]!) ? 'D' : 'p'
  if (theme === 'centro') return within > 1 ? 'p' : calm(best.after) ? 'o' : 't'
  if (theme === 'defesa') {
    if (new Solver(task).keeps(board, 'b', 1)) return 'g'
    if (!calm(best.after)) return 't'
    const threats = optionsFor(board, 'b').filter(({ move }) => move.captures.length > 0)
    if (threats.some(({ move }) => move.captures.includes(from))) return 'u'
    return threats.some(({ move }) => move.path.includes(best.move.path.at(-1)!)) ? 'f' : 'b'
  }
  if (aim === 'win') return 'v'
  if (aim === 'crown') return 'd'
  if (theme === 'armadilhas') return 'a'
  return captures(best.after, 'b') > 1 ? 'm' : 'u'
}
