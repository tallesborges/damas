import { useEffect, useRef } from 'react'

export function Rules({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  return (
    <dialog
      ref={dialog}
      className="rules"
      aria-labelledby="regras"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
    >
      <div className="rules-body">
        <header>
          <h2 id="regras">Regras</h2>
          <button type="button" className="text-button" onClick={() => dialog.current?.close()}>
            Fechar
          </button>
        </header>
        <p>Damas brasileiras, em 64 casas. Vence quem captura todas as peças do outro ou o deixa sem lances.</p>
        <dl>
          <dt>Pedra</dt>
          <dd>Anda uma casa na diagonal, só para a frente. Captura para a frente e para trás.</dd>
          <dt>Dama</dt>
          <dd>
            A pedra vira dama quando termina o lance na última linha. A dama anda e captura à distância, em qualquer
            diagonal livre, e escolhe em qual casa parar depois da peça capturada.
          </dd>
          <dt>Captura obrigatória</dt>
          <dd>Se dá para capturar, tem de capturar. Enquanto houver peça para levar, a captura continua.</dd>
          <dt>Lei da maioria</dt>
          <dd>Havendo mais de uma captura possível, vale a que leva mais peças. Pedra e dama contam igual.</dd>
          <dt>No meio da captura</dt>
          <dd>
            As peças capturadas saem só no fim do lance. Pedra que passa pela última linha e continua capturando não
            vira dama.
          </dd>
          <dt>Empate</dt>
          <dd>
            A mesma posição três vezes. Ou 20 lances seguidos de cada lado só com damas, sem captura. Ou 5 lances de
            cada lado em finais como dama contra dama e duas damas contra uma.
          </dd>
        </dl>
      </div>
    </dialog>
  )
}
