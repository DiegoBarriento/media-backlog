import type { MediaProvider, NormalizedMedia } from './types'
import { cached, fetchJson, setCached } from './cache'

// ---------------------------------------------------------------------------
// Open Library — livros, sem chave. Limite documentado: 1 req/s sem
// identificação, 3 req/s com User-Agent. Usamos cache curto + 1 req/s.
// ---------------------------------------------------------------------------
export const openLibraryProvider: MediaProvider = {
  id: 'openlibrary',
  name: 'Open Library',
  supportedTypes: ['BOOK'],
  capabilities: { search: true, details: true, importUserList: false, updateUserStatus: false, needsKey: false },
  termsNote: 'Gratuito. Não use como backend de catálogo comercial de alto tráfego; use cache.',
  async search(query: string): Promise<NormalizedMedia[]> {
    const key = `ol:${query.toLowerCase()}`
    const hit = cached<NormalizedMedia[]>(key, 60 * 60 * 1000)
    if (hit) return hit
    const data = (await fetchJson(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=10`,
      { headers: { Accept: 'application/json' } },
    )) as { docs?: Array<Record<string, unknown>> }
    const out: NormalizedMedia[] = (data.docs ?? []).slice(0, 10).map((d) => {
      const coverId = d.cover_i as number | undefined
      const year = d.first_publish_year as number | undefined
      return {
        provider: 'openlibrary',
        externalId: String(d.key ?? d.title),
        mediaType: 'BOOK' as const,
        title: String(d.title ?? 'Sem título'),
        creators: Array.isArray(d.author_name) ? (d.author_name as string[]) : undefined,
        year,
        coverUrl: coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : undefined,
        externalUrl: d.key ? `https://openlibrary.org${d.key}` : undefined,
        progressTotal: typeof d.number_of_pages_median === 'number' ? d.number_of_pages_median : undefined,
        progressUnit: 'páginas',
      }
    })
    setCached(key, out, 60 * 60 * 1000)
    return out
  },
}

// ---------------------------------------------------------------------------
// Google Books — livros, busca pública sem chave (cotas no Google Cloud).
// ---------------------------------------------------------------------------
export const googleBooksProvider: MediaProvider = {
  id: 'googlebooks',
  name: 'Google Books',
  supportedTypes: ['BOOK', 'WEBNOVEL'],
  capabilities: { search: true, details: true, importUserList: true, updateUserStatus: false, needsKey: false },
  termsNote: 'Busca pública sem chave. Biblioteca pessoal exige OAuth 2.0.',
  async search(query: string): Promise<NormalizedMedia[]> {
    const key = `gb:${query.toLowerCase()}`
    const hit = cached<NormalizedMedia[]>(key, 60 * 60 * 1000)
    if (hit) return hit
    const data = (await fetchJson(
      `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=10`,
    )) as { items?: Array<{ id: string; volumeInfo?: Record<string, unknown> }> }
    const out: NormalizedMedia[] = (data.items ?? []).map((item) => {
      const v = item.volumeInfo ?? {}
      const imageLinks = v.imageLinks as Record<string, string> | undefined
      const year = typeof v.publishedDate === 'string' ? Number(v.publishedDate.slice(0, 4)) : undefined
      return {
        provider: 'googlebooks',
        externalId: item.id,
        mediaType: 'BOOK' as const,
        title: String(v.title ?? 'Sem título'),
        creators: Array.isArray(v.authors) ? (v.authors as string[]) : undefined,
        synopsis: typeof v.description === 'string' ? v.description : undefined,
        year: Number.isFinite(year) ? year : undefined,
        coverUrl: imageLinks?.thumbnail?.replace('http://', 'https://'),
        externalUrl: typeof v.infoLink === 'string' ? v.infoLink : undefined,
        progressTotal: typeof v.pageCount === 'number' ? v.pageCount : undefined,
        progressUnit: 'páginas',
      }
    })
    setCached(key, out, 60 * 60 * 1000)
    return out
  },
}

// ---------------------------------------------------------------------------
// MangaDex — mangás, API REST pública e gratuita, OAuth para listas pessoais.
// Exige atribuição e proíbe anúncios/serviços pagos usando sua API.
// ---------------------------------------------------------------------------
export const mangaDexProvider: MediaProvider = {
  id: 'mangadex',
  name: 'MangaDex',
  supportedTypes: ['MANGA'],
  capabilities: { search: true, details: true, importUserList: true, updateUserStatus: true, needsKey: false },
  termsNote: 'API pública gratuita. Exige atribuição ao MangaDex; listas pessoais exigem OAuth 2.0.',
  async search(query: string): Promise<NormalizedMedia[]> {
    const key = `md:${query.toLowerCase()}`
    const hit = cached<NormalizedMedia[]>(key, 60 * 60 * 1000)
    if (hit) return hit
    const data = (await fetchJson(
      `https://api.mangadex.org/manga?title=${encodeURIComponent(query)}&limit=10&includes[]=cover_art&includes[]=author&contentRating[]=safe&contentRating[]=suggestive`,
    )) as { data?: Array<{ id: string; attributes?: Record<string, unknown>; relationships?: Array<Record<string, unknown>> }> }
    const out: NormalizedMedia[] = (data.data ?? []).map((m) => {
      const attrs = (m.attributes ?? {}) as Record<string, unknown>
      const titles = attrs.title as Record<string, string> | undefined
      const altTitles = attrs.altTitles as Array<Record<string, string>> | undefined
      const title = titles?.en ?? titles?.pt ?? altTitles?.[0]?.en ?? Object.values(titles ?? {})[0] ?? 'Sem título'
      const desc = attrs.description as Record<string, string> | undefined
      const coverRel = (m.relationships ?? []).find((r) => r.type === 'cover_art')
      const coverAttrs = coverRel?.attributes as Record<string, unknown> | undefined
      const fileName = coverAttrs?.fileName as string | undefined
      const year = typeof attrs.year === 'number' ? attrs.year : undefined
      return {
        provider: 'mangadex',
        externalId: m.id,
        mediaType: 'MANGA' as const,
        title,
        synopsis: desc?.en ?? desc?.pt ?? undefined,
        year,
        coverUrl: fileName ? `https://uploads.mangadex.org/covers/${m.id}/${fileName}.256.jpg` : undefined,
        externalUrl: `https://mangadex.org/title/${m.id}`,
      }
    })
    setCached(key, out, 60 * 60 * 1000)
    return out
  },
}

// ---------------------------------------------------------------------------
// TMDB — filmes, séries e animações. Gratuito para uso não comercial, mas
// EXIGE chave de API (gratuita) configurada em Configurações. Atribuição
// obrigatória: "Este produto usa a API do TMDB, mas não é endossado ou
// certificado pelo TMDB."
// ---------------------------------------------------------------------------
export function tmdbProvider(apiKey: string): MediaProvider {
  return {
    id: 'tmdb',
    name: 'TMDB',
    supportedTypes: ['MOVIE', 'SERIES', 'CARTOON', 'ANIME'],
    capabilities: {
      search: true,
      details: true,
      importUserList: true,
      updateUserStatus: false,
      needsKey: true,
      keyHelp: 'Crie uma conta gratuita em themoviedb.org, gere uma chave de API (v3) e cole em Configurações. A chave fica só no seu navegador (localStorage).',
    },
    termsNote: 'Gratuito para uso não comercial, com atribuição obrigatória.',
    async search(query: string): Promise<NormalizedMedia[]> {
      if (!apiKey) return []
      const results: NormalizedMedia[] = []
      for (const kind of ['movie', 'tv'] as const) {
        const data = (await fetchJson(
          `https://api.themoviedb.org/3/search/${kind}?api_key=${encodeURIComponent(apiKey)}&language=pt-BR&query=${encodeURIComponent(query)}&page=1`,
        )) as { results?: Array<Record<string, unknown>> }
        for (const r of (data.results ?? []).slice(0, 5)) {
          const poster = r.poster_path as string | undefined
          const date = (r.release_date as string | undefined) ?? (r.first_air_date as string | undefined)
          results.push({
            provider: 'tmdb',
            externalId: `${kind}:${String(r.id)}`,
            mediaType: kind === 'movie' ? 'MOVIE' : 'SERIES',
            title: String(r.title ?? r.name ?? 'Sem título'),
            originalTitle: String(r.original_title ?? r.original_name ?? ''),
            synopsis: typeof r.overview === 'string' ? r.overview : undefined,
            year: date ? Number(date.slice(0, 4)) : undefined,
            coverUrl: poster ? `https://image.tmdb.org/t/p/w200${poster}` : undefined,
            externalUrl: `https://www.themoviedb.org/${kind}/${String(r.id)}`,
          })
        }
      }
      return results
    },
  }
}

// ---------------------------------------------------------------------------
// MyAnimeList — anime e mangá, API oficial v2. Catálogo exige Client ID;
// listas pessoais exigem OAuth 2.0 com PKCE. Sem chave, o adaptador não
// funciona — a busca é feita somente após configurar o Client ID.
// ---------------------------------------------------------------------------
export function myAnimeListProvider(clientId: string): MediaProvider {
  return {
    id: 'myanimelist',
    name: 'MyAnimeList',
    supportedTypes: ['ANIME', 'MANGA'],
    capabilities: {
      search: true,
      details: true,
      importUserList: true,
      updateUserStatus: true,
      needsKey: true,
      keyHelp: 'Crie uma aplicação em myanimelist.net/apiconfig e cole o Client ID em Configurações. Listas pessoais exigem OAuth 2.0 com PKCE (implementação na Fase 5).',
    },
    termsNote: 'API oficial v2. Controle as chamadas: não há cota pública garantida.',
    async search(query: string): Promise<NormalizedMedia[]> {
      if (!clientId) return []
      const data = (await fetchJson(
        `https://api.myanimelist.net/v2/anime?q=${encodeURIComponent(query)}&limit=10&fields=title,synopsis,main_picture,start_date,num_episodes`,
        { headers: { 'X-MAL-CLIENT-ID': clientId } },
      )) as { data?: Array<{ node?: Record<string, unknown> }> }
      return (data.data ?? []).map((d) => {
        const n = d.node ?? {}
        const pic = n.main_picture as Record<string, string> | undefined
        const start = n.start_date as string | undefined
        return {
          provider: 'myanimelist',
          externalId: String(n.id),
          mediaType: 'ANIME' as const,
          title: String(n.title ?? 'Sem título'),
          synopsis: typeof n.synopsis === 'string' ? n.synopsis : undefined,
          year: start ? Number(start.slice(0, 4)) : undefined,
          coverUrl: pic?.medium,
          externalUrl: `https://myanimelist.net/anime/${String(n.id)}`,
          progressTotal: typeof n.num_episodes === 'number' ? n.num_episodes : undefined,
          progressUnit: 'episódios',
        }
      })
    },
  }
}

// ---------------------------------------------------------------------------
// IGDB — jogos. NÃO funciona no frontend: exige Client ID + Client Secret
// da Twitch e deve rodar somente no backend (Cloudflare Worker). Este
// adaptador documenta o contrato; a implementação server-side está em
// workers/igdb.ts. Não coloque segredos no frontend.
// ---------------------------------------------------------------------------
export const igdbProvider: MediaProvider = {
  id: 'igdb',
  name: 'IGDB (via Worker)',
  supportedTypes: ['GAME'],
  capabilities: {
    search: false,
    details: false,
    importUserList: false,
    updateUserStatus: false,
    needsKey: true,
    keyHelp: 'Exige credenciais da Twitch (Client ID + Secret) no backend. Configure TWITCH_CLIENT_ID e TWITCH_CLIENT_SECRET no Cloudflare Worker — nunca no frontend. Veja workers/igdb.ts.',
  },
  termsNote: 'API gratuita para desenvolvedores; limite de 4 req/s. Uso comercial exige revisão dos termos.',
  async search(): Promise<NormalizedMedia[]> {
    throw new Error('IGDB exige credenciais no backend (Cloudflare Worker). Veja workers/igdb.ts.')
  },
}

export function allProviders(settings: { tmdbKey: string; malClientId: string }): MediaProvider[] {
  return [
    openLibraryProvider,
    googleBooksProvider,
    mangaDexProvider,
    tmdbProvider(settings.tmdbKey),
    myAnimeListProvider(settings.malClientId),
    igdbProvider,
  ]
}
