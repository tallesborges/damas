/**
 * Fluxo completo na tela, com celular e computador em contextos separados.
 * Roda dentro do playwright-cli; veja tests/run-browser.ts.
 */
import { type Color, legalMoves } from '../src/shared/rules'
import { type Any, board, drawn, keyboardFocus, square as at } from './screen'

export async function run(page: Any, BASE: string, SHOTS: string) {
  const log: string[] = []
  try {
    await play(page, BASE, SHOTS, log)
    return log
  } catch (error) {
    throw new Error(`${error}\nAté aqui:\n${log.join('\n')}`)
  }
}

async function play(page: Any, BASE: string, SHOTS: string, log: string[]) {
  const browser = page.context().browser()
  const errors: string[] = []
  const check = (ok: unknown, what: string) => {
    if (!ok) throw new Error(`FALHOU: ${what}`)
    log.push(`ok ${what}`)
  }

  const open = async (options: Any) => {
    const context = await browser.newContext({ locale: 'pt-BR', ...options })
    const p = await context.newPage()
    p.setDefaultTimeout(15_000)
    p.on('pageerror', (e: Error) => errors.push(String(e)))
    // Esperados: respostas que o jogo trata, a queda de rede simulada e, no WebKit, o estilo que o
    // próprio Playwright tenta injetar a cada captura de tela.
    const expected = /status of (401|404|409|428)|ERR_INTERNET_DISCONNECTED|ERR_FAILED|Refused to apply a stylesheet/
    p.on('console', (m: Any) => m.type() === 'error' && !expected.test(m.text()) && errors.push(m.text()))
    return p
  }
  const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
  const phone = await open(mobile)
  const desk = await open({ viewport: { width: 1280, height: 800 } })
  /** Sem service worker, para o teste poder derrubar um arquivo. */
  const solo = await open({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })

  const heading = (p: Any, name: string | RegExp) => p.getByRole('heading', { name }).waitFor()
  const hint = (p: Any) => p.locator('.status .hint').first().textContent()
  const press = (p: Any, sq: number | string) => (p === desk || p === solo ? at(p, sq).click() : at(p, sq).tap())
  const focus = async (p: Any, name: string, where: string) => {
    const { changed, ring } = await keyboardFocus(p, name)
    check(changed < 0.02 && ring > 0.3, `foco do teclado ${where}: ${(changed * 100).toFixed(0)}% da peça coberta, contorno em ${(ring * 100).toFixed(0)}% da borda`)
  }
  const same = async (p: Any, q: Any, expected?: string) => {
    for (let i = 0; i < 60; i++) {
      const all = await Promise.all([board(p), board(q), drawn(p), drawn(q)])
      if (all.every((b) => b === (expected ?? all[0]))) return true
      await p.waitForTimeout(100)
    }
    return false
  }

  // 1. Sala sem senha, do zero, no celular.
  await phone.goto(BASE)
  await phone.getByRole('button', { name: 'Criar sala' }).tap()
  check((await phone.locator('.error').first().textContent()) === 'Escreva seu nome.', 'criar sem nome mostra o erro')
  await phone.getByLabel('Seu nome').fill('Benedita')
  // Fora da lista, para nenhuma sala de teste aparecer a quem visita o site publicado.
  await phone.getByLabel('Só por convite').check()
  await phone.getByRole('button', { name: 'Criar sala' }).tap()
  await heading(phone, 'Falta uma pessoa')
  const link = await phone.getByLabel('Link da sala').inputValue()
  check(link === phone.url() && /\/sala\/[2-9a-z]{4}-[2-9a-z]{4}$/.test(link), 'o convite é só o endereço da sala')
  await phone.screenshot({ path: `${SHOTS}/1-convite-celular.png`, fullPage: true })

  // 2. Quem só abre o link não ocupa a vaga.
  const peek = await open(mobile)
  await peek.goto(link)
  await heading(peek, 'Convite para jogar damas')
  check(!(await peek.locator('body').textContent()).includes('Benedita'), 'antes de entrar, o convite não mostra nomes')
  await peek.waitForTimeout(500)
  await heading(phone, 'Falta uma pessoa')
  check(true, 'abrir o convite não ocupa a vaga')
  await desk.goto(link)
  await desk.getByLabel('Seu nome').fill('Raimundo')
  await desk.getByRole('button', { name: 'Entrar na sala' }).click()
  await heading(phone, 'Sua vez')
  await heading(desk, 'Vez de Benedita')
  check(true, 'sala sem senha: a segunda pessoa entra e a partida começa')
  await peek.getByLabel('Seu nome').fill('Intrusa')
  await peek.getByRole('button', { name: 'Entrar na sala' }).tap()
  await heading(peek, 'Sala completa')
  check(true, 'a terceira pessoa vê "Sala completa"')
  await peek.context().close()

  // 3. Lances proibidos explicam o motivo e não mudam nada.
  const before = await board(phone)
  await press(desk, 'b6')
  check((await hint(desk)) === 'Agora é a vez de Benedita.', 'fora da vez')
  await press(phone, 'a1')
  check((await hint(phone))!.includes('sem saída'), 'peça sem saída')
  await press(phone, 'b6')
  check((await hint(phone)) === 'Essa peça não é sua.', 'peça do outro')
  await press(phone, 'c3')
  check((await phone.locator('[data-next]').count()) === 2, 'mostra os dois destinos permitidos')
  await press(phone, 'e5')
  check((await hint(phone))!.includes('uma casa por vez'), 'destino longe demais')
  await phone.locator('[data-sq="34"]').tap()
  check((await hint(phone))!.includes('casas escuras'), 'casa clara')
  await phone.screenshot({ path: `${SHOTS}/2-lance-ilegal-celular.png` })
  await press(phone, 'c3')
  check(await same(phone, desk, before), 'nada mudou no tabuleiro')

  // 4. Arrastar no computador e tocar no celular.
  await press(phone, 'c3')
  await press(phone, 'd4')
  await heading(desk, 'Sua vez')
  const grab = async (from: string, to: string) => {
    const [a, b] = await Promise.all([at(desk, from).boundingBox(), at(desk, to).boundingBox()])
    await desk.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await desk.mouse.down()
    await desk.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 })
    await desk.mouse.up()
  }
  await grab('b6', 'b4')
  check((await hint(desk))!.length > 0 && (await board(desk)) === (await board(phone)), 'arrastar para casa proibida volta a peça')
  await focus(desk, 'd6', 'na sala')
  await desk.screenshot({ path: `${SHOTS}/2b-foco-na-sala.png` })
  await grab('b6', 'a5')
  await heading(phone, 'Sua vez')
  check(await same(phone, desk), 'arrastar para casa permitida joga')

  // 5. Recarregar, cair e voltar.
  const mid = await board(phone)
  await phone.reload()
  await heading(phone, 'Sua vez')
  check(await same(phone, desk, mid), 'recarregar mantém posição, assento e vez')
  await phone.goto('about:blank')
  await desk.getByText('fora da sala').waitFor()
  await phone.goto(link)
  await heading(phone, 'Sua vez')
  await desk.getByText('fora da sala').waitFor({ state: 'detached' })
  check(true, 'sair e reabrir o link devolve o mesmo assento, sem pedir nome')

  // O lance feito no instante em que a rede cai aparece na hora e chega depois da reconexão.
  const network = (event: string) => phone.evaluate((e: string) => (globalThis as Any).dispatchEvent(new Event(e)), event)
  await phone.context().setOffline(true)
  await press(phone, 'e3')
  await press(phone, 'f4')
  await heading(phone, 'Vez de Raimundo')
  await desk.waitForTimeout(1500)
  if ((await desk.locator('.status h2').textContent()) === 'Vez de Benedita') {
    log.push('ok sem rede, o lance aparece só no celular')
    await network('online')
    await phone.getByText('Sem conexão').waitFor()
  } else {
    log.push('-- neste motor, a queda simulada não corta WebSocket')
  }
  await phone.context().setOffline(false)
  await network('online')
  await heading(desk, 'Sua vez')
  check(await same(phone, desk), 'ao reconectar, o lance chega e as telas ficam iguais')

  // 6. Partida inteira pela tela, com lances sorteados.
  let seed = 38
  const random = (n: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % n
  }
  const color = async (p: Any): Promise<Color> =>
    (await p.locator('.plate.me').textContent()).includes('brancas') ? 'w' : 'b'
  const seen = { multi: 0, king: 0, plies: 0 }
  const playOut = async (limit: number) => {
    for (; seen.plies < limit; seen.plies++) {
      if (await phone.locator('.status h2', { hasText: /venceu|Empate/ }).count()) return
      const mover = (await phone.locator('.status h2').textContent()) === 'Sua vez' ? phone : desk
      const rival = mover === phone ? desk : phone
      await heading(mover, 'Sua vez')
      const now = await board(mover)
      const mine = await color(mover)
      const moves = legalMoves(now, mine)
      const move = moves[random(moves.length)]!
      await press(mover, move.path[0]!)
      const shown = await mover.locator('[data-next]').count()
      const expected = new Set(moves.filter((m) => m.path[0] === move.path[0]).map((m) => m.path[1])).size
      if (shown !== expected) throw new Error(`destinos: ${shown} na tela, ${expected} na regra, em ${now}`)
      if (move.captures.length > 1 && mover === phone && seen.multi++ === 0) {
        await phone.waitForTimeout(250)
        await phone.screenshot({ path: `${SHOTS}/3-captura-multipla-celular.png` })
      }
      if (now.includes('W') && now.includes('B') && mover === phone && seen.king++ === 0) {
        await phone.waitForTimeout(250)
        await phone.screenshot({ path: `${SHOTS}/4-damas-celular.png` })
      }
      for (const sq of move.path.slice(1)) await press(mover, sq)
      await rival.locator('.status h2', { hasText: /Sua vez|venceu|Empate/ }).waitFor()
      if (!(await same(phone, desk))) throw new Error(`telas diferentes depois do lance ${seen.plies}`)
    }
  }
  await playOut(400)
  const titles = await Promise.all([phone, desk].map((p) => p.locator('.status h2').textContent()))
  check(titles.some((t) => t === 'Você venceu!' || t === 'Empate'), `partida completa: ${seen.plies} lances, ${titles.join(' / ')}`)
  check(seen.multi > 0 && seen.king > 0, 'a partida teve captura múltipla e damas')
  await phone.waitForTimeout(500)
  await phone.screenshot({ path: `${SHOTS}/5-fim-celular.png` })
  await desk.screenshot({ path: `${SHOTS}/5-fim-computador.png` })

  // 7. Revanche troca as cores; desistência encerra.
  await phone.getByRole('button', { name: 'Pedir revanche' }).tap()
  await phone.getByText('Falta Raimundo aceitar').waitFor()
  await desk.getByRole('button', { name: 'Aceitar revanche' }).click()
  await heading(desk, 'Sua vez')
  check((await color(phone)) === 'b' && (await color(desk)) === 'w', 'revanche com cores trocadas')
  check(await same(phone, desk), 'tabuleiro novo nos dois lados')
  for (const [p, from, to] of [
    [desk, 'a3', 'b4'],
    [phone, 'b6', 'a5'],
    [desk, 'c3', 'd4'],
  ]) {
    await heading(p, 'Sua vez')
    await press(p, from)
    await press(p, to)
  }
  await heading(phone, 'Sua vez')
  await phone.locator('.piece[data-must]').waitFor()
  await phone.screenshot({ path: `${SHOTS}/5b-captura-obrigatoria-celular.png` })
  await press(phone, 'a7')
  check((await hint(phone))!.includes('captura é obrigatória'), 'captura obrigatória')
  await press(phone, 'a5')
  await press(phone, 'c3')
  await press(phone, 'b2')
  check((await hint(phone))!.includes('Termine a captura'), 'não dá para parar no meio da captura')
  await desk.getByRole('button', { name: 'Desistir' }).click()
  await desk.getByText('Desistir desta partida?').waitFor()
  await desk.getByRole('button', { name: 'Desistir' }).click()
  await heading(phone, 'Você venceu!')
  await heading(desk, 'Benedita venceu')
  check(await same(phone, desk), 'desistência com confirmação, e a captura pela metade volta ao lugar')

  // 8. Reencontrar a sala.
  await phone.getByRole('link', { name: 'Salas' }).tap()
  const row = phone.locator('.room', { hasText: 'Com Raimundo' })
  await row.waitFor()
  check((await row.textContent()).includes('Partida encerrada'), 'a sala aparece em "Suas salas"')
  await phone.screenshot({ path: `${SHOTS}/6-suas-salas-celular.png`, fullPage: true })

  // 9. Sala com senha.
  await desk.goto(BASE)
  await desk.getByLabel('Só por convite').check()
  await desk.getByText('Pedir senha para entrar').click()
  await desk.getByLabel('Senha da sala').fill('abc')
  await desk.getByRole('button', { name: 'Criar sala' }).click()
  await desk.getByText('A senha precisa de pelo menos').waitFor()
  await desk.getByLabel('Senha da sala').fill('jabuticaba')
  await desk.getByRole('button', { name: 'Criar sala' }).click()
  await heading(desk, 'Falta uma pessoa')
  const locked = desk.url()
  check(!locked.includes('jabuticaba'), 'a senha não vai no link')
  await phone.goto(locked)
  await heading(phone, 'Convite para jogar damas')
  check(!(await phone.locator('body').textContent()).includes('Raimundo'), 'sala com senha não revela quem convidou')
  await phone.getByLabel('Senha da sala').fill('pitanga')
  await phone.getByRole('button', { name: 'Entrar na sala' }).tap()
  await phone.getByText('Senha incorreta').waitFor()
  await phone.screenshot({ path: `${SHOTS}/7-senha-incorreta-celular.png` })
  await heading(desk, 'Falta uma pessoa')
  check(true, 'senha incorreta é recusada e não ocupa a vaga')
  await phone.getByLabel('Senha da sala').fill('jabuticaba')
  await phone.getByRole('button', { name: 'Entrar na sala' }).tap()
  await heading(phone, 'Vez de Raimundo')
  await heading(desk, 'Sua vez')
  check(true, 'senha correta entra')

  // 10. Trocar de aparelho: a outra pessoa libera a vaga.
  await press(desk, 'e3')
  await press(desk, 'f4')
  await heading(phone, 'Sua vez')
  const left = await board(desk)
  await phone.context().close()
  await desk.getByText('fora da sala').waitFor()
  await desk.getByRole('button', { name: 'Liberar a vaga' }).click()
  await desk.getByRole('button', { name: 'Liberar', exact: true }).click()
  await heading(desk, 'A vaga está livre')
  const small = await open({ ...mobile, viewport: { width: 320, height: 568 } })
  await small.goto(locked)
  await small.getByLabel('Seu nome').fill('Benedita')
  await small.getByLabel('Senha da sala').fill('jabuticaba')
  await small.getByRole('button', { name: 'Entrar na sala' }).tap()
  await heading(small, 'Sua vez')
  check(await same(small, desk, left), 'vaga liberada: quem entra continua da mesma posição')

  // 11. Tamanhos de tela.
  const sizes: [number, number][] = [
    [320, 568],
    [360, 740],
    [390, 844],
    [768, 1024],
    [844, 390],
    [1280, 720],
  ]
  for (const [width, height] of sizes) {
    await small.setViewportSize({ width, height })
    await small.waitForTimeout(150)
    const m = await small.evaluate(() => {
      const d = (globalThis as Any).document
      const box = d.querySelector('.board').getBoundingClientRect()
      return {
        wide: d.documentElement.scrollWidth - d.documentElement.clientWidth,
        cell: d.querySelector('.sq').getBoundingClientRect().width,
        fits: box.top >= 0 && box.bottom <= (globalThis as Any).innerHeight,
        status: d.querySelector('.status h2').getBoundingClientRect().bottom <= (globalThis as Any).innerHeight,
      }
    })
    check(m.wide <= 0 && m.fits && m.status && m.cell >= 32, `${width}x${height}: casa de ${m.cell.toFixed(0)}px, tudo visível`)
    if (width === 320 || width === 844) await small.screenshot({ path: `${SHOTS}/8-tela-${width}x${height}.png` })
  }

  // 12. Contra o computador, no computador: arrastar, duas abas e o arquivo que pensa fora do ar.
  await solo.goto(BASE)
  await solo.getByRole('link', { name: /Médio/ }).click()
  await heading(solo, 'Sua vez')
  await focus(solo, 'g3', 'contra o computador')
  await solo.screenshot({ path: `${SHOTS}/2c-foco-no-computador.png` })
  const [from, to] = await Promise.all([at(solo, 'c3').boundingBox(), at(solo, 'd4').boundingBox()])
  await solo.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await solo.mouse.down()
  await solo.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 })
  await solo.mouse.up()
  await heading(solo, 'Vez do computador')
  await press(solo, 'a3')
  check((await hint(solo)) === 'Agora é a vez do computador.', 'contra o computador: arrastar joga, e fora da vez avisa')
  await heading(solo, 'Sua vez')
  const other = await solo.context().newPage()
  await other.goto(solo.url())
  await heading(other, 'Sua vez')
  check((await board(other)) === (await board(solo)), 'outra aba abre a mesma partida')
  await other.getByRole('button', { name: 'Desistir' }).click()
  await other.getByRole('button', { name: 'Desistir' }).click()
  await heading(other, 'O computador venceu')
  await solo.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await heading(solo, 'O computador venceu')
  check(true, 'ao voltar para a primeira aba, ela segue a partida mais nova')
  await other.close()
  let missing = true
  await solo.route('**/assets/thinker-*', (route: Any) => (missing ? route.abort() : route.continue()))
  await solo.getByRole('button', { name: 'Jogar de novo' }).click()
  await solo.getByText('O computador não carregou').waitFor()
  missing = false
  await solo.getByRole('button', { name: 'Tentar de novo' }).click()
  await heading(solo, 'Sua vez')
  check((await board(solo)).split('b').length === 13, 'quando a IA não carrega, dá para tentar de novo, e a partida segue')
  await solo.context().close()

  check(errors.length === 0, `sem erros no console${errors.length ? `: ${errors.join(' | ')}` : ''}`)
  await small.context().close()
  await desk.context().close()
}
