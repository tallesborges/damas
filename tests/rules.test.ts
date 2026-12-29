import { describe, expect, test } from 'bun:test'
import {
  boardAfter,
  type Color,
  findMove,
  type Game,
  isDrawnEnding,
  legalMoves,
  newGame,
  play,
  squareName,
  whyNotPiece,
  whyNotSquare,
} from '../src/shared/rules'

const sq = (name: string) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]!)

/** `setup({ c3: 'w', d4: 'b' })` */
function setup(pieces: Record<string, string>): string {
  const cells = Array<string>(64).fill('.')
  for (const [name, cell] of Object.entries(pieces)) cells[sq(name)] = cell
  return cells.join('')
}

const names = (board: string, turn: Color) =>
  legalMoves(board, turn)
    .map((m) => m.path.map(squareName).join(m.captures.length ? 'x' : '-'))
    .sort()

const at = (board: string, turn: Color, extra: Partial<Game> = {}): Game => ({
  ...newGame(),
  board,
  turn,
  seen: [board + turn],
  ...extra,
})

function go(game: Game, ...squares: string[]): Game {
  const move = findMove(game.board, game.turn, squares.map(sq))
  if (!move) throw new Error(`lance ilegal: ${squares.join(' ')}`)
  return play(game, move)
}

describe('posição inicial', () => {
  test('12 peças de cada lado nas casas escuras, a1 escura, brancas começam', () => {
    const g = newGame()
    expect([...g.board].filter((c) => c === 'w').length).toBe(12)
    expect([...g.board].filter((c) => c === 'b').length).toBe(12)
    expect(g.board[sq('a1')]).toBe('w')
    expect(g.board[sq('h8')]).toBe('b')
    expect(g.turn).toBe('w')
    expect(names(g.board, 'w')).toEqual(['a3-b4', 'c3-b4', 'c3-d4', 'e3-d4', 'e3-f4', 'g3-f4', 'g3-h4'])
  })

  // Contagens publicadas para damas brasileiras (sem capturas duplicadas) por
  // czlonkowski/polish-draughts-java, conferidas lá contra pydraughts.
  test('perft bate com as contagens publicadas', () => {
    const perft = (board: string, turn: Color, depth: number): number => {
      const unique = new Set(legalMoves(board, turn).map((m) => boardAfter(board, m)))
      if (depth === 1) return unique.size
      let total = 0
      for (const next of unique) total += perft(next, turn === 'w' ? 'b' : 'w', depth - 1)
      return total
    }
    const start = newGame().board
    expect([1, 2, 3, 4, 5, 6, 7].map((d) => perft(start, 'w', d))).toEqual([7, 49, 302, 1469, 7473, 37628, 187302])
  }, 60_000)
})

describe('pedra', () => {
  test('anda uma casa e só para a frente', () => {
    expect(names(setup({ d4: 'w', h8: 'b' }), 'w')).toEqual(['d4-c5', 'd4-e5'])
    expect(names(setup({ d4: 'b', a1: 'w' }), 'b')).toEqual(['d4-c3', 'd4-e3'])
  })

  test('captura para trás', () => {
    expect(names(setup({ d4: 'w', c3: 'b', h8: 'b' }), 'w')).toEqual(['d4xb2'])
  })

  test('não captura peça protegida nem peça própria', () => {
    expect(names(setup({ d4: 'w', e5: 'b', f6: 'b', c5: 'w', b6: 'w' }), 'w')).not.toContain('d4xf6')
    expect(names(setup({ c3: 'w', d4: 'w' }), 'w')).toEqual(['c3-b4', 'd4-c5', 'd4-e5'])
  })

  test('captura é obrigatória', () => {
    expect(names(setup({ c3: 'w', d4: 'b', g1: 'w' }), 'w')).toEqual(['c3xe5'])
  })

  test('vira dama ao terminar o lance na última linha', () => {
    const up = play(at(setup({ c7: 'w', a1: 'b' }), 'w'), { path: [sq('c7'), sq('d8')], captures: [] })
    expect(up.board[sq('d8')]).toBe('W')
    const down = go(at(setup({ b2: 'b', h8: 'w' }), 'b'), 'b2', 'a1')
    expect(down.board[sq('a1')]).toBe('B')
  })

  test('passa pela última linha capturando e continua pedra', () => {
    const g = at(setup({ b6: 'w', c7: 'b', e7: 'b', h2: 'b' }), 'w')
    expect(names(g.board, 'w')).toEqual(['b6xd8xf6'])
    const after = go(g, 'b6', 'd8', 'f6')
    expect(after.board[sq('f6')]).toBe('w')
  })

  test('na última linha não continua como dama no mesmo lance', () => {
    // De d8, uma dama ainda capturaria g5. A pedra para, vira dama e espera o próximo lance.
    const g = at(setup({ b6: 'w', c7: 'b', g5: 'b' }), 'w')
    expect(names(g.board, 'w')).toEqual(['b6xd8'])
    expect(go(g, 'b6', 'd8').board[sq('d8')]).toBe('W')
  })
})

describe('dama', () => {
  test('anda quantas casas quiser nas quatro diagonais', () => {
    expect(names(setup({ d4: 'W' }), 'w')).toHaveLength(13)
    expect(names(setup({ a1: 'W' }), 'w')).toEqual([
      'a1-b2',
      'a1-c3',
      'a1-d4',
      'a1-e5',
      'a1-f6',
      'a1-g7',
      'a1-h8',
    ])
  })

  test('para antes de peça própria e não salta duas peças juntas', () => {
    expect(names(setup({ a1: 'W', d4: 'w', b8: 'b' }), 'w').filter((m) => m.startsWith('a1'))).toEqual([
      'a1-b2',
      'a1-c3',
    ])
    expect(names(setup({ a1: 'W', d4: 'b', e5: 'b' }), 'w')).toEqual(['a1-b2', 'a1-c3'])
  })

  test('captura à distância e escolhe qualquer casa livre depois da peça', () => {
    expect(names(setup({ a1: 'W', d4: 'b' }), 'w')).toEqual(['a1xe5', 'a1xf6', 'a1xg7', 'a1xh8'])
    expect(names(setup({ a1: 'W', d4: 'b', g7: 'w' }), 'w')).toEqual(['a1xe5', 'a1xf6'])
  })

  test('no meio da sequência só vale a casa de pouso que mantém a maioria', () => {
    // Depois de saltar d4, só pousar em f6 permite capturar g5.
    const board = setup({ a1: 'W', d4: 'b', g5: 'b' })
    expect(names(board, 'w')).toEqual(['a1xf6xh4'])
  })

  test('captura em curva com várias peças', () => {
    const board = setup({ a1: 'W', c3: 'b', e3: 'b' })
    // a1 x c3 e pousa em d4; de d4 captura e3 e pousa em f2 ou g1.
    expect(names(board, 'w')).toEqual(['a1xd4xf2', 'a1xd4xg1'])
  })

  test('peça capturada só sai no fim do lance e bloqueia a passagem (golpe turco)', () => {
    // c1 x d2 x g3 termina em h2. Se g3 saísse na hora, a dama voltaria e capturaria também e5.
    const board = setup({ c1: 'W', d2: 'b', g3: 'b', e5: 'b' })
    expect(names(board, 'w')).toEqual(['c1xf4xb8', 'c1xf4xc7', 'c1xf4xd6', 'c1xf4xh2'])
    const after = go(at(board, 'w'), 'c1', 'f4', 'h2')
    expect(after.board).toBe(setup({ h2: 'W', e5: 'b' }))
  })

  test('pode passar de novo pela mesma casa vazia', () => {
    // Volta completa: a pedra sai de c3 e termina em c3, com quatro capturas.
    const board = setup({ c3: 'w', d4: 'b', f4: 'b', f2: 'b', d2: 'b' })
    const loops = legalMoves(board, 'w')
    expect(loops.every((m) => m.captures.length === 4)).toBe(true)
    expect(names(board, 'w')).toEqual(['c3xe1xg3xe5xc3', 'c3xe5xg3xe1xc3'])
    const after = go(at(board, 'w'), 'c3', 'e5', 'g3', 'e1', 'c3')
    expect(after.board).toBe(setup({ c3: 'w' }))
    expect(after.result).toEqual({ winner: 'w', reason: 'sem-pecas' })
  })
})

describe('lei da maioria', () => {
  const board = setup({ a3: 'w', b4: 'b', g3: 'w', f4: 'b', f6: 'b' })

  test('obriga a sequência com mais peças', () => {
    // a3 captura uma (b4); g3 captura duas (f4 e f6).
    expect(names(board, 'w')).toEqual(['g3xe5xg7'])
    expect(findMove(board, 'w', [sq('a3'), sq('c5')])).toBeNull()
  })

  test('não aceita parar no meio da sequência', () => {
    expect(findMove(board, 'w', [sq('g3'), sq('e5')])).toBeNull()
  })

  test('pedra e dama contam igual: com empate, o jogador escolhe', () => {
    const tie = setup({ a1: 'W', b2: 'b', g3: 'w', f4: 'B' })
    const moves = names(tie, 'w')
    expect(moves).toContain('g3xe5')
    expect(moves).toContain('a1xc3')
  })
})

describe('fim de jogo', () => {
  test('vence quem captura a última peça', () => {
    const g = go(at(setup({ c3: 'w', d4: 'b' }), 'w'), 'c3', 'e5')
    expect(g.result).toEqual({ winner: 'w', reason: 'sem-pecas' })
  })

  test('perde quem não tem lance', () => {
    // A pedra preta fica presa entre a borda e uma pedra protegida.
    const g = go(at(setup({ h4: 'b', f2: 'w', h2: 'w' }), 'w'), 'h2', 'g3')
    expect(g.result).toEqual({ winner: 'w', reason: 'sem-lances' })
    const stuck = go(at(setup({ a5: 'b', b4: 'w', c3: 'w', a1: 'w' }), 'w'), 'a1', 'b2')
    expect(stuck.result).toEqual({ winner: 'w', reason: 'sem-lances' })
  })

  test('empate na terceira vez da mesma posição', () => {
    let g = at(setup({ a1: 'W', c1: 'W', e1: 'W', h8: 'B', f8: 'B', d8: 'B' }), 'w')
    const cycle: [string, string][] = [
      ['c1', 'd2'],
      ['f8', 'e7'],
      ['d2', 'c1'],
      ['e7', 'f8'],
    ]
    for (let i = 0; i < 8; i++) {
      expect(g.result).toBeNull()
      g = go(g, ...cycle[i % 4]!)
    }
    expect(g.result).toEqual({ winner: null, reason: 'repeticao' })
  })

  test('empate depois de 20 lances de damas de cada lado, e um lance de pedra zera a conta', () => {
    const board = setup({ c1: 'W', e1: 'W', a3: 'w', f8: 'B', d8: 'B', h6: 'b' })
    const almost = at(board, 'w', { quiet: 39 })
    expect(go(almost, 'c1', 'd2').result).toEqual({ winner: null, reason: 'vinte-lances' })
    const reset = go(almost, 'a3', 'b4')
    expect(reset.result).toBeNull()
    expect(reset.quiet).toBe(0)
  })

  test('reconhece os finais empatados oficiais', () => {
    expect(isDrawnEnding(setup({ a1: 'W', b8: 'B' }))).toBe(true)
    expect(isDrawnEnding(setup({ a1: 'W', c1: 'W', b8: 'B' }))).toBe(true)
    expect(isDrawnEnding(setup({ a1: 'W', c1: 'W', b8: 'B', d8: 'B' }))).toBe(true)
    expect(isDrawnEnding(setup({ a1: 'W', c1: 'W', b8: 'B', d6: 'b' }))).toBe(true)
    expect(isDrawnEnding(setup({ a1: 'W', c3: 'w', b8: 'B' }))).toBe(true)
    // Três contra uma: só quando a dama sozinha domina a grande diagonal (a1-h8).
    expect(isDrawnEnding(setup({ c1: 'W', e1: 'W', g1: 'W', a1: 'B' }))).toBe(true)
    expect(isDrawnEnding(setup({ c1: 'W', e1: 'W', g1: 'W', b8: 'B' }))).toBe(false)
    expect(isDrawnEnding(setup({ a1: 'W', b8: 'b' }))).toBe(false)
    expect(isDrawnEnding(newGame().board)).toBe(false)
  })

  test('final de dama contra dama empata em 5 lances de cada lado', () => {
    let g = at(setup({ c1: 'W', f8: 'B' }), 'w')
    const shuffle: [string, string][] = [
      ['c1', 'd2'],
      ['f8', 'e7'],
      ['d2', 'e1'],
      ['e7', 'd8'],
      ['e1', 'f2'],
      ['d8', 'c7'],
      ['f2', 'g1'],
      ['c7', 'b8'],
      ['g1', 'h2'],
    ]
    for (const move of shuffle) g = go(g, ...move)
    expect(g.ending).toBe(9)
    expect(g.result).toBeNull()
    g = play(g, legalMoves(g.board, 'b').find((m) => m.captures.length === 0)!)
    expect(g.result).toEqual({ winner: null, reason: 'final-empatado' })
  })

  test('vitória tem prioridade sobre empate por contagem', () => {
    const g = go(at(setup({ a1: 'W', d4: 'B' }), 'w', { ending: 9, quiet: 39 }), 'a1', 'e5')
    expect(g.result).toEqual({ winner: 'w', reason: 'sem-pecas' })
  })
})

describe('explicação de lances ilegais', () => {
  test('peça', () => {
    const start = newGame().board
    expect(whyNotPiece(start, 'w', sq('c3'))).toBeNull()
    expect(whyNotPiece(start, 'w', sq('a1'))).toEqual({ why: 'sem-saida' })
    expect(whyNotPiece(setup({ c3: 'w', d4: 'b', g1: 'w' }), 'w', sq('g1'))).toEqual({ why: 'captura-obrigatoria' })
    const most = setup({ a3: 'w', b4: 'b', g3: 'w', f4: 'b', f6: 'b' })
    expect(whyNotPiece(most, 'w', sq('a3'))).toEqual({ why: 'maioria', most: 2, here: 1 })
  })

  test('destino', () => {
    const start = newGame().board
    const why = (from: string, to: string, board = start) => whyNotSquare(board, 'w', sq(from), sq(to)).why
    expect(why('c3', 'c4')).toBe('casa-clara')
    expect(why('c3', 'b2')).toBe('ocupada')
    expect(why('c3', 'e5')).toBe('uma-casa')
    expect(why('c3', 'c5')).toBe('diagonal')
    expect(why('d4', 'c3', setup({ d4: 'w', h8: 'b' }))).toBe('para-tras')
    expect(why('a1', 'e5', setup({ a1: 'W', d4: 'w' }))).toBe('bloqueado')
    expect(why('c3', 'b4', setup({ c3: 'w', d4: 'b' }))).toBe('captura-obrigatoria')
  })
})
