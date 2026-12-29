import { type ReactNode, useCallback, useEffect, useState } from 'react'
import type { PlayerView, RoomView } from '../shared/protocol'
import { type Color, other } from '../shared/rules'
import { Board } from './Board'
import { Cap } from './Cap'

/** O que a mesa precisa saber de uma partida, numa sala ou contra o computador. */
export type MatchView = Pick<
  RoomView,
  'you' | 'players' | 'round' | 'ply' | 'board' | 'turn' | 'lastMove' | 'result' | 'drawIn'
>

function Plate({ color, view, area }: { color: Color; view: MatchView; area: string }) {
  const player: PlayerView | null = view.players[color]
  const active = !view.result && view.turn === color && view.players.w && view.players.b
  const taken = 12 - [...view.board].filter((c) => c.toLowerCase() === other(color)).length
  const mine = color === view.you
  return (
    <div className={`plate ${area}`} data-active={active || undefined}>
      <Cap cell={color} />
      <div className="who">
        <strong>{player ? player.name : 'Vaga livre'}</strong>
        <span>
          {mine && player?.name !== 'Você' ? 'você, ' : ''}
          {color === 'w' ? 'brancas' : 'pretas'}
          {player && !mine && !player.online ? ' · fora da sala' : ''}
        </span>
      </div>
      <dl>
        <div>
          <dt>capturas</dt>
          <dd>{taken}</dd>
        </div>
        <div>
          <dt>vitórias</dt>
          <dd>{player?.wins ?? 0}</dd>
        </div>
      </dl>
    </div>
  )
}

/** Botão que pede uma segunda confirmação no próprio lugar. */
export function Careful({ label, question, yes, onYes }: { label: string; question: string; yes: string; onYes(): void }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <button type="button" className="text-button" onClick={() => setAsking(true)}>
        {label}
      </button>
    )
  }
  return (
    <div className="careful">
      <span>{question}</span>
      <button type="button" className="text-button strong" onClick={onYes}>
        {yes}
      </button>
      <button type="button" className="text-button" onClick={() => setAsking(false)}>
        Voltar
      </button>
    </div>
  )
}

interface BarProps {
  /** Para onde a seta do topo volta. */
  back: string
  href?: string
  label?: string
  onLeave(): void
  onRules(): void
}

export function Bar({ back, href = '/', label, onLeave, onRules }: BarProps) {
  return (
    <header className="bar">
      <a
        href={href}
        onClick={(event) => {
          event.preventDefault()
          onLeave()
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M14.5 5L7.5 12L14.5 19" />
        </svg>
        {back}
      </a>
      <span className="code">{label}</span>
      <button type="button" className="text-button" onClick={onRules}>
        Regras
      </button>
    </header>
  )
}

interface Props extends Omit<BarProps, 'href'> {
  view: MatchView
  /** `null` quando dá para jogar; senão, por que não dá. */
  blocked: string | null
  onMove(path: number[]): void
  /** O painel de situação. Recebe o aviso do último toque recusado, enquanto ele vale. */
  children(notice: string | null): ReactNode
}

/** A mesa de jogo: topo, placas, tabuleiro e situação. */
export function MatchTable({ view, back, label, blocked, onMove, onLeave, onRules, children }: Props) {
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const myTurn = !view.result && view.players[other(view.you)] !== null && view.turn === view.you

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4500)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => setNotice(null), [view.ply, view.round])
  useEffect(() => {
    document.title = myTurn ? 'Sua vez! Damas' : 'Damas'
    return () => {
      document.title = 'Damas'
    }
  }, [myTurn])

  const onNotice = useCallback((text: string) => setNotice({ text }), [])

  return (
    <main className="table">
      <Bar back={back} label={label} onLeave={onLeave} onRules={onRules} />

      <Plate area="rival" color={other(view.you)} view={view} />
      <Board room={view} blocked={blocked} onMove={onMove} onNotice={onNotice} />
      <Plate area="me" color={view.you} view={view} />

      <section className="status" data-alert={notice !== null || undefined}>
        {children(notice?.text ?? null)}
      </section>
    </main>
  )
}
