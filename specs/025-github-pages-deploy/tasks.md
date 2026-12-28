---

description: "Task list for feature 025-github-pages-deploy implementation"
---

# Tasks: Deploy Automático no GitHub Pages

**Input**: Design documents from `specs/025-github-pages-deploy/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/deploy-workflow.md, quickstart.md

**Tests**: Nenhuma suíte de testes nova é criada por esta feature (decisão explícita da spec); validação é por cenários do `quickstart.md` executados no repositório real.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependência de tarefas incompletas)
- **[Story]**: US1–US4 conforme prioridade em spec.md
- Arquivo central desta feature: `.github/workflows/deploy-pages.yml` (tarefas sobre o MESMO arquivo são sequenciais, nunca [P])

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Pré-requisitos operacionais e ajuste de configuração compartilhado.

- [X] T001 Habilitar GitHub Pages no repositório com Source = "GitHub Actions" (configuração manual em Settings → Pages do repo `mrotame/fireworks-project`, conforme pré-requisitos de specs/025-github-pages-deploy/quickstart.md)
- [X] T002 [P] Adicionar `base: './'` ao `defineConfig` em vite.config.ts (FR-006; research.md R4 — assets relativos para o subcaminho `mrotame.github.io/fireworks-project/`)

**Checkpoint**: Build local verde (`npm test` + `npm run build` com `PATH="$HOME/.local/node/bin:$PATH"`); Pages aponta para Actions.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Nenhum pré-requisito adicional além do Setup — o pipeline em si É a User Story 1 (MVP). Nenhuma tarefa bloqueante restante.

**Checkpoint**: Foundation pronta — implementação da US1 pode começar.

---

## Phase 3: User Story 1 - Publicação automática a cada push na main (Priority: P1) 🎯 MVP

**Goal**: Push em `main` dispara pipeline testes → build estático → publicação no Pages, sem intervenção manual (FR-001..FR-004).

**Independent Test**: Push trivial em `main` → execução completa verde em < 10 min → nova versão no ar em https://mrotame.github.io/fireworks-project/ (quickstart.md Cenário 1).

### Implementation for User Story 1

- [X] T003 [US1] Criar `.github/workflows/deploy-pages.yml` com: `permissions` mínimas (`contents: read`, `pages: write`, `id-token: write`), `concurrency` group por ref com `cancel-in-progress: true` (latest-wins — clarification Q1; reflete `Execução da pipeline.canceladaPor` e `Execução da pipeline.resultado=cancelled` de data-model.md), gatilho `on.push.branches: [main]` (constraints canônicas `Execução da pipeline.trigger=push` e `Execução da pipeline.branch` = apenas `main`, data-model.md)
- [X] T004 [US1] No mesmo arquivo, job `build` com `timeout-minutes: 10`: `actions/checkout@v4` → `actions/setup-node@v4` (`node-version: '22'`, `cache: 'npm'` — research R2) → `npm ci` → `npm test` (gate FR-002; falha aborta sem publicar — `Execução da pipeline.statusEtapas` e `Execução da pipeline.sha` de data-model.md) → `npm run build` (gera `Artefato compilado.diretorio` = `dist/` com `Artefato compilado.shaOrigem` e `Artefato compilado.mcpNoBundleJs=false`, preservando `public/mcp/` estático para download da UI) → `actions/upload-pages-artifact@v3` com path `dist/`
- [X] T005 [US1] No mesmo arquivo, job `deploy` com `needs: build`, `timeout-minutes: 5`, `environment: github-pages` e `actions/deploy-pages@v4` (somente publica com build verde; atualiza `Versão publicada.url` e `Versão publicada.shaServido` apenas em `success`; falha/cancel nunca tocam o site — FR-005)
- [X] T006 [US1] Validar no repositório real: push trivial em `main`, observar execução completa, `Versão publicada.shaServido` e versão nova em `Versão publicada.url` (quickstart.md Cenário 1; SC-001/SC-005), e validar pushes consecutivos latest-wins (quickstart.md Cenário 3)

**Checkpoint**: MVP funcional — push → site atualizado automaticamente.

---

## Phase 4: User Story 2 - Commit quebrado nunca chega ao público (Priority: P1)

**Goal**: Falha em testes/build aborta publicação; site permanece na última versão boa; falha visível no repositório; nenhuma pipeline fora de `main` (FR-005, FR-009).

**Independent Test**: Push de teste falhando em `main` → execução `failed`, deploy não roda, URL pública inalterada (quickstart.md Cenário 2).

### Implementation for User Story 2

- [X] T007 [US2] Validar cenário de commit quebrado no repositório real: teste intencionalmente falho em `main` → confirmar execução `failed`, ausência de publicação e site inalterado; reverter e confirmar recuperação (quickstart.md Cenário 2; invariantes 1 e 3 de data-model.md)
- [X] T008 [US2] Verificar em `.github/workflows/deploy-pages.yml` a ausência de gatilhos `pull_request` e de outras branches — só `push: [main]` (+ dispatch na US4) — e validar push em branch temporária sem disparo de pipeline (quickstart.md Cenário 6; FR-009 / clarification Q2)

**Checkpoint**: Segurança do portão de qualidade comprovada.

---

## Phase 5: User Story 3 - Aplicação completa funcionando na URL pública (Priority: P2)

**Goal**: App carrega integralmente no subcaminho do Pages, sem erros de recursos (FR-006).

**Independent Test**: URL pública em aba anônima → console limpo + fluxos principais funcionais (quickstart.md Cenário 4; depende de T002).

### Implementation for User Story 3

- [X] T009 [US3] Validar https://mrotame.github.io/fireworks-project/ em navegador limpo (`Versão publicada.carregamentoOk=true`): zero erros de recursos no console (incluindo links `./mcp/install.md` e `./mcp/pyrolab-mcp.mjs` em `TopBar.ts`) e fluxos principais operantes (criar show, adicionar fogos, Play Show com áudio); se houver caminho quebrado, corrigir `base` em vite.config.ts (FR-006/SC-004)

**Checkpoint**: Conteúdo público confiável.

---

## Phase 6: User Story 4 - Reprocessamento manual sob demanda (Priority: P3)

**Goal**: Gatilho manual repete o fluxo completo sem commit novo (FR-007).

**Independent Test**: "Run workflow" na aba Actions sem commits novos → execução completa verde, site íntegro (quickstart.md Cenário 5).

### Implementation for User Story 4

- [X] T010 [US4] Adicionar gatilho `on.workflow_dispatch` a `.github/workflows/deploy-pages.yml` e validar execução manual completa (quickstart.md Cenário 5; reflete `Execução da pipeline.trigger=workflow_dispatch` de data-model.md)

**Checkpoint**: Todas as stories independentes e funcionais.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T011 [P] Documentar o deploy no AGENTS.md (seção de comandos/infra: workflow, URL pública, pré-requisito Pages=Actions) referenciando specs/025-github-pages-deploy/quickstart.md
- [X] T012 Rodar a validação completa do quickstart.md (Cenários 1–6) + gates locais do AGENTS.md (`npm test` e `npm run build` verdes) antes de fechar a feature

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: imediato; T002 [P] paralela a T001
- **Foundational (Phase 2)**: vazia — sem bloqueio adicional
- **US1 (Phase 3)**: requer T002 (base) e idealmente T001 (Pages habilitado) para o checkpoint
- **US2 (Phase 4)**: requer US1 publicada (para provar "site inalterado")
- **US3 (Phase 5)**: requer T002 + primeira publicação da US1
- **US4 (Phase 6)**: requer arquivo do workflow da US1
- **Polish (Phase 7)**: requer todas as stories

### User Story Dependencies

- US1: independente após Setup. US2 e US3 dependem da primeira publicação da US1 (natureza da feature — não há como validar segurança/subcaminho sem um deploy real). US4 depende apenas do arquivo.

### Within Each User Story

- T003 → T004 → T005 são sequenciais (mesmo arquivo `deploy-pages.yml`); T006 valida o resultado.

### Parallel Opportunities

- T001 ∥ T002 (config de repo vs vite.config.ts)
- T011 ∥ qualquer validação manual de repositório (docs vs execução)
- Tarefas de stories distintas poderiam paralelizar entre devs após a primeira publicação, mas o arquivo compartilhado do workflow impede execução paralela de T003–T005/T008/T010 — manter sequencial.

---

## Parallel Example: Setup

```bash
# Em paralelo (arquivos diferentes):
Task: T001 "Habilitar Pages Source=GitHub Actions (Settings do repo)"
Task: T002 "Adicionar base './' em vite.config.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 (T001 + T002 em paralelo)
2. Phase 3 (T003 → T004 → T005 → T006)
3. STOP e validar: push → versão no ar automaticamente

### Incremental Delivery

1. Setup → base relativa pronta
2. US1 → deploy automático funcionando (MVP)
3. US2 → portão de segurança comprovado
4. US3 → experiência pública verificada
5. US4 → gatilho manual
6. Polish → docs + validação final do quickstart

---

## Notes

- [P] = arquivos diferentes e sem dependência pendente
- Tarefas sobre `.github/workflows/deploy-pages.yml` nunca recebem [P] (mesmo arquivo)
- Nenhum teste automatizado novo: validação = cenários do quickstart no repo real + gates locais do AGENTS.md
- Commit após cada tarefa ou grupo lógico

## Phase 8: Convergence

- [X] T013 Review and justify the unrequested `npm run build:mcp` step (`Build MCP standalone bundle (test fixture, gitignored)`) in `.github/workflows/deploy-pages.yml` (lines 31–32) — required on clean CI checkouts because `dist-mcp` and `public/mcp/pyrolab-mcp.mjs` are gitignored while `tests/unit/mcp-standalone.test.ts` and `TopBar.ts` depend on `public/mcp/pyrolab-mcp.mjs` — and reconcile `plan.md`, `contracts/deploy-workflow.md`, `research.md`, and `FR-002`/`FR-008` docs if kept per `contracts/deploy-workflow.md` (Etapas e gates) / `plan.md` (unrequested)
