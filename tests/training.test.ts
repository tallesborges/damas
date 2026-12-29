import { beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { BANK } from '../src/client/training/bank'
import { IDLE, ThinkingClock } from '../src/client/training/clock'
import { ADVICE, goalOf, HINTS, hintText, missText, praise } from '../src/client/training/coach'
import { decode, type Drill, encode } from '../src/client/training/drills'
import { type Bank, draw, drawTheme, openBank, openNext, overlap } from '../src/client/training/pick'
import { change, dayOf, FORGET, isDue, levelOf, loadProgress, type Mode, paceOf, type Progress, rankOf, record, type Session, weightOf } from '../src/client/training/progress'
import { reportOf, when } from '../src/client/training/report'
import { CENTRE, moveName, optionsFor, pieceCount, Solver, type Task } from '../src/client/training/solver'
import { themeForLesson, type ThemeId, THEMES } from '../src/client/training/themes'
import { type Attempt, CAUSES, tell, Trainer } from '../src/client/training/trainer'
import { parseLesson, savedPrizes, earn } from '../src/client/school'
import { boardAfter, type Color, legalMoves, type Move, newGame, play, rowOf } from '../src/shared/rules'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
} as Storage
beforeEach(() => store.clear())

let bank: Bank
let drills: Drill[]
beforeAll(() => {
  bank = openBank(BANK)
  drills = [...bank.byId.values()]
})

const LONG = 240_000

/* Juiz independente: refeito aqui só com o motor de regras, sem usar solver.ts. */

const after = (board: string, turn: Color) => [...new Set(legalMoves(board, turn).map((m) => boardAfter(board, m)))]
const taking = (board: string, turn: Color) => (legalMoves(board, turn)[0]?.captures.length ?? 0) > 0
const count = (board: string, cells: string) => [...board].filter((c) => cells.includes(c)).length
const saldo = (board: string) => count(board, 'wW') - count(board, 'bB')
const middle = (board: string) => [35, 37, 26, 28].reduce((n, sq) => n + ('wW'.includes(board[sq]!) ? 1 : 'bB'.includes(board[sq]!) ? -1 : 0), 0)

function judge({ board: start, aim, need, within }: Task) {
  const memo = new Map<string, boolean>()
  const once = (key: string, work: () => boolean) => {
    let known = memo.get(key)
    if (known === undefined) memo.set(key, (known = work()))
    return known
  }
  const whole = (board: string) => saldo(board) >= saldo(start) && count(board, 'B') <= count(start, 'B')
  /** Por mais `n` meios-lances, toda vez que as capturas acabam as brancas não devem nada. */
  const holds = (board: string, turn: Color, n: number): boolean =>
    once(`h${turn}${Math.max(0, n)}${board}`, () => {
      const next = after(board, turn)
      if (next.length === 0) return turn === 'b'
      if (!taking(board, turn)) {
        if (!whole(board)) return false
        if (n <= 0) return true
      }
      return turn === 'w' ? next.some((b) => holds(b, 'b', n - 1)) : next.every((b) => holds(b, 'w', n - 1))
    })
  /** O objetivo, com as capturas acabadas. */
  const done = (board: string, turn: Color = 'b') => {
    if (after(board, 'b').length === 0) return true
    if (aim === 'win' || taking(board, turn)) return false
    if (aim === 'gain') return saldo(board) >= saldo(start) + need
    if (aim === 'crown') return count(board, 'W') > count(start, 'W')
    return middle(board) >= need && holds(board, turn, turn === 'b' ? 3 : 2)
  }
  /** As brancas acabaram de jogar e têm mais `n - 1` lances. No centro, uma troca pode passar do prazo. */
  const forced = (board: string, n: number): boolean => {
    if (aim === 'hold') return holds(board, 'b', 2 * n - 1)
    return once(`f${n}${board}`, () => {
      if (done(board)) return true
      if (n <= 1 && !(aim === 'centre' && taking(board, 'b'))) return false
      return after(board, 'b').every((b) => {
        if (n <= 1 && !taking(b, 'w')) return aim === 'centre' && done(b, 'w')
        return after(b, 'w').some((c) => forced(c, n - 1))
      })
    })
  }
  return { good: (n = within) => after(start, 'w').filter((b) => forced(b, n)).sort(), done, holds }
}

const NAMES = /\b[a-h][1-8]\b/

test('formato do banco: vai e volta sem perder nada', () => {
  for (const theme of THEMES) {
    BANK[theme.id].forEach((lines, i) => {
      for (const line of lines.split('\n')) {
        const drill = decode(theme.id, i + 1, line)
        expect(encode(drill)).toBe(line)
      }
    })
  }
})

describe('as posições', () => {
  test('todas são possíveis, únicas e do tamanho que o celular aguenta', () => {
    expect(bank.byId.size).toBe(THEMES.reduce((n, { id }) => n + bank.drills[id].length, 0))
    expect(new Set(drills.map((d) => d.board)).size).toBe(drills.length)
    for (const { id, board } of drills) {
      expect(id).toMatch(/^[0-9a-z]+$/)
      ;[...board].forEach((cell, sq) => {
        if ((cell === 'w' && rowOf(sq) === 0) || (cell === 'b' && rowOf(sq) === 7)) throw new Error(`pedra na última linha: ${board}`)
      })
      expect(count(board, 'wW')).toBeLessThanOrEqual(12)
      expect(count(board, 'bB')).toBeLessThanOrEqual(12)
    }
  })

  test('um juiz refeito do zero aceita exatamente os mesmos lances, e nem todo lance serve', () => {
    for (const drill of drills) {
      const { good } = judge(drill)
      const accepted = good()
      const solver = new Solver(drill)
      if (solver.good(drill.board, drill.within).map((o) => o.after).sort().join() !== accepted.join()) throw new Error(`juízes discordam: ${drill.id} ${drill.board}`)
      expect(solver.visited).toBeLessThan(10_000)
      expect(accepted.length).toBeGreaterThan(0)
      expect(accepted.length).toBeLessThanOrEqual(after(drill.board, 'w').length / 2)
      if (drill.aim !== 'hold' && drill.within > 1) expect(good(drill.within - 1)).toEqual([])
    }
  }, LONG)

  test('errar é errar: fora dos finais, nenhum lance recusado chega lá com um lance a mais', () => {
    for (const drill of drills) {
      if (drill.theme === 'finais' || drill.aim === 'hold' || drill.aim === 'centre') continue
      const { good } = judge(drill)
      expect(good(drill.within + 1)).toEqual(good())
    }
  }, LONG)

  test('no misto, o objetivo também tem solução e não fala do fundamento', () => {
    for (const { id } of THEMES) expect(bank.drills[id].filter((d) => d.mixed).length).toBeGreaterThan(70)
    const asks = new Map<string, Set<ThemeId>>()
    const spoken = /centro|marcada|isca|sacrif|armadilha|defesa|captura múltipla|final\b|entreg|dama de/i
    for (const { theme, mixed, board, id } of drills) {
      if (!mixed) continue
      const accepted = judge(mixed).good()
      if (accepted.length === 0 || accepted.length > after(board, 'w').length / 2) throw new Error(`misto sem escolha: ${id}`)
      expect(mixed.aim).not.toBe('centre')
      if (theme === 'centro') for (const b of accepted) expect(middle(b)).toBeGreaterThan(middle(board))
      if (mixed.aim !== 'hold') expect(mixed.within).toBeGreaterThan(1)
      const ask = `${mixed.aim} ${mixed.need} ${mixed.within}`
      asks.set(ask, (asks.get(ask) ?? new Set()).add(theme))
      const { title, task, note } = goalOf(mixed)
      expect(`${title} ${task} ${note}`).not.toMatch(spoken)
      expect(hintText(theme, true, 1, new Trainer(mixed), new Trainer(mixed).follow([])!)).toBe(hintText('iscas', true, 1, new Trainer(mixed), new Trainer(mixed).follow([])!))
    }
    // Nenhum pedido é exclusivo de um fundamento: ler o objetivo não diz qual é.
    for (const [ask, themes] of asks) if (themes.size < 2) throw new Error(`só ${[...themes]} pede “${ask}”`)
  }, LONG)

  test('cada fundamento é mesmo o que diz', () => {
    for (const drill of drills) {
      const { theme, board, within, aim } = drill
      const accepted = new Solver(drill).good(board, within)
      if (theme === 'iscas') for (const o of accepted) expect(taking(o.after, 'b')).toBe(true)
      if (theme === 'iscas') expect(taking(board, 'b')).toBe(false)
      if (theme === 'armadilhas') {
        expect(taking(board, 'w')).toBe(false)
        for (const o of accepted) expect(taking(o.after, 'b')).toBe(false)
        expect(Math.max(...accepted.map((o) => after(o.after, 'b').length))).toBeGreaterThan(1)
      }
      if (theme === 'capturas') expect(taking(board, 'w')).toBe(true)
      if (theme === 'defesa') expect(aim).toBe('hold')
      if (theme === 'finais') expect([aim, count(board, 'W') > 0, pieceCount(board) <= 7]).toEqual(['win', true, true])
      if (theme === 'centro') expect(middle(board)).toBeLessThan(drill.need)
      // Sempre dá para errar, e quem joga ao acaso erra mais do que acerta.
      const trainer = new Trainer(drill)
      const wrong = optionsFor(board, 'w').filter(({ move }) => trainer.follow([move.path])!.status === 'errou').length
      expect(accepted.length).toBeLessThanOrEqual(wrong)
    }
  }, LONG)
})

describe('variedade', () => {
  test.each(THEMES.map((t) => [t.id] as const))('%s: posições, ideias e entradas diferentes em cada nível', (id) => {
    const all = bank.drills[id]
    for (let level = 1; level <= 5; level++) {
      const here = all.filter((d) => d.level === level)
      expect(here.length).toBeGreaterThanOrEqual(70)
      expect(new Set(here.map((d) => d.motif)).size).toBeGreaterThan(here.length * 0.5)
      const starts = here.map((d) => new Solver(d).good(d.board, d.within)[0]!.move.path.join())
      expect(new Set(starts).size).toBeGreaterThanOrEqual(id === 'centro' ? 7 : 15)
      const most = Math.max(...starts.map((s) => starts.filter((x) => x === s).length))
      expect(most).toBeLessThanOrEqual(here.length * 0.31)
    }
    for (let i = 0; i < all.length; i++) {
      const [a, twins] = [all[i]!, [] as Drill[]]
      for (const b of all.slice(0, i)) {
        // Se a solução tem os mesmos movimentos, as peças têm de estar mais diferentes.
        const alike = overlap(a.board, b.board)
        if (alike > (a.motif === b.motif ? 0.5 : 0.7)) throw new Error(`parecidas demais: ${a.id} e ${b.id}, ${alike}`)
        if (a.motif === b.motif && (id !== 'centro' || a.level === b.level)) twins.push(b)
      }
      expect(twins.length).toBeLessThan(3)
    }
  }, LONG)

  test('a dificuldade sobe: mais lances para calcular ou mais escolhas do nível 1 ao 5', () => {
    for (const { id } of THEMES) {
      const load = [1, 3, 5].map((level) => {
        const here = bank.drills[id].filter((d) => d.level === level)
        const costs = here.map((d) => {
          const solver = new Solver(d)
          solver.good(d.board, d.within)
          return solver.visited
        })
        return costs.sort((a, b) => a - b)[costs.length >> 1]!
      })
      expect(load[1]!).toBeGreaterThan(load[0]!)
      expect(load[2]!).toBeGreaterThan(load[1]!)
    }
  })
})

describe('o treinador', () => {
  /** Percorre toda resposta legal das pretas, por um lance certo de cada vez. */
  function playOut(trainer: Trainer, choose: (n: number) => number, visit: (before: Attempt, end: Attempt, moves: number[][]) => void) {
    const walk = (moves: number[][]) => {
      const now = trainer.follow(moves)!
      if (now.status === 'resposta') {
        for (const { move } of optionsFor(now.board, 'b')) walk([...moves, move.path])
        return
      }
      if (now.status === 'certo') return visit(trainer.follow(moves.slice(0, -1))!, now, moves)
      expect(now.status).toBe('sua-vez')
      const good = trainer.good(now)
      if (good.length === 0) throw new Error(`caminho sem saída: ${trainer.task.board} ${JSON.stringify(moves)}`)
      walk([...moves, good[choose(good.length)]!.move.path])
    }
    walk([])
  }

  test.each([['o primeiro lance certo', () => 0], ['o último lance certo', (n: number) => n - 1]] as const)(
    'seguindo %s, todo exercício termina no objetivo contra todas as respostas legais',
    (_, choose) => {
      for (const drill of drills) {
        for (const task of drill.mixed ? [drill, drill.mixed] : [drill]) {
          let endings = 0
          playOut(new Trainer(task), choose, (before, end, moves) => {
            endings++
            const { board } = end
            if (legalMoves(board, 'b').length === 0) {
              // Vencer vale por qualquer objetivo.
              expect(end.status).toBe('certo')
            } else if (task.aim === 'hold') {
              expect(saldo(board)).toBeGreaterThanOrEqual(saldo(task.board))
              expect(count(board, 'B')).toBeLessThanOrEqual(count(task.board, 'B'))
            } else {
              const { done } = judge(task)
              expect(done(board, moves.length % 2 ? 'b' : 'w')).toBe(true)
              if (task.aim !== 'centre') expect(end.step).toBeLessThanOrEqual(task.within)
            }
            if (task.aim === 'win') {
              const game = play({ ...newGame(), board: before.board }, end.lastMove!)
              expect(game.result).toEqual({ winner: 'w', reason: count(board, 'bB') ? 'sem-lances' : 'sem-pecas' })
            }
          })
          expect(endings).toBeGreaterThan(0)
        }
      }
    },
    LONG,
  )

  /** Confere, com as regras, tudo o que a explicação afirma. */
  function audit(task: Task, before: string, move: Move, attempt: Attempt, used: Set<string>) {
    const landed = boardAfter(before, move)
    const { cause, facts, line, ring } = attempt.miss!
    used.add(cause)
    const text = missText(task, attempt.miss!)
    const need = (ok: boolean) => {
      if (!ok) throw new Error(`${before} ${moveName(move)} ${cause}: ${text} | ${line.map(moveName).join(' ')}`)
    }
    need(text.length > 20 && text.length <= 170 && !NAMES.test(text) && !/[—–]|undefined|NaN/.test(text))
    let now = landed
    const taken = { w: 0, b: 0 }
    const crowned: number[] = []
    line.forEach((step, i) => {
      const turn: Color = i % 2 === 0 ? 'b' : 'w'
      need(legalMoves(now, turn).some((m) => m.path.join() === step.path.join()))
      taken[turn] += step.captures.length
      const next = boardAfter(now, step)
      if (count(next, 'B') > count(now, 'B')) crowned.push(step.path.at(-1)!)
      now = next
    })
    need(line.length <= 7)
    const first = line[0]
    const [from, to] = [move.path[0]!, move.path.at(-1)!]
    const set = (m: Move) => [...m.captures].sort().join()
    if (text.includes('casa com o anel')) need(ring !== null)
    if (cause === 'centro') need(line.length === 0 && judge(task).holds(landed, 'b', 3))
    if (cause === 'livre') need(first!.captures.length === 0 && facts.replies === after(landed, 'b').length)
    if (cause === 'encostou') need(first!.captures[0] === to && landed[ring!] === '.' && move.captures.length === 0)
    if (cause === 'encostou' && !facts.byKing) need(Math.abs(rowOf(first!.path[0]!) - rowOf(to)) === 1 && ring === 2 * to - first!.path[0]!)
    if (cause === 'caminho') need(first!.captures.indexOf(to) > 0)
    if (cause === 'pouso') need(first!.captures.includes(to) && facts.won === move.captures.length)
    if (cause === 'abriu') need(first!.path.includes(from) && ring === from && !first!.captures.includes(to))
    if (cause === 'ameaca') need(legalMoves(before, 'b').some((m) => m.path[0] === first!.path[0] && set(m) === set(first!)))
    if (cause === 'sobrou') need(!first!.captures.includes(to))
    if (['encostou', 'caminho', 'pouso', 'abriu', 'ameaca', 'sobrou'].includes(cause)) need(facts.lost === first!.captures.length)
    if (cause === 'coroa') need(crowned.includes(ring!) && count(now, 'B') > count(before, 'B'))
    if (cause === 'golpe') need(first!.captures.length === 0 && saldo(now) < saldo(before) && taken.b === facts.lost && taken.w === facts.given)
    if (cause === 'conta') need(facts.total === saldo(now) - saldo(task.board))
    if (/entregou/.test(text)) need(facts.lost === taken.b && facts.won === taken.w)
    if (/não fechou/.test(text)) need(facts.total < 0)
    if (task.aim === 'hold') need(saldo(now) < saldo(task.board) || count(now, 'B') > count(task.board, 'B'))
  }

  test('toda explicação de erro é verdadeira e curta, no primeiro lance', () => {
    const used = new Set<string>()
    for (const drill of drills) {
      for (const task of drill.mixed ? [drill, drill.mixed] : [drill]) {
        const trainer = new Trainer(task)
        for (const { move, after: landed } of optionsFor(task.board, 'w')) {
          const attempt = trainer.follow([move.path])!
          if (attempt.status === 'errou') audit(task, task.board, move, attempt, used)
          if (attempt.status !== 'lento') continue
          // Fora dos finais, só no misto, onde o prazo já tem um lance de sobra.
          expect(drill.theme === 'finais' || task.within > drill.within).toBe(true)
          expect(judge(task).good(task.within + 1)).toContain(landed)
        }
      }
    }
    expect([...used].sort()).toEqual([...CAUSES].sort())
  }, LONG)

  test('e também no meio da sequência, contra qualquer resposta das pretas', () => {
    let deep = 0
    drills.forEach((drill, i) => {
      if (i % 3 > 0 || drill.within === 1) return
      const trainer = new Trainer(drill)
      const walk = (moves: number[][]) => {
        const now = trainer.follow(moves)!
        if (now.status === 'certo') return
        if (now.status === 'resposta') return optionsFor(now.board, 'b').forEach(({ move }) => walk([...moves, move.path]))
        for (const { move } of optionsFor(now.board, 'w')) {
          const attempt = trainer.follow([...moves, move.path])!
          if (attempt.status !== 'errou' || moves.length === 0) continue
          deep++
          audit(drill, now.board, move, attempt, new Set())
        }
        walk([...moves, trainer.good(now)[0]!.move.path])
      }
      walk([])
    })
    expect(deep).toBeGreaterThan(3000)
  }, LONG)

  test('dicas em quatro passos: nenhuma casa pelo nome, e a última resolve', () => {
    for (const drill of drills) {
      const trainer = new Trainer(drill)
      const start = trainer.follow([])!
      for (let level = 1; level <= HINTS; level++) {
        for (const mixed of [false, true]) {
          const text = hintText(drill.theme, mixed, level, trainer, start)
          expect(text.length).toBeLessThanOrEqual(150)
          expect(text).not.toMatch(NAMES)
        }
      }
      expect(['certo', 'resposta']).toContain(trainer.follow([trainer.good(start)[0]!.move.path])!.status)
    }
  }, LONG)

  test('o elogio conta o que aconteceu', () => {
    for (const drill of drills) {
      const trainer = new Trainer(drill)
      const moves: number[][] = []
      let now = trainer.follow(moves)!
      while (now.status !== 'certo') {
        moves.push(now.status === 'resposta' ? trainer.answer(now, 1) : trainer.good(now)[0]!.move.path)
        now = trainer.follow(moves)!
      }
      const story = tell(trainer, moves)
      expect(story.won - story.lost).toBe(saldo(now.board) - saldo(drill.board))
      const { what, keep } = praise(drill.theme, true, drill, story)
      expect(what.length).toBeLessThanOrEqual(170)
      expect(`${what} ${keep}`).not.toMatch(/undefined|NaN|[—–]|\b[a-h][1-8]\b/)
      expect(what).toContain('O padrão')
      if (drill.theme === 'iscas') expect(story.lost).toBeGreaterThan(0)
      if (drill.aim === 'gain' && !story.over) expect(story.won - story.lost).toBeGreaterThanOrEqual(drill.need)
      if (/sem peças/.test(what)) expect(count(now.board, 'bB')).toBe(0)
      if (/sem lances/.test(what)) expect(legalMoves(now.board, 'b')).toEqual([])
    }
  }, LONG)

  test('o mesmo lance recebe sempre o mesmo julgamento', () => {
    let late = 0
    for (const drill of bank.drills.finais.filter((_, i) => i % 5 === 0)) {
      const trainer = new Trainer(drill)
      const judged = () => optionsFor(drill.board, 'w').map(({ move }) => trainer.follow([move.path])!.status)
      const first = judged()
      for (let i = 0; i < 3; i++) expect(judged()).toEqual(first)
      expect(optionsFor(drill.board, 'w').reverse().map(({ move }) => new Trainer(drill).follow([move.path])!.status)).toEqual(first.toReversed())
      late += first.filter((status) => status === 'lento').length
    }
    expect(late).toBeGreaterThan(20)
  }, LONG)

  test('repetir mostra outra resposta das pretas, quando há outra igual', () => {
    let varied = 0
    for (const drill of bank.drills.armadilhas) {
      const trainer = new Trainer(drill)
      const waiting = trainer.follow([trainer.good(trainer.follow([])!)[0]!.move.path])!
      if (waiting.status === 'resposta' && trainer.answer(waiting, 1).join() !== trainer.answer(waiting, 2).join()) varied++
    }
    expect(varied).toBeGreaterThan(50)
  })

  test('lances ilegais ou depois do fim não são aceitos', () => {
    const drill = bank.drills.iscas[0]!
    const trainer = new Trainer(drill)
    expect(trainer.follow([[0, 9]])).toBeNull()
    expect(trainer.follow([null as unknown as number[]])).toBeNull()
    const wrong = optionsFor(drill.board, 'w').find((o) => trainer.follow([o.move.path])!.status === 'errou')!
    expect(trainer.follow([wrong.move.path, [1, 10]])).toBeNull()
  })
})

/* Progresso. O relógio é um número que o teste adianta. */

const NOON = new Date(2027, 0, 11, 12).getTime()
const DAY = 86_400_000
let clock = NOON
let seed = 1
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
beforeEach(() => {
  clock = NOON
  seed = 4321
})

type Play = { ok?: boolean; hint?: number; seconds?: number; late?: boolean }

/** Abre o próximo exercício e registra um resultado, como a tela faz. */
function train(mode: Mode, { ok = true, hint = 0, seconds = 10, late = false }: Play = {}) {
  const session = { ...openNext(bank, mode, clock, random).sessions[mode]!, helped: hint, late, ms: seconds * 1000 }
  const { outcome } = finish(mode, session, ok)
  return { drill: bank.byId.get(session.id)!, session: loadProgress().sessions[mode]!, outcome: outcome! }
}
function finish(mode: Mode, session: Session, solved: boolean) {
  const drill = bank.byId.get(session.id)!
  return record(mode, session, clock, { drill, within: drill.within, solved, cause: solved ? undefined : 'encostou' })
}
const track = (id: ThemeId) => loadProgress().tracks[id]
const setTrack = (id: ThemeId, values: Partial<Progress['tracks']['iscas']>) => change((p) => Object.assign(p.tracks[id], values))

describe('dificuldade e domínio', () => {
  test('acertos fáceis seguidos sobem a dificuldade, de 1 a 5', () => {
    const levels = Array.from({ length: 18 }, () => train('iscas').drill.level)
    expect(levels[0]).toBe(1)
    expect(levels).toEqual([...levels].sort((a, b) => a - b))
    expect(levels.at(-1)).toBe(5)
    expect(levels.filter((l) => l === 1).length).toBe(4)
    expect(rankOf(track('iscas'))).toBe(5)
    expect(track('capturas').mastery).toBe(0)
  })

  test('erro desce, e uma sequência de erros volta para posições mais fáceis', () => {
    setTrack('defesa', { mastery: 2.2 })
    expect(train('defesa', { ok: false }).drill.level).toBe(3)
    expect(track('defesa').mastery).toBe(1.8)
    openNext(bank, 'defesa', clock, random)
    expect(levelOf(track('defesa'))).toBe(2)
    for (let i = 0; i < 20; i++) train('defesa', { ok: false })
    expect([track('defesa').mastery, levelOf(track('defesa'))]).toEqual([0, 1])
  })

  test('precisão, tempo e dicas pesam: rápido > devagar > com dica > com a peça à mostra > erro', () => {
    const gain = (play: Play) => {
      store.clear()
      setTrack('iscas', { mastery: 1.5 })
      const { outcome } = train('iscas', play)
      return Math.round((outcome.after - outcome.before) * 100) / 100
    }
    expect([gain({}), gain({ seconds: 200 }), gain({ late: true }), gain({ hint: 1 }), gain({ hint: 4 }), gain({ ok: false })]).toEqual([0.25, 0.15, 0.15, 0, -0.1, -0.4])
    expect(paceOf(5, 3)).toBeGreaterThan(paceOf(1, 2))
  })

  test('chute rápido, recarga e posição já vista não rendem', () => {
    const rush = train('iscas', { seconds: 0.4 })
    expect(rush.outcome).toMatchObject({ counted: false, why: 'chute', after: 0 })
    expect(track('iscas').results).toEqual([])

    // Com a resposta à mostra não é chute: a dica conta.
    expect(train('defesa', { seconds: 0.4, hint: 4 }).outcome.counted).toBe(true)

    // O mesmo exercício não conta duas vezes, nem depois de recarregar ou em outra aba.
    const { session } = train('iscas')
    expect(finish('iscas', session, true).outcome).toBeNull()
    expect(finish('iscas', { ...session, scored: false }, true).outcome).toBeNull()
    change((p) => Object.assign(p.sessions.iscas!, { scored: false }))
    expect(finish('iscas', { ...loadProgress().sessions.iscas!, scored: false }, true).outcome).toMatchObject({ counted: false, why: 'vista' })

    // Erro rápido continua sendo erro.
    expect(train('iscas', { ok: false, seconds: 0.4 }).outcome.counted).toBe(true)

    // Banco inteiro já visto: o exercício abre, mas não conta. Depois de 30 dias, volta a contar.
    change((p) => bank.drills.finais.forEach((d) => (p.seen[d.id] = dayOf(clock))))
    expect(train('finais').outcome).toMatchObject({ counted: false, why: 'vista' })
    clock += (FORGET + 1) * DAY
    expect(train('finais').outcome.counted).toBe(true)
  })

  test('errar primeiro fecha a conta: acertar depois, na mesma posição, não apaga o erro', () => {
    const { drill, session, outcome } = train('centro', { ok: false })
    expect(outcome.after - outcome.before).toBe(0)
    const { results } = track('centro')
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ id: drill.id, first: false, cause: 'encostou' })
    expect(finish('centro', session, true).outcome).toBeNull()
    expect(session).toMatchObject({ missed: true, scored: true })
    expect(track('centro').results).toHaveLength(1)
  })

  test('jogar qualquer lance legal não leva ao domínio em nenhum fundamento', () => {
    for (const { id } of THEMES) {
      let highest = 0
      for (let i = 0; i < 150; i++) {
        const drill = bank.byId.get(openNext(bank, id, clock, random).sessions[id]!.id)!
        const trainer = new Trainer(drill)
        let moves: number[][] = []
        let now = trainer.follow(moves)!
        let late = false
        while (now.status === 'sua-vez' || now.status === 'resposta' || now.status === 'lento') {
          if (now.status === 'lento') {
            // Chegar com atraso não é erro: a pessoa volta e tenta outro.
            late = true
            moves = moves.slice(0, -1)
            now = trainer.follow(moves)!
          }
          const options = optionsFor(now.board, 'w')
          moves.push(now.status === 'resposta' ? trainer.answer(now, i + 1) : options[Math.floor(random() * options.length)]!.move.path)
          now = trainer.follow(moves)!
        }
        finish(id, { ...loadProgress().sessions[id]!, late, ms: 3000 }, now.status === 'certo')
        highest = Math.max(highest, track(id).mastery)
      }
      expect(highest).toBeLessThan(3)
      expect(track(id).mastery).toBeLessThan(1)
    }
  }, LONG)
})

describe('duas abas', () => {
  test('a aba atrasada não apaga o exercício novo nem pontua de novo', () => {
    const { session: old } = train('iscas')
    const fresh = openNext(bank, 'iscas', clock, random).sessions.iscas!
    const helped = record('iscas', { ...old, hints: 2, helped: 2 }, clock)
    expect([helped.outcome, helped.progress.sessions.iscas]).toEqual([null, fresh])
    const { mastery } = track('iscas')
    expect(finish('iscas', { ...old, scored: false }, true).outcome).toBeNull()
    expect(track('iscas').mastery).toBe(mastery)
    expect(loadProgress().sessions.iscas).toEqual(fresh)
  })

  test('no mesmo exercício, vale a aba que mexeu primeiro; a outra segue de onde ela parou', () => {
    const session = openNext(bank, 'iscas', clock, random).sessions.iscas!
    const drill = bank.byId.get(session.id)!
    const { move } = new Trainer(drill).good(new Trainer(drill).follow([])!)[0]!
    const { progress } = record('iscas', { ...session, moves: [move.path], hints: 0, helped: 3, ms: 30_000 }, clock)
    const ahead = progress.sessions.iscas!
    expect(ahead.version).toBe(1)
    const late = finish('iscas', { ...session, ms: 5000 }, true)
    expect(late.outcome).toBeNull()
    expect(late.progress.sessions.iscas).toEqual(ahead)
    expect(finish('iscas', { ...ahead, ms: 5000 }, true).outcome).toMatchObject({ before: 0, after: 0 })
    expect(track('iscas').results[0]).toMatchObject({ hint: 3, seconds: 30 })
  })
})

describe('revisão com data', () => {
  const master = () => {
    while (track('iscas').mastery < 3) train('iscas')
  }

  test('dominou: descansa 3, 7, 14 e 30 dias, e só o dia certo conta', () => {
    master()
    expect(track('iscas')).toMatchObject({ gap: 3, due: dayOf(clock) + 3 })
    for (const [wait, next] of [[3, 7], [7, 14], [14, 30], [30, 30]] as const) {
      const { due } = track('iscas')
      clock += (wait - 1) * DAY
      expect(isDue(track('iscas'), clock)).toBe(false)
      train('iscas')
      train('iscas')
      expect(track('iscas').due).toBe(due)
      clock += DAY
      expect(isDue(track('iscas'), clock)).toBe(true)
      train('iscas')
      expect(isDue(track('iscas'), clock)).toBe(true)
      train('iscas')
      expect(track('iscas')).toMatchObject({ gap: next, due: dayOf(clock) + next })
    }
  })

  test('errou na revisão: volta no dia seguinte; caiu do domínio: volta ao treino normal', () => {
    master()
    setTrack('iscas', { mastery: 3.6 })
    clock += 3 * DAY
    train('iscas', { ok: false })
    expect(track('iscas')).toMatchObject({ gap: 1, due: dayOf(clock) + 1 })
    clock += DAY
    expect(isDue(track('iscas'), clock)).toBe(true)
    for (let i = 0; i < 3; i++) train('iscas', { ok: false })
    expect(track('iscas')).toMatchObject({ due: null, gap: 0 })
    expect(weightOf(track('iscas'), clock)).toBeGreaterThan(1)
  })

  test('o dia vira à meia-noite da pessoa, não 24 horas depois', () => {
    const night = new Date(2027, 0, 11, 23, 50).getTime()
    expect(dayOf(night + 20 * 60_000) - dayOf(night)).toBe(1)
    expect(when(dayOf(NOON) + 1, NOON)).toBe('amanhã')
    expect(when(dayOf(NOON) + 3, NOON)).toBe('em 3 dias, 14/01')
  })

  test('relógio do aparelho mudou: nada fica preso no futuro', () => {
    master()
    clock += 4 * 365 * DAY
    train('iscas')
    train('iscas')
    expect(track('iscas').due).toBe(dayOf(clock) + 7)
    clock -= 4 * 365 * DAY
    expect(isDue(track('iscas'), clock)).toBe(true)
    train('iscas')
    train('iscas')
    expect(track('iscas')).toMatchObject({ gap: 14, due: dayOf(clock) + 14 })
  })

  test('no misto, o vencido e o difícil voltam mais; o dominado quase não aparece', () => {
    const all = (values: Partial<Progress['tracks']['iscas']>) => change((p) => THEMES.forEach(({ id }) => Object.assign(p.tracks[id], structuredClone(values))))
    const result = { id: 'x', level: 1, first: true, hint: 0, seconds: 9, quick: true, at: NOON }
    all({ mastery: 1, results: Array(6).fill(result) })
    setTrack('defesa', { mastery: 0.5, results: Array(6).fill({ ...result, first: false }) })
    setTrack('finais', { mastery: 3.5, due: dayOf(NOON) + 5, gap: 7 })
    setTrack('centro', { mastery: 3.5, due: dayOf(NOON), gap: 3 })
    const seen: Record<string, number> = {}
    const progress = loadProgress()
    for (let i = 0; i < 4000; i++) {
      const theme = drawTheme(bank, progress, clock, random)
      seen[theme] = (seen[theme] ?? 0) + 1
    }
    expect(seen.centro!).toBeGreaterThan(seen.defesa!)
    expect(seen.defesa!).toBeGreaterThan(seen.iscas! * 1.7)
    expect(seen.finais!).toBeLessThan(seen.iscas! * 0.3)
  })
})

describe('o próximo exercício', () => {
  test('300 seguidos de um fundamento: nenhum repetido, e nada parecido com os 12 anteriores', () => {
    const past: Drill[] = []
    for (let i = 0; i < 300; i++) {
      if (i % 60 === 0) clock += DAY
      setTrack('capturas', { mastery: (i % 25) / 5 })
      const { drill } = train('capturas', { ok: i % 4 !== 0 })
      expect(past.some((d) => d.id === drill.id)).toBe(false)
      const near = past.slice(-12)
      expect(near.some((d) => d.motif === drill.motif)).toBe(false)
      expect(near.some((d) => overlap(d.board, drill.board) > 0.5)).toBe(false)
      past.push(drill)
    }
  }, LONG)

  test('depois do erro vem outra posição, da mesma ideia', () => {
    for (const { id } of THEMES) {
      setTrack(id, { mastery: 1.9 })
      for (let i = 0; i < 6; i++) {
        const missed = train(id, { ok: false }).drill
        const { drill } = train(id)
        expect(drill.id).not.toBe(missed.id)
        expect([drill.theme, drill.kind]).toEqual([missed.theme, missed.kind])
        expect(drill.motif).not.toBe(missed.motif)
        expect(drill.level).toBeLessThanOrEqual(missed.level)
        expect(overlap(drill.board, missed.board)).toBeLessThanOrEqual(0.6)
      }
    }
  })

  test('ver a peça também pede reforço; acerto limpo, não', () => {
    train('iscas', { hint: 3 })
    openNext(bank, 'iscas', clock, random)
    expect(loadProgress().again.iscas).toEqual([])
    train('misto', { hint: 4 })
    openNext(bank, 'misto', clock, random)
    expect(loadProgress().again.misto).toHaveLength(1)
    train('centro')
    openNext(bank, 'centro', clock, random)
    expect(loadProgress().again.centro).toEqual([])
  })

  test('no misto, o reforço vem sempre, mas nunca logo em seguida', () => {
    for (let round = 0; round < 40; round++) {
      store.clear()
      const missed = train('misto', { ok: false }).drill
      const next = [1, 2, 3].map(() => {
        const { drill } = train('misto')
        return { drill, pending: (loadProgress().again.misto ?? []).length }
      })
      const at = next.findIndex(({ pending }) => pending === 0)
      expect(at === 1 || at === 2).toBe(true)
      expect([next[at]!.drill.theme, next[at]!.drill.kind]).toEqual([missed.theme, missed.kind])
      for (const { drill } of next.slice(0, at)) expect(drill.theme).not.toBe(missed.theme)
    }
  })

  test('no misto, os seis fundamentos aparecem e nenhum vem três vezes seguidas', () => {
    const themes = Array.from({ length: 200 }, (_, i) => train('misto', { ok: i % 3 > 0 }).drill.theme)
    expect(new Set(themes).size).toBe(6)
    themes.forEach((theme, i) => expect(i > 1 && theme === themes[i - 1] && theme === themes[i - 2]).toBe(false))
  })

  test('cada treino guarda o seu exercício: trocar de fundamento não troca de posição', () => {
    const a = openNext(bank, 'iscas', clock, random).sessions.iscas!
    openNext(bank, 'defesa', clock, random)
    openNext(bank, 'misto', clock, random)
    expect(loadProgress().sessions.iscas).toEqual(a)
  })

  test('nível esgotado: vai para o vizinho antes de repetir', () => {
    change((p) => bank.drills.finais.filter((d) => d.level === 1).forEach((d) => (p.seen[d.id] = dayOf(clock))))
    expect(train('finais').drill.level).toBe(2)
    change((p) => bank.drills.finais.forEach((d, i) => (p.seen[d.id] = dayOf(clock) - (i === 7 ? 20 : 2))))
    expect(draw(bank, loadProgress(), { theme: 'finais', level: 3, mixed: false }, clock, random)).toBe(bank.drills.finais[7]!)
  })
})

describe('tempo de raciocínio', () => {
  test('para com a página escondida, na vez das pretas e quando a pessoa some', () => {
    let now = 0
    const thinking = new ThinkingClock(2000, () => now)
    now += 5000
    expect(thinking.read()).toBe(2000)
    thinking.run(true)
    now += 3000
    expect(thinking.read()).toBe(5000)
    thinking.run(false)
    now += 60 * 60_000
    thinking.run(true)
    now += 1000
    expect(thinking.read()).toBe(6000)
    // Foi buscar café: conta até um minuto depois do último sinal.
    now += 10 * 60_000
    expect(thinking.read()).toBe(5000 + IDLE)
    thinking.touch()
    now += 2000
    thinking.touch()
    now += 2000
    expect(thinking.read()).toBe(5000 + IDLE + 4000)
    // Outra aba pensou mais no mesmo exercício.
    thinking.raise(200_000)
    now += 1000
    expect(thinking.read()).toBe(201_000)
    thinking.raise(3)
    expect(thinking.read()).toBe(201_000)
  })

  test('relógio do aparelho andando para trás não quebra a conta', () => {
    let now = 10_000
    const thinking = new ThinkingClock(0, () => now)
    thinking.run(true)
    now = 4000
    expect(thinking.read()).toBe(0)
    now = 12_000
    expect(thinking.read()).toBe(2000)
  })
})

describe('guardado no aparelho', () => {
  test('volta igual, e não toca em nenhuma outra chave', () => {
    store.set('damas:salas', '["k7mp2xqa"]')
    store.set('damas:computador:medio', '{"you":"w"}')
    earn(parseLesson('pula')!, 'W')
    const before = new Map(store)
    for (let i = 0; i < 10; i++) train(i % 2 ? 'misto' : 'iscas', { ok: i % 3 > 0 })
    const saved = loadProgress()
    expect(loadProgress()).toEqual(saved)
    expect(saved.today).toMatchObject({ done: 10, first: 6 })
    expect([...store.keys()].filter((key) => !before.has(key))).toEqual(['damas:treino'])
    for (const [key, value] of before) expect(store.get(key)).toBe(value)
    expect(savedPrizes()).toEqual({ pula: 'W' })
  })

  test('registro estragado não derruba o treino, e o que presta fica', () => {
    for (const junk of ['{', '7', 'null', '[]', '{"tracks":7,"seen":[],"sessions":{"iscas":3},"again":{"misto":{}},"recent":{}}']) {
      store.set('damas:treino', junk)
      expect(train('iscas').outcome.counted).toBe(true)
    }
    store.set('damas:treino', JSON.stringify({ tracks: { iscas: { mastery: 99, results: [null, { id: 'a' }], due: 'x' }, defesa: { mastery: 1.5 } }, seen: { a: 'b', c: 3 } }))
    const { tracks, seen } = loadProgress()
    expect(tracks.iscas).toMatchObject({ mastery: 5, due: null })
    expect(tracks.iscas.results).toHaveLength(1)
    expect(tracks.defesa.mastery).toBe(1.5)
    expect(seen).toEqual({ c: 3 })
    // Dica estragada não vira acerto sem dica.
    store.set('damas:treino', JSON.stringify({ sessions: { iscas: { id: 'x', hints: 99 } } }))
    expect(loadProgress().sessions.iscas).toMatchObject({ hints: 4, helped: 4 })
  })

  test('sem armazenamento, treina sem lembrar', () => {
    const { setItem } = localStorage
    localStorage.setItem = () => {
      throw new Error('cheio')
    }
    for (let i = 0; i < 4; i++) expect(train('iscas').outcome.counted).toBe(true)
    expect(track('iscas').mastery).toBeGreaterThan(1)
    localStorage.setItem = setItem
    change(() => {})
    expect(track('iscas').results).toHaveLength(4)
    expect(store.has('damas:treino')).toBe(true)
  })
})

describe('o que a pessoa lê sobre a própria evolução', () => {
  test('aponta o que falta: medir, precisão, dicas, ritmo ou revisão', () => {
    const say = () => reportOf(track('iscas'), clock).advice
    expect(say()).toBeNull()
    for (let i = 0; i < 4; i++) train('iscas', { ok: false })
    expect(say()).toBe(ADVICE.encostou)
    store.clear()
    for (let i = 0; i < 6; i++) train('iscas', { hint: 1 })
    expect(say()).toContain('dica')
    store.clear()
    for (let i = 0; i < 6; i++) train('iscas', { seconds: 100 })
    expect(say()).toContain('pensa bastante')
    store.clear()
    while (track('iscas').mastery < 3) train('iscas')
    expect(say()).toContain('Volta no misto em 3 dias')
    clock += 3 * DAY
    expect(say()).toContain('Hora de rever')
  })

  test('mostra o que melhorou só quando melhorou', () => {
    for (let i = 0; i < 5; i++) train('iscas', { ok: i === 0 })
    for (let i = 0; i < 5; i++) train('iscas')
    expect(reportOf(track('iscas'), clock).better).toBe('De primeira: de 1 para 5 em 5.')
    store.clear()
    for (let i = 0; i < 10; i++) train('iscas', { ok: i < 5 })
    expect(reportOf(track('iscas'), clock).better).toBeNull()
  })

  test('todo fundamento aponta para lições que existem', () => {
    for (const { lessons } of THEMES) for (const id of lessons) expect(parseLesson(id)).not.toBeNull()
    expect(themeForLesson('isca')!.id).toBe('iscas')
    expect(themeForLesson('pula')).toBeNull()
    expect(CENTRE).toHaveLength(4)
  })
})

