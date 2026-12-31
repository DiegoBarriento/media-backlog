// Tela de Integrações (Fase 5) — conectar contas externas, importar
// listas com prévia e ver o histórico de importações.
//
// O que cada botão faz de verdade:
// - MyAnimeList: OAuth 2.0 com PKCE, troca de código no navegador
//   (a API do MAL não exige segredo). Depois, importa anime/mangá.
// - MangaDex / Google Books: OAuth com PKCE, mas a troca do código
//   exige client_secret → só via Cloudflare Worker (workers/oauth.ts).
//   Sem Worker configurado, o botão explica o passo que falta.
// - TMDB: request_token + aprovação no site + sessão (só a chave de API).
// - Steam: sem OAuth — SteamID + chave da Web API (ou Worker).
// Tokens ficam em localStorage no modo local (aviso visível na tela);
// em produção devem ficar criptografados no backend.

import { useRef, useState } from 'react'
import type { BacklogItem } from '../core/types'
import { MEDIA_TYPE_LABELS } from '../core/types'
import type { Settings } from '../core/storage'
import {
  INTEGRATIONS,
  isTokenExpired,
  loadConnections,
  loadImportHistory,
  loadTokens,
  saveConnections,
  saveTokens,
  tokenFromResponse,
  type ImportHistoryRecord,
  type ProviderConnection,
  type StoredToken,
} from '../core/connections'
import {
  generatePkce,
  googleAuthorizeUrl,
  malAuthorizeUrl,
  mangaDexAuthorizeUrl,
  redirectUri,
  refreshMalToken,
  savePendingAuth,
  tmdbApproveUrl,
  tmdbRequestToken,
} from '../core/oauth'
import {
  fetchGoogleBooksShelves,
  fetchMalList,
  fetchMangaDexFollows,
  fetchSteamOwned,
  fetchTmdbLists,
  sampleCandidates,
  type ImportCandidate,
} from '../core/importer'
import ImportPreview from './ImportPreview'

interface Props {
  items: BacklogItem[]
  settings: Settings
  onSettingsChange: (s: Settings) => void
  onImport: (candidates: ImportCandidate[], providerId: string, providerLabel: string) => void
  onImportFile: (file: File) => void
  onMessage: (msg: string) => void
}

interface PreviewState {
  title: string
  providerId: string
  providerLabel: string
  candidates: ImportCandidate[]
}

export default function Integrations({ items, settings, onSettingsChange, onImport, onImportFile, onMessage }: Props) {
  const [connections, setConnections] = useState<ProviderConnection[]>(() => loadConnections())
  const [tokens, setTokens] = useState<Record<string, StoredToken>>(() => loadTokens())
  const [history] = useState<ImportHistoryRecord[]>(() => loadImportHistory())
  const [busy, setBusy] = useState<string | null>(null)
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const connectedIds = new Set(connections.map((c) => c.providerId))

  function persistConnection(providerId: string, connection: ProviderConnection, token: StoredToken) {
    const nextConnections = [...connections.filter((c) => c.providerId !== providerId), connection]
    const nextTokens = { ...tokens, [providerId]: token }
    setConnections(nextConnections)
    setTokens(nextTokens)
    saveConnections(nextConnections)
    saveTokens(nextTokens)
  }

  function disconnect(providerId: string) {
    const nextConnections = connections.filter((c) => c.providerId !== providerId)
    const nextTokens = { ...tokens }
    delete nextTokens[providerId]
    setConnections(nextConnections)
    setTokens(nextTokens)
    saveConnections(nextConnections)
    saveTokens(nextTokens)
    onMessage(`${providerId} desconectado. Os itens já importados continuam no seu backlog.`)
  }

  function credentialValue(credential: string): string {
    switch (credential) {
      case 'malClientId':
        return settings.malClientId
      case 'tmdbKey':
        return settings.tmdbKey
      case 'mangaDexClientId':
        return settings.mangaDexClientId
      case 'googleClientId':
        return settings.googleClientId
      case 'steamKey':
        return settings.steamApiKey
      default:
        return 'ok'
    }
  }

  async function connect(providerId: string) {
    setLocalError(null)
    if (providerId === 'steam') {
      onMessage('Steam não usa OAuth: preencha seu SteamID (e a chave, se o perfil não for público) em Configurações e use "Buscar jogos".')
      return
    }
    const info = INTEGRATIONS.find((i) => i.id === providerId)
    if (!info) return
    const credential = credentialValue(info.credential)
    if (!credential) {
      setLocalError(`Falta a credencial de ${info.name}. Preencha em Configurações (veja os passos abaixo) e tente novamente.`)
      return
    }
    if ((providerId === 'mangadex' || providerId === 'googlebooks') && !settings.workerUrl) {
      setLocalError(
        `${info.name}: a troca do código de autorização exige o Cloudflare Worker, porque o client_secret não pode ir para o navegador. Configure o Worker (workers/oauth.ts + wrangler secret) e preencha a URL dele em Configurações. Sem isso, o código autorizado expiraria em minutos sem ser usado.`,
      )
      return
    }
    setBusy(providerId)
    try {
      if (providerId === 'tmdb') {
        const requestToken = await tmdbRequestToken(settings.tmdbKey)
        savePendingAuth({ provider: 'tmdb', state: 'tmdb', requestToken, createdAt: Date.now() })
        window.location.href = tmdbApproveUrl(requestToken, redirectUri())
        return
      }
      const pkce = await generatePkce()
      const state = crypto.randomUUID()
      savePendingAuth({ provider: providerId, state, codeVerifier: pkce.verifier, createdAt: Date.now() })
      // MAL só aceita PKCE "plain" (challenge == verifier); MangaDex/Google usam S256.
      const opts = { clientId: credential, redirectUri: redirectUri(), state, codeChallenge: providerId === 'myanimelist' ? pkce.verifier : pkce.challenge }
      if (providerId === 'myanimelist') window.location.href = malAuthorizeUrl(opts)
      else if (providerId === 'mangadex') window.location.href = mangaDexAuthorizeUrl(opts)
      else if (providerId === 'googlebooks') window.location.href = googleAuthorizeUrl(opts)
    } catch (err) {
      setLocalError(`Falha ao iniciar a conexão: ${err instanceof Error ? err.message : 'erro desconhecido'}`)
    } finally {
      setBusy(null)
    }
  }

  async function ensureMalToken(): Promise<string> {
    const token = tokens.myanimelist
    if (!token) throw new Error('MyAnimeList não conectado.')
    if (!isTokenExpired(token)) return token.accessToken
    if (!token.refreshToken) throw new Error('Token do MAL expirou e não há refresh token. Conecte novamente.')
    const refreshed = await refreshMalToken({ clientId: settings.malClientId, refreshToken: token.refreshToken })
    const stored = tokenFromResponse(refreshed)
    persistConnection('myanimelist', connections.find((c) => c.providerId === 'myanimelist') ?? { providerId: 'myanimelist', connectedAt: new Date().toISOString() }, stored)
    return stored.accessToken
  }

  async function importFrom(providerId: string) {
    setLocalError(null)
    setBusy(providerId)
    try {
      let candidates: ImportCandidate[] = []
      let label = ''
      if (providerId === 'myanimelist') {
        const accessToken = await ensureMalToken()
        const anime = await fetchMalList(accessToken, 'anime')
        const manga = await fetchMalList(accessToken, 'manga')
        candidates = [...anime, ...manga]
        label = 'MyAnimeList — sua lista'
      } else if (providerId === 'mangadex') {
        const token = tokens.mangadex
        if (!token) throw new Error('MangaDex não conectado.')
        candidates = await fetchMangaDexFollows(token.accessToken)
        label = 'MangaDex — mangás seguidos'
      } else if (providerId === 'tmdb') {
        const token = tokens.tmdb
        if (!token?.sessionId || token.accountId === undefined) throw new Error('TMDB não conectado.')
        candidates = await fetchTmdbLists({ apiKey: settings.tmdbKey, sessionId: token.sessionId, accountId: token.accountId })
        label = 'TMDB — favoritos, watchlist e avaliados'
      } else if (providerId === 'googlebooks') {
        const token = tokens.googlebooks
        if (!token) throw new Error('Google Books não conectado.')
        candidates = await fetchGoogleBooksShelves(token.accessToken)
        label = 'Google Books — suas estantes'
      } else if (providerId === 'steam') {
        if (!settings.steamId.trim()) throw new Error('Preencha seu SteamID64 em Configurações (descubra em steamid.io).')
        candidates = await fetchSteamOwned({ steamId: settings.steamId.trim(), steamApiKey: settings.steamApiKey || undefined, workerUrl: settings.workerUrl || undefined })
        label = 'Steam — jogos possuídos'
      }
      if (candidates.length === 0) {
        onMessage('Nenhum item encontrado nessa lista. Verifique se a lista no provedor não está vazia ou privada.')
        return
      }
      setPreview({ title: 'Revisar antes de importar', providerId, providerLabel: label, candidates })
    } catch (err) {
      setLocalError(`Falha ao buscar a lista: ${err instanceof Error ? err.message : 'erro desconhecido'}`)
    } finally {
      setBusy(null)
    }
  }

  function confirmPreview(selected: ImportCandidate[]) {
    if (!preview) return
    onImport(selected, preview.providerId, preview.providerLabel)
    setPreview(null)
  }

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Integrações</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Conecte suas contas para importar listas que você já tem. A importação sempre mostra uma prévia: você escolhe o que entra e duplicados nunca apagam seus dados locais.
        </p>
        <div className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <strong>Onde ficam seus tokens:</strong> no modo local, os tokens OAuth ficam no localStorage do seu navegador, sem criptografia. Não compartilhe exportações do navegador nem use em computador compartilhado. Em produção, os tokens devem ficar criptografados no backend (Supabase/Worker) — os tokens nunca aparecem na tela.
        </div>
        {localError && <p className="mt-3 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">{localError}</p>}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {INTEGRATIONS.map((info) => {
          const connected = connectedIds.has(info.id)
          const conn = connections.find((c) => c.providerId === info.id)
          const credentialMissing = !credentialValue(info.credential)
          return (
            <article key={info.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{info.name}</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {info.supportedTypes.map((t) => MEDIA_TYPE_LABELS[t]).join(', ')} · gratuito
                  </p>
                </div>
                <span className={`rounded-full px-2 py-1 text-xs font-medium ${connected ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                  {connected ? 'Conectado' : 'Não conectado'}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{info.capabilities}</p>
              {connected && conn?.accountLabel && <p className="mt-1 text-sm text-slate-500">{conn.accountLabel} · desde {new Date(conn.connectedAt).toLocaleDateString('pt-BR')}</p>}
              {connected && conn && !conn.accountLabel && <p className="mt-1 text-sm text-slate-500">Conectado em {new Date(conn.connectedAt).toLocaleDateString('pt-BR')}</p>}
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-sky-600">Como conectar (grátis)</summary>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-slate-600 dark:text-slate-300">
                  {info.setupSteps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                <p className="mt-1">
                  <a href={info.docsUrl} target="_blank" rel="noreferrer" className="text-sky-600 underline">Abrir a página oficial</a>
                </p>
              </details>
              <div className="mt-3 flex flex-wrap gap-2">
                {connected ? (
                  <>
                    <button
                      onClick={() => importFrom(info.id)}
                      disabled={busy === info.id}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-slate-900"
                    >
                      {busy === info.id ? 'Buscando…' : 'Importar lista'}
                    </button>
                    <button onClick={() => disconnect(info.id)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700">Desconectar</button>
                  </>
                ) : info.id === 'steam' ? (
                  <button
                    onClick={() => importFrom('steam')}
                    disabled={busy === 'steam'}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-slate-900"
                  >
                    {busy === 'steam' ? 'Buscando…' : 'Buscar jogos'}
                  </button>
                ) : (
                  <button
                    onClick={() => connect(info.id)}
                    disabled={busy === info.id}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-slate-900"
                  >
                    {busy === info.id ? 'Abrindo…' : 'Conectar'}
                  </button>
                )}
                {credentialMissing && !connected && info.id !== 'steam' && (
                  <span className="self-center text-xs text-amber-700 dark:text-amber-300">Falta a credencial — preencha em Configurações.</span>
                )}
              </div>
            </article>
          )
        })}
      </div>

      <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <h3 className="font-semibold">Importar de arquivo</h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          JSON ou CSV exportado pelo app e CSV oficial do Goodreads (My Books → Tools → Import and export → Export Library). A importação também passa pela prévia, com detecção de duplicados.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => fileRef.current?.click()} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium dark:border-slate-700">Escolher arquivo JSON / CSV</button>
          <button
            onClick={() => setPreview({ title: 'Revisar antes de importar', providerId: 'demo', providerLabel: 'Dados de exemplo (demonstração — nenhum provedor foi consultado)', candidates: sampleCandidates() })}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium dark:border-slate-700"
          >
            Testar com dados de exemplo
          </button>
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
      </div>

      <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <h3 className="font-semibold">Histórico de importações</h3>
        {history.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Nenhuma importação registrada ainda. O histórico fica no seu navegador.</p>
        ) : (
          <ul className="mt-2 space-y-2 text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-900">
                <span>
                  <strong>{h.providerLabel}</strong> · {new Date(h.importedAt).toLocaleString('pt-BR')}
                  {h.note ? ` · ${h.note}` : ''}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {h.total} encontrado(s) · {h.imported} importado(s) · {h.updated} atualizado(s) · {h.skippedDuplicates} duplicado(s)
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-800">
        <h3 className="font-semibold">O que não é possível (por decisão de termos)</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-300">
          <li><strong>AniList:</strong> os termos proíbem usar a API em trackers concorrentes sem autorização expressa — não implementamos.</li>
          <li><strong>Crunchyroll / WEBTOON:</strong> sem API pública; os termos restringem coleta automatizada. Use cadastro manual ou importação de arquivo.</li>
          <li><strong>Backloggd:</strong> sem API pública documentada; aceitamos apenas importação de JSON/CSV exportado por você.</li>
          <li><strong>IMDb:</strong> API comercial via AWS; o TMDB cobre filmes e séries no app.</li>
        </ul>
        <p className="mt-2">
          <label className="flex flex-col gap-1">
            URL do Cloudflare Worker (opcional — troca de tokens e proxy Steam/IGDB)
            <input
              value={settings.workerUrl}
              onChange={(e) => onSettingsChange({ ...settings, workerUrl: e.target.value.trim() })}
              placeholder="https://media-backlog-api.seu-subdominio.workers.dev"
              autoComplete="off"
              className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"
            />
          </label>
        </p>
      </div>

      {preview && (
        <ImportPreview
          title={preview.title}
          providerLabel={preview.providerLabel}
          candidates={preview.candidates}
          existing={items}
          onConfirm={confirmPreview}
          onCancel={() => setPreview(null)}
        />
      )}
    </section>
  )
}
