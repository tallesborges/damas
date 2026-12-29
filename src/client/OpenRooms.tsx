import { useEffect, useState } from 'react'
import { type OpenRoom, prettyCode } from '../shared/protocol'
import { openRooms, roomPath } from './api'
import { Cap } from './Cap'
import { savedRooms } from './storage'

const EVERY = 20_000
/** Depois de alguns minutos sem ninguém tocar na página, a lista desacelera. */
const EVERY_IDLE = 60_000
const IDLE_AFTER = 9
/** Uma falha rápida não apaga a lista que já está na tela. */
const STALE_AFTER = 70_000
const SHOWN = 3

type List = OpenRoom[] | 'falhou' | null

/** Quem está escrevendo não vê o formulário pular de lugar. */
const typing = () => document.activeElement?.matches('input:not([type=radio], [type=checkbox])') ?? false

/** Salas com vaga, sempre atuais enquanto a página está à vista. Fora de vista ou sem internet, nenhum pedido. */
function useOpenRooms(): List {
  const [list, setList] = useState<List>(null)

  useEffect(() => {
    let timer = 0
    let quiet = 0
    let turn = 0
    let asked = 0
    let answered = 0
    let gone = false

    const look = async () => {
      clearTimeout(timer)
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      timer = window.setTimeout(look, quiet++ < IDLE_AFTER ? EVERY : EVERY_IDLE)
      if (typing()) return
      asked = Date.now()
      const mine = ++turn
      const reply = await openRooms()
      if (gone || mine !== turn || typing()) return
      if (reply.ok) {
        answered = Date.now()
        setList(reply.data.rooms)
      } else if (Date.now() - answered > STALE_AFTER) setList('falhou')
    }
    const back = () => {
      quiet = 0
      void look()
    }
    const touched = () => {
      quiet = 0
      if (Date.now() - asked > EVERY) void look()
    }

    void look()
    document.addEventListener('visibilitychange', back)
    window.addEventListener('online', back)
    window.addEventListener('click', touched)
    return () => {
      gone = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('online', back)
      window.removeEventListener('click', touched)
    }
  }, [])

  return list
}

function Lock() {
  return (
    <svg className="lock" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7.5 10.5V7.5a4.5 4.5 0 0 1 9 0v3" />
      <rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5" />
    </svg>
  )
}

function Row({ room: { code, locked, here }, go }: { room: OpenRoom; go(path: string): void }) {
  return (
    <li className="open-room">
      <a
        href={roomPath(code)}
        onClick={(event) => {
          event.preventDefault()
          go(roomPath(code))
        }}
      >
        <span className="seats" data-away={!here || undefined}>
          <Cap cell="w" />
          <span className="seat">{locked && <Lock />}</span>
        </span>
        <span className="about">
          <strong>Sala {prettyCode(code)}</strong>
          <span>
            {here ? (locked ? 'Esperando' : 'Esperando agora') : 'Saiu há pouco'}
            {locked && ', com senha'}
          </span>
        </span>
        <span className="enter">Entrar</span>
      </a>
    </li>
  )
}

/** As salas com vaga, para entrar sem link nem código. */
export function OpenRooms({ go }: { go(path: string): void }) {
  const list = useOpenRooms()
  const [all, setAll] = useState(false)
  const [mine] = useState(() => new Set(savedRooms()))
  const rooms = Array.isArray(list) ? list.filter((room) => !mine.has(room.code)) : []
  const shown = all ? rooms : rooms.slice(0, SHOWN)

  return (
    <section className="open-rooms">
      <h2>Salas esperando alguém</h2>
      {shown.length > 0 ? (
        <ul>
          {shown.map((room) => (
            <Row key={room.code} room={room} go={go} />
          ))}
        </ul>
      ) : (
        <p>
          {list === null
            ? 'Procurando salas.'
            : list === 'falhou'
              ? 'Não deu para carregar as salas. Tentando de novo.'
              : 'Nenhuma agora. Crie uma e espere alguém.'}
        </p>
      )}
      {rooms.length > shown.length && (
        <button type="button" className="text-button" onClick={() => setAll(true)}>
          Ver mais {rooms.length - shown.length}
        </button>
      )}
    </section>
  )
}
