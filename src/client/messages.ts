import { legalMoves, type Refusal } from '../shared/rules'
import type { Failure } from './api'
import type { MatchView } from './MatchTable'

export const FAILURES: Record<Failure, string> = {
  'nome-obrigatorio': 'Escreva seu nome.',
  'senha-curta': 'A senha precisa de pelo menos 4 caracteres.',
  'senha-obrigatoria': 'Escreva a senha da sala.',
  'senha-incorreta': 'Senha incorreta. Confira com quem criou a sala.',
  'muitas-tentativas': 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.',
  'sala-cheia': 'Outra pessoa acabou de ocupar a vaga.',
  'sala-inexistente': 'Essa sala não existe.',
  'pedido-invalido': 'Não deu certo. Recarregue a página e tente de novo.',
  'sem-cookie': 'Seu navegador está bloqueando cookies, e a sala precisa deles para guardar seu lugar. Libere e tente de novo.',
  'sem-conexao': 'Sem conexão. Confira a internet e tente de novo.',
}

const pieces = (n: number) => (n === 1 ? '1 peça' : `${n} peças`)

/** `unmarked`: na Escola, o tabuleiro não marca as peças e casas da captura. */
export function explain(refusal: Refusal, about: 'peca' | 'casa', unmarked = false): string {
  switch (refusal.why) {
    case 'casa-clara':
      return 'As peças andam só nas casas escuras.'
    case 'ocupada':
      return 'Já tem uma peça nessa casa.'
    case 'para-tras':
      return 'Pedra não anda para trás. Para trás, ela só captura.'
    case 'uma-casa':
      return 'Pedra anda uma casa por vez.'
    case 'diagonal':
      return 'As peças andam só na diagonal.'
    case 'bloqueado':
      return 'O caminho até essa casa está bloqueado.'
    case 'sem-saida':
      return 'Essa peça está sem saída agora.'
    case 'captura-obrigatoria':
      if (unmarked) {
        return about === 'peca'
          ? 'A captura é obrigatória, e essa peça não captura agora. Procure outra.'
          : 'A captura é obrigatória. Procure onde a peça cai depois de saltar uma preta.'
      }
      return about === 'peca'
        ? 'A captura é obrigatória. Jogue com uma peça marcada.'
        : 'A captura é obrigatória. Vá para uma casa marcada.'
    case 'maioria':
      return `Lei da maioria: você precisa capturar ${pieces(refusal.most)}. Por aí ${
        refusal.here === 1 ? 'sai' : 'saem'
      } só ${refusal.here}.`
    case 'continue':
      return 'Termine a captura: ainda tem peça para levar.'
  }
}

const captureHint = (n: number) =>
  n === 1 ? 'Captura obrigatória.' : `Captura obrigatória: ${n} peças no mesmo lance.`

/** A dica embaixo da vez. `waiting` aparece quando a vez é do outro lado. */
export function turnHint({ board, turn, you, ply, drawIn }: MatchView, waiting: string): string {
  if (drawIn !== null) return `Empate em ${drawIn === 1 ? '1 lance' : `${drawIn} lances`} de cada lado.`
  if (turn !== you) return waiting
  const most = legalMoves(board, turn)[0]?.captures.length ?? 0
  if (most > 0) return captureHint(most)
  return ply < 2 ? 'Toque em uma peça e depois na casa marcada.' : ''
}

export function ending({ result, you }: MatchView, rival: string): { title: string; detail: string } | null {
  if (!result) return null
  if (result.winner === null) {
    const detail = {
      'vinte-lances': 'Foram 20 lances seguidos de damas, sem captura.',
      'final-empatado': 'Pela regra oficial, este final é empate depois de 5 lances.',
      repeticao: 'A mesma posição apareceu três vezes.',
    }[result.reason as string]
    return { title: 'Empate', detail: detail ?? '' }
  }
  const won = result.winner === you
  const detail = {
    'sem-pecas': won ? 'Você capturou todas as peças.' : 'Suas peças acabaram.',
    'sem-lances': won ? `${rival} ficou sem lances.` : 'Você ficou sem lances.',
    desistencia: won ? `${rival} desistiu.` : 'Você desistiu.',
  }[result.reason as string]
  return { title: won ? 'Você venceu!' : `${rival} venceu`, detail: detail ?? '' }
}
