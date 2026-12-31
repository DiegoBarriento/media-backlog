// Identificação por nome (Plano de Mídias v2.0, §6) — "Adicione Frieren."
//
// O usuário manda só um nome. O Muse pesquisa em todos os catálogos
// disponíveis, AGRUPA os resultados por obra (identidade central) e
// apresenta as correspondências para confirmação — nunca registra
// sozinho quando há ambiguidade.
//
// Regras:
// - 1 grupo, confiança alta → pode registrar (ainda assim com o estado
//   inicial mínimo PLANNED).
// - Vários grupos, ou confiança média → apresentar e perguntar qual é.
// - Provedor que falhou é listado como "não verificado", nunca como
//   "não existe": falha de rede não prova ausência.

import type { MediaProvider, NormalizedMedia } from './types'
import { groupByIdentity, type IdentityGroup, type MatchConfidence } from './identity'

export interface IdentificationResult {
  query: string
  groups: IdentityGroup[]
  failedProviders: string[]
  /** Verdadeiro quando há mais de um grupo plausível ou confiança < alta. */
  needsConfirmation: boolean
  unidentified: boolean
}

export async function identifyByName(query: string, providers: MediaProvider[]): Promise<IdentificationResult> {
  const usable = providers.filter((p) => p.capabilities.search)
  const settled = await Promise.allSettled(usable.map((p) => p.search(query)))
  const ok: NormalizedMedia[] = []
  const failedProviders: string[] = []
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') ok.push(...r.value)
    else failedProviders.push(usable[i].name)
  })
  const groups = groupByIdentity(ok.slice(0, 30))
  const needsConfirmation =
    groups.length !== 1 || groups[0]?.confidence !== ('high' as MatchConfidence) || groups[0]?.items.length === 0
  return {
    query: query.trim(),
    groups,
    failedProviders,
    needsConfirmation,
    unidentified: groups.length === 0,
  }
}
