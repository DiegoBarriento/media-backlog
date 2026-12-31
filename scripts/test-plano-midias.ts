// Testes do Plano de Mídias v2.0 — rode com: npx tsx scripts/test-plano-midias.ts
// Cobre o que pode ser verificado sem credenciais reais: identidade
// central e deduplicação, regras de resolução de conflitos da
// sincronização retroativa, modo de simulação e idempotência,
// bibliotecas próprias das 7 plataformas de leitura e importadores
// Nível B (Netflix, IMDb, Backloggd).

import { groupByIdentity, identityFromNormalized, matchIdentities, sameWork } from '../src/core/identity.ts'
import { applySyncPlan, planSync, resolveStatus } from '../src/core/sync.ts'
import { OWN_LIBRARY_PLATFORMS, parseOwnLibraryJson, parseOwnLibraryStatus, upsertOwnLibraryItem, type OwnLibraryItem } from '../src/core/own-libraries.ts'
import { parseBackloggdJson, parseImdbCsv, parseNetflixCsv } from '../src/core/exports-import.ts'
import { identifyByName } from '../src/core/identify.ts'
import type { BacklogItem, MediaProvider, NormalizedMedia } from '../src/core/types.ts'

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

function media(partial: Partial<NormalizedMedia> & { title: string }): NormalizedMedia {
  return {
    provider: partial.provider ?? 'myanimelist',
    externalId: partial.externalId ?? '1',
    mediaType: partial.mediaType ?? 'ANIME',
    title: partial.title,
    ...partial,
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
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...partial,
  }
}

// 1. Identidade central
const frierenMal = identityFromNormalized(media({ provider: 'myanimelist', externalId: '5114', title: 'Frieren e a Jornada para o Além', year: 2023, creators: ['Kanehito Yamada'] }))
const frierenMd = identityFromNormalized(media({ provider: 'mangadex', externalId: 'md-1', mediaType: 'MANGA', title: 'Frieren e a Jornada para o Além', year: 2023 }))
const frierenAlt = identityFromNormalized(media({ provider: 'tmdb', externalId: 'tv:123', mediaType: 'SERIES', title: 'Frieren: Beyond Journey\'s End', originalTitle: 'Frieren e a Jornada para o Além', year: 2023, creators: ['Kanehito Yamada'] }))
check('Identidade: anime e mangá do mesmo título NÃO são a mesma obra', !sameWork(frierenMal, frierenMd))
check('Identidade: mesmo título+ano+criador, outro provedor = mesma obra (alta)', matchIdentities(frierenMal, { ...frierenAlt, mediaType: 'ANIME' }).confidence === 'high')
check('Identidade: mesmo título, anos diferentes = baixa (possível remake)', matchIdentities(frierenMal, identityFromNormalized(media({ provider: 'tmdb', externalId: 'tv:9', mediaType: 'ANIME', title: 'Frieren e a Jornada para o Além', year: 1999 }))).confidence === 'low')
const grouped = groupByIdentity([
  media({ provider: 'myanimelist', externalId: '5114', title: 'Frieren e a Jornada para o Além', year: 2023 }),
  media({ provider: 'tmdb', externalId: 'tv:123', mediaType: 'SERIES', title: 'Frieren: Beyond Journey\'s End', year: 2023 }),
  media({ provider: 'myanimelist', externalId: '999', title: 'Violet Evergarden', year: 2018 }),
])
check('Identidade: agrupamento separa obras distintas', grouped.length === 3, `grupos=${grouped.length}`)

// 2. Sincronização retroativa — regras do plano §4.2
check('Sync: concluído + planejado → concluído', resolveStatus([{ provider: 'imdb', status: 'COMPLETED', evidence: 'avaliado' }, { provider: 'myanimelist', status: 'PLANNED', evidence: 'plan_to_watch' }]).status === 'COMPLETED')
check('Sync: lendo + planejado → lendo', resolveStatus([{ provider: 'skoob', status: 'IN_PROGRESS', evidence: 'lendo' }, { provider: 'goodreads', status: 'PLANNED', evidence: 'want to read' }]).status === 'IN_PROGRESS')
check('Sync: concluído + abandonado → manual (nunca decide sozinho)', resolveStatus([{ provider: 'imdb', status: 'COMPLETED', evidence: 'avaliado' }, { provider: 'steam', status: 'DROPPED', evidence: 'abandonado' }]).action === 'manual')
check('Sync: local concluído + remoto planejado → mantém local (sem downgrade)', resolveStatus([{ provider: 'myanimelist', status: 'PLANNED', evidence: 'plan_to_watch' }], 'COMPLETED').action === 'keep')
check('Sync: relendo vence concluído antigo', resolveStatus([{ provider: 'myanimelist', status: 'REVISITING', evidence: 're-reading' }, { provider: 'imdb', status: 'COMPLETED', evidence: 'avaliado' }]).status === 'REVISITING')

// 3. Simulação + aplicação idempotente
const local = [item({ title: 'Frieren e a Jornada para o Além', mediaType: 'ANIME', year: 2023, status: 'PLANNED', provider: 'myanimelist', externalId: '5114' })]
const plan = planSync(local, [
  { title: 'Frieren e a Jornada para o Além', mediaType: 'ANIME', year: 2023, states: [{ provider: 'imdb', status: 'COMPLETED', evidence: 'avaliado' }] },
])
check('Sync: plano é simulação (nada aplicado ainda)', plan[0]?.simulated === true && plan[0]?.action === 'apply' && local[0]?.status === 'PLANNED')
const first = applySyncPlan(local, plan, 'teste')
check('Sync: aplicação muda o estado local', first.applied === 1 && first.items[0]?.status === 'COMPLETED', `applied=${first.applied}`)
const second = applySyncPlan(first.items, plan, 'teste')
check('Sync: segunda aplicação é idempotente (nada muda)', second.applied === 0 && second.kept === 1, `applied=${second.applied} kept=${second.kept}`)

// 4. Bibliotecas próprias — as 7 plataformas
check('Bibliotecas próprias: 7 plataformas', OWN_LIBRARY_PLATFORMS.length === 7, `n=${OWN_LIBRARY_PLATFORMS.length}`)
const own: OwnLibraryItem[] = []
const withOne = upsertOwnLibraryItem(own, { platformId: 'webtoon', mediaType: 'WEBTOON', title: 'Lore Olympus', status: 'IN_PROGRESS', progressCurrent: 10, progressUnit: 'episódios' })
const dup = upsertOwnLibraryItem(withOne, { platformId: 'webtoon', mediaType: 'WEBTOON', title: 'lore olympus', status: 'PLANNED', progressCurrent: 0 })
const otherApp = upsertOwnLibraryItem(withOne, { platformId: 'tapas', mediaType: 'WEBTOON', title: 'Lore Olympus', status: 'PLANNED', progressCurrent: 0 })
check('Bibliotecas próprias: mesmo título no mesmo app não duplica', dup.length === 1, `n=${dup.length}`)
check('Bibliotecas próprias: mesmo título em app diferente é outro registro', otherApp.length === 2, `n=${otherApp.length}`)
const tapasJson = JSON.stringify({
  platformId: 'tapas',
  items: [
    { title: 'Série Exemplo A', status: 'lendo', progressCurrent: 42, progressUnit: 'episódios' },
    { title: 'Série Exemplo B', status: 'para ler' },
    { title: 'Série Ruim', platformId: 'plataforma-inexistente', status: 'lendo' },
    { title: '', platformId: 'tapas' },
  ],
})
const tapasImport = parseOwnLibraryJson(tapasJson)
check('Migração Tapas: importa 2 válidas e lista 2 ignoradas com motivo', tapasImport.rows.length === 2 && tapasImport.errors.length === 2, `rows=${tapasImport.rows.length} errors=${tapasImport.errors.length}`)
check('Migração Tapas: status em português mapeado (lendo→IN_PROGRESS)', tapasImport.rows[0]?.status === 'IN_PROGRESS' && tapasImport.rows[1]?.status === 'PLANNED')
check('Migração Tapas: plataforma padrão do arquivo aplicada', tapasImport.rows.every((r) => r.platformId === 'tapas'))
check('Migração Tapas: status universal e PT aceitos', parseOwnLibraryStatus('REVISITING') === 'REVISITING' && parseOwnLibraryStatus('relendo') === 'REVISITING' && parseOwnLibraryStatus('abandonado') === 'DROPPED')
let tapasError = ''
try {
  parseOwnLibraryJson('{"nada": true}')
} catch (e) {
  tapasError = e instanceof Error ? e.message : ''
}
check('Migração Tapas: JSON sem lista gera erro explicativo', tapasError.includes('lista'))

// 5. Importadores Nível B
const netflix = parseNetflixCsv('Title,Date\n"Frieren: Season 1: Episode 1 \\"A Jornada\\"",2026-12-20\n"Frieren: Season 1: Episode 2",2026-12-21\n"Interestelar",2026-12-22\n')
check('Netflix: série deduplicada em 1 item + 1 filme', netflix.length === 2, `n=${netflix.length}`)
check('Netflix: histórico prova assistido (COMPLETED) com ressalva', netflix[0]?.status === 'COMPLETED' && (netflix[0]?.notes ?? '').includes('histórico'))
const imdb = parseImdbCsv('Position,Const,Created,Modified,Description,Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating,Date Rated\n1,tt0816692,2026-01-01,,,"Interestelar",https://www.imdb.com/title/tt0816692/,movie,8.7,169,2014,,,,,\n')
check('IMDb: watchlist entra como PLANNED (intenção, não assistido)', imdb.length === 1 && imdb[0]?.status === 'PLANNED' && imdb[0]?.mediaType === 'MOVIE')
const backloggd = parseBackloggdJson(JSON.stringify([{ title: 'Hades', status: 'completed' }, { title: 'Hollow Knight', status: 'playing' }, { title: 'Celeste', status: 'wishlist' }]))
check('Backloggd: mapeia completed/playing/wishlist', backloggd.length === 3 && backloggd[0]?.status === 'COMPLETED' && backloggd[1]?.status === 'IN_PROGRESS' && backloggd[2]?.status === 'PLANNED')
let backloggdError = ''
try {
  parseBackloggdJson('{"nada": true}')
} catch (e) {
  backloggdError = e instanceof Error ? e.message : ''
}
check('Backloggd: formato desconhecido gera erro explicativo', backloggdError.includes('games'))

// 6. Identificação por nome — ambiguidade pede confirmação
const stubProvider = (name: string, results: NormalizedMedia[]): MediaProvider => ({
  id: name, name, supportedTypes: ['ANIME'], capabilities: { search: true, details: false, importUserList: false, updateUserStatus: false, needsKey: false },
  search: async () => results,
})
const identified = await identifyByName('Frieren', [
  stubProvider('mal', [media({ provider: 'myanimelist', externalId: '5114', title: 'Frieren e a Jornada para o Além', year: 2023 })]),
  stubProvider('tmdb', [media({ provider: 'tmdb', externalId: 'tv:123', mediaType: 'SERIES', title: 'Frieren: Beyond Journey\'s End', year: 2023 })]),
])
check('Identificação: anime e série são obras distintas (2 grupos), nada não identificado', identified.groups.length === 2 && !identified.unidentified, `grupos=${identified.groups.length}`)
const ambiguous = await identifyByName('Frieren', [
  stubProvider('mal', [media({ provider: 'myanimelist', externalId: '5114', title: 'Frieren e a Jornada para o Além', year: 2023 }), media({ provider: 'myanimelist', externalId: '999', title: 'Frieren: Outro', year: 2020 })]),
])
check('Identificação: 2 obras diferentes pedem confirmação', ambiguous.needsConfirmation === true)

console.log(`\nPlano de Mídias v2.0 — testes: ${passed} passaram, ${failed} falharam.`)
if (failed > 0) process.exit(1)
