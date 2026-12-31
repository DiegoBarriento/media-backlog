// Cloudflare Worker — troca de códigos OAuth e proxy da Steam.
//
// POR QUE ESTE WORKER EXISTE: MangaDex e Google exigem client_secret
// para trocar o código de autorização por um token. Um segredo NUNCA
// pode ir para o frontend — por isso a troca acontece aqui, no servidor.
// O Worker também guarda a chave da Steam Web API e repassa a lista de
// jogos possuídos, evitando expor a chave e o bloqueio de CORS no navegador.
//
// Deploy (serviço separado do Worker do IGDB):
//   wrangler deploy -c wrangler.oauth.toml
// Segredos (nunca neste arquivo):
//   wrangler secret put MANGADEX_CLIENT_ID --config wrangler.oauth.toml
//   wrangler secret put MANGADEX_CLIENT_SECRET --config wrangler.oauth.toml
//   wrangler secret put GOOGLE_CLIENT_ID --config wrangler.oauth.toml
//   wrangler secret put GOOGLE_CLIENT_SECRET --config wrangler.oauth.toml
//   wrangler secret put STEAM_API_KEY --config wrangler.oauth.toml
//
// Depois, cole a URL do Worker em Configurações no app (campo "URL do
// Cloudflare Worker"). Sem o Worker, MangaDex/Google/Steam-via-chave
// mostram no app exatamente o passo que falta.

export interface Env {
  MANGADEX_CLIENT_ID: string
  MANGADEX_CLIENT_SECRET: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  STEAM_API_KEY: string
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  })
}

async function exchangeToken(
  tokenUrl: string,
  body: Record<string, string>,
): Promise<Response> {
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    return json({ error: 'token_exchange_failed', status: res.status, detail: data.error ?? data }, 502)
  }
  return json(data)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      })
    }

    // --- MangaDex: troca de código / renovação -------------------------
    if (url.pathname === '/api/oauth/mangadex/token' && request.method === 'POST') {
      const { code, code_verifier, redirect_uri } = (await request.json().catch(() => ({}))) as Record<string, string>
      if (!code || !code_verifier || !redirect_uri) return json({ error: 'missing_fields' }, 400)
      return exchangeToken('https://auth.mangadex.org/realms/mangadex/protocol/openid-connect/token', {
        grant_type: 'authorization_code',
        client_id: env.MANGADEX_CLIENT_ID,
        client_secret: env.MANGADEX_CLIENT_SECRET,
        code,
        code_verifier,
        redirect_uri,
      })
    }
    if (url.pathname === '/api/oauth/mangadex/refresh' && request.method === 'POST') {
      const { refresh_token } = (await request.json().catch(() => ({}))) as Record<string, string>
      if (!refresh_token) return json({ error: 'missing_fields' }, 400)
      return exchangeToken('https://auth.mangadex.org/realms/mangadex/protocol/openid-connect/token', {
        grant_type: 'refresh_token',
        client_id: env.MANGADEX_CLIENT_ID,
        client_secret: env.MANGADEX_CLIENT_SECRET,
        refresh_token,
      })
    }

    // --- Google: troca de código / renovação ---------------------------
    if (url.pathname === '/api/oauth/google/token' && request.method === 'POST') {
      const { code, code_verifier, redirect_uri } = (await request.json().catch(() => ({}))) as Record<string, string>
      if (!code || !code_verifier || !redirect_uri) return json({ error: 'missing_fields' }, 400)
      return exchangeToken('https://oauth2.googleapis.com/token', {
        grant_type: 'authorization_code',
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        code,
        code_verifier,
        redirect_uri,
      })
    }
    if (url.pathname === '/api/oauth/google/refresh' && request.method === 'POST') {
      const { refresh_token } = (await request.json().catch(() => ({}))) as Record<string, string>
      if (!refresh_token) return json({ error: 'missing_fields' }, 400)
      return exchangeToken('https://oauth2.googleapis.com/token', {
        grant_type: 'refresh_token',
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        refresh_token,
      })
    }

    // --- Steam: jogos possuídos (chave guardada como segredo) -----------
    if (url.pathname === '/api/steam/owned' && request.method === 'GET') {
      const steamid = url.searchParams.get('steamid') ?? ''
      if (!/^\d{17}$/.test(steamid)) return json({ error: 'steamid inválido (esperado SteamID64 com 17 dígitos)' }, 400)
      const res = await fetch(
        `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${env.STEAM_API_KEY}&steamid=${steamid}&include_appinfo=true&include_played_free_games=true&format=json`,
      )
      if (!res.ok) return json({ error: 'steam_failed', status: res.status }, 502)
      return json(await res.json())
    }
    if (url.pathname === '/api/steam/resolve' && request.method === 'GET') {
      const vanity = url.searchParams.get('vanity') ?? ''
      if (!vanity) return json({ error: 'vanity vazio' }, 400)
      const res = await fetch(
        `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=${env.STEAM_API_KEY}&vanityurl=${encodeURIComponent(vanity)}`,
      )
      if (!res.ok) return json({ error: 'steam_failed', status: res.status }, 502)
      return json(await res.json())
    }

    return json({ error: 'not_found', path: url.pathname }, 404)
  },
}
