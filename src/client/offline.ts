import { useEffect, useSyncExternalStore } from 'react'

export type Readiness = 'guardando' | 'pronto' | 'tentando' | 'falhou' | 'sem-suporte'

let readiness: Readiness = 'guardando'
const watchers = new Set<() => void>()

function become(next: Readiness) {
  readiness = next
  for (const wake of watchers) wake()
}

const watch = (wake: () => void) => {
  watchers.add(wake)
  return () => watchers.delete(wake)
}

const FIRST_WAIT = 3000
const TRIES = 6

/**
 * Guarda o jogo neste aparelho para abrir sem internet. Chame uma vez, ao abrir a página.
 * Uma falha passageira, como a rede caindo ou uma publicação em andamento, se resolve sozinha.
 */
export async function keepOffline(tried = 0) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return become('sem-suporte')
  const failed = () => {
    if (tried + 1 < TRIES) {
      become('tentando')
      setTimeout(() => void keepOffline(tried + 1), FIRST_WAIT * 2 ** tried)
    } else {
      become('falhou')
      window.addEventListener('online', () => void keepOffline(), { once: true })
    }
  }
  /** Só diz que está pronto quando esta versão foi mesmo guardada: a anterior pode não ter tudo o que está na tela. */
  const kept = () => caches.match(new URL(import.meta.url).pathname, { ignoreVary: true })
  const confirm = async () => ((await kept()) ? become('pronto') : failed())
  try {
    const registration = await navigator.serviceWorker.register('/sw.js')
    if (await kept()) return become('pronto')
    if (!registration.installing && !registration.waiting) await registration.update()
    const worker = registration.installing ?? registration.waiting
    if (!worker) return failed()
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') void confirm()
      if (worker.state === 'redundant') failed()
    })
  } catch {
    failed()
  }
}

export const useReadiness = () => useSyncExternalStore(watch, () => readiness)

const connection = (wake: () => void) => {
  window.addEventListener('online', wake)
  window.addEventListener('offline', wake)
  return () => {
    window.removeEventListener('online', wake)
    window.removeEventListener('offline', wake)
  }
}

export const useInternet = () => useSyncExternalStore(connection, () => navigator.onLine)

/** Chama `work` agora e de novo quando a pessoa volta para a página ou a internet volta. */
export function useReturn(work: () => void) {
  useEffect(() => {
    const visible = () => document.visibilityState === 'visible' && work()
    work()
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('online', work)
    return () => {
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('online', work)
    }
  }, [work])
}
