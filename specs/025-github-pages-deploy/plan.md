# Implementation Plan: Deploy Automático no GitHub Pages

**Branch**: `025-github-pages-deploy` | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

## Summary

Pipeline de CI/CD no GitHub Actions que, a cada push em `main`, executa a suíte de testes (`npm test`), compila o bundle estático do frontend (`npm run build`) e publica o artefato no GitHub Pages via `upload-pages-artifact` + `deploy-pages`. Policy `concurrency` com `cancel-in-progress: true` implementa o latest-wins (clarificação Q1). Nenhuma outra branch/PR dispara pipeline (clarificação Q2, FR-009). Ajuste necessário único no código de aplicação: `base` relativo no Vite para o site funcionar no subcaminho `mrotame.github.io/fireworks-project/` (FR-006).

## Technical Context

**Language/Version**: TypeScript 5 (strict) no frontend; YAML para o workflow. Node.js LTS 22 fixado no runner de CI (reprodutibilidade; ambiente local usa outra linha — ver research.md R2).

**Primary Dependencies**: GitHub Actions (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-pages-artifact@v3`, `actions/deploy-pages@v4`); Vite 6 como bundler; npm como gerenciador (`npm ci`).

**Storage**: N/A — artefato é bundle estático publicado via Pages (sem banco, sem storage próprio).

**Testing**: Vitest (`npm test`) como gate da pipeline; nenhuma suíte nova criada por esta feature.

**Target Platform**: GitHub Pages (servido de `https://mrotame.github.io/fireworks-project/`); runners `ubuntu-latest`.

**Project Type**: Web application estática (single-page sem roteamento) + pipeline de deploy.

**Performance Goals**: Pipeline ponta a ponta < 10 min (SC-001); app publicado carrega sem erros de recursos (SC-004).

**Constraints**: Zero assets externos (invariante do projeto); `src/mcp/` fora do bundle JS/TS da app web e sem execução no Pages (FR-008 — `tsconfig.json` exclui `src/mcp/`; os arquivos estáticos de download em `public/mcp/` seguem em `dist/mcp/` para não quebrar os links de `TopBar.ts` / FR-006); site servido em subcaminho de projeto, sem domínio customizado.

**Scale/Scope**: 1 workflow YAML novo, 1 linha alterada em `vite.config.ts` (`base`), zero mudanças em código de aplicação ou testes.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` é o template não preenchido do spec-kit (sem princípios ratificados) — nenhum gate formal a aplicar. Gate material substituído pelas invariantes do AGENTS.md, todas atendidas pelo desenho:

| Invariante (AGENTS.md) | Status no desenho |
|---|---|
| `npm test` verde antes de finalizar | Gate explícito da pipeline (ordem: install → `build:mcp` (fixture gitignored para `mcp-standalone.test.ts` e download em `dist/mcp/`) → test → build → publish) |
| `npm run build` obrigatório | Etapa de build usa exatamente o script existente |
| Zero assets externos / renderização procedural | Intocado — bundle atual já é 100% procedural |
| `src/mcp/` nunca entra no bundle web (JS/TS) | Estrutural (`tsconfig.json` exclui `src/mcp/`); apenas os assets estáticos de download em `public/mcp/` são gerados (`npm run build:mcp`) e copiados para `dist/mcp/` para `TopBar.ts` |

**Resultado**: PASS (sem violações; nada a justificar em Complexity Tracking).

## Project Structure

### Documentation (this feature)

```text
specs/025-github-pages-deploy/
├── plan.md              # Este arquivo
├── research.md          # Fase 0
├── data-model.md        # Fase 1
├── quickstart.md        # Fase 1
├── contracts/
│   └── deploy-workflow.md  # Contrato do pipeline (gatilhos, gates, política)
├── checklists/
│   └── requirements.md
└── spec.md
```

### Source Code (repository root)

```text
.github/
└── workflows/
    └── deploy-pages.yml   # NOVO — push(main) + workflow_dispatch → test → build → Pages

vite.config.ts             # ALTERADO — adicionar base: './' (FR-006)
```

Nenhuma outra alteração de código-fonte. `package.json`, `index.html`, `src/` permanecem intactos.

**Structure Decision**: Projeto único existente (Vite + TS); a feature acrescenta apenas o diretório `.github/workflows/` e uma propriedade no config do Vite. Sem novas pastas em `src/`.

## Complexity Tracking

> Preenchido apenas se o Constitution Check tiver violações — nenhuma (ver acima).