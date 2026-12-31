// Prévia de importação — o usuário vê, escolhe e só então confirma.
// Duplicados são marcados (exato = mesmo provedor+id; título = mesmo
// título+tipo) e nunca sobrescrevem nota, anotações ou progresso locais.

import { useMemo, useState } from 'react'
import type { BacklogItem, MediaStatus } from '../core/types'
import { MEDIA_TYPE_LABELS, STATUS_ORDER, statusLabel } from '../core/types'
import { detectDuplicates, type ImportCandidate } from '../core/importer'

interface Props {
  title: string
  providerLabel: string
  candidates: ImportCandidate[]
  existing: BacklogItem[]
  /** Status padrão aplicado aos itens da Steam (possuído ≠ no backlog). */
  allowStatusChoice?: boolean
  onConfirm: (selected: ImportCandidate[]) => void
  onCancel: () => void
}

export default function ImportPreview({ title, providerLabel, candidates, existing, allowStatusChoice = true, onConfirm, onCancel }: Props) {
  const duplicates = useMemo(() => detectDuplicates(candidates, existing), [candidates, existing])
  const [selected, setSelected] = useState<Set<number>>(
    () => new Set(candidates.map((_, i) => (duplicates.has(i) ? -1 : i)).filter((i) => i >= 0)),
  )
  const [statuses, setStatuses] = useState<Record<number, MediaStatus>>(() => {
    const out: Record<number, MediaStatus> = {}
    candidates.forEach((c, i) => {
      out[i] = c.status
    })
    return out
  })

  const selectedCount = selected.size
  const duplicateCount = duplicates.size
  const toggle = (i: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }
  const selectAll = () => setSelected(new Set(candidates.map((_, i) => i).filter((i) => !duplicates.has(i))))
  const selectNone = () => setSelected(new Set())

  function confirm() {
    const chosen = [...selected]
      .sort((a, b) => a - b)
      .map((i) => ({ ...candidates[i], status: statuses[i] ?? candidates[i].status }))
    onConfirm(chosen)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 md:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-5 dark:bg-slate-900">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {providerLabel} · {candidates.length} item(ns) encontrado(s) · {duplicateCount} duplicado(s) com o seu backlog · {selectedCount} selecionado(s).
          Duplicados já vêm desmarcados: confirmar não apaga sua nota, suas anotações nem seu progresso — só preenche campos vazios.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={selectAll} className="rounded border border-slate-300 px-3 py-1 text-sm dark:border-slate-700">Selecionar todos (exceto duplicados)</button>
          <button onClick={selectNone} className="rounded border border-slate-300 px-3 py-1 text-sm dark:border-slate-700">Desmarcar todos</button>
        </div>

        <ul className="mt-4 space-y-2">
          {candidates.map((c, i) => {
            const dup = duplicates.get(i)
            const checked = selected.has(i)
            return (
              <li key={`${c.provider}:${c.externalId}:${i}`} className={`flex items-start gap-3 rounded-lg border p-3 ${dup ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950' : 'border-slate-200 dark:border-slate-800'}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(i)}
                  aria-label={`Selecionar ${c.title}`}
                  className="mt-1 h-4 w-4 shrink-0"
                />
                {c.coverUrl ? (
                  <img src={c.coverUrl} alt="" className="h-16 w-12 shrink-0 rounded object-cover" loading="lazy" />
                ) : (
                  <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded bg-slate-100 text-lg dark:bg-slate-800" aria-hidden>📚</div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.title}</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {MEDIA_TYPE_LABELS[c.mediaType]} · {c.provider}
                    {c.year ? ` · ${c.year}` : ''}
                    {c.creators?.length ? ` · ${c.creators.join(', ')}` : ''}
                    {c.progressCurrent !== undefined && c.progressCurrent > 0 ? ` · progresso ${c.progressCurrent}${c.progressTotal ? `/${c.progressTotal}` : ''} ${c.progressUnit ?? ''}` : ''}
                    {c.personalRating !== undefined ? ` · ★ ${c.personalRating}/5` : ''}
                  </p>
                  {dup && (
                    <p className="mt-1 text-sm text-amber-800 dark:text-amber-200">
                      {dup.kind === 'exact' ? 'Já está no backlog (mesmo provedor).' : 'Título parecido já está no backlog.'} Se importar, seus dados locais serão mantidos.
                    </p>
                  )}
                  {allowStatusChoice && (
                    <label className="mt-2 flex items-center gap-2 text-sm">
                      Status ao importar
                      <select
                        value={statuses[i]}
                        onChange={(e) => setStatuses({ ...statuses, [i]: e.target.value as MediaStatus })}
                        className="rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-700"
                      >
                        {STATUS_ORDER.map((s) => (
                          <option key={s} value={s}>{statusLabel(s, c.mediaType)}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </li>
            )
          })}
        </ul>

        <div className="mt-4 flex gap-2">
          <button
            onClick={confirm}
            disabled={selectedCount === 0}
            className="flex-1 rounded-lg bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-slate-900"
          >
            Importar {selectedCount} selecionado(s)
          </button>
          <button onClick={onCancel} className="rounded-lg border border-slate-300 px-4 py-2 dark:border-slate-700">Cancelar</button>
        </div>
      </div>
    </div>
  )
}
