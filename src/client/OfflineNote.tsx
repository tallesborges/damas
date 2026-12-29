import { type Readiness, useReadiness } from './offline'

const NOTES: Record<Readiness, string> = {
  guardando: 'Guardando o jogo para funcionar sem internet.',
  pronto: 'Pronto para jogar sem internet.',
  tentando: 'Ainda não funciona sem internet. Tentando guardar de novo.',
  falhou: 'Ainda não funciona sem internet. Recarregue a página para tentar de novo.',
  'sem-suporte': 'Este navegador não guarda o jogo. Para jogar sem internet, abra no Safari ou no Chrome.',
}

/** Diz se o jogo já abre sem internet neste aparelho. `more` completa a frase. */
export function OfflineNote({ more }: { more?: string }) {
  const readiness = useReadiness()
  return (
    <p className="offline-note" data-state={readiness} role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" />
        {readiness === 'pronto' && <path d="M7.5 12.5L10.8 15.8L16.8 8.8" />}
        {(readiness === 'guardando' || readiness === 'tentando') && <path d="M12 7V12.5L15.5 14.5" />}
        {(readiness === 'falhou' || readiness === 'sem-suporte') && <path d="M12 7V13M12 16.5V16.6" />}
      </svg>
      <span>
        {NOTES[readiness]} {more}
      </span>
    </p>
  )
}
