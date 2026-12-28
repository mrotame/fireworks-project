# Contract: Pipeline de Deploy no GitHub Pages

Contrato do workflow `.github/workflows/deploy-pages.yml` — comportamento observável exigido pela spec (FR-001..FR-009). Não é o YAML final (esse é artefato da implementação); é a especificação que o YAML deve satisfazer.

## Gatilhos

| Evento | Condição | Efeito |
|--------|----------|--------|
| `push` | somente branch `main` | executa pipeline completa (FR-001) |
| `workflow_dispatch` | manual (recomendado em `main`; aceita qualquer ref válida) | executa pipeline completa (FR-007) |
| `pull_request` / push em outra branch | — | NUNCA dispara (FR-009, clarification Q2) |

## Política de concorrência (clarification Q1)

- `concurrency.group` por ref (`pages-<ref>`), `cancel-in-progress: true`.
- Nova execução cancela a anterior em andamento; execução cancelada não publica nada.

## Permissões e ambiente

- `permissions`: `contents: read`, `pages: write`, `id-token: write` (mínimo para Pages via Actions).
- Job de deploy com `environment: github-pages`.
- Runner `ubuntu-latest`; Node 22 fixado via setup-node com cache npm.
- Timeouts explícitos: `timeout-minutes: 10` no job `build` e `timeout-minutes: 5` no job `deploy` (garante o edge case de timeout e o SLO SC-001).

## Etapas e gates (ordem obrigatória — FR-002)

1. Checkout do commit de origem.
2. `npm ci` (lockfile íntegro).
3. `npm run build:mcp` — gera o artefato standalone gitignored (`dist-mcp/index.mjs` e `public/mcp/pyrolab-mcp.mjs`) necessário como fixture de `tests/unit/mcp-standalone.test.ts` e como arquivo estático de download em `dist/mcp/` (`TopBar.ts`, FR-006/FR-008).
4. `npm test` — **gate**: falha aqui aborta a execução; nenhuma publicação é tentada.
5. `npm run build` — gera `dist/`.
6. Upload do artefato `dist/` (`upload-pages-artifact`).
7. Deploy (`deploy-pages`) — job separado, roda somente com etapas 1–6 verdes (`needs`).

## Critérios de falha e segurança (FR-005)

- Falha em qualquer etapa ⇒ execução `failed`, status visível no repositório, **site público inalterado** (Pages só troca conteúdo quando o deploy conclui).
- Execução `cancelled` (latest-wins) ⇒ idem: nada publicado.
- Pages não habilitado com fonte "GitHub Actions" ⇒ falha com erro claro do próprio deploy action (edge case da spec), sem publicação silenciosa.

## Conteúdo do artefato publicado (FR-003, FR-008)

- Bundle 100% estático a partir de `npm run build` (HTML/JS/CSS; zero assets externos — invariante do projeto).
- Sem código do servidor MCP (`src/mcp/`) compilado/importado no bundle JS/TS nem em execução no Pages (invariante do `tsconfig.json`). Os arquivos estáticos de auto-instalação em `public/mcp/` (`install.md` e `pyrolab-mcp.mjs`) permanecem em `dist/mcp/` porque são links de download da UI (`TopBar.ts`, FR-006).
- Recursos com caminhos relativos (`base: './'` no Vite — research R4) para funcionar no subcaminho `mrotame.github.io/fireworks-project/`.

## Mapeamento FR → contrato

| FR | Onde é satisfeito |
|----|-------------------|
| FR-001 | Gatilho `push` em `main` |
| FR-002 | Gate `npm test` antes de build/deploy |
| FR-003 | Etapa `npm run build` → upload de `dist/` |
| FR-004 | Job `deploy` com `deploy-pages@v4` |
| FR-005 | Separação build/deploy + sem publicação em falha/cancel |
| FR-006 | `base: './'` (Vite) + verificação no quickstart |
| FR-007 | Gatilho `workflow_dispatch` |
| FR-008 | `src/mcp/` excluído do bundle JS/TS pelo `tsconfig.json`; `public/mcp/` preservado apenas como download estático da UI |
| FR-009 | Lista de branches do gatilho contém apenas `main`; sem `pull_request` |