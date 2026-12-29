import { type FormEvent, useState } from 'react'
import { NAME_MAX, PASSWORD_MAX, prettyCode, type RoomInfo } from '../shared/protocol'
import { type Failure, joinRoom } from './api'
import { FAILURES } from './messages'
import { savedName, saveName } from './storage'

export function Gate({ info, onEnter, onHome }: { info: RoomInfo; onEnter(): void; onHome(): void }) {
  const [name, setName] = useState(savedName)
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState<Failure | null>(null)
  const [busy, setBusy] = useState(false)

  if (info.full || error === 'sala-cheia') {
    return (
      <main className="card-page">
        <div className="card">
          <h1>Sala completa</h1>
          <p>Já tem duas pessoas jogando aqui.</p>
          <p>
            Se você estava jogando e trocou de aparelho ou de navegador, peça para a outra pessoa tocar em “Liberar a
            vaga” e abra este link de novo.
          </p>
          <button type="button" className="button" onClick={onHome}>
            Criar outra sala
          </button>
        </div>
      </main>
    )
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return setError('nome-obrigatorio')
    if (info.locked && !password) return setError('senha-obrigatoria')
    setBusy(true)
    const reply = await joinRoom(info.code, name, password)
    setBusy(false)
    if (!reply.ok) return setError(reply.error)
    saveName(name)
    onEnter()
  }

  const aboutPassword = error?.startsWith('senha')
  return (
    <main className="card-page">
      <form className="card" onSubmit={submit} noValidate>
        <h1>{info.listed ? `Jogar na sala ${prettyCode(info.code)}` : 'Convite para jogar damas'}</h1>
        <p>
          {!info.locked
            ? 'Escreva seu nome e entre.'
            : info.listed
              ? 'Esta sala tem senha. Só entra quem souber.'
              : 'Esta sala tem senha. Peça para quem mandou o link.'}{' '}
          Seu nome aparece só para a outra pessoa.
        </p>
        <label className="field">
          <span>Seu nome</span>
          <input
            value={name}
            maxLength={NAME_MAX}
            autoComplete="given-name"
            aria-invalid={error === 'nome-obrigatorio' || undefined}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {info.locked && (
          <label className="field">
            <span>Senha da sala</span>
            <span className="with-action">
              <input
                type={visible ? 'text' : 'password'}
                value={password}
                maxLength={PASSWORD_MAX}
                autoComplete="off"
                autoCapitalize="off"
                aria-invalid={aboutPassword || undefined}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button type="button" className="text-button" onClick={() => setVisible(!visible)}>
                {visible ? 'Esconder' : 'Mostrar'}
              </button>
            </span>
          </label>
        )}
        <p className="error" role="alert">
          {error && FAILURES[error]}
        </p>
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'Entrando' : 'Entrar na sala'}
        </button>
        <button type="button" className="text-button" onClick={onHome}>
          Voltar para o início
        </button>
      </form>
    </main>
  )
}
