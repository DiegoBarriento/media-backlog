// Cloudflare Worker — proxy do IGDB (jogos).
// O IGDB exige Client ID + Client Secret da Twitch e NÃO pode ser chamado
// do frontend: as credenciais ficariam expostas. Este Worker guarda os
// segredos, obtém o token da Twitch e repassa a busca normalizada.
// Configurar com: wrangler secret put TWITCH_CLIENT_ID
//                 wrangler secret put TWITCH_CLIENT_SECRET
// Limite do IGDB: 4 req/s. Respeite 429 e faça cache (KV/Cache API).

export interface Env {
  TWITCH_CLIENT_ID: string
  TWITCH_CLIENT_SECRET: string
}

let tokenCache: { token: string; expiresAt: number } | null = null

async function getToken(env: Env): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt) return tokenCache.token
  const res = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${env.TWITCH_CLIENT_ID}&client_secret=${env.TWITCH_CLIENT_SECRET}&grant_type=client_credentials`,
    { method: 'POST' },
  )
  if (!res.ok) throw new Error(`Twitch token falhou: ${res.status}`)
  const data = (await res.json()) as { access_token: string; expires_in: number }
  tokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in - 60) * 1000 }
  return tokenCache.token
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname !== '/api/igdb/search') {
      return new Response('Not found', { status: 404 })
    }
    const q = url.searchParams.get('q') ?? ''
    if (!q.trim()) return Response.json([])
    const token = await getToken(env)
    const res = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: {
        'Client-ID': env.TWITCH_CLIENT_ID,
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      body: `search "${q.replace(/"/g, '')}"; fields name,summary,cover.url,first_release_date,genres.name,platforms.name,rating; limit 10;`,
    })
    if (res.status === 429) {
      return new Response('Rate limit do IGDB — tente novamente em alguns segundos.', { status: 429 })
    }
    if (!res.ok) return new Response(`IGDB falhou: ${res.status}`, { status: 502 })
    const games = (await res.json()) as Array<Record<string, unknown>>
    return Response.json(
      games.map((g) => ({
        provider: 'igdb',
        externalId: String(g.id),
        mediaType: 'GAME',
        title: g.name,
        synopsis: g.summary,
        year: typeof g.first_release_date === 'number' ? new Date(g.first_release_date * 1000).getFullYear() : undefined,
        coverUrl: typeof (g.cover as Record<string, unknown> | undefined)?.url === 'string'
          ? ((g.cover as Record<string, string>).url as string).replace('t_thumb', 't_cover_big').replace('//', 'https://')
          : undefined,
      })),
    )
  },
}
