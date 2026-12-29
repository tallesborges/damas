import { parseCode } from '../shared/protocol'

/** Chaves: nome, salas online, uma partida por nível contra o computador (solo.ts), a Escola (school.ts) e o treino (training/progress.ts). */
const NAME = 'damas:nome'
const ROOMS = 'damas:salas'
const MAX_ROOMS = 12

export function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Navegação privada sem armazenamento: o jogo funciona, só não lembra do nome, da lista e das partidas.
  }
}

export const savedName = () => read(NAME) ?? ''
export const saveName = (name: string) => write(NAME, name.trim())

/** Códigos das salas em que este navegador tem assento, da mais recente para a mais antiga. */
export function savedRooms(): string[] {
  try {
    const list: unknown = JSON.parse(read(ROOMS) ?? '[]')
    return Array.isArray(list) ? list.filter((c) => typeof c === 'string' && parseCode(c) === c) : []
  } catch {
    return []
  }
}

export const rememberRoom = (code: string) =>
  write(ROOMS, JSON.stringify([code, ...savedRooms().filter((c) => c !== code)].slice(0, MAX_ROOMS)))

export const forgetRoom = (code: string) => write(ROOMS, JSON.stringify(savedRooms().filter((c) => c !== code)))
