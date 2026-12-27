# Tasks: Esconder Foguetes por Camada e Individualmente (feature 023)

**Input**: Design documents from `specs/023-scoped-rocket-hiding/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/fw-format-v12.md, contracts/mcp-ascent-parity.md, contracts/timeline-status-icons.md, quickstart.md

**Tests**: A especificação e o plano exigem cobertura Vitest da lógica pura (`src/show/*`), das tarefas RED do contrato `.fw` v12 e da paridade MCP — os testes fazem parte das fases abaixo.

**Organização**: tarefas agrupadas por user story (US1 escopos camada/cue na reprodução, US2 persistência `.fw`/clipboard/duplicação, US3 paridade MCP).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos distintos, sem dependência de tarefa incompleta)
- Gates por tarefa: `PATH="$HOME/.local/node/bin:$PATH" npm run build` + suíte(s) afetada(s); tarefas que tocam `src/mcp/` ou `src/show/` rodam também `npm run typecheck:mcp` + `npm run build:mcp` antes dos testes (par da skill pyrolab-spec-workflow).

## Convenções desta feature

- Branch de trabalho: `023-scoped-rocket-hiding` cortada de `main` na T001; nenhum commit em `main`.
- A árvore de trabalho contém mudanças NÃO relacionadas a esta feature (`SandboxVisualPanel.ts` untracked + diffs em engine/style/main). Não stagear nem commitar esses arquivos em nenhuma tarefa desta feature; tocá-los só onde indicado (T011 reaproveita o padrão, não o código pendente).
- Commit por tarefa (ou grupo lógico fechado): `T0NN: <pt-BR resumo>`, com `[X]` nesta linha no mesmo batch.
- Tarefas RED (`tests/`): só marcar `[X]` quando a falha for atribuível à implementação AUSENTE (assert de comportamento), não a bugs do próprio builder do teste.
- Lógica pura em `src/show/*` com Vitest; fiação em `src/ui/`/`src/main.ts` validada pelo gate de navegador do quickstart (browser_exec como ground truth).
- Escopo de test: arquivos em `tests/unit/` (o include do Vitest é `tests/**`).

---

## Phase 1: Setup

**Purpose**: preparar a branch e congelar os artefatos da feature.

- [X] T001 Cortar a branch `023-scoped-rocket-hiding` a partir de `main` (`git fetch origin && git checkout -b 023-scoped-rocket-hiding origin/main`) e commitar TODOS os artefatos untracked de `specs/023-scoped-rocket-hiding/` (spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md, checklists/) com mensagem `Plano 023: Phase 0/1 — decisões R1..R8 e contratos v12/MCP/ícones`. NÃO stagear arquivos fora de `specs/023-scoped-rocket-hiding/` (a árvore tem mudanças não relacionadas). Verificar antes com `git branch --show-current` (o BRANCH do setup reflete feature.json, não o checkout — skill).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: campos de domínio + resolver puro de cascata compartilhados por todas as stories.

**⚠️ CRÍTICO**: nenhuma story começa antes desta fase.

- [X] T002 [P] RED — criar `tests/unit/ascent-cascade.test.ts` cobrindo o resolver puro (research R1/R8): matriz de prioridade completa por canal (global × camada × cue, 3 estados, canais independentes — `data-model.md` §2, SC-003), herança total = comportamento clássico da feature 019, e `invertAscentOverride` (efetivo true ⇒ grava false; senão true; nunca undefined). Falhas devem ser atribuíveis à AUSÊNCIA do módulo.
- [X] T003 Adicionar os campos opcionais `hideAscentVisuals?: boolean` e `muteLaunchAudio?: boolean` em `ShowLayer` e em `ShowCue` (`src/show/ShowTypes.ts:64/115`), com JSDoc no padrão dos campos existentes (`launchDepthCm`). Cite `data-model.md` §1.1 (`ShowLayer.hideAscentVisuals`, `ShowLayer.muteLaunchAudio`) e §1.2 (`ShowCue.hideAscentVisuals`, `ShowCue.muteLaunchAudio`): `undefined` = herdar; `true`/`false` = override explícito; canais independentes; irrelevantes em camadas de áudio e sem efeito em `mine`. Gate: `npm run build` verde.
- [X] T004 Implementar `src/show/AscentCascade.ts` (NOVO) conforme research R1 e `data-model.md` §2: `resolveAscentPresentation(cue?, layer?, settings)` com ordem cue → camada → projeto por canal; `invertAscentOverride`; validadores estritos por campo (booleano ou undefined, erro acionável pt-BR) para consumo do store/MCP/codec. Gate: build + T002 verde.
- [X] T005 Mutadores no `src/show/ShowStore.ts`: novo mutador de camada (`set_ascent` — patch estrito `boolean | undefined`, recusa em `kind = 'audio'`) e extensão do `UpdateCuePatch` (`updateCue`, L2416) com os 2 campos do cue; snapshot undo automático via mecanismo existente (FR-009). Cobrir em `tests/unit/show-store.test.ts`: patch isolado por campo, recusa em camada de áudio, restauração via undo (capturar escalares antes do mutador — skill). Gate: suíte `show-store.test.ts` + build + par MCP se `src/show/` tocado.

**Checkpoint**: domínio pronto; stories podem começar.

---

## Phase 3: User Story 1 — Esconder a subida por camada e foguete a foguete (Priority: P1) 🎯 MVP

**Goal**: com decisões em camada/cue, Play Preview/Play Show suprimem os efeitos de ascensão (corpo/rastro, fumaça, clarão de disparo, luz dinâmica, reflexo) e o áudio de morteiro SOMENTE nos escopos marcados; cue individual vence camada, que vence projeto; Modo Teste inicia sempre visível+audível com toggles próprios de sessão.

**Independent Test**: quickstart §1–§2 + §8 — show com 2+ camadas e cues na mesma faixa; esconder em camada A + um cue da camada B; Preview esconde só os marcados, explosões idênticas em ponto/tempo (±1 frame); alternância imediata sem reiniciar; undo restaura.

- [X] T006 [P] [US1] RED — criar `tests/unit/ascent-scoped.test.ts` cobrindo os gates por-foguete (research R2): (a) com flag por-launch ativa, nenhum spawn de sparks de cabeça/cauda, nenhum smoke e `onSurfaceLaunchFlash` nunca invocado para esse foguete; (b) foguete vizinho na mesma camada sem flag mantém ascensão completa; (c) detonação dispara nos mesmos alvos/tempo com vs. sem flags (mesma chamada de lançamento variando só presentation); (d) `audio.onLaunch` suprimido por `muteLaunchAudio` por-foguete; explosões/`onMineLaunch` intactas; (e) `mine` intocado. Dublês mínimos de pools/audio; falhas atribuíveis à AUSÊNCIA dos gates por-foguete.
- [X] T007 [US1] Tornar os gates de apresentação POR-FOGUETE em `src/engine/systems/RocketSystem.ts`: `launch()` ganha 2 parâmetros booleanos apêndice (defaults = valores globais atuais, preservando bit a bit o clássico) gravados no entry `Rocket` (L368); os gates do loop de update (sparks cabeça ~L488, cauda ~L528, fumaça ~L591), o clarão de superfície (L358) e `audio?.onLaunch` (L409-411) leem os campos do foguete em vez dos globais. Balística/flightTime/detonação/rngState intactos (FR-007). Gate: build + T006 (subset por-foguete).
- [X] T008 [US1] Luz dinâmica por-foguete (research R2 item 3): campo opcional `hideAscentVisual?: boolean` em `ActiveRocketLight` (`src/engine/systems/LightManager.ts:9`); `upload` ignora entradas marcadas; em `src/engine/FireworkEngine.ts` o call-site de `commitToRenderer` (L918-924) continua usando `NO_ROCKET_LIGHTS` apenas quando TODOS os foguetes ativos estão ocultos (ou mantém o gate global como otimização — decisão na implementação, registrando no commit). Agregadores/luzes de explosão intocados. Gate: build + T006 (subset luz).
- [X] T009 [US1] Propagação nos caminhos de lançamento (`src/engine/FireworkEngine.ts`): `CueLaunchOptions` (L61) ganha `hideVisuals?: boolean; muteAudio?: boolean`; `launchAtNormalizedPoint` propaga até `rockets.launch`; `fireCueDeterministic` (L933) recebe o par presentation no mesmo padrão do callback resoltor de profundidade (`resolveDepth`) para que `seekShowToTime`/reconstrução usem a mesma decisão; `previewSingleCue` idem. Gate: build + suítes afetadas (inclui `deterministic-scrub`).
- [X] T010 [US1] Fiação em `src/main.ts`: no `onFireCue` do playback (L656+) e nos caminhos de seek/preview, resolver a cascata (`resolveAscentPresentation` com cue + camada do cue + settings) e passar os 2 booleans; manter `syncAscentPresentationToEngine` como elo do projeto para o default. Alternância em camada/cue tem efeito imediato nos próximos lançamentos sem reiniciar (FR-008); marcadores 2D/guias do Planejador intocados (edge case da spec). Gate: build + suítes afetadas.
- [X] [P] [US1] Criar `src/ui/SandboxAscentPanel.ts` (NOVO — botão+popover discreto no Modo Teste, padrão dos painéis sandbox existentes) com estado de SESSÃO `{ hideVisuals, muteAudio }` default `false/false`, reset ao entrar/sair do modo via `setAppMode` (hook existente ~L1855), ignorando settings/show/undo (FR-007); wiring em `src/main.ts` para `engine.launchAtScreenPoint` (L3700) com os toggles de sessão. Labels pt-BR; estilo minimalista.
- [X] [P] [US1] UI de camada: dois seletores tri-state ("Esconder subida (visual)" / "Silenciar subida (áudio)"; Herdar/Ativo/Inativo em pt-BR) no `openLayer` de `src/ui/SettingsModal.ts` (L93), mutando via T005 (undo automático). SC-005: localizáveis em < 30 s a partir do menu de camada.
- [X] [P] [US1] UI de cue: os mesmos dois itens tri-state no `src/ui/CueContextMenu.ts` (L21) e na seção correspondente do inspetor de bloco (`src/ui/TimelineView.ts` ~L1591), mutando via T005; voltar a "herdar" disponível nesses dois pontos (Q da spec).
- [X] [US1] Ícones de status interativos no header do bloco (`src/ui/TimelineView.ts` L2354-2358) conforme contracts/timeline-status-icons.md: dois botões entre `tl-clip-icon` e `tl-clip-name` (foguete branco/traço vermelho; megafone branco/mutado), refletindo o EFETIVO via `resolveAscentPresentation`; clique = `invertAscentOverride` em `captureGestureEdit` com `stopPropagation`+`preventDefault` no pointerdown (sem arrasto); omissão em `mine` (`resolved.hasAscent === false`); truncamento: nome ellipsis primeiro, ícones omitidos sob limiar determinístico de px sobre `widthPx` (L2326); glifos SVG inline na família de `EYE_OPEN_SVG`/`EYE_OFF_SVG` (L143-144) + classe CSS de estado vermelho em `src/style.css`; tooltips pt-BR. Depende de T004/T010 (estado efetivo no render).
- [X] [US1] Gate de navegador do US1: dev server em :5173 + sessão browser nomeada — (a) estados branco/vermelho dos ícones nas combinações da cascata (global/camada/cue); (b) clique inverte override local, cria 1 entrada de undo e NÃO arrasta o bloco; (c) `mine` omite os ícones; (d) bloco estreito oculta os ícones; (e) Play Preview esconde só os escopos marcados com explosões idênticas; (f) sandbox inicia visível+audível e toggles não tocam o show. Screenshots com caminhos absolutos reportados; métricas assertivas via `js()` (skill browser-visual-gate).

**Checkpoint**: US1 funcional e testável isoladamente (MVP).

---

## Phase 4: User Story 2 — As decisões acompanham o show salvo (Priority: P2)

**Goal**: `.fw` v12 preserva as decisões por camada/cue nos 3 estados; legado v1–v11 abre sem erro com tudo "herdar"; duplicação de camada e clipboard (Ctrl+C/Ctrl+V de cues e camadas) preservam `herdar`/`true`/`false`.

**Independent Test**: quickstart §3 + §9 — salvar `.fw` com decisões e reabrir ⇒ idêntico; abrir `.fw` v11 anterior ⇒ sem erro, tudo herdar; duplicar camada e colar cues ⇒ estados preservados.

- [X] [P] [US2] RED — estender `tests/unit/fw-format.test.ts`: round-trip v12 nos 3 estados × 2 canais × {camada, cue}, show clássico sem bits extra (payload idêntico a v11 + byte de versão), mix explícito (`true` num canal + `false` no outro); contrato em contracts/fw-format-v12.md §2–§6. Atualizar as 16 asserções do writer `toBe(11)` → `toBe(12)` NO MESMO batch da implementação (T017) — aqui apenas criar os casos RED de decode; matriz legada v1–v11 intocada.
- [X] [US2] Implementar `.fw` v12 em `src/show/FwFormat.ts` conforme contracts/fw-format-v12.md e research R3: `FORMAT_VERSION_V12 = 12` (writer passa a gravar 12); bits `LAYER_FLAG_APEX_EXT = 0x20` / `CUE_FLAG_APEX_EXT = 0x80` + uint8 condicionado (2 bits por canal, reserved=herdar no decode) gravados após os campos condicionais do registro; camada de áudio nunca grava (parity política burst da 015); bumps `toBe(11)`→`toBe(12)` (16 ocorrências). Cite `data-model.md` §4. Gate: suíte `fw-format.test.ts` completa (matriz legada verde SEM edições) + build + par MCP.
- [X] T018 [P] [US2] Clipboard em `src/show/ShowClipboard.ts`: campos opcionais `hideAscentVisuals?`/`muteLaunchAudio?` nos payloads de cue (`ShowClipboardCuePayload`, L51) e de camada; envelope v1 mantido (ausente = herdar, envelopes antigos validam — research R7). Cobrir round-trip cues+layer com os 3 estados em `tests/unit/show-clipboard.test.ts`. Gate: suíte + build + par MCP.
- [X] T019 [P] [US2] Duplicação de camada: `duplicateLayer` (`src/show/ShowStore.ts:1319`) preserva os 2 campos da camada e os 2 de cada cue clonado, com o guard `kind !== 'audio'` como nas profundidades (FR-010/US2-cenário-3). Cobrir em `tests/unit/show-store.test.ts` (capturar escalares antes do mutador). Gate: suíte + build + par MCP.
- [X] T020 [US2] Gate de navegador do US2: salvar show com decisões (camada+cue, misturando estados), F5/reabrir ⇒ ícones e reprodução preservados; abrir `.fw` legado (v11 gerado pré-feature) ⇒ carrega sem erro com tudo herdar; Ctrl+C/Ctrl+V de cue e de camada e botão duplicar camada ⇒ decisões idênticas no destino. Browser_exec como ground truth + screenshot.

**Checkpoint**: US1 e US2 independentes.

---

## Phase 5: User Story 3 — Paridade com automação via MCP (Priority: P3)

**Goal**: `manage_layer`/`add_cues`/`update_cues` criam e alternam as decisões; `inspect_show` reporta cru + efetivo; ponte ao vivo sincroniza — contagem de tools permanece 20.

**Independent Test**: quickstart §6 — via stdio JSON-RPC: criar show com camada/cue marcados, inspecionar efetivos, alternar por update e conferir persistência no snapshot.

- [X] T021 [P] [US3] RED — estender `tests/unit/mcp-server-tools.test.ts` conforme contracts/mcp-ascent-parity.md: ação `set_ascent` (+recusa em camada de áudio, hint pt-BR), `create` com campos, `add_cues`/`update_cues` com `boolean | null`, `inspect_show` reportando `ascent.hideVisualsEffective`/`muteAudioEffective`; contagem 20 SEM bump (verificar por grep as formas `toHaveLength(\d+)`, `toBe(\d+)`, `(\d+ tools)` antes de afirmar — skill).
- [X] T022 [US3] Implementar em `src/mcp/ShowSession.ts`: ação `set_ascent` no union `LayerActionInput` (L149-159) + campos em `create` (validação estrita `boolean | null`, erro acionável no padrão de L124-132); warning não bloqueante em `mine` (parity 008). Gate: par `typecheck:mcp`+`build:mcp` + suíte + T021 subset.
- [X] T023 [US3] Campos por cue em `add_cues`/`update_cues` (schemas zod em `src/mcp/createMcpServer.ts`) e relatório de inspeção em `src/show/ShowDiagnostics.ts` (bloco `ascent` cru + efetivo por camada/cue, ao lado do bloco 019 em L331). Gate: par MCP + suítes + T021 verde.
- [X] T024 [US3] Ponte ao vivo + bundle: teste de round-trip encode-light/decode do snapshot com decisões em camada/cue (precedente 019/T015) e smoke `python3 scripts/mcp-stdio-smoke.py --expect-tools 20` contra o bundle regenerado. Gate: suite completa + smoke.

**Checkpoint**: todas as stories independentes.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T025 Executar a validação do quickstart.md em lote (gates automatizados: suite completa, `npm run build`, par MCP, smoke stdio) e registrar a seção datada `## Registro de validação` mapeando cada cenário SC-001..SC-008 ao mecanismo que o verificou (automação/sessão de navegador/pendência honesta do que restar manual); não marcar `[X]` o que não foi exercitado.
- [X] T026 [P] Sincronizar documentação: uma linha na descrição da feature em `AGENTS.md` (seção de features + contagens se aplicável) e grep de drift de versões/contagens citadas (v11→v12 nos docs tocados pela feature — corrigir apenas ocorrências desta feature, reportar as demais).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: imediato — corta a branch e commita os artefatos.
- **Foundational (Phase 2)**: depende da T001 — BLOQUEIA todas as stories.
- **US1 (Phase 3)**: após Foundational; interno: T006 RED → T007/T008 (engine) → T009 (propagação) → T010 (wiring main.ts) → T014 (ícones) → T015 (gate navegador); T011/T012/T013 paralelas entre si após T005.
- **US2 (Phase 4)**: após Foundational; T016 RED pareia com T017 (mesmo arquivo de teste — T017 inclui o bump do writer); T018/T019 paralelas; T020 fecha.
- **US3 (Phase 5)**: após Foundational e idealmente após US1/US2 (evita conflito de suíte); T021 RED → T022 → T023 → T024.
- **Polish (Phase 6)**: após as stories desejadas concluídas.

### Within Each User Story

- Tests RED falham antes da implementação (falha atribuível à ausência do gate/campo/codec).
- Domínio puro antes de engine/UI; fiação antes do gate de navegador.

### Parallel Opportunities

- T002 ‖ T003 (arquivos distintos); T011 ‖ T012 ‖ T013; T018 ‖ T019; T026 com qualquer tarefa de doc não conflitante.
- US1/US2/US3 podem progredir em paralelo após Foundational (mesmo que sequencial nesta sessão single-dev).

## Parallel Example: User Story 1

```text
Task T012 "Seletores tri-state no SettingsModal.openLayer"
Task T013 "Itens tri-state no CueContextMenu + inspetor"
Task T011 "SandboxAscentPanel.ts + wiring de sessão"   (após T005/T009)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. T001 → Phase 2 completa (T002–T005).
2. Phase 3 (T006–T015) → PARAR E VALIDAR: escondimento por camada/cue na reprodução + ícones + sandbox.

### Incremental Delivery

1. Foundational pronto → US1 (MVP) → US2 (persistência/clipboard) → US3 (MCP) → Polish.
2. Cada story entrega valor sem quebrar as anteriores; gates por tarefa mantêm `main` sempre buildável na branch.

## Phase 7: Convergence

- [X] T027 Corrigir override explícito `false` quando o global é `true`: em `src/engine/systems/RocketSystem.ts` substituir o OR (`this.hideAscentVisuals || scopedHideAscentVisuals` e `this.muteLaunchAudio || scopedMuteLaunchAudio`) por precedência estrita (parâmetro `boolean | undefined`, onde `true`/`false` vence o global e `undefined` herda o global), em `src/engine/FireworkEngine.ts` passar `options?.hideVisuals`/`options?.muteAudio` sem `?? false` e em `commitToRenderer()` enviar `this.rockets.rockets` sem o short-circuit global `this.ascentHideVisuals ? NO_ROCKET_LIGHTS`, e adicionar teste em `tests/unit/ascent-scoped.test.ts` cobrindo global `true` + escopo local `false` (visual, áudio e luz dinâmica ativos) per FR-003, US1/AC4, SC-003 (contradicts)
- [X] T028 Preservar `hideAscentVisuals` e `muteLaunchAudio` em `duplicateLayer` (`src/show/ShowStore.ts`) tanto na camada clonada (com guard `src.kind !== 'audio'`) quanto em cada cue clonado, e cobrir em `tests/unit/show-store.test.ts` per FR-010, US2/AC3 (missing)
- [X] T029 Implementar paridade MCP completa: ação `set_ascent` e campos em `create`/`add_cues`/`update_cues` em `src/mcp/ShowSession.ts` e `src/mcp/createMcpServer.ts`, bloco `ascent` (`hideVisuals`, `muteAudio`, `hideVisualsEffective`, `muteAudioEffective`) por camada/cue em `src/show/ShowDiagnostics.ts`, cobertura em `tests/unit/mcp-server-tools.test.ts` e smoke stdio com `--expect-tools 20` per FR-011, US3/AC1, SC-007 (missing)
- [X] T030 Adicionar testes de round-trip e validação de `hideAscentVisuals`/`muteLaunchAudio` (3 estados em payloads `cues` e `layer`, e rejeição em camada de áudio/tipo inválido) em `tests/unit/show-clipboard.test.ts` per FR-010 (partial)
- [X] T031 Executar o gate de navegador de persistência/clipboard/duplicação (T020), preencher `## Registro de validação` em `specs/023-scoped-rocket-hiding/quickstart.md` (T025) e atualizar referências `.fw` `v11` → `v12` e resumo da feature 023 em `AGENTS.md` (T026) per SC-004, plan: persistência `.fw` v12 (partial)

## Phase 8: Convergence

- [ ] T032 Repassar `hideAscentVisuals` e `muteLaunchAudio` em `pasteCuesEnvelope` (`src/show/ShowStore.ts`) ao chamar `this.addCue(...)` e adicionar teste em `tests/unit/show-store.test.ts` cobrindo os 3 estados (`true`, `false`, `undefined`) nos dois canais per FR-010 (missing)
- [ ] T033 Repassar `hideAscentVisuals` e `muteLaunchAudio` em `duplicateCue` (`src/show/ShowStore.ts`) ao chamar `this.addCue(...)` e adicionar teste em `tests/unit/show-store.test.ts` preservando os overrides na duplicação de cue (Ctrl+D / menu contextual) per FR-010 (partial)
- [ ] T034 Medir taxa de quadros do Play Preview com escondimentos ativos vs configuração clássica (queda ≤ 5%) e registrar a evidência em `## Registro de validação` de `specs/023-scoped-rocket-hiding/quickstart.md` per SC-006 (partial)
