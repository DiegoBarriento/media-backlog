// Importadores Nível B (Plano de Mídias v2.0, §2/§4): exportações oficiais.
//
// Quando não há API de escrita/leitura, a via oficial é o arquivo que
// o próprio serviço exporta. Cada parser respeita o que o arquivo
// realmente prova — e registra a origem nas anotações:
//
// - Netflix (ViewingActivity.csv): o histórico prova que algo FOI
//   assistido → COMPLETED, com a ressalva de que é o histórico de
//   visualização, não uma lista de "concluídos" por temporada.
// - IMDb (watchlist.csv): a Watchlist prova intenção → PLANNED, nunca
//   "assistido". Não confundir com a lista de avaliados.
// - Backloggd (exportação JSON do usuário): estados mapeados
//   wishlist→PLANNED, playing→IN_PROGRESS, completed→COMPLETED,
//   abandoned→DROPPED. O formato da exportação pode variar — se o
//   arquivo não tiver o formato esperado, o erro diz exatamente qual
//   formato era esperado, em vez de importar errado.
//
// Todos devolvem ImportCandidate[] e passam pela mesma prévia com
// detecção de duplicados das outras importações.

import { parseCsv } from './io'
import type { ImportCandidate } from './importer'

function candidate(partial: Partial<ImportCandidate> & { title: string }): ImportCandidate {
  return {
    provider: partial.provider ?? 'manual',
    externalId: partial.externalId ?? `file:${partial.title.trim().toLowerCase()}`,
    mediaType: partial.mediaType ?? 'OTHER',
    status: partial.status ?? 'PLANNED',
    ...partial,
  }
}

// ---------------------------------------------------------------------------
// Netflix — ViewingActivity.csv
// Colunas: Title, Date. Título de série vem como
// "Nome da série: Temporada 1: Episódio 1 \"Título do episódio\"".
// ---------------------------------------------------------------------------
export function parseNetflixCsv(text: string): ImportCandidate[] {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new Error('CSV da Netflix vazio ou sem linhas de dados (esperado ViewingActivity.csv com Title, Date).')
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const titleIdx = header.indexOf('title')
  const dateIdx = header.indexOf('date')
  if (titleIdx < 0) throw new Error('CSV da Netflix sem a coluna "Title" — use o arquivo ViewingActivity.csv baixado em netflix.com (Conta → Histórico de visualização → Baixar tudo).')
  const seen = new Map<string, ImportCandidate>()
  for (const r of rows.slice(1)) {
    const rawTitle = (r[titleIdx] ?? '').trim()
    if (!rawTitle) continue
    // "Série: T1: E1 ..." → série; sem ":" → filme (ou episódio sem temporada).
    const parts = rawTitle.split(':').map((p) => p.trim())
    const isSeries = parts.length >= 2
    const title = isSeries ? parts[0] : rawTitle
    const key = title.toLowerCase()
    if (seen.has(key)) continue
    seen.set(
      key,
      candidate({
        provider: 'netflix',
        externalId: `netflix:${key}`,
        mediaType: isSeries ? 'SERIES' : 'MOVIE',
        title,
        status: 'COMPLETED',
        notes: `Netflix: histórico de visualização${dateIdx >= 0 && r[dateIdx] ? ` (último registro ${r[dateIdx]})` : ''} — assistido segundo o histórico; não prova conclusão de temporada/série inteira.`,
      }),
    )
  }
  return [...seen.values()]
}

// ---------------------------------------------------------------------------
// IMDb — watchlist.csv (exportação de listas do IMDb)
// Colunas: Position, Const, Created, Modified, Description, Title, URL,
// Title Type, IMDb Rating, Runtime (mins), Year, Genres, Num Votes,
// Release Date, Directors, Your Rating, Date Rated.
// ---------------------------------------------------------------------------
export function parseImdbCsv(text: string): ImportCandidate[] {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new Error('CSV do IMDb vazio ou sem linhas de dados (esperada a exportação da Watchlist do IMDb).')
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const idx = (name: string) => header.indexOf(name)
  if (idx('title') < 0 || idx('const') < 0) {
    throw new Error('CSV do IMDb sem as colunas "Title" e "Const" — use a exportação da sua Watchlist no IMDb (Your Lists → Watchlist → Export).')
  }
  const out: ImportCandidate[] = []
  for (const r of rows.slice(1)) {
    const title = (r[idx('title')] ?? '').trim()
    if (!title) continue
    const type = (r[idx('title type')] ?? '').toLowerCase()
    const year = Number(r[idx('year')] ?? '') || undefined
    const yourRating = Number(r[idx('your rating')] ?? '') || undefined
    out.push(
      candidate({
        provider: 'imdb',
        externalId: r[idx('const')] || `imdb:${title.toLowerCase()}`,
        mediaType: type.includes('tv') || type.includes('series') ? 'SERIES' : 'MOVIE',
        title,
        year: Number.isFinite(year) ? year : undefined,
        status: 'PLANNED',
        personalRating: yourRating !== undefined && yourRating > 0 ? yourRating / 2 : undefined,
        externalUrl: r[idx('url')] || undefined,
        notes: 'IMDb: Watchlist — intenção de assistir, não prova que foi assistido.',
      }),
    )
  }
  return out
}

// ---------------------------------------------------------------------------
// Backloggd — exportação JSON feita pelo usuário.
// Formatos aceitos: lista direta [{...}] ou { games: [{...}] } /
// { backlog: [{...}] }, com campos title/name, status e platform.
// ---------------------------------------------------------------------------
export function parseBackloggdJson(text: string): ImportCandidate[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new Error('Arquivo do Backloggd inválido: esperado um JSON exportado pelo Backloggd (lista de jogos).')
  }
  const list = Array.isArray(parsed)
    ? parsed
    : (parsed as Record<string, unknown>)?.games ?? (parsed as Record<string, unknown>)?.backlog ?? (parsed as Record<string, unknown>)?.items
  if (!Array.isArray(list)) {
    throw new Error('JSON do Backloggd sem lista reconhecível: esperado uma lista, ou um objeto com "games", "backlog" ou "items".')
  }
  const mapStatus = (s: string): ImportCandidate['status'] => {
    switch (s.toLowerCase()) {
      case 'playing':
        return 'IN_PROGRESS'
      case 'completed':
      case 'beaten':
        return 'COMPLETED'
      case 'abandoned':
      case 'dropped':
        return 'DROPPED'
      case 'on_hold':
      case 'paused':
        return 'ON_HOLD'
      default:
        return 'PLANNED'
    }
  }
  const out: ImportCandidate[] = []
  for (const raw of list as Array<Record<string, unknown>>) {
    const title = typeof raw.title === 'string' ? raw.title : typeof raw.name === 'string' ? raw.name : ''
    if (!title.trim()) continue
    out.push(
      candidate({
        provider: 'backloggd',
        externalId: typeof raw.id === 'string' || typeof raw.id === 'number' ? String(raw.id) : `backloggd:${title.trim().toLowerCase()}`,
        mediaType: 'GAME',
        title: title.trim(),
        status: mapStatus(typeof raw.status === 'string' ? raw.status : 'wishlist'),
        notes: 'Backloggd: importado da exportação do usuário.',
      }),
    )
  }
  if (out.length === 0) throw new Error('JSON do Backloggd sem nenhum jogo com título reconhecível.')
  return out
}
