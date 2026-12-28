# Phase 0 Research: Deploy Automático no GitHub Pages

Todas as decisões abaixo resolvem os desconhecidos do Technical Context. Nenhuma pendência de esclarecimento remanescente (clarificações Q1/Q2 já respondidas na spec).

## R1 — Mecanismo de publicação no GitHub Pages

- **Decision**: Actions oficiais com dois jobs (`build` + `deploy`), usando `actions/upload-pages-artifact@v3` (upload do diretório `dist/`) e `actions/deploy-pages@v4`, com `environment: github-pages` no job de deploy.
- **Rationale**: É o padrão recomendado pelo GitHub para Pages via Actions ("GitHub Actions deployment"): publica sem token permanente, dá URL estável, e o job `deploy` roda somente se `build` passar (gate natural FR-002/FR-005). Permissões mínimas: `pages: write`, `id-token: write`, `contents: read`.
- **Alternatives considered**: (a) `peaceiris/actions-gh-pages` publicando em branch `gh-pages` — ação de terceiros, exige token/branch especial e diverge do fluxo oficial; (b) deploy único job — misturaria testes e publicação, fragilizando o gate e o latest-wins por job.

## R2 — Versão do Node no runner

- **Decision**: `actions/setup-node@v4` com `node-version: '22'` fixado (LTS), `cache: 'npm'`.
- **Rationale**: Vite 6/Vitest 5 exigem Node ≥ 18/20; linha 22 é LTS estável e determinística. O ambiente de desenvolvimento local usa outra linha (v26), mas fixar no CI evita surpresas de build reprodutível.
- **Alternatives considered**: `lts/*` (pode mudar sob o pé do projeto entre execuções — ruim para reprodutibilidade); linha da máquina local (v26 não é LTS e muda rápido).

## R3 — Latest-wins para pushes consecutivos (clarificação Q1)

- **Decision**: `concurrency: { group: 'pages-${{ github.ref }}', cancel-in-progress: true }` no workflow.
- **Rationale**: Cancela execuções em andamento da mesma branch e inicia a mais nova — exatamente a política escolhida. Group por ref isola `main` de um eventual disparo manual em outra ref.
- **Alternatives considered**: fila sem cancelamento (desperdiça minutos de runner e atrasa feedback); sem policy (corrida entre dois `deploy-pages`).

## R4 — Funcionamento no subcaminho do Pages (FR-006)

- **Decision**: Adicionar `base: './'` em `vite.config.ts`.
- **Rationale**: O site é servido de `mrotame.github.io/fireworks-project/`; com `base` padrão (`'/'`), os assets do bundle referenciam caminhos absolutos que dão 404 no subcaminho. Base relativa resolve em qualquer montagem (domínio raiz, subcaminho, `dist/` aberto localmente) sem conditionals de build e não afeta dev server/preview.
- **Alternatives considered**: `base: '/fireworks-project/'` fixo — acerta o Pages mas quebra se o repo for renomeado/movido; injeção condicional por env (`BASE_URL`) — complexidade injustificada para um único deploy.

## R5 — Gatilhos e escopo de branches (clarificação Q2, FR-001/FR-009)

- **Decision**: `on: push: branches: [main]` + `on: workflow_dispatch`. Nenhum gatilho `pull_request` ou de outras branches.
- **Rationale**: Só `main` dispara pipeline (Q2: sem CI em features/PRs); `workflow_dispatch` cobre a reexecução manual sob demanda (FR-007/US4).
- **Alternatives considered**: CI de testes em PRs — recusado pelo usuário na clarification Q2.

## R6 — Ordem dos gates dentro do pipeline (FR-002)

- **Decision**: Job `build` executa `npm ci` → `npm run build:mcp` → `npm test` → `npm run build`; job `deploy` só roda após `build` com sucesso (`needs: build`) e publica `dist/`.
- **Rationale**: `dist-mcp` e `public/mcp/pyrolab-mcp.mjs` estão no `.gitignore`; em checkouts limpos de CI, `npm run build:mcp` precisa rodar antes de `npm test` (para satisfazer `tests/unit/mcp-standalone.test.ts`) e antes de `npm run build` (para que `dist/mcp/pyrolab-mcp.mjs` exista e preserve o link de download `./mcp/pyrolab-mcp.mjs` em `TopBar.ts`, FR-006/FR-008). Testes falhando continuam impedindo o build da app web e a publicação (FR-002); falha em qualquer etapa deixa o site na última versão boa porque Pages só troca de conteúdo quando `deploy-pages` conclui (FR-005). `npm ci` (não `npm install`) garante lockfile íntegro.
- **Alternatives considered**: build antes dos testes — violaria FR-002 ("testes como primeira etapa" do gate); omitir `build:mcp` — quebraria `mcp-standalone.test.ts` e o link de download em `TopBar.ts`.

## R7 — Habilitação do Pages (pré-requisito operacional)

- **Decision**: Settings → Pages → Source = "GitHub Actions" (documentado no quickstart; falha clara se não habilitado, conforme edge case da spec).
- **Rationale**: `deploy-pages@v4` exige a fonte "GitHub Actions"; sem isso a execução falha com erro claro — comportamento já previsto na spec.
- **Alternatives considered**: nenhuma (configuração de repositório não é código; vai para quickstart/tasks).