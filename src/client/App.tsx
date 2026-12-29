import { useCallback, useEffect, useState } from 'react'
import { parseCode } from '../shared/protocol'
import { CapArt } from './Cap'
import { Gate } from './Gate'
import { Home } from './Home'
import { LessonTable } from './LessonTable'
import { FAILURES } from './messages'
import { Rules } from './Rules'
import { parseLesson, SCHOOL } from './school'
import { SchoolPage } from './SchoolPage'
import { parseLevel } from './solo'
import { SoloTable } from './SoloTable'
import { Table } from './Table'
import { DrillPage } from './training/DrillTable'
import { parseTheme } from './training/themes'
import { TRAINING, TrainingPage } from './training/TrainingPage'
import { useRoom } from './useRoom'

type Go = (path: string) => void

interface LostProps {
  title: string
  text: string
  action: string
  onAction(): void
  onHome?(): void
}

function Lost({ title, text, action, onAction, onHome }: LostProps) {
  return (
    <main className="card-page">
      <div className="card">
        <h1>{title}</h1>
        <p>{text}</p>
        <button type="button" className="button" onClick={onAction}>
          {action}
        </button>
        {onHome && (
          <button type="button" className="button ghost" onClick={onHome}>
            Ir para o início
          </button>
        )}
      </div>
    </main>
  )
}

function RoomPage({ code, go, onRules }: { code: string; go: Go; onRules(): void }) {
  const { entry, room, enter, ...seat } = useRoom(code)
  const home = () => go('/')
  if (entry.at === 'mesa' && room) {
    return <Table {...seat} room={room} onLeave={home} onRules={onRules} />
  }
  if (entry.at === 'porta') return <Gate info={entry.info} onEnter={enter} onHome={home} />
  if (entry.at === 'erro') {
    return entry.error === 'sala-inexistente' ? (
      <Lost
        title="Sala não encontrada"
        text="Confira o link. Salas sem uso por 30 dias são apagadas."
        action="Criar uma sala"
        onAction={home}
      />
    ) : (
      <Lost
        title="Não deu para abrir a sala"
        text={`${FAILURES[entry.error]}${entry.error === 'sem-conexao' ? ' O computador, a Escola e o treino funcionam sem internet.' : ''}`}
        action="Tentar de novo"
        onAction={enter}
        onHome={home}
      />
    )
  }
  return (
    <main className="table" aria-busy="true">
      <div className="board loading" />
    </main>
  )
}

export function App() {
  const [path, setPath] = useState(location.pathname)
  const [rules, setRules] = useState(false)

  useEffect(() => {
    const sync = () => setPath(location.pathname)
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])

  const go = useCallback((next: string) => {
    history.pushState(null, '', next)
    setPath(next)
    scrollTo(0, 0)
  }, [])

  const slug = /^\/sala\/([^/]+)\/?$/.exec(path)?.[1]
  const code = slug ? parseCode(slug) : null
  const level = parseLevel(/^\/computador\/([^/]+)\/?$/.exec(path)?.[1] ?? '')
  const lesson = parseLesson(/^\/escola\/([^/]+)\/?$/.exec(path)?.[1] ?? '')
  const drill = /^\/treino\/([^/]+)\/?$/.exec(path)?.[1] ?? ''
  const training = drill === 'misto' ? drill : parseTheme(drill)
  const onRules = () => setRules(true)

  return (
    <>
      <CapArt />
      {code ? (
        <RoomPage key={code} code={code} go={go} onRules={onRules} />
      ) : slug ? (
        <Lost title="Link incompleto" text="Confira se o link foi copiado inteiro." action="Ir para o início" onAction={() => go('/')} />
      ) : level ? (
        <SoloTable key={level} level={level} onLeave={() => go('/')} onRules={onRules} />
      ) : lesson ? (
        <LessonTable key={lesson.id} lesson={lesson} go={go} onRules={onRules} />
      ) : path === SCHOOL || path.startsWith(`${SCHOOL}/`) ? (
        <SchoolPage go={go} onRules={onRules} />
      ) : training ? (
        <DrillPage key={training} mode={training} paused={rules} go={go} onRules={onRules} />
      ) : path === TRAINING || path.startsWith(`${TRAINING}/`) ? (
        <TrainingPage go={go} onRules={onRules} />
      ) : (
        <Home go={go} onRules={onRules} />
      )}
      {rules && <Rules onClose={() => setRules(false)} />}
    </>
  )
}
