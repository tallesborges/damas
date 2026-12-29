const TEETH = 21

const edge = `M${Array.from({ length: TEETH * 6 }, (_, i) => {
  const angle = (i / (TEETH * 6)) * Math.PI * 2
  const r = 43.5 + 2.8 * Math.cos(angle * TEETH)
  return `${(Math.sin(angle) * r).toFixed(2)} ${(-Math.cos(angle) * r).toFixed(2)}`
}).join('L')}Z`

const crimps = Array.from({ length: TEETH }, (_, i) => {
  const angle = ((i + 0.5) / TEETH) * Math.PI * 2
  const [x, y] = [Math.sin(angle), -Math.cos(angle)]
  return `M${(x * 36).toFixed(2)} ${(y * 36).toFixed(2)}L${(x * 41).toFixed(2)} ${(y * 41).toFixed(2)}`
}).join('')

/** Rodela de laranja: seis gomos dentro do anel da tampinha. */
const slices = Array.from({ length: 6 }, (_, i) => {
  const point = (deg: number, r: number) => {
    const a = (deg * Math.PI) / 180
    return `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`
  }
  const mid = i * 60
  return `M${point(mid, 4)}L${point(mid - 23, 18)}Q${point(mid, 22.5)} ${point(mid + 23, 18)}Z`
}).join('')

const crown = 'M-19 13L-22 -11L-10.5 -1L0 -17L10.5 -1L22 -11L19 13Z'

const SKINS = {
  w: { side: '#d9cfb4', top: '#fffaf0', line: '#a89c7c', ink: '#d5402b', crown: '#fffaf0' },
  b: { side: '#14181d', top: '#2a3038', line: '#4b545f', ink: '#f4b62c', crown: '#1b2026' },
}

function Art({ skin, king }: { skin: 'w' | 'b'; king: boolean }) {
  const c = SKINS[skin]
  return (
    <symbol id={`cap-${king ? skin.toUpperCase() : skin}`} viewBox="-50 -50 100 100">
      <path d={edge} transform="translate(0 5)" fill="#0b2a33" opacity="0.38" />
      {king && (
        <g transform="translate(0 3)">
          <path d={edge} fill={c.side} />
          <path d={edge} fill="none" stroke={c.line} strokeWidth="1.5" />
        </g>
      )}
      <g transform={king ? 'translate(0 -4)' : undefined}>
        <path d={edge} fill={c.side} />
        <path d={crimps} stroke={c.line} strokeWidth="2" strokeLinecap="round" />
        <circle r="35" fill={c.top} />
        {king ? (
          <>
            <circle r="30" fill={c.ink} />
            <path d={crown} fill={c.crown} stroke={c.crown} strokeWidth="3" strokeLinejoin="round" />
          </>
        ) : (
          <>
            <circle r="27" fill="none" stroke={c.ink} strokeWidth="4" />
            <path d={slices} fill={c.ink} stroke={c.ink} strokeWidth="1.5" strokeLinejoin="round" />
          </>
        )}
        <path d="M-24 -23A33.5 33.5 0 0 1 6 -33" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity={skin === 'w' ? 0.9 : 0.35} />
      </g>
    </symbol>
  )
}

/** Desenhos usados por todas as tampinhas da página. Renderize uma vez. */
export function CapArt() {
  return (
    <svg className="cap-art" aria-hidden="true">
      <Art skin="w" king={false} />
      <Art skin="w" king />
      <Art skin="b" king={false} />
      <Art skin="b" king />
    </svg>
  )
}

export function Cap({ cell }: { cell: string }) {
  return (
    <svg className="cap" viewBox="-50 -50 100 100" aria-hidden="true">
      <use href={`#cap-${cell}`} x="-50" y="-50" width="100" height="100" />
    </svg>
  )
}
