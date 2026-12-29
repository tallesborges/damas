/**
 * As lições da Escola. Aqui só há posições e textos: quem decide se um lance serve é o motor de
 * regras, em judge.ts. Por isso toda solução equivalente vale, sem lista de respostas.
 */

/** O que o último lance das brancas precisa cumprir. Vazio: qualquer lance legal serve. */
export interface Goal {
  /** Terminar em uma destas casas. */
  land?: string[]
  /** Capturar pelo menos tantas peças. */
  take?: number
  /** Virar dama. */
  crown?: true
  /** Não deixar captura para as pretas. */
  safe?: true
  /** Deixar as pretas sem peças ou sem lances. */
  win?: true
}

export interface Lesson {
  id: string
  title: string
  /** O conceito, antes do primeiro lance. */
  intro: string
  task: string
  /** Casas separadas por espaço; `D` antes da casa é dama. */
  white: string
  black: string
  goal: Goal
  /** Em quantos lances das brancas o objetivo sai, respondam as pretas o que responderem. */
  within: number
  /** Só as brancas jogam. */
  solo?: true
  /** O tabuleiro não marca onde a captura cai: achar é o exercício. */
  blind?: true
  /** Duas dicas para cada lance das brancas. As seguintes, que mostram a peça e a casa, vêm do motor. */
  hints: [string, string][]
  /** Por lance das brancas: por que um lance legal não serve. Sem entregar a resposta. */
  misses?: Record<string, string>[]
  done: string
}

export interface Chapter {
  title: string
  /** Vale para todas as lições do capítulo. */
  blind?: true
  lessons: Lesson[]
}

const FREE = 'Nenhuma preta é obrigada a capturar, e a armadilha não funciona.'
const ESCAPE = 'Nenhuma preta é obrigada a capturar, e elas escapam.'
const OFF_CENTER = 'O lance é seguro, mas não chega a uma casa marcada.'
const UNWATCHED = 'Dali a dama não vigia tudo: uma preta andou sem ser capturada.'
const MISSED_DOOR = 'O porteiro saiu, mas a coroa ficou para depois e não sai a tempo.'
const LEFT_BEHIND = 'Você encostou numa preta e deixou vazia a casa de trás. Ela captura.'

export const CHAPTERS: Chapter[] = [
  {
    title: 'Primeiros passos',
    lessons: [
      {
        id: 'primeiro-passo',
        title: 'O primeiro passo',
        intro: 'A pedra anda uma casa na diagonal, sempre para a frente.',
        task: 'Você joga com as brancas. Toque numa pedra e depois numa casa marcada.',
        white: 'a1 c1 e1 g1 b2 d2 f2 h2 a3 c3 e3 g3',
        black: 'b8 d8 f8 h8 a7 c7 e7 g7 b6 d6 f6 h6',
        goal: {},
        within: 1,
        hints: [['Olhe a fileira da frente.', 'As pedras de trás esperam: as da frente estão no caminho.']],
        done: 'Nem toda pedra pode sair agora, mas o seu lance já abriu caminho para outra.',
      },
      {
        id: 'zigue-zague',
        title: 'Zigue-zague',
        intro: 'Pedra não volta. Vale planejar o caminho antes de andar.',
        task: 'Leve a pedra até a casa marcada em 4 lances. Aqui só você joga.',
        white: 'c1',
        black: '',
        solo: true,
        goal: { land: ['e5'] },
        within: 4,
        hints: [
          ['Conte as colunas: a casa marcada está duas para a direita.', 'Em 4 passos, quantos precisam ir para a direita e quantos para a esquerda?'],
          ['Ainda dá para chegar.', 'Compare a coluna da pedra com a coluna da casa marcada.'],
          ['Ainda dá para chegar.', 'Compare a coluna da pedra com a coluna da casa marcada.'],
          ['Falta um passo.', 'A casa marcada está encostada na pedra.'],
        ],
        done: 'Três passos para a direita e um para a esquerda, em qualquer ordem.',
      },
      {
        id: 'transito',
        title: 'Trânsito parado',
        intro: 'Casa ocupada fecha o caminho.',
        task: 'Só uma pedra branca tem saída. Encontre.',
        white: 'a1 a3 b2 c3 b4 a5',
        black: 'b6 c7 d4 e5',
        goal: {},
        within: 1,
        hints: [
          [
            'Para cada pedra, olhe as duas casas da frente.',
            'Muitas estão presas pelas próprias companheiras. Procure uma casa vazia no meio da confusão.',
          ],
        ],
        done: 'Pedra presa não está perdida: ela espera o caminho abrir.',
      },
    ],
  },
  {
    title: 'Capturas',
    lessons: [
      {
        id: 'pula',
        title: 'Pula!',
        intro: 'Para capturar, salte a peça vizinha e caia na casa livre logo atrás dela.',
        task: 'Capture a pedra preta.',
        white: 'c3',
        black: 'd4',
        goal: { take: 1 },
        within: 1,
        hints: [['As duas peças estão encostadas na diagonal.', 'A casa logo atrás da preta está livre.']],
        done: 'A peça saltada sai do tabuleiro.',
      },
      {
        id: 'captura-primeiro',
        title: 'A captura vem primeiro',
        intro: 'Se dá para capturar, tem de capturar. Mesmo quando outro lance parece melhor.',
        task: 'Uma pedra está a um passo da última linha. Mas qual lance a regra permite agora?',
        white: 'g7 c3',
        black: 'd4 a7',
        goal: { take: 1 },
        within: 1,
        hints: [
          ['Antes de correr, procure capturas no tabuleiro todo.', 'Há uma preta encostada numa branca, com a casa de trás livre.'],
        ],
        done: 'A captura vem primeiro. A última linha fica para depois.',
      },
      {
        id: 'marcha-re',
        title: 'Marcha a ré',
        intro: 'A pedra só anda para a frente, mas captura também para trás.',
        task: 'Ache a captura.',
        blind: true,
        white: 'e5',
        black: 'd6 c7 f4',
        goal: { take: 1 },
        within: 1,
        hints: [
          ['Na frente há uma preta protegida: a casa atrás dela está ocupada.', 'Olhe em volta da pedra, nas quatro diagonais.'],
        ],
        done: 'Para trás a pedra não anda, mas captura.',
      },
      {
        id: 'duas-portas',
        title: 'Duas portas',
        intro: 'Às vezes há mais de uma captura. Antes de pular, veja quem espera do outro lado.',
        task: 'Capture sem ser capturado em seguida.',
        white: 'e3',
        black: 'd4 f4 h6',
        goal: { take: 1, safe: true },
        within: 1,
        hints: [['Imagine sua pedra já na casa de chegada.', 'Alguma preta fica encostada nela, com casa livre do outro lado?']],
        misses: [{ 'e3xg5': 'A captura vale, mas a preta da beirada captura de volta.' }],
        done: 'Você capturou e ficou em segurança.',
      },
    ],
  },
  {
    title: 'A dama',
    lessons: [
      {
        id: 'coroacao',
        title: 'Coroação',
        intro: 'A pedra que termina o lance na última linha vira dama.',
        task: 'Faça sua primeira dama.',
        white: 'e7',
        black: 'a5',
        goal: { crown: true },
        within: 1,
        hints: [['A última linha é a de cima.', 'Falta só um passo.']],
        done: 'Virou dama! Agora ela anda quantas casas livres quiser, para a frente e para trás.',
      },
      {
        id: 'guarda',
        title: 'O guarda',
        intro: 'Uma preta ficou de guarda na última linha.',
        task: 'Faça uma dama em 2 lances.',
        white: 'b6',
        black: 'd8',
        goal: { crown: true },
        within: 2,
        hints: [
          ['O guarda captura quem encosta nele e deixa livre a casa de trás.', 'Nem sempre o caminho do meio é o mais seguro.'],
          ['O caminho está livre.', 'Falta um passo até a última linha.'],
        ],
        misses: [{ 'b6-c7': 'Você encostou no guarda e deixou vazia a casa de onde saiu. Ele captura.' }],
        done: 'Passou pelo guarda e virou dama!',
      },
      {
        id: 'esquina',
        title: 'A esquina',
        intro: 'A dama desliza pela diagonal, quantas casas livres quiser.',
        task: 'Leve a dama à casa marcada em 2 lances. Aqui só você joga.',
        white: 'Da1',
        black: '',
        solo: true,
        goal: { land: ['h2'] },
        within: 2,
        hints: [
          ['A dama precisa fazer uma curva no meio do caminho.', 'Comece pelo fim: de quais casas se chega ao destino em um lance?'],
          ['Agora é uma linha reta.', 'A casa marcada está na mesma diagonal da dama.'],
        ],
        done: 'As duas diagonais se cruzam numa casa só, e era ali a curva.',
      },
      {
        id: 'pouso',
        title: 'Escolha o pouso',
        intro: 'A dama captura de longe e escolhe em que casa livre parar depois da peça.',
        task: 'Capture e pare numa casa segura.',
        white: 'Da1',
        black: 'd4 f8 c7 d6',
        goal: { take: 1, safe: true },
        within: 1,
        hints: [
          [
            'Há quatro casas para pousar. Nem todas são seguras.',
            'Em cada pouso, veja se há uma preta encostada com casa livre do outro lado da dama.',
          ],
        ],
        misses: [
          {
            'a1xe5': 'Uma preta fica encostada na dama, com casa livre do outro lado. Ela captura.',
            'a1xg7': 'O guarda da última linha alcança a dama nessa casa.',
          },
        ],
        done: 'Pouso seguro! Escolher onde parar faz parte da captura.',
      },
      {
        id: 'passou-reto',
        title: 'Passou reto',
        intro: 'A pedra só vira dama quando o lance termina na última linha.',
        task: 'Capture as duas e repare: a pedra vira dama?',
        blind: true,
        white: 'b6',
        black: 'c7 e7',
        goal: { take: 2 },
        within: 1,
        hints: [['Depois da primeira captura, olhe para trás.', 'A captura só acaba quando não há mais peça para levar.']],
        done: 'Continua pedra! Ela passou pela última linha, mas o lance terminou mais abaixo.',
      },
    ],
  },
  {
    title: 'Combos',
    blind: true,
    lessons: [
      {
        id: 'dobradinha',
        title: 'Dobradinha',
        intro: 'Se depois de um salto der para saltar de novo, a mesma peça continua. Daqui em diante, ache você onde ela cai.',
        task: 'Capture duas no mesmo lance.',
        white: 'c3',
        black: 'd4 d6',
        goal: { take: 2 },
        within: 1,
        hints: [['Faça o primeiro salto na imaginação e olhe em volta.', 'Depois do primeiro salto há outra preta encostada.']],
        done: 'Duas de uma vez! O lance só termina quando a captura acaba.',
      },
      {
        id: 'carrossel',
        title: 'Carrossel',
        intro: 'Uma pedra, quatro saltos.',
        task: 'Dê a volta completa e leve as quatro pretas.',
        white: 'c3',
        black: 'd4 f4 f2 d2',
        goal: { take: 4 },
        within: 1,
        hints: [['Os dois sentidos funcionam.', 'Cada salto termina encostado na próxima preta.']],
        done: 'Volta completa! A pedra terminou na casa em que começou.',
      },
      {
        id: 'maioria',
        title: 'A lei da maioria',
        intro: 'Quando há mais de uma captura, vale a que leva mais peças.',
        task: 'Duas pedras encostam em pretas. Qual delas a regra obriga a jogar?',
        white: 'h4 c3',
        black: 'g5 d4 d6',
        goal: { take: 2 },
        within: 1,
        hints: [['Conte até o fim: quantas peças cada uma leva?', 'Um salto pode abrir outro.']],
        done: 'Duas é mais que uma. A regra obriga a captura maior.',
      },
      {
        id: 'dama-ou-pedras',
        title: 'Uma dama ou duas pedras?',
        intro: 'Na lei da maioria, só a quantidade conta. Dama e pedra contam igual.',
        task: 'De um lado, uma dama preta. Do outro, duas pedras. Qual captura vale?',
        white: 'c3 De1',
        black: 'b4 b6 Df2',
        goal: { take: 2 },
        within: 1,
        hints: [['Esqueça a coroa e conte peças.', 'Siga cada captura até o fim antes de decidir.']],
        done: 'Duas pedras contam mais que uma dama.',
      },
      {
        id: 'dama-na-curva',
        title: 'Dama na curva',
        intro: 'No meio da captura, a dama precisa parar onde consiga continuar.',
        task: 'Capture as duas com a dama.',
        white: 'Da1',
        black: 'd4 g5',
        goal: { take: 2 },
        within: 1,
        hints: [
          [
            'Depois da primeira captura, só uma casa de parada serve.',
            'Da parada, a outra preta precisa estar na mesma diagonal, com casa livre atrás.',
          ],
        ],
        done: 'A parada certa abriu a segunda captura.',
      },
      {
        id: 'voce-escolhe',
        title: 'Empatou, você escolhe',
        intro: 'Quando duas capturas empatam no maior número de peças, a escolha é sua.',
        task: 'Os dois caminhos levam duas peças. Escolha o que termina em segurança.',
        white: 'c3',
        black: 'd4 f6 b4 b6 d8',
        goal: { take: 2, safe: true },
        within: 1,
        hints: [['Olhe a casa final de cada caminho.', 'Há um guarda na última linha. Quem ele alcança?']],
        misses: [{ 'c3xa5xc7': 'Levou duas, mas parou encostado no guarda. Ele captura.' }],
        done: 'Mesma quantidade, final melhor. Aqui a regra deixa você pensar.',
      },
    ],
  },
  {
    title: 'Estratégia',
    blind: true,
    lessons: [
      {
        id: 'pise-firme',
        title: 'Pise firme',
        intro: 'Antes de soltar a peça, pergunte: alguém pode me capturar aí?',
        task: 'Faça um lance em que as pretas não capturem nada.',
        white: 'd4 h2 c1',
        black: 'b6 f6',
        goal: { safe: true },
        within: 1,
        hints: [
          ['Imagine cada pedra na casa nova e procure pretas encostadas nela.', 'A pedra mais avançada não é obrigada a andar.'],
        ],
        misses: [{ 'd4-c5': LEFT_BEHIND, 'd4-e5': LEFT_BEHIND }],
        done: 'Lance seguro! Às vezes o melhor é trazer as pedras de trás.',
      },
      {
        id: 'costas-quentes',
        title: 'Costas quentes',
        intro: 'Se a casa atrás da sua peça está ocupada, ninguém salta por ali.',
        task: 'Uma pedra sua está ameaçada. Faça um lance que acabe com a ameaça.',
        white: 'd4 b2 g1',
        black: 'e5 f6 b6',
        goal: { safe: true },
        within: 1,
        hints: [['Se uma preta saltar, em que casa ela cai?', 'Ela só captura se essa casa estiver livre.']],
        misses: [
          {
            'd4-c5': 'Fugiu de uma preta e encostou em outra, que captura.',
            'b2-a3': 'A casa atrás da pedra ameaçada continua livre. As pretas capturam.',
            'g1-f2': 'A ameaça continuou, e as pretas levaram duas de uma vez.',
            'g1-h2': 'A ameaça continuou, e as pretas levaram duas de uma vez.',
          },
        ],
        done: 'Costas quentes! Sem casa para cair, a preta não captura.',
      },
      {
        id: 'dono-do-meio',
        title: 'Dono do meio',
        intro: 'No meio, a pedra costuma ter mais saídas que na beirada.',
        task: 'Ponha uma pedra numa das casas marcadas, sem ser capturado em seguida.',
        white: 'a3 c3 e3 g3',
        black: 'b6 d6 g5',
        goal: { land: ['c5', 'e5', 'd4', 'f4'], safe: true },
        within: 1,
        hints: [['Há mais de uma resposta certa.', 'Se duas pedras chegam à mesma casa, veja o que cada uma deixa vazio atrás.']],
        misses: [
          {
            'e3-f4': 'A casa é boa, mas ficou vazia a casa de trás. A preta captura.',
            'a3-b4': OFF_CENTER,
            'c3-b4': OFF_CENTER,
            'g3-h4': OFF_CENTER,
          },
        ],
        done: 'No meio há dois caminhos para a frente. Na beirada, só um.',
      },
      {
        id: 'sem-saida',
        title: 'Sem saída',
        intro: 'Também vence quem deixa o outro sem lances.',
        task: 'Vença em 1 lance, sem capturar.',
        white: 'a3 c3',
        black: 'a5',
        goal: { win: true },
        within: 1,
        hints: [['A preta está na beirada: só tem um caminho.', 'Não basta tapar a casa. Quem tapa precisa ficar protegido.']],
        misses: [
          {
            'c3-b4': 'Tapou o caminho, mas ficou vazia a casa de trás. A preta captura.',
            'c3-d4': 'A preta ainda tem para onde ir.',
          },
        ],
        done: 'Vitória! Sobrou uma preta, mas ela não tem para onde ir.',
      },
      {
        id: 'isca',
        title: 'A isca',
        intro: 'A captura é obrigatória para as pretas também. Dá para usar isso.',
        task: 'Entregue uma pedra e vença em 2 lances.',
        white: 'd4 c3 e3',
        black: 'g7 g3',
        goal: { win: true },
        within: 2,
        hints: [
          ['Que lance obriga uma preta a capturar?', 'Depois da captura, veja onde a preta cai e quem alcança essa casa.'],
          ['Agora a captura é sua.', 'Leve todas até o fim.'],
        ],
        misses: [{ 'd4-c5': ESCAPE, 'd4-e5': ESCAPE, 'c3-b4': ESCAPE }],
        done: 'Entregou uma, levou duas e venceu!',
      },
      {
        id: 'porteiro',
        title: 'O porteiro',
        intro: 'Uma preta tapa a porta da última linha.',
        task: 'Faça uma dama em 2 lances, joguem as pretas o que jogarem.',
        white: 'a7 d6 f2',
        black: 'b8 d4',
        goal: { crown: true },
        within: 2,
        hints: [
          ['A pedra da beirada só não vira dama porque a casa está ocupada.', 'O que obriga uma preta a sair do lugar?'],
          ['O porteiro saiu.', 'Quem está a um passo da última linha?'],
        ],
        misses: [
          {
            'd6-e7': 'As pretas ofereceram uma pedra. Você é obrigado a capturar, e a coroa não sai a tempo.',
            'f2-e3': 'As pretas capturaram, e o porteiro continua no lugar.',
            'f2-g3': 'O porteiro continua no lugar, e a coroa não sai a tempo.',
          },
          { 'f2-e3': MISSED_DOOR, 'f2-g3': MISSED_DOOR },
        ],
        done: 'O porteiro teve de capturar, e a porta ficou aberta!',
      },
      {
        id: 'elas-escolhem',
        title: 'Elas escolhem',
        intro: 'Uma boa armadilha funciona com qualquer resposta.',
        task: 'Entregue uma pedra. Depois leve duas ou mais, em segurança.',
        white: 'b4 d2 c1 g1',
        black: 'f8 b6 d4 f4',
        goal: { take: 2, safe: true },
        within: 2,
        hints: [
          ['Procure uma casa em que as duas pretas do meio possam capturar.', 'Para cada captura delas, confira quem responde.'],
          ['Agora a captura é sua.', 'Siga o salto até o fim.'],
        ],
        misses: [
          {
            'd2-c3': 'As pretas capturaram, mas a sua resposta leva só uma.',
            'b4-a5': FREE,
            'b4-c5': FREE,
            'c1-b2': FREE,
            'g1-f2': FREE,
            'g1-h2': FREE,
          },
        ],
        done: 'As duas escolhas tinham resposta. Jogue de novo para ver a outra.',
      },
    ],
  },
  {
    title: 'Desafios',
    blind: true,
    lessons: [
      {
        id: 'duas-por-duas',
        title: 'Duas por duas',
        intro: 'Às vezes vale entregar duas.',
        task: 'Vença em 2 lances.',
        white: 'f4 h4 c3',
        black: 'e7 c5',
        goal: { win: true },
        within: 2,
        hints: [
          ['A captura das pretas também continua enquanto houver peça.', 'Imagine onde a preta para depois do segundo salto.'],
          ['Agora a captura é sua.', 'Leve todas até o fim.'],
        ],
        misses: [{ 'c3-b4': 'A preta capturou uma só e parou na beirada, longe das suas pedras.' }],
        done: 'Elas levaram duas. Você levou duas e venceu!',
      },
      {
        id: 'tocaia',
        title: 'Dama de tocaia',
        intro: 'Nem toda vitória começa com captura.',
        task: 'Vença em até 3 lances.',
        white: 'c5 De3',
        black: 'c7 f6',
        goal: { win: true },
        within: 3,
        hints: [
          ['As pretas são obrigadas a jogar. E se todo lance delas for ruim?', 'Procure uma casa de onde a dama vigie os próximos passos das pretas.'],
          ['Uma preta se entregou.', 'Capture pensando na que sobra.'],
          ['Falta uma.', 'Capture a última.'],
        ],
        misses: [
          {
            'c5-b6': 'As pretas capturaram a pedra que ajudava a dama.',
            'c5-d6': 'As pretas capturaram a pedra que ajudava a dama.',
            'e3-g5': 'A dama encostou numa preta e foi capturada.',
            'e3-d4': UNWATCHED,
            'e3-h6': UNWATCHED,
            'e3-d2': UNWATCHED,
            'e3-c1': UNWATCHED,
            'e3-f2': UNWATCHED,
            'e3-g1': UNWATCHED,
          },
          { 'f4xb8': 'Capturou, mas a outra preta escapou para a beirada.' },
        ],
        done: 'Todo lance das pretas entregava uma peça. Isso tem nome: zugzwang.',
      },
      {
        id: 'domino',
        title: 'Dominó',
        intro: 'Uma isca pode preparar a próxima.',
        task: 'Entregue duas pedras, uma por vez, e vença em 3 lances.',
        white: 'a3 b2 d2',
        black: 'b6 f4',
        goal: { win: true },
        within: 3,
        hints: [
          ['Uma pedra sua vai capturar as duas pretas. Traga as pretas para perto dela.', 'Comece chamando a preta da direita.'],
          ['A preta caiu perto das suas pedras. Chame-a mais uma vez.', 'A pedra da beirada espera para fechar a conta.'],
          ['Agora a captura é sua.', 'Leve todas até o fim.'],
        ],
        done: 'Uma isca puxou a outra, e uma pedra só resolveu!',
      },
      {
        id: 'varredura',
        title: 'Varredura',
        intro: 'As pretas também podem abrir caminho para você.',
        task: 'Vença em 3 lances.',
        white: 'h4 f2 Dg1',
        black: 'c7 f6',
        goal: { win: true },
        within: 3,
        hints: [
          ['Uma pedra sua tapa a melhor diagonal da dama.', 'E se as próprias pretas tirassem essa pedra do caminho?'],
          ['A preta chegou à beirada. Que lance a obriga a capturar?', 'Ela precisa cair na mira da dama.'],
          ['O caminho da dama está aberto.', 'São duas no mesmo lance.'],
        ],
        done: 'As pretas abriram a diagonal, e a dama varreu o tabuleiro!',
      },
      {
        id: 'tres-caminhos',
        title: 'Três caminhos',
        intro: 'Um lance pode abrir capturas em dois lugares: onde a pedra chega e onde ela estava.',
        task: 'Ofereça três capturas às pretas. Depois leve duas ou mais, em segurança.',
        white: 'g5 f4 h4 g1',
        black: 'b6 d6 h6 d4',
        goal: { take: 2, safe: true },
        within: 2,
        hints: [
          ['Olhe o que cada pedra protege antes de sair do lugar.', 'O ponto quente está entre as pretas do meio.'],
          ['Agora a captura é sua.', 'Siga o salto até o fim.'],
        ],
        misses: [{ 'g5-f6': FREE, 'g1-f2': FREE, 'g1-h2': FREE }],
        done: 'Três escolhas, três respostas. Jogue de novo para ver as outras.',
      },
      {
        id: 'grande-final',
        title: 'Grande final',
        intro: 'Junte tudo: isca, captura obrigatória e dama.',
        task: 'Vença as três pretas em 3 lances.',
        white: 'f6 b2 Dc1',
        black: 'd8 b6 b4',
        goal: { win: true },
        within: 3,
        hints: [
          ['A dama precisa de uma estrada: traga as pretas para o caminho dela.', 'O guarda da última linha também é obrigado a capturar.'],
          ['Falta chamar mais uma.', 'Ela precisa cair encostada na dama.'],
          ['São três no mesmo lance.', 'A cada salto, procure a próxima diagonal.'],
        ],
        misses: [{ 'b2-c3': 'Boa ideia, mas a ordem importa.' }, { 'c1-g5': 'A dama encostou numa preta e foi capturada.' }],
        done: 'Três capturas num lance só! Um final de mestre.',
      },
    ],
  },
]

export const LESSONS = CHAPTERS.flatMap((chapter) => chapter.lessons)
export const isBlind = (lesson: Lesson) => !!lesson.blind || CHAPTERS.some(({ blind, lessons }) => blind && lessons.includes(lesson))
