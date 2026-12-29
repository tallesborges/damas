/**
 * Monta src/client/training/bank.ts, o banco de exercícios do Centro de Treinamento.
 * Uso: bun tools/training/build.ts <pasta de trabalho> [segundos de cada garimpo] [fundamento].
 * Com 0 segundos, reaproveita o garimpo. Com um fundamento, refaz só a escolha dele.
 *
 * 1. Garimpa em vários processos (mine.ts).
 * 2. Ordena cada fundamento por dificuldade e corta em cinco níveis.
 * 3. Escolhe posições diferentes entre si, e só as que o Difícil do jogo também jogaria.
 */
import { mkdir, readdir } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { think } from '../../src/offline/bot'
import { encode, kindOf, motifCode, TOP_LEVEL } from '../../src/client/training/drills'
import { overlap } from '../../src/client/training/pick'
import { balance, calm, captures, centreLead, kings, optionsFor, Solver, type Task } from '../../src/client/training/solver'
import type { ThemeId } from '../../src/client/training/themes'
import { Trainer } from '../../src/client/training/trainer'
import { boardAfter, colOf, type Move, newGame, rowOf } from '../../src/shared/rules'
import { dice, type Find } from './mine'

const THEMES: ThemeId[] = ['iscas', 'capturas', 'centro', 'armadilhas', 'defesa', 'finais']
/** Do fundamento mais raro no garimpo para o mais comum. */
const RAREST: ThemeId[] = ['iscas', 'armadilhas', 'centro', 'capturas', 'defesa', 'finais']
const PER_LEVEL = 120
/** Com poucas escolhas, chutar renderia domínio. */
const MOST_LUCK = 0.4
const OUT = 'src/client/training/bank.ts'

const taskOf = ({ board, aim, need, within }: Find): Task => ({ board, aim, need, within })

/**
 * Os lances da linha principal, com as pretas resistindo o máximo, e a chance de quem joga qualquer
 * lance legal acertar todos.
 */
function mainLine(task: Task): { line: Move[]; luck: number } {
  const solver = new Solver(task)
  const line: Move[] = []
  // Se mais da metade dos lances serve logo no começo, não há o que achar.
  let luck = solver.good(task.board, task.within).length > optionsFor(task.board, 'w').length / 2 ? Infinity : 1
  let board = task.board
  for (let left = task.within; ; left--) {
    const good = solver.good(board, left)
    const best = good[0]!
    line.push(best.move)
    luck *= good.length / optionsFor(board, 'w').length
    if (solver.met(best.after, left)) return { line, luck }
    const replies = optionsFor(best.after, 'b')
    const needed = replies.map(({ after }) => {
      let n = 1
      while (n < left && !solver.reachable(after, n)) n++
      return n
    })
    const reply = replies[needed.indexOf(Math.max(...needed))]!
    line.push(reply.move)
    board = reply.after
    if (solver.settled(board, left - 1)) return { line, luck }
  }
}

/**
 * O que se pede no misto. Ficam de fora os pedidos que só um fundamento faz: segurar por 3 lances, ganhar 4
 * peças, vencer em 4. E “em 1 lance” viraria pista, então o prazo mínimo é 2: `sharp`, no garimpo, garante
 * que isso não muda a resposta. No centro, só as posições em que segurar o jogo já obriga a ocupar o meio.
 */
function mixedOf(f: Find): Task | null {
  let task = taskOf(f)
  if (f.theme === 'centro') {
    const within = [1, 2].find((n) => {
      const solver = new Solver({ ...task, aim: 'hold', need: 0, within: n })
      const good = solver.good(f.board, n)
      return good.length > 0 && good.every((o) => centreLead(o.after) > centreLead(f.board))
    })
    if (!within) return null
    task = { ...task, aim: 'hold', need: 0, within }
  } else if (task.aim !== 'hold') task.within = Math.max(2, task.within)
  if (task.need > 3 || task.within > (task.aim === 'hold' ? 2 : 3)) return null
  return mainLine(task).luck <= MOST_LUCK ? task : null
}

/** O desenho da linha, sem a posição no tabuleiro: movimentos relativos à casa do primeiro lance. */
function shapeOf(task: Task): string {
  const { line } = mainLine(task)
  const home = line[0]!.path[0]!
  let board = task.board
  const moves = line.map((move) => {
    const cell = board[move.path[0]!]!
    board = boardAfter(board, move)
    return cell + move.path.map((sq) => `${rowOf(sq) - rowOf(home)}${colOf(sq) - colOf(home)}`).join('/')
  })
  if (task.aim !== 'hold' && task.aim !== 'centre') return moves.join(' ')
  // Aqui o lance é curto, e o desenho está nas peças em volta de onde ele sai e de onde ele chega.
  const around = (sq: number) =>
    [-9, -7, 7, 9].map((step) => (Math.abs(colOf(sq + step) - colOf(sq)) === 1 ? (task.board[sq + step] ?? '#') : '#')).join('')
  return `${moves.join(' ')} ${around(home)} ${around(line[0]!.path.at(-1)!)}`
}

function difficulty(f: Find): number {
  const choice = 4 * Math.log2(f.legal / f.good)
  const crowd = 0.9 * f.pieces
  const answers = 1.2 * Math.min(8, f.replies)
  if (f.theme === 'finais') {
    const rivals = f.pieces - [...f.board].filter((c) => c === 'w' || c === 'W').length
    return 16 * (f.within - 1) + choice + 3 * rivals + 6 * kings(f.board, 'b') + answers
  }
  if (f.theme === 'centro') {
    // O que confunde aqui são as entradas no centro que perdem peça.
    const good = new Solver(f).good(f.board, f.within).map((o) => o.after)
    const tempting = optionsFor(f.board, 'w').filter((o) => centreLead(o.after) >= f.need && !good.includes(o.after)).length
    return 7 * (f.within - 1) + 0.3 * f.pieces + choice + answers + 5 * tempting + 5 * (f.need - centreLead(f.board) - 1)
  }
  const base = 12 * (f.within - 1) + crowd + choice + answers
  if (f.theme === 'capturas') return base + 2 * captures(f.board, 'w') + 4 * kings(f.board, 'w')
  if (f.theme === 'defesa') return base + (new Solver(f).keeps(f.board, 'b', 1) ? 10 : 0)
  return base
}

/** O Difícil do jogo avalia com outro código. Se ele escolhe um lance aceito, a solução é boa de verdade. */
function agrees(f: Find): boolean {
  if (f.theme === 'finais') return true
  const game = { ...newGame(), board: f.board, seen: [`${f.board}w`] }
  const after = boardAfter(f.board, think(game, 'dificil', { random: dice(7), now: () => 0 }))
  return new Solver(f).good(f.board, f.within).some((option) => option.after === after)
}

/** Nos finais, muitos lances só demoram mais, e isso não é erro. Sobra exercício quando errar é fácil. */
function risky(task: Task): boolean {
  const trainer = new Trainer(task)
  const results = optionsFor(task.board, 'w').map(({ move }) => trainer.follow([move.path])!.status)
  const wrong = results.filter((status) => status === 'errou').length
  const right = results.filter((status) => status === 'certo' || status === 'resposta').length
  return right / (right + wrong) <= MOST_LUCK
}

/** Reveza as variações, para nenhuma tomar conta do nível. */
function* takeTurns(bucket: { f: Find; kind: string }[], taken: Map<string, number>) {
  const rows = new Map<string, Find[]>()
  for (const { f, kind } of bucket) rows.set(kind, [...(rows.get(kind) ?? []), f])
  while (rows.size > 0) {
    const [kind] = [...rows.keys()].sort((a, b) => (taken.get(a) ?? 0) - (taken.get(b) ?? 0))
    const row = rows.get(kind!)!
    yield { f: row.shift()!, kind: kind! }
    if (row.length === 0) rows.delete(kind!)
  }
}

/** Quanto duas posições do mesmo fundamento podem ter de igual: menos, se a solução também tem o mesmo desenho. */
const MOST_OVERLAP = 0.7
const SAME_IDEA_OVERLAP = 0.5
/** Quantas posições podem se resolver com os mesmos movimentos. */
const SAME_SHAPE = 3

async function pick(theme: ThemeId, dir: string): Promise<void> {
  const finds: Find[] = []
  /** Uma posição pode servir a dois fundamentos. Fica com o que tem menos opções. */
  const owner = new Map<string, number>()
  for (const name of (await readdir(dir)).filter((n) => n.startsWith('garimpo-'))) {
    for (const line of (await Bun.file(`${dir}/${name}`).text()).split('\n').filter(Boolean)) {
      const find: Find = JSON.parse(line)
      const rank = RAREST.indexOf(find.theme)
      owner.set(find.board, Math.min(rank, owner.get(find.board) ?? rank))
      if (find.theme === theme) finds.push(find)
    }
  }
  const unique = [...new Map(finds.map((f) => [f.board, f])).values()]
    .filter((f) => RAREST[owner.get(f.board)!] === theme)
    // O juiz pode ter mudado depois do garimpo: refaz a conta.
    .filter((f) => {
      const good = (within: number) => new Solver({ ...f, within }).good(f.board, within).length
      f.good = good(f.within)
      const black = [...f.board].filter((c) => c === 'b' || c === 'B').length
      if (f.good === 0 || (f.aim === 'gain' && f.need > black)) return false
      return f.within === 1 || (f.aim === 'hold' ? good(f.within - 1) > f.good : good(f.within - 1) === 0)
    })
    // Sobrar uma vantagem enorme não ensina nada.
    .filter((f) => theme !== 'centro' || f.pieces <= 18)
    // Isca é provocar a captura, e não aproveitar uma que já existia. Correr para a dama sem captura não é armadilha.
    .filter((f) => theme !== 'iscas' || calm(f.board))
    .filter((f) => {
      const { line, luck } = mainLine(taskOf(f))
      return luck <= MOST_LUCK && (f.aim !== 'crown' || line.some((move) => move.captures.length > 0))
    })
    .filter((f) => theme !== 'finais' || (balance(f.board) <= 2 && kings(f.board, 'w') <= 3))
    .map((f) => ({ f, score: difficulty(f) }))
    .sort((a, b) => a.score - b.score)
  // Poucas posições muito fáceis e muitas difíceis: os cortes seguem a nota, não a contagem.
  const cuts = [0, 0.1, 0.28, 0.5, 0.75, 1].map((part) => Math.floor(part * unique.length))
  const random = dice(THEMES.indexOf(theme) + 1)
  const chosen: { board: string; motif: string; level: number }[] = []
  const games = new Set<string>()
  const levels: string[][] = []
  const report: Record<string, unknown>[] = []
  // Do mais difícil para o mais fácil: posições fáceis e diferentes sobram.
  for (let level = TOP_LEVEL; level >= 1; level--) {
    const slice = unique.slice(cuts[level - 1], cuts[level])
    const bucket = slice
      .map(({ f }) => ({ f, lot: random() }))
      .sort((x, y) => x.lot - y.lot)
      .slice(0, 8000)
      // No centro, só parte das posições serve para o misto: elas contam como outra variação.
      .map(({ f }) => ({ f, kind: kindOf(theme, taskOf(f)) + (theme === 'centro' && mixedOf(f) ? '*' : '') }))
    const lines: string[] = []
    const starts = new Map<string, number>()
    const kinds = new Map<string, number>()
    const tried = { desenho: 0, entrada: 0, parecida: 0, folgada: 0, discorda: 0 }
    // Há poucas casas de onde se entra no centro. Os desenhos também são poucos, e lá a conta é por nível.
    const same = theme === 'centro' ? PER_LEVEL / 4 : PER_LEVEL / 10
    for (const { f, kind } of takeTurns(bucket, kinds)) {
      if (lines.length === PER_LEVEL) break
      if (games.has(f.game)) continue
      const task = taskOf(f)
      const motif = motifCode(shapeOf(task))
      const start = new Solver(task).good(f.board, f.within)[0]!.move.path.join()
      const refused =
        chosen.filter((c) => c.motif === motif && (theme !== 'centro' || c.level === level)).length >= SAME_SHAPE ? 'desenho'
        : (starts.get(start) ?? 0) >= same ? 'entrada'
        : chosen.some((c) => overlap(c.board, f.board) > (c.motif === motif ? SAME_IDEA_OVERLAP : MOST_OVERLAP)) ? 'parecida'
        : theme === 'finais' && !risky(task) ? 'folgada'
        : !agrees(f) ? 'discorda'
        : null
      if (refused) {
        tried[refused]++
        continue
      }
      lines.push(encode({ ...task, kind: kind[0]!, motif, mixed: mixedOf(f) }))
      chosen.push({ board: f.board, motif, level })
      games.add(f.game)
      starts.set(start, (starts.get(start) ?? 0) + 1)
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
    }
    levels.unshift(lines)
    const notes = `${slice[0]!.score.toFixed(0)}-${slice.at(-1)!.score.toFixed(0)}`
    const mixed = lines.filter((line) => line[36] !== '-').length
    report.unshift({ nivel: level, candidatas: slice.length, notas: notes, escolhidas: lines.length, ...tried, misto: mixed, variacoes: Object.fromEntries(kinds) })
  }
  await Bun.write(`${dir}/escolha-${theme}.json`, JSON.stringify(levels))
  console.log(theme, unique.length)
  console.table(report)
}

if (import.meta.main) {
  const [dir, amount] = [process.argv[2]!, process.argv[3]!]
  const all = async (jobs: string[][]) => {
    const codes = await Promise.all(jobs.map((job) => Bun.spawn(['bun', ...job], { stdout: 'inherit', stderr: 'inherit' }).exited))
    if (codes.some((code) => code !== 0)) throw new Error('um processo falhou')
  }
  const pickAll = (themes: ThemeId[]) => all(themes.map((theme) => ['tools/training/build.ts', dir, 'escolher', theme]))
  if (amount === 'escolher') await pick(process.argv[4] as ThemeId, dir)
  else {
    await mkdir(dir, { recursive: true })
    const seconds = Number(amount ?? 0)
    const hands = Math.max(1, availableParallelism() - 3)
    if (seconds > 0) {
      for (const [round, only] of [[1, ''], [2, 'partidas']] as const) {
        await all(Array.from({ length: hands }, (_, i) => ['tools/training/mine.ts', String(round * 100 + i), String(seconds), `${dir}/garimpo-${round}${i}.jsonl`, only]))
      }
    }
    await pickAll(process.argv[4] ? [process.argv[4] as ThemeId] : THEMES)
    const parts = await Promise.all(THEMES.map(async (theme) => [theme, await Bun.file(`${dir}/escolha-${theme}.json`).json()] as const))
    const body = parts
      .map(([theme, levels]) => `  ${theme}: [\n${(levels as string[][]).map((lines) => `    \`${lines.join('\n')}\`,`).join('\n')}\n  ],`)
      .join('\n')
    await Bun.write(OUT, `/** Gerado por tools/training/build.ts. Não edite: o formato está em drills.ts. Um texto por nível. */\nimport type { ThemeId } from './themes'\n\nexport const BANK: Record<ThemeId, string[]> = {\n${body}\n}\n`)
  }
}
