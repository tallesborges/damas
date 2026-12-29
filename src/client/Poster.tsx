import { isDark } from '../shared/rules'

const SCENE = [
  '...b.b.b',
  'b.b...b.',
  '.b.b.w..',
  '....b...',
  '.b......',
  '..w...w.',
  '.w.W.w..',
  'w.w.w.w.',
].join('')

/** Tabuleiro ilustrado da capa. */
export function Poster() {
  return (
    <svg viewBox="-3 -3 86 86">
      <rect x="-2.2" y="-2.2" width="84.4" height="84.4" rx="3.6" fill="#18242b" />
      <rect width="80" height="80" rx="1.6" fill="#ffeec6" />
      {[...SCENE].map((_, sq) =>
        isDark(sq) ? <rect key={sq} x={(sq & 7) * 10} y={(sq >> 3) * 10} width="10" height="10" fill="#2f869e" /> : null,
      )}
      {[...SCENE].map((cell, sq) =>
        cell === '.' ? null : (
          <use key={sq} href={`#cap-${cell}`} x={(sq & 7) * 10 + 0.4} y={(sq >> 3) * 10 + 0.4} width="9.2" height="9.2" />
        ),
      )}
    </svg>
  )
}
