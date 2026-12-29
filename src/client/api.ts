import type { ApiError, OpenRoom, RoomInfo } from '../shared/protocol'

export type Failure = ApiError | 'sem-conexao'
export type Reply<T> = { ok: true; data: T } | { ok: false; error: Failure }

async function call<T>(path: string, body?: unknown, again = true): Promise<Reply<T>> {
  try {
    const res = await fetch(`/api/rooms${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    })
    const data = await res.json()
    if (data.error === 'sem-cookie' && again) return call(path, body, false)
    return res.ok ? { ok: true, data } : { ok: false, error: data.error }
  } catch {
    return { ok: false, error: 'sem-conexao' }
  }
}

export const openRooms = () => call<{ rooms: OpenRoom[] }>('')
export const createRoom = (name: string, password: string, listed: boolean) =>
  call<{ code: string }>('', { name, password, listed })
export const joinRoom = (code: string, name: string, password: string) =>
  call<{ code: string }>(`/${code}/join`, { name, password })
export const roomInfo = (code: string) => call<RoomInfo>(`/${code}`)

export const roomPath = (code: string) => `/sala/${code.slice(0, 4)}-${code.slice(4)}`
