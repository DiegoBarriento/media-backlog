// Identidade central da obra (Plano de Mídias v2.0, §3/§9).
//
// O problema que este módulo resolve: a mesma obra aparece com títulos
// diferentes em cada provedor (original, internacional, traduzido,
// abreviação da comunidade). Sem uma identidade canônica, cada importação
// criaria um duplicado — ou pior: confundiria anime com mangá, filme com
// série, remake com original.
//
// Regras:
// - Identificador externo igual (mesmo provedor + mesmo id) = mesma obra,
//   confiança alta, sem discussão.
// - Título normalizado + mesmo tipo + mesmo ano (+ criador, quando houver)
//   = mesma obra, confiança alta.
// - Título normalizado + mesmo tipo, sem ano/criador para confirmar =
//   confiança média — pede confirmação, nunca sincroniza sozinho.
// - Tipos diferentes (ANIME vs MANGA, MOVIE vs SERIES) nunca são a mesma
//   obra, mesmo com título igual: são adaptações/formatos distintos.

import type { BacklogItem, MediaType, NormalizedMedia, WorkIdentity } from './types'

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function canonicalKey(mediaType: MediaType, title: string, year?: number): string {
  const base = `${mediaType}:${normalizeTitle(title)}`
  return year ? `${base}:${year}` : base
}

function dedupeStrings(values: (string | undefined)[]): string[] {
  const out: string[] = []
  for (const v of values) {
    const t = (v ?? '').trim()
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

export function identityFromNormalized(m: NormalizedMedia): WorkIdentity {
  return {
    key: canonicalKey(m.mediaType, m.title, m.year),
    mediaType: m.mediaType,
    canonicalTitle: m.title,
    altTitles: dedupeStrings([m.originalTitle]),
    creators: m.creators ?? [],
    year: m.year,
    externalIds: { [m.provider]: m.externalId },
    sources: [m.provider],
  }
}

export function identityFromItem(item: BacklogItem): WorkIdentity {
  return {
    key: canonicalKey(item.mediaType, item.title, item.year),
    mediaType: item.mediaType,
    canonicalTitle: item.title,
    altTitles: [],
    creators: item.creators ?? [],
    year: item.year,
    externalIds: item.externalId ? { [item.provider]: item.externalId } : {},
    sources: [item.provider],
  }
}

export type MatchConfidence = 'high' | 'medium' | 'low' | 'none'

export interface IdentityMatch {
  confidence: MatchConfidence
  score: number
  reasons: string[]
}

/** Compara duas identidades e diz se são a mesma obra — e com que segurança. */
export function matchIdentities(a: WorkIdentity, b: WorkIdentity): IdentityMatch {
  if (a.mediaType !== b.mediaType) {
    return { confidence: 'none', score: 0, reasons: ['tipos de mídia diferentes (ex.: anime vs mangá)'] }
  }
  const reasons: string[] = []
  let score = 0

  // Identificador externo em comum: prova forte.
  for (const [provider, id] of Object.entries(a.externalIds)) {
    if (b.externalIds[provider] && b.externalIds[provider] === id) {
      return { confidence: 'high', score: 100, reasons: [`mesmo id externo em ${provider}`] }
    }
  }

  const titleA = normalizeTitle(a.canonicalTitle)
  const titleB = normalizeTitle(b.canonicalTitle)
  const altA = a.altTitles.map(normalizeTitle)
  const altB = b.altTitles.map(normalizeTitle)
  const titleMatch = titleA === titleB || altA.includes(titleB) || altB.includes(titleA) || altA.some((t) => altB.includes(t))
  if (!titleMatch) return { confidence: 'none', score: 0, reasons: ['títulos diferentes'] }
  score += 50
  reasons.push('título (ou alternativo) igual')

  if (a.year !== undefined && b.year !== undefined) {
    if (a.year === b.year) {
      score += 30
      reasons.push(`mesmo ano (${a.year})`)
    } else {
      // Ano diferente com mesmo título: provável remake/edição — não afirmar.
      return { confidence: 'low', score: 30, reasons: ['mesmo título, anos diferentes — possível remake/edição'] }
    }
  }

  const creatorsA = new Set(a.creators.map((c) => normalizeTitle(c)))
  const creatorsB = new Set(b.creators.map((c) => normalizeTitle(c)))
  const sharedCreator = [...creatorsA].some((c) => creatorsB.has(c))
  if (sharedCreator) {
    score += 20
    reasons.push('criador em comum')
  }

  if (score >= 80) return { confidence: 'high', score, reasons }
  if (score >= 50) return { confidence: 'medium', score, reasons }
  return { confidence: 'low', score, reasons }
}

export function sameWork(a: WorkIdentity, b: WorkIdentity): boolean {
  return matchIdentities(a, b).confidence === 'high'
}

/** Funde duas identidades da mesma obra, sem perder identificadores. */
export function mergeIdentities(a: WorkIdentity, b: WorkIdentity): WorkIdentity {
  return {
    key: a.key,
    mediaType: a.mediaType,
    canonicalTitle: a.canonicalTitle,
    altTitles: dedupeStrings([...a.altTitles, ...b.altTitles, b.canonicalTitle]),
    creators: dedupeStrings([...a.creators, ...b.creators]),
    year: a.year ?? b.year,
    externalIds: { ...a.externalIds, ...b.externalIds },
    sources: dedupeStrings([...a.sources, ...b.sources]),
  }
}

export interface IdentityGroup {
  identity: WorkIdentity
  items: NormalizedMedia[]
  confidence: MatchConfidence
}

/**
 * Agrupa resultados de busca de vários provedores por obra.
 * Cada grupo é uma obra distinta; grupos com confiança média/baixo
 * precisam de confirmação do usuário antes de qualquer registro.
 */
export function groupByIdentity(results: NormalizedMedia[]): IdentityGroup[] {
  const groups: IdentityGroup[] = []
  for (const m of results) {
    const identity = identityFromNormalized(m)
    let best: IdentityGroup | null = null
    let bestConfidence: MatchConfidence = 'none'
    for (const g of groups) {
      const match = matchIdentities(g.identity, identity)
      if (match.confidence === 'high') {
        best = g
        bestConfidence = 'high'
        break
      }
      if (match.confidence === 'medium' && bestConfidence === 'none') {
        best = g
        bestConfidence = 'medium'
      }
    }
    if (best) {
      best.identity = mergeIdentities(best.identity, identity)
      best.items.push(m)
      if (bestConfidence === 'high') best.confidence = 'high'
    } else {
      groups.push({ identity, items: [m], confidence: 'high' })
    }
  }
  return groups
}
