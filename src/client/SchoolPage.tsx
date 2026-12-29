import { useCallback, useState } from 'react'
import { Cap } from './Cap'
import { CHAPTERS, type Lesson, LESSONS } from './lessons'
import { Bar } from './MatchTable'
import { useReturn } from './offline'
import { OfflineNote } from './OfflineNote'
import { lessonPath, nextToStudy, type Prize, savedPrizes, SCHOOL } from './school'
import { TrainingLink } from './training/TrainingPage'

type Go = (path: string) => void

function Tile({ lesson, prize, go }: { lesson: Lesson; prize: Prize | undefined; go: Go }) {
  const number = LESSONS.indexOf(lesson) + 1
  const state = prize ? `, concluída${prize === 'W' ? ' sem dica' : ''}` : ''
  return (
    <li>
      <a
        href={lessonPath(lesson)}
        aria-label={`Lição ${number}: ${lesson.title}${state}`}
        onClick={(event) => {
          event.preventDefault()
          go(lessonPath(lesson))
        }}
      >
        <span className="slot">{prize ? <Cap cell={prize} /> : number}</span>
        <strong>{lesson.title}</strong>
      </a>
    </li>
  )
}

/** Todas as lições, abertas desde o começo. Cada capítulo é um pedaço de tabuleiro que se enche de tampinhas. */
export function SchoolPage({ go, onRules }: { go: Go; onRules(): void }) {
  const [prizes, setPrizes] = useState(savedPrizes)
  // Outra aba pode ter seguido com as lições.
  useReturn(useCallback(() => setPrizes(savedPrizes()), []))
  const next = nextToStudy(prizes)
  const won = Object.keys(prizes).length
  const kings = Object.values(prizes).filter((prize) => prize === 'W').length

  return (
    <main className="school">
      <Bar back="Início" onLeave={() => go('/')} onRules={onRules} />
      <header>
        <h1>
          Escola <span>de Damas</span>
        </h1>
        <p>Aprenda jogando. Comece por qualquer lição: cada uma vale uma tampinha, e sem usar dica ela vira dama.</p>
        <p className="tally">
          <Cap cell="w" /> {won} de {LESSONS.length}
          <Cap cell="W" /> {kings} sem dica
        </p>
        <button type="button" className="button" onClick={() => go(next ? lessonPath(next) : '/')}>
          {!next ? 'Escola completa! Jogar agora' : `${won > 0 ? 'Continuar' : 'Começar'}: ${next.title}`}
        </button>
        <TrainingLink go={go} />
        <OfflineNote more="O progresso fica neste aparelho." />
      </header>
      <div className="chapters">
        {CHAPTERS.map(({ title, lessons }, i) => (
          <section key={title}>
            <h2>
              {i + 1}. {title}
            </h2>
            <ul>
              {lessons.map((lesson) => (
                <Tile key={lesson.id} lesson={lesson} prize={prizes[lesson.id]} go={go} />
              ))}
              {Array.from({ length: (3 - (lessons.length % 3)) % 3 }, (_, n) => (
                <li key={n} aria-hidden="true" />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  )
}

/** A porta da Escola na página inicial. */
export function SchoolLink({ go }: { go: Go }) {
  const won = Object.keys(savedPrizes()).length
  return (
    <a
      className="school-link"
      href={SCHOOL}
      onClick={(event) => {
        event.preventDefault()
        go(SCHOOL)
      }}
    >
      <Cap cell="W" />
      <span className="about">
        <strong>Escola de Damas</strong>
        <span>{won > 0 ? `${won} de ${LESSONS.length} lições` : 'Aprenda jogando'}</span>
      </span>
      <span className="enter">{won > 0 ? 'Continuar' : 'Aprender'}</span>
    </a>
  )
}
