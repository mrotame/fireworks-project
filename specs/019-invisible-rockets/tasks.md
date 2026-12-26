# Tasks: Foguetes Invisíveis em Ascensão (feature 019)

**Input**: Design documents from `specs/019-invisible-rockets/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/fw-format-v10.md, contracts/mcp-settings-parity.md, quickstart.md

**Tests**: A especificação e o plano exigem cobertura Vitest da lógica pura (`src/show/*`) e das tarefas RED do contrato `.fw` v10 e da paridade MCP — os testes fazem parte das fases abaixo.

**Organização**: tarefas agrupadas por user story (US1 visual+áudio na reprodução, US2 persistência `.fw`, US3 paridade MCP).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos distintos, sem dependência de tarefa incompleta)
- Gates por tarefa: `PATH="$HOME/.local/node/bin:$PATH" npm run build` + suíte(s) afetada(s); tarefas que tocam `src/mcp/` ou `src/show/` rodam também `npm run typecheck:mcp` + `npm run build:mcp` antes dos testes (par da skill pyrolab-spec-workflow).

## Convenções desta feature

- Branch de trabalho: `019-invisible-rockets` cortada de `main` na T001; nenhum commit em `main`.
- Commit por tarefa (ou grupo lógico fechado): `T0NN: <pt-BR resumo>`, com `[X]` nesta linha no mesmo batch.
- Tarefas RED (`tests/`): só marcar `[X]` quando a falha for atribuível à implementação AUSENTE (assert de comportamento), não a bugs do próprio builder do teste.
- Lógica pura em `src/show/*` com Vitest; fiação em `src/ui/`/`src/main.ts` validada pelo gate de navegador do quickstart.

---

## Phase 1: Setup

**Purpose**: preparar a branch e congelar os artefatos da feature.

- [X] T001 Cortar a branch `019-invisible-rockets` a partir de `main` (`git fetch origin && git checkout -b 019-invisible-rockets origin/main`) e commitar TODOS os artefatos untracked de `specs/019-invisible-rockets/` (spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md, checklists/) com mensagem `Plano 019: Phase 0/1 — decisões R1..R6 e contrato v10/MCP`. NÃO stagear `specs/017-session-autosave-restore/` (artefato de outra feature). Verificar antes com `git branch --show-current`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: campos de domínio + store compartilhados por todas as stories.

**⚠️ CRÍTICO**: nenhuma story começa antes desta fase.

- [X] T002 Adicionar os campos opcionais `hideAscentVisuals?: boolean` e `muteLaunchAudio?: boolean` em `ShowSettings` e no tipo de patch `UpdateSettingsPatch` em `src/show/ShowTypes.ts`, com JSDoc no padrão dos campos existentes (`launchDepthCm`). Cite `data-model.md` §1 (entidade `ShowSettings`: ambos ausentes/`false` = clássico; independência total entre os campos; sem transições entre eles). Gate: `npm run build` verde.
- [X] T003 Aplicar os dois campos no `updateSettings` e na clonagem/snapshot estrutural de `src/show/ShowStore.ts` (igualdade estrita, `changed = true`, dirty flag — padrão idêntico ao de `waterEnabled`), citando `data-model.md` §2 (`UpdateSettingsPatch.hideAscentVisuals`, `UpdateSettingsPatch.muteLaunchAudio`), e cobrir em `tests/unit/show-store.test.ts`: patch isolado de cada campo, invariância da outra, restauração via snapshot de undo (FR-010). Capturar escalares antes do mutador (mutação in-place — skill). Gate: suíte `show-store.test.ts` + `npm run build`.

**Checkpoint**: domínio pronto; stories podem começar.

---

## Phase 3: User Story 1 — Ver apenas as explosões, sem os foguetes subindo (Priority: P1) 🎯 MVP

**Goal**: com as opções ativadas nas Configurações do projeto, Play Preview/Play Show/Modo Teste suprimem TODOS os efeitos da ascensão (corpo/rastro, fumaça, clarão de disparo, luz dinâmica de subida, reflexo da subida) e o áudio de morteiro/subida, com explosões idênticas em ponto/tempo.

**Independent Test**: quickstart §3–§5 — show com 3+ fogos, ativar opções, reprodução sem rastro/clarão de disparo; explosões nos mesmos instantes (±1 frame); mortar mudo com explosões intactas; alternância imediata; undo restaura.

- [X] T004 [P] [US1] RED — criar `tests/unit/ascent-presentation.test.ts` cobrindo os gates puros (research R2/R3): (a) com `hideAscentVisuals`, nenhum spawn de sparks de cabeça/cauda e nenhum `smoke.spawn` durante a ascensão, e `onSurfaceLaunchFlash` nunca invocado; (b) detonação (`onDetonate`) dispara nos mesmos alvos/tempo com a flag ativa vs. inativa; (c) com `muteLaunchAudio`, `audio.onLaunch` não é chamado e explosões/`onMineLaunch` permanecem; (d) `Mine` (`ascentStyle === 'none'`) intocado pelas duas flags (Q4). Usar dublês mínimos de pools/audio; falhas devem ser atribuíveis à AUSÊNCIA dos gates.
- [X] T005 [US1] Implementar os gates visuais em `src/engine/systems/RocketSystem.ts` conforme research R2 itens 1–3: pular spawns de cabeça (L467-488), cauda (L504-561) e fumaça (L563-578) quando `hideAscentVisuals`; não invocar `trajectory.onSurfaceLaunchFlash` (L343-351) quando ativo; manter balística/`flightTime`/detonação/`rngState` intactos. O gate de áudio `audio?.onLaunch` (L394-401) é da T007 — não implementar aqui para evitar dois donos do mesmo arquivo em batches distintos. Green parcial esperado: subconjunto de sparks/fumaça/flash de T004.
- [X] T006 [US1] Suprimir a luz dinâmica da ascensão (research R2 item 4): quando `hideAscentVisuals`, o call-site do `LightManager.upload` em `src/engine/FireworkEngine.ts` passa lista vazia de foguetes subindo (`ActiveRocketLight`); agregadores/luzes de explosão intocados. Gate: build + T004 (subset luz).
- [X] T007 [US1] Adicionar setter `setAscentPresentation({ hideVisuals, muteAudio })` em `src/engine/FireworkEngine.ts` (dois primitivos, zero alocação, defaults `false`) e propagar até `RocketSystem.launch/update`; gate acústico: não chamar `audio?.onLaunch` quando `muteLaunchAudio` (research R3 — nenhum arquivo em `src/audio/` é tocado). Green de T004 completo.
- [X] T008 [US1] Fiação em `src/main.ts`: aplicar as settings do projeto ao engine via `setAscentPresentation` em todos os pontos de propagação de settings (troca de modo `setAppMode`, abertura/salvamento de show, mudança de settings via store e via bridge), incluindo o Modo Teste (FR-006; política da feature 010) — efeito imediato nos próximos lançamentos, sem reiniciar (FR-007). Marcadores 2D/guias de trajetória do Planejador intocados (FR-008). Gate: build + suítes afetadas.
- [X] T009 [P] [US1] UI em `src/ui/SettingsModal.ts`: dois checkboxes no bloco de Configurações do projeto — rótulos pt-BR ("Ocultar foguetes na subida" / "Silenciar áudio de subida") — com callbacks que chamam `store.updateSettings` (undo via T003), espelhando o padrão dos campos existentes do modal. SC-004: localizáveis em < 15s a partir de `Arquivo ▾ → Configurações…`.

**Checkpoint**: US1 funcional e testável isoladamente (MVP).

---

## Phase 4: User Story 2 — A opção acompanha o projeto salvo (Priority: P2)

**Goal**: as duas opções persistem no `.fw` com retrocompatibilidade integral v1–v9.

**Independent Test**: quickstart §6 — ativar ambas, salvar `.fw`, reabrir: ambas ativas e independentes; `.fw` legado abre com opções desativadas.

- [X] T010 [P] [US2] RED — estender `tests/unit/fw-format.test.ts` conforme `contracts/fw-format-v10.md` §5: round-trip v10 para `{true,false}`, `{false,true}`, `{true,true}`; show clássico em v10 ⇒ ambas ausentes no decode; buffers legados sintéticos v1–v9 (builders existentes do arquivo) ⇒ sem erro, ambas `undefined`; byte de apresentação truncado v10 ⇒ erro estrutural. A matriz legada existente deve permanecer verde SEM edições.
- [X] T011 [US2] Implementar em `src/show/FwFormat.ts`: `FORMAT_VERSION_V10`, constante do byte de apresentação (`presentationFlags` — bit `0x01 = hideAscentVisuals`, `0x02 = muteLaunchAudio`, reserva 0) gravada ao FIM do payload (após a tabela de Audio Cues, seção 7) somente quando versão ≥ 10, e leitura com gate `hasV10Fields` — cite `data-model.md` §3. CRC-32/sentinela intocados; nenhum offset legado deslocado. Gates: `fw-format.test.ts` verde (RED→GREEN) + matriz legada intacta + `npm run build`.

**Checkpoint**: US1 + US2 independentes.

---

## Phase 5: User Story 3 — Paridade com automação via MCP (Priority: P3)

**Goal**: `create_show`/`update_show_settings` aceitam as duas opções; `inspect_show` reporta estados efetivos; ponte ao vivo sincroniza (herdada do codec).

**Independent Test**: quickstart §7 — criar/alterar/inspecionar via MCP; valor inválido ⇒ erro com hint; chamada sem os campos ⇒ clássico.

- [X] T012 [P] [US3] RED — estender `tests/unit/mcp-server-tools.test.ts` conforme `contracts/mcp-settings-parity.md` §6: create com opções ativas ⇒ inspect reporta `true/true`; update alternando cada uma isoladamente; valores não-booleano (`"sim"`, `1`, `null`) ⇒ erro com hint; chamada sem os campos ⇒ `false/false`.
- [X] T013 [US3] Implementar a paridade: validação booleana estrita dos dois campos no patch de settings em `src/mcp/ShowSession.ts` (padrão `waterEnabled`, `McpDomainError` com hint; ausência = no-op; `null` NÃO aceito — omitir/`false` para o clássico), schemas zod em `src/mcp/createMcpServer.ts` (`create_show` e `update_show_settings`) e reporte dos estados efetivos em `inspect_show` via `src/show/ShowDiagnostics.ts`. Sem tool nova (contagem 19 inalterada); `get_pyrolab_catalog` sem mudança.
- [ ] T014 [US3] Gates de paridade MCP: `npm run typecheck:mcp` + `npm run build:mcp` (bundle estático exercitado por `tests/unit/mcp-standalone.test.ts` — contagem não muda) + `python3 scripts/mcp-stdio-smoke.py --expect-tools 19`. Ponte ao vivo: nenhum código novo em `src/mcp/LiveBridgeServer.ts`/`src/ui/McpBridgeClient.ts` (snapshot viaja no codec `.fw` — R5); confirmar por inspeção que o `/state` não valida settings individualmente.

**Checkpoint**: as três stories independentes.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [ ] T015 [P] Verificação de drift de documentação/strings: grep repo-wide por referências a settings que listam campos (`waterEnabled`, `launchDepthCm` em descrições de tools/prompts em `src/mcp/createMcpServer.ts` e README-MCP.md) e decidir se as novas opções precisam aparecer; regenerar bundle se houver mudança em `src/mcp/`.
- [ ] T016 Executar `quickstart.md` de ponta a ponta: batch automatizado (§1 gates + §7 smoke), rodar `tests/unit/deterministic-scrub.test.ts` isolado (alvo estrito < 100ms — skill) e registrar em quickstart.md uma seção `## Registro de validação` datada mapeando cada cenário/critério (SC-001..SC-006) ao mecanismo que o verificou; cenários manuais de navegador (§3–§5, §8) ficam listados como pendência honesta se não exercitados — só marcar tarefas desta fase como `[X]` o que foi realmente verificado.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: imediato.
- **Foundational (Phase 2)**: após Setup; BLOQUEIA todas as stories (T003 depende de T002).
- **US1 (Phase 3)**: após Foundational. Dentro: T004 (RED) paralela ao início; T005 → T006 → T007 sequenciais (T005/T007 compartilham `RocketSystem.ts`; T006/T007 compartilham `FireworkEngine.ts`); T008 após T007; T009 paralela a T005–T008 (arquivo distinto).
- **US2 (Phase 4)**: pode iniciar em paralelo a US1 após Foundational (arquivos distintos: `FwFormat.ts`/`fw-format.test.ts`); T011 após T010.
- **US3 (Phase 5)**: após Foundational; T012 RED paralela, T013 após T012 (e depende de T002/T003), T014 após T013.
- **Polish (Phase 6)**: após as stories desejadas concluídas.

### Parallel Opportunities

- T004 ∥ qualquer trabalho de US2/US3 (arquivos distintos).
- T009 (SettingsModal) ∥ T005–T008.
- Fase 4 inteira ∥ Fase 3 (domínios disjuntos: `src/show/FwFormat.ts` vs `src/engine/*`).
- T012 → T013 sequenciais (RED → GREEN); T015 ∥ nada bloqueante.

## Parallel Example: User Story 1

```bash
# Após Foundational:
Task A: "T004 RED ascent-presentation.test.ts"   # tests/
Task B: "T009 checkboxes SettingsModal.ts"       # src/ui/ (independente)
# depois, sequencial: T005 → T006 → T007 → T008
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. T001–T003 (Setup + Foundational)
2. T004–T009 (US1) → **STOP and VALIDATE** via quickstart §3–§5

### Incremental Delivery

1. US1 → demo "só explosões"
2. + US2 → persistência `.fw` v10
3. + US3 → paridade MCP
4. Polish → validação final do quickstart

## Notes

- `[P]` = arquivos distintos, sem dependência pendente; labels `[US#]` só nas fases de story.
- Commit por tarefa com `[X]` no mesmo batch (convenção do repo — skill pyrolab-spec-workflow).
- Evitar: dois donos do mesmo arquivo em tarefas paralelas (RocketSystem: T005 antes de T007; FireworkEngine: T006 antes de T007); reedição da matriz legada `.fw`; tocar `src/audio/FireworkAudio.ts` (R3).