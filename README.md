# Media Backlog

Gerenciador pessoal de backlog de mídias — jogos, livros, filmes, séries, animes, mangás, webtoons e webnovels — em um só lugar.

## O que faz

- **Backlog manual que funciona sem nenhuma API:** adicionar, editar e remover obras, com status universal (`PLANNED`, `IN_PROGRESS`, `COMPLETED`, `ON_HOLD`, `DROPPED`) e rótulos adaptados por tipo (Jogando, Lendo, Assistindo…), progresso (%, páginas, capítulos, episódios…), avaliação pessoal (0–5) e anotações.
- **Filtros e busca:** por tipo, por status e por título, com contadores por status e prevenção de duplicados.
- **Catálogo com adaptadores:** cada provedor implementa a mesma interface `MediaProvider` (busca/detalhes/importação) e declara suas capacidades. O núcleo do backlog nunca chama um provedor diretamente.
- **Importar/exportar:** JSON e CSV próprios, e CSV oficial do Goodreads. Seus dados são seus — exporte regularmente.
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
| Steam | Jogos (importação) | — | Importação de jogos possuídos, prevista para a Fase 5. Ter um jogo não é o mesmo que ter ele no backlog. |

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
src/core/storage.ts     persistência local (localStorage)
src/core/io.ts          importação/exportação JSON/CSV (inclui Goodreads)
src/App.tsx             interface (backlog, catálogo, dados, configurações)
supabase/migrations/    tabelas + RLS (profiles, media_references, user_backlog, ...)
workers/igdb.ts         proxy do IGDB no Cloudflare Worker (segredos no backend)
wrangler.toml           configuração do Worker / Pages
```

Stack: React + TypeScript + Vite, Tailwind CSS, PWA (vite-plugin-pwa). Backend opcional: Cloudflare Workers + Supabase (PostgreSQL + Auth).

## Sincronização na nuvem (opcional — Fase 5)

1. Crie um projeto gratuito no Supabase e aplique `supabase/migrations/001_init.sql`.
2. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
3. Para o IGDB, configure os segredos no Worker: `wrangler secret put TWITCH_CLIENT_ID` e `wrangler secret put TWITCH_CLIENT_SECRET`.
4. Publique o frontend no Cloudflare Pages (build: `npm run build`, saída: `dist`).

**Atenção ao plano gratuito do Supabase:** projetos gratuitos podem pausar após uma semana de inatividade e não têm backup automático. Exporte seus dados em JSON/CSV regularmente.

## Segurança

- Nenhuma chave, segredo ou token vai para o git (veja `.gitignore` e `.env.example`).
- Credenciais OAuth ficam criptografadas e só no backend.
- RLS: cada linha de `user_backlog` exige `user_id = auth.uid()`.

## Próximas fases

- Fase 5: OAuth (MAL, MangaDex, TMDB, Google Books), importação de listas, Steam e Goodreads.
- Fase 6: dashboard de estatísticas, tags, listas personalizadas, modo offline.
- Fase 7: testes automatizados, revisão de segurança e publicação.
