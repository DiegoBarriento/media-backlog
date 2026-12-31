// Importação de listas externas — com prévia, detecção de duplicados e
// regra de mesclagem que nunca sobrescreve dados locais.
//
// Regra de mesclagem (padrão, sem exceção):
// - Item novo → entra no backlog.
// - Item duplicado → o registro local é mantido. Só preenchemos campos
//   que estão VAZIOS no registro local (capa, sinopse, total de progresso,
//   nota, anotações). Nota, anotações e progresso locais nunca são
//   sobrescritos pela importação.
// - Duplicado = mesmo provider + external_id (exato) OU mesmo título
//   normalizado + mesmo tipo (título), para pegar o mesmo livro/anime
//   vindo de outro provedor.

import type { BacklogItem, MediaStatus, MediaType } from './types'
import { fetchJson } from './cache'
import type { ImportHistoryRecord } from './connections'

export interface ImportCandidate {
  provider: string
  externalId: string
  mediaType: MediaType
  title: string
  creators?: string[]
  year?: number
  coverUrl?: string
  externalUrl?: string
  synopsis?: string
  status: MediaStatus
  progressCurrent?: number
  progressTotal?: number
  progressUnit?: string
  personalRating?: number
  notes?: string
}

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export type DuplicateKind = 'exact' | 'title' | null

export function detectDuplicates(
  candidates: ImportCandidate[],
  existing: BacklogItem[],
): Map<number, { kind: Exclude<DuplicateKind, null>; existing: BacklogItem }> {
  const byKey = new Map<string, BacklogItem>()
  const byTitle = new Map<string, BacklogItem>()
  for (const item of existing) {
    if (item.externalId) byKey.set(`${item.provider}:${item.externalId}`, item)
    byTitle.set(`${item.mediaType}:${normalizeTitle(item.title)}`, item)
  }
  const out = new Map<number, { kind: Exclude<DuplicateKind, null>; existing: BacklogItem }>()
  candidates.forEach((c, i) => {
    const exact = byKey.get(`${c.provider}:${c.externalId}`)
    if (exact) {
      out.set(i, { kind: 'exact', existing: exact })
      return
    }
    const byTitleMatch = byTitle.get(`${c.mediaType}:${normalizeTitle(c.title)}`)
    if (byTitleMatch) out.set(i, { kind: 'title', existing: byTitleMatch })
  })
  return out
}

export interface MergeResult {
  items: BacklogItem[]
  added: number
  updated: number
  skippedDuplicates: number
}

/** Mescla os candidatos selecionados ao backlog existente. */
export function mergeCandidates(
  selected: ImportCandidate[],
  existing: BacklogItem[],
): MergeResult {
  const now = new Date().toISOString()
  const items = [...existing]
  const duplicates = detectDuplicates(selected, existing)
  let added = 0
  let updated = 0
  let skippedDuplicates = 0

  selected.forEach((c, i) => {
    const dup = duplicates.get(i)
    if (dup) {
      skippedDuplicates++
      const local = dup.existing
      // Só preenche campos vazios — nunca sobrescreve dados locais.
      const filled: Partial<BacklogItem> = {}
      if (!local.coverUrl && c.coverUrl) filled.coverUrl = c.coverUrl
      if (!local.synopsis && c.synopsis) filled.synopsis = c.synopsis
      if (!local.externalUrl && c.externalUrl) filled.externalUrl = c.externalUrl
      if (local.progressTotal === undefined && c.progressTotal !== undefined) filled.progressTotal = c.progressTotal
      if (local.personalRating === undefined && c.personalRating !== undefined) filled.personalRating = c.personalRating
      if (!local.notes && c.notes) filled.notes = c.notes
      if (Object.keys(filled).length > 0) {
        const idx = items.findIndex((x) => x.id === local.id)
        if (idx >= 0) {
          items[idx] = { ...items[idx], ...filled, updatedAt: now }
          updated++
        }
      }
      return
    }
    items.unshift({
      id: crypto.randomUUID(),
      provider: c.provider,
      externalId: c.externalId,
      mediaType: c.mediaType,
      title: c.title,
      creators: c.creators,
      year: c.year,
      coverUrl: c.coverUrl,
      externalUrl: c.externalUrl,
      synopsis: c.synopsis,
      status: c.status,
      progressCurrent: c.progressCurrent ?? 0,
      progressTotal: c.progressTotal,
      progressUnit: c.progressUnit,
      personalRating: c.personalRating,
      notes: c.notes,
      createdAt: now,
      updatedAt: now,
    })
    added++
  })

  return { items, added, updated, skippedDuplicates }
}

export function buildHistoryRecord(args: {
  provider: string
  providerLabel: string
  total: number
  result: MergeResult
  note?: string
}): ImportHistoryRecord {
  return {
    id: crypto.randomUUID(),
    provider: args.provider,
    providerLabel: args.providerLabel,
    importedAt: new Date().toISOString(),
    total: args.total,
    imported: args.result.added,
    updated: args.result.updated,
    skippedDuplicates: args.result.skippedDuplicates,
    note: args.note,
  }
}

// ---------------------------------------------------------------------------
// Mapeamento de status externos → status universais
// ---------------------------------------------------------------------------
export function mapMalStatus(listStatus: string | undefined): MediaStatus {
  switch (listStatus) {
    case 'watching':
    case 'reading':
      return 'IN_PROGRESS'
    case 'completed':
      return 'COMPLETED'
    case 'on_hold':
      return 'ON_HOLD'
    case 'dropped':
      return 'DROPPED'
    case 'plan_to_watch':
    case 'plan_to_read':
    default:
      return 'PLANNED'
  }
}

export function mapMangaDexStatus(status: string | undefined): MediaStatus {
  switch (status) {
    case 'reading':
      return 'IN_PROGRESS'
    case 'completed':
      return 'COMPLETED'
    case 'on_hold':
      return 'ON_HOLD'
    case 'dropped':
      return 'DROPPED'
    case 'plan_to_read':
    case 're_reading':
      return status === 're_reading' ? 'IN_PROGRESS' : 'PLANNED'
    default:
      return 'PLANNED'
  }
}

/** Estantes do Google Books: 0 favoritos, 2 quero ler, 3 lendo, 4 lido. */
export function mapGoogleShelf(shelfId: number): MediaStatus {
  switch (shelfId) {
    case 3:
      return 'IN_PROGRESS'
    case 4:
    case 0:
      return 'COMPLETED'
    default:
      return 'PLANNED'
  }
}

// ---------------------------------------------------------------------------
// Busca de listas nos provedores (exigem token/sessão válidos)
// ---------------------------------------------------------------------------
async function fetchPaged<T>(url: string, init: RequestInit | undefined, getNext: (page: unknown) => string | null, getItems: (page: unknown) => T[]): Promise<T[]> {
  const out: T[] = []
  let next: string | null = url
  let guard = 0
  while (next && guard < 10) {
    guard++
    const page = await fetchJson(next, init)
    out.push(...getItems(page))
    next = getNext(page)
  }
  return out
}

export async function fetchMalList(accessToken: string, kind: 'anime' | 'manga'): Promise<ImportCandidate[]> {
  const fields = kind === 'anime' ? 'title,main_picture,start_date,num_episodes,list_status' : 'title,main_picture,start_date,num_chapters,num_volumes,list_status'
  const init: RequestInit = { headers: { Authorization: `Bearer ${accessToken}` } }
  const nodes = await fetchPaged(
    `https://api.myanimelist.net/v2/users/@me/${kind}list?fields=${fields}&limit=1000`,
    init,
    (p) => (p as { paging?: { next?: string } }).paging?.next ?? null,
    (p) => (p as { data?: Array<{ node?: Record<string, unknown>; list_status?: Record<string, unknown> }> }).data ?? [],
  )
  return nodes.map(({ node = {}, list_status = {} }) => {
    const pic = node.main_picture as Record<string, string> | undefined
    const start = node.start_date as string | undefined
    const score = typeof list_status.score === 'number' ? list_status.score : 0
    return {
      provider: 'myanimelist',
      externalId: String(node.id),
      mediaType: kind === 'anime' ? ('ANIME' as const) : ('MANGA' as const),
      title: String(node.title ?? 'Sem título'),
      coverUrl: pic?.medium,
      externalUrl: `https://myanimelist.net/${kind}/${String(node.id)}`,
      year: start ? Number(start.slice(0, 4)) : undefined,
      status: mapMalStatus(list_status.status as string | undefined),
      progressCurrent: Number(list_status.num_episodes_watched ?? list_status.num_chapters_read ?? 0) || 0,
      progressTotal:
        typeof node.num_episodes === 'number'
          ? node.num_episodes
          : typeof node.num_chapters === 'number'
            ? node.num_chapters
            : undefined,
      progressUnit: kind === 'anime' ? 'episódios' : 'capítulos',
      personalRating: score > 0 ? score / 2 : undefined,
    }
  })
}

export async function fetchMangaDexFollows(accessToken: string): Promise<ImportCandidate[]> {
  const init: RequestInit = { headers: { Authorization: `Bearer ${accessToken}` } }
  const follows = await fetchPaged(
    'https://api.mangadex.org/user/follows/manga?limit=100&includes[]=cover_art',
    init,
    (p) => {
      const total = (p as { total?: number }).total ?? 0
      const offset = (p as { offset?: number }).offset ?? 0
      const limit = (p as { limit?: number }).limit ?? 100
      return offset + limit < total
        ? `https://api.mangadex.org/user/follows/manga?limit=${limit}&offset=${offset + limit}&includes[]=cover_art`
        : null
    },
    (p) => (p as { data?: Array<Record<string, unknown>> }).data ?? [],
  )
  let statusMap: Record<string, string> = {}
  try {
    const statuses = (await fetchJson('https://api.mangadex.org/manga/status', init)) as {
      statuses?: Record<string, string>
    }
    statusMap = statuses.statuses ?? {}
  } catch {
    statusMap = {}
  }
  return follows.map((m) => {
    const attrs = (m.attributes ?? {}) as Record<string, unknown>
    const titles = attrs.title as Record<string, string> | undefined
    const title = titles?.en ?? titles?.pt ?? Object.values(titles ?? {})[0] ?? 'Sem título'
    const desc = attrs.description as Record<string, string> | undefined
    const coverRel = ((m.relationships ?? []) as Array<Record<string, unknown>>).find((r) => r.type === 'cover_art')
    const fileName = (coverRel?.attributes as Record<string, unknown> | undefined)?.fileName as string | undefined
    return {
      provider: 'mangadex',
      externalId: String(m.id),
      mediaType: 'MANGA' as const,
      title,
      synopsis: desc?.en ?? desc?.pt ?? undefined,
      year: typeof attrs.year === 'number' ? attrs.year : undefined,
      coverUrl: fileName ? `https://uploads.mangadex.org/covers/${m.id}/${fileName}.256.jpg` : undefined,
      externalUrl: `https://mangadex.org/title/${m.id}`,
      status: mapMangaDexStatus(statusMap[String(m.id)]),
      progressUnit: 'capítulos',
    }
  })
}

interface TmdbListItem {
  id: number
  title?: string
  name?: string
  overview?: string
  poster_path?: string | null
  release_date?: string
  first_air_date?: string
  rating?: number
}

export async function fetchTmdbLists(args: {
  apiKey: string
  sessionId: string
  accountId: number
}): Promise<ImportCandidate[]> {
  const { apiKey, sessionId, accountId } = args
  const out: ImportCandidate[] = []
  const kinds: Array<{ list: 'favorite' | 'watchlist' | 'rated'; status: MediaStatus; label: string }> = [
    { list: 'favorite', status: 'PLANNED', label: 'favorito' },
    { list: 'watchlist', status: 'PLANNED', label: 'watchlist' },
    { list: 'rated', status: 'COMPLETED', label: 'avaliado' },
  ]
  for (const { list, status, label } of kinds) {
    for (const kind of ['movies', 'tv'] as const) {
      const data = (await fetchJson(
        `https://api.themoviedb.org/3/account/${accountId}/${list}/${kind}?api_key=${encodeURIComponent(apiKey)}&session_id=${encodeURIComponent(sessionId)}&language=pt-BR&page=1`,
      )) as { results?: TmdbListItem[] }
      for (const r of data.results ?? []) {
        const date = r.release_date ?? r.first_air_date
        out.push({
          provider: 'tmdb',
          externalId: `${kind === 'movies' ? 'movie' : 'tv'}:${r.id}`,
          mediaType: kind === 'movies' ? 'MOVIE' : 'SERIES',
          title: String(r.title ?? r.name ?? 'Sem título'),
          synopsis: r.overview || undefined,
          year: date ? Number(date.slice(0, 4)) : undefined,
          coverUrl: r.poster_path ? `https://image.tmdb.org/t/p/w200${r.poster_path}` : undefined,
          externalUrl: `https://www.themoviedb.org/${kind === 'movies' ? 'movie' : 'tv'}/${r.id}`,
          status,
          personalRating: typeof r.rating === 'number' && r.rating > 0 ? r.rating / 2 : undefined,
          notes: `TMDB: ${label}`,
        })
      }
    }
  }
  return out
}

export async function fetchGoogleBooksShelves(accessToken: string): Promise<ImportCandidate[]> {
  const init: RequestInit = { headers: { Authorization: `Bearer ${accessToken}` } }
  const shelves = (await fetchJson('https://www.googleapis.com/books/v1/mylibrary/bookshelves', init)) as {
    items?: Array<{ id: number; title: string }>
  }
  const out: ImportCandidate[] = []
  for (const shelf of shelves.items ?? []) {
    if (![0, 2, 3, 4].includes(shelf.id)) continue
    const volumes = (await fetchJson(
      `https://www.googleapis.com/books/v1/mylibrary/bookshelves/${shelf.id}/volumes?maxResults=40`,
      init,
    )) as { items?: Array<{ id: string; volumeInfo?: Record<string, unknown> }> }
    for (const item of volumes.items ?? []) {
      const v = item.volumeInfo ?? {}
      const imageLinks = v.imageLinks as Record<string, string> | undefined
      const year = typeof v.publishedDate === 'string' ? Number(v.publishedDate.slice(0, 4)) : undefined
      out.push({
        provider: 'googlebooks',
        externalId: item.id,
        mediaType: 'BOOK',
        title: String(v.title ?? 'Sem título'),
        creators: Array.isArray(v.authors) ? (v.authors as string[]) : undefined,
        synopsis: typeof v.description === 'string' ? v.description : undefined,
        year: Number.isFinite(year) ? year : undefined,
        coverUrl: imageLinks?.thumbnail?.replace('http://', 'https://'),
        externalUrl: typeof v.infoLink === 'string' ? v.infoLink : undefined,
        status: mapGoogleShelf(shelf.id),
        progressTotal: typeof v.pageCount === 'number' ? v.pageCount : undefined,
        progressUnit: 'páginas',
        notes: `Google Books: estante "${shelf.title}"`,
      })
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Steam — jogos possuídos. A API direta costuma ser bloqueada por CORS no
// navegador; por isso o Worker (workers/oauth.ts) pode fazer a chamada com
// a chave guardada como segredo. Sem Worker, tentamos direto e o erro
// explica o passo que falta.
// ---------------------------------------------------------------------------
export interface SteamGame {
  appid: number
  name: string
  playtime_forever: number
  img_icon_url: string
}

export async function fetchSteamOwned(args: {
  steamId: string
  steamApiKey?: string
  workerUrl?: string
}): Promise<ImportCandidate[]> {
  const { steamId, steamApiKey, workerUrl } = args
  let games: SteamGame[]
  if (workerUrl) {
    const data = (await fetchJson(
      `${workerUrl.replace(/\/$/, '')}/api/steam/owned?steamid=${encodeURIComponent(steamId)}`,
    )) as { response?: { games?: SteamGame[] } }
    games = data.response?.games ?? []
  } else {
    if (!steamApiKey) {
      throw new Error(
        'Sem chave da Steam Web API e sem Worker configurado. Cole a chave em Configurações ou configure o Worker (workers/oauth.ts) com STEAM_API_KEY.',
      )
    }
    const data = (await fetchJson(
      `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(steamApiKey)}&steamid=${encodeURIComponent(steamId)}&include_appinfo=true&include_played_free_games=true&format=json`,
    )) as { response?: { games?: SteamGame[] } }
    games = data.response?.games ?? []
  }
  return games.map((g) => ({
    provider: 'steam',
    externalId: String(g.appid),
    mediaType: 'GAME' as const,
    title: g.name,
    coverUrl: g.img_icon_url ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.img_icon_url}.jpg` : undefined,
    externalUrl: `https://store.steampowered.com/app/${g.appid}`,
    // Ter o jogo não é o mesmo que tê-lo no backlog: entra como planejado
    // e o usuário escolhe o status de cada um na prévia.
    status: 'PLANNED' as const,
    progressCurrent: Math.round(g.playtime_forever / 60),
    progressUnit: 'h',
    notes: g.playtime_forever > 0 ? `Steam: ${Math.round(g.playtime_forever / 60)}h jogadas` : 'Steam: na biblioteca',
  }))
}

// ---------------------------------------------------------------------------
// Dados de exemplo — para testar o fluxo de importação sem nenhuma conta.
// ---------------------------------------------------------------------------
export function sampleCandidates(): ImportCandidate[] {
  return [
    { provider: 'myanimelist', externalId: 'sample-1', mediaType: 'ANIME', title: 'Frieren e a Jornada para o Além', status: 'IN_PROGRESS', progressCurrent: 12, progressTotal: 28, progressUnit: 'episódios', personalRating: 5 },
    { provider: 'myanimelist', externalId: 'sample-2', mediaType: 'ANIME', title: 'Violet Evergarden', status: 'COMPLETED', progressCurrent: 13, progressTotal: 13, progressUnit: 'episódios', personalRating: 4.5 },
    { provider: 'mangadex', externalId: 'sample-3', mediaType: 'MANGA', title: 'One Piece', status: 'IN_PROGRESS', progressUnit: 'capítulos' },
    { provider: 'googlebooks', externalId: 'sample-4', mediaType: 'BOOK', title: 'Duna', creators: ['Frank Herbert'], status: 'COMPLETED', personalRating: 5, progressTotal: 680, progressUnit: 'páginas' },
    { provider: 'tmdb', externalId: 'movie:sample-5', mediaType: 'MOVIE', title: 'Interestelar', year: 2014, status: 'COMPLETED', personalRating: 5 },
    { provider: 'steam', externalId: 'sample-6', mediaType: 'GAME', title: 'Hades', status: 'PLANNED', progressCurrent: 0, progressUnit: 'h', notes: 'Steam: na biblioteca' },
  ]
}
