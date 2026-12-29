import { follow } from './judge'
import { LESSONS, type Lesson } from './lessons'
import { read, write } from './storage'

export const SCHOOL = '/escola'
export const lessonPath = (lesson: Lesson) => `${SCHOOL}/${lesson.id}`
export const parseLesson = (id: string): Lesson | null => LESSONS.find((lesson) => lesson.id === id) ?? null

/** Separadas das chaves das salas e das partidas contra o computador. */
const CAPS = 'damas:escola:tampinhas'
const NOW = 'damas:escola:agora'

/** O prêmio de uma lição: pedra, ou dama para quem não usou dica. */
export type Prize = 'w' | 'W'
export type Prizes = Partial<Record<string, Prize>>

function parse(key: string): Record<string, unknown> | null {
  try {
    const saved: unknown = JSON.parse(read(key) ?? 'null')
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function savedPrizes(): Prizes {
  const saved = parse(CAPS) ?? {}
  return Object.fromEntries(
    LESSONS.flatMap(({ id }) => (saved[id] === 'w' || saved[id] === 'W' ? [[id, saved[id]]] : [])),
  )
}

/** Uma dama já ganha não volta a ser pedra. */
export function earn({ id }: Lesson, prize: Prize) {
  const prizes = savedPrizes()
  if (prizes[id] !== 'W') write(CAPS, JSON.stringify({ ...prizes, [id]: prize }))
}

/** Por lance: duas dicas em texto, uma que mostra a peça e uma que mostra as casas. */
export const HINTS = 4

/** A lição aberta por último, com os lances já feitos. */
export interface Study {
  moves: number[][]
  /** Muda a cada recomeço, para as pretas variarem a resposta. */
  round: number
  /** Dicas abertas para o lance atual. */
  hints: number
  /** Usou alguma dica nesta tentativa. */
  helped: boolean
}

export const freshStudy = (round = 1): Study => ({ moves: [], round, hints: 0, helped: false })

const whole = (value: unknown, least: number) => (Number.isSafeInteger(value) && (value as number) >= least ? (value as number) : least)

export const saveStudy = ({ id }: Lesson, study: Study) => write(NOW, JSON.stringify({ id, ...study }))

/** Onde a pessoa parou nesta lição. Uma lição terminada ou um registro estragado recomeça. */
export function openStudy(lesson: Lesson): Study {
  const saved = parse(NOW)
  if (saved?.id !== lesson.id) return freshStudy()
  const round = whole(saved.round, 1)
  const moves = Array.isArray(saved.moves) ? (saved.moves as number[][]) : []
  const attempt = follow(lesson, moves)
  if (!attempt) return freshStudy(round)
  if (attempt.status === 'certo') return freshStudy(round + 1)
  const hints = Math.min(HINTS, whole(saved.hints, 0))
  return { moves, round, hints, helped: saved.helped === true || hints > 0 }
}

/** Para onde vai o botão de continuar: a lição aberta, se falta terminar, ou a próxima sem prêmio. */
export function nextToStudy(prizes: Prizes): Lesson | null {
  const last = LESSONS.findIndex(({ id }) => id === parse(NOW)?.id)
  const from = Math.max(0, last)
  return [...LESSONS.slice(from), ...LESSONS.slice(0, from)].find(({ id }) => !prizes[id]) ?? null
}
