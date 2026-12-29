import { type CSSProperties, type PointerEvent, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react'
import {
  boardAfter,
  colorOf,
  isDark,
  isKing,
  legalMoves,
  type Move,
  squareName,
  whyNotPiece,
  whyNotSquare,
} from '../shared/rules'
import { Cap } from './Cap'
import type { MatchView } from './MatchTable'
import { explain } from './messages'

const STEP_MS = 210
const DRAG_START = 7

interface Piece {
  id: number
  sq: number
  cell: string
}

interface State {
  round: number
  ply: number
  board: string
  pieces: Piece[]
  /** Lance em animação; a peça já está indo para `path[at]`. */
  flight: { move: Move; at: number } | null
  /** Casas já escolhidas do lance que está sendo montado, começando pela peça. */
  trail: number[]
}

type BoardView = Pick<MatchView, 'you' | 'round' | 'ply' | 'board' | 'turn' | 'lastMove' | 'result'>

type Action = { do: 'sync'; room: BoardView } | { do: 'step' } | { do: 'trail'; trail: number[] }

const lay = (board: string, round: number): Piece[] =>
  [...board].flatMap((cell, sq) => (cell === '.' ? [] : [{ id: round * 100 + sq, sq, cell }]))

function settle(pieces: Piece[], move: Move, board: string): Piece[] {
  const from = move.path[0]
  const to = move.path.at(-1)!
  return pieces
    .filter((p) => !move.captures.includes(p.sq))
    .map((p) => (p.sq === from ? { ...p, sq: to, cell: board[to]! } : p))
}

const start = (room: BoardView): State => ({
  round: room.round,
  ply: room.ply,
  board: room.board,
  pieces: lay(room.board, room.round),
  flight: null,
  trail: [],
})

function reduce(state: State, action: Action): State {
  if (action.do === 'trail') {
    // Quem já escolhe a peça não espera a animação do lance anterior.
    const pieces = state.flight ? settle(state.pieces, state.flight.move, state.board) : state.pieces
    return { ...state, pieces, flight: null, trail: action.trail }
  }
  if (action.do === 'step') {
    if (!state.flight) return state
    const { move, at } = state.flight
    if (at < move.path.length - 1) return { ...state, flight: { move, at: at + 1 } }
    return { ...state, flight: null, pieces: settle(state.pieces, move, state.board) }
  }
  const { room } = action
  if (room.round === state.round && room.ply === state.ply && room.board === state.board) return state
  const move = room.lastMove
  if (room.round !== state.round || room.ply !== state.ply + 1 || !move || boardAfter(state.board, move) !== room.board) {
    return start(room)
  }
  return {
    round: room.round,
    ply: room.ply,
    board: room.board,
    pieces: state.flight ? settle(state.pieces, state.flight.move, state.board) : state.pieces,
    flight: { move, at: Math.max(1, state.trail.length) },
    trail: [],
  }
}

/** Na Escola, o tabuleiro não entrega a resposta: marca só o que a lição e as dicas mandam. */
export interface Marks {
  /** Peças com destaque. */
  pieces: number[]
  /** Casas com destaque. */
  squares: number[]
  /** Se marca onde a captura cai. */
  captures: boolean
}

interface Props {
  room: BoardView
  marks?: Marks
  /** `null` quando dá para jogar; senão, por que não dá. */
  blocked: string | null
  onMove(path: number[]): void
  onNotice(text: string): void
  /** Quantas casas o lance em montagem já tem, contando a da peça. */
  onTrail?(length: number): void
}

export function Board({ room, marks, blocked, onMove, onNotice, onTrail }: Props) {
  const [state, dispatch] = useReducer(reduce, room, start)
  const { pieces, flight, trail } = state
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointer: number; x: number; y: number; from: number; el: HTMLElement | null } | null>(null)
  const skipClick = useRef(false)

  useLayoutEffect(() => dispatch({ do: 'sync', room }), [room])

  // Uma captura pela metade não pode ficar na tela depois de desistência, queda ou vaga liberada.
  useEffect(() => {
    if (blocked && trail.length > 0) dispatch({ do: 'trail', trail: [] })
  }, [blocked, trail])

  useEffect(() => onTrail?.(trail.length), [trail, onTrail])

  useEffect(() => {
    if (!flight) return
    const timer = setTimeout(() => dispatch({ do: 'step' }), STEP_MS)
    return () => clearTimeout(timer)
  }, [flight])

  const myTurn = blocked === null && room.turn === room.you && state.ply === room.ply
  const moves = useMemo(() => (myTurn ? legalMoves(room.board, room.turn) : []), [myTurn, room.board, room.turn])
  const origin = trail[0]
  const options = moves.filter((m) => trail.length > 0 && trail.every((sq, i) => m.path[i] === sq))
  const next = new Set(options.map((m) => m.path[trail.length]!))
  const capturing = (moves[0]?.captures.length ?? 0) > 0
  const must = new Set(trail.length > 0 ? [] : marks ? marks.pieces : capturing ? moves.map((m) => m.path[0]!) : [])
  const ringed = new Set(marks?.squares)
  const showNext = !capturing || !marks || marks.captures
  const flipped = room.you === 'b'

  const shownAt = (piece: Piece): number => {
    if (flight && piece.sq === flight.move.path[0]) return flight.move.path[flight.at]!
    if (piece.sq === origin) return trail.at(-1)!
    return piece.sq
  }
  const jumped = new Set(
    flight ? flight.move.captures.slice(0, flight.at) : (options[0]?.captures.slice(0, trail.length - 1) ?? []),
  )
  const marked = new Set(room.lastMove ? [room.lastMove.path[0]!, room.lastMove.path.at(-1)!] : [])

  const refuse = (text: string, sq: number) => {
    onNotice(text)
    const el = root.current?.querySelector(`[data-at="${sq}"] .cap`)
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.animate(
      { transform: ['translateX(0)', 'translateX(-7%)', 'translateX(7%)', 'translateX(-4%)', 'translateX(0)'] },
      { duration: 260 },
    )
  }

  const pick = (sq: number) => {
    const why = whyNotPiece(room.board, room.turn, sq)
    if (why) {
      refuse(explain(why, 'peca', !!marks), sq)
      if (trail.length > 0) dispatch({ do: 'trail', trail: [] })
      return
    }
    dispatch({ do: 'trail', trail: [sq] })
  }

  const tap = (sq: number) => {
    const owner = colorOf(room.board[sq])
    if (!myTurn) {
      if (owner && blocked) refuse(blocked, sq)
      return
    }
    if (origin === undefined) {
      if (owner === room.you) pick(sq)
      else if (owner) refuse('Essa peça não é sua.', sq)
      return
    }

    if (next.has(sq)) {
      const path = [...trail, sq]
      const done = options.some((m) => m.path[trail.length] === sq && m.path.length === path.length)
      return done ? onMove(path) : dispatch({ do: 'trail', trail: path })
    }

    // Tocar direto na casa final vale quando só há um conjunto de capturas que termina ali.
    const ends = options.filter((m) => m.path.at(-1) === sq)
    const ways = new Set(ends.map((m) => [...m.captures].sort((a, b) => a - b).join()))
    if (ways.size === 1 && showNext) return onMove(ends[0]!.path)

    const here = trail.at(-1)!
    if (sq === here) return dispatch({ do: 'trail', trail: [] })
    if (ways.size > 0 && !showNext) return refuse('Mostre o caminho: toque em cada casa onde a peça cai.', here)
    if (ways.size > 1) return refuse('Há mais de um caminho até aí. Toque casa por casa.', here)
    if (trail.length > 1) return refuse(explain({ why: 'continue' }, 'casa'), here)
    if (owner === room.you) return pick(sq)
    refuse(explain(whyNotSquare(room.board, room.turn, origin, sq), 'casa', !showNext), here)
  }

  const squareUnder = (event: PointerEvent): number | null => {
    const box = root.current!.getBoundingClientRect()
    const c = Math.floor(((event.clientX - box.left) / box.width) * 8)
    const r = Math.floor(((event.clientY - box.top) / box.height) * 8)
    if (c < 0 || c > 7 || r < 0 || r > 7) return null
    return flipped ? 63 - (r * 8 + c) : r * 8 + c
  }

  const endDrag = () => {
    const held = drag.current
    drag.current = null
    if (!held?.el) return false
    held.el.removeAttribute('data-drag')
    held.el.style.removeProperty('--dx')
    held.el.style.removeProperty('--dy')
    return true
  }

  const onPointerDown = (event: PointerEvent) => {
    skipClick.current = false
    if (!myTurn || event.button !== 0 || !event.isPrimary) return
    const sq = squareUnder(event)
    if (sq === null) return
    const movable = trail.length > 1 ? sq === trail.at(-1) : moves.some((m) => m.path[0] === sq)
    if (movable) drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, from: sq, el: null }
  }

  const onPointerMove = (event: PointerEvent) => {
    const held = drag.current
    if (!held || held.pointer !== event.pointerId) return
    const dx = event.clientX - held.x
    const dy = event.clientY - held.y
    if (!held.el) {
      if (Math.hypot(dx, dy) < DRAG_START) return
      held.el = root.current!.querySelector<HTMLElement>(`[data-at="${held.from}"]`)
      held.el?.setAttribute('data-drag', '')
      root.current!.setPointerCapture(event.pointerId)
      if (trail.length <= 1 && origin !== held.from) dispatch({ do: 'trail', trail: [held.from] })
    }
    held.el?.style.setProperty('--dx', `${dx}px`)
    held.el?.style.setProperty('--dy', `${dy}px`)
  }

  const onPointerUp = (event: PointerEvent) => {
    const from = drag.current?.from
    if (!endDrag()) return
    skipClick.current = true
    const sq = squareUnder(event)
    if (sq !== null && sq !== from) tap(sq)
  }

  const describe = (sq: number): string => {
    const cell = room.board[sq]!
    const owner = colorOf(cell)
    const parts = [squareName(sq)]
    if (owner) parts.push(`${isKing(cell) ? 'dama' : 'pedra'} ${owner === 'w' ? 'branca' : 'preta'}`)
    if (showNext && next.has(sq)) parts.push('destino permitido')
    if (must.has(sq)) parts.push(marks ? 'peça da dica' : 'captura obrigatória')
    if (ringed.has(sq)) parts.push('casa marcada')
    return parts.join(', ')
  }

  /** Pelo teclado. Sem as casas marcadas, todas entram na ordem, para a ordem não entregar a resposta. */
  const reachable = (sq: number) =>
    (showNext ? next.has(sq) : trail.length > 0) || sq === trail.at(-1) || (myTurn && colorOf(room.board[sq]) === room.you)

  const order = Array.from({ length: 64 }, (_, i) => (flipped ? 63 - i : i))

  return (
    <div className="board" data-turn={myTurn || undefined} data-won={room.result?.winner ?? undefined}>
      <div
        className="squares"
        ref={root}
        role="group"
        aria-label="Tabuleiro"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={endDrag}
        onKeyDown={(event) => event.key === 'Escape' && dispatch({ do: 'trail', trail: [] })}
        onClick={(event) => {
          if (skipClick.current) {
            skipClick.current = false
            return
          }
          const at = (event.target as HTMLElement).closest<HTMLElement>('[data-sq]')?.dataset.sq
          if (at !== undefined) tap(Number(at))
        }}
      >
        {order.map((sq) =>
          isDark(sq) ? (
            <button
              key={sq}
              type="button"
              className="sq dark"
              data-sq={sq}
              data-last={marked.has(sq) || undefined}
              data-held={(origin !== undefined && sq === trail.at(-1)) || undefined}
              data-next={showNext && next.has(sq) ? (capturing ? 'captura' : 'lance') : undefined}
              data-ring={ringed.has(sq) || undefined}
              aria-label={describe(sq)}
              tabIndex={reachable(sq) ? 0 : -1}
            />
          ) : (
            <div key={sq} className="sq light" data-sq={sq} />
          ),
        )}
        {[...pieces]
          .sort((a, b) => a.id - b.id)
          .map((piece) => {
            const at = shownAt(piece)
            const seat = flipped ? 63 - at : at
            return (
              <div
                key={piece.id}
                className="piece"
                data-at={at}
                data-color={colorOf(piece.cell)}
                data-must={must.has(piece.sq) || undefined}
                data-held={piece.sq === origin || undefined}
                data-fly={(flight && piece.sq === flight.move.path[0]) || undefined}
                data-jumped={jumped.has(piece.sq) || undefined}
                style={{ '--c': seat & 7, '--r': seat >> 3 } as CSSProperties}
              >
                <Cap cell={piece.cell} />
              </div>
            )
          })}
      </div>
    </div>
  )
}
