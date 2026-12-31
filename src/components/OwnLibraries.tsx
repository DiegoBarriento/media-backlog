// Bibliotecas próprias (Plano de Mídias v2.0, §5) — aba do app.
//
// WEBTOON, Tapas, NamiComi, KariKari, Fliptru, Comikey e Funktoon não
// têm API pública de biblioteca pessoal, então a biblioteca de cada um
// vive aqui, no Muse, com estados próprios. Os dados ficam no navegador
// (localStorage) até a sincronização na nuvem ser ativada.

import { useRef, useState } from 'react'
import type { MediaStatus, MediaType } from '../core/types'
import { MEDIA_TYPE_LABELS, STATUS_ORDER, statusLabel } from '../core/types'
import {
  OWN_LIBRARY_PLATFORMS,
  loadOwnLibrary,
  parseOwnLibraryJson,
  removeOwnLibraryItem,
  saveOwnLibrary,
  upsertOwnLibraryItem,
  type OwnLibraryItem,
} from '../core/own-libraries'

export default function OwnLibraries({ onMessage }: { onMessage: (m: string) => void }) {
  const [items, setItems] = useState<OwnLibraryItem[]>(() => loadOwnLibrary())
  const [platformId, setPlatformId] = useState(OWN_LIBRARY_PLATFORMS[0].id)
  const [title, setTitle] = useState('')
  const [mediaType, setMediaType] = useState<MediaType>('WEBTOON')
  const [status, setStatus] = useState<MediaStatus>('PLANNED')
  const importRef = useRef<HTMLInputElement>(null)

  function persist(next: OwnLibraryItem[]) {
    setItems(next)
    saveOwnLibrary(next)
  }

  function add(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    const next = upsertOwnLibraryItem(items, {
      platformId,
      mediaType,
      title: title.trim(),
      status,
      progressCurrent: 0,
      progressUnit: mediaType === 'WEBNOVEL' ? 'capítulos' : 'episódios',
    })
    if (next.length === items.length) {
      onMessage(`"${title.trim()}" já está na biblioteca desse aplicativo — duplicado não adicionado.`)
      return
    }
    persist(next)
    setTitle('')
    onMessage(`"${title.trim()}" adicionado à biblioteca própria.`)
  }

  function importFile(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const { rows, errors } = parseOwnLibraryJson(String(reader.result ?? ''))
        let next = items
        let added = 0
        for (const row of rows) {
          const before = next.length
          next = upsertOwnLibraryItem(next, row)
          if (next.length > before) added++
        }
        persist(next)
        onMessage(
          `Importação de bibliotecas próprias: ${added} obra(s) adicionada(s), ${rows.length - added} já existiam.${errors.length ? ` Ignoradas: ${errors.join('; ')}` : ''}`,
        )
      } catch (err) {
        onMessage(`Falha ao importar: ${err instanceof Error ? err.message : 'arquivo inválido'}`)
      }
    }
    reader.readAsText(file)
  }

  const platform = OWN_LIBRARY_PLATFORMS.find((p) => p.id === platformId) ?? OWN_LIBRARY_PLATFORMS[0]

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Bibliotecas próprias</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Esses 7 aplicativos não oferecem API pública de biblioteca pessoal — por isso cada lista vive aqui, no Muse,
          com estados que você altera diretamente. Se uma obra passar a existir no MangaDex ou em outra plataforma, o
          Muse oferece a sincronização pela identidade da obra.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button onClick={() => importRef.current?.click()} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium dark:border-slate-700">
            Importar JSON de biblioteca própria
          </button>
          <input
            ref={importRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) importFile(f)
              e.target.value = ''
            }}
          />
          <span className="self-center text-xs text-slate-500">
            Para migrar da Tapas: o Muse gera o JSON com suas séries e você importa aqui.
          </span>
        </div>
      </div>

      <form onSubmit={add} className="grid gap-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800 md:grid-cols-2">
        <h3 className="font-semibold md:col-span-2">Adicionar obra a uma biblioteca própria</h3>
        <label className="flex flex-col gap-1 text-sm">
          Aplicativo
          <select
            value={platformId}
            onChange={(e) => {
              setPlatformId(e.target.value)
              const p = OWN_LIBRARY_PLATFORMS.find((x) => x.id === e.target.value)
              if (p) setMediaType(p.supportedTypes[0])
            }}
            className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"
          >
            {OWN_LIBRARY_PLATFORMS.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Título
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex.: Lore Olympus"
            className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Tipo
          <select value={mediaType} onChange={(e) => setMediaType(e.target.value as MediaType)} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
            {platform.supportedTypes.map((t) => (
              <option key={t} value={t}>{MEDIA_TYPE_LABELS[t]}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value as MediaStatus)} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>{statusLabel(s, mediaType)}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white md:col-span-2 dark:bg-white dark:text-slate-900">
          Adicionar à biblioteca própria
        </button>
      </form>

      {OWN_LIBRARY_PLATFORMS.map((p) => {
        const list = items.filter((i) => i.platformId === p.id)
        return (
          <div key={p.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold">
                {p.name} <span className="text-sm font-normal text-slate-500">· {list.length} obra(s)</span>
              </h3>
              <a href={p.url} target="_blank" rel="noreferrer" className="text-sm text-sky-600 underline">{p.url.replace('https://', '')}</a>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{p.note}</p>
            {list.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Nenhuma obra registrada aqui ainda.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {list.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{i.title}</span>
                    <span className="text-slate-500">
                      {MEDIA_TYPE_LABELS[i.mediaType]} · {i.progressCurrent}
                      {i.progressTotal ? ` / ${i.progressTotal}` : ''} {i.progressUnit ?? ''}
                    </span>
                    <select
                      value={i.status}
                      onChange={(e) => persist(upsertOwnLibraryItem(items, { ...i, status: e.target.value as MediaStatus }))}
                      aria-label={`Status de ${i.title}`}
                      className="rounded border border-slate-300 bg-transparent px-2 py-1 text-sm dark:border-slate-700"
                    >
                      {STATUS_ORDER.map((s) => (
                        <option key={s} value={s}>{statusLabel(s, i.mediaType)}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => persist(removeOwnLibraryItem(items, i.id))}
                      className="rounded border border-red-300 px-2 py-1 text-sm text-red-600 dark:border-red-800"
                    >
                      Remover
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </section>
  )
}
