import { useCallback, useEffect, useState } from 'react'
import type { Level } from '../offline/bot'
import type { Question } from '../offline/thinker'
import { useReturn } from './offline'
import { advance, type Match, nextMatch, openMatch, resign, sameMatch, savedMatch, saveMatch } from './solo'

/** O computador espera a animação do lance anterior e um instante a mais, para dar para acompanhar. */
const pace = (match: Match) => 450 + 210 * ((match.game.lastMove?.path.length ?? 1) - 1)
const TOO_LONG = 12_000

export function useSolo(level: Level) {
  const [match, setMatch] = useState(() => openMatch(level))
  /** O arquivo que pensa não carregou. */
  const [stuck, setStuck] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const change = useCallback(
    (next: Match | null) => {
      if (!next) return
      saveMatch(level, next)
      setMatch(next)
    },
    [level],
  )

  // Outra aba pode ter seguido com a mesma partida enquanto esta estava escondida.
  useReturn(
    useCallback(() => {
      const saved = savedMatch(level)
      if (saved) setMatch((now) => (sameMatch(now, saved) ? now : saved))
    }, [level]),
  )

  const thinking = !match.game.result && match.game.turn !== match.you
  useEffect(() => {
    if (!thinking || stuck) return
    const started = performance.now()
    // O celular pode matar o worker enquanto a página dorme. Nesse caso, basta perguntar de novo.
    let timer = window.setTimeout(() => setAttempt((n) => n + 1), TOO_LONG)
    const worker = new Worker(new URL('../offline/thinker.ts', import.meta.url), { type: 'module' })
    worker.onerror = () => setStuck(true)
    worker.onmessage = ({ data: path }: MessageEvent<number[]>) => {
      clearTimeout(timer)
      timer = window.setTimeout(() => change(advance(match, path)), Math.max(0, pace(match) - (performance.now() - started)))
    }
    worker.postMessage({ game: match.game, level } satisfies Question)
    return () => {
      clearTimeout(timer)
      worker.terminate()
    }
  }, [match, level, thinking, stuck, attempt, change])

  return {
    match,
    thinking,
    stuck,
    move: (path: number[]) => change(advance(match, path)),
    resign: () => change(resign(match)),
    again: () => change(nextMatch(match)),
    retry: () => setStuck(false),
  }
}
