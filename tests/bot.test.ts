import { describe, expect, test } from 'bun:test'
import { LEVELS, type Level, think } from '../src/offline/bot'
import { type Color, findMove, type Game, legalMoves, newGame, play, squareName } from '../src/shared/rules'

const sq = (name: string) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]!)

function position(pieces: Record<string, string>, turn: Color = 'w'): Game {
  const cells = Array<string>(64).fill('.')
  for (const [name, cell] of Object.entries(pieces)) cells[sq(name)] = cell
  return from(cells.join(''), turn)
}

const from = (board: string, turn: Color = 'w'): Game => ({ ...newGame(), board, turn, seen: [board + turn] })

/** Sorteio repetível. O relógio parado deixa valer só o limite de posições. */
function fixed(seed: number) {
  let state = seed
  const random = () => {
    state = (state * 48271) % 2147483647
    return state / 2147483647
  }
  return { random, now: () => 0 }
}

/** Quantas vezes, em `times` sorteios, o nível joga cada lance. */
function choices(game: Game, level: Level, times: number): Record<string, number> {
  const count: Record<string, number> = {}
  for (let seed = 1; seed <= times; seed++) {
    const name = think(game, level, fixed(seed * 7919)).path.map(squareName).join('-')
    count[name] = (count[name] ?? 0) + 1
  }
  return count
}

function duel(white: Level, black: Level, seed: number): Game {
  const options = fixed(seed)
  let game = newGame()
  while (!game.result) {
    const move = think(game, game.turn === 'w' ? white : black, options)
    const legal = findMove(game.board, game.turn, move.path)
    if (!legal) throw new Error(`lance ilegal de ${game.turn}: ${move.path.map(squareName).join('-')} em ${game.board}`)
    game = play(game, legal)
  }
  return game
}

/** Pontos de `a` contra `b`, com as cores alternadas: vitória 1, empate meio. */
function score(a: Level, b: Level, games: number): number {
  let points = 0
  for (let i = 0; i < games; i++) {
    const color: Color = i % 2 === 0 ? 'w' : 'b'
    const { result } = color === 'w' ? duel(a, b, 101 + i * 13) : duel(b, a, 101 + i * 13)
    points += result!.winner === null ? 0.5 : result!.winner === color ? 1 : 0
  }
  return points / games
}

describe('lances legais', () => {
  const cases: [string, Game][] = [
    ['início', newGame()],
    ['captura obrigatória', position({ c3: 'w', d4: 'b', g1: 'w', a1: 'w', h8: 'b' })],
    ['lei da maioria', position({ a3: 'w', b4: 'b', g3: 'w', f4: 'b', f6: 'b' })],
    ['dama com várias casas de pouso', position({ a1: 'W', d4: 'b', h2: 'b' })],
    ['golpe turco', position({ c1: 'W', d2: 'b', g3: 'b', e5: 'b' })],
    ['pedra que passa pela última linha', position({ b6: 'w', c7: 'b', e7: 'b', h2: 'b' })],
    ['volta completa', position({ c3: 'w', d4: 'b', f4: 'b', f2: 'b', d2: 'b', h8: 'b' })],
  ]
  for (const [name, game] of cases) {
    for (const color of ['w', 'b'] as const) {
      const turned = { ...game, turn: color, seen: [game.board + color] }
      if (legalMoves(turned.board, color).length === 0) continue
      test(`${name}, ${color === 'w' ? 'brancas' : 'pretas'}`, () => {
        for (const level of LEVELS) {
          for (let seed = 1; seed <= (level === 'dificil' ? 3 : 20); seed++) {
            const { path } = think(turned, level, fixed(seed * 31))
            expect(findMove(turned.board, color, path)).not.toBeNull()
          }
        }
      })
    }
  }
})

describe('o que cada nível enxerga', () => {
  // Posições tiradas de partidas e classificadas por um minimax só de material, com as capturas
  // seguidas até o fim, independente da avaliação que a IA usa.
  test('entregar peça: Fácil entrega às vezes; Médio e Difícil acham a troca que ganha', () => {
    const game = from('.b.b.b.bb...b........b..b..........w.b.ww........w...w.w..w.w.w.')
    const losing = ['d4-e5', 'h4-g5', 'h2-g3', 'c1-d2', 'a3-b4']
    const easy = choices(game, 'facil', 60)
    const given = losing.reduce((sum, name) => sum + (easy[name] ?? 0), 0)
    expect(given).toBeGreaterThan(5)
    expect(given).toBeLessThan(30)
    expect(choices(game, 'medio', 30)).toEqual({ 'f2-g3': 30 })
    expect(choices(game, 'dificil', 5)).toEqual({ 'f2-g3': 5 })
  })

  test('golpe a oito meios-lances: Difícil sempre acha; Médio, só às vezes', () => {
    const game = from('.b.b.b..b.....b..b...b.b..b..........w.wb.w...w..w.....ww.w.w...')
    expect(choices(game, 'dificil', 8)).toEqual({ 'f4-e5': 8 })
    expect(choices(game, 'medio', 30)['f4-e5'] ?? 0).toBeLessThan(25)
  })

  test('coroa quando pode', () => {
    const game = position({ c7: 'w', a1: 'w', h4: 'b', h6: 'b' })
    for (const level of ['medio', 'dificil'] as const) {
      for (const name of Object.keys(choices(game, level, 10))) expect(name).toMatch(/^c7-/)
    }
  })

  test('com vitória na mão, Difícil termina a partida sem andar em círculos', () => {
    let game = position({ a1: 'W', c1: 'W', e1: 'W', g1: 'w', b8: 'b', h6: 'b' })
    const options = fixed(5)
    while (!game.result && game.ply < 60) game = play(game, think(game, 'dificil', options))
    expect(game.result?.winner).toBe('w')
  }, 60_000)
})

describe('força', () => {
  // O sorteio é fixo, então estes placares se repetem. O último empate de forças quebra o teste.
  test('Médio ganha do Fácil', () => {
    expect(score('medio', 'facil', 20)).toBeGreaterThanOrEqual(0.9)
  }, 60_000)

  test('Difícil ganha do Médio', () => {
    expect(score('dificil', 'medio', 8)).toBeGreaterThanOrEqual(0.75)
  }, 180_000)

  test('Fácil ainda joga melhor do que o acaso', () => {
    let wins = 0
    for (let i = 0; i < 30; i++) {
      const options = fixed(900 + i * 17)
      const bot: Color = i % 2 === 0 ? 'w' : 'b'
      let game = newGame()
      while (!game.result) {
        const moves = legalMoves(game.board, game.turn)
        game = play(game, game.turn === bot ? think(game, 'facil', options) : moves[Math.floor(options.random() * moves.length)]!)
      }
      if (game.result.winner === bot) wins++
    }
    expect(wins).toBeGreaterThanOrEqual(24)
  }, 60_000)
})

test('em aparelho lento, para de pensar no limite de tempo', () => {
  // Cada consulta ao relógio avança 50 ms: um aparelho em que 256 posições custam isso.
  let clock = 0
  const game = newGame()
  const move = think(game, 'dificil', { ...fixed(3), now: () => (clock += 50) })
  expect(findMove(game.board, 'w', move.path)).not.toBeNull()
  expect(clock).toBeLessThan(2000)
})
