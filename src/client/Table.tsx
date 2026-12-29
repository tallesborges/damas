import { useEffect, useRef, useState } from 'react'
import { HELD_MINUTES, LISTED_MINUTES, prettyCode, ROOM_DAYS, type RoomView } from '../shared/protocol'
import { other } from '../shared/rules'
import { roomPath } from './api'
import { Careful, MatchTable } from './MatchTable'
import { ending, turnHint } from './messages'
import type { useRoom } from './useRoom'

type Seat = Pick<ReturnType<typeof useRoom>, 'connected' | 'offline' | 'move' | 'send'> & { room: RoomView }

function Invite({ room, send, connected }: Pick<Seat, 'room' | 'send' | 'connected'>) {
  const [copied, setCopied] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const url = location.origin + roomPath(room.code)
  const canShare = typeof navigator.share === 'function'

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      field.current?.select()
      if (!document.execCommand('copy')) return
    }
    setCopied(true)
  }
  const share = () => {
    const text = room.locked ? 'Vamos jogar damas? A sala tem senha, eu te passo.' : 'Vamos jogar damas?'
    navigator.share({ title: 'Damas', text, url }).catch(() => {})
  }

  return (
    <div className="invite">
      <h2>{room.ply > 0 ? 'A vaga está livre' : 'Falta uma pessoa'}</h2>
      <div>
        <p>
          {room.listed
            ? 'Esta sala aparece na página inicial. A primeira pessoa que entrar ocupa a vaga.'
            : room.ply > 0
              ? 'Quem entrar pelo link continua desta posição.'
              : 'Mande o link. A partida começa quando ela entrar.'}
          {room.locked ? ' A sala tem senha: ela não vai no link, então conte você.' : ''}
        </p>
        {room.listed && (
          <button type="button" className="text-button" disabled={!connected} onClick={() => send({ t: 'unlist' })}>
            Tirar da lista
          </button>
        )}
      </div>
      <label className="field">
        <span>Link da sala</span>
        <input ref={field} readOnly value={url} onFocus={(event) => event.target.select()} />
      </label>
      <div className="buttons">
        {canShare && (
          <button type="button" className="button" onClick={share}>
            Mandar convite
          </button>
        )}
        <button type="button" className={canShare ? 'button ghost' : 'button'} onClick={copy}>
          {copied ? 'Link copiado' : 'Copiar link'}
        </button>
      </div>
      <p className="fine">
        {room.listed
          ? `Pode ir ao WhatsApp chamar alguém e voltar: a sala fica na lista por até ${LISTED_MINUTES} minutos.`
          : `A sala fica guardada por ${ROOM_DAYS} dias depois do último uso.`}
      </p>
    </div>
  )
}

function Rematch({ room, send, connected, offline }: Omit<Seat, 'move'>) {
  const rival = room.players[other(room.you)]?.name
  const ask = () => send({ t: 'rematch', round: room.round })
  if (room.rematch === room.you) return <p className="hint">Revanche pedida. Falta {rival} aceitar.</p>
  return (
    <div className="buttons">
      <button type="button" className="button" disabled={!connected} onClick={ask}>
        {room.rematch ? 'Aceitar revanche' : 'Pedir revanche'}
      </button>
      <p className="hint">
        {offline
          ? 'Sem conexão. Tentando de novo.'
          : room.rematch
            ? `${rival} quer jogar de novo.`
            : 'As cores trocam na próxima.'}
      </p>
    </div>
  )
}

export function Table({ room, connected, offline, move, send, onLeave, onRules }: Seat & { onLeave(): void; onRules(): void }) {
  const me = room.you
  const rival = room.players[other(me)]
  const myTurn = !room.result && rival !== null && room.turn === me
  const end = ending(room, rival?.name ?? 'A outra pessoa')

  const blocked = end
    ? 'A partida acabou. Peça revanche para jogar de novo.'
    : !rival
      ? 'Espere alguém entrar para começar.'
      : offline
        ? 'Sem conexão. Espere um instante.'
        : room.turn !== me
          ? `Agora é a vez de ${rival.name}.`
          : null

  const waiting =
    rival?.online === false && !room.mayRelease
      ? `${rival.name} saiu por um instante. O lugar fica reservado por ${HELD_MINUTES} minutos.`
      : 'Esperando o lance.'

  return (
    <MatchTable
      view={room}
      back="Salas"
      label={prettyCode(room.code)}
      blocked={blocked}
      onMove={move}
      onLeave={onLeave}
      onRules={onRules}
    >
      {(notice) => (
        <>
          {!rival ? (
            <Invite room={room} send={send} connected={connected} />
          ) : end ? (
            <div aria-live="polite">
              <h2>{end.title}</h2>
              <p className="hint">{end.detail}</p>
              <Rematch room={room} send={send} connected={connected} offline={offline} />
            </div>
          ) : (
            <div aria-live="polite">
              <h2>{myTurn ? 'Sua vez' : `Vez de ${rival.name}`}</h2>
              <p className="hint">
                {notice ?? (offline ? 'Sem conexão. Tentando de novo.' : turnHint(room, waiting))}
              </p>
            </div>
          )}
          {rival && connected && (
            <div className="extras">
              {room.mayRelease && (
                <Careful
                  label="Liberar a vaga"
                  question={`${rival.name} perde o lugar e precisa entrar de novo pelo link.`}
                  yes="Liberar"
                  onYes={() => send({ t: 'release' })}
                />
              )}
              {!end && (
                <Careful
                  key={room.round}
                  label="Desistir"
                  question="Desistir desta partida?"
                  yes="Desistir"
                  onYes={() => send({ t: 'resign', round: room.round })}
                />
              )}
            </div>
          )}
        </>
      )}
    </MatchTable>
  )
}
