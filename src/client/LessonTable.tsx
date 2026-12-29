import { useCallback, useEffect, useState } from 'react'
import { Board } from './Board'
import { Cap } from './Cap'
import { isBlind, type Lesson, LESSONS } from './lessons'
import { Bar } from './MatchTable'
import { HINTS, lessonPath, savedPrizes, SCHOOL } from './school'
import { themeForLesson } from './training/themes'
import { trainingPath } from './training/TrainingPage'
import { useLesson } from './useLesson'

const BLOCKED = {
  'sua-vez': null,
  resposta: 'Agora é a vez das pretas.',
  errou: 'Toque em “Tentar de novo”.',
  certo: 'Você já concluiu esta lição.',
}

/** Uma lição: a tarefa em cima, o tabuleiro e, embaixo, o que o professor diz. */
export function LessonTable({ lesson, go, onRules }: { lesson: Lesson; go(path: string): void; onRules(): void }) {
  const { attempt, ply, layout, hints, pointed, ringed, helped, move, hint, retry, restart } = useLesson(lesson)
  const { board, turn, lastMove, step, status, miss } = attempt
  const [notice, setNotice] = useState<string | null>(null)
  const [trail, setTrail] = useState(0)
  const number = LESSONS.indexOf(lesson) + 1
  const next = LESSONS[number]
  const theme = themeForLesson(lesson.id)
  const left = lesson.within - step
  const prize = helped ? (savedPrizes()[lesson.id] ?? 'w') : 'W'

  useEffect(() => setNotice(null), [ply, layout, hints])
  useEffect(() => {
    document.title = `${lesson.title} · Escola de Damas`
    return () => {
      document.title = 'Damas'
    }
  }, [lesson])
  const onNotice = useCallback((text: string) => setNotice(text), [])
  // Um passo aceito tira da tela a explicação do toque recusado.
  const onTrail = useCallback((length: number) => {
    setTrail(length)
    if (length > 0) setNotice(null)
  }, [])

  const hintText = () => {
    if (hints <= 2) return lesson.hints[step]![hints - 1]!
    if (hints === 3) return pointed.length > 1 ? 'Qualquer peça com o anel serve.' : 'A peça com o anel é a que joga.'
    return ringed.length > 1
      ? 'Comece na peça com o anel e siga as casas com o anel, uma por vez.'
      : 'O próximo passo é este: da peça com o anel até a casa com o anel.'
  }
  const [tone, label, text] =
    status === 'certo'
      ? ['certo', 'Muito bem!', lesson.done]
      : status === 'errou'
        ? ['erro', 'Ainda não.', miss]
        : status === 'resposta'
          ? ['calma', 'Vez das pretas.', 'Veja o que elas jogam.']
          : notice
            ? ['erro', 'Não pode.', notice]
            : trail > 1
              ? ['calma', 'Continue.', 'Ainda há peça para levar neste lance.']
              : hints > 0
                ? ['dica', `Dica ${hints} de ${HINTS}.`, hintText()]
                : step > 0
                  ? ['calma', 'Bom lance!', `Você tem mais ${left === 1 ? '1 lance' : `${left} lances`}.`]
                  : ['calma', 'Para saber.', lesson.intro]

  const forward = next && (
    <button type="button" className={status === 'certo' ? 'button' : 'text-button'} onClick={() => go(lessonPath(next))}>
      {status === 'certo' ? 'Próxima lição' : 'Pular'}
    </button>
  )

  return (
    <main className="table lesson">
      <Bar back="Escola" href={SCHOOL} label={`Lição ${number} de ${LESSONS.length}`} onLeave={() => go(SCHOOL)} onRules={onRules} />

      <header className="task">
        <h1>{lesson.title}</h1>
        <p>{lesson.task}</p>
      </header>

      <Board
        room={{
          you: 'w',
          round: layout,
          ply,
          board,
          turn,
          lastMove,
          result: status === 'certo' ? { winner: 'w', reason: 'sem-lances' } : null,
        }}
        marks={{ pieces: pointed, squares: status === 'certo' ? [] : ringed, captures: !isBlind(lesson) }}
        blocked={BLOCKED[status]}
        onMove={move}
        onNotice={onNotice}
        onTrail={onTrail}
      />

      <section className="coach" data-tone={tone}>
        <p aria-live="polite">
          <strong>{label}</strong> {text}
        </p>
        {status === 'certo' && (
          <p className="prize">
            <Cap cell={prize} />
            <span>
              {!helped
                ? 'Sem dica: sua tampinha virou dama!'
                : prize === 'W'
                  ? 'Esta tampinha já é dama.'
                  : 'Mais uma tampinha! Sem dica, ela vira dama.'}
            </span>
          </p>
        )}
        <div className="buttons">
          {status === 'certo' ? (
            <>
              {forward ?? (
                <button type="button" className="button" onClick={() => go(SCHOOL)}>
                  Ver a Escola
                </button>
              )}
              {theme && (
                <button type="button" className="text-button" onClick={() => go(trainingPath(theme.id))}>
                  Praticar
                </button>
              )}
              <button type="button" className="text-button" onClick={restart}>
                Jogar de novo
              </button>
            </>
          ) : (
            <>
              {status === 'errou' ? (
                <button type="button" className="button" onClick={retry}>
                  Tentar de novo
                </button>
              ) : (
                <>
                  <button type="button" className="button ghost" disabled={status !== 'sua-vez' || hints === HINTS} onClick={hint}>
                    {hints === 0 ? 'Dica' : 'Outra dica'}
                  </button>
                  {(step > 0 || helped) && (
                    <button type="button" className="text-button" onClick={restart}>
                      Recomeçar
                    </button>
                  )}
                </>
              )}
              {forward}
            </>
          )}
        </div>
      </section>
    </main>
  )
}
