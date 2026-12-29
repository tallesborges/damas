/** Leituras da tela usadas pelos testes de navegador. Rodam dentro do playwright-cli. */

// O playwright-cli fornece a página; o projeto não depende do pacote do Playwright.
export type Any = any

export const squareName = (sq: number) => 'abcdefgh'[sq & 7]! + (8 - (sq >> 3))

export const square = (p: Any, sq: number | string) =>
  p.locator(`button[aria-label^="${typeof sq === 'string' ? sq : squareName(sq)}"]`)

/** A posição lógica, pelos nomes das casas. */
export const board = (p: Any): Promise<string> =>
  p.evaluate(() => {
    const cells = Array(64).fill('.')
    for (const el of (globalThis as Any).document.querySelectorAll('button.dark')) {
      const label = el.getAttribute('aria-label')
      const cell = label.includes('branca') ? 'w' : label.includes('preta') ? 'b' : '.'
      cells[Number(el.dataset.sq)] = label.includes('dama') ? cell.toUpperCase() : cell
    }
    return cells.join('')
  })

/** A posição que as tampinhas desenham, para conferir com a posição lógica. */
export const drawn = (p: Any): Promise<string> =>
  p.evaluate(() => {
    const cells = Array(64).fill('.')
    for (const el of (globalThis as Any).document.querySelectorAll('.piece')) {
      cells[Number(el.dataset.at)] = el.querySelector('use').getAttribute('href').slice(5)
    }
    return cells.join('')
  })

/**
 * Leva o foco do teclado até a casa e compara a imagem dela antes e depois: quanto do miolo mudou
 * (a peça precisa continuar à vista) e quanto da borda ganhou a cor do foco.
 */
export async function keyboardFocus(p: Any, name: string): Promise<{ changed: number; ring: number }> {
  const box = await square(p, name).boundingBox()
  const photo = async (): Promise<string> =>
    (await p.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } })).toString('base64')
  await p.evaluate(() => (document.activeElement as Any)?.blur())
  await p.waitForTimeout(400)
  const before = await photo()
  const focused = (): Promise<string> => p.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
  // No macOS, o Safari só passa por botões com Option+Tab.
  const key = p.context().browser().browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab'
  for (let i = 0; !(await focused()).startsWith(name); i++) {
    if (i > 80) throw new Error(`o Tab não chega a ${name}`)
    await p.keyboard.press(key)
  }
  await p.waitForTimeout(300)
  return p.evaluate(
    async (photos: string[]) => {
      const [a, b] = await Promise.all(
        photos.map(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const pen = canvas.getContext('2d')!
          pen.drawImage(image, 0, 0)
          return pen.getImageData(0, 0, image.width, image.height)
        }),
      )
      const { width, height } = a!
      const count = { inner: 0, changed: 0, edge: 0, ring: 0 }
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4
          const far = (from: ArrayLike<number>, at: number, to: ArrayLike<number>, i: number) =>
            Math.abs(from[at]! - to[i]!) + Math.abs(from[at + 1]! - to[i + 1]!) + Math.abs(from[at + 2]! - to[i + 2]!)
          const rim = Math.min(x, y, width - 1 - x, height - 1 - y) / width
          if (rim > 0.2) {
            count.inner++
            if (far(a!.data, i, b!.data, i) > 60) count.changed++
          } else if (rim < 0.05) {
            count.edge++
            if (far([0xf4, 0xb6, 0x2c], 0, b!.data, i) < 60) count.ring++
          }
        }
      }
      return { changed: count.changed / count.inner, ring: count.ring / count.edge }
    },
    [before, await photo()],
  )
}
