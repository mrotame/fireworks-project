---

description: "Task list for feature 013 — Camadas como Faixas com Miniatura Visual e Seleção Explícita para Cópia"
---

# Tasks: Camadas como Faixas com Miniatura Visual e Seleção Explícita para Cópia (013)

**Input**: Design documents from `/specs/013-layer-snapshot-selection/`

**Prerequisites**: plan.md (required), spec.md (required, com Clarifications Session 2026-12-23), research.md (R1–R8), data-model.md, contracts/layer-thumbnails.md, contracts/layer-selection-copy.md, quickstart.md (cenários A/B/C)

**Nota de empilhamento (dependência 012)**: esta feature é incrementação direta da `012-clipboard-layer-tabs` (ainda não mesclada em `main`); a branch `013-layer-snapshot-selection` foi cortada dela. Os FRs da 012 referenciados (FR-003, FR-008, FR-018, FR-019, FR-024, FR-026) permanecem válidos, exceto o gatilho de cópia de camada inteira, aqui refinado (FR-008). TODO o desenvolvimento acontece na branch `013-layer-snapshot-selection` — nunca na `main`.

**Tests**: o quickstart.md (cenário C4) e o data-model.md tornam os testes Vitest do módulo puro normativos (`tests/unit/layer-thumbnails.test.ts`). Wiring de DOM (`src/ui/`, `src/main.ts`) não tem harness de teste neste repo — é verificado por gate visual de browser (dev server + sessão nomeada, assertivas de DOM programático como ground truth, screenshots salvos com caminhos absolutos reportados; só marcar `[x]` após verificação em estado real).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: fase de user story (US1 = miniaturas, US2 = seleção explícita/Ctrl+C); fases Setup/Foundational/Polish não levam label
- Caminhos exatos nas descrições

## Path Conventions

Projeto único (SPA Vite): `src/`, `tests/unit/` na raiz do repo. Domínio puro em `src/show/` (compartilhado com o servidor MCP via `tsconfig.mcp.json`); DOM em `src/ui/` + orquestração em `src/main.ts`; estilos no bloco de feature de `src/style.css`.

## Verificação obrigatória por task (convenção do repo)

Ao final de cada task: `PATH="$HOME/.local/node/bin:$PATH" npm run build` verde + o arquivo de teste afetado (`npm test -- <arquivo>`). Commit por task (ou grupo lógico apertado) com mensagem `T0NN: <pt-BR resumo>` e `[X]` no tasks.md no mesmo batch — árvore limpa entre tasks. A suíte completa tem asserção de orçamento de timing que pode estourar sob carga paralela: re-rodar o arquivo isolado antes de tratar como regressão. Tasks que tocam `src/show/` também passam por `npm run typecheck:mcp`; nenhuma task adiciona/altera tool MCP, então `build:mcp` só é exigido na verificação de fronteira (T014).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: baseline verde antes de qualquer mudança.

- [ ] T001 Registrar baseline verde na branch `013-layer-snapshot-selection`: rodar `npm test`, `npm run build`, `npm run typecheck:mcp && npm run build:mcp`; confirmar `git status` limpo e anotar a contagem de tools assertada em `tests/unit/mcp-standalone.test.ts` (asserção que falha stale contra bundle antigo). Sem alteração de código.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: módulo puro de geometria das miniaturas — pré-requisito bloqueante do US1 (FR-001..FR-004); vive em `src/show/` (domínio compartilhado com MCP), TDD: testes primeiro (devem falhar), depois implementação.

- [ ] T002 Criar `src/show/LayerThumbnails.ts` (módulo puro novo, sem DOM/Three.js) conforme contracts/layer-thumbnails.md §1 e research R5: tipos `LayerThumbMark { startSec, durationSec, colorHex }`, `buildLayerThumbMarks(project, layerId)` e `layerThumbFingerprint(marks): string`. Campos com restrições canônicas — citar data-model.md Entidade 2 (`LayerThumbMark.startSec`: clamp `[0, project.settings.durationSec]` a partir de `cue.startTime`; `LayerThumbMark.durationSec`: `resolveCueTiming(cue).totalDurationSec`, > 0 por contrato do timing, clamp na borda do show; `LayerThumbMark.colorHex`: `resolveCueColorHex(type, colorPalette, customColorHex)`, hex sólido — quirk documentado: paleta `random` resolve para `#ffffff`; proibido `resolveCueSwatchCss`). Agrupamento cue→camada via mapa `trackId → layerId` construído uma vez por chamada; saída ordenada por `startSec` ascendente (estável); fingerprint determinístico com quantização ≥ 2 casas decimais (data-model.md Entidade 3). NÃO usar `view.zoomPxPerSec`. Proibido `any`.
- [ ] T003 Criar `tests/unit/layer-thumbnails.test.ts` (Vitest) cobrindo: frações do eixo global (`startSec / project.settings.durationSec`), clamps de borda, cor efetiva (incl. quirk `random → #ffffff`), agrupamento trackId→layerId, ordenação estável por startSec, camada sem cues ⇒ array vazio, determinismo e sensibilidade do fingerprint (muda com qualquer start/duration/cor; mesma entrada ⇒ mesma string). Restrições citadas em data-model.md Entidade 2 (`LayerThumbMark.startSec`, `.durationSec`, `.colorHex`) e Entidade 3 (fingerprint). Rodar em vermelho antes de T002 fechar; verde após.

**Checkpoint**: `npm test` verde com o novo arquivo; `npm run typecheck:mcp` verde (`src/show/` é incluído no tsconfig MCP); `npm run build` verde. Base pronta para render e para as stories.

---

## Phase 3: User Story 1 — Identificação rápida de camadas por miniatura visual (Priority: P1) 🎯 MVP

**Goal**: cada tab da barra de camadas vira cartão compacto com nome + miniatura ("quadradinho") derivada do conteúdo temporal da camada, recalculada imediatamente após qualquer alteração — inclusive mudança da duração total do show (clarify Q2).

**Independent Test** (spec US1): montar show com 5+ camadas de conteúdos distintos; confirmar nome + miniatura coerente por camada sem ativá-las; editar (mover/criar/excluir/desfazer) e confirmar atualização imediata; camada vazia e oculta renderizam estados discretos próprios.

### Implementation for User Story 1

- [ ] T004 [US1] Reestruturar o render de `src/ui/LayerTabsBar.ts` conforme contracts/layer-thumbnails.md §2–§3 e research R6/R7: (a) cada tab vira cartão em duas linhas — linha 1 nome (+ badge olho-off existente da 012), linha 2 contêiner `.ltb-thumb`; (b) passe único O(cues) que agrupa cues por camada, computa marks via `buildLayerThumbMarks` e roda **independentemente** do early-return da assinatura estrutural de tabs; (c) diff por chave `project.settings.durationSec + fingerprint(marks)` por camada — mudar a duração total do show reescala todas as miniaturas mesmo sem alteração de conteúdo (clarify Q2 / spec US1 cenário 7; data-model.md Entidade 3, linha "Eixo global"); (d) marks como `<i>` com left/width em `%`, contêiner decorativo com `aria-hidden="true"`; (e) guarda `renamingLayerId` preservada (rename nunca clobberado); (f) hooks estáveis: `#layer-tabs-bar .ltb-tab[data-layer-id] .ltb-thumb`. Semântica ARIA de tablist inalterada (`role=tab`/`aria-selected` refletem a camada ATIVA — FR-005).
- [ ] T005 [P] [US1] Estilos do cartão e da miniatura em `src/style.css`, bloco `.ltb-*` (~4412–4560): cartão dark glass em duas linhas, `.ltb-thumb` como groove discreto fixo e pequeno (métricas iniciais ~96–110px × ~10–12px, ajustáveis nos gates visuais), marks `<i>` com piso de visibilidade `max(<piso>%, 2px)`, linguagem visual minimalista (céu é o foco). Hooks de classe já fixados pelo contrato (T004) — arquivos diferentes, pode paralelizar. Ajuste fino com screenshot é iteração desta task, não contrato.
- [ ] T006 [US1] Gate visual de browser do Cenário A do quickstart.md (passos A1–A3 + Q2): dev server (`./dev.sh`) + sessão nomeada; criar 5 camadas distintas ("Densa" com rajada no fim, "Rasteira" no início, "Esparsa", "Vazia", "Oculta"); assertivas DOM programáticas (marks com left/width/background coerentes; groove sem marks na vazia; esmaecimento/badge na oculta); editar mover/criar/excluir e desfazer → miniatura reflete imediatamente (drag conta durante o gesto, sem esperar fim — quickstart A3); mudar a duração total do show nas configurações → todas as miniaturas reescalam (spec US1 cenário 7). Screenshots salvos; caminhos absolutos reportados. Marcar `[x]` somente após verificação em estado real.

**Checkpoint**: US1 funcional e testável isoladamente (Cenário A completo, SC-001/SC-002). MVP atingido.

---

## Phase 4: User Story 2 — Seleção explícita de camada no Ctrl+C, modelo pasta-Windows (Priority: P1)

**Goal**: `Ctrl+C` de camada inteira passa a exigir camada **selecionada** (clique/atalho na camada); sem nada selecionado, não copia e dá feedback discreto; seleção de camada é estado UI-local transitório, fora de `.fw` v7/undo/MCP.

**Independent Test** (spec US2): clicar em camada → destaque + `Ctrl+C` copia a camada + `Ctrl+V` gera nova camada idêntica após a ativa; clicar em área vazia → desseleciona (permanece ativa) + `Ctrl+C` não copia nada; selecionar bloco → copia elementos; `Esc` limpa; abrir `.fw` → nada selecionado.

### Implementation for User Story 2

- [ ] T007 [US2] Estado de seleção em `src/main.ts` conforme data-model.md Entidade 1 e contracts/layer-selection-copy.md §1: variável `selectedLayerId: string | null` (única camada por vez) + helper `setLayerSelection(id | null)` que aplica via `layerTabs.applySelection(id)`; validação do invariante "selecionada ⇒ ativa" no callback `store.subscribe` antes de `layerTabs.render(project)` (~1788–1809): se violado (camada excluída, ativa mudou por outro caminho, undo) limpar silenciosamente para `null`. Estado fora de `ShowStore`/`TimelineViewState`/`ShowTypes`/undo/`.fw` (research R1).
- [ ] T008 [US2] Pintura e gestos da barra em `src/ui/LayerTabsBar.ts` conforme contracts/layer-selection-copy.md §2–§3 e §5: `applySelection(id)` com no-op quando não muda, pintando classe `.selected` + atributo `data-layer-selected="true"` (acumulativo com `.layer-hidden-tab`); clique no tab (~99–105) passa a selecionar via `onSelectLayer`; clique direito no tab (~114–120) invoca `onSelectLayer(layerId)` ANTES de `openMenu`; estender o listener `pointerdown` do `document` (~212–216, hoje fecha o menu): target fora de `#layer-tabs-bar` e fora do menu contextual ⇒ novo callback `onLayerSelectionDismiss()` (decisão de limpar fica no `main.ts`, research R3). Semântica ARIA inalterada.
- [ ] T009 [US2] Wiring de seleção em `src/main.ts` conforme contracts/layer-selection-copy.md §2–§3 e FR-011: conectar `onLayerSelectionDismiss` (limpa `selectedLayerId`); handler `Esc` (~2071–2075) limpa `selectedCueIds` (012) E `selectedLayerId`; callbacks `onSelectCue`/`onSelectCues` com lista não vazia — timeline (~385–390) e sky overlay (~725–727) — limpam a seleção de camada; gestos que ativam por intenção direta também selecionam: navegação `‹`/`›`, `Ctrl+PageUp/PageDown` (~2104–2127), `Alt+1..9` (~2081–2098), botão "+" (`created.layer.id`, ~681–690) e colagem de camada com `result.layerId` (~2233); **exclusividade mútua (clarify Q1, spec US2 cenário 8)**: todo gesto selecionante de camada também limpa `selectedCueIds` (e atualiza a pintura da timeline), e selecionar elemento limpa `selectedLayerId`.
- [ ] T010 [US2] Reestruturar o handler de `Ctrl+C` em `src/main.ts` (~2131–2191) conforme contracts/layer-selection-copy.md §4 e research R4, preservando a prioridade FR-009: (1) `selectedCueIds` não vazio → copia elementos (código 012 intacto); (2) sem elementos e `selectedLayerId` válido → copia a camada inteira REUTILIZANDO integralmente o caminho 012 (`serializeLayerToClipboard(layer, tracks, layerCues)` + toast `Camada "X" copiada.` / erro de permissão 4200ms — FR-010: conteúdo e `Ctrl+V` inalterados); (3) sem nada → NÃO grava clipboard + toast informativo não bloqueante via `ToastOverlay` existente (variant `'info'`, ~2600ms; wording livre em pt-BR, o contrato fixa comportamento). Fora de campo editável focado (comportamento 012 preservado).
- [ ] T011 [P] [US2] Estilo do destaque de seleção em `src/style.css` bloco `.ltb-*`: classe `.selected` com destaque visual persistente claramente distinguível da borda/aspecto discreto do não selecionado (FR-006), cumulativo com o esmaecimento de camada oculta. Arquivo diferente de T008–T010 — pode paralelizar.
- [ ] T012 [US2] Gate visual de browser do Cenário B do quickstart.md (B1–B6) + spec US2 cenário 8: B1 nada selecionado → `Ctrl+C` não grava clipboard + toast info (~2,6s); B2 clicar em camada → `.selected` + `data-layer-selected="true"` via DOM programático, `Ctrl+C` → toast de cópia, `Ctrl+V` → nova camada idêntica após a ativa com ids regenerados (verificação escalonada de clipboard conforme recipe de gates da 012: buffer stubbed → gestos CDP confiáveis + oráculo externo); ciclo completo < 5s (SC-004); B3 clique em área vazia/céu → desseleciona, permanece ativa; B4 selecionar bloco → camada desselecionada, `Ctrl+C` copia elementos, `Delete`/`Ctrl+D` só em elementos; B5 `Ctrl+PageDown`, `Alt+2`, `›`, clique direito no tab → destino vira ativo E selecionado; B6 excluir camada selecionada → seleção limpa (sem destaque órfão); cenário 8: com elementos selecionados, clicar em camada → seleção de elementos limpa e `Ctrl+C` copia a camada. Screenshots salvos; caminhos absolutos reportados. Marcar `[x]` somente após verificação em estado real.

**Checkpoint**: US1 E US2 funcionais independentemente (Cenários A e B completos, SC-003/SC-004).

---

## Phase 5: Polish & Cross-Cutting Concerns

**Purpose**: regressões, fronteira MCP/.fw e documentação.

- [ ] T013 Gate visual de browser do Cenário C do quickstart.md (regressões da barra 012, SC-005): reordenar por drag (indicador de inserção), renomear com duplo clique, mostrar/ocultar, duplicar, "+", labels completos com scroll horizontal + auto-scroll da ativa/selecionada (FR-024); rename em andamento não clobberado por edit de outro meio; Play Show / Modo Teste → barra recolhida e, ao voltar ao Planejador, nenhuma camada selecionada. Screenshots salvos.
- [ ] T014 Verificação de fronteira MCP/.fw (FR-013, quickstart C4): `npm test` completo (re-rodar arquivo de timing isolado se estourar sob carga), `npm run build`, `npm run typecheck:mcp && npm run build:mcp`; grep em `dist-mcp/index.mjs` e `public/mcp/pyrolab-mcp.mjs` confirmando que `LayerThumbnails` NÃO entrou no bundle MCP; `git diff --stat main...HEAD` (ou vs. base 012) mostrando `src/mcp/`, `FwFormat.ts`, `ShowTypes.ts`, `UndoHistory.ts`, `ShowClipboard.ts` intactos — `.fw` permanece v7 byte-idêntico.
- [ ] T015 Gate de roundtrip `.fw` (spec US1 cenário 6 / SC-006, quickstart A4): salvar show com camadas editadas → reabrir o `.fw` → conteúdo 100% preservado nas miniaturas e nenhuma camada selecionada (estado transitório novo); aba ativa segue a convenção existente. Pode rodar na mesma sessão de browser do T013.
- [ ] T016 [P] Sincronizar documentação de superfície do usuário: atualizar `AGENTS.md` (seções da barra de camadas/012) descrevendo cartão com miniatura por camada, seleção explícita de camada (estado UI-local fora de `.fw`/undo/MCP) e o novo gatilho do `Ctrl+C` de camada inteira; confirmar que nenhuma afirmação sobre contagem de tools MCP, formato `.fw` ou paletas ficou desatualizada (grep por strings antigas). `README-MCP.md` não muda (superfície MCP intocada).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: imediato — T001.
- **Foundational (Phase 2)**: depende de T001; T003 (testes, vermelho) antes/em paralelo conceitual com T002 (implementação); BLOCKS Phase 3.
- **US1 (Phase 3)**: depende de Phase 2. T004 → T006; T005 paralelizável com T004 (arquivo distinto, hooks fixados por contrato).
- **US2 (Phase 4)**: tecnicamente independente de US1 (tocam `LayerTabsBar.ts`, `main.ts` e `style.css` — MESMES arquivos → executado sequencialmente após US1 para evitar conflito; ambas P1 na spec). Ordem interna: T007 (estado) → T008 (barra) → T009 (wiring main.ts) → T010 (Ctrl+C, depende de T007); T011 paralelizável (CSS); T012 por último.
- **Polish (Phase 5)**: depende de US1 + US2 completos. T016 paralelizável com T013–T015 (arquivo distinto).

### User Story Dependencies

- **US1 (P1)**: Phase 2 apenas. Independente de US2.
- **US2 (P1)**: Phase 2 apenas por design; na prática roda após US1 neste repo single-developer porque compartilha os mesmos arquivos de UI.

### Within Each User Story

- Testes do módulo puro (T003) em vermelho antes da implementação fechar (T002).
- Estado/pintura antes de wiring; wiring antes do atalho; gate visual por último.
- Story completa antes da próxima prioridade.

### Parallel Opportunities

- T005 ∥ T004 (CSS × TS, hooks fixados em contrato); T011 ∥ T008–T010; T016 ∥ T013–T015.
- Foundational: T002/T003 são arquivos distintos mas acoplados por TDD — sem [P].

---

## Parallel Example: User Story 1

```text
Task A: "T004 Reestruturar render de src/ui/LayerTabsBar.ts (cartão + passe de miniaturas com diff)"
Task B: "T005 Estilos do cartão/.ltb-thumb em src/style.css (hooks de classe já fixados pelo contrato)"
→ depois: "T006 Gate visual browser Cenário A"
```

## Parallel Example: User Story 2

```text
Task A: "T008 Pintura/gestos da seleção em src/ui/LayerTabsBar.ts"
Task B: "T011 Destaque .selected em src/style.css"
→ depois, sequencial em src/main.ts: T009 (wiring) e T010 (Ctrl+C)
→ por último: "T012 Gate visual browser Cenário B + cenário 8"
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Phase 1 (T001) + Phase 2 (T002–T003).
2. Phase 3 (T004–T006) → **STOP and VALIDATE**: Cenário A independently.
3. Demo se pronto.

### Incremental Delivery

1. Setup + Foundational → base pronta.
2. US1 (miniaturas) → validar isoladamente → MVP.
3. US2 (seleção explícita + Ctrl+C) → validar isoladamente (Cenários A e B juntos).
4. Polish (regressões 012, fronteira MCP/.fw, roundtrip `.fw`, docs) → pronto para merge.

Nota: ambas as stories são P1 na spec — a correção comportamental do `Ctrl+C` (US2) é o pedido central do usuário; o MVP acima é a ordem de menor risco técnico (módulo puro testável primeiro), não uma priorização da spec.

---

## Notes

- [P] = arquivos diferentes, sem dependência de tarefa incompleta.
- Commit por task (`T0NN: <pt-BR resumo>`) com `[X]` no mesmo batch; árvore limpa entre tasks.
- Tasks visuais (T006, T012, T013, T015) só podem ser marcadas `[x]` após verificação em estado real: dev server + sessão nomeada, assertivas de DOM programático como ground truth, screenshots salvos com caminhos absolutos reportados.
- Evitar ambiguidade entre "camada ativa" e "camada selecionada" nos textos de UI; códigos/comentários em inglês, UI/docs em pt-BR.
