/**
 * As salas da página inicial, com anfitrião e visitantes em navegadores separados.
 * Só para o servidor local: em produção, as salas de teste apareceriam para quem visita o site.
 * Roda dentro do playwright-cli; veja tests/run-browser.ts.
 */
import type { Any } from './screen'

export async function run(page: Any, BASE: string, SHOTS: string) {
  const log: string[] = ['== salas da página inicial']
  try {
    await steps(page, BASE, SHOTS, log)
    return log
  } catch (error) {
    throw new Error(`${error}\nAté aqui:\n${log.join('\n')}`)
  }
}

async function steps(page: Any, BASE: string, SHOTS: string, log: string[]) {
  const browser = page.context().browser()
  const errors: string[] = []
  const check = (ok: unknown, what: string) => {
    if (!ok) throw new Error(`FALHOU: ${what}`)
    log.push(`ok ${what}`)
  }
  const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
  const visit = async (options: Any = { viewport: { width: 1280, height: 800 } }) => {
    const context = await browser.newContext({ locale: 'pt-BR', ...options })
    const p = await context.newPage()
    p.setDefaultTimeout(30_000)
    p.on('pageerror', (e: Error) => errors.push(String(e)))
    return p
  }
  const heading = (p: Any, name: string | RegExp) => p.getByRole('heading', { name }).waitFor()
  const row = (p: Any, code: string) => p.locator('.open-room', { hasText: code })
  const text = (p: Any): Promise<string> => p.locator('body').textContent()
  /** Como ao voltar de outra aba: a lista se atualiza na hora. */
  const refresh = async (p: Any) => {
    const answer = p.waitForResponse((r: Any) => new URL(r.url()).pathname === '/api/rooms')
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await answer
    await p.waitForTimeout(100)
    const more = p.getByRole('button', { name: /Ver mais/ })
    if (await more.count()) await more.click()
  }
  const create = async (p: Any, name: string, password?: string) => {
    await p.getByLabel('Seu nome').fill(name)
    if (password) {
      await p.getByLabel('Pedir senha para entrar').check()
      await p.getByLabel('Senha da sala').fill(password)
    }
    await p.getByRole('button', { name: 'Criar sala' }).click()
    await heading(p, 'Falta uma pessoa')
    return (await p.locator('.code').textContent()) as string
  }

  // 1. Quem cria sabe, antes, que a sala aparece. Quem está na página inicial a vê surgir.
  const host = await visit(mobile)
  const guest = await visit()
  const late = await visit(mobile)
  await guest.goto(BASE)
  await heading(guest, 'Salas esperando alguém')
  await guest.waitForTimeout(500)
  await host.goto(BASE)
  check(await host.getByLabel('Qualquer pessoa').isChecked(), 'a sala nova vai para a lista por padrão')
  await host.getByText('A sala aparece na página inicial para todo mundo. Seu nome não aparece.').waitFor()
  await host.locator('.home form').first().screenshot({ path: `${SHOTS}/9-criar-sala.png` })
  check(true, 'o aviso aparece antes de criar')
  const code = await create(host, 'Benedita')
  await host.getByText('A primeira pessoa que entrar ocupa a vaga.').waitFor()
  await host.screenshot({ path: `${SHOTS}/9-esperando-na-lista.png`, fullPage: true })
  const started = Date.now()
  await row(guest, code).waitFor()
  check(Date.now() - started < 25_000, `a sala surge para quem já estava na página, sem recarregar: ${((Date.now() - started) / 1000).toFixed(0)} s`)
  check(!(await text(guest)).includes('Benedita'), 'a lista não mostra o nome de quem criou')
  await late.goto(BASE)
  await row(late, code).waitFor()
  await late.screenshot({ path: `${SHOTS}/9-lista-celular.png` })
  await guest.screenshot({ path: `${SHOTS}/9-lista-computador.png` })

  // 2. Entrar pela lista, sem link.
  await row(guest, code).getByRole('link').click()
  await heading(guest, `Jogar na sala ${code}`)
  check(!(await text(guest)).includes('Benedita'), 'a prévia da sala também não mostra o nome')
  await guest.goBack()
  await row(guest, code).waitFor()
  await guest.goForward()
  await guest.getByLabel('Seu nome').fill('Raimundo')
  await guest.getByRole('button', { name: 'Entrar na sala' }).click()
  await heading(guest, 'Vez de Benedita')
  await heading(host, 'Sua vez')
  check(true, 'entrar pela lista só com o nome; lá dentro, os dois se veem')
  await row(late, code).getByRole('link').tap()
  await heading(late, 'Sala completa')
  check(true, 'quem tocou tarde demais vê "Sala completa"')
  await late.goto(BASE)
  await refresh(late)
  check((await row(late, code).count()) === 0, 'a sala ocupada saiu da lista')

  // 3. O anfitrião sai por um instante: quem chegou não toma o lugar dele.
  await host.goto('about:blank')
  await guest.getByText('Benedita saiu por um instante. O lugar fica reservado por 10 minutos.').waitFor()
  check((await guest.getByRole('button', { name: 'Liberar a vaga' }).count()) === 0, 'não dá para tirar o lugar de quem saiu por um instante')
  await guest.screenshot({ path: `${SHOTS}/9-lugar-reservado.png` })
  await host.goto(`${BASE}/sala/${code}`)
  await heading(host, 'Sua vez')
  await guest.getByText('O lugar fica reservado').waitFor({ state: 'detached' })
  check(true, 'ele volta para o mesmo lugar')

  // 4. Sala com senha.
  await host.getByRole('link', { name: 'Salas' }).tap()
  const locked = await create(host, 'Benedita', 'jabuticaba')
  await refresh(late)
  check((await row(late, locked).textContent()).includes('com senha') && (await row(late, locked).locator('.lock').count()) === 1, 'sala com senha aparece com cadeado')
  await late.screenshot({ path: `${SHOTS}/9-lista-com-senha.png` })
  await row(late, locked).getByRole('link').tap()
  await late.getByLabel('Seu nome').fill('Raimundo')
  await late.getByLabel('Senha da sala').fill('pitanga')
  await late.getByRole('button', { name: 'Entrar na sala' }).tap()
  await late.getByText('Senha incorreta').waitFor()
  await heading(host, 'Falta uma pessoa')
  await late.getByLabel('Senha da sala').fill('jabuticaba')
  await late.getByRole('button', { name: 'Entrar na sala' }).tap()
  await heading(late, 'Vez de Benedita')
  check(true, 'a senha errada não entra, a certa entra')

  // 5. Tirar da lista, sair e "Só por convite".
  await host.getByRole('link', { name: 'Salas' }).tap()
  await guest.getByRole('link', { name: 'Salas' }).click()
  const removed = await create(host, 'Benedita')
  await refresh(guest)
  check((await row(guest, removed).count()) === 1, 'outra sala na lista')
  await host.getByRole('button', { name: 'Tirar da lista' }).tap()
  await host.getByText('Mande o link. A partida começa quando ela entrar.').waitFor()
  await refresh(guest)
  check((await row(guest, removed).count()) === 0, '"Tirar da lista" vale na hora')

  await host.getByRole('link', { name: 'Salas' }).tap()
  const left = await create(host, 'Benedita')
  const own = await host.context().newPage()
  await own.goto(BASE)
  await own.locator('.room', { hasText: 'Esperando alguém entrar' }).first().waitFor()
  check((await row(own, left).count()) === 0, 'a própria sala fica só em "Suas salas"')
  await own.close()
  await refresh(guest)
  check((await row(guest, left).count()) === 1, 'e aparece para os outros')
  await host.getByRole('link', { name: 'Salas' }).tap()
  await refresh(guest)
  check((await row(guest, left).count()) === 0, 'sair da mesa tira a sala da lista')

  await host.getByLabel('Só por convite').check()
  await host.getByText('A sala não aparece na página inicial.').waitFor()
  await host.locator('.home form').first().screenshot({ path: `${SHOTS}/9-so-por-convite.png` })
  const secret = await create(host, 'Benedita')
  await refresh(guest)
  check((await row(guest, secret).count()) === 0 && (await host.getByRole('button', { name: 'Tirar da lista' }).count()) === 0, '"Só por convite" não aparece na lista')
  await guest.goto(`${BASE}/sala/${secret}`)
  await heading(guest, 'Convite para jogar damas')
  await guest.goto(BASE)
  await guest.getByPlaceholder('k7mp-2xqa').fill(secret)
  await guest.getByRole('button', { name: 'Abrir' }).click()
  await heading(guest, 'Convite para jogar damas')
  await guest.getByRole('button', { name: 'Entrar na sala' }).click()
  await heading(guest, 'Vez de Benedita')
  check(true, 'o link e o código continuam entrando')

  // 6. Teclado.
  const keys = await visit()
  await keys.goto(BASE)
  await keys.getByLabel('Qualquer pessoa').focus()
  await keys.keyboard.press('ArrowRight')
  check(await keys.getByLabel('Só por convite').isChecked(), 'a escolha funciona pelo teclado')

  // 7. Pedidos: nenhum fora de vista ou com alguém escrevendo.
  const count = (p: Any) => {
    const seen = { n: 0 }
    p.on('request', (r: Any) => new URL(r.url()).pathname === '/api/rooms' && r.method() === 'GET' && seen.n++)
    return seen
  }
  const hidden = await visit(mobile)
  const writing = await visit(mobile)
  const watching = await visit(mobile)
  for (const p of [hidden, writing, watching]) {
    await p.goto(BASE)
    await heading(p, 'Salas esperando alguém')
    await p.waitForTimeout(500)
  }
  await hidden.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await writing.getByLabel('Seu nome').fill('Beto')
  const seen = [hidden, writing, watching].map(count)
  await watching.waitForTimeout(43_000)
  check(seen[0]!.n === 0 && seen[1]!.n === 0 && seen[2]!.n === 2, `pedidos em 43 s: ${seen[0]!.n} fora de vista, ${seen[1]!.n} escrevendo, ${seen[2]!.n} olhando`)
  await hidden.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await hidden.waitForTimeout(500)
  check(seen[0]!.n === 1, 'ao voltar para a página, a lista se atualiza na hora')

  // 8. A lista falha ou a internet cai: o resto da página continua.
  const broken = await visit({ ...mobile, serviceWorkers: 'block' })
  let down = true
  await broken.route('**/api/rooms', (route: Any) => (down && route.request().method() === 'GET' ? route.abort() : route.continue()))
  await broken.goto(BASE)
  await broken.getByText('Não deu para carregar as salas. Tentando de novo.').waitFor()
  await broken.getByLabel('Só por convite').check()
  const alone = await create(broken, 'Caio')
  check(alone.length === 9, 'com a lista fora do ar, dá para criar sala')
  await broken.getByRole('link', { name: 'Salas' }).tap()
  await broken.getByRole('link', { name: /Fácil/ }).tap()
  await heading(broken, 'Sua vez')
  await broken.getByRole('link', { name: 'Início' }).tap()
  down = false
  await refresh(broken)
  check((await broken.getByText('Não deu para carregar').count()) === 0, 'e jogar contra o computador; quando a lista volta, ela aparece')
  await broken.context().setOffline(true)
  await broken.getByText('Sem internet agora.').waitFor()
  check((await broken.getByRole('heading', { name: 'Salas esperando alguém' }).count()) === 0, 'sem internet, a lista sai da tela')
  await broken.context().setOffline(false)
  await heading(broken, 'Salas esperando alguém')

  // 9. Tamanhos de tela, com salas na lista.
  await host.getByRole('link', { name: 'Salas' }).tap()
  await create(host, 'Benedita', 'jabuticaba')
  const sizes: [number, number][] = [
    [320, 568],
    [360, 740],
    [390, 844],
    [768, 1024],
    [844, 390],
    [1280, 720],
  ]
  await refresh(watching)
  for (const [width, height] of sizes) {
    for (const p of [watching, host]) {
      await p.setViewportSize({ width, height })
      await p.waitForTimeout(100)
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      if (wide > 0) throw new Error(`FALHOU: ${width}x${height} passa ${wide}px da tela`)
    }
    if (width === 320) await watching.screenshot({ path: `${SHOTS}/9-lista-320.png`, fullPage: true })
  }
  check(true, 'lista e tela de espera cabem de 320 a 1280 px')

  await host.getByRole('link', { name: 'Salas' }).tap()
  await host.waitForTimeout(300)
  check(errors.length === 0, `sem erros na página${errors.length ? `: ${errors.join(' | ')}` : ''}`)
  for (const p of [host, guest, late, keys, hidden, writing, watching, broken]) await p.context().close()
}
