import { DurableObject } from 'cloudflare:workers'
import { LISTED_MINUTES, type OpenRoom } from '../shared/protocol'
import type { Env } from './index'

/** Só existe um Lobby, com este nome. */
export const LOBBY = 'salas'

const LISTED_FOR = LISTED_MINUTES * 60_000
/** O anfitrião dá sinal a cada 40 s, ou a cada 2 min em segundo plano. */
const HERE_FOR = 150_000
const MOST = 30

/**
 * A lista de salas com vaga da página inicial. Guarda só o que a lista mostra, sem nomes. Cada sala
 * avisa quando entra, dá sinal e sai; se um aviso se perder, o prazo tira a sala daqui.
 */
export class Lobby extends DurableObject<Env> {
  private sql = this.ctx.storage.sql

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS waiting (
        code TEXT PRIMARY KEY, locked INTEGER NOT NULL, here INTEGER NOT NULL, seen INTEGER NOT NULL, since INTEGER NOT NULL,
        closed INTEGER NOT NULL DEFAULT 0
      ) WITHOUT ROWID`,
    )
  }

  /** `seen` é o último sinal do anfitrião; `here`, se ele ainda está na sala. */
  async show(code: string, locked: boolean, here: boolean, seen: number) {
    this.prune()
    this.sql.exec(
      `INSERT INTO waiting (code, locked, here, seen, since) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (code) DO UPDATE SET here = excluded.here, seen = excluded.seen WHERE closed = 0`,
      code,
      Number(locked),
      Number(here),
      seen,
      Date.now(),
    )
  }

  /** Com `forever`, a sala fica marcada até o prazo passar, para um aviso atrasado não a trazer de volta. */
  async hide(code: string, forever: boolean) {
    if (!forever) return void this.sql.exec('DELETE FROM waiting WHERE code = ? AND closed = 0', code)
    this.sql.exec(
      `INSERT INTO waiting (code, locked, here, seen, since, closed) VALUES (?, 0, 0, ?, 0, 1)
       ON CONFLICT (code) DO UPDATE SET closed = 1, seen = excluded.seen`,
      code,
      Date.now(),
    )
  }

  /** Primeiro as salas com o anfitrião presente, da mais nova para a mais antiga. */
  async list(): Promise<OpenRoom[]> {
    this.prune()
    const rows = this.sql.exec<{ code: string; locked: number; present: number }>(
      `SELECT code, locked, here AND seen > ? AS present FROM waiting WHERE closed = 0 ORDER BY present DESC, since DESC LIMIT ?`,
      Date.now() - HERE_FOR,
      MOST,
    )
    return [...rows].map(({ code, locked, present }) => ({ code, locked: locked === 1, here: present === 1 }))
  }

  private prune() {
    this.sql.exec('DELETE FROM waiting WHERE seen <= ?', Date.now() - LISTED_FOR)
  }
}
