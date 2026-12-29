import { useCallback, useEffect, useRef, useState } from 'react'
import { Board } from '../Board'
import { Bar } from '../MatchTable'
import { lessonPath, parseLesson } from '../school'
import { goalOf, HINTS, hintText, lateText, missText, praise } from './coach'
import { TOP_LEVEL } from './drills'
import type { Bank } from './pick'
import { loadProgress, type Mode, paceOf, rankOf, RANKS } from './progress'
import { CENTRE } from './solver'
import { themeOf } from './themes'
import { tell } from './trainer'
import { Mastery, TRAINING } from './TrainingPage'
import { useBank } from './useBank'
import { useDrill } from './useDrill'

interface Props {
  mode: Mode
  /** Uma janela por cima do tabuleiro para o relógio. */
  paused: boolean
  go(path: string): void
  onRules(): void
}

const labelOf = (mode: Mode) => (mode === 'misto' ? 'Treino misto' : themeOf(mode).name)

export function DrillPage(props: Props) {
  const bank = useBank()
  const { mode, go, onRules } = props
  if (typeof bank !== 'string') return <DrillTable {...props} bank={bank} />
  return (
    <main className="table lesson" aria-busy={bank === 'carregando'}>
      <Bar back="Treino" href={TRAINING} label={labelOf(mode)} onLeave={() => go(TRAINING)} onRules={onRules} />
      {bank === 'falhou' && (
        <header className="task">
          <h1>As posições não carregaram</h1>
          <p>Confira a internet e tente de novo. Seu progresso está guardado.</p>
          <button type="button" className="button" onClick={() => location.reload()}>
            Tentar de novo
          </button>
        </header>
      )}
      <div className="board loading" />
    </main>
  )
}

const BLOCKED = {
  'sua-vez': null,
  resposta: 'Agora é a vez das pretas.',
  errou: 'Toque em “Tentar de novo”.',
  lento: 'Toque em “Tentar de novo”.',
  certo: 'Você já resolveu esta posição.',
}

/** Um exercício: o objetivo em cima, o tabuleiro e, embaixo, o que o treinador diz. */
function DrillTable({ bank, mode, paused, go, onRules }: Props & { bank: Bank }) {
  const { drill, task, trainer, attempt, session, outcome, layout, scene, pointed, ringed, move, hint, retry, next } = useDrill(bank, mode, paused)
  const { status, step, miss, turn } = attempt
  const { hints, missed } = session
  const [notice, setNotice] = useState<string | null>(null)
  const [trail, setTrail] = useState(0)
  const title = useRef<HTMLHeadingElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const mixed = mode === 'misto'
  const goal = goalOf(task)
  const left = task.within - step
  const over = status === 'certo'

  useEffect(() => setNotice(null), [scene.ply, layout, hints])
  useEffect(() => {
    document.title = `${labelOf(mode)} · Centro de Treinamento`
    return () => {
      document.title = 'Damas'
    }
  }, [mode])
  // Quem joga pelo teclado não precisa atravessar o tabuleiro: o foco vai para o botão e volta para o objetivo.
  useEffect(() => {
    if ((over || status === 'errou' || status === 'lento') && document.activeElement?.closest('.board')) {
      action.current?.focus({ preventScroll: true })
    }
  }, [over, status])
  const onNotice = useCallback((text: string) => setNotice(text), [])
  const onTrail = useCallback((length: number) => {
    setTrail(length)
    if (length > 0) setNotice(null)
  }, [])

  const story = over ? praise(drill.theme, mixed, task, tell(trainer, session.moves)) : null
  const [tone, label, text] = story
    ? ['certo', 'Muito bem!', story.what]
    : miss
      ? ['erro', 'Ainda não.', missText(task, miss)]
      : status === 'lento'
        ? ['dica', 'Quase.', lateText(task)]
        : status === 'resposta'
          ? ['calma', 'Vez das pretas.', 'Veja o que elas jogam.']
          : notice
            ? ['erro', 'Não pode.', notice]
            : trail > 1
              ? ['calma', 'Continue.', 'Ainda há peça para levar neste lance.']
              : hints > 0
                ? ['dica', `Dica ${hints} de ${HINTS}.`, hintText(drill.theme, mixed, hints, trainer, attempt)]
                : step > 0
                  ? ['calma', 'Bom lance!', left < 1 ? 'Termine a troca.' : `Você tem mais ${left === 1 ? '1 lance' : `${left} lances`}.`]
                  : ['calma', 'Para saber.', goal.note]

  const centre = !mixed && task.aim === 'centre' ? CENTRE : []
  const squares = ringed.length > 0 ? ringed : miss ? (scene.explained && miss.ring !== null ? [miss.ring] : []) : over ? [] : centre
  const lesson = missed ? parseLesson(themeOf(drill.theme).lessons[0]!) : null

  return (
    <main className="table lesson drill">
      <Bar back="Treino" href={TRAINING} label={labelOf(mode)} onLeave={() => go(TRAINING)} onRules={onRules} />

      <header className="task">
        <h1 ref={title} tabIndex={-1}>
          {goal.title}
        </h1>
        {/* No misto, cada fundamento tem a sua dificuldade: mostrar antes seria uma pista. */}
        {(!mixed || over) && (
          <span className="pips" role="img" aria-label={`Dificuldade ${drill.level} de ${TOP_LEVEL}`}>
            {Array.from({ length: TOP_LEVEL }, (_, i) => (
              <i key={i} data-on={i < drill.level || undefined} />
            ))}
          </span>
        )}
        <p>{goal.task}</p>
      </header>

      <Board
        room={{
          you: 'w',
          round: layout,
          ply: scene.ply,
          board: scene.board,
          turn: status === 'sua-vez' ? turn : 'b',
          lastMove: scene.lastMove,
          result: over ? { winner: 'w', reason: 'sem-lances' } : null,
        }}
        marks={{ pieces: pointed, squares, captures: false }}
        blocked={BLOCKED[status]}
        onMove={move}
        onNotice={onNotice}
        onTrail={onTrail}
      />

      <section className="coach" data-tone={tone}>
        <p aria-live="polite">
          <strong>{label}</strong> {text}
        </p>
        <div className="buttons">
          {over ? (
            <button
              ref={action}
              type="button"
              className="button"
              onClick={() => {
                next()
                title.current?.focus({ preventScroll: true })
                scrollTo(0, 0)
              }}
            >
              Próxima
            </button>
          ) : status === 'errou' || status === 'lento' ? (
            <button ref={action} type="button" className="button" onClick={retry}>
              Tentar de novo
            </button>
          ) : (
            <button type="button" className="button ghost" disabled={status !== 'sua-vez' || hints === HINTS} onClick={hint}>
              {hints === 0 ? 'Dica' : 'Outra dica'}
            </button>
          )}
          {over && lesson && (
            <button type="button" className="text-button" onClick={() => go(lessonPath(lesson))}>
              Ver a lição
            </button>
          )}
        </div>
        {story && (
          <>
            <Growth mode={mode} theme={drill.theme} level={drill.level} within={task.within} session={session} outcome={outcome} />
            <p>{story.keep}</p>
          </>
        )}
      </section>
    </main>
  )
}

type GrowthProps = Pick<ReturnType<typeof useDrill>, 'session' | 'outcome'> & {
  mode: Mode
  theme: Parameters<typeof themeOf>[0]
  level: number
  within: number
}

/** O que esta posição fez com o domínio, e por quê. */
function Growth({ mode, theme, level, within, session, outcome }: GrowthProps) {
  const { missed, late, helped, ms } = session
  const track = loadProgress().tracks[theme]
  const seconds = Math.max(1, Math.round(ms / 1000))
  const pace = paceOf(level, within)
  const risen = outcome && rankOf({ mastery: outcome.after }) > rankOf({ mastery: outcome.before })
  const why = () => {
    if (outcome?.why === 'vista') return 'Você já tinha visto esta posição, então ela não muda o domínio.'
    if (outcome?.why === 'chute') return 'Rápido demais para ter lido o tabuleiro: esta não muda o domínio.'
    if (missed) return mode === 'misto' ? 'A mesma ideia volta daqui a pouco, em outra posição.' : 'A próxima treina a mesma ideia, em outra posição.'
    if (helped > 0) return helped > 2 ? 'Com a peça à mostra. Outra parecida vem aí.' : 'Com dica: o domínio fica onde está.'
    if (risen) return `Novo nível: ${RANKS[rankOf(track)]}!`
    if (late) return `De primeira, com um desvio, em ${seconds} s. Direto, sobe mais.`
    return seconds <= pace ? `De primeira, em ${seconds} s.` : `De primeira, em ${seconds} s. Abaixo de ${pace} s, sobe mais.`
  }
  return (
    <p className="growth" data-risen={risen || undefined}>
      <Mastery track={track} />
      <span>{why()}</span>
    </p>
  )
}
