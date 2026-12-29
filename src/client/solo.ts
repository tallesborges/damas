import type { PlayerView } from '../shared/protocol'
import { type Color, findMove, type Game, newGame, other, play } from '../shared/rules'
import { type Level, LEVELS } from '../offline/bot'
import { read, write } from './storage'

export const LEVEL_NAMES: Record<Level, string> = { facil: 'Fácil', medio: 'Médio', dificil: 'Difícil' }
export const soloPath = (level: Level) => `/computador/${level}`
export const parseLevel = (text: string): Level | null => LEVELS.find((level) => level === text) ?? null

/** Uma partida contra o computador. Cada nível guarda a sua. */
export interface Match {
  you: Color
  round: number
  wins: { you: number; bot: number }
  moves: number[][]
  resigned: boolean
  /** Refeita a partir de `moves`; não é gravada. */
  game: Game
}

type Saved = Omit<Match, 'game'>

const key = (level: Level) => `damas:computador:${level}`

const firstMatch = (): Match => ({
  you: 'w',
  round: 1,
  wins: { you: 0, bot: 0 },
  moves: [],
  resigned: false,
  game: newGame(),
})

const count = (value: unknown) => (Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : 0)

/** Refaz os lances pelo motor de regras. Um registro estragado ou ilegal devolve `null`. */
function replay({ you, moves, resigned }: Saved): Game | null {
  let game = newGame()
  for (const path of moves) {
    const move = !game.result && Array.isArray(path) ? findMove(game.board, game.turn, path) : null
    if (!move) return null
    game = play(game, move)
  }
  return resigned && !game.result ? { ...game, result: { winner: other(you), reason: 'desistencia' } } : game
}

/** A partida guardada, ou `null` se não há nenhuma. */
export function savedMatch(level: Level): Match | null {
  try {
    const saved = JSON.parse(read(key(level)) ?? 'null')
    if (!saved || typeof saved !== 'object') return null
    const match: Saved = {
      you: saved.you === 'b' ? 'b' : 'w',
      round: Math.max(1, count(saved.round)),
      wins: { you: count(saved.wins?.you), bot: count(saved.wins?.bot) },
      moves: Array.isArray(saved.moves) ? saved.moves : [],
      resigned: saved.resigned === true,
    }
    const game = replay(match)
    // As vitórias continuam valendo mesmo quando a partida não pode ser refeita.
    return game ? { ...match, game } : { ...match, moves: [], resigned: false, game: newGame() }
  } catch {
    return null
  }
}

export const openMatch = (level: Level) => savedMatch(level) ?? firstMatch()

export function saveMatch(level: Level, { game: _, ...saved }: Match) {
  write(key(level), JSON.stringify(saved))
}

function finish(match: Match): Match {
  const winner = match.game.result?.winner
  if (!winner) return match
  const { you, bot } = match.wins
  return { ...match, wins: winner === match.you ? { you: you + 1, bot } : { you, bot: bot + 1 } }
}

/** A partida depois do lance, ou `null` se ele não é legal. */
export function advance(match: Match, path: number[]): Match | null {
  const { game } = match
  const move = game.result ? null : findMove(game.board, game.turn, path)
  return move && finish({ ...match, moves: [...match.moves, path], game: play(game, move) })
}

export function resign(match: Match): Match {
  if (match.game.result) return match
  const result = { winner: other(match.you), reason: 'desistencia' } as const
  return finish({ ...match, resigned: true, game: { ...match.game, result } })
}

/** Partida nova no mesmo nível, com as cores trocadas. */
export const nextMatch = (match: Match): Match => ({
  ...match,
  you: other(match.you),
  round: match.round + 1,
  moves: [],
  resigned: false,
  game: newGame(),
})

export const sameMatch = (a: Match, b: Match) =>
  a.round === b.round && a.resigned === b.resigned && JSON.stringify(a.moves) === JSON.stringify(b.moves)

export function soloPlayers(match: Match, name: string): Record<Color, PlayerView> {
  const you = { name: name || 'Você', online: true, wins: match.wins.you }
  const bot = { name: 'Computador', online: true, wins: match.wins.bot }
  return match.you === 'w' ? { w: you, b: bot } : { w: bot, b: you }
}
