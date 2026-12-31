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
