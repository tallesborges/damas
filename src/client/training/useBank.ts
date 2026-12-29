import { useEffect, useState } from 'react'
import { type Bank, openBank } from './pick'

let loading: Promise<Bank> | null = null

/** O banco de posições vem em um arquivo à parte, para não pesar em quem só quer jogar. */
export function loadBank(): Promise<Bank> {
  loading ??= import('./bank').then(({ BANK }) => openBank(BANK))
  loading.catch(() => {
    loading = null
  })
  return loading
}

export function useBank(): Bank | 'carregando' | 'falhou' {
  const [bank, setBank] = useState<Bank | 'carregando' | 'falhou'>('carregando')
  useEffect(() => {
    let alive = true
    loadBank().then(
      (ready) => alive && setBank(ready),
      () => alive && setBank('falhou'),
    )
    return () => {
      alive = false
    }
  }, [])
  return bank
}
