---

description: "Lista de tarefas executáveis para a feature Cópia e Cola Múltiplos na Timeline, Desfazer Global e Camadas em Abas"
---

# Tasks: Cópia e Cola Múltiplos na Timeline, Desfazer Global e Camadas em Abas

**Input**: Documentos de design em `/specs/012-clipboard-layer-tabs/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `quickstart.md`, `contracts/clipboard-envelope-v1.md`, `contracts/fw-format-v7.md`, `contracts/mcp-duplicate-layer.md`, `contracts/keyboard-shortcuts.md`)

**Prerequisites**: `plan.md` (required), `spec.md` (required para user stories), `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Incluídos — `plan.md`, os quatro contratos em `contracts/` e `quickstart.md` especificam explicitamente as suítes Vitest novas/estendidas (`undo-history.test.ts`, `show-clipboard.test.ts`, extensões de `show-store`, `fw-format`, `firework-catalog` e tools MCP). O wiring DOM de teclado NÃO tem harness no repositório e é verificado manualmente via `quickstart.md` (S1–S6), conforme `contracts/keyboard-shortcuts.md`.

**Organization**: Tarefas agrupadas por User Story em ordem de prioridade (P1: US1, US2, US4 → P2: US3, US5) para permitir implementação incremental e validação independente. Toda a lógica testável permanece em `src/show/` (pura, sem DOM); manipulação de DOM confinada a `src/ui/` e `src/main.ts`. A paridade MCP (FR-020..FR-022) não possui user story dedicada e forma uma fase transversal própria após US5.

**Roteamento (agy-art-router)**: todas as tarefas roteadas **localmente** (`[LOCAL]`) — nenhuma subtarefa atende ao critério de disparo do AGY (nenhuma shader/3D/PBR/direção de arte/avaliação de imagem; a superfície visual da feature — barra de abas, marquee, destaques de seleção, indicador de inserção — segue a linguagem dark translúcida existente do `AGENTS.md` e cai na exclusão "ajustes visuais triviais"). Nenhum marcador `[AGY-*]` foi aplicado.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos distintos, sem dependência mútua após os pré-requisitos explícitos)
- **[Story]**: User Story correspondente (`[US1]` a `[US5]`) — omitido em Setup, Foundational, paridade MCP e Polish
- Todos os itens especificam caminhos exatos de arquivo e citam `data-model.md` (`Entidade.campo`) para campos com restrições canônicas

## Path Conventions

- **Single project (Vite + TypeScript + Three.js + Vitest)**: `src/show/`, `src/ui/`, `src/mcp/`, `tests/unit/` na raiz do repositório
- Comandos com Node local: `PATH="$HOME/.local/node/bin:$PATH" npm test`, `npm run build`, `npm run typecheck:mcp`, `npm run build:mcp`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirmar a linha de base verde da feature antes de qualquer mudança.

- [X] T001 Executar verificação de linha de base (`PATH="$HOME/.local/node/bin:$PATH" npm test`, `npm run build`, `npm run typecheck:mcp && npm run build:mcp`) na branch `012-clipboard-layer-tabs` conforme scripts em `package.json`, confirmando estado inicial verde (28 suítes Vitest + bundle web + bundle MCP)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Infraestrutura compartilhada que bloqueia todas as user stories — modelo de view state com multi-seleção e camada ativa, módulo puro de histórico de undo e remoção completa do teto `MAX_CUES` (FR-025).

**⚠️ CRITICAL**: Nenhuma User Story pode iniciar antes da conclusão desta fase.

- [X] T002 [P] Criar o módulo puro `src/show/UndoHistory.ts` com a política de `data-model.md` §3 (`UndoHistoryEntry`: snapshot estrutural apenas — `structuredClone` de `title`, `durationSec`, `settings`, `layers`, `tracks`, `cues`; view state fica FORA do histórico conforme FR-009; `label` string curto para o toast de `Ctrl+Z`; `bytes` estimativa `JSON.stringify(...).length × 2`): piso de 50 entradas com precedência sobre o orçamento de ~256 MB (evicção das mais antigas só acima do piso), drags colapsados em entrada única, restore preservando a view atual e restaurando seleção por id somente se os ids existirem, `dirty=true` quando o estado restaurado difere do salvo, limpeza em `loadProject`/`resetNew`; criar `tests/unit/undo-history.test.ts` (captura/undo, piso + evicção acima do orçamento, preservação da view, reset) — arquivos novos, independente dos demais
- [X] T003 Migrar o view state em `src/show/ShowTypes.ts`: substituir `selectedCueId: string | null` por `selectedCueIds: string[]` e acrescentar `activeLayerId?: string` conforme `data-model.md` §1 (`TimelineViewState.selectedCueIds`: ordem estável, último elemento = seleção primária, vazio = sem seleção; `TimelineViewState.activeLayerId`: id de camada existente; `undefined`/desconhecido → fallback para a primeira camada da ordem canônica; NÃO entra no undo); acrescentar accessors `getPrimarySelectedCue()`/`isSelected(cueId)` em `src/show/ShowStore.ts` (R4); migrar todos os leitores mantendo o comportamento de seleção única até US1: `src/main.ts` (~251/~457/~1594), `src/ui/TimelineView.ts` e `src/ui/SkyStageOverlay.ts` (~400/~417/~440 — arquivo que lê `selectedCueId` e não consta na árvore do `plan.md`), além de um **adaptador mínimo v6-compatível em `src/show/FwFormat.ts`** (encode grava `selectedCueIds[0] ?? ''` na linha ~401; decoders V1/V2+ em ~647-670/~910-937 populam `selectedCueIds = raw ? [raw] : []`), mantendo os bytes do wire v6 inalterados até T023; build deve permanecer verde (`noUnusedLocals`/`noUnusedParameters`)
- [X] T004 Remover o teto `MAX_CUES` em todos os pontos conforme `data-model.md` §6 (FR-025): apagar a constante `SHOW_LIMITS.MAX_CUES` (`src/show/ShowTypes.ts:170`) e todos os enforcements — guard do `addCue` (`src/show/ShowStore.ts:~1052`), asserts do encoder e dos decoders de todas as versões (`src/show/FwFormat.ts:~327/~603/~804`), recusas `MAX_CUES_EXCEEDED` (`src/show/ShowChoreography.ts:~673/~709` e `src/mcp/ShowSession.ts:~1052/~1225`) e o espelho `maxCues` no tipo (~73) e em `get_pyrolab_catalog()` (~610) de `src/show/FireworkCatalog.ts`; atualizar a asserção de `tests/unit/firework-catalog.test.ts:71`; limites que PERMANECEM: duração 5–3600 s, seed `MIN_SEED..MAX_SEED`, coordenadas normalizadas, nomes (título 120, camada/faixa 40), camadas/faixas 65535 (binário `uint16`) e corpo HTTP de 2 MB da ponte local (depends on T003 — mesmos arquivos)

**Checkpoint**: Fundação pronta — view state com seleção múltipla/camada ativa, histórico de undo puro testado e contrato "sem teto" valendo para store/`.fw`/coreografias/MCP/catálogo.

---

## Phase 3: User Story 1 - Seleção múltipla e cópia/cola de elementos na timeline (Priority: P1) 🎯 MVP

**Goal**: Selecionar blocos via Shift+clique e marquee, copiar com `Ctrl+C`, colar com `Ctrl+V` ancorado no cursor respeitando espaçamentos relativos e ocupação exclusiva na camada ativa, e operar sobre a seleção inteira (excluir, duplicar, arrastar rigidamente) como ações únicas de undo.

**Independent Test**: Montar um show com pelo menos 5 blocos em faixas diferentes; selecionar vários via shift-clique e via marquee; `Ctrl+C`; mover o cursor para outro instante; `Ctrl+V`; confirmar que os blocos colados reproduzem os originais (tipo, cor, seed, durações, trajetória), mantêm o espaçamento relativo entre si, respeitam ocupação exclusiva (criando faixas novas se necessário) e não atravessam camadas; um único `Ctrl+Z` reverte o lote (cenários 1–8 da US1 em `spec.md`; quickstart S1/S4).

### Implementation for User Story 1

- [X] T005 [P] [US1] Criar `src/show/ShowClipboard.ts` com o envelope v1 formato `"cues"` conforme `contracts/clipboard-envelope-v1.md` e `data-model.md` §4 (`ShowClipboardEnvelope`, FR-010): literal `app: "pyrolab"`, `format: "cues"`, `version` inteiro (apenas `1` aceito; `> 1` → rejeição "payload de versão futura"), campos desconhecidos extras ignorados, rejeição ATÔMICA (nenhuma mutação parcial) e ids SEMPRE regenerados na colagem; validação por cue conforme a tabela do contrato (`ShowClipboardEnvelope.cues[]`: `type` ∈ `FIREWORK_TYPE_ORDER`; `colorPalette` ∈ `COLOR_PALETTE_ORDER`; `customColorHex` condicional com piso de luminância via `normalizeCustomFireworkRgb`; `seed` ∈ [`MIN_SEED`, `MAX_SEED`]; `startTime ≥ 0` sem teto superior — FR-025; clamp de `x`/`y` para `0.04..0.96`/`0.06..0.82`; opcionais `customAscentSec` 0.25..29.65 (0 p/ mine), `customAfterglowSec` 0.35..30.0, `launchX`, `launchAngleDeg` −60..+60, `swayIntensity` 0..1); criar `tests/unit/show-clipboard.test.ts` (roundtrip serializar→desserializar com ids novos; um caso de rejeição atômica por regra da tabela) — arquivos novos, independente
- [X] T006 [P] [US1] Implementar as operações em lote de `data-model.md` §5 em `src/show/ShowStore.ts`: `removeCues(ids: string[]) → number`, `duplicateCues(ids: string[]) → ShowCue[]` (via `duplicateCue` por cue) e `moveCues(ids: string[], deltaSec: number) → boolean` — movimento rígido sequencial aplicando o mesmo delta em ordem crescente de `startTime` reutilizando a lógica já testada de `moveCueNonOverlapping`, com cues já movidos na mesma operação servindo de obstáculo para os seguintes (R5), produzindo UMA entrada de undo; estender `tests/unit/show-store.test.ts` (lote, colisão no destino, contagens retornadas)
- [X] T007 [US1] Implementar `pasteCuesEnvelope(envelope, anchorSec?)` em `src/show/ShowStore.ts` conforme `data-model.md` §5 e R6 (FR-004, FR-005): desserializar via `ShowClipboard`; remontar o menor `startTime` do payload para `playheadSec` preservando os intervalos relativos; alocar faixas via `findTrackForSkyDrop(startTime, durationSec, preferredLayerId)` informando a camada ativa (`activeLayerId`, fallback primeira camada conforme `data-model.md` §1), criando faixa nova DENTRO da mesma camada quando não couber — nunca saltando entre camadas (FR-005); herdar auto-extensão de duração via `addCue`/`ensureDurationFits`; retornar resultado com contagem de elementos e faixas para o toast (depends on T005, T006)
- [X] T008 [US1] Multi-seleção em `src/ui/TimelineView.ts` + estilos em `src/style.css` (FR-001, FR-002): Shift+clique adiciona/remove cues individualmente; arraste do mouse sobre lane vazia desenha retângulo de seleção (marquee) selecionando blocos tocados ao soltar (estender o handler de clique-em-vazio em ~551 que hoje apenas limpa a seleção; marquee SUBSTITUI a seleção e ACRESCENTA com Shift segurado — R4/`data-model.md` §7); destacar visualmente todos os selecionados com borda/anel reforçado na seleção primária (último clicado) (FR-002); `Esc` ou clique em área vazia limpam a seleção (depends on T003)
- [X] T009 [US1] Arraste rígido do grupo de seleção em `src/ui/TimelineView.ts`: arrastar qualquer bloco da seleção move todos os demais rigidamente (mesmo delta, preservando o espaçamento temporal relativo); conflitos no destino acomodados em faixas distintas da camada ativa via `moveCues` (T006) sem migrar para outra camada; UMA entrada de undo por arraste — captura no primeiro movimento após pointerdown, commit no pointerup (FR-023, R2/R5, `UndoHistoryEntry.label` de `data-model.md` §3) (depends on T006, T008)
- [X] T010 [US1] Resumo N>1 no inspetor (`renderInspector` ~925) em `src/ui/TimelineView.ts`: com `N > 1` elementos selecionados exibir `"N elementos selecionados"` + botão `"Limpar seleção"`, sinalizando que edições de campo se aplicam ao foco primário (FR-002; transições de `data-model.md` §7) (depends on T008 — mesmo arquivo)
- [X] T011 [US1] Wiring de `Ctrl+C`/`Ctrl+V` + `Ctrl+Z` mínimo em `src/main.ts` conforme `contracts/keyboard-shortcuts.md` e R3: `Ctrl+C` com seleção → envelope `"cues"` via `navigator.clipboard.writeText(JSON.stringify(...))` dentro do gesto de teclado, com toast EXPLÍCITO de contagem + camada de origem (FR-003); `Ctrl+V` com `readText()` chamado SINCRONAMENTE dentro do keydown → colagem ancorada no cursor via T007, toast diferenciado `"N elementos colados em M faixas"` (FR-006), `NotAllowedError`/`SecurityError` → toast orientando conceder permissão; binding global mínimo de `Ctrl+Z` → `UndoHistory.undo()` com toast do `label`, cobrindo os cenários 6/8 da US1 (um único `Ctrl+Z` reverte o lote); guards: modo `builder` apenas e novos binds posicionados **DEPOIS** do early-return `isEditableFocused(e.target)` (`main.ts:1559-1563`, definida em `:188-196`, cobrindo `INPUT`/`TEXTAREA`/`SELECT`/`contentEditable`, igual ao `Delete`/`Ctrl+D` em `~1574/~1583`) — não usar o branch `Ctrl+S` (`main.ts:1546-1552`), que intercepta propositadamente durante digitação (depends on T002, T005, T007, T008)
- [X] T012 [US1] `Delete`/`Backspace` e `Ctrl+D` em lote em `src/main.ts` (~1574/~1583 hoje operam cue único): passar a agir sobre TODA a seleção via `removeCues`/`duplicateCues` (T006), cada operação como UMA entrada de undo com `label`; quando a seleção estiver fora da aba ativa, toast informa camada afetada + contagem e oferece ação rápida `"Desfazer"` (FR-023; `contracts/keyboard-shortcuts.md`) (depends on T006, T011 — mesmo arquivo)

**Checkpoint**: US1 funcional e testável de forma independente — copiar/colar/mover/excluir/duplicar em lote na mesma janela, com undo por lote. MVP da feature completo neste ponto (junto com Setup + Foundational).

---

## Phase 4: User Story 2 - Desfazer global com Ctrl+Z (Priority: P1)

**Goal**: `Ctrl+Z` restaura o estado exato anterior de QUALQUER ação de edição do Planejador, com granularidade de "ação" (drags contam como um passo único), toast nomeando a ação desfeita e histórico reiniciado na troca de show.

**Independent Test**: Executar 10 ações de edição variadas (incluindo uma colagem em lote e um arrasto contínuo de bloco); desfazer com `Ctrl+Z` uma a uma, confirmando que cada passo restaura o estado exato anterior e que o arrasto conta como um único passo; abrir outro show e confirmar que o histórico começa vazio (cenários 1–4 da US2 em `spec.md`; quickstart S5).

### Implementation for User Story 2

- [X] T013 [US2] Ligar a captura pré-mutação (`UndoHistory` de T002) com `UndoHistoryEntry.label` curto (`data-model.md` §3, ex.: `"colar 4 elementos em 'Camada 2'"`, `"reordenar camadas"`) em TODOS os entry points de edição existentes que cobrem as ~20 mutações do `ShowStore` listadas em R1 (`updateCue`, `moveCueNonOverlapping` single, `resizeCueDuration`, `addLayer`/`removeLayer`, `renameLayer`/`renameTrack`, `toggleLayerVisible`/`toggleLayerCollapsed`, `setLayerLaunchDepth`, `setTitle`, `setDuration`, `updateSettings`, …) — distribuídos em `src/main.ts`, `src/ui/TimelineView.ts`, `src/ui/TopBar.ts`, `src/ui/CueContextMenu.ts` e `src/ui/Sidebar.ts`; view (playhead/zoom/altura/aba ativa) nunca capturada (FR-009)
- [X] T014 [US2] Colapsar arrastos/redimensionamentos contínuos existentes em UMA ação recuperável em `src/ui/TimelineView.ts` (arraste de bloco e alças de pico/estiramento): captura no primeiro movimento após pointerdown, commit único no pointerup (FR-008; R2) (depends on T013 — mesmo arquivo)
- [X] T015 [US2] UX completa do `Ctrl+Z` em `src/main.ts`: toast breve `"Desfeito: <label>"` nomeando a ação desfeita e a camada afetada quando aplicável (FR-007); histórico vazio → nenhum efeito, sem erro, feedback no máximo discreto (FR-009, cenário 4 da US2); a aba ativa NUNCA rebobina com o undo (`TimelineViewState.activeLayerId` fora do histórico conforme `data-model.md` §1) (depends on T013)
- [X] T016 [US2] Reiniciar o histórico na troca de show: `loadProject` (`Abrir existente…`, incluindo drag-and-drop de `.fw` via `src/ui/FileDropOverlay.ts`) e `resetNew` (`Novo`) limpam a pilha (FR-008; reset de `data-model.md` §3; cenário 3 da US2) — wiring em `src/main.ts`/`src/ui/TopBar.ts`; cobrir o reset em `tests/unit/undo-history.test.ts` (depends on T013)

**Checkpoint**: US2 completa — qualquer edição de UI recuperável em um único passo, view intocada, histórico zerado ao trocar de show.

---

## Phase 5: User Story 4 - Camadas em abas: uma camada por vez na timeline (Priority: P1)

**Goal**: Timeline exibindo somente a camada ativa, barra própria de abas no canto inferior direito com scroll horizontal/auto-scroll, controles adaptados da camada ativa, reordenação por arraste (FR-026), atalhos `Alt+1..9`/`PageUp`/`PageDown` focado/`‹ ›` e persistência da aba ativa no `.fw` v7 com retrocompatibilidade integral.

**Independent Test**: Criar um show com 10+ camadas e várias faixas/blocos em cada uma; navegar clicando nas abas e pelos atalhos `Alt+1..9`, `PageUp`/`PageDown` focado e botões `‹ ›`; confirmar que a timeline exibe sempre somente a camada ativa, que os controles de camada seguem acessíveis e adaptados, que salvar/reabrir restaura a aba ativa (e `.fw` v1–v6 assumem a primeira camada sem erro), e que marcadores no céu, reprodução e Play Show não mudam de comportamento (cenários 1–8 da US4 em `spec.md`; quickstart S6/S7).

### Implementation for User Story 4

- [X] T017 [US4] Implementar `moveLayer(layerId: string, toIndex: number) → boolean` em `src/show/ShowStore.ts` conforme `data-model.md` §2/§5: validar existência e bounds; reordenar o array canônico (`ShowProject.layers` passa a ter duplo papel — ordem de dados E ordem visual das abas, sem estrutura separada de ordem, R8); emitir mudança estrutural única para UMA captura de undo por drop (FR-026); `addLayer` continua acrescentando ao fim; estender `tests/unit/show-store.test.ts`
- [X] T018 [P] [US4] Criar o módulo UI irmão `src/ui/LayerTabsBar.ts`, composto pelo `src/main.ts`, no canto inferior direito da área do Planejador conforme R7/FR-012/FR-024/FR-026: uma aba por camada na ordem canônica, clique ativa a camada; barra horizontal separada com botões `‹ ›` e `+` fixo ao final sem encolhimento (`flex-shrink: 0`) em telas estreitas (meia-tela 16:9); overflow com scroll horizontal (roda do mouse converte `deltaY` em `scrollLeft`; arraste) mantendo rótulos COMPLETOS — sem encolher, quebrar linha ou truncar com elipse; auto-scroll até deixar a aba ativa visível (`scrollIntoView({ inline: 'nearest' })`) sempre que a camada ativa mudar por qualquer meio (clique, atalho, criação, colagem); camada oculta = aba esmaecida + badge de olho desligado; duplo clique renomeia inline; menu contextual (botão direito) com Renomear, Ocultar/Mostrar, Duplicar camada, Excluir camada; reordenação via HTML5 drag-and-drop nativo (`draggable` nas abas) com indicador vertical de 2px da posição de inserção durante `dragover`, `Esc` cancela sem efeitos, soltar fora da barra cancela, `drop` → `store.moveLayer(layerId, toIndex)` como única ação de undo; botão `+` cria camada e a torna ativa (depends on T017)
- [X] T019 [P] [US4] Faixa compacta de cabeçalho da camada ativa ACIMA das faixas da timeline em `src/ui/TimelineView.ts` conforme FR-013: visibilidade/olhinho, renomear, profundidade de disparo por camada em `cm` (reaproveitar o popover/modo de arraste tracejado existente de `src/ui/LaunchDepthOverlay.ts`) e excluir — controles hoje espalhados nos cabeçalhos por camada (~1162 `tl-layer-header`) adaptados ao novo modelo, sem poluir cada aba; recolher/expandir por camada perde função com uma camada exibida por vez e NÃO migra para a barra (o campo permanece no formato por compatibilidade — Assumptions da spec); ajustar callbacks agora ociosos (`onToggleLayerCollapsed` ~60/~1222) sem quebrar o build estrito (paralela com T018 — arquivo distinto; depends on T003)
- [X] T020 [US4] Timeline exibindo apenas a camada ativa em `src/ui/TimelineView.ts` + `src/main.ts`: filtrar lanes/blocos por `activeLayerId` (com fallback primeira camada quando `undefined`/desconhecido/camada removida — `data-model.md` §1); cursor, zoom e scroll permanecem GLOBAIS entre abas; reprodução (Play Preview/Play Show/Loop), marcadores do céu, Modo Teste, apresentação, cenário, câmera e física inalterados (FR-016); seleção persiste entre trocas de aba; drop da biblioteca e colagens passam a mirar a camada ativa via `preferredLayerId` (regra unificada — Assumptions/FR-005) (depends on T003, T018, T019)
- [X] T021 [US4] Banner de seleção fora da aba no inspetor em `src/ui/TimelineView.ts`: quando a seleção pertencer a camada não exibida, banner claro indicando a camada dona + botão `"Ir para camada"` que ativa a aba de origem (e marca `"Camada oculta"` quando aplicável) (FR-017; R12; Clarifications Q1 — a troca de aba nunca limpa a seleção) (depends on T020 — mesmo arquivo)
- [X] T022 [US4] Atalhos de navegação de abas em `src/main.ts` + `src/ui/LayerTabsBar.ts` conforme `contracts/keyboard-shortcuts.md` e R10 (FR-014, SC-010): `Alt+1`..`Alt+9` global (1-based sobre a ordem canônica; além de 9 ignorado com feedback); `PageUp`/`PageDown` com escopo de foco na barra de abas ou timeline (tecla nua chega à página; `preventDefault` evita scroll da página); navegação sequencial anterior/próxima também via botões `‹ ›`; listener OPORTUNISTA para `Ctrl+PageUp`/`Ctrl+PageDown` (Chrome nem faz dispatch, Firefox intercepta — nunca depender); todos inativos com foco em campos de texto; após reordenar (FR-026), atalhos e navegação seguem a ordem visual vigente (depends on T018, T020)
- [X] T023 [US4] `.fw` v7 em `src/show/FwFormat.ts` conforme `contracts/fw-format-v7.md` (FR-015, SC-006): bump de versão (`FORMAT_VERSION_V6` → V7, `uint16` no offset 4); ramo v7 do bloco de view state substituindo `selectedCueId` **in place** (entre `timelineHeightPx` e `scenarioCode`): `timelineHeightPx` idêntico ao v6 + `activeLayerId` como string (`''` → fallback primeira camada no decode) + contagem de seleção `uint16` + N strings + demais campos v6 (`scenarioCode`, câmera opcional, profundidade opcional) intactos; flags 0x01–0x20 inalteradas (nenhum bit novo — os bits continuam designando apenas settings); na borda v6: seleção única → `selectedCueIds = [id]` (ou `[]` se `''`) e `activeLayerId = undefined` → fallback; decoders v1–v5 byte-a-byte idênticos (`deriveLegacyCueSeed` intacto); estender `tests/unit/fw-format.test.ts` (roundtrip v7 com `activeLayerId` definido + seleção multi-elemento; v7 com seleção vazia e `activeLayerId` ausente; **buffers sintéticos v1–v6** construídos nos testes estendendo `buildLegacyV1Buffer` — não existem arquivos `.fw` de fixture no repositório; show com > 2000 cues encode/decode íntegro — antes reprovado) (depends on T003, T004 — mesmos arquivos)

**Checkpoint**: US4 completa — abas navegáveis por clique/atalhos/botões, reordenação canônica com undo, `.fw` v7 persistindo aba ativa + seleção com compatibilidade integral v1–v6.

---

## Phase 6: User Story 3 - Cópia e cola entre janelas e aplicativos via formato JSON interoperável (Priority: P2)

**Goal**: O envelope JSON versionado em `text/plain` do clipboard do SO funciona entre duas janelas do PyroLab e atravessa apps intermediários; conteúdo não-PyroLab é ignorado discretamente e payloads inválidos/fora dos limites são rejeitados ou corrigidos sem corromper o show.

**Independent Test**: Copiar uma seleção em uma janela do PyroLab; colar em outra janela com outro show aberto; copiar, passar o texto por um editor de texto (colar e voltar a copiar) e colar no PyroLab; tentar colar texto comum não-PyroLab e confirmar rejeição graciosa (cenários 1–4 da US3 em `spec.md`; quickstart S2).

### Implementation for User Story 3

- [X] T024 [US3] Acrescentar o formato `"layer"` ao envelope v1 em `src/show/ShowClipboard.ts` conforme `contracts/clipboard-envelope-v1.md` e `data-model.md` §4 (`ShowClipboardEnvelope.layer`: `{ name ≤ MAX_LAYER_NAME_LEN, visible, launchDepthCm? (omitido = herda do projeto), tracks[] com ref local + name, cues[] com trackRef }`): clone FIEL dos tempos absolutos (Q2 — sem remontagem para o playhead); `trackRef` de todo cue deve apontar para um `ref` declarado em `tracks[]` (órfão → rejeição atômica); `collapsed` não é transportado; na colagem cria NOVA camada (nunca mescla — FR-019) posicionada imediatamente após a camada ativa, com ids de camada/faixas/cues regenerados e nome da origem (sufixo de unicidade em colisão); estender `tests/unit/show-clipboard.test.ts` (roundtrip `"layer"`; `trackRef` órfão rejeitado; `version: 2` rejeitado; campos extras ignorados; nome truncado a 40 chars) — NOTA: implementado o serializador `serializeLayerToClipboard` + parser `parseLayerPayload` (formato `"layer"` ligado em `parseClipboardText`, ref local `t0..tn`, validação atômica compartilhando as regras do formato `"cues"`, nomes truncados a 40); a criação da nova camada no store/wiring principal chega com T028 (+T027). 12 testes layer novos, suíte show-clipboard 33/33
- [X] T025 [US3] Hardening do clipboard + matriz de falhas em `src/show/ShowClipboard.ts` + `src/main.ts` conforme a tabela "Falhas e feedback" do `contracts/clipboard-envelope-v1.md` e FR-011: clamp de `x`/`y` e piso de luminância da cor customizada (`normalizeCustomFireworkRgb`) na colagem; seed/durações fora dos limites corrigidos para os limites vigentes ou payload rejeitado com mensagem — nunca estado inválido no show, rejeição atômica (nenhuma mutação parcial); permissão de leitura negada (`NotAllowedError`/`SecurityError`) → toast orientando conceder acesso à área de transferência; clipboard vazio/não-texto → toast discreto "nada para colar"; conteúdo não-PyroLab → rejeição atômica mantendo o show E a seleção anterior intactas + aviso discreto; estender `tests/unit/show-clipboard.test.ts` com um caso por regra de validação da tabela do contrato — NOTA: hardening puro já coberto desde T005/T024 (clamp x/y, piso de luminância, ranges rejeitados atômicos, campos extras ignorados); adicionados em main.ts: toast discreto "Nada para colar." para clipboard vazio/whitespace ANTES do parse, e ramificação `NotAllowedError`/`SecurityError` vs erro genérico no rejection handler do readText; +5 testes de hardening (texto alheio atômico, fronteiras exatas dos opcionais, não-finitos rejeitados por campo, clamp/piso DENTRO de cues de camada, fronteiras de launchDepthCm 250/100000). show-clipboard 38/38; matriz verificada no browser (sessão pyrolab-t025): vazia→"Nada para colar.", alheio→aviso sem mutação, layer→parse aceito (colagem T028), permissão negada→toast orientativo
- [X] T026 [US3] Validação cross-window: executar os cenários S1/S2 do `quickstart.md` em Chrome E Firefox — copiar na janela A, colar na janela B com outro show; copiar passando por editor de texto e voltar a copiar; confirmar que o `readText()` dentro do gesto de keydown funciona com transient activation (Chrome ≥ 107 concede clipboard-sanitized-write; Firefox 125+ exibe prompt temporário de "Colar") e que o toast orientativo aparece ao negar permissão uma vez (R3); corrigir eventuais gaps no fluxo de `src/main.ts` — NOTA PARCIAL (2026-12-23, decisão do usuário: automatizar com Brave headed): S1 VALIDADO em Brave headed via CDP com gestos de teclado confiáveis (`Input.dispatchKeyEvent`): Ctrl+C escreveu o envelope REAL no clipboard do Wayland (`wl-paste` confirmou o JSON exato) e Ctrl+V na mesma janela colou com toast "1 elemento colado em 1 faixa" (clips 2→3). S2 parcialmente validado: a cópia de A alcança o clipboard do SO, mas `readText()` numa SEGUNDA instância Chromium (outro processo/perfil) retornou string vazia mesmo com conteúdo colocado via `wl-copy` externo — limitação de data-control/clipboard entre processos neste ambiente Wayland (daemons `wl-paste` ×2 do Lucid), NÃO gap do app: o fluxo keydown→readText→parse→paste está provado (B exibiu o toast correto "Nada para colar." para vazio; A colou com sucesso). Firefox NÃO instalado nesta máquina — cenários Firefox e leitura cross-processo pendentes de validação manual pelo usuário. Nenhum gap de `src/main.ts` identificado para corrigir. CONFIRMAÇÃO FINAL (2026-12-23): o usuário validou manualmente a cópia/colagem entre páginas/janelas no navegador real (S2) — cenário cross-window funcional; Firefox não instalado neste host, matriz restrita ao navegador do usuário

**Checkpoint**: US3 completa — envelope interoperável validado entre janelas e apps; colar conteúdo alheio nunca corrompe o show (SC-003).

---

## Phase 7: User Story 5 - Copiar e colar a camada inteira (configurações + faixas + elementos) (Priority: P2)

**Goal**: `Ctrl+C` sem seleção copia a camada ativa inteira (nome, visibilidade, profundidade própria, faixas e elementos com estrutura interna); `Ctrl+V` cria uma NOVA camada independente após a ativa, clone fiel dos tempos absolutos.

**Independent Test**: Com uma camada chamada "Final" contendo 3 faixas, 20 elementos e profundidade própria de `1200 cm`, ativá-la sem seleção, `Ctrl+C`; `Ctrl+V`; confirmar que surge nova camada com 3 faixas, 20 elementos, visibilidade e profundidade copiadas, e que a camada original permanece intacta; salvar/reabrir e conferir persistência; repetir entre duas janelas (cenários 1–5 da US5 em `spec.md`; quickstart S3).

### Implementation for User Story 5

- [X] T027 [US5] Implementar `duplicateLayer(layerId: string) → ShowLayer | null` em `src/show/ShowStore.ts` conforme `data-model.md` §5 e R11: clone completo imediato (camada, faixas e cues com ids regenerados via `generateUniqueId`); nova camada posicionada imediatamente após a **original (`layerId`)** na ordem canônica; nome `"<original> cópia"` truncado a `MAX_LAYER_NAME_LEN` com sufixo numérico único em colisão; usada diretamente pela tool MCP (FR-022) e duplicação local; o paste de envelope `"layer"` (FR-019) insere a camada decodificada após a camada **ativa**, compartilhando apenas os helpers de clone/nome/sufixo; estender `tests/unit/show-store.test.ts` (independência total — editar a cópia não altera a origem, cenário 2; visibilidade oculta herdada, cenário 4; camada vazia com 0 elementos permitida — edge case da spec) — NOTA: implementado antecipadamente no commit c0af58a (pré-requisito do menu contextual de T018); wiring de undo/main concluído no T018 (`captureGestureEdit('duplicar camada')` + cópia vira aba ativa); restante = tool MCP `duplicate_layer` (escopo do T029). 42 testes verdes em show-store; helpers compartilhados `uniqueLayerName`/`sanitizeLayerName` prontos para o paste de envelope (T028)
- [X] T028 [US5] Fluxo de cópia/colagem de camada inteira em `src/main.ts`: sem seleção, `Ctrl+C` → envelope `"layer"` da camada ativa da aba (nome, visibilidade, profundidade própria, todas as faixas e elementos preservando a estrutura interna de qual elemento pertence a qual faixa — FR-018) com toast explícito `"Camada 'X' copiada"` (FR-003); `Ctrl+V` → nova camada após a ativa via decode `"layer"` (T024) + lógica compartilhada de clone/sufixo (T027), tempos absolutos preservados — o playhead não desloca nada (Q2/cenário 5), ids regenerados, nova camada vira a aba ativa (`data-model.md` §7 "paste → vira ativa"), toast diferenciado `"Camada 'Final cópia' criada"` (FR-006); paste em lote como UMA entrada de undo — NOTA: implementada a operação pura `ShowStore.pasteLayerEnvelope(envelope)` (+tipo `PasteLayerResult`) e o wiring em main.ts nos dois caminhos; sufixo de colisão via `uniqueLayerName` compartilhado com T027; colagem atômica (rejeição descarta a captura de undo órfã, padrão de `pasteCuesEnvelope`); +5 testes em show-store.test.ts (posicionamento após a aba ativa, ids regenerados/estruturas cue→faixa, tempos ABSOLUTOS com playhead remoto, visibilidade/profundidade herdadas + colisão de nome, single-emit + extensão de duração + seleção, rejeições atômicas). Verificado no browser (sessão pyrolab-t028): Ctrl+C sem seleção → toast `Camada "Camada 1" copiada.` + envelope format=layer com 2 faixas/2 cues; Ctrl+V → aba `Camada 1 2` criada após a ativa e tornada ativa + toast `Camada "Camada 1 2" criada com 2 elementos.`; Ctrl+Z em UMA etapa desfaz com toast `Desfeito: colar camada "Camada 1"`. show-store 47/47 + show-clipboard 38/38; build verde (depends on T024, T027)

**Checkpoint**: US5 completa — clonagem de camadas com configurações dentro do show e entre janelas; origem intacta; persistência salvar/reabrir verificada.

---

## Phase 8: Paridade MCP (transversal — FR-020..FR-022, lado MCP da FR-025)

**Purpose**: Capacidade programática de duplicar camada inteira e remoção do teto de cues na superfície MCP local, sem alterar o encaixe headless nem o undo do bridge. Sem label de user story (requisitos transversais da spec).

- [X] T029 Registrar a tool 18 `duplicate_layer` em `src/mcp/createMcpServer.ts` + operação de sessão `duplicateLayer` em `src/mcp/ShowSession.ts` conforme `contracts/mcp-duplicate-layer.md`: input `layerId: string` obrigatório; output de sucesso `{ layer (ShowLayer nova, id regenerado), name, trackCount, cueCount, position (índice na ordem canônica, imediatamente após a original) }`; erro estruturado `LAYER_NOT_FOUND` via `McpError` quando a camada não existe (sessão inalterada); chamada ÚNICA e atômica reutilizando `ShowStore.duplicateLayer` (T027); guard estrito `.fw` (`src/mcp/FwFileAccess.ts`), encaixe headless "primeira camada visível" (FR-020) e ponte/undo do bridge (`src/mcp/LiveBridgeServer.ts`, FR-021) permanecem INALTERADOS (depends on T027) — NOTA: implementado `ShowSession.duplicateLayer(layerId)` (pré-checagem de existência → `LAYER_NOT_FOUND` com hint; guard `MAX_LAYERS_EXCEEDED` quando o store retorna null; `bumpRevision('mcp')` padrão da sessão; resposta com cópia rasa da camada + contagens) e tool registrada entre `manage_layer` e `manage_track` seguindo o padrão dos handlers existentes (`formatMcpJsonResult`/`formatMcpErrorResult`). FwFileAccess, encaixe headless e LiveBridgeServer intocados
- [X] T030 Estender `tests/unit/mcp-server-tools.test.ts`: `duplicate_layer` com sucesso em paridade de cues/faixas/configuração da origem; colisão de nome ganha sufixo; posição correta na ordem canônica; id inexistente → `LAYER_NOT_FOUND` com sessão inalterada; `add_cues` acima de 2000 cues no total ACEITO sem `MAX_CUES_EXCEEDED` (FR-025); catálogo sem `limits.maxCues` mas com os demais limites anunciados; rodar `PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp && npm run build:mcp` verdes (bundle `public/mcp/pyrolab-mcp.mjs` regenerado) (depends on T004, T029) — NOTA: +2 testes em mcp-server-tools.test.ts (duplicação de "Final" com 2 faixas/2 cues autorais → paridade de seeds `[7,42]`, posição 1, colisão `Final cópia( 2)?` ≤ 40 chars, segunda duplicação ainda cai imediatamente após a ORIGEM, `LAYER_NOT_FOUND` estruturado sem mutar a sessão; 11 lotes × 200 cues = 2200 aceitos sem teto + catálogo sem `maxCues` mantendo minSeed/maxLayerNameLen/etc). mcp-standalone.test.ts atualizado 17→18 tools (bundle estático). typecheck:mcp + build:mcp verdes; mcp-server-tools 12/12 + mcp-standalone 2/2 + firework-catalog verde; web build verde
- [X] T031 Verificar FR-020/FR-021 sem mudança de código: encaixe headless sem camada/faixa informada continua mirando a primeira camada visível (`findTrackForSkyDrop` sem `preferredLayerId` — o MCP simplesmente não o passa; confirmar cobertura em `tests/unit/show-store.test.ts` ou acrescentar caso); `src/mcp/LiveBridgeServer.ts` e sua pilha de undo inalterados (o payload de sync carrega o projeto serializado, que já inclui a nova ordem canônica e o view state estendido automaticamente); alterações vindas da ponte não são revertidas pelo `Ctrl+Z` do editor (**confirmar comportamento documentado em `data-model.md` §3**: `onApplyRemoteProject` em `src/main.ts:1286` chama `store.loadProject`, o que também limpa a pilha local de undo) (depends on T004, T023) — NOTA DE VERIFICAÇÃO (2026-12-23, zero mudança de código): (1) FR-020 — `ShowSession.resolveTargetLayer` (~L1071-1072) continua resolvendo sem layerId/layerName para a primeira camada visível com fallback `layers[0]`; o `addCues` passa o id da camada RESOLVIDA (que é a primeira visível) como `preferredLayerId` do `findTrackForSkyDrop` — comportamento equivalente ao enunciado, inalterado por esta feature; cobertura já existente e verde: show-store.test.ts "allocates first free track top-to-bottom within first visible layer…" (~L342) + "targets second layer when first layer is hidden…" (~L368) e mcp-server-tools.test.ts ~L712 ("auto-targeted first visible layer"); nenhum caso novo necessário. (2) FR-021 — `git diff main...HEAD --stat` vazio para `src/mcp/LiveBridgeServer.ts` e `src/mcp/FwFileAccess.ts`: ambos intocados no branch. (3) Comportamento documentado confirmado em `data-model.md` §3 ("Nota (ponte MCP)": apply remoto passa por `loadProject`, limpa a pilha local de Ctrl+Z e mantém o "Desfazer" próprio da ponte conforme FR-021); no código atual `onApplyRemoteProject` está em `src/main.ts:1651-1657` (a citação `:1286` do tasks.md/data-model drifted para a linha 1651 após os wires de T013-T016 — conteúdo idêntico, comentário "T016 + data-model §3" presente). show-store 47/47 verde nesta verificação

**Checkpoint**: Paridade MCP completa — `duplicate_layer` atômica com erros estruturados, catálogo sem teto e comportamento headless/bridge comprovadamente inalterado.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Documentação, regressão e validação end-to-end da feature.

- [X] T032 Atualizar documentação: `README-MCP.md`, `public/mcp/install.md` e `AGENTS.md` — contagem de tools 17 → 18 com descrição da `duplicate_layer` (requisito de teste de `contracts/mcp-duplicate-layer.md`), corrigir drift pré-existente `"9 paletas químicas"` → `"11 paletas de cor"` em `public/mcp/install.md`, referências de versão do `.fw` v6 → v7 com compatibilidade integral v1–v6 e os novos módulos na árvore de estrutura (`src/ui/LayerTabsBar.ts`, `src/show/UndoHistory.ts`, `src/show/ShowClipboard.ts`) — NOTA: README-MCP.md (`.fw` v6→v7 em 2 pontos, "18 Tools" + `duplicate_layer` na lista) e AGENTS.md (bloco `.fw` v7 com estado de visão salvo — aba ativa/seleção múltipla —, "18 ferramentas" + menção à duplicação atômica, árvore: FwFormat v4→v7, createMcpServer 17→18 tools, novas linhas UndoHistory.ts/ShowClipboard.ts/LayerTabsBar.ts e descrição de TimelineView atualizada p/ camada ativa+marquee) atualizados; `public/mcp/install.md` JÁ estava correto ("11 paletas de cor", sem contagem de tools/v6 — drift tinha sido resolvido em feature anterior, verificado por grep); bônus: mesmo drift "9 paletas químicas" existia em 2 strings de descrição em `src/mcp/createMcpServer.ts` (resource `pyrolab://catalog` + prompt guiado) e foi corrigido p/ "11 paletas de cor" (typecheck:mcp + build:mcp regenerando o bundle); seção histórica do feature 010 em AGENTS.md ("Persistência .fw v6…") preservada como changelog
- [ ] T033 Validação final: `PATH="$HOME/.local/node/bin:$PATH" npm test` + `npm run build` (+ `typecheck:mcp`/`build:mcp`, pois `src/mcp` foi tocado) verdes; executar TODO o `quickstart.md` S1–S8 em Chrome e Firefox (incluindo cross-window S2, show > 2000 cues S7 e MCP S8 via `./mcp.sh`; cobrindo SC-001, SC-002, SC-004, SC-005, SC-007, SC-009, SC-010); regressão SC-008 — Play Preview, Play Show com Loop, Modo Teste, marcadores no céu e drop da biblioteca funcionando de forma idêntica ou com a única mudança esperada (alvo de drop/cola passando a ser a camada ativa) — NOTA PARCIAL (2026-12-23): (a) AUTOMAÇÃO VERDE: suite completa 256/257 (`npm test`; única falha = flake ambiental conhecido SC-004 em `deterministic-scrub` sob carga paralela — passa 8/8 duas vezes isolado), `npm run build` verde, `typecheck:mcp` + `build:mcp` verdes; (b) S8 smoke real via stdio (`dist-mcp/index.mjs`, script `t033_mcp_smoke.py`): handshake OK, `tools/list` = **18 tools** incluindo `duplicate_layer` (schema com `layerId` obrigatório), chamada ao vivo duplicando a camada default → `"Camada 1 cópia"` na posição 1; catálogo sem `maxCues` coberto por firework-catalog + mcp-server-tools; (c) SC-008 regressão em estado real (browser, sessão pyrolab-t033): drop da biblioteca no céu → 2 cues na camada ativa; preview via Espaço tocando; toggle Loop `aria-pressed=true`; Modo Teste ↔ Voltar ao Planejador preservando o show (abas/faixas intactas); Play Show/Arquivo/Câmera 3D/MCP presentes na top bar; (d) S1/S3/S4/S5/S6 já cobertos pelos gates por tarefa (matriz de falhas t025, fluxo camada inteira copy→paste→undo t028) + suítes puras (show-store 47, show-clipboard 38, undo-history, fw-format 16 com >2000 cues); S7 coberto por fw-format (>2000 cues encode/decode) e mcp-server-tools (2200 cues aceitos). PENDENTE: apenas a matriz manual restante do quickstart (S3–S7 no navegador real). ATUALIZAÇÃO (2026-12-23): S2 cross-window CONFIRMADO pelo usuário em navegador real ("Copy e paste entre páginas funcionou") — o limitador de ambiente registrado em T026 não se aplicava ao navegador do usuário; Firefox segue não instalado neste host. T033 segue `[ ]` enquanto a matriz manual S3–S7 não for concluída

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências — inicia imediatamente
- **Foundational (Phase 2)**: depende do Setup — BLOQUEIA todas as user stories (T003 barra T004 por conflito em `ShowTypes.ts`/`ShowStore.ts`; T002 é módulo novo e roda em paralelo)
- **User Stories (Phases 3–7)**: todas dependem da Foundational; entre si, seguem a ordem de prioridade da spec — US1 → US2 → US4 (P1) → US3 → US5 (P2). US5 depende de US3 (envelope `"layer"`) e US4 (noção de "clicar na camada" via aba), exatamente como a spec declara. Um único implementador deve rodar as fases SEQUENCIALMENTE: US1/US2/US4 compartilham `src/main.ts`, `src/ui/TimelineView.ts` e `src/style.css` (conflitos de arquivo), apesar de poderem ser paralelizadas com equipe múltipla.
- **Paridade MCP (Phase 8)**: depende de US5 (`duplicateLayer` de T027) e da Foundational (T004)
- **Polish (Phase 9)**: depende de todas as fases anteriores

### User Story Dependencies

- **US1 (P1)**: inicia após Foundational; sem dependência de outras stories (usa `activeLayerId` com fallback primeira camada até a US4 existir — `data-model.md` §1)
- **US2 (P1)**: inicia após Foundational; usa o módulo de T002 e estende o binding mínimo de `Ctrl+Z` criado em T011
- **US4 (P1)**: inicia após Foundational; T023 (`.fw` v7) depende de T003/T004
- **US3 (P2)**: depende de US1 (envelope `"cues"` de T005 + fluxo de colagem de T011)
- **US5 (P2)**: depende de US3 (formato `"layer"`, T024) e US4 (camada ativa da aba); reutiliza `duplicateLayer` (T027)

### Within Each User Story

- Módulo puro (`src/show/`) antes do wiring UI/`main.ts`
- Store/clipboard (domínio testável) antes de TimelineView/LayerTabsBar (DOM)
- Cada operação em lote conta como UMA entrada de undo desde o primeiro dia (integração com T002)

### Parallel Opportunities

- **Phase 2**: T002 ∥ (T003 → T004)
- **US1**: T005 ∥ T006 (arquivos distintos); depois T007→T011 e T008→T009→T010→T012 em sequência (conflitos de arquivo)
- **US4**: T018 ∥ T019 (`LayerTabsBar.ts` novo vs `TimelineView.ts`)
- Após a Foundational, as cinco stories podem avançar em paralelo SE houver capacidade de equipe — com um único implementador, respeitar a ordem de fases acima

---

## Parallel Example: User Story 4

```bash
# Após T017 (moveLayer), lançar em paralelo (arquivos distintos):
Task: "T018 — criar src/ui/LayerTabsBar.ts (abas, overflow, DnD, menu contextual)"
Task: "T019 — cabeçalho da camada ativa em src/ui/TimelineView.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Concluir Phase 1 (Setup) e Phase 2 (Foundational — CRÍTICO: bloqueia todas as stories)
2. Concluir Phase 3 (US1): seleção múltipla + copiar/colar em lote + operações em lote com undo
3. **STOP and VALIDATE**: Independent Test da US1 + quickstart S1/S4
4. Demo se pronto — a dor principal ("não conseguimos copiar elementos da timeline") está resolvida

### Incremental Delivery

1. Setup + Foundational → fundação pronta
2. US1 → validar isoladamente → MVP
3. US2 (undo global completo) → US4 (abas de camadas) → cada uma entrega valor sozinha
4. US3 (interoperabilidade entre janelas/apps) → US5 (cópia de camada inteira)
5. Paridade MCP → Polish/validação final

---

## Notes

- [P] = arquivos distintos, sem dependências pendentes; [Story] mapeia a tarefa à user story para rastreabilidade
- Citations a `data-model.md` (§1–§7) são a fonte canônica de restrições de campos — não duplicar os limites nas tarefas além do necessário
- A seleção nunca atravessa camadas: shift-clique e marquee operam apenas sobre blocos da camada exibida; ao trocar de aba a seleção é mantida e o inspetor denuncia a camada dona (FR-017/R12)
- `Gap plan→código` coberto por T003: `src/ui/SkyStageOverlay.ts` lê `project.view.selectedCueId` em 3 pontos (~400/~417/~440) e não constava na árvore de estrutura do `plan.md`
- Wiring DOM de teclado não tem harness de testes no repositório — coberto manualmente via quickstart S1–S6 (`contracts/keyboard-shortcuts.md`)
- **Gate visual (decisão do usuário, 2026-12-22)**: as tarefas visuais (T008, T010, T018, T019, T021 + polimento de `src/style.css`) só podem ser marcadas `[x]` após verificação por estado real — subir `./dev.sh`, capturar screenshots (`capture_screenshot` via browser) dos estados: barra padrão; overflow 10+ abas com nomes longos em meia-tela 16:9; arraste de aba com indicador de inserção; marquee ativo; camada oculta esmaecida + badge; banner do inspetor; toasts — iterando o CSS até adequação à linguagem dark translúcida existente (laço de visão local verificado: `browser_exec` + `vision_analyze`); salvar os screenshots e informar os caminhos absolutos ao usuário para conferência
- Commit após cada tarefa ou grupo lógico; parar em qualquer checkpoint para validar a story isoladamente
- Evitar: tarefas vagas, conflitos no mesmo arquivo entre tarefas marcadas [P], dependências entre stories que Quebrem a independência
