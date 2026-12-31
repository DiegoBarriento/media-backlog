// Cache curto em memória + respeito a rate limits (429 / Retry-After).
const cache = new Map<string, { at: number; ttlMs: number; data: unknown }>()

export function cached<T>(key: string, _ttlMs: number): T | null {
  const hit = cache.get(key)
  if (!hit || Date.now() - hit.at > hit.ttlMs) return null
  return hit.data as T
}

export function setCached(key: string, data: unknown, ttlMs: number): void {
  cache.set(key, { at: Date.now(), ttlMs, data })
}

export async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(url, init)
  if (res.status === 429) {
    const retryAfter = res.headers.get('Retry-After')
    const wait = retryAfter ? Number(retryAfter) * 1000 : 2000
    await new Promise((r) => setTimeout(r, Math.min(wait, 10000)))
    const retry = await fetch(url, init)
    if (!retry.ok) throw new Error(`HTTP ${retry.status}`)
    return retry.json() as Promise<unknown>
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json() as Promise<unknown>
}

/** Espera simples entre requisições para respeitar limites por segundo. */
export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}
