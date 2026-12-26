# Tasks: Mapa de Calor de Explosões (feature 020)

**Input**: Design documents from `specs/020-burst-heatmap/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/mcp-get-heatmap.md, quickstart.md

**Tests**: A camada pura `src/show/*` exige cobertura Vitest (convenção do repo) e a spec exige paridade bit a bit web↔MCP (SC-002) — os testes RED fazem parte das fases abaixo.

**Organização**: tarefas agrupadas por user story (US1 mapa global + overlay, US2 mapa temporal por seleção, US3 paridade MCP).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos distintos, sem dependência de tarefa incompleta)
- Gates por tarefa: `PATH="$HOME/.local/node/bin:$PATH" npm run build` + suíte(s) afetada(s); tarefas que tocam `src/mcp/` ou `src/show/` rodam também `npm run typecheck:mcp` + `npm run build:mcp` antes dos testes (par da skill pyrolab-spec-workflow).

## Convenções desta feature

- Branch de trabalho: `020-burst-heatmap` (já cortada de `main` na T001); nenhum commit em `main`.
- Commit por tarefa (ou grupo lógico fechado): `T0NN: <pt-BR resumo>`, com `[X]` nesta linha no mesmo batch.
- Tarefas RED (`tests/`): só marcar `[X]` quando a falha for atribuível à implementação AUSENTE (módulo não resolvido ou assert de comportamento), não a bugs do próprio builder do teste.
- Lógica pura em `src/show/BurstHeatmap.ts` com Vitest; fiação em `src/ui/`/`src/main.ts` validada pelo gate de navegador do quickstart.
- Nada entra em `ShowStore`, undo ou `.fw` (estado efêmero de UI — Assumptions da spec); a matriz legada v1–v9 fica intocada por construção.

---

## Phase 1: Setup

**Purpose**: confirmar o estado da branch e dos artefatos antes de implementar.

- [ ] T001 Verificar `git branch --show-current` = `020-burst-heatmap` e árvore limpa (único untracked esperado: `specs/017-session-autosave-restore/` — NÃO stagear). Artefatos da feature já commitados em 1ae4d36/27a797b/050d57c; nenhum commit novo necessário nesta tarefa.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: módulo puro de cálculo do mapa — compartilhado por TODAS as stories (UI e MCP).

**⚠️ CRÍTICO**: nenhuma story começa antes desta fase.

- [ ] T002 RED — criar `tests/unit/burst-heatmap.test.ts` cobrindo os invariantes do data-model §HeatmapGrid/§HeatmapResult e as decisões R1–R4/Q6: (a) conservação de peso do splat 5×5 (soma do calor = `cueCount`, inclusive na borda); (b) determinismo — mesmo `(project, scope)` ⇒ grade e `cells` idênticos; (c) camadas `kind === 'audio'` excluídas em todos os escopos (FR-010); (d) escopo padrão filtra camadas ocultas, `includeHiddenLayers: true` as inclui (Q3), `cueIds` explícitos ignoram visibilidade; (e) filtro temporal pela detonação — `startSec + estimateAscentDuration(type, y)` com `mine` = subida 0 (R2); (f) `cueIds: []` ou inexistentes ⇒ erro (`cueIds: undefined` = global); (g) normalização de profundidade da vista topo contra `LAUNCH_DEPTH_LIMITS`; (h) piso mínimo de normalização Q6 (`normMax = max(maxHeat, 4 * HEATMAP_SINGLE_CUE_PEAK)` ⇒ explosão isolada tem `heat / normMax <= 0.25`); (i) sanidade de desempenho (200 cues em < 100 ms, SC-001). Construtores mínimos de projeto/camada/cue reusando os builders existentes de `tests/unit/show-store.test.ts`. Falhas devem ser atribuíveis à AUSÊNCIA do módulo. Gate: vitest falha por resolução de módulo ausente.
- [ ] T003 Implementar `src/show/BurstHeatmap.ts` (GREEN de T002): tipos `BurstPoint`, `HeatmapScope`, `HeatmapGrid` (buffer interno reutilizável) e `HeatmapResult` (saída esparsa) conforme `data-model.md`, citando e validando todos os campos canônicos: `BurstPoint.cueId` (id existente), `BurstPoint.nx`/`BurstPoint.ny` (clampados por `SHOW_LIMITS`, finitos), `BurstPoint.depthCm` (∈ 250..100000 via cascata `resolveCueLaunchDepth`/`resolveCueBurstDepth`), `BurstPoint.detonationSec` (≥ 0, `mine` = 0), `HeatmapScope.view` (`'front' | 'top'`), `HeatmapScope.includeHiddenLayers` (`boolean`, default `false`), `HeatmapScope.cueIds` (`string[]?`, `undefined` = global, `[]` = erro), `HeatmapScope.timeRangeSec` (`{start, end}?`), `HeatmapGrid.width` (`HEATMAP_GRID_W = 96`), `HeatmapGrid.height` (`HEATMAP_GRID_H = 54`), `HeatmapGrid.heat` (`Float32Array(96*54)` reutilizável via parâmetro opcional de buffer), `HeatmapGrid.maxHeat`, `HeatmapGrid.normMax` e `HeatmapGrid.cueCount`. Constantes `HEATMAP_SPLAT_RADIUS = 2` (kernel radial 5×5 com `w = max(0, 1 - dist / (R + 1))` renormalizado dentro da grade para soma exata `1.0` por cue; sem box-blur), `HEATMAP_SINGLE_CUE_PEAK` e `HEATMAP_MIN_MAX_HEAT = 4 * HEATMAP_SINGLE_CUE_PEAK` (Q6). Funções `computeBurstPoints(project, scope)`, `computeBurstHeatmapGrid(project, scope, reuseBuffer?)` e `computeBurstHeatmap(project, scope, reuseBuffer?)` → `{ view, grid: { width, height }, cells: [x,y,heat][], maxHeat, normMax, cueCount }` (R3/R5). Reusar imports existentes (`RocketTrajectory` não é necessário — R1: explosão ocorre em `cue.x/cue.y`). Gate: T002 verde + `npm run build` + par `typecheck:mcp`/`build:mcp`.

**Checkpoint**: módulo puro pronto; stories (UI e MCP) podem começar.

---

## Phase 3: User Story 1 — Mapa de calor global do show (Priority: P1) 🎯 MVP

**Goal**: toggle discreto na barra superior liga um overlay translúcido no palco com a grade global (escopo padrão "somente camadas visíveis" + opção "todas as camadas"), vistas frontal/topo, rampa transparente → azul → roxo → amarelo → laranja → vermelho.

**Independent Test**: quickstart §2 — show com ≥ 10 fogos em 2–3 regiões; toggle liga/desliga sem resíduo; alternância de vista e de escopo recalcula; < 100 ms para 200 cues (SC-001).

### Implementation for User Story 1

- [ ] T004 [P] [US1] Criar `src/ui/HeatmapOverlay.ts`: recebe `HeatmapResult` (`{ view, grid, cells, maxHeat, normMax, cueCount }`) e desenha a rampa FR-003 usando `intensity = clamp(heat / normMax, 0, 1)` (Q6 — explosões isoladas ficam frias em azul/roxo). Na vista **frontal**, `<canvas>` 2D sobre o palco (`pointer-events: none`) travado no plano canônico 2D de referência, independente da posição/ângulo da Câmera 3D (Q8). Na vista de **topo**, painel/minimapa compacto translúcido em um canto do palco com eixos rotulados (`Largura` × `Profundidade`), mantendo o céu visível atrás (Q7). Quando `maxHeat === 0`, canvas 100% transparente + indicador discreto `"Sem dados"` (Edge Case da spec); desligar limpa e oculta tudo (SC-005). Sem `store.subscribe` aqui — só render puro. Gate: `npm run build`.
- [ ] T005 [P] [US1] Toggle "Mapa de calor" na `src/ui/TopBar.ts` + popover pequeno com vista (Frontal/Topo) e escopo (Somente visíveis/Todas as camadas), rótulos pt-BR, estilo minimalista discreto espelhando os popovers existentes da TopBar; estado local efêmero (`enabled`, `view`, `includeHiddenLayers`) com callbacks para a fiação. Gate: `npm run build`.
- [ ] T006 [US1] Fiação em `src/main.ts` (depende de T004+T005): instanciar o overlay apenas no modo `builder` (`setAppMode`, ~L1715); `store.subscribe` → recalcular via `computeBurstHeatmap(project, scope, reuseBuffer)` quando cues/camadas/visibilidade mudarem (nunca no loop `animate` — R6); manter o buffer `Float32Array` pré-alocado/reutilizado entre recalculos (zero GC no editor); garantir que o overlay frontal permaneça fixo no plano canônico 2D mesmo ao girar a Câmera 3D (Q8) e que overlay (frontal ou minimapa topo) + controle sejam suprimidos quando a HUD estiver recolhida (`#app.depth-drag-active` / `#app.camera-mode-active`, FR-011), preservando estado local ao restaurar. Gate: build + gates de navegador do quickstart §2 (SC-001, SC-003, SC-005 — sessão de navegador nomeada, asserts DOM programáticos + screenshots com caminhos reportados, convenção da skill).

**Checkpoint**: US1 funcional e testável isoladamente (MVP).

---

## Phase 4: User Story 2 — Mapa temporal localizado via seleção (Priority: P1)

**Goal**: com o toggle ligado, a seleção múltipla na timeline restrige o mapa aos fogos selecionados (ignorando visibilidade de camada); limpar a seleção volta ao global.

**Independent Test**: quickstart §3 — marquee sobre 3 blocos ⇒ mapa só com as 3 explosões; limpeza da seleção ⇒ volta ao global automaticamente.

### Implementation for User Story 2

- [ ] T007 [US2] Prioridade de seleção em `src/main.ts` + cobertura extra em `tests/unit/burst-heatmap.test.ts` (depende de T003, T006): quando `project.view.selectedCueIds` não vazio, preencher `HeatmapScope.cueIds` (ignora visibilidade — cenário US2#3 da spec; regra canônica no data-model §HeatmapScope); seleção vazia passa `HeatmapScope.cueIds = undefined` ⇒ global; recalcular em mudança de seleção (o mesmo `store.subscribe` já a cobre — confirmar). Adição específica: teste novo no arquivo de T002 cobrindo exatamente essa precedência via `computeBurstHeatmap`. Gate: suíte verde + build + quickstart §3 no navegador.

**Checkpoint**: US1 e US2 funcionais independentemente.

---

## Phase 5: User Story 3 — Consumo programático via MCP (Priority: P2)

**Goal**: tool `get_heatmap` com paridade bit a bit com o app web (mesma função pura), validação estrita e erros acionáveis.

**Independent Test**: quickstart §4 — `get_heatmap {view:"front"}` vs. cálculo web idêntico; erros para `cueIds` inexistentes e janela invertida.

### Tests for User Story 3

- [ ] T008 [US3] RED — estender `tests/unit/mcp-server-tools.test.ts`: registro da tool #20 `get_heatmap`; recusa de `HeatmapScope.view` fora do enum, `HeatmapScope.includeHiddenLayers` não booleano (sem `null`), `HeatmapScope.cueIds` vazios/inexistentes (lista os inválidos no hint), `HeatmapScope.timeRangeSec` com `start > end`/NaN; formato esparso da resposta (`cells` só com heat > 0 ordenado por (y,x), `maxHeat`, `normMax`, `cueCount`); paridade chamando `computeBurstHeatmap` diretamente. Atualizar NO MESMO LOTE as 3 asserções `toHaveLength(19)` (~L1286, ~L1353, ~L2042) e o título "(19 tools)" (~L1351) para 20 — convenção do repo. Falhas atribuíveis à tool AUSENTE.

### Implementation for User Story 3

- [ ] T009 [US3] GREEN conforme contracts/mcp-get-heatmap.md: handler `getHeatmap` em `src/mcp/ShowSession.ts` (guard de sessão padrão; booleano estrito; sem `null`) + registro em `src/mcp/createMcpServer.ts` com schema zod `{view?, includeHiddenLayers?, cueIds?, timeRangeSec?}` (campos `HeatmapScope.view`, `HeatmapScope.includeHiddenLayers`, `HeatmapScope.cueIds`, `HeatmapScope.timeRangeSec` conforme `data-model.md`) e descrição pt-BR citando a semântica de detonação. Gate: T008 verde + `npm test` + `npm run build` + `typecheck:mcp` + `build:mcp` + `python3 scripts/mcp-stdio-smoke.py --expect-tools 20`.

**Checkpoint**: todas as stories funcionais.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [ ] T010 [P] Correção de drift de contagem de tools: grep `"19 ferramentas"|"19 tools"|tools: 19` repo-wide (`AGENTS.md` L14/L97, `README-MCP.md`, descrições em `src/mcp/createMcpServer.ts`, docs) e atualizar para 20 no mesmo batch; regenerar bundle se código mudou.
- [ ] T011 Executar a validação completa do quickstart.md (gates automatizados §1 + cenários de navegador §2–§5 numa sessão nomeada, screenshots com caminhos reportados ao usuário) e anexar `## Registro de validação` datado em quickstart.md mapeando cada SC/cenário ao mecanismo que o verificou, listando pendências honestas de cenários não exercitados — só então marcar os checkboxes dos critérios.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: imediato.
- **Foundational (Phase 2)**: T002 → T003 (RED antes do GREEN); BLOCKS todas as stories.
- **US1 (Phase 3)**: após Foundational; T004 ∥ T005, T006 depois de ambos.
- **US2 (Phase 4)**: após T003+T006 (mesma fiação de `main.ts`).
- **US3 (Phase 5)**: após T003 apenas (pode paralelizar com US1/US2 — arquivos distintos).
- **Polish (Phase 6)**: após todas as stories.

### Parallel Opportunities

- T004 ∥ T005 (arquivos distintos: `HeatmapOverlay.ts` vs `TopBar.ts`).
- US3 (T008–T009) pode avançar em paralelo com US1/US2 após T003.
- T010 e T011 são o batch final de fechamento.

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 + Phase 2 (módulo puro testado).
2. Phase 3 (US1) → validar quickstart §2 isoladamente.

### Incremental Delivery

1. Foundational → 2. US1 (MVP!) → 3. US2 → 4. US3 → 5. Polish. Cada story entrega valor sem quebrar as anteriores.

## Notes

- Commit por tarefa com `[X]` no mesmo batch; nunca deixar edições de duas tarefas coexistindo não commitadas (skill pyrolab-spec-workflow).
- Tarefas visuais (T004–T007) só marcam `[X]` após verificação real de navegador com screenshots (gate de convenção da skill).
- `src/show/` e `src/mcp/` sempre em par (`typecheck:mcp` + `build:mcp`) quando tocados.