// Sincronização retroativa (Plano de Mídias v2.0, §4) — aba do app.
//
// Como funciona aqui:
// 1. O painel procura no SEU backlog obras com o mesmo título+tipo
//    vindas de provedores diferentes (ex.: o mesmo anime no MAL e no
//    TMDB) — são os candidatos à sincronização retroativa.
// 2. Calcula o plano em MODO DE SIMULAÇÃO: mostra o que mudaria, sem
//    aplicar nada.
// 3. Só ao confirmar, o plano é aplicado — e conflitos (concluído vs
//    abandonado) nunca são decididos sozinhos: ficam para revisão manual.
// 4. Tudo fica no histórico de sincronizações, com origem registrada.

import { useState } from 'react'
import type { BacklogItem } from '../core/types'
import { canonicalKey } from '../core/identity'
import { applySyncPlan, loadSyncLog, planSync, saveSyncLog, type SyncPlanItem } from '../core/sync'

export default function SyncPanel({
  items,
  onItemsChange,
  onMessage,
}: {
  items: BacklogItem[]
  onItemsChange: (items: BacklogItem[]) => void
  onMessage: (m: string) => void
}) {
  const [plan, setPlan] = useState<SyncPlanItem[] | null>(null)
  const [log, setLog] = useState(() => loadSyncLog())

  function simulate() {
    const byKey = new Map<string, { title: string; mediaType: BacklogItem['mediaType']; year?: number; states: Array<{ provider: string; status: BacklogItem['status']; evidence: string }> }>()
    for (const i of items) {
      const key = canonicalKey(i.mediaType, i.title, i.year)
      const entry = byKey.get(key) ?? { title: i.title, mediaType: i.mediaType, year: i.year, states: [] }
      entry.states.push({ provider: i.provider, status: i.status, evidence: `registro em ${i.provider}` })
      byKey.set(key, entry)
    }
    const multi = [...byKey.values()].filter((e) => new Set(e.states.map((s) => s.provider)).size > 1)
    if (multi.length === 0) {
      setPlan([])
      onMessage('Nenhuma obra aparece em mais de um provedor no seu backlog — nada para sincronizar por enquanto.')
      return
    }
    setPlan(planSync(items, multi))
  }

  function apply() {
    if (!plan) return
    const result = applySyncPlan(items, plan, 'painel de sincronização')
    onItemsChange(result.items)
    const nextLog = [...result.log, ...log]
    setLog(nextLog)
    saveSyncLog(nextLog)
    setPlan(null)
    onMessage(
      `Sincronização aplicada: ${result.applied} atualizado(s), ${result.kept} mantido(s) como estavam e ${result.manual} conflito(s) para revisão manual.`,
    )
  }

  return (
    <section className="max-w-3xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Sincronização retroativa</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Quando a mesma obra está registrada em mais de um provedor com estados diferentes, o Muse resolve pelo estado
          mais avançado — sem nunca rebaixar um estado, e sem decidir sozinho entre concluído e abandonado.
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>Concluído + planejado → concluído vence.</li>
          <li>Em andamento + planejado → em andamento vence.</li>
          <li>Concluído + abandonado → revisão manual, nunca automática.</li>
          <li>Um registro numa plataforma não prova onde a obra foi consumida — a origem é registrada.</li>
        </ul>
      </div>

      <div>
        <button onClick={simulate} className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white dark:bg-white dark:text-slate-900">
          Simular sincronização
        </button>
        <p className="mt-1 text-xs text-slate-500">A simulação só calcula o plano — nada muda no seu backlog até você confirmar.</p>
      </div>

      {plan && plan.length > 0 && (
        <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          <h3 className="font-semibold">Plano de sincronização (simulação)</h3>
          <ul className="space-y-2 text-sm">
            {plan.map((p) => (
              <li key={p.workKey} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">
                <strong>{p.title}</strong> — {p.provider}
                <br />
                {p.fromStatus ?? '—'} → <strong>{p.toStatus}</strong> ·{' '}
                {p.action === 'manual' ? 'revisão manual' : p.action === 'apply' ? 'será aplicado' : 'manter como está'}
                <br />
                <span className="text-slate-500">{p.reason}</span>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button onClick={apply} className="rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white">
              Confirmar e aplicar
            </button>
            <button onClick={() => setPlan(null)} className="rounded-lg border border-slate-300 px-4 py-2 dark:border-slate-700">
              Descartar simulação
            </button>
          </div>
        </div>
      )}
      {plan && plan.length === 0 && <p className="text-sm text-slate-500">Nada para sincronizar — nenhuma obra em mais de um provedor.</p>}

      <div>
        <h3 className="font-semibold">Histórico de sincronizações</h3>
        {log.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhuma sincronização aplicada ainda.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {log.slice(0, 20).map((r) => (
              <li key={r.id} className="text-slate-600 dark:text-slate-300">
                {new Date(r.at).toLocaleString('pt-BR')} — {r.title} ({r.provider}): {r.fromStatus ?? '—'} → {r.toStatus ?? '—'} ·{' '}
                {r.action === 'manual' ? 'revisão manual' : r.action} · {r.reason}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
