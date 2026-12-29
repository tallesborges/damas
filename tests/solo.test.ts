import { beforeEach, describe, expect, test } from 'bun:test'
import { advance, nextMatch, openMatch, resign, savedMatch, saveMatch } from '../src/client/solo'
import { savedRooms } from '../src/client/storage'
import { findMove, legalMoves } from '../src/shared/rules'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
} as Storage

beforeEach(() => store.clear())

/** Joga `plies` lances, sempre o primeiro da lista, dos dois lados. */
function played(plies: number) {
  let match = openMatch('medio')
  for (let i = 0; i < plies && !match.game.result; i++) {
    match = advance(match, legalMoves(match.game.board, match.game.turn)[0]!.path)!
  }
  return match
}

describe('partida guardada', () => {
  test('volta idêntica, com vez, último lance e contagens de empate', () => {
    const match = played(23)
    saveMatch('medio', match)
    expect(savedMatch('medio')).toEqual(match)
  })

  test('cada nível guarda a sua, sem tocar nas salas', () => {
    store.set('damas:salas', '["k7mp2xqa"]')
    saveMatch('medio', played(4))
    expect(savedMatch('facil')).toBeNull()
    expect(openMatch('dificil').moves).toEqual([])
    expect(savedRooms()).toEqual(['k7mp2xqa'])
    expect([...store.keys()].sort()).toEqual(['damas:computador:medio', 'damas:salas'])
  })

  test('registro ilegal ou estragado não abre partida impossível', () => {
    saveMatch('medio', { ...played(2), wins: { you: 3, bot: 1 }, moves: [[40, 8]] })
    expect(savedMatch('medio')).toMatchObject({ moves: [], wins: { you: 3, bot: 1 }, game: { ply: 0 } })
    for (const junk of ['{', '7', 'null', '{"moves":"x","wins":null}', '{"moves":[null,[1]]}']) {
      store.set('damas:computador:medio', junk)
      expect(openMatch('medio').game.ply).toBe(0)
    }
  })
})

describe('andamento', () => {
  test('recusa lance ilegal e lance depois do fim', () => {
    const match = openMatch('facil')
    expect(advance(match, [40, 8])).toBeNull()
    const over = resign(match)
    expect(advance(over, legalMoves(over.game.board, 'w')[0]!.path)).toBeNull()
  })

  test('desistir conta uma vitória só para o computador e sobrevive à recarga', () => {
    const over = resign(resign(played(6)))
    expect(over.wins).toEqual({ you: 0, bot: 1 })
    expect(over.game.result).toEqual({ winner: 'b', reason: 'desistencia' })
    saveMatch('medio', over)
    expect(savedMatch('medio')).toEqual(over)
  })

  test('uma partida até o fim soma a vitória uma vez, e a próxima troca as cores', () => {
    const over = played(400)
    expect(over.game.result).not.toBeNull()
    const { winner } = over.game.result!
    expect(over.wins).toEqual({ you: winner === 'w' ? 1 : 0, bot: winner === 'b' ? 1 : 0 })
    const next = nextMatch(over)
    expect(next).toMatchObject({ you: 'b', round: 2, wins: over.wins, moves: [], game: { ply: 0, turn: 'w' } })
    expect(findMove(next.game.board, 'w', legalMoves(next.game.board, 'w')[0]!.path)).not.toBeNull()
  })
})
