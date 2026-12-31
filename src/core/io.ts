import type { BacklogItem, MediaStatus, MediaType } from './types'
import { MEDIA_TYPES } from './types'

// ---------------------------------------------------------------------------
// Exportação JSON / CSV — o usuário é dono dos próprios dados.
// ---------------------------------------------------------------------------
export function toJson(items: BacklogItem[]): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), app: 'media-backlog', version: 1, items }, null, 2)
}

function csvCell(v: string | number | undefined | null): string {
  const s = v === undefined || v === null ? '' : String(v)
  return `"${s.replace(/"/g, '""')}"`
}

export function toCsv(items: BacklogItem[]): string {
  const header = ['title', 'media_type', 'provider', 'external_id', 'status', 'progress_current', 'progress_total', 'progress_unit', 'personal_rating', 'notes', 'year', 'external_url']
  const rows = items.map((i) =>
    [i.title, i.mediaType, i.provider, i.externalId ?? '', i.status, i.progressCurrent, i.progressTotal ?? '', i.progressUnit ?? '', i.personalRating ?? '', i.notes ?? '', i.year ?? '', i.externalUrl ?? ''].map(csvCell).join(','),
  )
  return [header.join(','), ...rows].join('\n')
}

export function download(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

// ---------------------------------------------------------------------------
// Importação: nosso JSON, nosso CSV e CSV do Goodreads.
// Goodreads: colunas Title, Author, My Rating, Date Read, Bookshelves,
//            Exclusive Shelf (read / currently-reading / to-read).
// ---------------------------------------------------------------------------
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++ } else inQuotes = false
      } else cur += c
    } else if (c === '"') inQuotes = true
    else if (c === ',') { row.push(cur); cur = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cur); cur = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
    } else cur += c
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row) }
  return rows
}

const VALID_STATUS: MediaStatus[] = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'REVISITING', 'ON_HOLD', 'DROPPED']

export function parseImport(text: string, filename: string): BacklogItem[] {
  const now = new Date().toISOString()
  const make = (partial: Partial<BacklogItem> & { title: string }): BacklogItem => ({
    id: crypto.randomUUID(),
    provider: partial.provider ?? 'manual',
    externalId: partial.externalId ?? null,
    mediaType: partial.mediaType ?? 'OTHER',
    title: partial.title,
    status: partial.status ?? 'PLANNED',
    progressCurrent: partial.progressCurrent ?? 0,
    progressTotal: partial.progressTotal,
    progressUnit: partial.progressUnit,
    personalRating: partial.personalRating,
    notes: partial.notes,
    coverUrl: partial.coverUrl,
    externalUrl: partial.externalUrl,
    creators: partial.creators,
    year: partial.year,
    createdAt: now,
    updatedAt: now,
  })

  if (filename.endsWith('.json')) {
    const parsed = JSON.parse(text) as { items?: unknown[] }
    const items = (parsed.items ?? parsed) as Array<Record<string, unknown>>
    if (!Array.isArray(items)) throw new Error('JSON inválido: esperado um objeto com "items" ou uma lista.')
    return items
      .filter((i) => typeof i.title === 'string' && i.title.trim())
      .map((i) =>
        make({
          title: String(i.title),
          mediaType: MEDIA_TYPES.includes(i.media_type as MediaType) ? (i.media_type as MediaType) : 'OTHER',
          provider: typeof i.provider === 'string' ? i.provider : 'manual',
          externalId: typeof i.external_id === 'string' ? i.external_id : null,
          status: VALID_STATUS.includes(i.status as MediaStatus) ? (i.status as MediaStatus) : 'PLANNED',
          progressCurrent: Number(i.progress_current) || 0,
          progressTotal: Number(i.progress_total) || undefined,
          progressUnit: typeof i.progress_unit === 'string' ? i.progress_unit : undefined,
          personalRating: Number(i.personal_rating) || undefined,
          notes: typeof i.notes === 'string' ? i.notes : undefined,
          year: Number(i.year) || undefined,
          externalUrl: typeof i.external_url === 'string' ? i.external_url : undefined,
        }),
      )
  }

  const rows = parseCsv(text)
  if (rows.length < 2) throw new Error('CSV vazio ou sem linhas de dados.')
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const idx = (name: string) => header.indexOf(name)
  const isGoodreads = header.includes('title') && header.includes('exclusive shelf')

  return rows.slice(1).map((r) => {
    const get = (name: string) => r[idx(name)] ?? ''
    if (isGoodreads) {
      const shelf = get('exclusive shelf')
      const status: MediaStatus = shelf === 'read' ? 'COMPLETED' : shelf === 'currently-reading' ? 'IN_PROGRESS' : 'PLANNED'
      return make({
        title: get('title'),
        mediaType: 'BOOK',
        provider: 'goodreads',
        status,
        personalRating: Number(get('my rating')) || undefined,
        creators: get('author') ? [get('author')] : undefined,
        notes: get('bookshelves') || undefined,
      })
    }
    return make({
      title: get('title'),
      mediaType: MEDIA_TYPES.includes(get('media_type').toUpperCase() as MediaType)
        ? (get('media_type').toUpperCase() as MediaType)
        : 'OTHER',
      provider: get('provider') || 'manual',
      externalId: get('external_id') || null,
      status: VALID_STATUS.includes(get('status').toUpperCase() as MediaStatus)
        ? (get('status').toUpperCase() as MediaStatus)
        : 'PLANNED',
      progressCurrent: Number(get('progress_current')) || 0,
      progressTotal: Number(get('progress_total')) || undefined,
      progressUnit: get('progress_unit') || undefined,
      personalRating: Number(get('personal_rating')) || undefined,
      notes: get('notes') || undefined,
      year: Number(get('year')) || undefined,
      externalUrl: get('external_url') || undefined,
    })
  }).filter((i) => i.title.trim())
}
