// Conexões com provedores externos + histórico de importações.
//
// AVISO DE SEGURANÇA (também exibido na interface): no modo local, os
// tokens OAuth ficam em localStorage, sem criptografia. Isso é aceitável
// para uso pessoal em desenvolvimento, mas NÃO é o modelo de produção:
// em produção os tokens devem ficar criptografados no backend
// (Supabase/Worker) e nunca no navegador. Os tokens nunca são exibidos
// na interface nem vão para o git.

import type { MediaType } from './types'
import type { TokenResponse } from './oauth'

export interface ProviderConnection {
  providerId: string
  /** Rótulo da conta (ex.: "Conta TMDB #123"), sem expor tokens. */
  accountLabel?: string
  connectedAt: string
  expiresAt?: string
}

export interface StoredToken {
  accessToken: string
  refreshToken?: string
  expiresAt?: string
  /** TMDB: session_id (o "token" é a sessão) e id da conta. */
  sessionId?: string
  accountId?: number
}

const CONNECTIONS_KEY = 'media-backlog:connections:v1'
const TOKENS_KEY = 'media-backlog:tokens:v1'
const HISTORY_KEY = 'media-backlog:import-history:v1'

export function loadConnections(): ProviderConnection[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(CONNECTIONS_KEY) ?? '[]') as ProviderConnection[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveConnections(connections: ProviderConnection[]): void {
  localStorage.setItem(CONNECTIONS_KEY, JSON.stringify(connections))
}

export function loadTokens(): Record<string, StoredToken> {
  try {
    const parsed = JSON.parse(localStorage.getItem(TOKENS_KEY) ?? '{}') as Record<string, StoredToken>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function saveTokens(tokens: Record<string, StoredToken>): void {
  localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens))
}

export function tokenFromResponse(token: TokenResponse & { sessionId?: string; accountId?: number }): StoredToken {
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000).toISOString() : undefined,
    sessionId: token.sessionId,
    accountId: token.accountId,
  }
}

export function isTokenExpired(token: StoredToken | undefined): boolean {
  if (!token) return true
  if (!token.expiresAt) return false
  return Date.now() > new Date(token.expiresAt).getTime() - 60_000
}

// ---------------------------------------------------------------------------
// Histórico de importações
// ---------------------------------------------------------------------------
export interface ImportHistoryRecord {
  id: string
  provider: string
  providerLabel: string
  importedAt: string
  total: number
  imported: number
  updated: number
  skippedDuplicates: number
  note?: string
}

export function loadImportHistory(): ImportHistoryRecord[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]') as ImportHistoryRecord[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveImportHistory(history: ImportHistoryRecord[]): void {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 50)))
}

// ---------------------------------------------------------------------------
// Catálogo de integrações (metadados exibidos na interface)
// ---------------------------------------------------------------------------
export interface IntegrationInfo {
  id: string
  name: string
  supportedTypes: MediaType[]
  /** O que a integração faz quando conectada. */
  capabilities: string
  /** O que falta para conectar (chave/conta). */
  needs: string
  /** Passos gratuitos para criar o app/chave. */
  setupSteps: string[]
  docsUrl: string
  /** Tipo de credencial que o App precisa pedir. */
  credential: 'malClientId' | 'tmdbKey' | 'mangaDexClientId' | 'googleClientId' | 'steamKey' | 'none'
  free: boolean
}

export const INTEGRATIONS: IntegrationInfo[] = [
  {
    id: 'myanimelist',
    name: 'MyAnimeList',
    supportedTypes: ['ANIME', 'MANGA'],
    capabilities: 'Importa sua lista de animes e mangás com status, progresso e nota. Pode atualizar o status no MAL depois.',
    needs: 'Client ID gratuito da sua aplicação MAL.',
    setupSteps: [
      'Crie uma aplicação em myanimelist.net/apiconfig (gratuito).',
      'Em "Redirect URL", cadastre exatamente o endereço do app (ex.: http://localhost:5173/ ou o endereço do Cloudflare Pages).',
      'Cole o Client ID em Configurações e clique em Conectar.',
    ],
    docsUrl: 'https://myanimelist.net/apiconfig',
    credential: 'malClientId',
    free: true,
  },
  {
    id: 'mangadex',
    name: 'MangaDex',
    supportedTypes: ['MANGA'],
    capabilities: 'Importa os mangás seguidos e o status de leitura (lendo, concluído, pausado…).',
    needs: 'Aplicação OAuth no MangaDex + Cloudflare Worker para a troca do código (o segredo não pode ir para o navegador).',
    setupSteps: [
      'Crie um cliente OAuth em mangadex.org (gratuito) e cadastre o Redirect URI do app.',
      'Configure MANGADEX_CLIENT_ID e MANGADEX_CLIENT_SECRET no Worker (workers/oauth.ts).',
      'Preencha a URL do Worker e o Client ID em Configurações e clique em Conectar.',
    ],
    docsUrl: 'https://api.mangadex.org/docs/',
    credential: 'mangaDexClientId',
    free: true,
  },
  {
    id: 'tmdb',
    name: 'TMDB',
    supportedTypes: ['MOVIE', 'SERIES', 'CARTOON'],
    capabilities: 'Importa favoritos, watchlist e títulos avaliados (filmes e séries).',
    needs: 'Chave de API v3 gratuita do TMDB.',
    setupSteps: [
      'Crie uma conta gratuita em themoviedb.org e gere uma chave de API (v3).',
      'Cole a chave em Configurações e clique em Conectar.',
      'Aprove o acesso na página do TMDB quando for redirecionado.',
    ],
    docsUrl: 'https://www.themoviedb.org/settings/api',
    credential: 'tmdbKey',
    free: true,
  },
  {
    id: 'googlebooks',
    name: 'Google Books',
    supportedTypes: ['BOOK', 'WEBNOVEL'],
    capabilities: 'Importa suas estantes pessoais (lendo, lido, quero ler).',
    needs: 'Client ID OAuth no Google Cloud + Cloudflare Worker para a troca do código.',
    setupSteps: [
      'Crie um projeto no Google Cloud Console (gratuito) e ative a Books API.',
      'Crie credenciais OAuth (aplicativo Web) com o Redirect URI do app.',
      'Configure GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no Worker e cole o Client ID em Configurações.',
    ],
    docsUrl: 'https://console.cloud.google.com/apis/credentials',
    credential: 'googleClientId',
    free: true,
  },
  {
    id: 'steam',
    name: 'Steam',
    supportedTypes: ['GAME'],
    capabilities: 'Importa os jogos que você possui (biblioteca pública ou via chave). Importa como "possuído" — ter o jogo não é o mesmo que tê-lo no backlog: você escolhe o status de cada um na prévia.',
    needs: 'SteamID64 (perfil público) ou chave da Steam Web API (gratuita).',
    setupSteps: [
      'Deixe seu perfil Steam público, ou crie uma chave gratuita em steamcommunity.com/dev/apikey.',
      'Descubra seu SteamID64 em steamid.io (gratuito).',
      'Preencha SteamID e chave em Configurações. Se o navegador bloquear a chamada direta, configure a chave no Worker.',
    ],
    docsUrl: 'https://steamcommunity.com/dev/apikey',
    credential: 'steamKey',
    free: true,
  },
]
