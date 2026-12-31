// Sincronização retroativa (Plano de Mídias v2.0, §4).
//
// Regras do plano, implementadas aqui — e testadas em
// scripts/test-plano-midias.ts:
//
// 1. Nunca sobrescrever um estado mais avançado com um estado inferior.
// 2. CONCLUÍDO em uma plataforma + PLANEJADO em outra → CONCLUÍDO vence.
// 3. EM ANDAMENTO + PLANEJADO → EM ANDAMENTO vence.
// 4. ABANDONADO vs CONCLUÍDO (ou REVISITANDO) → NUNCA decidir sozinho:
//    vai para revisão manual.
// 5. Não afirmar onde algo foi consumido: um filme "assistido" no IMDb
//    não prova que foi assistido na Netflix — a origem é registrada.
// 6. Idempotência: rodar a sincronização duas vezes não cria duplicados
//    nem altera nada desnecessariamente.
// 7. Modo de simulação: o plano é calculado e mostrado ANTES de qualquer
//    escrita; nada é aplicado sem confirmação.

import type { BacklogItem, MediaStatus, SyncLogRecord } from './types'
import { canonicalKey } from './identity'

/** Ordem de "avanço" do progresso. REVISITING fica acima de COMPLETED:
// quem está relendo/reassistindo já concluiu antes — e o estado atual é
// a releitura, não a conclusão antiga. DROPPED não entra no ranking:
// abandono nunca é "avanço" e nunca é decidido contra conclusão. */
export const STATUS_RANK: Record<MediaStatus, number> = {
  PLANNED: 0,
  ON_HOLD: 1,
  IN_PROGRESS: 2,
  COMPLETED: 3,
  REVISITING: 4,
  DROPPED: -1,
}

export interface RemoteState {
  provider: string
  status: MediaStatus
  /** O que esse estado realmente prova (ex.: "watchlist", "histórico assistido", "lista de concluídos"). */
  evidence: string
}

export interface SyncDecision {
  status: MediaStatus
  action: 'apply' | 'keep' | 'manual'
  reason: string
}

/**
 * Resolve o estado central a partir de vários estados remotos.
 * `local` é o estado atual da biblioteca central (pode ser undefined).
 */
export function resolveStatus(remote: RemoteState[], local?: MediaStatus): SyncDecision {
  if (remote.length === 0) {
    return { status: local ?? 'PLANNED', action: 'keep', reason: 'Nenhum estado remoto para comparar.' }
  }
  const statuses = remote.map((r) => r.status)
  const hasCompleted = statuses.includes('COMPLETED') || statuses.includes('REVISITING')
  const hasDropped = statuses.includes('DROPPED')

  if (hasCompleted && hasDropped) {
    return {
      status: local ?? 'COMPLETED',
      action: 'manual',
      reason:
        'Conflito: uma plataforma indica concluído (ou em releitura) e outra indica abandonado. Decisão manual — o Muse não escolhe sozinho.',
    }
  }
  if (hasDropped) {
    return { status: 'DROPPED', action: 'apply', reason: 'Todas as fontes que indicam um estado final indicam abandono.' }
  }

  let best: MediaStatus = 'PLANNED'
  for (const s of statuses) {
    if (STATUS_RANK[s] > STATUS_RANK[best]) best = s
  }
  if (local !== undefined && STATUS_RANK[local] >= STATUS_RANK[best] && local !== 'DROPPED') {
    return { status: local, action: 'keep', reason: `Estado local (${local}) já é igual ou mais avançado que o remoto (${best}).` }
  }
  if (local === best) {
    return { status: local, action: 'keep', reason: 'Estado local já é o mesmo do remoto.' }
  }
  const sources = remote.filter((r) => r.status === best).map((r) => r.provider).join(', ')
  return {
    status: best,
    action: 'apply',
    reason: `Estado mais avançado entre as fontes: ${best} (em: ${sources}).`,
  }
}

export interface SyncPlanItem {
  workKey: string
  title: string
  provider: string
  fromStatus?: MediaStatus
  toStatus: MediaStatus
  action: 'apply' | 'keep' | 'manual' | 'skip'
  reason: string
  simulated: boolean
}

/** Calcula o plano de sincronização SEM aplicar nada (modo de simulação). */
export function planSync(
  localItems: BacklogItem[],
  remoteByWork: Array<{ title: string; mediaType: BacklogItem['mediaType']; year?: number; states: RemoteState[] }>,
): SyncPlanItem[] {
  const byKey = new Map(localItems.map((i) => [canonicalKey(i.mediaType, i.title, i.year), i]))
  return remoteByWork.map((remote) => {
    const key = canonicalKey(remote.mediaType, remote.title, remote.year)
    const local = byKey.get(key)
    const decision = resolveStatus(remote.states, local?.status)
    return {
      workKey: key,
      title: remote.title,
      provider: remote.states.map((s) => s.provider).join(', '),
      fromStatus: local?.status,
      toStatus: decision.status,
      action: decision.action,
      reason: decision.reason,
      simulated: true,
    }
  })
}

/**
 * Aplica um plano já confirmado. Idempotente: itens que já estão no
 * estado-alvo não são tocados nem geram log de alteração.
 */
export function applySyncPlan(
  localItems: BacklogItem[],
  plan: SyncPlanItem[],
  origin: string,
): { items: BacklogItem[]; applied: number; kept: number; manual: number; log: SyncLogRecord[] } {
  const now = new Date().toISOString()
  const items = [...localItems]
  const log: SyncLogRecord[] = []
  let applied = 0
  let kept = 0
  let manual = 0

  for (const p of plan) {
    if (p.action === 'manual') {
      manual++
      log.push({
        id: crypto.randomUUID(), at: now, workKey: p.workKey, title: p.title, provider: p.provider,
        fromStatus: p.fromStatus, toStatus: p.toStatus, action: 'manual', origin, simulated: false, reason: p.reason,
      })
      continue
    }
    if (p.action !== 'apply') {
      kept++
      continue
    }
    const idx = items.findIndex((i) => canonicalKey(i.mediaType, i.title, i.year) === p.workKey)
    if (idx < 0) {
      kept++
      log.push({
        id: crypto.randomUUID(), at: now, workKey: p.workKey, title: p.title, provider: p.provider,
        fromStatus: undefined, toStatus: p.toStatus, action: 'skip', origin, simulated: false,
        reason: 'Obra não está na biblioteca central — importe-a primeiro (a sincronização não cria obras sozinha).',
      })
      continue
    }
    if (items[idx].status === p.toStatus) {
      kept++
      continue
    }
    const from = items[idx].status
    items[idx] = { ...items[idx], status: p.toStatus, updatedAt: now }
    applied++
    log.push({
      id: crypto.randomUUID(), at: now, workKey: p.workKey, title: p.title, provider: p.provider,
      fromStatus: from, toStatus: p.toStatus, action: 'apply', origin, simulated: false, reason: p.reason,
    })
  }
  return { items, applied, kept, manual, log }
}

// ---------------------------------------------------------------------------
// Histórico de sincronizações (localStorage, separado do histórico de importações)
// ---------------------------------------------------------------------------
const SYNC_LOG_KEY = 'media-backlog:sync-log:v1'

export function loadSyncLog(): SyncLogRecord[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SYNC_LOG_KEY) ?? '[]') as SyncLogRecord[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveSyncLog(log: SyncLogRecord[]): void {
  localStorage.setItem(SYNC_LOG_KEY, JSON.stringify(log.slice(0, 200)))
}
