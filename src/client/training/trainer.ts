/** Conduz um exercício: aceita ou recusa cada lance, responde pelas pretas e mostra o que deu errado. */
import { boardAfter, type Color, findMove, isKing, legalMoves, type Move } from '../../shared/rules'
import { balance, calm, captures, centreLead, kings, type Option, optionsFor, Solver, type Task, TOO_MANY } from './solver'

/** Por que um lance não serviu. Guardado no progresso, para apontar o erro mais comum. */
export const CAUSES = ['ameaca', 'encostou', 'caminho', 'abriu', 'pouso', 'sobrou', 'golpe', 'conta', 'livre', 'coroa', 'centro'] as const
export type Cause = (typeof CAUSES)[number]

export interface Miss {
  cause: Cause
  /** O que aconteceu, em números. Os textos ficam em coach.ts. */
  facts: {
    /** Peças que as pretas levaram na primeira resposta. */
    lost: number
    /** Peças que as brancas levaram: no lance recusado ou, na conta, depois da entrega. */
    won: number
    /** Peças que as pretas entregaram antes do golpe. */
    given: number
    /** Saldo do exercício no fim da linha mostrada. */
    total: number
    /** Quantas respostas as pretas tinham. */
    replies: number
    byKing: boolean
  }
  /** Lances que mostram o erro, começando pelas pretas. */
  line: Move[]
  /** Casa que explica o erro. */
  ring: number | null
}

export type Status = 'sua-vez' | 'resposta' | 'errou' | 'lento' | 'certo'

export interface Attempt {
  board: string
  turn: Color
  lastMove: Move | null
  /** Lances certos das brancas até aqui. */
  step: number
  status: Status
  miss: Miss | null
}

/** Um lance a mais só é procurado até aqui, para o celular não travar. */
const SLOWER_LIMIT = 30_000
const LONGEST_LINE = 7

export class Trainer {
  readonly solver: Solver
  private slower: Solver | null = null
  /** Cada consulta tem o seu limite e uma resposta só, para o mesmo lance nunca mudar de julgamento. */
  private late = new Map<string, boolean>()

  constructor(readonly task: Task) {
    this.solver = new Solver(task)
  }

  /**
   * Refaz uma tentativa a partir dos lances, brancas e pretas, pelo motor de regras.
   * Devolve `null` se algum lance não couber: um registro estragado não abre posição impossível.
   */
  follow(moves: readonly number[][]): Attempt | null {
    let now: Attempt = { board: this.task.board, turn: 'w', lastMove: null, step: 0, status: 'sua-vez', miss: null }
    for (const path of moves) {
      if ((now.status !== 'sua-vez' && now.status !== 'resposta') || !Array.isArray(path)) return null
      const move = findMove(now.board, now.turn, path)
      if (!move) return null
      const after = boardAfter(now.board, move)
      if (now.turn === 'b') {
        const over = this.solver.settled(after, this.task.within - now.step)
        now = { ...now, board: after, turn: 'w', lastMove: move, status: over ? 'certo' : 'sua-vez' }
        continue
      }
      const left = this.task.within - now.step
      const played = { ...now, board: after, lastMove: move }
      if (this.solver.serves(after, left)) {
        const over = this.solver.met(after, left)
        now = { ...played, step: now.step + 1, turn: over ? 'w' : 'b', status: over ? 'certo' : 'resposta' }
      } else if (this.arrivesLate(after, left)) {
        now = { ...played, status: 'lento' }
      } else {
        now = { ...played, status: 'errou', miss: this.explain(now.board, { move, after }, left) }
      }
    }
    return now
  }

  /** O lance chega ao objetivo com um lance a mais: não é erro, só não é o que se pediu. */
  private arrivesLate(after: string, left: number): boolean {
    const { aim } = this.task
    if (aim === 'hold' || aim === 'centre') return false
    const key = `${left}${after}`
    let answer = this.late.get(key)
    if (answer !== undefined) return answer
    this.slower ??= new Solver({ ...this.task, within: this.task.within + 1 }, SLOWER_LIMIT)
    this.slower.visited = 0
    try {
      answer = this.slower.serves(after, left + 1)
    } catch (reason) {
      if (reason !== TOO_MANY) throw reason
      answer = false
    }
    this.late.set(key, answer)
    return answer
  }

  /**
   * A resposta das pretas: a que resiste mais. Entre iguais, `round` alterna, para uma nova
   * tentativa mostrar outra.
   */
  answer({ board, step }: Attempt, round: number): number[] {
    const replies = optionsFor(board, 'b')
    const left = this.task.within - step
    const pressure = replies.map(({ after }) => {
      // Uma resposta que encerra o exercício não resiste nada.
      if (this.solver.settled(after, left)) return -Infinity
      if (this.task.aim === 'hold') return -this.solver.good(after, left).length
      let needed = 1
      while (needed < left && !this.solver.reachable(after, needed)) needed++
      return needed
    })
    const toughest = replies.filter((_, i) => pressure[i] === Math.max(...pressure))
    return toughest[(round - 1) % toughest.length]!.move.path
  }

  /** Os lances que servem agora, para as dicas que mostram a peça e a casa. */
  good = ({ board, step }: Attempt): Option[] => this.solver.good(board, this.task.within - step)

  /** O objetivo não depende de perder peça: o lance é seguro, mas não muda o centro. */
  private harmless(after: string): boolean {
    return this.task.aim === 'centre' && this.solver.keeps(after, 'b', 3)
  }

  /** Os lances que mostram por que `after` não serve. Vazio quando não há o que mostrar. */
  private refute(after: string, left: number): Move[] {
    const { solver, task } = this
    if (this.harmless(after)) return []
    const line: Move[] = []
    let board = after
    let turn = 'b' as Color
    const push = (option: Option) => {
      line.push(option.move)
      board = option.after
      turn = turn === 'w' ? 'b' : 'w'
    }
    const best = (options: Option[], plies: number) => {
      const scores = options.map((o) => solver.value(o.after, turn === 'w' ? 'b' : 'w', plies))
      return options[scores.indexOf(turn === 'w' ? Math.max(...scores) : Math.min(...scores))]!
    }

    if (task.aim === 'hold' || task.aim === 'centre') {
      const ruined = () => balance(board) < balance(task.board) || kings(board, 'b') > kings(task.board, 'b')
      let plies = task.aim === 'hold' ? 2 * left - 1 : 3
      while (line.length < LONGEST_LINE) {
        const options = optionsFor(board, turn)
        if (options.length === 0 || (ruined() && options[0]!.move.captures.length === 0)) break
        const next = turn === 'w' ? 'b' : 'w'
        // As pretas seguem pelos lances que ganham peça; as brancas, pelos que perdem menos.
        const winning = turn === 'b' ? options.filter((o) => !solver.keeps(o.after, next, plies - 1)) : options
        push(best(winning.length > 0 ? winning : options, Math.max(0, plies - 1)))
        plies--
      }
      return line
    }

    const replies = optionsFor(after, 'b')
    const spoilers = replies.filter((o) => left <= 1 || !solver.reachable(o.after, left - 1))
    push(best(spoilers, 1))
    while (line.length < LONGEST_LINE && captures(board, turn) > 0) push(best(optionsFor(board, turn), 0))
    return line
  }

  private explain(before: string, { move, after }: Option, left: number): Miss {
    const { task } = this
    const line = this.refute(after, left)
    const from = move.path[0]!
    const to = move.path.at(-1)!
    const boards = [after]
    for (const step of line) boards.push(boardAfter(boards.at(-1)!, step))
    const end = boards.at(-1)!
    const reply = line[0]
    const hits = reply?.captures ?? []
    const facts: Miss['facts'] = {
      lost: hits.length,
      won: move.captures.length,
      given: 0,
      total: balance(end) - balance(task.board),
      replies: legalMoves(after, 'b').length === 0 ? 0 : optionsFor(after, 'b').length,
      byKing: !!reply && isKing(after[reply.path[0]!]!),
    }
    const miss = (cause: Cause, ring: number | null = null): Miss => ({ cause, facts, line, ring })
    // Sem lance a mostrar: ou o centro não basta, ou a troca acabou com peça a menos.
    if (!reply) return miss(facts.total < 0 ? 'conta' : 'centro')

    /** Quanto cada lado levou na linha mostrada. As pretas começam. */
    const taken = (color: Color) => line.reduce((sum, { captures }, i) => sum + ((i % 2 === 0) === (color === 'b') ? captures.length : 0), 0)
    const change = balance(end) - balance(before)
    if (change >= 0 && kings(end, 'b') > kings(before, 'b')) {
      const crowning = line.findIndex((_, i) => kings(boards[i + 1]!, 'b') > kings(boards[i]!, 'b'))
      return miss('coroa', line[crowning]!.path.at(-1)!)
    }
    if (hits.length > 0) {
      /** Em que salto a peça que jogou cai. Zero: ela estava encostada. */
      const hit = hits.indexOf(to)
      const landing = reply.path[Math.max(0, hit) + 1]!
      if (change >= 0 && move.captures.length === 0) return { ...miss('conta'), facts: { ...facts, won: taken('w'), lost: taken('b') } }
      if (move.captures.length > 0) return hit >= 0 ? miss('pouso', landing) : miss('sobrou', landing)
      const same = [...hits].sort().join()
      if (legalMoves(before, 'b').some((m) => m.path[0] === reply.path[0] && [...m.captures].sort().join() === same)) return miss('ameaca', landing)
      if (hit >= 0) return miss(hit === 0 ? 'encostou' : 'caminho', landing)
      if (reply.path.includes(from)) return miss('abriu', from)
      return miss('sobrou', landing)
    }
    if (taken('b') > 0 && change < 0) return { ...miss('golpe'), facts: { ...facts, given: taken('w'), lost: taken('b') } }
    return miss('livre')
  }
}

/** O que a pessoa fez para resolver, tirado dos lances que ela jogou. */
export interface Story {
  /** Peças entregues e capturadas pelas brancas. */
  lost: number
  won: number
  /** Maior captura das brancas em um lance só. */
  most: number
  /** Respostas que as pretas tinham depois do primeiro lance. */
  replies: number
  /** Lances legais e lances que serviam, no começo. */
  legal: number
  good: number
  /** Como terminou. */
  crowned: boolean
  over: 'sem-pecas' | 'sem-lances' | null
  centre: { white: number; black: number }
  /** O primeiro lance foi calmo: não capturou nem deixou captura. */
  quiet: boolean
  /** Na defesa: a peça que saiu estava ameaçada, ou a que chegou fechou a casa da captura. */
  fled: boolean
  shut: boolean
  moves: number
}

export function tell({ task, solver }: Trainer, moves: readonly number[][]): Story {
  let board = task.board
  const story: Story = {
    lost: 0,
    won: 0,
    most: 0,
    replies: 0,
    legal: optionsFor(board, 'w').length,
    good: solver.good(board, task.within).length,
    crowned: false,
    over: null,
    centre: { white: 0, black: 0 },
    quiet: false,
    fled: false,
    shut: false,
    moves: Math.ceil(moves.length / 2),
  }
  moves.forEach((path, i) => {
    const turn: Color = i % 2 === 0 ? 'w' : 'b'
    const move = findMove(board, turn, path)!
    const before = board
    board = boardAfter(board, move)
    if (turn === 'w') {
      story.won += move.captures.length
      story.most = Math.max(story.most, move.captures.length)
    } else story.lost += move.captures.length
    if (i > 0) return
    const threats = legalMoves(before, 'b').filter((m) => m.captures.length > 0)
    story.replies = optionsFor(board, 'b').length
    story.quiet = move.captures.length === 0 && calm(board)
    story.fled = story.quiet && threats.some((m) => m.captures.includes(move.path[0]!))
    story.shut = story.quiet && !story.fled && threats.some((m) => m.path.slice(1).includes(move.path.at(-1)!))
  })
  story.crowned = kings(board, 'w') > kings(task.board, 'w')
  // Só há vitória se a vez ficou com as pretas.
  if (moves.length % 2 === 1 && legalMoves(board, 'b').length === 0) story.over = /b/i.test(board) ? 'sem-lances' : 'sem-pecas'
  const lead = centreLead(board)
  const white = [35, 37, 26, 28].filter((sq) => board[sq] === 'w' || board[sq] === 'W').length
  story.centre = { white, black: white - lead }
  return story
}
