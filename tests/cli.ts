/** Leva um teste escrito em TypeScript para dentro do playwright-cli. */
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

/** Onde ficam as capturas e os arquivos de trabalho. Outra pasta preserva as de uma entrega anterior. */
export const output = resolve(process.env.SAIDA ?? 'output')
const work = `${output}/playwright`
await mkdir(work, { recursive: true })

export class Browser {
  constructor(
    private session: string,
    private entry: string,
  ) {}

  private cli(...args: string[]) {
    return Bun.spawnSync(['bunx', '--package', '@playwright/cli', 'playwright-cli', `-s=${this.session}`, ...args], {
      cwd: work,
      stderr: 'inherit',
    }).stdout.toString()
  }

  open(...options: string[]) {
    this.cli('open', ...options, 'about:blank')
  }

  close() {
    this.cli('close')
  }

  /** Chama `run(page, ...args)` do arquivo de entrada e mostra o que ele registrou. */
  async run(...args: unknown[]): Promise<boolean> {
    const built = await Bun.build({ entrypoints: [this.entry], target: 'browser' })
    const code = (await built.outputs[0]!.text()).replace(/export\s*\{[^}]*\};?/, '')
    const list = args.map((arg) => JSON.stringify(arg)).join(', ')
    await Bun.write(`${work}/${this.session}.js`, `async page => {\n${code}\nreturn run(page, ${list})\n}\n`)
    const out = this.cli('run-code', '--filename', `${this.session}.js`)
    console.log(out.replace(/### Ran Playwright code[\s\S]*/, '').replaceAll('\\n', '\n').replaceAll('","', '"\n"'))
    return out.startsWith('### Result')
  }
}
