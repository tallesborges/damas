import { beforeEach, describe, expect, test } from 'bun:test'
import { answer, type Attempt, follow, goodMoves, moveName, placed } from '../src/client/judge'
import { CHAPTERS, type Lesson, LESSONS } from '../src/client/lessons'
import { explain } from '../src/client/messages'
import { earn, freshStudy, nextToStudy, openStudy, parseLesson, savedPrizes, saveStudy } from '../src/client/school'
import { savedMatch } from '../src/client/solo'
import { savedRooms } from '../src/client/storage'
import { boardAfter, type Color, findMove, type Game, legalMoves, type Move, newGame, play, rowOf, whyNotPiece, whyNotSquare } from '../src/shared/rules'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
} as Storage
beforeEach(() => store.clear())

const lesson = (id: string) => parseLesson(id)!
const sq = (name: string) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]!)
const path = (...names: string[]) => names.map(sq)
const distinct = (board: string, turn: Color): Move[] => [
  ...new Map(legalMoves(board, turn).map((m) => [boardAfter(board, m), m])).values(),
]
const captures = (board: string, turn: Color) => legalMoves(board, turn)[0]?.captures.length ?? 0
const at = (board: string, turn: Color): Game => ({ ...newGame(), board, turn, seen: [board + turn] })

/** Percorre todo lance branco legal contra toda resposta preta legal, seguindo só os caminhos certos. */
function explore(l: Lesson, visit: (before: Attempt, move: Move, after: Attempt, moves: number[][]) => void) {
  const walk = (moves: number[][]) => {
    const before = follow(l, moves)!
    if (before.status === 'resposta' && !before.miss) {
      for (const reply of distinct(before.board, 'b')) walk([...moves, reply.path])
      return
    }
    for (const move of distinct(before.board, 'w')) {
      const next = [...moves, move.path]
      const after = follow(l, next)!
      visit(before, move, after, next)
      if (!after.miss && after.status !== 'certo') walk(next)
    }
  }
  walk([])
}

/** Vitória forçada em até `n` lances, calculada aqui, sem usar o juiz da Escola. */
function wins(board: string, n: number): boolean {
  return n > 0 && distinct(board, 'w').some((m) => staysWon(boardAfter(board, m), n))
}
const staysWon = (board: string, n: number): boolean =>
  distinct(board, 'b').every((m) => wins(boardAfter(board, m), n - 1))

/** O gabarito que as lições ensinam. A lista não existe no jogo: só confere o juiz. */
const FIRST: Record<string, string> = {
  'primeiro-passo': 'a3-b4 c3-b4 c3-d4 e3-d4 e3-f4 g3-f4 g3-h4',
  'zigue-zague': 'c1-b2 c1-d2',
  transito: 'b4-c5',
  pula: 'c3xe5',
  'captura-primeiro': 'c3xe5',
  'marcha-re': 'e5xg3',
  'duas-portas': 'e3xc5',
  coroacao: 'e7-d8 e7-f8',
  guarda: 'b6-a7',
  esquina: 'a1-e5',
  pouso: 'a1xf6 a1xh8',
  'passou-reto': 'b6xd8xf6',
  dobradinha: 'c3xe5xc7',
  carrossel: 'c3xe5xg3xe1xc3',
  maioria: 'c3xe5xc7',
  'dama-ou-pedras': 'c3xa5xc7',
  'dama-na-curva': 'a1xf6xh4',
  'voce-escolhe': 'c3xe5xg7',
  'pise-firme': 'c1-b2 c1-d2 h2-g3',
  'costas-quentes': 'b2-c3',
  'dono-do-meio': 'c3-d4 e3-d4 g3-f4',
  'sem-saida': 'a3-b4',
  isca: 'e3-f4',
  porteiro: 'd6-c7',
  'elas-escolhem': 'd2-e3',
  'duas-por-duas': 'c3-d4',
  tocaia: 'e3-f4',
  domino: 'd2-e3',
  varredura: 'h4-g5',
  'tres-caminhos': 'f4-e5',
  'grande-final': 'f6-e7',
}

test('6 capítulos, 31 lições, sem endereço repetido', () => {
  expect(CHAPTERS.length).toBe(6)
  expect(LESSONS.length).toBe(31)
  expect(new Set(LESSONS.map((l) => l.id)).size).toBe(31)
  expect(LESSONS.every((l) => /^[a-z-]+$/.test(l.id))).toBe(true)
})

describe.each(LESSONS.map((l) => [l.id, l] as const))('%s', (id, l) => {
  const { goal, within } = l

  test('posição possível, lances aceitos certos e sem caminho mais curto', () => {
    const board = placed(l)
    ;[...board].forEach((cell, i) => {
      expect(cell === 'w' && rowOf(i) === 0).toBe(false)
      expect(cell === 'b' && rowOf(i) === 7).toBe(false)
    })
    expect(goodMoves(l, follow(l, [])!).map(moveName).sort().join(' ')).toBe(FIRST[id]!)
    const shorter = { ...l, id: `${id}-curta`, within: within - 1 }
    if (within > 1) expect(goodMoves(shorter, follow(shorter, [])!)).toEqual([])
  })

  test('todo caminho aceito cumpre o objetivo, seja qual for a resposta', () => {
    let endings = 0
    explore(l, (before, move, after) => {
      const board = boardAfter(before.board, move)
      if (after.status !== 'certo') {
        if (!after.miss) expect(goodMoves(l, before)).toContainEqual(move)
        return
      }
      endings++
      const end = move.path.at(-1)!
      expect(after.step).toBeLessThanOrEqual(within)
      if (goal.win) expect(play(at(before.board, 'w'), move).result?.winner).toBe('w')
      if (goal.take) expect(move.captures.length).toBeGreaterThanOrEqual(goal.take)
      if (goal.safe) expect(captures(board, 'b')).toBe(0)
      if (goal.crown) expect([before.board[move.path[0]!], board[end]]).toEqual(['w', 'W'])
      if (goal.land) expect(goal.land.map(sq)).toContain(end)
    })
    expect(endings).toBeGreaterThan(0)
  })

  test('todo erro, em qualquer lance, tem explicação verdadeira', () => {
    const used = new Set<string>()
    explore(l, (before, move, after, moves) => {
      if (!after.miss) return
      const text = after.miss
      used.add(`${before.step} ${moveName(move)}`)
      expect(text.length).toBeGreaterThan(20)
      const board = boardAfter(before.board, move)
      const taken = captures(board, 'b')
      if (goal.win) {
        const left = within - before.step
        expect(staysWon(board, left)).toBe(false)
        expect(text.includes('Ainda dá para vencer')).toBe(staysWon(board, left + 2))
      }
      if (/capturaram \d/.test(text)) expect(text).toContain(`capturaram ${taken} `)
      if (/levaram duas/.test(text)) expect(taken).toBe(2)
      if (/Nada obrigava|Nenhuma preta é obrigada|é seguro|continua no lugar, e a|ainda tem para onde ir|ofereceram|escapou para/.test(text)) {
        expect(taken).toBe(0)
      }
      if (/(captura|capturam|capturaram)\b.*\.$|foi capturada\.$|alcança a dama/.test(text) && !/Nada|Nenhuma|sem ser capturada|obrigado a capturar/.test(text)) {
        expect(taken).toBeGreaterThan(0)
      }
      if (after.status !== 'resposta') return
      const reply = findMove(after.board, 'b', answer(l, after, 1))!
      const shown = boardAfter(after.board, reply)
      const end = follow(l, [...moves, reply.path])!
      expect(end).toMatchObject({ status: 'errou', miss: text, board: shown, step: before.step })
      if (/sem ser capturada/.test(text)) expect(captures(shown, 'w')).toBe(0)
      if (/ofereceram uma pedra/.test(text)) expect(captures(shown, 'w')).toBeGreaterThan(0)
      if (/leva só uma/.test(text)) for (const r of distinct(board, 'b')) expect(captures(boardAfter(board, r), 'w')).toBe(1)
      // Voltar o lance devolve a posição de antes do erro.
      expect(follow(l, moves.slice(0, -1))).toEqual(before)
    })
    for (const [step, all] of (l.misses ?? []).entries()) {
      for (const name of Object.keys(all)) expect(used).toContain(`${step} ${name}`)
    }
  })

  test('dicas para cada lance, sem dizer a casa', () => {
    expect(l.hints.length).toBe(within)
    const spoken = [l.intro, l.task, ...l.hints.flat(), ...(l.misses ?? []).flatMap((all) => Object.values(all))]
    for (const text of [...spoken, l.done, l.title]) {
      expect(text).not.toMatch(/\b[a-h][1-8]\b/)
      expect(text).not.toMatch(/[—–]/)
      expect(text.length).toBeLessThanOrEqual(130)
    }
  })
})

describe('conceitos', () => {
  const first = (id: string) => {
    const board = placed(lesson(id))
    return { board, after: boardAfter(board, goodMoves(lesson(id), follow(lesson(id), [])!)[0]!) }
  }

  test('a regra recusa o que a lição quer que a pessoa descubra', () => {
    expect(whyNotPiece(first('captura-primeiro').board, 'w', sq('g7'))).toEqual({ why: 'captura-obrigatoria' })
    expect(whyNotPiece(first('maioria').board, 'w', sq('h4'))).toEqual({ why: 'maioria', most: 2, here: 1 })
    expect(whyNotPiece(first('dama-ou-pedras').board, 'w', sq('e1'))).toEqual({ why: 'maioria', most: 2, here: 1 })
    expect(whyNotSquare(first('dama-na-curva').board, 'w', sq('a1'), sq('h8'))).toEqual({ why: 'maioria', most: 2, here: 1 })
  })

  test('o texto da conclusão bate com o tabuleiro', () => {
    expect(first('passou-reto').after[sq('f6')]).toBe('w')
    expect(first('carrossel').after[sq('c3')]).toBe('w')
    expect(legalMoves(first('carrossel').board, 'w').length).toBe(2)
    expect(first('sem-saida').after).toContain('b')
    const { board } = first('primeiro-passo')
    expect(board).toBe(newGame().board)
    const movable = (b: string) => new Set(legalMoves(b, 'w').map((m) => m.path[0]!))
    for (const move of distinct(board, 'w')) {
      const freed = [...movable(boardAfter(board, move))].filter((from) => !movable(board).has(from) && from !== move.path.at(-1))
      expect(freed.length).toBeGreaterThan(0)
    }
    const trap = first('tocaia').after
    for (const reply of distinct(trap, 'b')) expect(captures(boardAfter(trap, reply), 'w')).toBeGreaterThan(0)
  })

  test('sem marcas no tabuleiro, a explicação não fala em peça ou casa marcada', () => {
    for (const about of ['peca', 'casa'] as const) {
      expect(explain({ why: 'captura-obrigatoria' }, about)).toContain('marcada')
      expect(explain({ why: 'captura-obrigatoria' }, about, true)).not.toContain('marcada')
    }
  })

  test('jogar de novo mostra outra resposta das pretas', () => {
    for (const [id, many] of [['tres-caminhos', 3], ['elas-escolhem', 2]] as const) {
      const l = lesson(id)
      const waiting = follow(l, [goodMoves(l, follow(l, [])!)[0]!.path])!
      const replies = Array.from({ length: many * 2 }, (_, i) => answer(l, waiting, i + 1).join())
      expect(new Set(replies).size).toBe(many)
      expect(replies.slice(0, many)).toEqual(replies.slice(many))
    }
  })
})

describe('progresso', () => {
  const domino = lesson('domino')
  const opening = [path('d2', 'e3'), path('f4', 'd2')]

  test('retoma a lição no meio, com as dicas abertas', () => {
    const study = { moves: opening, round: 2, hints: 1, helped: true }
    saveStudy(domino, study)
    expect(openStudy(domino)).toEqual(study)
    expect(openStudy(lesson('isca'))).toEqual(freshStudy())
  })

  test('lição terminada recomeça, em outra rodada', () => {
    saveStudy(domino, { ...freshStudy(), moves: [...opening, path('b2', 'c3'), path('d2', 'b4'), path('a3', 'c5', 'a7')] })
    expect(openStudy(domino)).toEqual(freshStudy(2))
  })

  test('registro ilegal ou estragado recomeça sem quebrar', () => {
    saveStudy(domino, { ...freshStudy(3), moves: [path('d2', 'h8')] })
    expect(openStudy(domino)).toEqual(freshStudy(3))
    for (const junk of ['{', '7', 'null', '[]', '{"id":"domino","moves":[null],"round":"x"}', '{"id":"domino","moves":7,"hints":99}']) {
      store.set('damas:escola:agora', junk)
      const { moves, hints, helped } = openStudy(domino)
      expect(moves).toEqual([])
      expect(hints).toBeLessThanOrEqual(4)
      expect(helped).toBe(hints > 0)
      store.set('damas:escola:tampinhas', junk)
      expect(savedPrizes()).toEqual({})
    }
    store.set('damas:escola:tampinhas', '{"domino":"W","isca":"x","outra":"w"}')
    expect(savedPrizes()).toEqual({ domino: 'W' })
  })

  test('a dama ganha não volta a ser pedra', () => {
    earn(domino, 'w')
    expect(savedPrizes()).toEqual({ domino: 'w' })
    earn(domino, 'W')
    earn(domino, 'w')
    expect(savedPrizes()).toEqual({ domino: 'W' })
  })

  test('continuar leva à lição aberta e, depois, à próxima sem prêmio', () => {
    expect(nextToStudy({})!.id).toBe('primeiro-passo')
    saveStudy(domino, freshStudy())
    expect(nextToStudy({})).toBe(domino)
    expect(nextToStudy({ domino: 'w' })!.id).toBe('varredura')
    const almost = Object.fromEntries(LESSONS.filter((l) => l.id !== 'pula').map((l) => [l.id, 'w' as const]))
    expect(nextToStudy(almost)!.id).toBe('pula')
    expect(nextToStudy({ ...almost, pula: 'W' })).toBeNull()
  })

  test('não toca nas salas nem nas partidas contra o computador', () => {
    store.set('damas:salas', '["k7mp2xqa"]')
    earn(domino, 'w')
    saveStudy(domino, freshStudy())
    expect(savedRooms()).toEqual(['k7mp2xqa'])
    expect(savedMatch('medio')).toBeNull()
    expect([...store.keys()].sort()).toEqual(['damas:escola:agora', 'damas:escola:tampinhas', 'damas:salas'])
  })
})
