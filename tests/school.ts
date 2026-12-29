/**
 * A Escola na tela: as 31 lições resolvidas tocando nas peças, erros, dicas, prêmio e retomada.
 * Não cria salas nem fala com o servidor. Roda dentro do playwright-cli; veja tests/run-browser.ts.
 */
import { type Attempt, follow, goodMoves, moveName, placed } from '../src/client/judge'
import { type Lesson, LESSONS } from '../src/client/lessons'
import { boardAfter, legalMoves } from '../src/shared/rules'
import { type Any, board, drawn, keyboardFocus, square } from './screen'

const LONGEST = 'Dali a dama não vigia tudo: uma preta andou sem ser capturada. Ainda dá para vencer, mas em mais lances.'

export async function run(page: Any, BASE: string, SHOTS: string) {
  const log: string[] = ['== Escola']
  try {
    await study(page, BASE, SHOTS, log)
    return log
  } catch (error) {
    throw new Error(`${error}\nAté aqui:\n${log.join('\n')}`)
  }
}

async function study(page: Any, BASE: string, SHOTS: string, log: string[]) {
  const errors: string[] = []
  const calls: string[] = []
  const check = (ok: unknown, what: string) => {
    if (!ok) throw new Error(`FALHOU: ${what}`)
    log.push(`ok ${what}`)
  }
  const open = async (options: Any) => {
    const context = await page.context().browser().newContext({ locale: 'pt-BR', ...options })
    const p = await context.newPage()
    p.setDefaultTimeout(15_000)
    p.on('pageerror', (e: Error) => errors.push(String(e)))
    p.on('console', (m: Any) => m.type() === 'error' && !/Refused to apply a stylesheet/.test(m.text()) && errors.push(m.text()))
    p.on('request', (r: Any) => r.url().includes('/api/') && calls.push(r.url()))
    return p
  }
  const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
  const phone = await open(mobile)
  const lesson = (id: string) => LESSONS.find((l) => l.id === id)!
  const start = async (p: Any, id: string) => {
    await p.goto(`${BASE}/escola/${id}`)
    await p.getByRole('heading', { name: lesson(id).title }).waitFor()
  }
  const says = (p: Any, text: string) => p.locator('.coach > p').first().filter({ hasText: text }).waitFor()
  const said = (p: Any): Promise<string> => p.locator('.coach > p').first().textContent()
  const myTurn = (p: Any) => p.locator('.board[data-turn]').waitFor()
  const press = (p: Any, name: string) => p.getByRole('button', { name, exact: true }).tap()
  const tap = async (p: Any, ...squares: (string | number)[]) => {
    for (const sq of squares) await square(p, sq).tap()
  }
  const settled = async (p: Any) => {
    for (let i = 0; i < 60; i++) {
      if ((await board(p)) === (await drawn(p))) return
      await p.waitForTimeout(50)
    }
    throw new Error('as tampinhas não batem com a posição')
  }
  const fits = (p: Any, texts: string[] = []): Promise<Any> =>
    p.evaluate((texts: string[]) => {
      const d = document
      const button = () => d.querySelector('.coach .button')!.getBoundingClientRect().bottom - innerHeight
      const words = d.querySelector('.coach > p')!.lastChild!
      const real = words.textContent
      const lows = [button()]
      for (const text of texts) {
        words.textContent = text
        lows.push(button())
      }
      words.textContent = real
      const box = d.querySelector('.board')!.getBoundingClientRect()
      return {
        wide: d.documentElement.scrollWidth - d.documentElement.clientWidth,
        cell: d.querySelector('.sq')!.getBoundingClientRect().width,
        board: box.top >= 0 && box.bottom <= innerHeight,
        button: Math.max(...lows),
      }
    }, texts)

  /** Segue a lição pela tela até o fim, conferindo cada resposta das pretas com as regras. */
  const solve = async (p: Any, l: Lesson, choose = (n: number) => n - 1) => {
    let attempt: Attempt = follow(l, [])!
    const moves: number[][] = []
    const line: string[] = []
    for (;;) {
      await myTurn(p)
      const shown = await board(p)
      if (shown !== attempt.board) throw new Error(`${l.id}: a tela mostra ${shown}, a regra diz ${attempt.board}`)
      const good = goodMoves(l, attempt)
      const move = good[choose(good.length)]!
      line.push(moveName(move))
      await tap(p, ...move.path)
      moves.push(move.path)
      attempt = follow(l, moves)!
      if (attempt.status === 'certo') break
      if (attempt.status !== 'resposta') continue
      const waiting = attempt.board
      await p.waitForFunction((n: number) => document.querySelectorAll('.board[data-turn]').length === n, 1)
      const after = await board(p)
      const reply = legalMoves(waiting, 'b').find((m) => boardAfter(waiting, m) === after)
      if (!reply) throw new Error(`${l.id}: resposta ilegal das pretas, ${waiting} -> ${after}`)
      line.push(moveName(reply))
      moves.push(reply.path)
      attempt = follow(l, moves)!
    }
    await says(p, l.done)
    await settled(p)
    return line
  }

  // 1. Da página inicial para a Escola, sem esconder os outros modos.
  await phone.goto(BASE)
  const link = phone.getByRole('link', { name: /Escola de Damas/ })
  await link.waitFor()
  const first = await link.boundingBox()
  check(first.y + first.height <= 844, 'a Escola aparece na primeira tela da página inicial')
  check(
    (await phone.getByRole('button', { name: 'Criar sala' }).count()) === 1 &&
      (await phone.getByRole('heading', { name: 'Contra o computador' }).count()) === 1,
    'salas e computador continuam na página inicial',
  )
  await phone.waitForTimeout(300)
  await phone.screenshot({ path: `${SHOTS}/e1-inicio.png` })
  await link.tap()
  await phone.getByRole('heading', { name: 'Escola de Damas' }).waitFor()
  const titles = await phone.locator('.chapters a').evaluateAll((all: Any[]) => all.map((a) => a.getAttribute('aria-label')))
  check(titles.length === 31 && titles.every((t: string) => !t.includes('concluída')), 'as 31 lições estão abertas desde o começo')
  await phone.screenshot({ path: `${SHOTS}/e2-escola.png` })
  await phone.getByRole('button', { name: /^Começar: O primeiro passo/ }).tap()
  await phone.getByRole('heading', { name: 'O primeiro passo' }).waitFor()
  await phone.screenshot({ path: `${SHOTS}/e3-primeira-licao.png` })
  calls.length = 0

  // 2. Lances proibidos explicam, sem apontar a resposta.
  const quiet = async (p: Any) => (await p.locator('[data-must]').count()) === 0
  await start(phone, 'captura-primeiro')
  check(await quiet(phone), 'a peça que captura não vem marcada')
  await tap(phone, 'g7')
  check((await said(phone)).includes('essa peça não captura agora') && (await quiet(phone)), 'captura obrigatória: explica e não aponta')
  await phone.screenshot({ path: `${SHOTS}/e4-lance-proibido.png` })
  await start(phone, 'maioria')
  await tap(phone, 'h4')
  check((await said(phone)).includes('você precisa capturar 2 peças') && (await quiet(phone)), 'lei da maioria: explica e não aponta')
  await start(phone, 'dama-na-curva')
  await tap(phone, 'a1')
  check((await phone.locator('[data-next]').count()) === 0, 'nos combos, o tabuleiro não marca onde a captura cai')
  await tap(phone, 'h8')
  check((await said(phone)).includes('Por aí sai só 1'), 'parada errada da dama: explica pela conta das peças')
  await tap(phone, 'f6')
  await says(phone, 'Continue. Ainda há peça para levar')
  check(true, 'o passo certo tira o aviso e pede para continuar')
  await tap(phone, 'h4')
  await says(phone, 'Muito bem!')
  await start(phone, 'dama-na-curva')
  await tap(phone, 'a1', 'h4')
  check((await said(phone)).includes('Mostre o caminho'), 'tocar só no fim da captura não resolve a lição')
  await start(phone, 'carrossel')
  await tap(phone, 'c3', 'c3')
  check((await said(phone)).startsWith('Para saber.'), 'dois toques na pedra não resolvem o carrossel')
  await start(phone, 'marcha-re')
  await tap(phone, 'e5')
  check((await phone.locator('[data-next], [data-must], [data-ring]').count()) === 0, 'onde achar a captura é o exercício, nada vem marcado')
  await start(phone, 'primeiro-passo')
  await tap(phone, 'c3')
  check((await phone.locator('[data-next]').count()) === 2, 'lances sem captura mostram para onde a peça pode ir')
  await phone.locator('[data-sq="34"]').tap()
  check((await said(phone)).includes('casas escuras'), 'casa clara')

  // 3. Erros táticos, no primeiro lance e depois dele, com a resposta das pretas no tabuleiro.
  await start(phone, 'porteiro')
  const before = await board(phone)
  await tap(phone, 'd6', 'e7')
  await says(phone, 'As pretas ofereceram uma pedra.')
  check((await board(phone)) !== before && (await phone.locator('.sq[aria-label^="e3, pedra preta"]').count()) === 1, 'as pretas mostram a resposta ao erro')
  await settled(phone)
  await phone.screenshot({ path: `${SHOTS}/e5-erro-tatico.png` })
  await press(phone, 'Tentar de novo')
  await myTurn(phone)
  check((await board(phone)) === before && (await drawn(phone)) === before, 'tentar de novo volta para antes do erro')
  await tap(phone, 'd6', 'c7')
  await says(phone, 'Bom lance! Você tem mais 1 lance.')
  const middle = await board(phone)
  await tap(phone, 'f2', 'g3')
  await says(phone, 'O porteiro saiu, mas a coroa ficou para depois')
  await press(phone, 'Tentar de novo')
  await myTurn(phone)
  check((await board(phone)) === middle, 'erro no segundo lance: volta só esse lance')
  await tap(phone, 'a7', 'b8')
  await says(phone, 'Muito bem!')
  check((await phone.locator('.prize').textContent()).includes('virou dama'), 'errar não tira o prêmio de quem não usou dica')

  // 4. Dicas graduais em um desafio de três lances.
  await start(phone, 'domino')
  const names = /\b[a-h][1-8]\b/
  await press(phone, 'Dica')
  await says(phone, 'Dica 1 de 4.')
  check(!names.test(await said(phone)) && (await quiet(phone)), 'primeira dica: só texto, sem dizer a casa')
  await press(phone, 'Outra dica')
  await says(phone, 'Dica 2 de 4.')
  check(!names.test(await said(phone)) && (await quiet(phone)), 'segunda dica: só texto')
  await phone.screenshot({ path: `${SHOTS}/e6-dica.png` })
  await press(phone, 'Outra dica')
  check((await phone.locator('[data-must]').count()) === 1 && (await phone.locator('[data-ring]').count()) === 0, 'terceira dica: mostra a peça')
  await press(phone, 'Outra dica')
  check((await phone.locator('[data-ring]').count()) === 1, 'quarta dica: mostra a casa')
  check(await phone.getByRole('button', { name: 'Outra dica' }).isDisabled(), 'e não há quinta')
  await phone.waitForTimeout(300)
  await phone.screenshot({ path: `${SHOTS}/e7-dica-da-casa.png` })
  await tap(phone, 'd2', 'e3')
  await says(phone, 'Bom lance! Você tem mais 2 lances.')
  check(await quiet(phone), 'no lance seguinte, as dicas começam de novo')

  await start(phone, 'voce-escolhe')
  await tap(phone, 'c3', 'a5')
  await says(phone, 'Continue.')
  for (const name of ['Dica', 'Outra dica', 'Outra dica', 'Outra dica']) await press(phone, name)
  await says(phone, 'Dica 4 de 4.')
  check((await phone.locator('[data-must]').count()) === 1 && (await drawn(phone)) === placed(lesson('voce-escolhe')), 'a dica solta a captura pela metade')
  await phone.screenshot({ path: `${SHOTS}/e7b-dica-do-caminho.png` })
  await tap(phone, 'c3', 'e5', 'g7')
  await says(phone, 'Muito bem!')
  check((await phone.locator('.prize use').getAttribute('href')) === '#cap-w', 'e seguir a dica resolve')
  await start(phone, 'pula')
  await press(phone, 'Dica')
  await press(phone, 'Recomeçar')
  await says(phone, 'Para saber.')
  await tap(phone, 'c3', 'e5')
  await says(phone, 'Muito bem!')
  check((await phone.locator('.prize use').getAttribute('href')) === '#cap-W', 'recomeçar limpa as dicas já usadas')

  // Uma aba com a resposta das pretas a caminho não apaga o que outra aba abriu depois.
  await start(phone, 'domino')
  await tap(phone, 'd2', 'e3')
  const other = await phone.context().newPage()
  other.setDefaultTimeout(15_000)
  await start(other, 'isca')
  await press(other, 'Dica')
  await phone.waitForTimeout(1500)
  await other.reload()
  await says(other, 'Dica 1 de 4.')
  check(true, 'duas abas: a última lição mexida é a que volta')
  await other.close()
  await start(phone, 'domino')
  await press(phone, 'Dica')
  await tap(phone, 'd2', 'e3')
  await says(phone, 'Bom lance! Você tem mais 2 lances.')

  // 5. Retomada no meio do desafio, inclusive enquanto as pretas respondem.
  const mid = await board(phone)
  await phone.reload()
  await says(phone, 'Bom lance! Você tem mais 2 lances.')
  check((await board(phone)) === mid, 'recarregar volta na mesma posição do desafio')
  await phone.goto(`${BASE}/escola`)
  await phone.getByRole('button', { name: /^Continuar: Dominó/ }).tap()
  await says(phone, 'Bom lance!')
  check((await board(phone)) === mid, 'o botão da Escola continua a lição de onde parou')
  await tap(phone, 'b2', 'c3')
  await phone.reload()
  await says(phone, 'Você tem mais 1 lance.')
  await tap(phone, 'a3', 'c5')
  await phone.waitForTimeout(250)
  await phone.screenshot({ path: `${SHOTS}/e8-ultimo-lance.png` })
  await tap(phone, 'a7')
  await says(phone, 'Muito bem!')
  check((await phone.locator('.prize use').getAttribute('href')) === '#cap-w', 'com dica, o prêmio é uma pedra')
  await phone.waitForTimeout(700)
  await phone.screenshot({ path: `${SHOTS}/e9-conclusao.png` })
  await press(phone, 'Jogar de novo')
  await solve(phone, lesson('domino'))
  check((await phone.locator('.prize use').getAttribute('href')) === '#cap-W', 'sem dica, a pedra vira dama')
  await press(phone, 'Próxima lição')
  await phone.getByRole('heading', { name: 'Varredura' }).waitFor()
  check(true, 'a próxima lição abre em seguida')

  // 6. Jogar de novo mostra a outra resposta das pretas.
  await start(phone, 'tres-caminhos')
  const replies = new Set<string>()
  for (let i = 0; i < 3; i++) {
    replies.add((await solve(phone, lesson('tres-caminhos')))[1]!)
    if (i < 2) await press(phone, 'Jogar de novo')
  }
  check(replies.size === 3, `três tentativas, três respostas das pretas: ${[...replies].join(', ')}`)

  // 7. As 31 lições, do começo ao fim, na menor tela.
  const small = await open({ ...mobile, viewport: { width: 320, height: 568 } })
  await small.goto(`${BASE}/escola`)
  await small.getByRole('button', { name: /^Começar/ }).tap()
  let lowest = { cell: 99, button: -999, at: '' }
  /** Na abertura, experimenta no papel cada texto que a lição pode dizer. */
  const measure = async (l: Lesson, when: string) => {
    const texts = [...l.hints.flat(), ...(l.misses ?? []).flatMap((all) => Object.values(all)), LONGEST]
    const m = when === 'abertura' ? await fits(small, texts) : await fits(small)
    if (m.wide > 0 || !m.board || m.cell < 32) throw new Error(`${l.id}, ${when}: ${JSON.stringify(m)}`)
    if (m.button > lowest.button) lowest = { ...lowest, button: m.button, at: `${l.id}, ${when}` }
    lowest.cell = Math.min(lowest.cell, m.cell)
  }
  for (const [i, l] of LESSONS.entries()) {
    await small.getByRole('heading', { name: l.title }).waitFor()
    if ((await board(small)) !== placed(l)) throw new Error(`${l.id}: posição inicial errada`)
    await measure(l, 'abertura')
    await solve(small, l, (n) => (i % 2 === 0 ? 0 : n - 1))
    await measure(l, 'conclusão')
    if (l.id === 'grande-final') await small.screenshot({ path: `${SHOTS}/e10-final-320.png` })
    await press(small, i < 30 ? 'Próxima lição' : 'Ver a Escola')
  }
  await small.getByRole('button', { name: /^Escola completa/ }).waitFor()
  const all = await small.locator('.chapters a').evaluateAll((links: Any[]) => links.map((a) => a.getAttribute('aria-label')))
  check(all.every((t: string) => t.endsWith('concluída sem dica')), 'as 31 lições resolvidas na tela, uma depois da outra')
  check(lowest.button <= 0, `320x568: casas de ${lowest.cell.toFixed(0)}px ou mais, e o botão sempre visível (${lowest.button.toFixed(0)}px em ${lowest.at})`)
  await small.screenshot({ path: `${SHOTS}/e11-escola-completa-320.png`, fullPage: true })
  await small.context().close()

  // 8. Nada disso toca nas salas nem nas partidas contra o computador.
  const keys = await phone.evaluate(() => Object.keys(localStorage).sort())
  check(keys.join() === 'damas:escola:agora,damas:escola:tampinhas', `só as chaves da Escola: ${keys.join(', ')}`)
  check(calls.length === 0, 'as lições não fazem pedidos ao servidor')
  await phone.goto(`${BASE}/escola`)
  await phone.getByRole('link', { name: 'Início' }).tap()
  await phone.getByRole('link', { name: /Médio/ }).tap()
  await myTurn(phone)
  await tap(phone, 'c3', 'd4')
  await phone.waitForFunction(() => document.querySelector('.status h2')?.textContent === 'Vez do computador')
  await myTurn(phone)
  const match = await board(phone)
  await start(phone, 'pula')
  await solve(phone, lesson('pula'))
  await phone.goto(`${BASE}/computador/medio`)
  await myTurn(phone)
  check((await board(phone)) === match, 'a partida contra o computador fica como estava')

  // 9. Endereço desconhecido, teclado e tamanhos de tela.
  await phone.goto(`${BASE}/escola/nao-existe`)
  await phone.getByRole('heading', { name: 'Escola de Damas' }).waitFor()
  check(true, 'lição desconhecida abre a Escola')
  const desk = await open({ viewport: { width: 1280, height: 800 } })
  await start(desk, 'pula')
  const { changed, ring } = await keyboardFocus(desk, 'c3')
  check(changed < 0.02 && ring > 0.3, `foco do teclado: ${(changed * 100).toFixed(0)}% da peça coberta, contorno em ${(ring * 100).toFixed(0)}% da borda`)
  await desk.keyboard.press('Enter')
  await keyboardFocus(desk, 'e5')
  await desk.keyboard.press('Enter')
  await says(desk, 'Muito bem!')
  check(true, 'pelo teclado')
  await start(desk, 'dono-do-meio')
  for (const [width, height] of [[320, 568], [360, 740], [390, 844], [768, 1024], [844, 390], [1280, 720]]) {
    await desk.setViewportSize({ width, height })
    await desk.waitForTimeout(150)
    const m = await fits(desk)
    check(m.wide <= 0 && m.board && m.button <= 0 && m.cell >= 32, `${width}x${height}: casa de ${m.cell.toFixed(0)}px, tudo visível`)
    if (width === 844 || width === 1280) await desk.screenshot({ path: `${SHOTS}/e12-licao-${width}x${height}.png` })
  }
  await desk.goto(`${BASE}/escola`)
  await desk.getByRole('heading', { name: 'Escola de Damas' }).waitFor()
  for (const [width, height] of [[320, 568], [844, 390], [1280, 720]]) {
    await desk.setViewportSize({ width, height })
    const wide = await desk.evaluate(() => {
      const cut = [...document.querySelectorAll('.chapters strong')].some((el) => el.scrollWidth > el.clientWidth + 1)
      return cut || document.documentElement.scrollWidth > document.documentElement.clientWidth
    })
    check(!wide, `Escola em ${width}x${height}: nada cortado`)
  }
  await desk.screenshot({ path: `${SHOTS}/e13-escola-1280x720.png` })
  await desk.context().close()

  check(errors.length === 0, `sem erros no console${errors.length ? `: ${errors.join(' | ')}` : ''}`)
  await phone.context().close()
}
