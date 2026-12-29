/** Web Worker: pensa fora da tela, para o tabuleiro não travar. Uma pergunta, uma resposta. */
import type { Game } from '../shared/rules'
import { type Level, think } from './bot'

export interface Question {
  game: Game
  level: Level
}

onmessage = (event: MessageEvent<Question>) => postMessage(think(event.data.game, event.data.level).path)
