// OAuth 2.0 — geração de URLs de autorização, PKCE e troca de código.
//
// Regras de segurança deste projeto:
// - Nenhum client_secret vai para o frontend. A troca de código do MAL é
//   feita no navegador porque a API do MAL aceita PKCE sem segredo
//   (client_id + code_verifier). MangaDex e Google exigem client_secret:
//   a troca delas SÓ acontece no Cloudflare Worker (workers/oauth.ts).
// - O TMDB usa o fluxo de request_token + session (só precisa da chave
//   de API, que já fica no navegador por decisão do usuário).
// - Tokens ficam em localStorage apenas no modo local/dev, com aviso
//   visível na interface. Em produção, devem ficar criptografados no
//   backend (Supabase/Worker).
// - O "state" é conferido no callback para impedir CSRF; o code_verifier
//   fica em sessionStorage (some ao fechar a aba) e nunca sai na URL.

export interface PendingAuth {
  provider: string
  state: string
  codeVerifier?: string
  /** TMDB: request_token criado antes do redirecionamento. */
  requestToken?: string
  createdAt: number
}

const PENDING_KEY = 'media-backlog:pending-auth:v1'

export function redirectUri(): string {
  return `${window.location.origin}/`
}

function randomString(length = 64): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes)
    .map((b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~'[b % 66])
    .join('')
}

export async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const hash = await crypto.subtle.digest('SHA-256', data)
  const bytes = new Uint8Array(hash)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** PKCE (RFC 7636). Vetor de teste conhecido: verifier
 *  "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk" gera o challenge
 *  "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM". */
export async function generatePkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomString(64)
  return { verifier, challenge: await sha256Base64Url(verifier) }
}

export function savePendingAuth(pending: PendingAuth): void {
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending))
}

export function loadPendingAuth(): PendingAuth | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY)
    return raw ? (JSON.parse(raw) as PendingAuth) : null
  } catch {
    return null
  }
}

export function clearPendingAuth(): void {
  sessionStorage.removeItem(PENDING_KEY)
}

export interface AuthorizeOptions {
  clientId: string
  redirectUri: string
  state: string
  codeChallenge?: string
  scope?: string
}

/** MyAnimeList — OAuth 2.0 com PKCE.
 *  Registrar o app em myanimelist.net/apiconfig e cadastrar o Redirect URI
 *  exatamente como aparece em Configurações (ex.: http://localhost:5173/).
 *  O MAL só aceita PKCE "plain": code_challenge == code_verifier (não S256).
 *  Por isso, quem chama deve passar codeChallenge = verifier. */
export function malAuthorizeUrl(opts: AuthorizeOptions): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    state: opts.state,
    code_challenge: opts.codeChallenge ?? '',
    code_challenge_method: 'plain',
  })
  return `https://myanimelist.net/v1/oauth2/authorize?${params.toString()}`
}

/** MangaDex — OAuth 2.0 / OpenID Connect. A troca do código exige
 *  client_secret e, por isso, só acontece no Worker. */
export function mangaDexAuthorizeUrl(opts: AuthorizeOptions): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    state: opts.state,
    code_challenge: opts.codeChallenge ?? '',
    code_challenge_method: 'S256',
  })
  return `https://auth.mangadex.org/realms/mangadex/protocol/openid-connect/auth?${params.toString()}`
}

/** Google Books (biblioteca pessoal) — OAuth 2.0 com PKCE. A troca do
 *  código exige client_secret e só acontece no Worker. Escopo mínimo:
 *  somente leitura da biblioteca de livros. */
export function googleAuthorizeUrl(opts: AuthorizeOptions): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    state: opts.state,
    code_challenge: opts.codeChallenge ?? '',
    code_challenge_method: 'S256',
    scope: opts.scope ?? 'https://www.googleapis.com/auth/books',
    access_type: 'offline',
    prompt: 'consent',
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
}

export interface TokenResponse {
  access_token: string
  refresh_token?: string
  expires_in?: number
  token_type?: string
}

async function postForm(url: string, body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Troca de token falhou (HTTP ${res.status}): ${text.slice(0, 200)}`)
  }
  return (await res.json()) as TokenResponse
}

/** MAL: troca de código sem segredo (PKCE). Também serve para renovar. */
export function exchangeMalCode(args: {
  clientId: string
  code: string
  codeVerifier: string
  redirectUri: string
}): Promise<TokenResponse> {
  return postForm('https://myanimelist.net/v1/oauth2/token', {
    client_id: args.clientId,
    code: args.code,
    code_verifier: args.codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: args.redirectUri,
  })
}

export function refreshMalToken(args: { clientId: string; refreshToken: string }): Promise<TokenResponse> {
  return postForm('https://myanimelist.net/v1/oauth2/token', {
    client_id: args.clientId,
    refresh_token: args.refreshToken,
    grant_type: 'refresh_token',
  })
}

/** Troca de código via Cloudflare Worker (MangaDex e Google).
 *  O Worker guarda o client_secret e devolve o token ao navegador. */
export async function exchangeViaWorker(args: {
  workerUrl: string
  provider: 'mangadex' | 'google'
  code: string
  codeVerifier: string
  redirectUri: string
}): Promise<TokenResponse> {
  const base = args.workerUrl.replace(/\/$/, '')
  const res = await fetch(`${base}/api/oauth/${args.provider}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: args.code,
      code_verifier: args.codeVerifier,
      redirect_uri: args.redirectUri,
    }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Worker: troca de token falhou (HTTP ${res.status}): ${text.slice(0, 200)}`)
  }
  return (await res.json()) as TokenResponse
}

export async function refreshViaWorker(args: {
  workerUrl: string
  provider: 'mangadex' | 'google'
  refreshToken: string
}): Promise<TokenResponse> {
  const base = args.workerUrl.replace(/\/$/, '')
  const res = await fetch(`${base}/api/oauth/${args.provider}/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: args.refreshToken }),
  })
  if (!res.ok) throw new Error(`Worker: renovação de token falhou (HTTP ${res.status})`)
  return (await res.json()) as TokenResponse
}

// ---------------------------------------------------------------------------
// TMDB — fluxo de request_token + sessão (só usa a chave de API v3).
// ---------------------------------------------------------------------------
export async function tmdbRequestToken(apiKey: string): Promise<string> {
  const res = await fetch(`https://api.themoviedb.org/3/authentication/token/new?api_key=${encodeURIComponent(apiKey)}`)
  if (!res.ok) throw new Error(`TMDB: não consegui criar o request_token (HTTP ${res.status})`)
  const data = (await res.json()) as { request_token: string }
  return data.request_token
}

export function tmdbApproveUrl(requestToken: string, redirectUri: string): string {
  return `https://www.themoviedb.org/authenticate/${requestToken}?redirect_to=${encodeURIComponent(redirectUri)}`
}

export async function tmdbCreateSession(apiKey: string, requestToken: string): Promise<string> {
  const res = await fetch(
    `https://api.themoviedb.org/3/authentication/session/new?api_key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request_token: requestToken }),
    },
  )
  if (!res.ok) throw new Error(`TMDB: não consegui criar a sessão (HTTP ${res.status}) — aprove o acesso no site do TMDB primeiro.`)
  const data = (await res.json()) as { session_id: string }
  return data.session_id
}

export async function tmdbAccountId(apiKey: string, sessionId: string): Promise<number> {
  const res = await fetch(
    `https://api.themoviedb.org/3/account?api_key=${encodeURIComponent(apiKey)}&session_id=${encodeURIComponent(sessionId)}`,
  )
  if (!res.ok) throw new Error(`TMDB: não consegui ler a conta (HTTP ${res.status})`)
  const data = (await res.json()) as { id: number }
  return data.id
}

// ---------------------------------------------------------------------------
// Callback — chamado uma vez ao carregar o app, quando a URL traz
// ?code=...&state=... (OAuth) ou ?request_token=... (TMDB).
// ---------------------------------------------------------------------------
export interface CallbackSettings {
  malClientId: string
  tmdbKey: string
  mangaDexClientId: string
  googleClientId: string
  workerUrl: string
}

export interface CallbackResult {
  provider: string
  ok: boolean
  message: string
  /** Token/sessão a guardar (o App persiste via connections.ts). */
  token?: TokenResponse & { sessionId?: string; accountId?: number; accountLabel?: string }
}

export async function handleOAuthCallback(search: string, settings: CallbackSettings): Promise<CallbackResult | null> {
  const params = new URLSearchParams(search)
  const error = params.get('error')
  if (error) {
    clearPendingAuth()
    return { provider: 'oauth', ok: false, message: `Autorização cancelada ou negada pelo provedor (${error}).` }
  }
  const code = params.get('code')
  const requestToken = params.get('request_token')
  if (!code && !requestToken) return null

  const pending = loadPendingAuth()
  clearPendingAuth()
  const state = params.get('state')
  if (pending && state && pending.state !== state) {
    return { provider: pending.provider, ok: false, message: 'State inválido no retorno do OAuth — possível tentativa de CSRF. Tente conectar novamente.' }
  }
  const provider = pending?.provider ?? 'oauth'
  const redirect = redirectUri()

  try {
    if (provider === 'myanimelist' && code) {
      if (!settings.malClientId) throw new Error('Client ID do MyAnimeList não configurado.')
      if (!pending?.codeVerifier) throw new Error('code_verifier perdido (sessionStorage). Conecte novamente.')
      const token = await exchangeMalCode({
        clientId: settings.malClientId,
        code,
        codeVerifier: pending.codeVerifier,
        redirectUri: redirect,
      })
      return { provider, ok: true, message: 'MyAnimeList conectado. Agora você pode importar sua lista de animes e mangás.', token }
    }
    if ((provider === 'mangadex' || provider === 'google') && code) {
      if (!settings.workerUrl) {
        return {
          provider,
          ok: false,
          message:
            provider === 'mangadex'
              ? 'Você autorizou no MangaDex, mas a troca do código exige o Cloudflare Worker (o client_secret não pode ir para o navegador). Configure VITE_WORKER_URL / workers/oauth.ts e conecte novamente — o código expira em minutos.'
              : 'Você autorizou no Google, mas a troca do código exige o Cloudflare Worker (o client_secret não pode ir para o navegador). Configure VITE_WORKER_URL / workers/oauth.ts e conecte novamente.',
        }
      }
      if (!pending?.codeVerifier) throw new Error('code_verifier perdido (sessionStorage). Conecte novamente.')
      const token = await exchangeViaWorker({
        workerUrl: settings.workerUrl,
        provider: provider as 'mangadex' | 'google',
        code,
        codeVerifier: pending.codeVerifier,
        redirectUri: redirect,
      })
      return { provider, ok: true, message: `${provider === 'mangadex' ? 'MangaDex' : 'Google Books'} conectado via Worker.`, token }
    }
    if (provider === 'tmdb' && requestToken) {
      if (!settings.tmdbKey) throw new Error('Chave do TMDB não configurada.')
      const sessionId = await tmdbCreateSession(settings.tmdbKey, requestToken)
      const accountId = await tmdbAccountId(settings.tmdbKey, sessionId)
      return {
        provider,
        ok: true,
        message: 'TMDB conectado. Agora você pode importar favoritos, watchlist e avaliados.',
        token: { access_token: sessionId, sessionId, accountId, accountLabel: `Conta TMDB #${accountId}` },
      }
    }
    return { provider, ok: false, message: 'Retorno de autorização não reconhecido. Tente conectar novamente.' }
  } catch (err) {
    return { provider, ok: false, message: `Falha ao concluir a conexão com ${provider}: ${err instanceof Error ? err.message : 'erro desconhecido'}` }
  }
}
