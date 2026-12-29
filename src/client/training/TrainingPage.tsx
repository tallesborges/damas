import { type CSSProperties, useCallback, useEffect, useState } from 'react'
import { Cap } from '../Cap'
import { Bar } from '../MatchTable'
import { useReturn } from '../offline'
import { OfflineNote } from '../OfflineNote'
import { SCHOOL } from '../school'
import { TOP_LEVEL } from './drills'
import { FORGET, dayOf, isDue, loadProgress, type Mode, type Progress, rankOf, RANKS, SOLID, type Track } from './progress'
import { reportOf } from './report'
import { type Theme, THEMES } from './themes'
import { loadBank } from './useBank'

type Go = (path: string) => void

export const TRAINING = '/treino'
export const trainingPath = (mode: Mode) => `${TRAINING}/${mode}`

const link = (go: Go, path: string) => ({
  href: path,
  onClick: (event: { preventDefault(): void }) => {
    event.preventDefault()
    go(path)
  },
})

/** O domínio como uma fileira de cinco casas: cada nível põe uma tampinha, e o último põe a dama. */
export function Mastery({ track }: { track: Pick<Track, 'mastery'> }) {
  const rank = rankOf(track)
  return (
    <span className="mastery" role="img" aria-label={`Domínio ${rank} de ${TOP_LEVEL}: ${RANKS[rank]}`}>
      {Array.from({ length: TOP_LEVEL }, (_, i) => (
        <span key={i} data-next={i === rank || undefined} style={{ '--part': i === rank ? track.mastery - rank : 0 } as CSSProperties}>
          {i < rank && <Cap cell={i === TOP_LEVEL - 1 ? 'W' : 'w'} />}
        </span>
      ))}
    </span>
  )
}

function Row({ theme, track, now, go }: { theme: Theme; track: Track; now: number; go: Go }) {
  const { total, first, hinted, seconds, better, advice } = reportOf(track, now)
  return (
    <li data-due={isDue(track, now) || undefined}>
      <a {...link(go, trainingPath(theme.id))}>
        <strong>{theme.name}</strong>
        <span>{theme.about}</span>
        <Mastery track={track} />
        <span className="rank">{RANKS[rankOf(track)]}</span>
        <span className="enter">Treinar</span>
      </a>
      {advice && <p className="advice">{advice}</p>}
      {total > 0 && (
        <dl>
          <div>
            <dt>de primeira</dt>
            <dd>
              {first} de {total}
            </dd>
          </div>
          <div>
            <dt>raciocínio</dt>
            <dd>{Math.round(seconds)} s</dd>
          </div>
          <div>
            <dt>com dica</dt>
            <dd>
              {hinted} de {total}
            </dd>
          </div>
        </dl>
      )}
      {better && <p className="better">{better}</p>}
    </li>
  )
}

/** O Centro de Treinamento: o misto em destaque e os seis fundamentos, com o que melhorou e o que falta. */
export function TrainingPage({ go, onRules }: { go: Go; onRules(): void }) {
  const [{ tracks, today }, setProgress] = useState<Progress>(loadProgress)
  // Outra aba pode ter treinado.
  useReturn(useCallback(() => setProgress(loadProgress()), []))
  useEffect(() => {
    // Já deixa as posições carregando. Se falhar, a tela do exercício avisa.
    loadBank().catch(() => {})
    document.title = 'Centro de Treinamento · Damas'
    return () => {
      document.title = 'Damas'
    }
  }, [])
  const now = Date.now()
  const due = THEMES.filter(({ id }) => isDue(tracks[id], now)).length
  const done = today.day === dayOf(now) ? today : null

  return (
    <main className="school training">
      <Bar back="Início" onLeave={() => go('/')} onRules={onRules} />
      <header>
        <h1>
          Centro de <span>Treinamento</span>
        </h1>
        <p>Repita a mesma ideia em posições novas, até reconhecer de olho. A dificuldade acompanha você.</p>
        <a className="mixed" {...link(go, trainingPath('misto'))}>
          <strong>Treino misto</strong>
          <span>
            {due > 0
              ? `${due === 1 ? '1 fundamento' : `${due} fundamentos`} para rever hoje.`
              : 'Como no coletivo: ninguém diz qual é a jogada.'}
          </span>
          <span className="enter">Jogar</span>
        </a>
        {done && (
          <p className="tally">
            Hoje: {done.done === 1 ? '1 posição' : `${done.done} posições`}, {done.first} de primeira.
          </p>
        )}
      </header>
      <section className="fundamentals">
        <h2>Fundamentos</h2>
        <ul>
          {THEMES.map((theme) => (
            <Row key={theme.id} theme={theme} track={tracks[theme.id]} now={now} go={go} />
          ))}
        </ul>
        <details>
          <summary>Como o treino mede você</summary>
          <p>
            O domínio sobe quando você acerta de primeira, sem dica. Sobe mais quando reconhece rápido. Dica de texto não
            muda nada. Ver a peça ou errar faz descer um pouco.
          </p>
          <p>
            O tempo conta só enquanto você pensa. Para na vez das pretas, com a página escondida e depois de 1 minuto sem
            toque. Não há prazo.
          </p>
          <p>
            Posição que você já viu nos últimos {FORGET} dias não conta. Acerto mais rápido que a leitura do tabuleiro
            também não.
          </p>
          <p>
            A partir de “{RANKS[SOLID]}”, o fundamento descansa e volta no misto em 3 dias. Se você acerta, a espera
            cresce para 7, 14 e 30 dias. Se erra, ele volta no dia seguinte.
          </p>
        </details>
        <p>
          Quer ver a ideia antes de praticar? <a {...link(go, SCHOOL)}>Vá para a Escola de Damas</a>.
        </p>
        <OfflineNote more="O progresso fica neste aparelho." />
      </section>
    </main>
  )
}

/** A porta do treino, na página inicial e na Escola. */
export function TrainingLink({ go }: { go: Go }) {
  const { tracks } = loadProgress()
  const now = Date.now()
  const started = THEMES.some(({ id }) => tracks[id].results.length > 0)
  const due = THEMES.some(({ id }) => isDue(tracks[id], now))
  return (
    <a className="school-link training-link" {...link(go, TRAINING)}>
      <Cap cell="B" />
      <span className="about">
        <strong>Centro de Treinamento</strong>
        <span>{due ? 'Hora de rever' : 'Até virar automático'}</span>
      </span>
      <span className="enter">{started ? 'Continuar' : 'Treinar'}</span>
    </a>
  )
}
