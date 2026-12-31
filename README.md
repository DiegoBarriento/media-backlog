# Media Backlog

Gerenciador pessoal de backlog de mídias — jogos, livros, filmes, séries, animes, mangás, webtoons e webnovels — em um só lugar.

## O que faz

- **Backlog manual que funciona sem nenhuma API:** adicionar, editar e remover obras, com status universal (`PLANNED`, `IN_PROGRESS`, `COMPLETED`, `ON_HOLD`, `DROPPED`) e rótulos adaptados por tipo (Jogando, Lendo, Assistindo…), progresso (%, páginas, capítulos, episódios…), avaliação pessoal (0–5) e anotações.
- **Filtros e busca:** por tipo, por status e por título, com contadores por status e prevenção de duplicados.
- **Catálogo com adaptadores:** cada provedor implementa a mesma interface `MediaProvider` (busca/detalhes/importação) e declara suas capacidades. O núcleo do backlog nunca chama um provedor diretamente.
- **Importar/exportar:** JSON e CSV próprios, e CSV oficial do Goodreads. Seus dados são seus — exporte regularmente.
- **Integrações (Fase 5):** conecte MyAnimeList, MangaDex, TMDB, Google Books e Steam para importar suas listas com prévia, detecção de duplicados e histórico de importações. OAuth 2.0 com PKCE; tokens ficam no navegador no modo local (com aviso na tela) e a troca de código com segredo acontece no Cloudflare Worker.
- **PWA responsiva:** instalável na tela inicial do celular, tema claro/escuro.

Os dados ficam no seu navegador (localStorage) até você ativar a sincronização na nuvem.

## Como rodar localmente

```bash
npm install
npm run dev
```

Depois abra http://localhost:5173

Para gerar a versão de produção:

```bash
npm run build
npm run preview
```

## Provedores

| Provedor | Mídias | Chave? | Observação |
|---|---|---|---|
| Open Library | Livros | Não | Gratuito; 1 req/s sem identificação. Não use como backend comercial de alto tráfego. |
| Google Books | Livros, webnovels | Não (busca pública) | Biblioteca pessoal exige OAuth 2.0. |
| MangaDex | Mangás | Não (busca) | API pública gratuita; exige atribuição. Listas pessoais exigem OAuth 2.0. |
| TMDB | Filmes, séries, desenhos | Sim, gratuita | Crie uma conta em themoviedb.org e cole a chave em Configurações. Uso não comercial, com atribuição obrigatória. |
| MyAnimeList | Anime, mangá | Sim (Client ID) | Crie uma aplicação em myanimelist.net/apiconfig. Listas pessoais exigem OAuth 2.0 com PKCE. |
| IGDB | Jogos | Sim, no backend | Exige Client ID + Secret da Twitch. **Nunca no frontend** — use o Cloudflare Worker em `workers/igdb.ts`. Limite: 4 req/s. |
| Steam | Jogos (importação) | Chave gratuita ou Worker | Importa jogos possuídos como "planejado" — ter o jogo não é o mesmo que tê-lo no backlog; o status é escolhido na prévia. Perfil público ou chave em steamcommunity.com/dev/apikey. |

## Fase 5 — Integrações e importação de listas

Na aba **Integrações** você conecta suas contas e importa listas que já tem. Toda importação passa por uma **prévia**: você vê os itens, desmarca o que não quer e confirma. Duplicados (mesmo provedor+id, ou mesmo título+tipo) já vêm desmarcados e **nunca** apagam sua nota, suas anotações nem seu progresso — a importação só preenche campos que estão vazios. Cada importação fica registrada no **histórico** (data, provedor, importados/atualizados/duplicados).

| Provedor | Como conectar (tudo gratuito) | O que importa |
|---|---|---|
| MyAnimeList | Crie uma aplicação em myanimelist.net/apiconfig, cadastre o Redirect URI do app (ex.: `http://localhost:5173/`) e cole o Client ID em Configurações. OAuth 2.0 com PKCE; a troca do código é feita no navegador porque o MAL não exige segredo. | Lista de animes e mangás, com status, progresso e nota. |
| MangaDex | Crie um cliente OAuth no MangaDex e configure `MANGADEX_CLIENT_ID` e `MANGADEX_CLIENT_SECRET` no Worker (`workers/oauth.ts`, `wrangler deploy -c wrangler.oauth.toml`). Cole o Client ID e a URL do Worker em Configurações. | Mangás seguidos + status de leitura. |
| TMDB | Crie uma conta gratuita e uma chave de API (v3) em themoviedb.org; cole a chave em Configurações e aprove o acesso quando for redirecionado. | Favoritos, watchlist e avaliados (filmes e séries). |
| Google Books | Crie um projeto no Google Cloud Console, ative a Books API, crie credenciais OAuth (aplicativo Web) e configure `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no Worker. | Estantes pessoais: lendo, lido, quero ler. |
| Steam | Deixe o perfil público e descubra seu SteamID64 em steamid.io, ou crie uma chave gratuita em steamcommunity.com/dev/apikey (prefira guardá-la no Worker como `STEAM_API_KEY`). | Jogos possuídos, como "planejado" — o status é escolhido na prévia. |

### Por que MangaDex e Google precisam do Worker?

A troca do código de autorização por um token exige o `client_secret` nesses dois provedores, e um segredo nunca pode ir para o navegador. O Worker (`workers/oauth.ts`) guarda os segredos com `wrangler secret put` e devolve apenas o token ao app. Sem o Worker configurado, o app mostra exatamente o passo que falta — não tenta a troca. O mesmo Worker serve de proxy para a Steam (chave como segredo, sem CORS no navegador).

### O que ainda não é possível

- **AniList como tracker:** os termos proíbem serviços concorrentes de acompanhamento sem autorização expressa.
- **Crunchyroll / WEBTOON:** sem API pública; os termos restringem coleta automatizada. Use cadastro manual ou importação de CSV/JSON.
- **Goodreads:** API descontinuada (sem novas chaves desde 2020). Importe pelo CSV oficial: My Books → Tools → Import and export → Export Library (a importação passa pela prévia, na aba Integrações ou em Importar/Exportar).
- **Backloggd:** sem API pública documentada. Aceita-se importação de JSON/CSV exportado por você.
- **Sincronização bidirecional** (alterar o status no app e refletir no provedor): ainda não implementada — a importação é unidirecional e o backlog local é a fonte da verdade.

### O que foi deliberadamente NÃO usado

- **AniList como tracker:** os termos proíbem serviços concorrentes de acompanhamento sem autorização expressa.
- **Crunchyroll / WEBTOON:** sem API pública; os termos restringem coleta automatizada. Use cadastro manual ou importação de CSV/JSON.
- **IMDb:** API comercial via AWS Data Exchange; o TMDB cobre o catálogo no MVP.
- **Goodreads:** API descontinuada (sem novas chaves desde 2020). Importe pelo CSV oficial: My Books → Tools → Import and export → Export Library.
- **Backloggd:** sem API pública documentada. Aceita-se importação de JSON/CSV exportado pelo usuário.

> Este produto usa a API do TMDB, mas não é endossado ou certificado pelo TMDB.

## Arquitetura

```
src/core/        tipos universais, interface MediaProvider, cache/rate-limit
src/core/providers.ts   adaptadores (Open Library, Google Books, MangaDex, TMDB, MAL, IGDB)
src/core/oauth.ts       OAuth 2.0, PKCE, troca de código (MAL no navegador; MangaDex/Google via Worker), TMDB
src/core/connections.ts conexões, tokens (modo local) e histórico de importações
src/core/importer.ts    prévia, detecção de duplicados, mesclagem e busca de listas (MAL, MangaDex, TMDB, Google, Steam)
src/core/storage.ts     persistência local (localStorage)
src/core/io.ts          importação/exportação JSON/CSV (inclui Goodreads)
src/components/ImportPreview.tsx   prévia de importação com seleção e duplicados
src/components/Integrations.tsx   tela de Integrações (conectar, importar, histórico)
src/App.tsx             interface (backlog, catálogo, integrações, dados, configurações)
supabase/migrations/    tabelas + RLS (profiles, media_references, user_backlog, ...)
workers/igdb.ts         proxy do IGDB no Cloudflare Worker (segredos no backend)
workers/oauth.ts        Worker de troca de tokens OAuth (MangaDex/Google) e proxy da Steam
wrangler.toml           configuração do Worker do IGDB
wrangler.oauth.toml     configuração do Worker de OAuth/Steam
scripts/test-phase5.ts  testes da Fase 5 (rode com: npx tsx scripts/test-phase5.ts)
```

Stack: React + TypeScript + Vite, Tailwind CSS, PWA (vite-plugin-pwa). Backend opcional: Cloudflare Workers + Supabase (PostgreSQL + Auth).

## Sincronização na nuvem (opcional — Fase 5)

1. Crie um projeto gratuito no Supabase e aplique `supabase/migrations/001_init.sql`.
2. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
3. Para o IGDB, configure os segredos no Worker: `wrangler secret put TWITCH_CLIENT_ID` e `wrangler secret put TWITCH_CLIENT_SECRET`.
4. Para o Worker de OAuth/Steam: `wrangler deploy -c wrangler.oauth.toml` e os segredos `MANGADEX_CLIENT_ID`, `MANGADEX_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `STEAM_API_KEY` (só os que for usar). Depois cole a URL do Worker em Configurações.
5. Publique o frontend no Cloudflare Pages (build: `npm run build`, saída: `dist`).

**Atenção ao plano gratuito do Supabase:** projetos gratuitos podem pausar após uma semana de inatividade e não têm backup automático. Exporte seus dados em JSON/CSV regularmente.

## Segurança

- Nenhuma chave, segredo ou token vai para o git (veja `.gitignore` e `.env.example`).
- Credenciais OAuth ficam criptografadas e só no backend.
- RLS: cada linha de `user_backlog` exige `user_id = auth.uid()`.

## Próximas fases

- Fase 6: dashboard de estatísticas, tags, listas personalizadas, modo offline.
- Fase 7: testes automatizados, revisão de segurança e publicação.

## Testes

```bash
npx tsx scripts/test-phase5.ts   # PKCE, duplicados, mesclagem, Goodreads CSV, mapeamento de status
npm run build                    # tsc + vite build (inclui a PWA)
```

Os fluxos OAuth não foram testados de ponta a ponta com credenciais reais (não há nenhuma neste ambiente): o que foi testado é a geração das URLs, o PKCE, o callback e a lógica de importação. Para validar uma conexão real, crie o app gratuito do provedor (passos na seção Fase 5) e use a aba Integrações.
