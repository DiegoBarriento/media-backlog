import { useEffect, useMemo, useRef, useState } from 'react'
import type { BacklogItem, MediaStatus, MediaType, NormalizedMedia } from './core/types'
import {
  MEDIA_TYPES,
  MEDIA_TYPE_LABELS,
  PROGRESS_UNITS,
  STATUS_LABELS,
  STATUS_ORDER,
  itemKey,
  statusLabel,
} from './core/types'
import { allProviders } from './core/providers'
import { loadItems, loadSettings, saveItems, saveSettings, type Settings } from './core/storage'
import { download, parseImport, toCsv, toJson } from './core/io'
import { handleOAuthCallback } from './core/oauth'
import {
  loadConnections,
  loadImportHistory,
  loadTokens,
  saveConnections,
  saveImportHistory,
  saveTokens,
  tokenFromResponse,
} from './core/connections'
import { buildHistoryRecord, mergeCandidates, normalizeTitle, type ImportCandidate } from './core/importer'
import Integrations from './components/Integrations'
import ImportPreview from './components/ImportPreview'
import OwnLibraries from './components/OwnLibraries'
import SyncPanel from './components/SyncPanel'
import { identifyByName } from './core/identify'
import { parseBackloggdJson, parseImdbCsv, parseNetflixCsv } from './core/exports-import'

type Tab = 'backlog' | 'catalogo' | 'integracoes' | 'sincronizacao' | 'bibliotecas' | 'dados' | 'config'

const EMPTY_FORM = {
  title: '',
  mediaType: 'GAME' as MediaType,
  status: 'PLANNED' as MediaStatus,
  progressCurrent: 0,
  progressTotal: '' as string | number,
  progressUnit: '',
  personalRating: '' as string | number,
  notes: '',
}

export default function App() {
  const [items, setItems] = useState<BacklogItem[]>(() => loadItems())
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [tab, setTab] = useState<Tab>('backlog')
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState<MediaType | 'ALL'>('ALL')
  const [filterStatus, setFilterStatus] = useState<MediaStatus | 'ALL'>('ALL')
  const [form, setForm] = useState(EMPTY_FORM)
  const [editing, setEditing] = useState<BacklogItem | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [catalogQuery, setCatalogQuery] = useState('')
  const [catalogType, setCatalogType] = useState<MediaType | 'ALL'>('ALL')
  const [catalogResults, setCatalogResults] = useState<NormalizedMedia[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [filePreview, setFilePreview] = useState<{ candidates: ImportCandidate[]; filename: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const callbackHandled = useRef(false)

  useEffect(() => saveItems(items), [items])
  useEffect(() => saveSettings(settings), [settings])

  // Callback OAuth (MAL / MangaDex / Google / TMDB): ao voltar do
  // provedor, a URL traz ?code=... ou ?request_token=... — concluir a
  // conexão uma única vez e limpar a URL.
  useEffect(() => {
    if (callbackHandled.current) return
    callbackHandled.current = true
    const search = window.location.search
    if (!search) return
    void handleOAuthCallback(search, {
      malClientId: settings.malClientId,
      tmdbKey: settings.tmdbKey,
      mangaDexClientId: settings.mangaDexClientId,
      googleClientId: settings.googleClientId,
      workerUrl: settings.workerUrl,
    }).then((result) => {
      if (!result) return
      window.history.replaceState({}, '', window.location.pathname)
      if (result.ok && result.token) {
        const providerId = result.provider === 'googlebooks' ? 'googlebooks' : result.provider
        const connections = loadConnections()
        const tokens = loadTokens()
        saveConnections([
          ...connections.filter((c) => c.providerId !== providerId),
          {
            providerId,
            accountLabel: result.token.accountLabel,
            connectedAt: new Date().toISOString(),
            expiresAt: result.token.expires_in ? new Date(Date.now() + result.token.expires_in * 1000).toISOString() : undefined,
          },
        ])
        saveTokens({ ...tokens, [providerId]: tokenFromResponse(result.token) })
        setTab('integracoes')
      }
      setMessage(result.message)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const dark =
      settings.theme === 'dark' ||
      (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    root.classList.toggle('dark', dark)
  }, [settings.theme])

  const providers = useMemo(
    () => allProviders({ tmdbKey: settings.tmdbKey, malClientId: settings.malClientId }),
    [settings.tmdbKey, settings.malClientId],
  )

  const counts = useMemo(() => {
    const c: Record<string, number> = { total: items.length }
    for (const s of STATUS_ORDER) c[s] = items.filter((i) => i.status === s).length
    return c
  }, [items])

  const filtered = useMemo(
    () =>
      items.filter(
        (i) =>
          (filterType === 'ALL' || i.mediaType === filterType) &&
          (filterStatus === 'ALL' || i.status === filterStatus) &&
          (search.trim() === '' || i.title.toLowerCase().includes(search.trim().toLowerCase())),
      ),
    [items, filterType, filterStatus, search],
  )

  function upsert(item: BacklogItem) {
    setItems((prev) => {
      const key = itemKey(item)
      if (prev.some((p) => itemKey(p) === key && p.id !== item.id)) {
        setMessage(`"${item.title}" já está no backlog — registro duplicado não foi adicionado.`)
        return prev
      }
      const exists = prev.some((p) => p.id === item.id)
      return exists ? prev.map((p) => (p.id === item.id ? item : p)) : [item, ...prev]
    })
  }

  function addManual(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) return
    const now = new Date().toISOString()
    const units = PROGRESS_UNITS[form.mediaType]
    upsert({
      id: crypto.randomUUID(),
      provider: 'manual',
      externalId: null,
      mediaType: form.mediaType,
      title: form.title.trim(),
      status: form.status,
      progressCurrent: Number(form.progressCurrent) || 0,
      progressTotal: form.progressTotal === '' ? undefined : Number(form.progressTotal),
      progressUnit: form.progressUnit || units[0]?.unit,
      personalRating: form.personalRating === '' ? undefined : Number(form.personalRating),
      notes: form.notes.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    })
    setForm(EMPTY_FORM)
    setMessage('Adicionado ao backlog.')
  }

  function addFromCatalog(m: NormalizedMedia) {
    const now = new Date().toISOString()
    upsert({
      id: crypto.randomUUID(),
      provider: m.provider,
      externalId: m.externalId,
      mediaType: m.mediaType,
      title: m.title,
      coverUrl: m.coverUrl,
      externalUrl: m.externalUrl,
      synopsis: m.synopsis,
      creators: m.creators,
      year: m.year,
      status: 'PLANNED',
      progressCurrent: 0,
      progressTotal: m.progressTotal,
      progressUnit: m.progressUnit,
      createdAt: now,
      updatedAt: now,
    })
    setMessage(`"${m.title}" adicionado ao backlog como planejado.`)
  }

  async function searchCatalog(e: React.FormEvent) {
    e.preventDefault()
    const q = catalogQuery.trim()
    if (!q) return
    setCatalogLoading(true)
    setCatalogError(null)
    setCatalogResults([])
    const usable = providers.filter(
      (p) =>
        p.capabilities.search &&
        (catalogType === 'ALL' || p.supportedTypes.includes(catalogType)) &&
        (!p.capabilities.needsKey ||
          (p.id === 'tmdb' && settings.tmdbKey) ||
          (p.id === 'myanimelist' && settings.malClientId)),
    )
    if (usable.length === 0) {
      setCatalogError(
        'Nenhum provedor disponível para esse tipo sem chave. Use o cadastro manual ou configure TMDB / MyAnimeList em Configurações.',
      )
      setCatalogLoading(false)
      return
    }
    // Identificação por nome (Plano de Mídias v2.0, §6): agrupa os
    // resultados por obra e avisa quando há ambiguidade — nunca registra
    // sozinho uma obra que pode ser outra.
    const identified = await identifyByName(q, usable)
    const ok = identified.groups.flatMap((g) => g.items)
    const failed = identified.failedProviders
    setCatalogResults(ok.slice(0, 30))
    if (ok.length === 0) {
      setCatalogError(
        `Nenhum resultado${failed.length ? ` — falha em: ${failed.join(', ')}` : ''}. Tente outro termo ou cadastre manualmente.`,
      )
    } else if (identified.needsConfirmation) {
      setMessage(
        `Encontrei ${identified.groups.length} obra(s) parecida(s) com "${q}" — confira qual é a certa antes de adicionar.${failed.length ? ` Não verificado em: ${failed.join(', ')}.` : ''}`,
      )
    } else if (failed.length) {
      setMessage(`Alguns provedores falharam (${failed.join(', ')}), mas há ${ok.length} resultado(s) dos demais.`)
    }
    setCatalogLoading(false)
  }

  /** Aplica uma importação já revisada na prévia: mescla, salva o
   *  histórico e avisa o resultado. */
  function applyImport(candidates: ImportCandidate[], providerId: string, providerLabel: string) {
    const result = mergeCandidates(candidates, items)
    setItems(result.items)
    const history = loadImportHistory()
    saveImportHistory([
      buildHistoryRecord({ provider: providerId, providerLabel, total: candidates.length, result }),
      ...history,
    ])
    setMessage(
      `${providerLabel}: ${result.added} importado(s), ${result.updated} atualizado(s) (só campos vazios) e ${result.skippedDuplicates} duplicado(s) mantido(s) como estavam.`,
    )
  }

  function onImportFile(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const text = String(reader.result ?? '')
        const lower = file.name.toLowerCase()
        // Importadores Nível B (Plano de Mídias v2.0, §2): exportações
        // oficiais — Netflix, IMDb e Backloggd.
        let imported: ReturnType<typeof parseImport>
        if (lower.includes('viewingactivity')) {
          imported = parseNetflixCsv(text).map((c) => ({
            id: crypto.randomUUID(), provider: c.provider, externalId: c.externalId, mediaType: c.mediaType,
            title: c.title, status: c.status, progressCurrent: c.progressCurrent ?? 0, progressTotal: c.progressTotal,
            progressUnit: c.progressUnit, personalRating: c.personalRating, notes: c.notes, coverUrl: c.coverUrl,
            externalUrl: c.externalUrl, creators: c.creators, year: c.year, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          }))
        } else if (lower.includes('watchlist') || lower.includes('imdb')) {
          imported = parseImdbCsv(text).map((c) => ({
            id: crypto.randomUUID(), provider: c.provider, externalId: c.externalId, mediaType: c.mediaType,
            title: c.title, status: c.status, progressCurrent: c.progressCurrent ?? 0, progressTotal: c.progressTotal,
            progressUnit: c.progressUnit, personalRating: c.personalRating, notes: c.notes, coverUrl: c.coverUrl,
            externalUrl: c.externalUrl, creators: c.creators, year: c.year, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          }))
        } else if (lower.endsWith('.json')) {
          try {
            imported = parseImport(text, file.name)
            if (imported.length === 0) throw new Error('vazio')
          } catch {
            imported = parseBackloggdJson(text).map((c) => ({
              id: crypto.randomUUID(), provider: c.provider, externalId: c.externalId, mediaType: c.mediaType,
              title: c.title, status: c.status, progressCurrent: c.progressCurrent ?? 0, progressTotal: c.progressTotal,
              progressUnit: c.progressUnit, personalRating: c.personalRating, notes: c.notes, coverUrl: c.coverUrl,
              externalUrl: c.externalUrl, creators: c.creators, year: c.year, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
            }))
          }
        } else {
          imported = parseImport(text, file.name)
        }
        const candidates: ImportCandidate[] = imported.map((i) => ({
          provider: i.provider,
          externalId: i.externalId ?? `file:${normalizeTitle(i.title)}`,
          mediaType: i.mediaType,
          title: i.title,
          creators: i.creators,
          year: i.year,
          coverUrl: i.coverUrl,
          externalUrl: i.externalUrl,
          synopsis: i.synopsis,
          status: i.status,
          progressCurrent: i.progressCurrent,
          progressTotal: i.progressTotal,
          progressUnit: i.progressUnit,
          personalRating: i.personalRating,
          notes: i.notes,
        }))
        if (candidates.length === 0) {
          setMessage('Nenhum item válido encontrado no arquivo.')
          return
        }
        setFilePreview({ candidates, filename: file.name })
      } catch (err) {
        setMessage(`Falha ao importar: ${err instanceof Error ? err.message : 'arquivo inválido'}`)
      }
    }
    reader.readAsText(file)
  }

  const tabBtn = (t: Tab, label: string) => (
    <button
      key={t}
      onClick={() => setTab(t)}
      className={`rounded-full px-4 py-2 text-sm font-medium ${
        tab === t
          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
      }`}
    >
      {label}
    </button>
  )

  return (
    <div className="min-h-screen bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div>
            <h1 className="text-2xl font-bold">Media Backlog</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Jogos, livros, filmes, séries, animes, mangás, webtoons e webnovels — em um só lugar.
            </p>
          </div>
          <div className="flex gap-2">
            {tabBtn('backlog', 'Meu backlog')}
            {tabBtn('catalogo', 'Buscar obras')}
            {tabBtn('integracoes', 'Integrações')}
            {tabBtn('sincronizacao', 'Sincronização')}
            {tabBtn('bibliotecas', 'Bibliotecas próprias')}
            {tabBtn('dados', 'Importar / Exportar')}
            {tabBtn('config', 'Configurações')}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {message && (
          <div className="mb-4 flex items-start justify-between gap-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" role="status">
            <span>{message}</span>
            <button onClick={() => setMessage(null)} aria-label="Fechar aviso" className="font-bold">×</button>
          </div>
        )}

        {tab === 'backlog' && (
          <section>
            <div className="mb-4 flex flex-wrap gap-2" aria-label="Resumo por status">
              {STATUS_ORDER.map((s) => (
                <button
                  key={s}
                  onClick={() => setFilterStatus(filterStatus === s ? 'ALL' : s)}
                  className={`rounded-full border px-3 py-1 text-sm ${
                    filterStatus === s
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {STATUS_LABELS[s].OTHER}: {counts[s] ?? 0}
                </button>
              ))}
              <span className="rounded-full bg-slate-100 px-3 py-1 text-sm dark:bg-slate-800">Total: {counts.total}</span>
            </div>

            <form onSubmit={addManual} className="mb-6 grid gap-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800 md:grid-cols-2">
              <h2 className="text-lg font-semibold md:col-span-2">Adicionar manualmente</h2>
              <label className="flex flex-col gap-1 text-sm">
                Título
                <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ex.: The Witcher 3, Duna, Frieren…" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Tipo de mídia
                <select value={form.mediaType} onChange={(e) => setForm({ ...form, mediaType: e.target.value as MediaType, progressUnit: '' })} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
                  {MEDIA_TYPES.map((t) => (
                    <option key={t} value={t}>{MEDIA_TYPE_LABELS[t]}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Status
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as MediaStatus })} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
                  {STATUS_ORDER.map((s) => (
                    <option key={s} value={s}>{statusLabel(s, form.mediaType)}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Progresso atual ({PROGRESS_UNITS[form.mediaType][0]?.unit})
                <input type="number" min={0} value={form.progressCurrent} onChange={(e) => setForm({ ...form, progressCurrent: Number(e.target.value) })} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Total ({PROGRESS_UNITS[form.mediaType][0]?.unit})
                <input type="number" min={0} value={form.progressTotal} onChange={(e) => setForm({ ...form, progressTotal: e.target.value })} placeholder="Opcional" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Avaliação pessoal (0–5)
                <input type="number" min={0} max={5} step={0.5} value={form.personalRating} onChange={(e) => setForm({ ...form, personalRating: e.target.value })} placeholder="Opcional" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              </label>
              <label className="flex flex-col gap-1 text-sm md:col-span-2">
                Anotações
                <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              </label>
              <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white md:col-span-2 dark:bg-white dark:text-slate-900">
                Adicionar ao backlog
              </button>
            </form>

            <div className="mb-4 flex flex-wrap gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por título…"
                aria-label="Buscar por título"
                className="min-w-52 flex-1 rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"
              />
              <select value={filterType} onChange={(e) => setFilterType(e.target.value as MediaType | 'ALL')} aria-label="Filtrar por tipo" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
                <option value="ALL">Todos os tipos</option>
                {MEDIA_TYPES.map((t) => (
                  <option key={t} value={t}>{MEDIA_TYPE_LABELS[t]}</option>
                ))}
              </select>
              <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as MediaStatus | 'ALL')} aria-label="Filtrar por status" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
                <option value="ALL">Todos os status</option>
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>{STATUS_LABELS[s].OTHER}</option>
                ))}
              </select>
            </div>

            {filtered.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500 dark:border-slate-700">
                Nenhum item aqui ainda. Adicione manualmente ou busque uma obra na aba “Buscar obras”.
              </p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {filtered.map((item) => (
                  <li key={item.id} className="flex gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    {item.coverUrl ? (
                      <img src={item.coverUrl} alt={`Capa de ${item.title}`} className="h-28 w-20 shrink-0 rounded object-cover" loading="lazy" />
                    ) : (
                      <div className="flex h-28 w-20 shrink-0 items-center justify-center rounded bg-slate-100 text-2xl dark:bg-slate-800" aria-hidden>📚</div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate font-semibold">{item.title}</h3>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        {MEDIA_TYPE_LABELS[item.mediaType]} · {statusLabel(item.status, item.mediaType)}
                        {item.year ? ` · ${item.year}` : ''} · {item.provider}
                      </p>
                      <p className="text-sm">
                        Progresso: {item.progressCurrent}
                        {item.progressTotal ? ` / ${item.progressTotal}` : ''} {item.progressUnit ?? ''}
                        {item.personalRating !== undefined ? ` · ★ ${item.personalRating}/5` : ''}
                      </p>
                      {item.notes && <p className="truncate text-sm text-slate-600 dark:text-slate-300">{item.notes}</p>}
                      <div className="mt-2 flex flex-wrap gap-2">
                        <select
                          value={item.status}
                          onChange={(e) => upsert({ ...item, status: e.target.value as MediaStatus, updatedAt: new Date().toISOString() })}
                          aria-label={`Status de ${item.title}`}
                          className="rounded border border-slate-300 bg-transparent px-2 py-1 text-sm dark:border-slate-700"
                        >
                          {STATUS_ORDER.map((s) => (
                            <option key={s} value={s}>{statusLabel(s, item.mediaType)}</option>
                          ))}
                        </select>
                        <button onClick={() => setEditing(item)} className="rounded border border-slate-300 px-2 py-1 text-sm dark:border-slate-700">Editar</button>
                        <button
                          onClick={() => {
                            setItems((prev) => prev.filter((p) => p.id !== item.id))
                            setMessage(`"${item.title}" removido.`)
                          }}
                          className="rounded border border-red-300 px-2 py-1 text-sm text-red-600 dark:border-red-800"
                        >
                          Remover
                        </button>
                        {item.externalUrl && (
                          <a href={item.externalUrl} target="_blank" rel="noreferrer" className="rounded px-2 py-1 text-sm text-sky-600 underline">Ver fonte</a>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {tab === 'catalogo' && (
          <section>
            <h2 className="mb-2 text-lg font-semibold">Buscar obras em catálogos externos</h2>
            <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
              Sem chave, funcionam: Open Library (livros), Google Books (livros) e MangaDex (mangás). TMDB e MyAnimeList precisam de chave gratuita — configure em Configurações. O IGDB só funciona via backend (Cloudflare Worker).
            </p>
            <form onSubmit={searchCatalog} className="mb-4 flex flex-wrap gap-2">
              <input
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Digite o título da obra…"
                aria-label="Buscar obra"
                className="min-w-52 flex-1 rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"
              />
              <select value={catalogType} onChange={(e) => setCatalogType(e.target.value as MediaType | 'ALL')} aria-label="Tipo de mídia" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
                <option value="ALL">Todos os tipos</option>
                {MEDIA_TYPES.map((t) => (
                  <option key={t} value={t}>{MEDIA_TYPE_LABELS[t]}</option>
                ))}
              </select>
              <button type="submit" disabled={catalogLoading} className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-slate-900">
                {catalogLoading ? 'Buscando…' : 'Buscar'}
              </button>
            </form>
            {catalogError && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">{catalogError}</p>}
            <ul className="grid gap-3 md:grid-cols-2">
              {catalogResults.map((m) => (
                <li key={`${m.provider}:${m.externalId}`} className="flex gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  {m.coverUrl ? (
                    <img src={m.coverUrl} alt={`Capa de ${m.title}`} className="h-28 w-20 shrink-0 rounded object-cover" loading="lazy" />
                  ) : (
                    <div className="flex h-28 w-20 shrink-0 items-center justify-center rounded bg-slate-100 text-2xl dark:bg-slate-800" aria-hidden>📚</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">{m.title}</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      {MEDIA_TYPE_LABELS[m.mediaType]} · {m.provider}
                      {m.year ? ` · ${m.year}` : ''}
                      {m.creators?.length ? ` · ${m.creators.join(', ')}` : ''}
                    </p>
                    {m.synopsis && <p className="line-clamp-3 text-sm text-slate-600 dark:text-slate-300">{m.synopsis}</p>}
                    <button onClick={() => addFromCatalog(m)} className="mt-2 rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white dark:bg-white dark:text-slate-900">
                      Adicionar ao backlog
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-6 rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-800">
              <h3 className="mb-2 font-semibold">Provedores e termos</h3>
              <ul className="list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-300">
                {providers.map((p) => (
                  <li key={p.id}>
                    <strong>{p.name}</strong> — {p.supportedTypes.map((t) => MEDIA_TYPE_LABELS[t]).join(', ')} ·{' '}
                    {p.capabilities.needsKey ? 'precisa de chave/configuração' : 'sem chave'} · {p.termsNote ?? ''}
                    {p.capabilities.keyHelp ? ` ${p.capabilities.keyHelp}` : ''}
                  </li>
                ))}
                <li><strong>AniList</strong> — não usado como tracker: os termos proíbem trackers concorrentes sem autorização expressa.</li>
                <li><strong>Crunchyroll / WEBTOON / IMDb</strong> — sem scraping e sem API comercial; use cadastro manual ou importação de CSV/JSON.</li>
                <li><strong>Goodreads</strong> — API descontinuada; importe sua biblioteca pelo CSV oficial (My Books → Import and export → Export Library).</li>
              </ul>
              <p className="mt-2 text-xs text-slate-500">Este produto usa a API do TMDB, mas não é endossado ou certificado pelo TMDB.</p>
            </div>
          </section>
        )}

        {tab === 'integracoes' && (
          <Integrations
            items={items}
            settings={settings}
            onSettingsChange={setSettings}
            onImport={applyImport}
            onImportFile={onImportFile}
            onMessage={setMessage}
          />
        )}

        {tab === 'sincronizacao' && (
          <SyncPanel items={items} onItemsChange={setItems} onMessage={setMessage} />
        )}

        {tab === 'bibliotecas' && <OwnLibraries onMessage={setMessage} />}

        {tab === 'dados' && (
          <section className="max-w-2xl space-y-4">
            <h2 className="text-lg font-semibold">Seus dados são seus</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Exporte regularmente em JSON ou CSV — principalmente se um dia usar o plano gratuito do Supabase, cujos projetos podem pausar após uma semana de inatividade e não têm backup automático.
            </p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => download('media-backlog.json', toJson(items), 'application/json')} className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white dark:bg-white dark:text-slate-900">Exportar JSON</button>
              <button onClick={() => download('media-backlog.csv', toCsv(items), 'text/csv')} className="rounded-lg border border-slate-300 px-4 py-2 font-medium dark:border-slate-700">Exportar CSV</button>
              <button onClick={() => fileRef.current?.click()} className="rounded-lg border border-slate-300 px-4 py-2 font-medium dark:border-slate-700">Importar JSON / CSV</button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) onImportFile(f)
                  e.target.value = ''
                }}
              />
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Importação aceita: o JSON exportado pelo app, o CSV exportado pelo app, o CSV oficial do Goodreads (Title, Author, My Rating, Exclusive Shelf), o <strong>ViewingActivity.csv da Netflix</strong> (histórico assistido), o <strong>CSV da Watchlist do IMDb</strong> e o <strong>JSON exportado do Backloggd</strong>. A importação abre uma prévia com detecção de duplicados antes de confirmar.
            </p>
          </section>
        )}

        {tab === 'config' && (
          <section className="max-w-2xl space-y-4">
            <h2 className="text-lg font-semibold">Configurações</h2>
            <label className="flex flex-col gap-1 text-sm">
              Tema
              <select value={settings.theme} onChange={(e) => setSettings({ ...settings, theme: e.target.value as Settings['theme'] })} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
                <option value="system">Sistema</option>
                <option value="light">Claro</option>
                <option value="dark">Escuro</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Chave da API do TMDB (opcional, gratuita)
              <input type="password" value={settings.tmdbKey} onChange={(e) => setSettings({ ...settings, tmdbKey: e.target.value.trim() })} placeholder="Cole sua chave v3 do TMDB" autoComplete="off" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              <span className="text-xs text-slate-500">Fica só no seu navegador (localStorage). Crie uma conta gratuita em themoviedb.org para gerar a chave.</span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Client ID do MyAnimeList (opcional)
              <input value={settings.malClientId} onChange={(e) => setSettings({ ...settings, malClientId: e.target.value.trim() })} placeholder="Client ID da sua aplicação MAL" autoComplete="off" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              <span className="text-xs text-slate-500">Crie uma aplicação em myanimelist.net/apiconfig. A conexão usa OAuth 2.0 com PKCE (aba Integrações).</span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Client ID do MangaDex (opcional — exige Worker)
              <input value={settings.mangaDexClientId} onChange={(e) => setSettings({ ...settings, mangaDexClientId: e.target.value.trim() })} placeholder="Client ID do cliente OAuth MangaDex" autoComplete="off" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              <span className="text-xs text-slate-500">A troca do código exige o Cloudflare Worker, porque o MangaDex pede client_secret.</span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Client ID do Google (opcional — exige Worker)
              <input value={settings.googleClientId} onChange={(e) => setSettings({ ...settings, googleClientId: e.target.value.trim() })} placeholder="Client ID OAuth do Google Cloud" autoComplete="off" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              <span className="text-xs text-slate-500">Para importar suas estantes do Google Books. A troca do código exige o Worker.</span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              SteamID64 (opcional)
              <input value={settings.steamId} onChange={(e) => setSettings({ ...settings, steamId: e.target.value.trim() })} placeholder="Ex.: 76561198000000000" autoComplete="off" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              <span className="text-xs text-slate-500">Descubra o seu em steamid.io. O perfil precisa estar público, ou use a chave abaixo / o Worker.</span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Chave da Steam Web API (opcional)
              <input type="password" value={settings.steamApiKey} onChange={(e) => setSettings({ ...settings, steamApiKey: e.target.value.trim() })} placeholder="Chave gratuita da Steam" autoComplete="off" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              <span className="text-xs text-slate-500">Crie em steamcommunity.com/dev/apikey. Fica só no seu navegador; prefira guardá-la no Worker.</span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              URL do Cloudflare Worker (opcional)
              <input value={settings.workerUrl} onChange={(e) => setSettings({ ...settings, workerUrl: e.target.value.trim() })} placeholder="https://media-backlog-oauth.seu-subdominio.workers.dev" autoComplete="off" className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              <span className="text-xs text-slate-500">Necessário para MangaDex, Google Books e Steam via chave guardada. Veja workers/oauth.ts e o README.</span>
            </label>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Sincronização na nuvem (Supabase) e backend (Cloudflare Workers) são opcionais e estão documentados no README. O app funciona totalmente no modo local, sem conta nenhuma.
            </p>
          </section>
        )}
      </main>

      {filePreview && (
        <ImportPreview
          title="Revisar antes de importar"
          providerLabel={`Arquivo ${filePreview.filename}`}
          candidates={filePreview.candidates}
          existing={items}
          onConfirm={(selected) => {
            applyImport(selected, 'file', `Arquivo ${filePreview.filename}`)
            setFilePreview(null)
          }}
          onCancel={() => setFilePreview(null)}
        />
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 md:items-center" role="dialog" aria-modal="true" aria-label={`Editar ${editing.title}`}>
          <form
            className="w-full max-w-lg space-y-3 rounded-xl bg-white p-5 dark:bg-slate-900"
            onSubmit={(e) => {
              e.preventDefault()
              upsert({ ...editing, updatedAt: new Date().toISOString() })
              setEditing(null)
              setMessage('Registro atualizado.')
            }}
          >
            <h2 className="text-lg font-semibold">Editar — {editing.title}</h2>
            <label className="flex flex-col gap-1 text-sm">
              Status
              <select value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as MediaStatus })} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>{statusLabel(s, editing.mediaType)}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm">
                Progresso atual
                <input type="number" min={0} value={editing.progressCurrent} onChange={(e) => setEditing({ ...editing, progressCurrent: Number(e.target.value) })} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Total
                <input type="number" min={0} value={editing.progressTotal ?? ''} onChange={(e) => setEditing({ ...editing, progressTotal: e.target.value === '' ? undefined : Number(e.target.value) })} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              Avaliação pessoal (0–5)
              <input type="number" min={0} max={5} step={0.5} value={editing.personalRating ?? ''} onChange={(e) => setEditing({ ...editing, personalRating: e.target.value === '' ? undefined : Number(e.target.value) })} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Anotações
              <textarea value={editing.notes ?? ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} rows={3} className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
            </label>
            <div className="flex gap-2">
              <button type="submit" className="flex-1 rounded-lg bg-slate-900 px-4 py-2 font-medium text-white dark:bg-white dark:text-slate-900">Salvar</button>
              <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 px-4 py-2 dark:border-slate-700">Cancelar</button>
            </div>
          </form>
        </div>
      )}

      <footer className="border-t border-slate-200 px-4 py-4 text-center text-xs text-slate-500 dark:border-slate-800">
        Media Backlog — seus dados ficam no seu navegador até você ativar a sincronização. Exporte em JSON/CSV regularmente.
      </footer>
    </div>
  )
}
