/** Escolhe o próximo exercício: fundamento, dificuldade, reforço depois do erro e distância do que já apareceu. */
import { decode, type Drill } from './drills'
import { change, dayOf, FORGET, KEEP_RECENT, levelOf, type Mode, MOST_AGAIN, type Progress, type Session, weightOf } from './progress'
import { pieceCount } from './solver'
import { type ThemeId, THEMES } from './themes'

export interface Bank {
  drills: Record<ThemeId, Drill[]>
  byId: Map<string, Drill>
}

export function openBank(raw: Record<ThemeId, string[]>): Bank {
  const byId = new Map<string, Drill>()
  const drills = {} as Bank['drills']
  for (const { id } of THEMES) {
    drills[id] = raw[id].flatMap((lines, i) => lines.split('\n').filter(Boolean).map((line) => decode(id, i + 1, line)))
    for (const drill of drills[id]) byId.set(drill.id, drill)
  }
  return { drills, byId }
}

/** Pedra que ainda não saiu da última linha: está em quase toda posição e não diz nada sobre ela. */
const atHome = (cell: string, sq: number) => (cell === 'w' && sq > 55) || (cell === 'b' && sq < 8)

/** Quanto das peças em jogo de uma posição está igual na outra. */
export function overlap(a: string, b: string): number {
  let [same, inA, inB] = [0, 0, 0]
  for (let sq = 0; sq < 64; sq++) {
    const [x, y] = [a[sq]!, b[sq]!]
    const [here, there] = [x !== '.' && !atHome(x, sq), y !== '.' && !atHome(y, sq)]
    if (here) inA++
    if (there) inB++
    if (here && x === y) same++
  }
  return same / Math.max(1, inA, inB)
}

/** Uma data no futuro só aparece quando o relógio do aparelho mudou. */
const isFresh = (progress: Progress, id: string, today: number) => {
  const day = progress.seen[id]
  return day === undefined || Math.abs(today - day) >= FORGET
}

interface Wish {
  theme: ThemeId
  level: number
  mixed: boolean
  /** Para o reforço: uma posição parecida com esta. */
  like?: Drill
}

/** Uma posição nova, na dificuldade pedida ou na mais próxima, com desenho diferente das últimas. */
export function draw(bank: Bank, progress: Progress, { theme, level, mixed, like }: Wish, now: number, random: () => number): Drill {
  const today = dayOf(now)
  const recent = progress.recent.flatMap((id) => bank.byId.get(id) ?? [])
  const all = bank.drills[theme].filter((drill) => (!mixed || drill.mixed) && !progress.recent.includes(drill.id))
  const unseen = all.filter(({ id }) => isFresh(progress, id, today))
  const distance = (drill: Drill) => Math.abs(drill.level - level) + (drill.level < level ? 0.5 : 0)
  // Banco todo visto há pouco: volta a que apareceu há mais tempo.
  const oldest = Math.min(...all.map(({ id }) => progress.seen[id] ?? 0))
  let pool = unseen.length > 0 ? unseen : all.filter(({ id }) => (progress.seen[id] ?? 0) <= oldest + 1)
  const near = Math.min(...pool.map(distance))
  pool = pool.filter((drill) => distance(drill) === near)

  const strange = (drill: Drill) => {
    let cost = 0
    if (recent.some((r) => r.motif === drill.motif)) cost += 2
    if (recent.some((r) => overlap(r.board, drill.board) > 0.5)) cost += 2
    if (like) cost += (like.kind === drill.kind ? 0 : 3) + (like.within === drill.within ? 0 : 1) + (Math.abs(pieceCount(like.board) - pieceCount(drill.board)) > 5 ? 1 : 0)
    return cost
  }
  const costs = pool.map(strange)
  const best = pool.filter((_, i) => costs[i] === Math.min(...costs))
  return best[Math.floor(random() * best.length)]!
}

/**
 * No misto, quem decide o fundamento é o peso de cada um. O mesmo não vem três vezes seguidas, e o que
 * espera reforço não vem antes dele.
 */
export function drawTheme(bank: Bank, progress: Progress, now: number, random: () => number, waiting: ThemeId[] = []): ThemeId {
  const last = progress.recent.slice(-2).map((id) => bank.byId.get(id)?.theme)
  const weights = THEMES.map(({ id }) => {
    if (waiting.includes(id)) return 0
    const weight = weightOf(progress.tracks[id], now)
    if (last[1] !== id) return weight
    return last[0] === id ? 0 : weight * 0.4
  })
  let point = random() * weights.reduce((sum, w) => sum + w, 0)
  return THEMES[Math.max(0, weights.findIndex((w) => (point -= w) < 0))]!.id
}

/** Abre o próximo exercício do treino e o grava como o exercício aberto. */
export function openNext(bank: Bank, mode: Mode, now: number, random = Math.random): Progress {
  return change((progress) => {
    const mixed = mode === 'misto'
    const done = progress.sessions[mode]
    const again = (progress.again[mode] ?? []).map(({ id, wait }) => ({ id, wait: wait - 1 }))
    if (done && (done.missed || done.helped >= 3) && again.length < MOST_AGAIN) {
      // No misto, o reforço espera uma ou duas posições: logo em seguida, ele entregaria o padrão.
      again.push({ id: done.id, wait: mixed ? 1 + Math.floor(random() * 2) : 0 })
    }
    const themeAt = (id: string) => bank.byId.get(id)?.theme
    const last = mixed ? themeAt(progress.recent.at(-1) ?? '') : undefined
    const at = again.findIndex(({ id, wait }) => wait <= 0 && themeAt(id) && themeAt(id) !== last)
    const like = at >= 0 ? bank.byId.get(again.splice(at, 1)[0]!.id) : undefined
    const waiting = again.flatMap(({ id }) => themeAt(id) ?? [])
    const theme = like?.theme ?? (mixed ? drawTheme(bank, progress, now, random, waiting) : mode)
    const level = levelOf(progress.tracks[theme])
    const drill = draw(bank, progress, { theme, level: like ? Math.min(like.level, level) : level, mixed, like }, now, random)
    const today = dayOf(now)
    progress.again[mode] = again
    progress.sessions[mode] = {
      id: drill.id,
      moves: [],
      round: (done?.round ?? 0) + 1,
      version: 0,
      hints: 0,
      helped: 0,
      missed: false,
      late: false,
      scored: false,
      fresh: isFresh(progress, drill.id, today),
      ms: 0,
    } satisfies Session
    progress.seen[drill.id] = today
    progress.recent = [...progress.recent, drill.id].slice(-KEEP_RECENT)
  })
}

