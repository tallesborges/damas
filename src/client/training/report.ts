/** O que a página do treino conta sobre cada fundamento: medidas, tendência e o que praticar agora. */
import { ADVICE } from './coach'
import { dayOf, isDue, levelOf, paceOf, type Result, SOLID, type Track } from './progress'
import type { Cause } from './trainer'

const RECENT = 10
const DAY = 86_400_000

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)] ?? 0
const firsts = (results: Result[]) => results.filter((r) => r.first).length

export interface Report {
  /** Quantos resultados entram nas medidas. */
  total: number
  first: number
  hinted: number
  /** Mediana do tempo de raciocínio, em segundos, e quantos ficaram no ritmo. */
  seconds: number
  quick: number
  /** O que melhorou, quando dá para comparar. */
  better: string | null
  /** `null` antes do primeiro resultado. */
  advice: string | null
}

function commonest(results: Result[]): Cause | null {
  const count = new Map<Cause, number>()
  for (const { cause } of results) if (cause) count.set(cause, (count.get(cause) ?? 0) + 1)
  const [cause, times] = [...count].sort((a, b) => b[1] - a[1])[0] ?? []
  return times && times >= 2 ? cause! : null
}

const share = (results: Result[], pick: (result: Result) => boolean) => results.filter(pick).length / results.length

function improvement(results: Result[]): string | null {
  if (results.length < 8) return null
  const half = Math.floor(results.length / 2)
  const [old, late] = [results.slice(-2 * half, -half), results.slice(-half)]
  if (firsts(late) >= firsts(old) + 2) return `De primeira: de ${firsts(old)} para ${firsts(late)} em ${half}.`
  const hinted = [old, late].map((part) => part.filter((r) => r.hint > 0).length)
  if (hinted[0]! >= hinted[1]! + 2) return `Dicas: de ${hinted[0]} para ${hinted[1]} em ${half}.`
  const [before, after] = [old, late].map((part) => middle(part.map((r) => r.seconds)))
  if (firsts(late) >= firsts(old) && after! <= before! * 0.75 && share(late, (r) => r.first) >= 0.6) {
    return `Raciocínio: de ${Math.round(before!)} s para ${Math.round(after!)} s.`
  }
  return null
}

export function reportOf(track: Track, now: number): Report {
  const last = track.results.slice(-RECENT)
  const total = last.length
  const measures = {
    total,
    first: firsts(last),
    hinted: last.filter((r) => r.hint > 0).length,
    seconds: middle(last.map((r) => r.seconds)),
    quick: last.filter((r) => r.quick).length,
    better: improvement(track.results),
  }
  const say = (advice: string): Report => ({ ...measures, advice })
  if (total === 0) return { ...measures, advice: null }
  if (isDue(track, now)) return say('Hora de rever: dois acertos de primeira confirmam o domínio.')
  if (total < 3) return say('Faça mais algumas posições para medir.')
  const cause = commonest(last)
  if (measures.first / total < 0.7) return say(cause ? ADVICE[cause] : 'Falta acertar de primeira. Antes de soltar a peça, imagine a resposta das pretas.')
  if (measures.hinted / total > 0.3) return say('Você acerta com ajuda. Tente achar a ideia antes de abrir a dica.')
  if (measures.quick / total < 0.6) return say(`Você acha, mas pensa bastante. Continue até reconhecer em menos de ${paceOf(levelOf(track), 2)} s.`)
  if (track.mastery >= SOLID && track.due !== null) return say(`Dominado. Volta no misto ${when(track.due, now)}.`)
  return say('Indo bem: as posições vão ficar mais difíceis.')
}

/** “amanhã” ou “em 3 dias, 31/12”. */
export function when(due: number, now: number): string {
  const days = due - dayOf(now)
  if (days <= 0) return 'hoje'
  if (days === 1) return 'amanhã'
  const date = new Date(due * DAY)
  return `em ${days} dias, ${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

