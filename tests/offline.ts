/**
 * O modo contra o computador e o jogo sem internet, em etapas. Entre uma e outra, o navegador fecha
 * de verdade e o servidor é desligado ou trocado; veja tests/run-offline.ts.
 */
import { BANK } from '../src/client/training/bank'
import { openBank } from '../src/client/training/pick'
import type { Mode } from '../src/client/training/progress'
import { Trainer } from '../src/client/training/trainer'
import { think } from '../src/offline/bot'
import { boardAfter, type Color, legalMoves, newGame, other } from '../src/shared/rules'
import { type Any, board, drawn, square } from './screen'

export type Step =
  | 'publicando'
  | 'publicado'
  | 'primeira-visita'
  | 'sem-servidor'
  | 'versao-nova'
  | 'versao-nova-sem-servidor'
  | 'publicacao-quebrada'
  | 'publicacao-quebrada-sem-servidor'

export async function run(page: Any, BASE: string, SHOTS: string, step: Step) {
  const log: string[] = [`== ${step}`]
  try {
    await steps(page, BASE, SHOTS, step, log)
    return log
  } catch (error) {
    await page.screenshot({ path: `${SHOTS}/falha.png` }).catch(() => {})
    throw new Error(`${error}\nAté aqui:\n${log.join('\n')}`)
  }
}

async function steps(page: Any, BASE: string, SHOTS: string, step: Step, log: string[]) {
  const errors: string[] = []
  const calls: string[] = []
  const check = (ok: unknown, what: string) => {
    if (!ok) throw new Error(`FALHOU: ${what}`)
    log.push(`ok ${what}`)
  }
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (e: Error) => errors.push(String(e)))
  page.on('request', (r: Any) => r.url().includes('/api/') && calls.push(r.url()))

  const ready = () => page.getByText('Pronto para jogar sem internet.').first().waitFor()
  const heading = (name: string | RegExp) => page.getByRole('heading', { name }).waitFor()
  const tile = (name: string) => page.getByRole('link', { name: new RegExp(name) })
  const stored = (): Promise<Record<string, string[]>> =>
    page.evaluate(async () => {
      const all: Record<string, string[]> = {}
      for (const name of await caches.keys()) {
        all[name] = (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search)
      }
      return all
    })
  const script = (): Promise<string> => page.locator('script[type=module]').getAttribute('src')
  const keep = (key: string, value: string) =>
    page.evaluate(([k, v]: string[]) => localStorage.setItem(`teste:${k}`, v!), [key, value])
  const kept = (key: string): Promise<string> => page.evaluate((k: string) => localStorage.getItem(`teste:${k}`), key)

  const over = async () => /venceu|Empate/.test(await page.locator('.status h2').textContent())
  const myTurn = () => page.locator('.status h2', { hasText: /Sua vez|venceu|Empate/ }).waitFor()
  const mine = async (): Promise<Color> => ((await page.locator('.plate.me').textContent()).includes('brancas') ? 'w' : 'b')
  const settled = async () => {
    for (let i = 0; i < 40; i++) {
      if ((await board(page)) === (await drawn(page))) return
      await page.waitForTimeout(50)
    }
    throw new Error('as tampinhas não batem com a posição')
  }

  /** Joga um lance pela tela e confere que a resposta do computador é legal. Devolve `false` no fim da partida. */
  const turn = async (): Promise<boolean> => {
    await myTurn()
    if (await over()) return false
    const me = await mine()
    const now = await board(page)
    const { path } = think({ ...newGame(), board: now, turn: me, seen: [now + me] }, 'medio', { now: () => Date.now() })
    for (const sq of path) await square(page, sq).tap()
    const after = legalMoves(now, me).filter((m) => m.path.join() === path.join()).map((m) => boardAfter(now, m))[0]!
    await page.waitForFunction((b: string) => document.querySelector('.status h2')?.textContent !== 'Sua vez' || b === '', now)
    await myTurn()
    const shown = await board(page)
    const answers = legalMoves(after, other(me)).map((m) => boardAfter(after, m))
    if (shown !== after && !answers.includes(shown)) throw new Error(`resposta ilegal: ${after} -> ${shown}`)
    await settled()
    return !(await over())
  }
  const finish = async () => {
    let turns = 1
    while (await turn()) if (++turns > 150) throw new Error('partida sem fim')
    return turns
  }

  // Na Escola.
  const says = (text: string) => page.locator('.coach > p').first().filter({ hasText: text }).waitFor()
  const play = async (...squares: string[]) => {
    await page.locator('.board[data-turn]').waitFor()
    for (const sq of squares) await square(page, sq).tap()
  }
  const earned = async (title: string) => {
    await page.goto(`${BASE}/escola`)
    await heading('Escola de Damas')
    return (await page.getByRole('link', { name: new RegExp(`${title}, concluída`) }).count()) === 1
  }

  // No treino.
  const bank = openBank(BANK)
  const drillOf = (mode: Mode): Promise<string> =>
    page.evaluate((m: string) => JSON.parse(localStorage.getItem('damas:treino')!).sessions[m].id, mode)
  const practised = (): Promise<number> =>
    page.evaluate(() => {
      const { tracks } = JSON.parse(localStorage.getItem('damas:treino') ?? '{"tracks":{}}')
      return Object.values(tracks as Any).reduce((sum: number, track: Any) => sum + track.results.length, 0)
    })
  const solve = async (mode: Mode) => {
    await page.locator('.board[data-turn]').waitFor()
    const drill = bank.byId.get(await drillOf(mode))!
    const trainer = new Trainer(mode === 'misto' ? drill.mixed! : drill)
    await page.waitForTimeout(1700)
    const moves: number[][] = []
    for (let now = trainer.follow([])!; now.status !== 'certo'; now = trainer.follow(moves)!) {
      const { move } = trainer.good(now)[0]!
      for (const sq of move.path) await square(page, sq).tap()
      moves.push(move.path)
      const waiting = trainer.follow(moves)!
      if (waiting.status === 'certo') break
      await page.waitForFunction(() => document.querySelector('.board[data-turn]') || document.querySelector('.coach[data-tone=certo]'))
      const shown = await board(page)
      moves.push(legalMoves(waiting.board, 'b').find((m) => boardAfter(waiting.board, m) === shown)!.path)
    }
    await says('Muito bem!')
  }

  if (step === 'publicando') {
    await page.goto(BASE)
    await page.getByText('Tentando guardar de novo.').waitFor()
    check(Object.keys(await stored()).length === 0, 'primeira visita no meio de uma publicação: nada pela metade fica guardado')
    await page.evaluate(() => Object.assign(globalThis, { mesmaPagina: true }))
  }

  if (step === 'publicado') {
    page.setDefaultTimeout(60_000)
    await ready()
    check(await page.evaluate(() => 'mesmaPagina' in globalThis), 'publicação completa: fica pronto sozinho, sem recarregar')
  }

  if (step === 'primeira-visita') {
    await page.goto(BASE)
    await ready()
    check(true, 'na primeira visita, a tela avisa quando o jogo já funciona sem internet')
    const files = await stored()
    check(Object.keys(files).length === 1, 'uma versão guardada')

    await page.getByLabel('Seu nome').fill('Benedita')
    await page.getByLabel('Só por convite').check()
    await page.getByText('Pedir senha para entrar').tap()
    await page.getByLabel('Senha da sala').fill('jabuticaba')
    await page.getByRole('button', { name: 'Criar sala' }).tap()
    await heading('Falta uma pessoa')
    await keep('sala', page.url())
    await page.reload()
    await heading('Falta uma pessoa')
    await page.getByRole('link', { name: 'Salas' }).tap()
    await page.locator('.room', { hasText: 'Esperando alguém entrar' }).waitFor()

    await tile('Médio').tap()
    calls.length = 0
    for (let i = 0; i < 3; i++) await turn()
    check(calls.length === 0, 'contra o computador, nenhum pedido ao servidor')
    await keep('medio', await board(page))

    await page.goto(`${BASE}/escola/domino`)
    await play('d2', 'e3')
    await says('Bom lance!')
    await keep('domino', await board(page))
    await page.goto(`${BASE}/treino/iscas`)
    await page.locator('.board[data-turn]').waitFor()
    await page.getByRole('button', { name: 'Dica', exact: true }).tap()
    await says('Dica 1 de 4.')
    await keep('isca', await drillOf('iscas'))
    const now = await stored()
    check(JSON.stringify(now) === JSON.stringify(files), 'sala, convite, senha e API não entraram no cache')
    check(
      Object.values(now).flat().every((path) => path === '/' || path === '/icone.svg' || /^\/assets\/[\w-]+\.(js|css|woff2)$/.test(path)),
      `só arquivos públicos do jogo no cache: ${Object.values(now).flat().length}`,
    )
    await keep('script', await script())
  }

  if (step === 'sem-servidor') {
    await page.goto(BASE)
    await heading('Contra o computador')
    await ready()
    check((await script()) === (await kept('script')), 'com o servidor desligado, a página reabre')
    await page.locator('.room', { hasText: 'Precisa de internet para abrir' }).waitFor()
    check((await tile('Médio').textContent()).includes('Continuar'), 'a partida começada aparece para continuar')
    await page.screenshot({ path: `${SHOTS}/1-inicio-sem-servidor.png`, fullPage: true })

    await tile('Escola de Damas').tap()
    await page.getByRole('button', { name: /^Continuar: Dominó|^Começar: Dominó/ }).tap()
    await says('Bom lance!')
    check((await board(page)) === (await kept('domino')), 'sem servidor, a lição da Escola continua de onde parou')
    await play('b2', 'c3')
    await says('Você tem mais 1 lance.')
    await play('a3', 'c5', 'a7')
    await says('Muito bem!')
    await page.screenshot({ path: `${SHOTS}/7-escola-sem-servidor.png` })
    check(await earned('Dominó'), 'e o progresso fica guardado')
    await page.goto(`${BASE}/escola/isca`)
    await play('c3', 'b4')
    await says('Nenhuma preta é obrigada a capturar')
    check(true, 'o endereço de uma lição abre direto, e as pretas respondem')

    await page.goto(`${BASE}/treino/iscas`)
    await says('Dica 1 de 4.')
    check((await drillOf('iscas')) === (await kept('isca')), 'sem servidor, o endereço do treino abre direto no exercício que ficou aberto')
    await solve('iscas')
    await page.screenshot({ path: `${SHOTS}/8-treino-sem-servidor.png` })
    await page.getByRole('button', { name: 'Próxima' }).tap()
    await solve('iscas')
    await page.goto(`${BASE}/treino/misto`)
    await solve('misto')
    check((await practised()) === 3, 'três posições resolvidas sem servidor, no fundamento e no misto')
    await page.goto(`${BASE}/treino`)
    await page.getByText('Hoje: 3 posições, 2 de primeira.').waitFor()
    await page.screenshot({ path: `${SHOTS}/9-centro-sem-servidor.png` })
    await page.goto(BASE)

    await tile('Médio').tap()
    await myTurn()
    check((await board(page)) === (await kept('medio')), 'a partida volta na mesma posição')
    await turn()
    const before = await board(page)
    await page.reload()
    await myTurn()
    check((await board(page)) === before, 'recarregar sem servidor mantém a partida')
    // Recarregar enquanto o computador pensa não perde o lance nem a resposta.
    const me = await mine()
    const { path } = think({ ...newGame(), board: before, turn: me, seen: [before + me] }, 'medio', { now: () => Date.now() })
    for (const sq of path) await square(page, sq).tap()
    await page.reload()
    await myTurn()
    check((await board(page)) !== before, 'recarregar na vez do computador: ele responde depois')
    await page.screenshot({ path: `${SHOTS}/2-partida-sem-servidor.png` })
    check((await finish()) > 1, `partida no Médio até o fim: ${await page.locator('.status h2').textContent()}`)
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${SHOTS}/3-fim-sem-servidor.png` })
    await page.reload()
    await heading(/venceu|Empate/)
    check(true, 'o resultado continua na tela depois de recarregar')
    await page.getByRole('button', { name: 'Jogar de novo' }).tap()
    await heading('Sua vez')
    check((await mine()) === 'b' && (await board(page)) !== newGame().board, 'jogar de novo: cores trocadas, e o computador começa')
    await page.getByRole('button', { name: 'Desistir' }).tap()
    await page.getByRole('button', { name: 'Desistir' }).tap()
    await heading('O computador venceu')
    check(true, 'desistência com confirmação')

    await page.context().setOffline(true)
    await page.goto(BASE)
    await page.getByText('Sem internet agora. As salas precisam de conexão.').waitFor()
    const first = await page.evaluate(() => document.querySelector('.desk > section, .desk > form')?.className)
    check(first === 'solo', 'sem internet, o computador vem antes das salas')
    check((await tile('Escola de Damas').isVisible()) && (await tile('Centro de Treinamento').isVisible()), 'e a Escola e o treino continuam na página inicial')
    await page.screenshot({ path: `${SHOTS}/4-inicio-sem-internet.png`, fullPage: true })
    await tile('Fácil').tap()
    check((await finish()) > 1, `partida no Fácil até o fim: ${await page.locator('.status h2').textContent()}`)

    await page.getByRole('link', { name: 'Início' }).tap()
    await tile('Difícil').tap()
    await myTurn()
    // Mede quanto a página fica sem responder. Os quadros por segundo não servem: sem janela, o Chrome desenha por software.
    await page.evaluate(() => {
      const w = globalThis as Any
      w.gap = 0
      let last = performance.now()
      setInterval(() => {
        const now = performance.now()
        w.gap = Math.max(w.gap, now - last)
        last = now
      }, 5)
    })
    const started = Date.now()
    let turns = 0
    while (turns < 12 && (await turn())) turns++
    const gap = await page.evaluate(() => (globalThis as Any).gap)
    check(gap < 200, `Difícil: ${turns} lances em ${((Date.now() - started) / 1000).toFixed(1)} s, maior tempo sem responder: ${gap.toFixed(0)} ms`)

    await page.goto(await kept('sala'))
    await heading('Não deu para abrir a sala')
    await page.screenshot({ path: `${SHOTS}/5-sala-sem-internet.png` })
    await page.getByRole('button', { name: 'Ir para o início' }).tap()
    await heading('Contra o computador')
    check(true, 'link de sala sem internet: explica e oferece o início')

    await tile('Difícil').tap()
    for (const [width, height] of [[320, 568], [360, 740], [390, 844], [768, 1024], [844, 390], [1280, 720]]) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(150)
      const m = await page.evaluate(() => {
        const box = document.querySelector('.board')!.getBoundingClientRect()
        return {
          wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          cell: document.querySelector('.sq')!.getBoundingClientRect().width,
          fits: box.top >= 0 && box.bottom <= innerHeight,
          status: document.querySelector('.status h2')!.getBoundingClientRect().bottom <= innerHeight,
        }
      })
      check(m.wide <= 0 && m.fits && m.status && m.cell >= 32, `${width}x${height}: casa de ${m.cell.toFixed(0)}px, tudo visível`)
      if (width === 320 || width === 844 || width === 1280) await page.screenshot({ path: `${SHOTS}/6-tela-${width}x${height}.png` })
    }
  }

  if (step === 'versao-nova') {
    const old = await kept('script').catch(() => null)
    await page.goto(BASE)
    const live = await script()
    check(live !== (await kept('script')) && old !== live, 'com internet, a primeira visita já mostra a versão nova')
    for (let i = 0; Object.values(await stored()).filter((list) => list.includes(live)).length === 0; i++) {
      if (i > 50) throw new Error('a versão nova não foi guardada')
      await page.waitForTimeout(100)
    }
    await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated')
    const names = Object.keys(await stored())
    check(names.length === 2, 'a versão nova foi guardada, e a anterior fica para páginas ainda abertas')
    await keep('script', live)
    await keep('versoes', names.join())
    await tile('Difícil').tap()
    await myTurn()
    check((await board(page)) !== newGame().board, 'a partida guardada atravessa a atualização')
    await turn()
    check(await earned('Dominó'), 'o progresso da Escola também')
    check((await practised()) === 3, 'e o do treino')
  }

  if (step === 'publicacao-quebrada') {
    await page.goto(BASE)
    check((await script()) !== (await kept('script')), 'outra versão no ar, com um arquivo faltando')
    await page.waitForTimeout(3000)
    check(Object.keys(await stored()).join() === (await kept('versoes')), 'a versão incompleta foi recusada, e a boa continua guardada')
  }

  if (step === 'versao-nova-sem-servidor' || step === 'publicacao-quebrada-sem-servidor') {
    await page.goto(BASE)
    await heading('Contra o computador')
    check((await script()) === (await kept('script')), 'sem servidor, abre a última versão completa')
    await tile('Difícil').tap()
    await turn()
    check(true, 'e o computador responde')
    check(await earned('Dominó'), 'e a Escola abre com o progresso')
    const before = await practised()
    await page.goto(`${BASE}/treino/defesa`)
    await solve('defesa')
    check((await practised()) === before + 1, 'e o treino continua de onde estava')
  }

  check(errors.length === 0, `sem erros na página${errors.length ? `: ${errors.join(' | ')}` : ''}`)
}
