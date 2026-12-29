/** Os seis fundamentos do treino, com os textos que não dependem da posição. */
export type ThemeId = 'iscas' | 'capturas' | 'centro' | 'armadilhas' | 'defesa' | 'finais'

export interface Theme {
  id: ThemeId
  name: string
  /** Uma linha, para escolher o que treinar. */
  about: string
  /** O que procurar no tabuleiro. É a primeira dica do treino e, no misto, a segunda. */
  look: string
  /** O que levar para a partida. Aparece depois de resolver. */
  keep: string
  /** Lições da Escola que ensinam o fundamento. */
  lessons: string[]
}

export const THEMES: Theme[] = [
  {
    id: 'iscas',
    name: 'Sacrifícios e iscas',
    about: 'Entregue uma peça para ganhar mais.',
    look: 'Que lance obriga uma preta a capturar? Veja onde ela cai e quem alcança essa casa.',
    keep: 'Quem é obrigado a capturar não escolhe onde parar. Você escolhe.',
    lessons: ['isca', 'porteiro', 'elas-escolhem', 'duas-por-duas', 'domino', 'varredura', 'tres-caminhos'],
  },
  {
    id: 'capturas',
    name: 'Capturas múltiplas',
    about: 'Leve várias de uma vez e pare no lugar certo.',
    look: 'Siga cada captura até o fim. Compare a casa onde a peça para e o que as pretas fazem depois.',
    keep: 'Antes de capturar, olhe a última casa do caminho.',
    lessons: ['dobradinha', 'carrossel', 'maioria', 'dama-na-curva', 'voce-escolhe'],
  },
  {
    id: 'centro',
    name: 'Controle do centro',
    about: 'Ocupe o meio do tabuleiro sem perder peça.',
    look: 'Quem chega ao centro com a casa de trás protegida? Confira também o que a peça deixa vazio.',
    keep: 'Peça no centro precisa de companhia: é a casa de trás que a segura.',
    lessons: ['dono-do-meio', 'costas-quentes'],
  },
  {
    id: 'armadilhas',
    name: 'Armadilhas',
    about: 'Um lance calmo, e toda resposta custa caro.',
    look: 'Procure um lance sem captura e sem entrega. Depois dele, siga cada resposta das pretas.',
    keep: 'A captura obrigatória e a falta de bons lances trabalham para você.',
    lessons: ['tocaia', 'sem-saida'],
  },
  {
    id: 'defesa',
    name: 'Defesa e proteção',
    about: 'Veja a ameaça antes que ela aconteça.',
    look: 'O que as pretas fariam se fosse a vez delas? Feche a casa, saia da mira ou prepare uma troca.',
    keep: 'Antes do seu plano, procure o plano das pretas.',
    lessons: ['pise-firme', 'costas-quentes', 'pouso'],
  },
  {
    id: 'finais',
    name: 'Finais com damas',
    about: 'Poucas peças e uma dama: ache a vitória.',
    look: 'De que casa a dama vigia mais caminhos? Veja para onde cada preta ainda pode ir.',
    keep: 'No final, a dama trabalha de longe. Encostar numa preta sem apoio é perigoso.',
    lessons: ['tocaia', 'varredura', 'grande-final', 'esquina'],
  },
]

export const themeOf = (id: ThemeId): Theme => THEMES.find((theme) => theme.id === id)!
export const parseTheme = (text: string): ThemeId | null => THEMES.find((theme) => theme.id === text)?.id ?? null
/** O fundamento que treina o que uma lição da Escola ensina. */
export const themeForLesson = (lesson: string): Theme | null => THEMES.find((theme) => theme.lessons.includes(lesson)) ?? null
