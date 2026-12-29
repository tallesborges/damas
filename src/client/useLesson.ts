import { useEffect, useState } from 'react'
import { answer, type Attempt, follow, goalSquares, goodMoves } from './judge'
import type { Lesson } from './lessons'
import { earn, freshStudy, HINTS, openStudy, saveStudy, type Study } from './school'

/** As pretas esperam a animação do lance e um instante a mais, para dar para acompanhar. */
const pace = ({ lastMove }: Attempt) => 700 + 210 * ((lastMove?.path.length ?? 1) - 1)

export function useLesson(lesson: Lesson) {
  const [study, setStudy] = useState(() => openStudy(lesson))
  /** Muda quando as peças voltam de uma vez, sem animação de lance. */
  const [layout, setLayout] = useState(1)
  const attempt = follow(lesson, study.moves)!
  const { status, step } = attempt

  const change = (next: Study) => {
    saveStudy(lesson, next)
    setStudy(next)
  }

  // Só abrir já conta como a lição atual, para o botão de continuar.
  const [opened] = useState(study)
  useEffect(() => saveStudy(lesson, opened), [lesson, opened])

  // A resposta das pretas não é gravada: ao reabrir, elas respondem de novo. Assim uma aba esquecida
  // não escreve por cima da lição aberta em outra.
  useEffect(() => {
    if (status !== 'resposta') return
    const now = follow(lesson, study.moves)!
    const timer = setTimeout(() => setStudy({ ...study, moves: [...study.moves, answer(lesson, now, study.round)] }), pace(now))
    return () => clearTimeout(timer)
  }, [lesson, study, status])

  const good = status === 'sua-vez' && study.hints > 2 ? goodMoves(lesson, attempt) : []

  return {
    attempt,
    ply: study.moves.length,
    layout,
    hints: study.hints,
    /** Casas das peças que a dica mostra. */
    pointed: (study.hints > 3 ? good.slice(0, 1) : good).map((move) => move.path[0]!),
    /** As casas do objetivo ou, na última dica, as do próximo lance. */
    ringed: study.hints > 3 && good[0] ? good[0].path.slice(1) : goalSquares(lesson),
    helped: study.helped,
    move(path: number[]) {
      const moves = [...study.moves, path]
      const next = follow(lesson, moves)
      if (!next || status !== 'sua-vez') return
      if (next.status === 'certo') earn(lesson, study.helped ? 'w' : 'W')
      // Num lance errado, as dicas abertas continuam valendo para a nova tentativa.
      change({ ...study, moves, hints: next.step > step ? 0 : study.hints })
    },
    hint() {
      const hints = Math.min(HINTS, study.hints + 1)
      // As dicas que mostram a peça e a casa partem do começo do lance: solta a captura pela metade.
      if (hints > 2) setLayout((n) => n + 1)
      change({ ...study, hints, helped: true })
    },
    /** Volta para antes do lance errado, sem perder os certos. */
    retry() {
      let moves = study.moves.slice(0, -1)
      while (follow(lesson, moves)?.miss) moves = moves.slice(0, -1)
      setLayout((n) => n + 1)
      change({ ...study, moves })
    },
    restart() {
      setLayout((n) => n + 1)
      change(freshStudy(study.round + 1))
    },
  }
}
