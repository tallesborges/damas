import { useEffect, useMemo, useRef, useState } from 'react'
import { boardAfter, type Move } from '../../shared/rules'
import { ThinkingClock } from './clock'
import { HINTS } from './coach'
import { type Bank, openNext } from './pick'
import { change, type End, loadProgress, type Mode, type Outcome, record, type Session } from './progress'
import { type Attempt, Trainer } from './trainer'

/** As pretas esperam a animação do lance e um instante a mais, para dar para acompanhar. */
const pace = (move: Move | null) => 650 + 210 * ((move?.path.length ?? 1) - 1)

const taskOf = (bank: Bank, mode: Mode, id: string) => {
  const drill = bank.byId.get(id)
  const task = mode === 'misto' ? drill?.mixed : drill
  return drill && task && (mode === 'misto' || drill.theme === mode) ? { drill, task } : null
}

/** Onde está a tentativa guardada, ou `null` se ela não cabe neste banco de posições. */
function attemptOf(bank: Bank, mode: Mode, saved: Session | undefined): Attempt | null {
  const known = saved && taskOf(bank, mode, saved.id)
  return known ? new Trainer(known.task).follow(saved.moves) : null
}

/** O exercício que ficou aberto neste treino, ou o próximo. Um registro que não serve mais é trocado. */
function resume(bank: Bank, mode: Mode): Session {
  const saved = loadProgress().sessions[mode]
  const attempt = attemptOf(bank, mode, saved)
  if (saved && attempt && (attempt.status !== 'certo' || !saved.scored)) return saved
  if (saved && !attempt && taskOf(bank, mode, saved.id)) return { ...saved, moves: [] }
  return openNext(bank, mode, Date.now()).sessions[mode]!
}

export function useDrill(bank: Bank, mode: Mode, paused: boolean) {
  const [session, setSession] = useState(() => resume(bank, mode))
  /** Muda quando as peças voltam de uma vez, sem animação de lance. */
  const [layout, setLayout] = useState(1)
  /** Quantos lances da explicação de um erro já apareceram. */
  const [shown, setShown] = useState(0)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const { drill, task } = taskOf(bank, mode, session.id)!
  const trainer = useMemo(() => new Trainer(task), [task])
  const attempt = useMemo(() => trainer.follow(session.moves)!, [trainer, session.moves])
  const { status, miss } = attempt
  const { id, round } = session
  // O relógio recomeça só com outro exercício.
  const clock = useMemo(() => new ThinkingClock(session.ms, () => performance.now()), [mode, id, round])

  /** Mostra outro exercício, ou o mesmo desde o começo do lance. */
  const lay = (next: Session) => {
    setLayout((n) => n + 1)
    setShown(0)
    setSession(next)
  }

  /** Outra aba seguiu com este treino. Se ela tem uma versão mais nova do jogo, só recarregando. */
  const adopt = (saved: Session) => {
    if (!attemptOf(bank, mode, saved)) return location.reload()
    setOutcome(null)
    lay(saved)
  }

  /** Grava a tentativa, ou continua de onde outra aba parou. */
  const keep = (next: Session, end?: End) => {
    const { progress, outcome: result } = record(mode, next, Date.now(), end)
    const saved = progress.sessions[mode]!
    if (saved.id !== next.id || saved.round !== next.round || saved.version !== next.version + 1) return adopt(saved)
    if (result) setOutcome(result)
    setSession(saved)
  }
  const endOf = (after: Attempt): End | undefined =>
    after.status === 'certo' || after.status === 'errou'
      ? { drill, within: task.within, solved: after.status === 'certo', cause: after.miss?.cause }
      : undefined

  const thinking = status === 'sua-vez' && !paused
  /** A janela perdeu o foco e a pessoa ainda não voltou. */
  const away = useRef(false)
  useEffect(() => {
    let running = false
    const run = (on: boolean) => clock.run((running = on))
    const pause = () => {
      run(false)
      const ms = clock.read()
      change((progress) => {
        const saved = progress.sessions[mode]
        if (saved?.id === id && saved.round === round) saved.ms = Math.max(saved.ms, ms)
      })
    }
    const leave = () => {
      away.current = true
      pause()
    }
    const wake = () => {
      if (document.visibilityState !== 'visible') return
      away.current = false
      if (running) return clock.touch()
      const saved = loadProgress().sessions[mode]
      if (saved?.id === id && saved.round === round) clock.raise(saved.ms)
      run(thinking)
    }
    /** O mouse também passa por cima de uma janela sem foco. */
    const stir = () => running && clock.touch()
    const look = () => (document.visibilityState === 'visible' ? wake() : leave())
    run(thinking && !away.current && document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', look)
    window.addEventListener('pagehide', pause)
    window.addEventListener('blur', leave)
    window.addEventListener('focus', wake)
    window.addEventListener('pointerdown', wake)
    window.addEventListener('pointermove', stir)
    window.addEventListener('keydown', wake)
    return () => {
      // Sair da tela também guarda o tempo: voltar não zera o relógio.
      pause()
      document.removeEventListener('visibilitychange', look)
      window.removeEventListener('pagehide', pause)
      window.removeEventListener('blur', leave)
      window.removeEventListener('focus', wake)
      window.removeEventListener('pointerdown', wake)
      window.removeEventListener('pointermove', stir)
      window.removeEventListener('keydown', wake)
    }
  }, [clock, thinking, mode, id, round])

  // A resposta das pretas não é gravada: ao reabrir, elas respondem de novo.
  useEffect(() => {
    if (status !== 'resposta') return
    const now = trainer.follow(session.moves)!
    const timer = setTimeout(() => {
      const next = { ...session, moves: [...session.moves, trainer.answer(now, session.round)] }
      const end = endOf(trainer.follow(next.moves)!)
      if (end) keep(next, end)
      else setSession(next)
    }, pace(now.lastMove))
    return () => clearTimeout(timer)
  }, [trainer, session, status])

  const line = miss?.line ?? []
  useEffect(() => {
    if (status !== 'errou' || shown >= line.length) return
    const last = shown > 0 ? line[shown - 1]! : attempt.lastMove
    const timer = setTimeout(() => setShown(shown + 1), pace(last))
    return () => clearTimeout(timer)
  }, [status, shown, line, attempt])

  const good = status === 'sua-vez' && session.hints > 2 ? trainer.good(attempt) : []
  const pointer = good[0]?.move.path

  return {
    drill,
    task,
    trainer,
    attempt,
    session,
    outcome,
    layout,
    /** O tabuleiro na tela: depois de um erro, segue os lances que o explicam. */
    scene: {
      board: line.slice(0, shown).reduce(boardAfter, attempt.board),
      lastMove: shown > 0 ? line[shown - 1]! : attempt.lastMove,
      ply: session.moves.length + shown,
      explained: shown >= line.length,
    },
    /** Casas das peças que a dica mostra e as casas do próximo lance. */
    pointed: pointer ? (session.hints > 3 ? [pointer[0]!] : [...new Set(good.map(({ move }) => move.path[0]!))]) : [],
    ringed: pointer && session.hints > 3 ? pointer.slice(1) : [],
    move(path: number[]) {
      if (status !== 'sua-vez') return
      const moves = [...session.moves, path]
      const after = trainer.follow(moves)
      if (!after) return
      setShown(0)
      const accepted = after.status === 'resposta' || after.status === 'certo'
      const late = session.late || after.status === 'lento'
      keep({ ...session, moves, late, ms: clock.read(), hints: accepted ? 0 : session.hints }, endOf(after))
    },
    hint() {
      const hints = Math.min(HINTS, session.hints + 1)
      // As dicas que mostram a peça e a casa partem do começo do lance: solta a captura pela metade.
      if (hints > 2) setLayout((n) => n + 1)
      keep({ ...session, hints, helped: Math.max(session.helped, hints), ms: clock.read() })
    },
    /** Volta para antes do lance que não serviu, sem perder os certos. */
    retry() {
      setLayout((n) => n + 1)
      setShown(0)
      keep({ ...session, moves: session.moves.slice(0, -1) })
    },
    next() {
      const saved = loadProgress().sessions[mode]
      if (saved && saved.round > session.round) return adopt(saved)
      setOutcome(null)
      lay(openNext(bank, mode, Date.now()).sessions[mode]!)
    },
  }
}
