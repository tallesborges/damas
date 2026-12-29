import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ClientMessage, RoomInfo, RoomView } from '../shared/protocol'
import { boardAfter, findMove, other } from '../shared/rules'
import { type Failure, roomInfo } from './api'
import { RoomLink } from './link'
import { rememberRoom } from './storage'

export type Entry =
  | { at: 'carregando' }
  | { at: 'erro'; error: Failure }
  | { at: 'porta'; info: RoomInfo }
  | { at: 'mesa' }

interface Pending {
  round: number
  ply: number
  path: number[]
}

/** Mostra o próprio lance na hora, antes de o servidor confirmar. */
function withPending(room: RoomView, pending: Pending | null): RoomView {
  if (!pending || pending.round !== room.round || pending.ply !== room.ply) return room
  const move = findMove(room.board, room.turn, pending.path)
  if (!move) return room
  return {
    ...room,
    board: boardAfter(room.board, move),
    turn: other(room.turn),
    ply: room.ply + 1,
    lastMove: move,
    drawIn: null,
  }
}

/** Quedas mais curtas que isto não aparecem: o lance espera e segue quando a conexão abre. */
const GRACE = 1200

export function useRoom(code: string) {
  const [entry, setEntry] = useState<Entry>({ at: 'carregando' })
  const [server, setServer] = useState<RoomView | null>(null)
  const [pending, setPendingState] = useState<Pending | null>(null)
  const [connected, setConnected] = useState(false)
  const [offline, setOffline] = useState(false)
  const [visit, setVisit] = useState(0)
  const link = useRef<RoomLink | null>(null)
  const pendingRef = useRef<Pending | null>(null)

  const setPending = useCallback((next: Pending | null) => {
    pendingRef.current = next
    setPendingState(next)
  }, [])

  useEffect(() => {
    let gone = false

    const look = async (): Promise<boolean> => {
      const reply = await roomInfo(code)
      if (gone) return false
      if (!reply.ok) {
        if (reply.error !== 'sala-inexistente') return true
        setEntry({ at: 'erro', error: reply.error })
        return false
      }
      if (!reply.data.room) {
        setEntry({ at: 'porta', info: reply.data })
        return false
      }
      return true
    }

    const start = async () => {
      const reply = await roomInfo(code)
      if (gone) return
      if (!reply.ok) return setEntry({ at: 'erro', error: reply.error })
      if (!reply.data.room) return setEntry({ at: 'porta', info: reply.data })
      rememberRoom(code)
      setServer(reply.data.room)
      setEntry({ at: 'mesa' })

      let fresh = false
      link.current = new RoomLink(code, {
        opened: () => {
          fresh = true
          setConnected(true)
        },
        message: ({ t, room }) => {
          setServer(room)
          const mine = pendingRef.current
          if (mine && (t === 'refused' || mine.round !== room.round || mine.ply !== room.ply)) setPending(null)
          else if (mine && fresh) link.current?.send({ t: 'move', ...mine })
          fresh = false
        },
        dropped: () => setConnected(false),
        canRetry: look,
      })
    }

    void start()
    return () => {
      gone = true
      link.current?.stop()
      link.current = null
      setConnected(false)
    }
  }, [code, visit, setPending])

  useEffect(() => {
    if (connected) return setOffline(false)
    const timer = setTimeout(() => setOffline(true), GRACE)
    return () => clearTimeout(timer)
  }, [connected])

  const room = useMemo(() => server && withPending(server, pending), [server, pending])

  const send = useCallback((message: ClientMessage) => link.current?.send(message) ?? false, [])
  const move = useCallback(
    (path: number[]) => {
      if (!server) return
      const next = { round: server.round, ply: server.ply, path }
      setPending(next)
      send({ t: 'move', ...next })
    },
    [server, send, setPending],
  )
  const enter = useCallback(() => {
    setEntry({ at: 'carregando' })
    setVisit((n) => n + 1)
  }, [])

  return { entry, room, connected, offline, move, send, enter }
}
