/** O progresso do treino: domínio por fundamento, revisão com data, posições já vistas e o exercício aberto. */
import { read, write } from '../storage'
import { type Drill, TOP_LEVEL } from './drills'
import { HINTS } from './coach'
import { THEMES, type ThemeId } from './themes'
import { type Cause, CAUSES } from './trainer'

/** Separada das chaves da Escola, das salas e das partidas contra o computador. */
const KEY = 'damas:treino'

/** Um fundamento, ou o misto. Cada treino guarda o seu exercício aberto. */
export type Mode = ThemeId | 'misto'
export const MODES: Mode[] = ['misto', ...THEMES.map((theme) => theme.id)]

/** Uma posição que contou para o domínio. */
export interface Result {
  id: string
  level: number
  /** Resolveu sem errar antes. */
  first: boolean
  /** Maior dica aberta, de 0 a 4. */
  hint: number
  /** Tempo de raciocínio, em segundos, e se reconheceu dentro do ritmo, sem desvio. */
  seconds: number
  quick: boolean
  at: number
  cause?: Cause
}

export interface Track {
  /** De 0 a 5. A parte inteira é o nível de domínio. */
  mastery: number
  /** Os últimos resultados, do mais antigo para o mais novo. */
  results: Result[]
  /** Revisão: dia em que volta, dias de espera e acertos já feitos nela. */
  due: number | null
  gap: number
  passed: number
}

export interface Session {
  id: string
  moves: number[][]
  /** Muda a cada exercício, para as pretas variarem a resposta. */
  round: number
  /** Muda a cada gravação: mostra quando outra aba seguiu com o mesmo exercício. */
  version: number
  /** Dicas abertas para o lance atual e a maior já aberta. */
  hints: number
  helped: number
  missed: boolean
  /** Jogou um lance que também chegava lá, mas fora do prazo. */
  late: boolean
  /** Já entrou na conta do domínio. */
  scored: boolean
  /** Posição que a pessoa não via há muito tempo. */
  fresh: boolean
  ms: number
}

export interface Progress {
  tracks: Record<ThemeId, Track>
  /** Dia em que cada posição apareceu por último. */
  seen: Record<string, number>
  /** As últimas posições, em todos os treinos, para não repetir desenho parecido. */
  recent: string[]
  sessions: Partial<Record<Mode, Session>>
  /** Reforços marcados: posição de origem e quantas faltam até cada um. */
  again: Partial<Record<Mode, { id: string; wait: number }[]>>
  today: { day: number; done: number; first: number }
}

/** Nomes dos níveis de domínio, de 0 a 5. */
export const RANKS = ['Por descobrir', 'Aquecendo', 'Pegando o jeito', 'Firme', 'Afiado', 'Automático']
/** Daqui para cima, o fundamento está dominado e volta por revisão. */
export const SOLID = 3
/** Dias de espera entre revisões. */
export const GAPS = [3, 7, 14, 30]
/** Dias até uma posição já vista voltar a contar. */
export const FORGET = 30
/** Antes disto não dá para ter lido o tabuleiro. */
export const RUSH = 1500
export const MOST_AGAIN = 4
const KEEP_RESULTS = 24
export const KEEP_RECENT = 12

/** Dias corridos no calendário da pessoa. */
export function dayOf(at: number): number {
  const date = new Date(at)
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000)
}

const freshTrack = (): Track => ({ mastery: 0, results: [], due: null, gap: 0, passed: 0 })

const freshProgress = (): Progress => ({
  tracks: Object.fromEntries(THEMES.map(({ id }) => [id, freshTrack()])) as Record<ThemeId, Track>,
  seen: {},
  recent: [],
  sessions: {},
  again: {},
  today: { day: 0, done: 0, first: 0 },
})

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const number = (value: unknown, least: number, most: number, otherwise: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : otherwise
const whole = (value: unknown, least: number, most: number, otherwise: number) => Math.round(number(value, least, most, otherwise))
const FAR = 1e15

function readResult(value: unknown): Result[] {
  if (!isObject(value) || typeof value.id !== 'string') return []
  return [
    {
      id: value.id,
      level: whole(value.level, 1, TOP_LEVEL, 1),
      first: value.first === true,
      hint: whole(value.hint, 0, HINTS, HINTS),
      seconds: number(value.seconds, 0, 86_400, 0),
      quick: value.quick === true,
      at: number(value.at, 0, FAR, 0),
      ...(CAUSES.includes(value.cause as Cause) && { cause: value.cause as Cause }),
    },
  ]
}

function readTrack(value: unknown): Track {
  if (!isObject(value)) return freshTrack()
  const mastery = number(value.mastery, 0, TOP_LEVEL, 0)
  return {
    mastery,
    results: (Array.isArray(value.results) ? value.results : []).flatMap(readResult).slice(-KEEP_RESULTS),
    due: typeof value.due === 'number' && mastery >= SOLID ? whole(value.due, 0, 1e6, 0) : null,
    gap: whole(value.gap, 0, GAPS.at(-1)!, 0),
    passed: whole(value.passed, 0, 9, 0),
  }
}

function readSession(value: unknown): Session | null {
  if (!isObject(value) || typeof value.id !== 'string') return null
  const helped = whole(value.helped, 0, HINTS, 0)
  const hints = whole(value.hints, 0, HINTS, 0)
  return {
    id: value.id,
    moves: Array.isArray(value.moves) ? (value.moves as number[][]) : [],
    round: whole(value.round, 1, FAR, 1),
    version: whole(value.version, 0, FAR, 0),
    hints,
    helped: Math.max(helped, hints),
    missed: value.missed === true,
    late: value.late === true,
    scored: value.scored === true,
    fresh: value.fresh === true,
    ms: number(value.ms, 0, FAR, 0),
  }
}

/** Só quando o navegador não guarda nada: o treino segue enquanto a página está aberta. */
let unsaved: string | null = null

function save(progress: Progress) {
  const text = JSON.stringify(progress)
  write(KEY, text)
  unsaved = read(KEY) === text ? null : text
}

/** Um campo estragado volta ao começo sem levar os outros junto. */
export function loadProgress(): Progress {
  let saved: unknown
  try {
    saved = JSON.parse(unsaved ?? read(KEY) ?? 'null')
  } catch {
    saved = null
  }
  const progress = freshProgress()
  if (!isObject(saved)) return progress
  const part = (name: string) => (isObject(saved[name]) ? saved[name] : {})
  const { tracks, seen, sessions, again, today } = Object.fromEntries(
    ['tracks', 'seen', 'sessions', 'again', 'today'].map((name) => [name, part(name)]),
  ) as Record<string, Record<string, unknown>>
  for (const { id } of THEMES) progress.tracks[id] = readTrack(tracks![id])
  for (const [id, day] of Object.entries(seen!)) if (Number.isSafeInteger(day)) progress.seen[id] = day as number
  if (Array.isArray(saved.recent)) progress.recent = saved.recent.filter((id) => typeof id === 'string').slice(-KEEP_RECENT)
  for (const mode of MODES) {
    const session = readSession(sessions![mode])
    if (session) progress.sessions[mode] = session
    const marked = again![mode]
    if (Array.isArray(marked)) {
      progress.again[mode] = marked
        .flatMap((next) => (isObject(next) && typeof next.id === 'string' ? [{ id: next.id, wait: whole(next.wait, 0, 9, 0) }] : []))
        .slice(0, MOST_AGAIN)
    }
  }
  progress.today = { day: whole(today!.day, 0, 1e6, 0), done: whole(today!.done, 0, FAR, 0), first: whole(today!.first, 0, FAR, 0) }
  return progress
}

/** Lê de novo antes de mudar: outra aba pode ter gravado no meio tempo. */
export function change(edit: (progress: Progress) => void): Progress {
  const progress = loadProgress()
  edit(progress)
  save(progress)
  return progress
}

/** A dificuldade do próximo exercício. */
export const levelOf = ({ mastery }: Track) => Math.min(TOP_LEVEL, Math.floor(mastery + 1e-9) + 1)
export const rankOf = ({ mastery }: Pick<Track, 'mastery'>) => Math.floor(mastery + 1e-9)

/** Tempo de raciocínio, em segundos, até onde o acerto conta como reconhecido, e não calculado. */
export const paceOf = (level: number, within: number) => 12 + 7 * level + 6 * within

/** Um acerto de primeira, sem dica e dentro do ritmo. */
const easy = (result: Result) => result.first && result.hint === 0 && result.quick

/** Quanto o domínio anda com um resultado. `streak`: acertos fáceis seguidos antes deste. */
export function step(result: Result, streak: number): number {
  if (!result.first) return -0.4
  if (result.hint >= 3) return -0.1
  if (result.hint > 0) return 0
  if (!easy(result)) return 0.15
  return streak > 0 ? 0.34 : 0.25
}

export interface Outcome {
  counted: boolean
  /** Por que não contou. */
  why: 'vista' | 'chute' | null
  before: number
  after: number
}

function schedule(track: Track, clean: boolean, today: number) {
  if (track.mastery < SOLID) return Object.assign(track, { due: null, gap: 0, passed: 0 })
  const wait = (gap: number) => Object.assign(track, { due: today + gap, gap, passed: 0 })
  if (track.due === null) return wait(GAPS[0]!)
  if (!clean) return wait(1)
  if (today < track.due && track.due - today <= track.gap) return
  // Uma revisão são dois acertos: um só pode ser sorte.
  if (++track.passed >= 2) wait(GAPS.find((gap) => gap > track.gap) ?? GAPS.at(-1)!)
}

/** O fim de uma tentativa: resolveu, ou errou e por quê. */
export interface End {
  drill: Drill
  within: number
  solved: boolean
  cause?: Cause
}

/**
 * Grava a tentativa e, uma vez só por exercício, o resultado: no primeiro erro ou no acerto. Posição já
 * vista e acerto mais rápido que a leitura do tabuleiro não mudam o domínio.
 *
 * Se outra aba já seguiu com este exercício ou abriu o próximo, esta tentativa é descartada, e quem chama
 * continua da sessão que voltar.
 */
export function record(mode: Mode, session: Session, now: number, end?: End): { progress: Progress; outcome: Outcome | null } {
  let outcome: Outcome | null = null
  const progress = change((progress) => {
    const saved = progress.sessions[mode]
    const same = saved?.id === session.id && saved.round === session.round
    if (saved && (saved.round > session.round || (same && saved.version > session.version))) return
    const next: Session = { ...session, version: session.version + 1, ms: Math.max(session.ms, same ? saved.ms : 0) }
    progress.sessions[mode] = next
    if (end && !next.scored) outcome = score(progress, next, now, end)
  })
  return { progress, outcome }
}

function score(progress: Progress, session: Session, now: number, { drill, within, solved, cause }: End): Outcome {
  session.scored = true
  session.missed ||= !solved
  const track = progress.tracks[drill.theme]
  const before = track.mastery
  const day = dayOf(now)
  const repeated = track.results.some((past) => past.id === drill.id && Math.abs(day - dayOf(past.at)) < FORGET)
  const why = !session.fresh || repeated ? 'vista' : solved && session.helped === 0 && session.ms < RUSH ? 'chute' : null
  if (progress.today.day !== day) progress.today = { day, done: 0, first: 0 }
  progress.today.done++
  if (solved && session.helped === 0) progress.today.first++
  if (!why) {
    const seconds = Math.round(session.ms / 100) / 10
    const quick = seconds <= paceOf(drill.level, within) && !session.late
    const result: Result = { id: drill.id, level: drill.level, first: solved, hint: session.helped, seconds, quick, at: now, ...(cause && { cause }) }
    const streak = track.results.length - 1 - track.results.findLastIndex((past) => !easy(past))
    track.mastery = Math.min(TOP_LEVEL, Math.max(0, Math.round((track.mastery + step(result, streak)) * 100) / 100))
    track.results = [...track.results, result].slice(-KEEP_RESULTS)
    schedule(track, solved && session.helped === 0, day)
  }
  return { counted: why === null, why, before, after: track.mastery }
}

/** Uma espera maior que a marcada só aparece quando o relógio do aparelho mudou: a revisão vale hoje. */
export const isDue = ({ due, gap }: Track, now: number) => due !== null && (dayOf(now) >= due || due - dayOf(now) > gap)

/** O peso de um fundamento no misto: os que falham voltam mais, os dominados esperam a revisão. */
export function weightOf(track: Track, now: number): number {
  if (isDue(track, now)) return 6
  if (track.mastery >= SOLID) return 0.25
  const last = track.results.slice(-6)
  if (last.length === 0) return 1.5
  const trouble = last.filter((r) => !r.first || r.hint >= 3).length / last.length
  return 1 + 2.5 * trouble + (SOLID - track.mastery) / 3
}
