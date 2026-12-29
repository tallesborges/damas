import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { NAME_MAX, parseCode, PASSWORD_MAX, PASSWORD_MIN, prettyCode, ROOM_DAYS, type RoomInfo } from '../shared/protocol'
import { other } from '../shared/rules'
import { createRoom, type Failure, roomInfo, roomPath } from './api'
import { Levels } from './Levels'
import { FAILURES } from './messages'
import { useInternet, useReturn } from './offline'
import { OpenRooms } from './OpenRooms'
import { Poster } from './Poster'
import { SchoolLink } from './SchoolPage'
import { forgetRoom, rememberRoom, savedName, savedRooms, saveName } from './storage'
import { TrainingLink } from './training/TrainingPage'

type Go = (path: string) => void

interface RowProps {
  code: string
  info: RoomInfo | null
  /** O servidor não respondeu: a sala continua lá, só não dá para saber como está. */
  unreachable: boolean
  go: Go
  onForget(): void
}

function RoomRow({ code, info, unreachable, go, onForget }: RowProps) {
  if (!info && !unreachable) return <li className="room ghosted" aria-hidden="true" />
  const room = info?.room
  const rival = room?.players[other(room.you)]
  const mine = room && rival && !room.result && room.turn === room.you
  const title = !info ? `Sala ${prettyCode(code)}` : rival ? `Com ${rival.name}` : room ? 'Esperando alguém entrar' : 'Sala antiga'
  const detail = unreachable
    ? 'Precisa de internet para abrir'
    : !room
    ? 'Sua vaga foi liberada'
    : !rival
      ? 'Mande o link para começar'
      : room.result
        ? 'Partida encerrada'
        : mine
          ? 'Sua vez'
          : `Vez de ${rival.name}`
  return (
    <li className="room">
      <a
        href={roomPath(code)}
        onClick={(event) => {
          event.preventDefault()
          go(roomPath(code))
        }}
      >
        <strong>{title}</strong>
        <span data-mine={mine || undefined}>{detail}</span>
      </a>
      <button type="button" className="text-button" aria-label={`Tirar de Suas salas: ${title}`} onClick={onForget}>
        Tirar
      </button>
    </li>
  )
}

function MyRooms({ go }: { go: Go }) {
  const [codes, setCodes] = useState(savedRooms)
  const [infos, setInfos] = useState<Record<string, RoomInfo>>({})
  const [unreachable, setUnreachable] = useState(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useReturn(
    useCallback(() => {
      for (const code of savedRooms()) {
        void roomInfo(code).then((reply) => {
          if (!alive.current) return
          setUnreachable(!reply.ok && reply.error === 'sem-conexao')
          if (reply.ok) setInfos((all) => ({ ...all, [code]: reply.data }))
          else if (reply.error === 'sala-inexistente') {
            forgetRoom(code)
            setCodes(savedRooms())
          }
        })
      }
    }, []),
  )

  if (codes.length === 0) return null
  return (
    <section className="rooms">
      <h2>Suas salas</h2>
      <ul>
        {codes.map((code) => (
          <RoomRow
            key={code}
            code={code}
            info={infos[code] ?? null}
            unreachable={unreachable}
            go={go}
            onForget={() => {
              forgetRoom(code)
              setCodes(savedRooms())
            }}
          />
        ))}
      </ul>
      <p className="fine">
        Cada sala fica guardada por {ROOM_DAYS} dias depois do último uso. Só você vê esta lista, neste navegador.
      </p>
    </section>
  )
}

export function Home({ go, onRules }: { go: Go; onRules(): void }) {
  const [name, setName] = useState(savedName)
  const [listed, setListed] = useState(true)
  const [locked, setLocked] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<Failure | null>(null)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const [badCode, setBadCode] = useState(false)
  const internet = useInternet()
  // Quem abre sem internet vê primeiro o que funciona. Decidido na abertura, para nada pular na tela.
  const [soloFirst] = useState(!internet)

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return setError('nome-obrigatorio')
    if (locked && password.length < PASSWORD_MIN) return setError('senha-curta')
    setBusy(true)
    const reply = await createRoom(name, locked ? password : '', listed)
    setBusy(false)
    if (!reply.ok) return setError(reply.error)
    saveName(name)
    rememberRoom(reply.data.code)
    go(roomPath(reply.data.code))
  }

  const open = (event: FormEvent) => {
    event.preventDefault()
    const parsed = parseCode(code)
    if (parsed) go(roomPath(parsed))
    else setBadCode(true)
  }

  const levels = <Levels key="solo" go={go} />

  return (
    <main className="home">
      <div className="poster" aria-hidden="true">
        <Poster />
      </div>
      <div className="desk">
        <header>
          <h1>Damas</h1>
          <p>Entre em uma sala, crie a sua ou jogue contra o computador.</p>
        </header>

        <SchoolLink go={go} />
        <TrainingLink go={go} />
        {soloFirst && levels}
        {internet && <OpenRooms go={go} />}

        <form onSubmit={create} noValidate>
          {!internet && <p className="offline-now">Sem internet agora. As salas precisam de conexão.</p>}
          <label className="field">
            <span>Seu nome</span>
            <input
              value={name}
              maxLength={NAME_MAX}
              autoComplete="given-name"
              aria-invalid={error === 'nome-obrigatorio' || undefined}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <fieldset className="who-enters">
            <legend>Quem pode entrar</legend>
            <div>
              <label>
                <input type="radio" name="listed" checked={listed} onChange={() => setListed(true)} />
                <span>Qualquer pessoa</span>
              </label>
              <label>
                <input type="radio" name="listed" checked={!listed} onChange={() => setListed(false)} />
                <span>Só por convite</span>
              </label>
            </div>
            <small aria-live="polite">
              {listed
                ? `A sala aparece na página inicial para todo mundo${locked ? ', com um cadeado' : ''}. Seu nome não aparece.`
                : 'A sala não aparece na página inicial. Entra quem tiver o link ou o código.'}
            </small>
          </fieldset>
          <label className="check">
            <input type="checkbox" checked={locked} onChange={(event) => setLocked(event.target.checked)} />
            <span>Pedir senha para entrar</span>
          </label>
          {locked && (
            <label className="field">
              <span>Senha da sala</span>
              <input
                value={password}
                maxLength={PASSWORD_MAX}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={error === 'senha-curta' || undefined}
                onChange={(event) => setPassword(event.target.value)}
              />
              <small>Pelo menos {PASSWORD_MIN} caracteres. Conte a senha para quem for jogar.</small>
            </label>
          )}
          <p className="error" role="alert">
            {error && FAILURES[error]}
          </p>
          <button type="submit" className="button" disabled={busy}>
            {busy ? 'Criando' : 'Criar sala'}
          </button>
        </form>

        {!soloFirst && levels}

        <MyRooms go={go} />

        <form className="by-code" onSubmit={open} noValidate>
          <label className="field">
            <span>Recebeu um código?</span>
            <span className="with-action">
              <input
                value={code}
                placeholder="k7mp-2xqa"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={badCode || undefined}
                onChange={(event) => {
                  setCode(event.target.value)
                  setBadCode(false)
                }}
              />
              <button type="submit" className="text-button">
                Abrir
              </button>
            </span>
          </label>
          <p className="error" role="alert">
            {badCode && 'O código tem 8 letras e números, como k7mp-2xqa.'}
          </p>
        </form>

        <button type="button" className="text-button" onClick={onRules}>
          Ver as regras
        </button>
      </div>
    </main>
  )
}
