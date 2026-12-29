import type { Level } from '../offline/bot'
import { drawIn } from '../shared/rules'
import { Careful, MatchTable, type MatchView } from './MatchTable'
import { ending, turnHint } from './messages'
import { OfflineNote } from './OfflineNote'
import { LEVEL_NAMES, soloPlayers } from './solo'
import { savedName } from './storage'
import { useSolo } from './useSolo'

/** Partida contra o computador. Não fala com o servidor. */
export function SoloTable({ level, onLeave, onRules }: { level: Level; onLeave(): void; onRules(): void }) {
  const { match, thinking, stuck, move, resign, again, retry } = useSolo(level)
  const { you, round, game } = match
  const view: MatchView = {
    ...game,
    you,
    round,
    players: soloPlayers(match, savedName()),
    drawIn: drawIn(game),
  }
  const end = ending(view, 'O computador')
  const blocked = end
    ? 'A partida acabou. Toque em “Jogar de novo”.'
    : thinking
      ? 'Agora é a vez do computador.'
      : null

  return (
    <MatchTable
      view={view}
      back="Início"
      label={LEVEL_NAMES[level]}
      blocked={blocked}
      onMove={move}
      onLeave={onLeave}
      onRules={onRules}
    >
      {(notice) => (
        <>
          <div aria-live="polite">
            <h2>{end ? end.title : thinking ? 'Vez do computador' : 'Sua vez'}</h2>
            {stuck && thinking ? (
              <div className="buttons">
                <button type="button" className="button" onClick={retry}>
                  Tentar de novo
                </button>
                <p className="hint">O computador não carregou. Confira a internet.</p>
              </div>
            ) : (
              <p className="hint">{notice ?? end?.detail ?? turnHint(view, 'Pensando.')}</p>
            )}
            {end && (
              <div className="buttons">
                <button type="button" className="button" onClick={again}>
                  Jogar de novo
                </button>
                <p className="hint">As cores trocam na próxima.</p>
              </div>
            )}
          </div>
          {!end && (
            <div className="extras">
              <Careful key={round} label="Desistir" question="Desistir desta partida?" yes="Desistir" onYes={resign} />
            </div>
          )}
          <OfflineNote more="A partida fica guardada." />
        </>
      )}
    </MatchTable>
  )
}
