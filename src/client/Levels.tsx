import type { Level } from '../offline/bot'
import { Cap } from './Cap'
import { OfflineNote } from './OfflineNote'
import { LEVEL_NAMES, nextMatch, savedMatch, saveMatch, soloPath } from './solo'

const CAPS: Record<Level, string> = { facil: 'w', medio: 'ww', dificil: 'W' }

function Tile({ level, go }: { level: Level; go(path: string): void }) {
  const saved = savedMatch(level)
  const going = saved !== null && saved.moves.length > 0 && !saved.game.result
  const open = () => {
    if (saved?.game.result) saveMatch(level, nextMatch(saved))
    go(soloPath(level))
  }
  return (
    <li>
      <a
        href={soloPath(level)}
        onClick={(event) => {
          event.preventDefault()
          open()
        }}
      >
        <span className="stack">
          {[...CAPS[level]].map((cell, i) => (
            <Cap key={i} cell={cell} />
          ))}
        </span>
        <strong>{LEVEL_NAMES[level]}</strong>
        <span>{going ? 'Continuar' : 'Começar'}</span>
      </a>
    </li>
  )
}

/** Os três níveis contra o computador, como três casas de um tabuleiro. */
export function Levels({ go }: { go(path: string): void }) {
  return (
    <section className="solo">
      <h2>Contra o computador</h2>
      <ul className="levels">
        <Tile level="facil" go={go} />
        <Tile level="medio" go={go} />
        <Tile level="dificil" go={go} />
      </ul>
      <OfflineNote />
    </section>
  )
}
