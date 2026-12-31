// Bibliotecas próprias (Plano de Mídias v2.0, §5).
//
// Para WEBTOON, Tapas, NamiComi, KariKari, Fliptru, Comikey e Funktoon
// não há API pública confiável de leitura/escrita (ver
// docs/AUDITORIA_PLATAFORMAS.md). A estratégia do plano é, portanto,
// NÃO depender delas: o Muse mantém a biblioteca de cada aplicativo
// aqui, na biblioteca central, com estados próprios alteráveis
// diretamente — e, se uma obra passar a existir no MangaDex ou em outra
// plataforma, oferece a sincronização (identidade central, §3).
//
// Estados: os mesmos universais (PLANNED/IN_PROGRESS/COMPLETED/
// REVISITING/ON_HOLD/DROPPED), com rótulos "Para ler / Lendo / Lido /
// Relendo / Em pausa / Abandonado".

import type { MediaStatus, MediaType } from './types'

export interface OwnLibraryPlatform {
  id: string
  name: string
  url: string
  supportedTypes: MediaType[]
  /** Por que a biblioteca é própria (resultado da auditoria). */
  note: string
}

export const OWN_LIBRARY_PLATFORMS: OwnLibraryPlatform[] = [
  { id: 'webtoon', name: 'WEBTOON', url: 'https://www.webtoons.com', supportedTypes: ['WEBTOON', 'COMIC'], note: 'Sem API pública de biblioteca pessoal; biblioteca própria no Muse.' },
  { id: 'tapas', name: 'Tapas', url: 'https://tapas.io', supportedTypes: ['WEBTOON', 'COMIC', 'WEBNOVEL'], note: 'ATENÇÃO — a Tapas encerra em 31/mar/2027: migre suas séries manualmente para cá antes dessa data (peça cópia dos dados em feedback@tapas.io). Sem API pública; biblioteca própria no Muse.' },
  { id: 'namicomi', name: 'NamiComi', url: 'https://namicomi.com', supportedTypes: ['MANGA', 'WEBTOON'], note: 'Sem API pública documentada; biblioteca própria no Muse.' },
  { id: 'karikari', name: 'KariKari', url: 'https://karikari.app', supportedTypes: ['MANGA', 'WEBTOON'], note: 'Sem API pública documentada; biblioteca própria no Muse.' },
  { id: 'fliptru', name: 'Fliptru', url: 'https://fliptru.com.br', supportedTypes: ['COMIC', 'WEBTOON'], note: 'Sem API pública documentada; biblioteca própria no Muse.' },
  { id: 'comikey', name: 'Comikey', url: 'https://comikey.com', supportedTypes: ['MANGA', 'COMIC', 'WEBTOON'], note: 'Sem API pública de biblioteca pessoal; biblioteca própria no Muse.' },
  { id: 'funktoon', name: 'Funktoon', url: 'https://funktoon.com.br', supportedTypes: ['COMIC', 'WEBTOON'], note: 'Sem API pública documentada; biblioteca própria no Muse.' },
]

export interface OwnLibraryItem {
  id: string
  platformId: string
  mediaType: MediaType
  title: string
  creators?: string[]
  originalUrl?: string
  coverUrl?: string
  status: MediaStatus
  progressCurrent: number
  progressTotal?: number
  progressUnit?: string
  notes?: string
  /** Identificadores em outras plataformas, quando houver correspondência. */
  externalIds?: Record<string, string>
  addedAt: string
  updatedAt: string
}

const OWN_LIBRARIES_KEY = 'media-backlog:own-libraries:v1'

export function loadOwnLibrary(): OwnLibraryItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(OWN_LIBRARIES_KEY) ?? '[]') as OwnLibraryItem[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveOwnLibrary(items: OwnLibraryItem[]): void {
  localStorage.setItem(OWN_LIBRARIES_KEY, JSON.stringify(items))
}

export function ownLibraryByPlatform(items: OwnLibraryItem[], platformId: string): OwnLibraryItem[] {
  return items.filter((i) => i.platformId === platformId)
}

export function upsertOwnLibraryItem(items: OwnLibraryItem[], partial: Omit<OwnLibraryItem, 'id' | 'addedAt' | 'updatedAt'> & { id?: string }): OwnLibraryItem[] {
  const now = new Date().toISOString()
  if (partial.id) {
    return items.map((i) => (i.id === partial.id ? { ...i, ...partial, updatedAt: now } : i))
  }
  const duplicate = items.some(
    (i) => i.platformId === partial.platformId && i.title.trim().toLowerCase() === partial.title.trim().toLowerCase(),
  )
  if (duplicate) return items
  return [{ ...partial, id: crypto.randomUUID(), addedAt: now, updatedAt: now }, ...items]
}

export function removeOwnLibraryItem(items: OwnLibraryItem[], id: string): OwnLibraryItem[] {
  return items.filter((i) => i.id !== id)
}

// ---------------------------------------------------------------------------
// Importação de JSON — o caminho da migração da Tapas (e de qualquer
// lista manual). Formatos aceitos:
//   [ { "title": "...", "platformId": "tapas", "status": "lendo", ... } ]
//   { "platformId": "tapas", "items": [ { "title": "..." }, ... ] }
// Status aceitos: os códigos universais (PLANNED, IN_PROGRESS,
// COMPLETED, REVISITING, ON_HOLD, DROPPED) ou os rótulos em português
// ("para ler", "lendo", "lido", "relendo", "em pausa", "abandonado").
// Plataforma desconhecida ou linha sem título gera erro explicativo —
// nada é importado pela metade sem avisar.
// ---------------------------------------------------------------------------

export type OwnLibraryImportRow = Omit<OwnLibraryItem, 'id' | 'addedAt' | 'updatedAt'>

const PT_STATUS: Record<string, MediaStatus> = {
  'para ler': 'PLANNED',
  planejado: 'PLANNED',
  planned: 'PLANNED',
  lendo: 'IN_PROGRESS',
  'em andamento': 'IN_PROGRESS',
  lido: 'COMPLETED',
  concluido: 'COMPLETED',
  concluído: 'COMPLETED',
  relendo: 'REVISITING',
  'em pausa': 'ON_HOLD',
  pausado: 'ON_HOLD',
  abandonado: 'DROPPED',
}

const UNIVERSAL_STATUS: MediaStatus[] = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'REVISITING', 'ON_HOLD', 'DROPPED']

export function parseOwnLibraryStatus(value: unknown): MediaStatus {
  if (typeof value !== 'string') return 'PLANNED'
  const upper = value.trim().toUpperCase()
  if ((UNIVERSAL_STATUS as string[]).includes(upper)) return upper as MediaStatus
  return PT_STATUS[value.trim().toLowerCase()] ?? 'PLANNED'
}

export interface OwnLibraryImportResult {
  rows: OwnLibraryImportRow[]
  /** Linhas ignoradas, com o motivo exato de cada uma. */
  errors: string[]
}

export function parseOwnLibraryJson(text: string): OwnLibraryImportResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new Error('Arquivo inválido: esperado um JSON com a lista de obras (veja o modelo em Migracao_Tapas.md).')
  }
  const defaultPlatform = (parsed as Record<string, unknown>)?.platformId
  const list = Array.isArray(parsed)
    ? parsed
    : (parsed as Record<string, unknown>)?.items ?? (parsed as Record<string, unknown>)?.obras
  if (!Array.isArray(list)) {
    throw new Error('JSON sem lista reconhecível: esperado uma lista, ou um objeto com "items" (e "platformId" opcional).')
  }
  const rows: OwnLibraryImportRow[] = []
  const errors: string[] = []
  list.forEach((raw, i) => {
    const r = raw as Record<string, unknown>
    const title = typeof r.title === 'string' ? r.title.trim() : ''
    const platformId = typeof r.platformId === 'string' ? r.platformId : typeof defaultPlatform === 'string' ? defaultPlatform : ''
    if (!title) {
      errors.push(`linha ${i + 1}: sem título`)
      return
    }
    if (!OWN_LIBRARY_PLATFORMS.some((p) => p.id === platformId)) {
      errors.push(`linha ${i + 1} ("${title}"): plataforma desconhecida "${platformId || '(vazia)'}" — use webtoon, tapas, namicomi, karikari, fliptru, comikey ou funktoon`)
      return
    }
    const platform = OWN_LIBRARY_PLATFORMS.find((p) => p.id === platformId) as OwnLibraryPlatform
    const mediaType =
      typeof r.mediaType === 'string' && (platform.supportedTypes as string[]).includes(r.mediaType)
        ? (r.mediaType as MediaType)
        : platform.supportedTypes[0]
    rows.push({
      platformId,
      mediaType,
      title,
      creators: Array.isArray(r.creators) ? (r.creators as string[]) : typeof r.creator === 'string' ? [r.creator] : undefined,
      originalUrl: typeof r.originalUrl === 'string' ? r.originalUrl : typeof r.url === 'string' ? r.url : undefined,
      coverUrl: typeof r.coverUrl === 'string' ? r.coverUrl : undefined,
      status: parseOwnLibraryStatus(r.status),
      progressCurrent: Number(r.progressCurrent) || 0,
      progressTotal: Number(r.progressTotal) || undefined,
      progressUnit: typeof r.progressUnit === 'string' ? r.progressUnit : undefined,
      notes: typeof r.notes === 'string' ? r.notes : undefined,
      externalIds: r.externalIds as Record<string, string> | undefined,
    })
  })
  if (rows.length === 0) {
    throw new Error(`Nenhuma obra válida no arquivo.${errors.length ? ` Problemas: ${errors.join('; ')}` : ''}`)
  }
  return { rows, errors }
}
