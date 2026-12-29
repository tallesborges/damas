/**
 * Gera o ícone e as páginas de onde saem as imagens do convite e do ícone de celular.
 * Uso: bun tools/images.tsx, depois fotografe output/convite.html (1200x630) e output/icone.html (180x180).
 */
import { mkdir } from 'node:fs/promises'
import { renderToStaticMarkup } from 'react-dom/server'
import { Cap, CapArt } from '../src/client/Cap'
import { Poster } from '../src/client/Poster'

const font = async (path: string) =>
  `data:font/woff2;base64,${Buffer.from(await Bun.file(`node_modules/${path}`).arrayBuffer()).toString('base64')}`

const art = renderToStaticMarkup(<CapArt />)
const page = (css: string, body: string) =>
  `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;overflow:hidden}.cap-art{position:absolute;width:0;height:0}${css}</style>${art}${body}`

await mkdir('output', { recursive: true })

const symbols = art.replace(/^<svg[^>]*>|<\/svg>$/g, '')
const crowned = renderToStaticMarkup(<Cap cell="W" />).replace(/^<svg[^>]*>|<\/svg>$/g, '')
await Bun.write(
  'public/icone.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-54 -54 108 108"><rect x="-54" y="-54" width="108" height="108" rx="24" fill="#2f869e"/>${symbols}${crowned}</svg>\n`,
)

await Bun.write(
  'output/icone.html',
  page('body{width:180px;height:180px;background:#2f869e;padding:9px}.cap{width:162px;height:162px;overflow:visible}', renderToStaticMarkup(<Cap cell="W" />)),
)

await Bun.write(
  'output/convite.html',
  page(
    `@font-face{font-family:S;src:url(${await font('@fontsource/shrikhand/files/shrikhand-latin-400-normal.woff2')})}
     @font-face{font-family:G;font-weight:400 900;src:url(${await font('@fontsource-variable/gabarito/files/gabarito-latin-wght-normal.woff2')})}
     body{width:1200px;height:630px;background:linear-gradient(115deg,#ffc846,#f4b62c 40%,#efac1f);color:#18242b;font-family:G}
     h1{position:absolute;left:64px;top:166px;margin:0;font:400 150px/1 S}
     p{position:absolute;left:72px;top:352px;margin:0;font-size:46px;font-weight:600;line-height:1.2}
     body>svg:not(.cap-art){position:absolute;left:700px;top:40px;width:900px;transform:rotate(8deg);transform-origin:0 0}`,
    `<h1>Damas</h1><p>Abra o link, escreva<br>seu nome e jogue.</p>${renderToStaticMarkup(<Poster />)}`,
  ),
)
