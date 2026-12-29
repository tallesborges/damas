/**
 * O Centro de Treinamento na tela: treino por fundamento e misto, erros, dicas, reforço, retomada,
 * tempo parado, revisão com data e tamanhos de tela. Não cria salas nem fala com o servidor.
 * Roda dentro do playwright-cli; veja tests/run-browser.ts.
 */
import { BANK } from '../src/client/training/bank'
import type { Drill } from '../src/client/training/drills'
import { openBank } from '../src/client/training/pick'
import type { Mode, Progress } from '../src/client/training/progress'
import { moveName, optionsFor, type Task } from '../src/client/training/solver'
import { THEMES } from '../src/client/training/themes'
import { Trainer } from '../src/client/training/trainer'
import { boardAfter, legalMoves } from '../src/shared/rules'
import { type Any, board, drawn, keyboardFocus, square } from './screen'

export async function run(page: Any, BASE: string, SHOTS: string) {
  const log: string[] = ['== Centro de Treinamento']
  try {
    await practice(page, BASE, SHOTS, log)
    return log
  } catch (error) {
    throw new Error(`${error}\nAté aqui:\n${log.join('\n')}`)
  }
}

async function practice(page: Any, BASE: string, SHOTS: string, log: string[]) {
  const bank = openBank(BANK)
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
  const shot = async (p: Any, name: string, options: Any = {}) => {
    await p.waitForTimeout(500)
    await p.screenshot({ path: `${SHOTS}/${name}.png`, ...options })
  }

  const saved = (p: Any): Promise<Progress> => p.evaluate(() => JSON.parse(localStorage.getItem('damas:treino') ?? '{}'))
  /** Muda o registro e recarrega: é como a página lê o que outra visita deixou. */
  const rewrite = async (p: Any, edit: (progress: Any) => void) => {
    const progress = await saved(p)
    edit(progress)
    await p.evaluate((text: string) => localStorage.setItem('damas:treino', text), JSON.stringify(progress))
  }
  const says = (p: Any, text: string | RegExp) => p.locator('.coach > p').first().filter({ hasText: text }).waitFor()
  const said = (p: Any): Promise<string> => p.locator('.coach > p').first().textContent()
  const press = (p: Any, name: string) => p.getByRole('button', { name, exact: true }).tap()
  const myTurn = (p: Any) => p.locator('.board[data-turn]').waitFor()
  const tap = async (p: Any, path: number[]) => {
    for (const sq of path) await square(p, sq).tap()
  }
  const settled = async (p: Any) => {
    for (let i = 0; i < 80; i++) {
      if ((await board(p)) === (await drawn(p))) return
      await p.waitForTimeout(50)
    }
    throw new Error('as tampinhas não batem com a posição')
  }

  /** O exercício na tela, conferido com o banco. */
  const current = async (p: Any, mode: Mode): Promise<{ drill: Drill; task: Task; trainer: Trainer }> => {
    await myTurn(p)
    const session = (await saved(p)).sessions[mode]!
    const drill = bank.byId.get(session.id)!
    const task = mode === 'misto' ? drill.mixed! : drill
    return { drill, task, trainer: new Trainer(task) }
  }

  /** Resolve pela tela, conferindo cada resposta das pretas com as regras. */
  const solve = async (p: Any, trainer: Trainer, choose = (n: number) => n - 1, from: number[][] = []) => {
    const moves = [...from]
    let attempt = trainer.follow(moves)!
    for (;;) {
      await myTurn(p)
      const shown = await board(p)
      if (shown !== attempt.board) throw new Error(`a tela mostra ${shown}, a regra diz ${attempt.board}`)
      const good = trainer.good(attempt)
      const { move } = good[choose(good.length)]!
      await tap(p, move.path)
      moves.push(move.path)
      attempt = trainer.follow(moves)!
      if (attempt.status === 'certo') break
      const waiting = attempt.board
      await p.waitForFunction(
        () => document.querySelector('.board[data-turn]') || document.querySelector('.coach')?.getAttribute('data-tone') === 'certo',
      )
      const after = await board(p)
      const reply = legalMoves(waiting, 'b').find((m) => boardAfter(waiting, m) === after)
      if (!reply) throw new Error(`resposta ilegal das pretas: ${waiting} -> ${after}`)
      moves.push(reply.path)
      attempt = trainer.follow(moves)!
      if (attempt.status === 'certo') break
    }
    await says(p, 'Muito bem!')
    await settled(p)
    return moves.length
  }

  /** Um lance legal que não serve. */
  const wrong = (trainer: Trainer) => {
    const attempt = trainer.follow([])!
    return optionsFor(attempt.board, 'w').find(({ move }) => trainer.follow([move.path])!.status === 'errou')!.move
  }
  /** Espera passar do limite de chute, contado pelo jogo. */
  const think = (p: Any, ms = 1700) => p.waitForTimeout(ms)

  const fits = (p: Any): Promise<Any> =>
    p.evaluate(() => {
      const box = document.querySelector('.board')!.getBoundingClientRect()
      const button = document.querySelector('.coach .button')!.getBoundingClientRect()
      return {
        wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        cell: document.querySelector('.sq')!.getBoundingClientRect().width,
        board: box.top >= 0 && box.bottom <= innerHeight + scrollY,
        below: Math.round(button.bottom - innerHeight),
      }
    })

  // 1. Achar o treino: página inicial, Escola e endereço direto.
  const phone = await open(mobile)
  await phone.goto(BASE)
  const door = phone.getByRole('link', { name: /Centro de Treinamento/ })
  await door.waitFor()
  const place = await door.boundingBox()
  check(place.y + place.height <= 844, 'o treino aparece na primeira tela da página inicial')
  check((await phone.getByRole('link', { name: /Escola de Damas/ }).count()) === 1, 'e a Escola continua lá')
  await shot(phone, 't1-inicio')
  await door.tap()
  await phone.getByRole('heading', { name: 'Centro de Treinamento' }).waitFor()
  check(new URL(phone.url()).pathname === '/treino', 'endereço direto do treino: /treino')
  const names = await phone.locator('.fundamentals li strong').allTextContents()
  check(names.join() === THEMES.map((t) => t.name).join(), `seis fundamentos: ${names.join(', ')}`)
  await shot(phone, 't2-centro')
  await phone.goto(`${BASE}/escola`)
  await phone.getByRole('link', { name: /Centro de Treinamento/ }).tap()
  await phone.getByRole('heading', { name: 'Centro de Treinamento' }).waitFor()
  check(true, 'a Escola leva ao treino')
  await phone.goto(`${BASE}/treino/nao-existe`)
  await phone.getByRole('heading', { name: 'Centro de Treinamento' }).waitFor()
  check(true, 'fundamento desconhecido abre o Centro')
  calls.length = 0

  // 2. Um fundamento: acerto de primeira, próximo na hora, sem repetir posição.
  await phone.getByRole('link', { name: /^Sacrifícios e iscas/ }).tap()
  let now = await current(phone, 'iscas')
  check(new URL(phone.url()).pathname === '/treino/iscas' && now.drill.theme === 'iscas' && now.drill.level === 1, 'treino de iscas, começando pela dificuldade 1')
  check((await phone.locator('[data-must], [data-ring], [data-next]').count()) === 0, 'nada vem marcado no tabuleiro')
  await shot(phone, 't3-exercicio')
  const seen = new Set<string>()
  for (let i = 0; i < 4; i++) {
    now = await current(phone, 'iscas')
    seen.add(now.drill.id)
    await think(phone)
    await solve(phone, now.trainer)
    if (i === 0) await shot(phone, 't4-acerto')
    const started = Date.now()
    await press(phone, 'Próxima')
    await myTurn(phone)
    if (i === 0) check(Date.now() - started < 1500, `a próxima posição abre em ${Date.now() - started} ms`)
  }
  now = await current(phone, 'iscas')
  check(seen.size === 4 && !seen.has(now.drill.id), 'cinco posições diferentes seguidas')
  check(now.drill.level === 2, 'acertos fáceis: a dificuldade subiu para 2')

  // 3. Erro: explicação, lances que mostram o porquê, nova chance e reforço parecido.
  const missed = now
  const slip = wrong(missed.trainer)
  const { miss } = missed.trainer.follow([slip.path])!
  await tap(phone, slip.path)
  await says(phone, 'Ainda não.')
  const end = miss!.line.reduce(boardAfter, boardAfter(missed.drill.board, slip))
  await phone.waitForFunction((want: number) => document.querySelectorAll('.piece').length === want, [...end].filter((c) => c !== '.').length)
  for (let i = 0; i < 60 && (await board(phone)) !== end; i++) await phone.waitForTimeout(100)
  check((await board(phone)) === end, `erro (${moveName(slip)}): a tela mostra o que acontece em ${miss!.line.length} lances`)
  await settled(phone)
  await shot(phone, 't5-erro')
  let record = await saved(phone)
  const mastery = record.tracks.iscas.mastery
  check(record.tracks.iscas.results.at(-1)!.first === false, 'o erro foi registrado na hora')
  await phone.reload()
  await says(phone, 'Ainda não.')
  check((await saved(phone)).tracks.iscas.results.length === record.tracks.iscas.results.length, 'recarregar não apaga nem repete o erro')
  await press(phone, 'Tentar de novo')
  await myTurn(phone)
  check((await board(phone)) === missed.drill.board, 'tentar de novo devolve a posição')
  await solve(phone, missed.trainer)
  record = await saved(phone)
  check(record.tracks.iscas.mastery === mastery, 'acertar depois do erro não rende domínio')
  check((await phone.locator('.growth').textContent()).includes('A próxima treina a mesma ideia'), 'e a tela diz o que vem')
  await press(phone, 'Próxima')
  now = await current(phone, 'iscas')
  check(now.drill.id !== missed.drill.id && now.drill.kind === missed.drill.kind && now.drill.board !== missed.drill.board, 'reforço: outra posição, da mesma variação')

  // 4. Dicas, uma de cada vez.
  const spots = /\b[a-h][1-8]\b/
  await press(phone, 'Dica')
  await says(phone, 'Dica 1 de 4.')
  check(!spots.test(await said(phone)) && (await phone.locator('[data-must], [data-ring]').count()) === 0, 'primeira dica: o que procurar')
  await press(phone, 'Outra dica')
  await says(phone, 'Dica 2 de 4.')
  check(!spots.test(await said(phone)) && (await phone.locator('[data-must], [data-ring]').count()) === 0, 'segunda dica: o que esperar do lance')
  await shot(phone, 't6-dica')
  await phone.reload()
  await says(phone, 'Dica 2 de 4.')
  check(true, 'recarregar não esconde que a dica foi usada')
  await press(phone, 'Outra dica')
  check((await phone.locator('[data-must]').count()) > 0 && (await phone.locator('[data-ring]').count()) === 0, 'terceira dica: a peça')
  await press(phone, 'Outra dica')
  check((await phone.locator('[data-ring]').count()) > 0 && (await phone.getByRole('button', { name: 'Outra dica' }).isDisabled()), 'quarta dica: a casa, e não há quinta')
  await shot(phone, 't7-dica-da-casa')
  await solve(phone, now.trainer, () => 0)
  record = await saved(phone)
  check(record.tracks.iscas.results.at(-1)!.hint === 4 && record.tracks.iscas.mastery < mastery, 'com a casa à mostra, o domínio não sobe')
  await press(phone, 'Próxima')

  // 5. Retomada no meio e tempo de raciocínio.
  await rewrite(phone, (p) => {
    p.tracks.armadilhas.mastery = 2.1
  })
  await phone.goto(`${BASE}/treino/armadilhas`)
  now = await current(phone, 'armadilhas')
  for (let i = 0; now.drill.within < 3 && i < 12; i++) {
    await think(phone, 200)
    await solve(phone, now.trainer)
    await press(phone, 'Próxima')
    now = await current(phone, 'armadilhas')
  }
  check(now.drill.within >= 2, `posição de ${now.drill.within} lances, dificuldade ${now.drill.level}`)
  await phone.getByRole('button', { name: 'Regras' }).tap()
  await phone.waitForTimeout(2500)
  await phone.getByRole('button', { name: 'Fechar' }).tap()
  const other = await phone.context().newPage()
  await other.goto(`${BASE}/treino`)
  await phone.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await phone.waitForTimeout(2500)
  await phone.evaluate(() => {
    Reflect.deleteProperty(document, 'visibilityState')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await other.close()
  await tap(phone, now.trainer.good(now.trainer.follow([])!)[0]!.move.path)
  const { ms } = (await saved(phone)).sessions.armadilhas!
  check(ms < 4000, `regras abertas e página escondida por 5 s não contam: ${ms} ms de raciocínio`)
  await myTurn(phone)
  const middle = await board(phone)
  await phone.reload()
  await myTurn(phone)
  check((await said(phone)).startsWith('Bom lance!'), 'recarregar no meio continua no meio')
  if (middle !== (await board(phone))) check(legalMoves(middle, 'w').length > 0, 'as pretas responderam de novo')
  await phone.goto(`${BASE}/treino/defesa`)
  await myTurn(phone)
  await phone.goto(`${BASE}/treino/armadilhas`)
  await myTurn(phone)
  check((await saved(phone)).sessions.armadilhas!.id === now.drill.id, 'sair para outro treino e voltar mantém o exercício')
  await phone.waitForTimeout(300)
  const first = now.trainer.good(now.trainer.follow([])!)[0]!.move.path
  const waiting = now.trainer.follow([first])!
  const reply = legalMoves(waiting.board, 'b').find((m) => boardAfter(waiting.board, m) === middle)!
  if ((await board(phone)) === middle) await solve(phone, now.trainer, undefined, [first, reply.path])

  // 6. Misto: nada na tela entrega o fundamento antes da hora.
  const mixed = await open(mobile)
  await mixed.goto(`${BASE}/treino`)
  await mixed.getByRole('link', { name: /^Treino misto/ }).tap()
  const giveaway = new RegExp([...THEMES.map((t) => t.name), 'isca', 'sacrif', 'armadilha', 'defesa', 'centro d[oe] (tab|jogo)', 'casas marcadas', 'múltipla'].join('|'), 'i')
  const themes: string[] = []
  for (let i = 0; i < 12; i++) {
    const { drill, trainer } = await current(mixed, 'misto')
    themes.push(drill.theme)
    const hidden = await mixed.evaluate(() => `${document.title.replace('Centro de Treinamento', '')} ${location.href} ${document.getElementById('root')!.innerHTML}`)
    const leak = giveaway.exec(hidden)
    if (leak) throw new Error(`FALHOU: o misto entrega “${leak[0]}” em ${drill.theme}`)
    if ((await mixed.locator('[data-must], [data-ring], [data-next]').count()) > 0) throw new Error('FALHOU: o misto marca o tabuleiro')
    if (i === 0) await shot(mixed, 't8-misto')
    if (i === 1) {
      const bad = wrong(trainer)
      await tap(mixed, bad.path)
      await says(mixed, 'Ainda não.')
      if (giveaway.test(await mixed.locator('.coach').textContent())) throw new Error('FALHOU: o erro entrega o fundamento')
      await press(mixed, 'Tentar de novo')
    }
    await think(mixed, i < 3 ? 1700 : 100)
    await solve(mixed, trainer, (n) => (i % 2 ? 0 : n - 1))
    const told = await mixed.locator('.coach').textContent()
    if (!told.includes('O padrão:')) throw new Error('FALHOU: depois de resolver, o misto explica o padrão')
    if (i === 0) await shot(mixed, 't9-misto-explicado')
    await press(mixed, 'Próxima')
  }
  check(new Set(themes).size >= 4, `misto: 12 posições resolvidas, ${new Set(themes).size} fundamentos, sem entregar nenhum: ${themes.join(', ')}`)
  const count = themes.filter((t, i) => i > 1 && t === themes[1]).length
  check(count >= 1, 'o fundamento errado voltou depois, sem aviso')
  await current(mixed, 'misto')
  await press(mixed, 'Dica')
  check(!giveaway.test(await said(mixed)), 'no misto, a primeira dica ainda não diz o fundamento')
  await press(mixed, 'Outra dica')
  check(giveaway.test(await said(mixed)), 'a segunda dica diz')

  // 7. Evolução e revisão com data.
  await mixed.goto(`${BASE}/treino`)
  await mixed.getByText(/^Hoje: 12 posições/).waitFor()
  const today = await mixed.evaluate(() => {
    const d = new Date()
    return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
  })
  const past = (n: number, first: number, extra: Any = {}) =>
    Array.from({ length: n }, (_, i) => ({ id: `x${i}`, level: 3, first: i >= n - first, hint: 0, seconds: 40 - 2 * i, quick: true, at: Date.now() - 86_400_000, ...extra }))
  await rewrite(mixed, (p) => {
    p.tracks.iscas = { mastery: 3.4, results: past(10, 8), due: today, gap: 3, passed: 0 }
    p.tracks.finais = { mastery: 4.2, results: past(10, 9), due: today + 7, gap: 7, passed: 0 }
    p.tracks.centro = { mastery: 1.3, results: past(10, 4).map((r) => (r.first ? r : { ...r, cause: 'abriu' })), due: null, gap: 0, passed: 0 }
    p.tracks.defesa = { mastery: 5, results: past(10, 10), due: today + 30, gap: 30, passed: 0 }
  })
  await mixed.reload()
  await mixed.getByText('1 fundamento para rever hoje.').waitFor()
  const rows = await mixed.locator('.fundamentals li').allTextContents()
  check(rows[0]!.includes('Hora de rever') && rows[5]!.includes('Volta no misto em 7 dias'), 'a página diz o que rever hoje e quando o dominado volta')
  check(rows[2]!.includes('tirar a peça que protegia outra') && rows[4]!.includes('Automático'), 'e aponta o erro mais comum e o nível de cada fundamento')
  await shot(mixed, 't10-evolucao', { fullPage: true })
  await mixed.getByText('Como o treino mede você').tap()
  await mixed.getByText('Não há prazo.').waitFor()
  await rewrite(mixed, (p) => {
    for (const { id } of THEMES) if (id !== 'iscas') p.tracks[id] = { mastery: 4, results: past(6, 6), due: today + 9, gap: 14, passed: 0 }
    p.sessions = {}
    p.again = {}
    p.recent = []
  })
  await mixed.goto(`${BASE}/treino/misto`)
  let reviews = 0
  for (let i = 0; i < 2; i++) {
    const { drill, trainer } = await current(mixed, 'misto')
    if (drill.theme === 'iscas') reviews++
    await think(mixed)
    await solve(mixed, trainer)
    await press(mixed, 'Próxima')
    await myTurn(mixed)
  }
  check(reviews >= 1, `revisão vencida: iscas em ${reviews} das 2 primeiras do misto`)
  await mixed.context().close()

  // 8. Toque impossível, captura pela metade e aviso.
  await rewrite(phone, (p) => {
    p.sessions = {}
  })
  await phone.goto(`${BASE}/treino/capturas`)
  now = await current(phone, 'capturas')
  const idle = [...now.drill.board].findIndex((c, sq) => /w/i.test(c) && !legalMoves(now.drill.board, 'w').some((m) => m.path[0] === sq))
  if (idle >= 0) {
    await square(phone, idle).tap()
    await says(phone, 'Não pode.')
    check((await phone.locator('[data-must], [data-next]').count()) === 0, 'peça errada: explica a regra e não aponta a certa')
  }
  record = await saved(phone)
  check(record.tracks.capturas.results.length === 0, 'toque recusado não conta como erro')

  // Duas abas no mesmo treino: a atrasada segue a outra, sem apagar nem contar de novo.
  await phone.goto(`${BASE}/treino/centro`)
  now = await current(phone, 'centro')
  const twin = await phone.context().newPage()
  twin.setDefaultTimeout(15_000)
  await twin.goto(`${BASE}/treino/centro`)
  await myTurn(twin)
  await think(twin)
  await solve(twin, now.trainer)
  await press(twin, 'Próxima')
  const ahead = await current(twin, 'centro')
  record = await saved(twin)
  await press(phone, 'Dica')
  await phone.waitForFunction((want: string) => JSON.parse(localStorage.getItem('damas:treino')!).sessions.centro.id === want, ahead.drill.id)
  await myTurn(phone)
  check((await board(phone)) === ahead.drill.board, 'duas abas: a atrasada passa para o exercício que a outra abriu')
  check(JSON.stringify((await saved(phone)).tracks) === JSON.stringify(record.tracks), 'e nada foi contado de novo')
  await twin.close()

  // Um lance que também vence, mas demora mais, não é erro.
  const slow = bank.drills.finais.find((d) => {
    const trainer = new Trainer(d)
    return optionsFor(d.board, 'w').some(({ move }) => trainer.follow([move.path])!.status === 'lento')
  })!
  await rewrite(phone, (p) => {
    p.sessions = { finais: { id: slow.id, moves: [], round: 1, version: 0, hints: 0, helped: 0, missed: false, late: false, scored: false, fresh: true, ms: 2000 } }
  })
  await phone.goto(`${BASE}/treino/finais`)
  now = await current(phone, 'finais')
  await tap(phone, optionsFor(slow.board, 'w').find(({ move }) => now.trainer.follow([move.path])!.status === 'lento')!.move.path)
  await says(phone, 'Quase.')
  check((await saved(phone)).tracks.finais.results.length === 0, 'lance que vence com atraso: avisa, e não conta como erro')
  await press(phone, 'Tentar de novo')
  await solve(phone, now.trainer)
  check((await phone.locator('.growth').textContent()).includes('com um desvio'), 'e o acerto depois dele vale um pouco menos')

  // 9. Da lição para o treino do mesmo fundamento.
  await phone.goto(`${BASE}/escola/isca`)
  await myTurn(phone)
  await square(phone, 'e3').tap()
  await square(phone, 'f4').tap()
  await phone.waitForTimeout(1500)
  await myTurn(phone)
  const last = legalMoves(await board(phone), 'w')[0]!
  await tap(phone, last.path)
  await phone.getByRole('button', { name: 'Praticar' }).tap()
  await current(phone, 'iscas')
  check(new URL(phone.url()).pathname === '/treino/iscas', 'ao terminar a lição, “Praticar” abre o fundamento dela')

  // 10. Todos os fundamentos na menor tela, do mais fácil ao mais difícil.
  const small = await open({ ...mobile, viewport: { width: 320, height: 568 } })
  await small.goto(`${BASE}/treino`)
  await small.getByRole('heading', { name: 'Centro de Treinamento' }).waitFor()
  check((await small.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, 'Centro em 320x568: nada cortado')
  await shot(small, 't11-centro-320', { fullPage: true })
  let lowest = { cell: 99, below: -999, at: '' }
  const low = async (p: Any, at: string) => {
    const { below } = await fits(p)
    if (below > lowest.below) lowest = { ...lowest, below, at }
  }
  for (const { id } of THEMES) {
    for (const level of [1, 3, 5]) {
      await rewrite(small, (p) => {
        p.tracks ??= {}
        p.tracks[id] = { mastery: level - 1, results: [], due: null, gap: 0, passed: 0 }
        p.sessions = {}
        p.again = {}
      })
      await small.goto(`${BASE}/treino/${id}`)
      const { drill, trainer } = await current(small, id)
      if (drill.level !== level) throw new Error(`${id}: pediu dificuldade ${level}, veio ${drill.level}`)
      const m = await fits(small)
      if (m.wide > 0 || !m.board || m.cell < 32) throw new Error(`${id} ${level}: ${JSON.stringify(m)}`)
      lowest.cell = Math.min(lowest.cell, m.cell)
      await low(small, `${id}, ${level}`)
      const bad = wrong(trainer)
      await tap(small, bad.path)
      await says(small, 'Ainda não.')
      await low(small, `${id}, ${level}, erro`)
      if (id === 'centro' && level === 3) await shot(small, 't12-erro-320')
      await press(small, 'Tentar de novo')
      await solve(small, trainer, () => 0)
      await low(small, `${id}, ${level}, acerto`)
      if (id === 'defesa' && level === 3) await shot(small, 't13-acerto-320')
    }
  }
  check(lowest.below <= 0, `320x568: 18 exercícios, casas de ${lowest.cell.toFixed(0)}px ou mais, botão sempre à vista (${lowest.below}px em ${lowest.at})`)
  await small.context().close()

  // 11. Computador, teclado e outros tamanhos.
  const desk = await open({ viewport: { width: 1280, height: 720 } })
  await desk.goto(`${BASE}/treino`)
  await desk.getByRole('heading', { name: 'Centro de Treinamento' }).waitFor()
  await shot(desk, 't14-centro-1280x720')
  await desk.goto(`${BASE}/treino/defesa`)
  now = await current(desk, 'defesa')
  const { move } = now.trainer.good(now.trainer.follow([])!)[0]!
  const spot = (sq: number) => 'abcdefgh'[sq & 7]! + (8 - (sq >> 3))
  const { changed, ring } = await keyboardFocus(desk, spot(move.path[0]!))
  check(changed < 0.02 && ring > 0.3, 'foco do teclado visível, sem cobrir a peça')
  await desk.keyboard.press('Enter')
  for (const sq of move.path.slice(1)) {
    await keyboardFocus(desk, spot(sq))
    await desk.keyboard.press('Enter')
  }
  if (now.trainer.follow([move.path])!.status !== 'certo') {
    await desk.waitForFunction(() => document.querySelector('.board[data-turn]') || document.querySelector('.coach[data-tone="certo"]'))
    if (await desk.locator('.board[data-turn]').count()) {
      const take = legalMoves(await board(desk), 'w')[0]!
      for (const sq of take.path) {
        await keyboardFocus(desk, spot(sq))
        await desk.keyboard.press('Enter')
      }
    }
  }
  await says(desk, 'Muito bem!')
  await desk.waitForFunction(() => document.activeElement?.textContent === 'Próxima')
  const done = now.drill.id
  await desk.keyboard.press('Enter')
  await myTurn(desk)
  check((await saved(desk)).sessions.defesa!.id !== done && (await desk.evaluate(() => document.activeElement?.tagName)) === 'H1', 'só pelo teclado: resolve, Enter abre a próxima, e o foco vai para o objetivo')
  for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [844, 390], [1280, 720]]) {
    await desk.setViewportSize({ width, height })
    await desk.waitForTimeout(150)
    const m = await fits(desk)
    check(m.wide <= 0 && m.board && m.below <= 0 && m.cell >= 32, `${width}x${height}: casa de ${m.cell.toFixed(0)}px, tudo visível`)
    if (width === 844 || width === 1280) await shot(desk, `t15-exercicio-${width}x${height}`)
  }
  await desk.context().close()

  const keys = await phone.evaluate(() => Object.keys(localStorage).sort())
  check(keys.join() === 'damas:escola:agora,damas:escola:tampinhas,damas:treino', `só a chave do treino e as da Escola: ${keys.join(', ')}`)
  check(calls.length === 0, 'o treino não fala com o servidor')
  check(errors.length === 0, `sem erros no console${errors.length ? `: ${errors.join(' | ')}` : ''}`)
  await phone.context().close()
}
