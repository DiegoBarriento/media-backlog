// Testes da Fase 5 — rode com: node scripts/test-phase5.ts
// Cobre o que pode ser verificado sem credenciais reais: PKCE (vetor
// conhecido da RFC 7636), URLs de autorização, detecção de duplicados,
// regra de mesclagem (nunca sobrescreve dados locais), importação de
// CSV do Goodreads e round-trip do nosso CSV, mapeamento de status e
// dados de exemplo. Os fluxos OAuth de ponta a ponta exigem apps
// gratuitos criados pelo usuário e NÃO são testados aqui.

import {
  detectDuplicates,
  mapGoogleShelf,
  mapMalStatus,
  mapMangaDexStatus,
  mergeCandidates,
  normalizeTitle,
  sampleCandidates,
  type ImportCandidate,
} from '../src/core/importer.ts'
import { parseImport, toCsv } from '../src/core/io.ts'
import {
  googleAuthorizeUrl,
  malAuthorizeUrl,
  mangaDexAuthorizeUrl,
  sha256Base64Url,
  tmdbApproveUrl,
} from '../src/core/oauth.ts'
import type { BacklogItem } from '../src/core/types.ts'

let passed = 0
let failed = 0

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++
    console.log(`  ok  ${name}`)
  } else {
    failed++
    console.log(`  FALHOU  ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

function item(partial: Partial<BacklogItem> & { title: string }): BacklogItem {
  return {
    id: crypto.randomUUID(),
    provider: partial.provider ?? 'manual',
    externalId: partial.externalId ?? null,
    mediaType: partial.mediaType ?? 'OTHER',
    title: partial.title,
    status: partial.status ?? 'PLANNED',
    progressCurrent: partial.progressCurrent ?? 0,
    progressTotal: partial.progressTotal,
    progressUnit: partial.progressUnit,
    personalRating: partial.personalRating,
    notes: partial.notes,
    coverUrl: partial.coverUrl,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function candidate(partial: Partial<ImportCandidate> & { title: string }): ImportCandidate {
  return {
    provider: partial.provider ?? 'myanimelist',
    externalId: partial.externalId ?? 'x1',
    mediaType: partial.mediaType ?? 'ANIME',
    title: partial.title,
    status: partial.status ?? 'PLANNED',
    ...partial,
  }
}

// 1. PKCE — vetor da RFC 7636
const challenge = await sha256Base64Url('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')
check('PKCE: challenge do vetor RFC 7636', challenge === 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', challenge)

// 2. URLs de autorização
const malUrl = malAuthorizeUrl({ clientId: 'CID', redirectUri: 'http://localhost:5173/', state: 's1', codeChallenge: 'CH' })
check('MAL: URL com response_type=code, PKCE plain (MAL não aceita S256) e client_id', malUrl.includes('response_type=code') && malUrl.includes('code_challenge_method=plain') && malUrl.includes('client_id=CID') && malUrl.startsWith('https://myanimelist.net/v1/oauth2/authorize'))
const mdUrl = mangaDexAuthorizeUrl({ clientId: 'CID', redirectUri: 'http://localhost:5173/', state: 's1', codeChallenge: 'CH' })
check('MangaDex: URL no domínio auth.mangadex.org', mdUrl.startsWith('https://auth.mangadex.org/realms/mangadex/protocol/openid-connect/auth'))
const gUrl = googleAuthorizeUrl({ clientId: 'CID', redirectUri: 'http://localhost:5173/', state: 's1', codeChallenge: 'CH' })
check('Google: URL com escopo books e access_type=offline', gUrl.includes('accounts.google.com') && gUrl.includes('auth%2Fbooks') && gUrl.includes('access_type=offline'))
check('TMDB: URL de aprovação contém o request_token', tmdbApproveUrl('REQ123', 'http://localhost:5173/').includes('REQ123'))

// 3. Normalização de títulos
check('normalizeTitle: ignora acentos, caixa e pontuação', normalizeTitle('Pokémon: A Jornada!') === normalizeTitle('pokemon a jornada'))

// 4. Detecção de duplicados
const existing = [item({ provider: 'myanimelist', externalId: '1', mediaType: 'ANIME', title: 'Frieren' })]
const cands = [
  candidate({ provider: 'myanimelist', externalId: '1', title: 'Frieren e a Jornada para o Além' }),
  candidate({ provider: 'mangadex', externalId: 'abc', mediaType: 'ANIME', title: 'Frieren' }),
  candidate({ provider: 'tmdb', externalId: 'movie:9', mediaType: 'MOVIE', title: 'Interestelar' }),
]
const dups = detectDuplicates(cands, existing)
check('Duplicado exato (mesmo provedor+id)', dups.get(0)?.kind === 'exact')
check('Duplicado por título (mesmo título+tipo, outro provedor)', dups.get(1)?.kind === 'title')
check('Item novo não é duplicado', !dups.has(2))

// 5. Mesclagem — nunca sobrescreve dados locais
const local = item({
  provider: 'myanimelist',
  externalId: '1',
  mediaType: 'ANIME',
  title: 'Frieren',
  status: 'IN_PROGRESS',
  progressCurrent: 3,
  personalRating: 5,
  notes: 'minha nota',
})
const dupCandidate = candidate({
  provider: 'myanimelist',
  externalId: '1',
  title: 'Frieren',
  status: 'COMPLETED',
  progressCurrent: 28,
  progressTotal: 28,
  progressUnit: 'episódios',
  personalRating: 4,
  notes: 'nota do provedor',
  coverUrl: 'https://exemplo.com/capa.jpg',
})
const freshCandidate = candidate({ provider: 'tmdb', externalId: 'movie:9', mediaType: 'MOVIE', title: 'Interestelar', status: 'COMPLETED' })
const merged = mergeCandidates([dupCandidate, freshCandidate], [local], 'Teste')
check('Mesclagem: 1 adicionado', merged.added === 1, `added=${merged.added}`)
check('Mesclagem: 1 duplicado mantido', merged.skippedDuplicates === 1, `skipped=${merged.skippedDuplicates}`)
check('Mesclagem: duplicado preencheu campo vazio (capa/total)', merged.updated === 1, `updated=${merged.updated}`)
const kept = merged.items.find((i) => i.title === 'Frieren')
check('Mesclagem: nota local 5 preservada', kept?.personalRating === 5, `rating=${kept?.personalRating}`)
check('Mesclagem: anotações locais preservadas', kept?.notes === 'minha nota')
check('Mesclagem: progresso local 3 preservado', kept?.progressCurrent === 3)
check('Mesclagem: status local preservado', kept?.status === 'IN_PROGRESS')
check('Mesclagem: capa preenchida do provedor', kept?.coverUrl === 'https://exemplo.com/capa.jpg')

// 6. Goodreads CSV (2 linhas) + round-trip do nosso CSV
const goodreadsCsv = `Title,Author,My Rating,Date Read,Bookshelves,Exclusive Shelf
"Duna","Frank Herbert",5,2026/01/02,,read
"Neuromancer","William Gibson",4,,cyberpunk,currently-reading
`
const gr = parseImport(goodreadsCsv, 'goodreads_library_export.csv')
check('Goodreads: 2 itens importados', gr.length === 2, `n=${gr.length}`)
check('Goodreads: Duna concluído ★5', gr[0]?.title === 'Duna' && gr[0]?.status === 'COMPLETED' && gr[0]?.personalRating === 5)
check('Goodreads: Neuromancer em andamento ★4', gr[1]?.title === 'Neuromancer' && gr[1]?.status === 'IN_PROGRESS' && gr[1]?.personalRating === 4)
const ownCsv = toCsv([item({ title: 'Duna', mediaType: 'BOOK', provider: 'googlebooks', externalId: 'g1', status: 'COMPLETED', personalRating: 5 })])
const roundTrip = parseImport(ownCsv, 'media-backlog.csv')
check('CSV próprio: round-trip preserva título/status/nota', roundTrip.length === 1 && roundTrip[0]?.title === 'Duna' && roundTrip[0]?.status === 'COMPLETED' && roundTrip[0]?.personalRating === 5)

// 7. Mapeamento de status
check('MAL: watching→IN_PROGRESS, completed→COMPLETED, plan_to_watch→PLANNED', mapMalStatus('watching') === 'IN_PROGRESS' && mapMalStatus('completed') === 'COMPLETED' && mapMalStatus('plan_to_watch') === 'PLANNED')
check('MangaDex: reading→IN_PROGRESS, plan_to_read→PLANNED', mapMangaDexStatus('reading') === 'IN_PROGRESS' && mapMangaDexStatus('plan_to_read') === 'PLANNED')
check('Google: estante 3→IN_PROGRESS, 4→COMPLETED, 2→PLANNED', mapGoogleShelf(3) === 'IN_PROGRESS' && mapGoogleShelf(4) === 'COMPLETED' && mapGoogleShelf(2) === 'PLANNED')

// 8. Dados de exemplo
const samples = sampleCandidates()
check('Amostra: 6 itens de 5 provedores diferentes', samples.length === 6 && new Set(samples.map((s) => s.provider)).size === 5, `n=${samples.length}`)

console.log(`\nFase 5 — testes: ${passed} passaram, ${failed} falharam.`)
if (failed > 0) process.exit(1)
