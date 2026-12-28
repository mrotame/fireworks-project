# Tasks: Otimização de Tokens e Lotes do Servidor MCP (Feature 024)

**Input**: Design documents from `specs/024-mcp-token-optimization/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: FR-018 exige cobertura de testes automatizados — cada fase de user story inclui tarefa RED (test-first) antes da implementação. Padrão do repositório: Vitest em `tests/unit/`; tasks que tocam `src/mcp/` ou `src/show/` devem re-rodar `npm run typecheck:mcp` + `npm run build:mcp` (bundle estático exercitado por `tests/unit/mcp-standalone.test.ts`).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos distintos, sem dependência de tarefas incompletas)
- **[Story]**: US1..US5 conforme spec.md
- Caminhos exatos do repositório (projeto único: `src/`, `tests/` na raiz)

---

## Phase 1: Setup

**Purpose**: Preparar branch e registrar os artefatos da feature.

- [X] T001 Cortar a branch `024-mcp-token-optimization` de `main` atualizada (`git checkout -b 024-mcp-token-optimization main`) e commitar os artefatos de spec/plan pendentes (`specs/024-mcp-token-optimization/spec.md` modificado + `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`, este `tasks.md`) como lotes lógicos (`Spec 024: …`, `Plano 024: Phase 0/1 — …`, `Tasks 024: …`), mantendo a árvore limpa entre lotes; não stage `.specify/feature.json` (gitignored)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Infraestrutura pura reutilizada por todas as histórias — summarizers testados e dispatcher interno de tools.

⚠️ CRITICAL: Nenhuma user story começa antes desta fase.

- [X] T002 [P] RED: criar `tests/unit/tool-summarizers.test.ts` cobrindo as funções puras que ainda não existem: dedup de avisos preservando ordem truncado em 10 com `warningsTotal` total (`data-model.md WriteSummary.warnings`/`WriteSummary.warningsTotal`), `firstId`/`lastId` na ordem da chamada (`data-model.md WriteSummary.firstId`/`WriteSummary.lastId`), tabela colunar com colunas canônicas vs. projeção `fields` na ordem pedida (`data-model.md CompactCueTable.columns`/`CompactCueTable.rows`) e envelope de batch nos três estados (`data-model.md BatchResultEnvelope.status` = `ok`|`partial`|`error`). Testes devem FALHAR por ausência do módulo
- [X] T003 Implementar `src/mcp/ToolSummarizers.ts` (módulo puro, sem DOM/zod) satisfazendo T002: `summarizeWriteResult` (`data-model.md WriteSummary.ok`, `WriteSummary.tool`, `WriteSummary.affectedCount`, `WriteSummary.revision`, `WriteSummary.context`, `WriteSummary.warningsTotal`, `WriteSummary.warnings`, `WriteSummary.firstId`, `WriteSummary.lastId` — `firstId`/`lastId` omitidos quando `affectedCount === 0`), dedup de avisos (≤10 únicos + contagem total), `compactCueTable` (`data-model.md CompactCueTable.columns`, `CompactCueTable.rows`) com as chaves reais de `InspectedCueDetail` e helper do envelope de batch (`data-model.md BatchResultEnvelope.status`, `BatchResultEnvelope.completedCount`, `BatchResultEnvelope.totalCount`, `BatchResultEnvelope.results`, `BatchStepResult.index`, `BatchStepResult.ok`, `BatchStepResult.result`, `BatchStepResult.error`); GREEN via `npx vitest run tests/unit/tool-summarizers.test.ts`
- [X] T004 [P] Refatorar `src/mcp/createMcpServer.ts` extraindo, por tool registrada, um invocador puro `async (args) => data` num mapa interno de registro (research.md R2), com os `registerTool` apenas embrulhando o invocador com try/catch + `formatMcpJsonResult`/`formatMcpErrorResult`; sem mudança de comportamento — suíte `tests/unit/mcp-server-tools.test.ts` verde como gate

**Checkpoint**: Base pronta — histórias podem começar.

---

## Phase 3: User Story 1 - Retorno compacto nas escritas (Priority: P1) 🎯 MVP

**Goal**: As 4 tools de escrita devolvem resumo enxuto por padrão (`responseMode: "summary"`), formato atual íntegro em `"full"`; teto de `add_cues` sobe 200→500.

**Independent Test**: Quickstart cenário 1 — `add_cues` com 300 cues sem `responseMode`: resposta contém `affectedCount=300`, ≤10 avisos únicos, `firstId`/`lastId`, sem array de cues e ≥70% menor que a variante `responseMode: "full"` (idêntica ao formato antigo).

- [X] T005 [P] [US1] RED: adicionar em `tests/unit/mcp-server-tools.test.ts` casos para as 4 tools de escrita sem `responseMode` → envelope summary conforme `data-model.md WriteSummary` (campos §1); com `responseMode: "full"` → payload idêntico ao atual; avisos repetidos deduplicados ≤10 com contagem total; `add_cues` com 500 cues aceito (medindo redução ≥70% em caracteres vs. `"full"` para SC-001) e 501 recusado citando o limite
- [X] T006 [US1] Subir o teto de `add_cues` de 200 para 500 em `src/mcp/ShowSession.ts` (guard `input.cues.length > 200` + mensagens) e nas descrições em `src/mcp/createMcpServer.ts` (strings `1..200` nas linhas ~883 e ~960); validar com T005
- [X] T007 [US1] Adicionar `responseMode` (`enum ["summary","full"]`, padrão `"summary"`) ao inputSchema das 4 tools de escrita em `src/mcp/createMcpServer.ts` e rotear a serialização via `ToolSummarizers` (campos de `data-model.md WriteSummary.ok`, `WriteSummary.tool`, `WriteSummary.affectedCount`, `WriteSummary.revision`, `WriteSummary.context` com `layerId` quando aplicável, `WriteSummary.warningsTotal`, `WriteSummary.warnings`, `WriteSummary.firstId`, `WriteSummary.lastId`; `full` = retorno integral atual, FR-003); rodar `npm run typecheck:mcp` + `npm run build:mcp` + suíte afetada

**Checkpoint**: US1 funcional e testável isoladamente (MVP).

---

## Phase 4: User Story 2 - Construção do show em uma única requisição (Priority: P1)

**Goal**: Nova tool `batch_execute` encadeando até 100 operações de domínio/arquivo/catálogo em uma requisição.

**Independent Test**: Quickstart cenário 2 — um único `batch_execute` (create_show → manage_layer → compose_choreography) produz show idêntico ao passo a passo, com `status: "ok"`; recursão e ferramentas de ponte recusadas antes de qualquer mutação.

- [X] T008 [P] [US2] RED: adicionar em `tests/unit/mcp-server-tools.test.ts` casos para `batch_execute`: todas válidas → `status:"ok"` com `completedCount/totalCount` (`data-model.md BatchResultEnvelope.completedCount`) e resultados indexados; erro no meio com `stopOnError:true` (padrão) → anteriores aplicadas, posteriores não executam, índice + mensagem exata da que falhou (`data-model.md BatchStepResult.error`); status `partial`/`error`; lista vazia e >100 itens recusados (`data-model.md BatchOperation`, limite 1..100); `batch_execute` aninhado recusado (`data-model.md BatchOperation.tool` — allowlist); ferramentas de ponte (`sync_to_browser`, `pull_from_browser`, `control_browser_preview`, `get_live_bridge_status`) recusadas; `responseMode` explícito do passo prevalece sobre o do lote
- [X] T009 [US2] Implementar a tool `batch_execute` em `src/mcp/createMcpServer.ts`: mapa estático `BATCHABLE_TOOLS` (allowlist com as **16** tools permitidas: 13 de domínio + `open_fw_show`/`save_fw_show`/`get_pyrolab_catalog`; research.md R3), entrada conforme `data-model.md BatchOperation.tool`, `BatchOperation.args`, `BatchOperation.responseMode`, execução sequencial via os invocadores de T004, `stopOnError` padrão `true`, `responseMode` do lote como padrão dos passos (explícito do passo prevalece — clarification), envelope via `ToolSummarizers` (`data-model.md BatchResultEnvelope.status`, `BatchResultEnvelope.completedCount`, `BatchResultEnvelope.totalCount`, `BatchResultEnvelope.results`, `BatchStepResult.index`, `BatchStepResult.ok`, `BatchStepResult.result`, `BatchStepResult.error`); leitura no batch segue research.md R9; gates: `npm run typecheck:mcp` + `npm run build:mcp` + suíte
- [X] T010 [US2] Atualizar a contagem de tools 20→21 em TODAS as formas grepadas repo-wide (`toHaveLength(20)`, `toBe(20)` em `tests/unit/mcp-standalone.test.ts` linhas ~67/~110, strings `(20 tools)` em títulos de teste em `tests/unit/mcp-server-tools.test.ts`) + smoke `python3 scripts/mcp-stdio-smoke.py --expect-tools 21`; rodar a suíte COMPLETA antes do commit (falhas do bundle standalone só aparecem no run total)

**Checkpoint**: US1 e US2 independentes.

---

## Phase 5: User Story 3 - Atualização heterogênea em lote de cues (Priority: P2)

**Goal**: `update_cues` aceita lista `updates` de até 500 pares `{cueId, patch}` com validação atômica.

**Independent Test**: Quickstart cenário 3 — 500 patches distintos aplicados em uma requisição; variante com cueId inexistente no índice 7 não muta nada e aponta índice+cueId; mistura com `patch`/`cueIds`/`filter` recusada.

- [X] T011 [P] [US3] RED: adicionar em `tests/unit/mcp-server-tools.test.ts` casos: 500 pares válidos aplicados em 1 chamada (`data-model.md CueUpdateItem`, limite 500); item com cueId inexistente → zero mutação + erro com índice e cueId; cueId duplicado na lista recusado atômico; mistura `updates` + `cueIds|filter|patch` recusada por ambiguidade antes de mutar; `updates` > 500 recusa citando o limite
- [X] T012 [US3] Implementar em `src/mcp/ShowSession.ts` (`updateCues`) o modo `updates` (`data-model.md CueUpdateItem.cueId`, `CueUpdateItem.patch`) em duas fases — fase 1 resolve/valida TODOS os pares reutilizando os validators existentes de patch (inclui unicidade de cueId) acumulando erro com índice; qualquer falha ⇒ zero mutação + `McpDomainError`; fase 2 aplica reaproveitando o caminho de patch atual (research.md R4); adicionar `updates` ao inputSchema + recusa de ambiguidade em `src/mcp/createMcpServer.ts`; gates: `typecheck:mcp`/`build:mcp` + suíte

**Checkpoint**: US1–US3 independentes.

---

## Phase 6: User Story 4 - Leitura global compacta com projeção (Priority: P2)

**Goal**: `inspect_show` ganha `format: "compact"` (tabela `columns`+`rows`, teto `limit` 2500) e projeção `fields` nos dois formatos.

**Independent Test**: Quickstart cenário 4 — show com 1000+ cues lido em 1 requisição via `format:"compact"` + `fields`, payload ≥60% menor que JSON; campo desconhecido → erro citando o campo; chamada legada idêntica à atual.

- [X] T013 [P] [US4] RED: adicionar em `tests/unit/mcp-server-tools.test.ts` casos: show 1000+ cues com `format:"compact"` + `limit` 2500 → tabela única (`data-model.md CompactCueTable.columns`/`CompactCueTable.rows`) e payload ≥60% menor que JSON (SC-002); `limit` > 2500 recusado só em compact, `"json"` mantém teto 500 (`data-model.md CompactCueTable.limit`); `fields` com campo desconhecido → erro listando o campo sem serializar nada; `fields` em `"json"` filtra propriedades por cue; `includeCues: false` omite `columns`/`rows`; chamada legada (sem `format`/`fields`) byte-idêntica à atual
- [X] T014 [US4] Implementar em `src/show/ShowDiagnostics.ts` opção `maxLimit` (padrão `500`, aceitando até `2500`) em `inspectShow`, e em `src/mcp/createMcpServer.ts` (handler de `inspect_show`): `format` (`"json"` padrão) e `fields` no inputSchema; validação única de campos contra a lista canônica de `ToolSummarizers` (chaves reais de `InspectedCueDetail`) antes da leitura; serialização tabular via `compactCueTable` (`data-model.md CompactCueTable.columns`, `CompactCueTable.rows`, omitidos quando `includeCues: false`); ramificação do teto de `limit` (`data-model.md CompactCueTable.limit`: 2500 compact / 500 json); demais seções da inspeção inalteradas; gates: `typecheck:mcp`/`build:mcp` + suíte

**Checkpoint**: US1–US4 independentes.

---

## Phase 7: User Story 5 - Retrocompatibilidade total (Priority: P1)

**Goal**: Cliente legada sem parâmetros novos inalterada além do padrão documentado `responseMode: "summary"`; contrato público sincronizado.

**Independent Test**: Quickstart cenário 5 — suíte legada verde sem mudanças de contrato (exceto contagem e envelopes summary); diff de `pyrolab_mcp_spec.md` cobre todos os parâmetros novos, limites (500/500/100/2500) e a mudança de padrão.

- [X] T015 [P] [US5] Sincronizar `pyrolab_mcp_spec.md`: 21 tools (nova `batch_execute` com contrato de `contracts/mcp-batch-execute.md`), `responseMode` nas 4 escritas com o novo padrão `"summary"` documentado explicitamente como única quebra intencional, `updates` em `update_cues`, `format`/`fields` em `inspect_show`, limites 500 cues / 500 updates / 100 operações / 2500 compact (FR-016/FR-017)
- [X] T016 [US5] Verificação de retrocompatibilidade: rodar a suíte completa e comparar comportamento legada-vs-baseline nos contratos `full`/`json` (mesmas mutações, mesmos erros — cenários US5 da spec); corrigir divergências não intencionais; gate: `npm test` completo verde

**Checkpoint**: Todas as histórias funcionam independentemente.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T017 [P] Atualizar contagem de ferramentas MCP (20→21) e mencionar a otimização na linha correspondente de `AGENTS.md`; sweep de scripts estrangeiros nos artefatos (`grep -nP '[\x{4e00}-\x{9fff}\x{3040}-\x{30ff}]' specs/024-mcp-token-optimization/`) e no código tocado
- [X] T018 Executar a validação completa do quickstart.md (gates: `npm test`, `npm run build`, `npm run typecheck:mcp`, `npm run build:mcp`, smoke stdio) e anexar seção datada `## Registro de validação` em `quickstart.md` mapeando cada cenário/critério SC ao mecanismo que o verificou, listando pendências honestas de verificação manual

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup (Phase 1): imediato — cortada a partir de `main` atual
- Foundational (Phase 2): bloqueia TODAS as user stories
- US1/US2/US3/US4: após Foundational; independentes entre si (arquivos sobrepostos apenas em `createMcpServer.ts`/testes — sequenciar se no mesmo working tree)
- US5: após US1–US4 (verificação transversal + docs finais)
- Polish: após todas as histórias desejadas

### Within Each Story

- Testes RED primeiro e FALHANDO por ausência da implementação (nunca por bug do próprio builder do teste)
- Implementação → gates (`typecheck:mcp`/`build:mcp` quando tocar `src/mcp/`) → commit por tarefa

### Parallel Opportunities

- T002 ∥ T004 (arquivos distintos); T003 após T002
- Tarefas RED de fases distintas ([US1] T005, [US2] T008, [US3] T011, [US4] T013) em paralelo se stories forem paralelizadas
- T015 ∥ qualquer verificação de código

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 + Phase 2 → base pronta
2. Phase 3 (US1) → validar isoladamente (cenário 1 do quickstart) → demo

### Incremental Delivery

US1 (MVP) → US2 → US3 → US4 → US5/polish; cada história entrega valor sem quebrar as anteriores (contrato `full` preservado).

---

## Notes

- Commit por tarefa (`T0NN: <pt-BR resumo>`), marcando `[X]` no mesmo batch do gate verde
- Tasks que tocam `src/mcp/` SEMPRE re-rodam `typecheck:mcp` + `build:mcp` antes dos testes (bundle estático)
- Verificação final de contagem de tools: grep por `toHaveLength(\d+)`, `toBe(\d+)`, `\(\d+ tools\)` e `--expect-tools` — nunca assumir uma forma só


---

## Phase 9: Convergence

- [X] T019 [US2] Default `format: "compact"` for `inspect_show` steps inside `batch_execute` in `src/mcp/createMcpServer.ts` when effective `stepMode` is `"summary"` and `args.format` is omitted, preserving explicit `args.format`, and add a unit test in `tests/unit/mcp-server-tools.test.ts` per `research.md R9` / `T009` (partial)
- [X] T020 Update `AGENTS.md` to record the 21 MCP tools count and briefly note the Feature 024 token/batch optimization per `T017` (partial)
