import type { BacklogItem } from './types'

const BACKLOG_KEY = 'media-backlog:items:v1'
const SETTINGS_KEY = 'media-backlog:settings:v1'

export interface Settings {
  tmdbKey: string
  malClientId: string
  /** Fase 5 — integrações de conta. */
  mangaDexClientId: string
  googleClientId: string
  steamApiKey: string
  steamId: string
  /** URL do Cloudflare Worker (troca de tokens MangaDex/Google, proxy Steam/IGDB). */
  workerUrl: string
  theme: 'light' | 'dark' | 'system'
}

export const DEFAULT_SETTINGS: Settings = {
  tmdbKey: '',
  malClientId: '',
  mangaDexClientId: '',
  googleClientId: '',
  steamApiKey: '',
  steamId: '',
  workerUrl: '',
  theme: 'system',
}

export function loadItems(): BacklogItem[] {
  try {
    const raw = localStorage.getItem(BACKLOG_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as BacklogItem[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveItems(items: BacklogItem[]): void {
  localStorage.setItem(BACKLOG_KEY, JSON.stringify(items))
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
}
