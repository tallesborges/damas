/** O que o treinador diz: objetivo, dicas, explicação do erro e do acerto. Os números vêm do juiz. */
import { isKing } from '../../shared/rules'
import { calm, captures, type Option, type Task } from './solver'
import { themeOf, type ThemeId } from './themes'
import type { Attempt, Cause, Miss, Story, Trainer } from './trainer'

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`
const pieces = (n: number) => many(n, 'peça', 'peças')
const inMoves = (n: number) => (n === 1 ? 'em 1 lance' : `em até ${n} lances`)

/** O objetivo, sem dizer como chegar lá. É o mesmo texto no treino por fundamento e no misto. */
export function goalOf({ aim, need, within }: Task): { title: string; task: string; note: string } {
  const when = inMoves(within)
  const When = when[0]!.toUpperCase() + when.slice(1)
  switch (aim) {
    case 'win':
      return { title: 'Vença', task: `${When}, deixe as pretas sem peças ou sem lances.`, note: 'As brancas jogam.' }
    case 'gain':
      return {
        title: `Ganhe ${pieces(need)}`,
        task: `${When}, aumente o seu saldo em ${need}.`,
        note: 'Saldo é o que você captura menos o que perde, sem captura das pretas no fim. Vencer também vale.',
      }
    case 'crown':
      return { title: 'Faça uma dama', task: `${When}, sem deixar captura para as pretas no fim.`, note: 'As brancas jogam. Vencer também vale.' }
    case 'hold':
      return {
        title: 'Segure o jogo',
        task: `${within === 1 ? 'Faça 1 lance' : `Jogue ${within} lances`} sem ficar com peça a menos nem deixar as pretas fazerem dama.`,
        note: 'Uma troca igual vale.',
      }
    case 'centre':
      return {
        title: 'Tome o centro',
        task: `${When}, fique com ${pieces(need)} a mais que as pretas nas casas marcadas, em segurança.`,
        note: 'Em segurança: nos 2 lances seguintes, as pretas não ganham peça nem fazem dama.',
      }
  }
}

/** Dicas por lance: o que procurar, o que esperar do lance, a peça e a casa. */
export const HINTS = 4

function cue({ task }: Trainer, { board }: Attempt, { move, after }: Option): string {
  const given = captures(after, 'b')
  const from = board[move.path[0]!]!
  if (move.captures.length > 0) {
    return captures(board, 'w') > 1
      ? `O lance é uma captura de ${move.captures.length}. Siga cada caminho e olhe a última casa.`
      : 'O lance é uma captura. Olhe em que casa a peça para.'
  }
  if (from === 'w' && isKing(after[move.path.at(-1)!]!)) return 'Uma pedra sua está a um passo da última linha.'
  if (given > 0) {
    return task.aim === 'hold' || task.aim === 'centre'
      ? 'O lance deixa as pretas capturarem, e você captura de volta.'
      : `O lance entrega ${pieces(given)}. As pretas são obrigadas a capturar.`
  }
  if (task.aim === 'hold') return calm(board) ? 'O lance é calmo. Procure o que as pretas estão preparando.' : 'O lance não captura nem entrega: ele acaba com a ameaça.'
  if (task.aim === 'centre') return 'O lance é calmo. Quem chega precisa ter a casa de trás protegida.'
  return 'O lance é calmo: não captura nem entrega peça. Depois dele, toda resposta serve para você.'
}

export function hintText(theme: ThemeId, mixed: boolean, level: number, trainer: Trainer, attempt: Attempt): string {
  const good = trainer.good(attempt)
  if (level === 1) {
    return mixed ? 'Antes de mexer, olhe as capturas que existem agora. Depois, imagine a melhor resposta das pretas.' : themeOf(theme).look
  }
  if (level === 2) return (mixed ? `${themeOf(theme).name}. ` : '') + cue(trainer, attempt, good[0]!)
  if (level === 3) return new Set(good.map((o) => o.move.path[0])).size > 1 ? 'Qualquer peça com o anel serve.' : 'A peça com o anel é a que joga.'
  return good[0]!.move.path.length > 2
    ? 'Comece na peça com o anel e siga as casas com o anel, uma por vez.'
    : 'O próximo passo é este: da peça com o anel até a casa com o anel.'
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n).replace('-', '−'))

export function missText({ aim, need, within }: Task, { cause, facts, ring }: Miss): string {
  const { lost, won, given, total, replies, byKing } = facts
  const took = `As pretas levaram ${lost}.`
  const spot = ring === null ? '' : ' Veja a casa com o anel.'
  switch (cause) {
    case 'ameaca':
      return `As pretas já ameaçavam essa captura, e o seu lance não impediu. ${took}`
    case 'encostou':
      return byKing
        ? `Sua peça ficou na mira da dama, com casa livre atrás. ${took}${spot}`
        : `Sua peça encostou numa preta com a casa de trás vazia. ${took}${spot}`
    case 'caminho':
      return `Sua peça entrou no caminho de uma captura das pretas. ${took}${spot}`
    case 'abriu':
      return `Ao sair, sua peça deixou vazia a casa com o anel. Era ela que fechava o caminho. ${took}`
    case 'pouso':
      return `Você levou ${won}, mas parou ao alcance das pretas. ${took}${spot}`
    case 'sobrou':
      return `${won > 0 ? `Você levou ${won}, mas as` : 'As'} pretas capturaram em outro lugar e levaram ${lost}.${spot}`
    case 'golpe':
      return given > 0
        ? `Parece seguro, mas há um golpe: as pretas entregam ${given}, você é obrigado a capturar, e elas levam ${lost}.`
        : `Parece seguro, mas as pretas criam uma ameaça que já não tem defesa. Elas levam ${lost}.`
    case 'conta':
      if (aim === 'hold' || aim === 'centre') return `A troca não fechou: o seu saldo ficou em ${signed(total)}.`
      return aim === 'gain'
        ? `Você entregou ${lost} e recuperou ${won}. O saldo ficou em ${signed(total)}, e o objetivo pede +${need}.`
        : `Você entregou ${lost} e recuperou ${won}, mas o objetivo não sai ${inMoves(within)}.`
    case 'coroa':
      return 'As pretas chegaram à última linha e fizeram dama.'
    case 'centro':
      return 'O lance é seguro, mas não garante a vantagem pedida nas casas marcadas.'
    case 'livre': {
      const lost = `com esta ${aim === 'win' ? `a vitória ${inMoves(within)} escapa` : `o objetivo não sai ${inMoves(within)}`}`
      return replies === 1 ? `As pretas só tinham uma resposta, e ${lost}.` : `Sobrou saída para as pretas: elas tinham ${replies} respostas, e ${lost}.`
    }
  }
}

export const lateText = ({ within }: Task) => `Também chega lá, mas com um lance a mais. O objetivo é ${inMoves(within)}. Isto não conta como erro.`

/** O conselho para o erro que mais se repete, na página do treino. */
export const ADVICE: Record<Cause, string> = {
  ameaca: 'Seu erro mais comum: não ver a ameaça que já estava no tabuleiro. Comece por ela.',
  encostou: 'Seu erro mais comum: encostar numa preta com a casa de trás vazia.',
  caminho: 'Seu erro mais comum: entrar no caminho de uma captura longa. Siga os saltos das pretas até o fim.',
  abriu: 'Seu erro mais comum: tirar a peça que protegia outra. Veja o que ela deixa vazio.',
  pouso: 'Seu erro mais comum: parar a captura ao alcance das pretas. Olhe a última casa.',
  sobrou: 'Seu erro mais comum: olhar só para a peça que joga. Confira as outras também.',
  golpe: 'Seu erro mais comum: não ver o golpe em que as pretas entregam para levar mais.',
  conta: 'Seu erro mais comum: entregar sem contar o que volta. Some até o fim.',
  livre: 'Seu erro mais comum: deixar saída para as pretas. Antes de jogar, siga cada resposta delas.',
  coroa: 'Seu erro mais comum: esquecer a preta que está perto de virar dama.',
  centro: 'Seu erro mais comum: jogar seguro, mas longe do centro.',
}

function told(theme: ThemeId, { aim }: Task, story: Story): string {
  const { lost, won, most, replies, legal, good, crowned, over, centre, quiet, fled, shut, moves } = story
  const only = `${good === 1 ? 'Só 1 dos' : `${good} dos`} ${legal} lances ${good === 1 ? 'servia' : 'serviam'}.`
  const result = over ? ` e deixou as pretas sem ${over === 'sem-lances' ? 'lances' : 'peças'}` : crowned ? ' e fez uma dama' : ''
  if (over && (aim === 'hold' || aim === 'centre')) return `Você foi além e deixou as pretas sem ${over === 'sem-lances' ? 'lances' : 'peças'}. ${only}`
  if (theme === 'centro') {
    const held = `No centro: ${many(centre.white, 'branca', 'brancas')} e ${many(centre.black, 'preta', 'pretas')}`
    return `${held}${lost > 0 ? ', depois de uma troca que não custou peça' : ', e as pretas não ganham peça em seguida'}. ${only}`
  }
  if (aim === 'hold') {
    if (lost > 0 && won > 0) return `Troca de ${won} por ${lost}: o saldo não caiu. ${only}`
    if (fled) return `Você tirou a peça da mira sem abrir outra captura. ${only}`
    if (shut) return `Você ocupou a casa onde a preta cairia. Sem casa livre, não há captura. ${only}`
    return `Nada ficou ao alcance das pretas. ${only}`
  }
  if (theme === 'armadilhas' && quiet) {
    const fate = replies === 1 ? 'As pretas só tinham uma resposta, e ela' : `As pretas tinham ${replies} respostas, e`
    const end = aim === 'win' ? (replies === 1 ? 'perdia o jogo' : 'todas perdiam o jogo') : replies === 1 ? 'não escapava' : 'nenhuma escapava'
    return `${fate} ${end}. ${only}`
  }
  if (theme === 'finais') return `Vitória em ${many(moves, 'lance', 'lances')}${over === 'sem-lances' ? ': sobrou preta, mas sem lance' : ''}. ${only}`
  const given = lost > 0 ? `entregou ${lost}${won > 0 ? (result ? ', ' : ' e ') : ''}` : ''
  const taken = won > 0 ? `levou ${won}${most > 1 && won > most ? `, ${most} no mesmo lance` : ''}` : ''
  return `Você ${given}${taken}${result}. ${only}`
}

/** Depois de resolver: o que aconteceu, com o nome do padrão no misto, e o que levar para a partida. */
export function praise(theme: ThemeId, mixed: boolean, task: Task, story: Story): { what: string; keep: string } {
  const { name, keep } = themeOf(theme)
  const what = told(theme, task, story)
  return { what: mixed ? `O padrão: ${name.toLowerCase()}. ${what}` : what, keep }
}
