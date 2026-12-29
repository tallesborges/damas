import type { Color, Move, Result } from './rules'

export const NAME_MAX = 20
export const PASSWORD_MIN = 4
export const PASSWORD_MAX = 64
export const ROOM_DAYS = 30
/** Sem sinal do anfitrião por este tempo, a sala sai da lista. Dá para ir ao WhatsApp chamar alguém e voltar. */
export const LISTED_MINUTES = 5
/** Quem entrou sem encontrar o anfitrião, ou veio da lista, só pode liberar a vaga dele depois deste tempo. */
export const HELD_MINUTES = 10
/** Código de fechamento quando a pessoa sai da mesa de propósito, e não por queda de rede ou tela bloqueada. */
export const LEFT = 4000

const ALPHABET = '23456789abcdefghjkmnpqrstvwxyz'
export const CODE_LENGTH = 8

/** Código sem vogais nem caracteres parecidos (0/o, 1/l/i), com cerca de 39 bits de acaso. */
export function randomCode(): string {
  let code = ''
  while (code.length < CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte < 240 && code.length < CODE_LENGTH) code += ALPHABET[byte % 30]
    }
  }
  return code
}

/** Aceita o código com ou sem hífen, ou o link inteiro. */
export function parseCode(text: string): string | null {
  const tail = text.trim().split(/[?#]/)[0]!.split('/').filter(Boolean).at(-1) ?? ''
  const code = tail.toLowerCase().replace(/[\s-]/g, '')
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null
}

export const prettyCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`

export function cleanName(value: unknown): string {
  if (typeof value !== 'string') return ''
  const plain = value
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return [...plain].slice(0, NAME_MAX).join('').trim()
}

export interface PlayerView {
  name: string
  online: boolean
  wins: number
}

export interface RoomView {
  code: string
  locked: boolean
  you: Color
  players: Record<Color, PlayerView | null>
  round: number
  ply: number
  board: string
  turn: Color
  lastMove: Move | null
  result: Result | null
  /** Quem pediu revanche. */
  rematch: Color | null
  /** Lances que faltam para cada lado até o empate por contagem. Só aparece perto do fim. */
  drawIn: number | null
  lastActive: number
  /** A sala está na lista da página inicial, esperando alguém. */
  listed: boolean
  /** Já dá para liberar a vaga da outra pessoa. */
  mayRelease: boolean
}

/** O que uma pessoa com o link pode saber antes de entrar. Os nomes ficam entre quem tem assento. */
export interface RoomInfo {
  code: string
  locked: boolean
  full: boolean
  listed: boolean
  room: RoomView | null
}

/** Uma sala com vaga, como aparece na página inicial para qualquer visitante. Nunca leva nomes. */
export interface OpenRoom {
  code: string
  locked: boolean
  /** `false` quando o anfitrião saiu há pouco e ainda pode voltar. */
  here: boolean
}

export type ClientMessage =
  | { t: 'move'; round: number; ply: number; path: number[] }
  | { t: 'resign'; round: number }
  | { t: 'rematch'; round: number }
  | { t: 'release' }
  /** Tira a sala da lista da página inicial. */
  | { t: 'unlist' }
  | { t: 'sync' }

export type RefusedAction =
  | 'invalida'
  | 'fora-da-vez'
  | 'lance-ilegal'
  | 'desatualizada'
  | 'esperando'
  | 'encerrada'
  | 'conectada'
  | 'reservada'

export type ServerMessage = { t: 'room'; room: RoomView } | { t: 'refused'; why: RefusedAction; room: RoomView }

export type ApiError =
  | 'nome-obrigatorio'
  | 'senha-curta'
  | 'senha-obrigatoria'
  | 'senha-incorreta'
  | 'muitas-tentativas'
  | 'sala-cheia'
  | 'sala-inexistente'
  | 'pedido-invalido'
  | 'sem-cookie'
