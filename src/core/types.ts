// Núcleo do Media Backlog — tipos universais.
// O backlog NÃO depende de nenhum provedor externo: cada obra é
// normalizada para NormalizedMedia antes de entrar no backlog.

export type MediaType =
  | 'GAME'
  | 'BOOK'
  | 'MOVIE'
  | 'SERIES'
  | 'ANIME'
  | 'MANGA'
  | 'COMIC'
  | 'CARTOON'
  | 'WEBTOON'
  | 'WEBNOVEL'
  | 'OTHER'

export type MediaStatus =
  | 'PLANNED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'ON_HOLD'
  | 'DROPPED'

export const MEDIA_TYPES: MediaType[] = [
  'GAME',
  'BOOK',
  'MOVIE',
  'SERIES',
  'ANIME',
  'MANGA',
  'COMIC',
  'CARTOON',
  'WEBTOON',
  'WEBNOVEL',
  'OTHER',
]

export const MEDIA_TYPE_LABELS: Record<MediaType, string> = {
  GAME: 'Jogo',
  BOOK: 'Livro',
  MOVIE: 'Filme',
  SERIES: 'Série',
  ANIME: 'Anime',
  MANGA: 'Mangá',
  COMIC: 'HQ / Quadrinho',
  CARTOON: 'Desenho',
  WEBTOON: 'Webtoon',
  WEBNOVEL: 'Webnovel',
  OTHER: 'Outro',
}

/** Rótulo do status adaptado ao tipo de mídia (o valor salvo é universal). */
export const STATUS_LABELS: Record<MediaStatus, Partial<Record<MediaType, string>>> = {
  PLANNED: {
    GAME: 'Planejo jogar',
    BOOK: 'Planejo ler',
    MOVIE: 'Planejo assistir',
    SERIES: 'Planejo assistir',
    ANIME: 'Planejo assistir',
    MANGA: 'Planejo ler',
    COMIC: 'Planejo ler',
    CARTOON: 'Planejo assistir',
    WEBTOON: 'Planejo ler',
    WEBNOVEL: 'Planejo ler',
    OTHER: 'Planejado',
  },
  IN_PROGRESS: {
    GAME: 'Jogando',
    BOOK: 'Lendo',
    MOVIE: 'Assistindo',
    SERIES: 'Assistindo',
    ANIME: 'Assistindo',
    MANGA: 'Lendo',
    COMIC: 'Lendo',
    CARTOON: 'Assistindo',
    WEBTOON: 'Lendo',
    WEBNOVEL: 'Lendo',
    OTHER: 'Em andamento',
  },
  COMPLETED: {
    GAME: 'Concluído',
    BOOK: 'Concluído',
    MOVIE: 'Concluído',
    SERIES: 'Concluído',
    ANIME: 'Concluído',
    MANGA: 'Concluído',
    COMIC: 'Concluído',
    CARTOON: 'Concluído',
    WEBTOON: 'Concluído',
    WEBNOVEL: 'Concluído',
    OTHER: 'Concluído',
  },
  ON_HOLD: {
    GAME: 'Em pausa',
    BOOK: 'Em pausa',
    MOVIE: 'Em pausa',
    SERIES: 'Em pausa',
    ANIME: 'Em pausa',
    MANGA: 'Em pausa',
    COMIC: 'Em pausa',
    CARTOON: 'Em pausa',
    WEBTOON: 'Em pausa',
    WEBNOVEL: 'Em pausa',
    OTHER: 'Em pausa',
  },
  DROPPED: {
    GAME: 'Abandonado',
    BOOK: 'Abandonado',
    MOVIE: 'Abandonado',
    SERIES: 'Abandonado',
    ANIME: 'Abandonado',
    MANGA: 'Abandonado',
    COMIC: 'Abandonado',
    CARTOON: 'Abandonado',
    WEBTOON: 'Abandonado',
    WEBNOVEL: 'Abandonado',
    OTHER: 'Abandonado',
  },
}

export const STATUS_ORDER: MediaStatus[] = [
  'PLANNED',
  'IN_PROGRESS',
  'COMPLETED',
  'ON_HOLD',
  'DROPPED',
]

export function statusLabel(status: MediaStatus, type: MediaType): string {
  return STATUS_LABELS[status][type] ?? status
}

/** Unidade de progresso por tipo de mídia. */
export const PROGRESS_UNITS: Record<MediaType, { unit: string; label: string }[]> = {
  GAME: [
    { unit: '%', label: 'Porcentagem (%)' },
    { unit: 'h', label: 'Horas jogadas' },
  ],
  BOOK: [{ unit: 'páginas', label: 'Páginas' }],
  MOVIE: [{ unit: 'min', label: 'Minutos' }],
  SERIES: [
    { unit: 'episódios', label: 'Episódios' },
    { unit: 'temporadas', label: 'Temporadas' },
  ],
  ANIME: [{ unit: 'episódios', label: 'Episódios' }],
  MANGA: [
    { unit: 'capítulos', label: 'Capítulos' },
    { unit: 'volumes', label: 'Volumes' },
  ],
  COMIC: [{ unit: 'edições', label: 'Edições' }],
  CARTOON: [{ unit: 'episódios', label: 'Episódios' }],
  WEBTOON: [{ unit: 'episódios', label: 'Episódios' }],
  WEBNOVEL: [{ unit: 'capítulos', label: 'Capítulos' }],
  OTHER: [{ unit: 'unidades', label: 'Unidades' }],
}

/** Obra normalizada — o que qualquer adaptador devolve. */
export interface NormalizedMedia {
  provider: string
  externalId: string
  mediaType: MediaType
  title: string
  originalTitle?: string
  synopsis?: string
  coverUrl?: string
  creators?: string[]
  year?: number
  externalUrl?: string
  progressTotal?: number
  progressUnit?: string
}

/** Um registro do backlog do usuário. */
export interface BacklogItem {
  id: string
  provider: string
  externalId: string | null
  mediaType: MediaType
  title: string
  coverUrl?: string
  externalUrl?: string
  synopsis?: string
  creators?: string[]
  year?: number
  status: MediaStatus
  progressCurrent: number
  progressTotal?: number
  progressUnit?: string
  personalRating?: number // 0–5, em passos de 0,5
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface ProviderCapabilities {
  search: boolean
  details: boolean
  importUserList: boolean
  updateUserStatus: boolean
  /** Precisa de chave/credencial configurada pelo usuário. */
  needsKey: boolean
  /** Motivo / como obter a chave — texto exibido na interface. */
  keyHelp?: string
}

export interface MediaProvider {
  readonly id: string
  readonly name: string
  readonly supportedTypes: MediaType[]
  readonly capabilities: ProviderCapabilities
  /** Nota de termos de uso exibida na interface. */
  readonly termsNote?: string
  search(query: string): Promise<NormalizedMedia[]>
  getDetails?(externalId: string): Promise<NormalizedMedia | null>
}

export function itemKey(item: Pick<BacklogItem, 'provider' | 'externalId' | 'title' | 'mediaType'>): string {
  if (item.externalId) return `${item.provider}:${item.externalId}`
  return `manual:${item.mediaType}:${item.title.trim().toLowerCase()}`
}
