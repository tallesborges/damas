/**
 * Garimpa posições para o Centro de Treinamento. Joga partidas do computador contra ele mesmo e
 * monta finais, e testa cada posição com o mesmo juiz que o jogo usa. Escreve uma linha JSON por achado.
 * Uso: bun tools/training/mine.ts <semente> <segundos> <arquivo> [partidas]. Veja tools/training/build.ts.
 * Com `partidas`, só posições de jogo: é onde as iscas e o centro são mais raros.
 */
import { type Level, think } from '../../src/offline/bot'
import { type Aim, balance, calm, captures, centreLead, kings, type Option, optionsFor, pieceCount, Solver, type Task, TOO_MANY } from '../../src/client/training/solver'
import type { ThemeId } from '../../src/client/training/themes'
import { isDark, newGame, play, rowOf } from '../../src/shared/rules'

export interface Find extends Task {
  theme: ThemeId
  /** Lances legais e lances que servem no começo. */
  legal: number
  good: number
  /** Respostas das pretas, no pior caso, depois de um lance que serve. */
  replies: number
  pieces: number
  /** Posições que o juiz examina para corrigir o primeiro lance. */
  cost: number
  /** Objetivo do misto, quando ele é outro. */
  mixed?: { aim: Aim; within: number; good: number }
  game: string
}

/** Sorteio repetível. */
export function dice(seed: number) {
  let state = (seed * 7919 + 12345) % 2147483647
  return () => {
    state = (state * 48271) % 2147483647
    return state / 2147483647
  }
}

const SWAP: Record<string, string> = { w: 'b', b: 'w', W: 'B', B: 'W', '.': '.' }
/** A mesma posição vista do outro lado, para as brancas serem sempre quem joga. */
const turned = (board: string) => [...board].reverse().map((cell) => SWAP[cell]).join('')

const LIMIT = 60_000
/** O celular precisa corrigir o lance na hora. */
const MAX_COST = 9_000

function* solves(board: string, aim: Aim, needs: number[], most: number) {
  for (let within = 1; within <= most; within++) {
    for (const need of needs) {
      const solver = new Solver({ board, aim, need, within }, LIMIT)
      if (!solver.reachable(board, within)) continue
      yield { solver, good: solver.good(board, within), within, need }
      return
    }
  }
}

/** Nenhum lance recusado chega ao mesmo objetivo com um lance a mais: errar é errar mesmo. */
function sharp({ task }: Solver, options: Option[], good: Option[]): boolean {
  const slower = new Solver({ ...task, within: task.within + 1 }, LIMIT)
  const chosen = new Set(good.map((o) => o.after))
  return options.every(({ after }) => chosen.has(after) || !slower.serves(after, task.within + 1))
}

const costOf = (task: Task) => {
  const solver = new Solver(task)
  solver.good(task.board, task.within)
  return solver.visited
}

function* study(board: string, game: string): Generator<Find> {
  const options = optionsFor(board, 'w')
  const legal = options.length
  if (legal < 2 || optionsFor(board, 'b').length === 0) return
  const pieces = pieceCount(board)
  const taking = captures(board, 'w')
  const queens = kings(board, 'w') + kings(board, 'b')
  const replies = (good: Option[]) => Math.max(...good.map((o) => optionsFor(o.after, 'b').length))
  const found = (theme: ThemeId, task: Task, good: Option[], mixed?: Find['mixed']): Find | null => {
    const cost = costOf(task)
    if (cost > MAX_COST) return null
    return { theme, ...task, legal, good: good.length, replies: replies(good), pieces, cost, mixed, game }
  }

  // Finais: poucas peças, ao menos uma dama branca, vitória forçada.
  if (kings(board, 'w') > 0 && pieces <= 7) {
    for (const { solver, good, within } of solves(board, 'win', [1], 5)) {
      if (legal >= 4 && good.length <= legal / 2 && good.length <= 6) {
        const find = found('finais', solver.task, good)
        if (find) yield find
      }
      if (within > 1) return
    }
    return
  }

  if (Math.abs(balance(board)) > 2) return
  const few = Math.max(1, Math.floor(legal * 0.34))

  if (taking > 0) {
    if (legal < 2 || queens > 1) return
    for (const aim of ['win', 'gain'] as const) {
      for (const { solver, good, within } of solves(board, aim, aim === 'gain' ? [4, 3, 2] : [1], 3)) {
        if (good.length > legal / 2 || (within === 1 && taking < 2)) continue
        if (aim === 'win' && pieces > 9) continue
        if (!sharp(solver, options, good)) continue
        const find = found('capturas', solver.task, good)
        if (find) return yield find
      }
    }
    return
  }

  if (queens > 0 || legal < 3) return

  for (const aim of ['win', 'crown', 'gain'] as const) {
    if (aim === 'win' && pieces > 9) continue
    for (const { solver, good, within } of solves(board, aim, aim === 'gain' ? [3, 2, 1] : [1], 3)) {
      if (within < 2 || good.length > few) continue
      const baits = good.filter((o) => !calm(o.after)).length
      const theme = baits === good.length ? 'iscas' : baits === 0 ? 'armadilhas' : null
      if (!theme || (theme === 'armadilhas' && replies(good) < 2)) continue
      if (!sharp(solver, options, good)) continue
      const find = found(theme, solver.task, good)
      if (find) yield find
    }
  }

  const threatened = new Solver({ board, aim: 'hold', need: 0, within: 1 })
  const exposed = !threatened.keeps(board, 'b', 1)
  let before = legal
  for (const within of [1, 2, 3]) {
    const solver = new Solver({ board, aim: 'hold', need: 0, within }, LIMIT)
    const good = solver.good(board, within)
    if (good.length === 0) break
    if (good.length <= Math.max(1, Math.floor(legal * 0.4)) && good.length < before && (exposed || (within > 1 && !solver.keeps(board, 'b', 3)))) {
      const find = found('defesa', solver.task, good)
      if (find) yield find
      break
    }
    before = good.length
  }

  if (pieces < 7) return
  const lead = centreLead(board)
  for (const need of [lead + 1, lead + 2]) {
    if (need < 1) continue
    for (const { solver, good, within } of solves(board, 'centre', [need], 2)) {
      if (good.length > Math.max(1, legal * 0.4)) continue
      const tempting = options.some((o) => centreLead(o.after) >= need && !good.includes(o))
      if (!tempting && need === lead + 1 && within === 1 && pieces > 10) continue
      let mixed: Find['mixed']
      for (const n of [1, 2]) {
        const hold = new Solver({ board, aim: 'hold', need: 0, within: n }, LIMIT)
        const safe = hold.good(board, n)
        if (safe.length === 0 || safe.length > Math.max(1, legal * 0.45)) continue
        if (safe.every((o) => centreLead(o.after) > lead)) mixed = { aim: 'hold', within: n, good: safe.length }
        break
      }
      const find = found('centro', solver.task, good, mixed)
      if (find) yield find
    }
  }
}

/** Posições de partida, com aberturas sorteadas e níveis misturados. */
function* games(random: () => number, seed: number): Generator<[string, string]> {
  for (let n = 0; ; n++) {
    let game = newGame()
    const loose = 4 + Math.floor(random() * 8)
    const levels: Level[] = [random() < 0.5 ? 'facil' : 'medio', random() < 0.4 ? 'facil' : 'medio']
    while (!game.result && game.ply < 110) {
      const options = optionsFor(game.board, game.turn)
      const any = game.ply < loose || random() < 0.06
      const move = any ? options[Math.floor(random() * options.length)]!.move : think(game, levels[game.ply % 2]!, { random })
      if (game.ply >= 6) yield [game.turn === 'w' ? game.board : turned(game.board), `${seed}.${n}`]
      game = play(game, move)
    }
  }
}

/** Finais, posições com poucas peças e capturas com escolha, montados por sorteio. */
function* sketches(random: () => number, seed: number, about: 'finais' | 'poucas' | 'capturas'): Generator<[string, string]> {
  const dark = Array.from({ length: 64 }, (_, sq) => sq).filter(isDark)
  for (let n = 0; ; n++) {
    const cells = Array<string>(64).fill('.')
    const put = (cell: string) => {
      for (;;) {
        const sq = dark[Math.floor(random() * 32)]!
        const row = rowOf(sq)
        if (cells[sq] !== '.' || (cell === 'w' && (row === 0 || random() * 8 > row + 2)) || (cell === 'b' && (row === 7 || random() * 8 > 9 - row))) continue
        cells[sq] = cell
        return
      }
    }
    const count = (least: number, most: number) => least + Math.floor(random() * (most - least + 1))
    if (about === 'finais') {
      const crowned = count(1, 3)
      for (let i = 0; i < crowned; i++) put('W')
      for (let i = count(0, 3 - Math.min(crowned, 2)); i > 0; i--) put('w')
      const rival = random() < 0.35 ? 1 : 0
      for (let i = 0; i < rival; i++) put('B')
      for (let i = count(rival ? 0 : 1, 3); i > 0; i--) put('b')
    } else if (about === 'capturas') {
      if (random() < 0.35) put('W')
      for (let i = count(1, 6); i > 0; i--) put('w')
      for (let i = count(3, 9); i > 0; i--) put('b')
      const board = cells.join('')
      if (captures(board, 'w') < 2 || optionsFor(board, 'w').length < 2) continue
    } else {
      const size = count(2, 6)
      for (let i = 0; i < size; i++) put('w')
      for (let i = Math.max(1, size + count(-1, 1)); i > 0; i--) put('b')
    }
    yield [cells.join(''), `${seed}.${about[0]}${n}`]
  }
}

if (import.meta.main) {
  const [seed, seconds, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]!]
  const random = dice(seed)
  const matches = [games(random, seed), games(random, seed + 5000)]
  const sources = process.argv[5] === 'partidas' ? matches : [...matches, sketches(random, seed, 'poucas'), sketches(random, seed, 'finais'), sketches(random, seed, 'capturas'), sketches(random, seed, 'capturas')]
  const until = performance.now() + seconds * 1000
  const seen = new Set<string>()
  const file = Bun.file(out).writer()
  const count: Record<string, number> = { vistas: 0 }
  while (performance.now() < until) {
    for (const source of sources) {
      const [board, game] = source.next().value!
      if (seen.has(board)) continue
      seen.add(board)
      count.vistas!++
      try {
        for (const find of study(board, game)) {
          count[find.theme] = (count[find.theme] ?? 0) + 1
          file.write(`${JSON.stringify(find)}\n`)
        }
      } catch (reason) {
        if (reason !== TOO_MANY) throw reason
        count.caras = (count.caras ?? 0) + 1
      }
    }
  }
  await file.end()
  console.log(JSON.stringify(count))
}
