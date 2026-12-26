---

description: "Task list for feature 017 — Autosave de Sessão e Restauração ao Reabrir"
---

# Tasks: Autosave de Sessão e Restauração ao Reabrir (017)

**Input**: Design documents from `specs/017-session-autosave-restore/`

**Prerequisites**: plan.md, spec.md, research.md (D1–D7), data-model.md, contracts/session-cache-storage.md, contracts/restore-offer-ui.md, quickstart.md

**Tests**: incluídos — o plan.md lista `tests/unit/session-autosave.test.ts` como artefato da feature e a política é lógica pura em `src/show/` (convenção do repo: pure domain + Vitest).

**Organização**: tasks agrupadas por user story para implementação e teste independentes.

## Formato: `[ID] [P?] [Story] Descrição`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência de task incompleta)
- **[Story]**: a qual user story pertence (US1, US2, US3)
- Caminhos exatos do repo em `/home/otame/dev/fireworks-project`

## Convenções deste repo (gate por task)

- Antes de marcar/commitar cada task: `PATH="$HOME/.local/node/bin:$PATH" npm run build` + o(s) teste(s) afetado(s).
- Toda task que toca `src/show/` ou `src/mcp/` também roda `npm run typecheck:mcp` + `npm run build:mcp` antes dos testes (bundle estático `public/mcp/pyrolab-mcp.mjs`).
- Commit por task (ou grupo lógico apertado): `T0NN: <resumo pt-BR>`; marcar `[X]` no mesmo batch. Nunca deixar edições de duas tasks coexistirem sem commit.
- UI/visual verificado via dev server + sessão de navegador nomeada (gates C1–C7 do quickstart).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: preparar a branch da feature e o estado do repositório

- [X] T001 Cortar a branch `017-session-autosave-restore` a partir de `main` e commitar nela os artefatos de spec já existentes em `specs/017-session-autosave-restore/` (spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md, checklists/, tasks.md). Convenção do repo: nunca implementar/commitar código da feature direto em `main`; os artefatos ficam uncommitted até este passo.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: política pura + adaptador de storage — blocantes para todos os stories

**⚠️ CRITICAL**: nenhuma task de user story começa antes desta phase terminar

- [X] T002 Criar `src/show/SessionAutosavePolicy.ts` (módulo puro, sem DOM): tipos exportados `CacheRecord` (conforme `data-model.md`: `CacheRecord.schemaVersion`: `1`, `CacheRecord.savedAt`: string ISO 8601 UTC, `CacheRecord.fw`: `ArrayBuffer`) e `SessionAutosaveState` (conforme `data-model.md`: `SessionAutosaveState.pendingSave`, `SessionAutosaveState.lastSeenAuthorialRevision`, `SessionAutosaveState.offerPending`, `SessionAutosaveState.quotaWarned`); funções de decisão: `hasAuthorialChange(nextRevision, lastSeenRevision)` para marcar `pendingSave` somente quando a revisão autoral (`ShowStore.getAuthorialRevision()`) avançar (ignora emits puramente visuais como `updateView()` e `toggleLayerCollapsed()`, mesmo com `dirty === true` — research D3), limpar `pendingSave` após escrita bem-sucedida / `resetNew()` / `loadProject()` (imune a `markSaved()` limpar `dirty`), `isProjectNonEmpty(project)` comparando conteúdo autoral contra o default (camadas, faixas, cues, `audioAssets`, `audioCues`, `title`, `durationSec`, `settings` — ignorando `createdAt`, `updatedAt`, `view` e `layer.collapsed`), decidir oferta de boot (record presente + `schemaVersion` válido + payload decodificável + `isProjectNonEmpty(project)`), descarte em "Começar do zero" e invalidação (`schemaVersion` desconhecido ou decode falhou ⇒ apagar record — data-model.md §Validações, research D6). Sem IndexedDB/DOM aqui (Gate 1 do plan.md).

- [X] T003 [P] Criar `src/ui/SessionCacheStore.ts` conforme contracts/session-cache-storage.md: único ponto do app com IndexedDB; DB `pyrolab-session`, object store `session`, key fixa `"current"`; API `open()` (idempotente), `read()` (resolve `null` quando ausente, rejeita só por erro de infra), `write(record)` atômico propagando `QuotaExceededError` sem destruir o record anterior, `clear()`. Em erros de infra não-cota (ex.: `SecurityError`/modo anônimo sem IndexedDB), permitir que o chamador degrade graciosamente sem quebrar o app. Sem BroadcastChannel/lock (last-write-wins — research D7). Importa o tipo `CacheRecord` de `src/show/SessionAutosavePolicy.ts`. Gate: `npm run build`.

- [X] T004 [P] Criar `tests/unit/session-autosave.test.ts` cobrindo a política pura de T002: gating de `pendingSave` por `authorialRevision` (emit autoral marca; `updateView()`/`toggleLayerCollapsed()` com `dirty === true` NÃO remarcam; `markSaved()` NÃO limpa; `resetNew`/`loadProject` cancelam pendência), `isProjectNonEmpty()` (ignora `createdAt`, `updatedAt`, `view`, `layer.collapsed`; detecta cues, camadas extras, áudio, título, duração e settings alterados), decisão de oferta (ausente ⇒ sem oferta; válido não-vazio ⇒ oferta; vazio com timestamps diferentes ⇒ sem oferta; inválido/corrompido ⇒ invalidação), `quotaWarned` como aviso único por sessão e descarte em "Começar do zero". Seguir a convenção do repo para mutadores in-place: capturar escalares (ids, blobIds) em locais ANTES de invocar o mutador. Gate: `npm test` verde.

**Checkpoint**: política + storage prontos — stories podem começar

---

## Phase 3: User Story 1 - Recuperar trabalho não salvo após fechar/recarregar (Priority: P1) 🎯 MVP

**Goal**: toda alteração autoral é gravada em cache com debounce invisível e, ao restaurar, o show reaparece integralmente (incluindo áudios importados tocando normalmente).

**Independent Test**: editar um show com blocos + áudio, recarregar a página, escolher restaurar (via gatilho de boot) e verificar estado idêntico ao anterior — cenários C1 e C7 do quickstart.

### Implementation for User Story 1

- [X] T005 [US1] Ajustar `src/show/ShowStore.ts`: (a) adicionar contador monotônico `authorialRevision` (exposto via `getAuthorialRevision()`), incrementado em `touch()` (mas NÃO em `updateView(..., false)`, `toggleLayerCollapsed()`, `markSaved()`, `resetNew()` ou `loadProject()` — nestes dois últimos, apenas sincronizar a baseline no autosave); verificar também se `updateView(..., true)` ou outros caminhos puramente visuais avançam `authorialRevision`; (b) `toggleLayerCollapsed()` (`L1021`) não deve chamar `this.touch()` nem marcar `dirty = true` (recolher/expandir é estado visual transitório — research D4, spec FR-001); manter demais mutadores autorais inalterados. Revisar/ajustar testes existentes em `tests/unit/show-store.test.ts` (`L101`, `L382`, `L1375`) caso algum afirme `dirty === true` após `toggleLayerCollapsed()`. Gate: `npm test` (show-store) + `typecheck:mcp`/`build:mcp` (toca `src/show/`).

- [X] T006 [US1] Wiring de gravação do autosave em `src/main.ts`: assinar `store.subscribe((project) => ...)`; comparar `store.getAuthorialRevision()` com a última revisão vista — somente quando avançar, marcar `pendingSave` na política e resetar debounce de ~1000 ms (research D3); emits puramente visuais (`updateView`, `toggleLayerCollapsed`) nunca agendam gravação mesmo com `dirty === true`. Verificar que mutações vindas da Ponte MCP ao vivo passam por caminhos que avançam `authorialRevision` (spec Assumption). No disparo, `encodeFwFile(project, store.getAudioBlobs())` (payload v9 com bytes reais dos áudios — NÃO confundir com `lastCachedAudioBytesByAssetId`) → `sessionCacheStore.write(record)` com `savedAt` ISO atual; nunca bloquear a thread de forma perceptível (SC-005). Em falha `QuotaExceededError`, manter record anterior + toast único não bloqueante por sessão via `quotaWarned` da política (FR-008); em outros erros de infra do IndexedDB (ex.: `SecurityError`/storage desabilitado), degradar graciosamente sem quebrar a edição (registrar log discreto). Gate: build + testes.

- [X] T007 [US1] Flush e cancelamento em `src/main.ts`: criar helper `flushAndMarkSaved()` e aplicá-lo nos **4** pontos que chamam `store.markSaved()` (`L2071`, `L2086`, `L2166`, `L2198` — "Salvar" e "Salvar como…", com e sem File System Access API), aguardando eventual `write()` *in-flight* e fazendo flush de `pendingSave` ANTES de `store.markSaved()` (evita race com debounce — research D3); `resetNew()`/`loadProject` cancelam qualquer `pendingSave` pendente e realinham `lastSeenAuthorialRevision` com `store.getAuthorialRevision()`; em `pagehide`/`visibilitychange→hidden`, flush em melhor esforço sem promessa de conclusão absoluta de transação grande. Gate: build + testes.

- [X] T008 [US1] Refatorar `src/main.ts`: extrair o pipeline de abertura compartilhado (internos de `handleOpenFile` `L2257+`) em helper reutilizável — `engine.reset()`, `musicPlayer.dropCachedBuffer()`, limpeza de `lastCachedAudioBytesByAssetId`, `store.loadProject(loaded, audioBlobs)`, decodificação assíncrona de áudio (`musicPlayer.decode`/`cacheBuffer`) + `timeline.render`, `clearTransientLayerUiStates()`, `undoHistory.clear()`, `syncEngineAndSidebarFromProject()` (research D5). Comportamento atual do fluxo de abrir arquivo NÃO muda. Gate: build + testes.

- [X] T009 [US1] Implementar o handler de restauração em `src/main.ts`: aceitar o `{ project: loaded, audioBlobs }` já decodificado na checagem de boot (sem repetir `decodeFwFileWithBlobs` sobre dezenas de MB de áudio) → reset `project.view` ao view padrão e `layer.collapsed = false` em todas as camadas ANTES do carregamento (clarificação Q2=A) → pipeline compartilhado de T008; na checagem de boot, erro de `schemaVersion`/decode/infra ⇒ `clear()` do record (quando possível) + abrir em estado padrão silenciosamente, sem erro visível (FR-007). Este handler será invocado pela oferta da US2. Gate: build + testes + quickstart C1 parcialmente exercitável via gatilho manual de console/devtools.

**Checkpoint**: autosave grava e restauração reconstrói o show integralmente — MVP funcional

---

## Phase 4: User Story 2 - Escolha explícita na reabertura (Priority: P2)

**Goal**: na abertura com sessão em cache, diálogo modal bloqueante oferece "Restaurar última sessão" ou "Começar do zero" antes de qualquer edição.

**Independent Test**: com cache existente, abrir o site e verificar que a oferta aparece ≤ 1 s; cada opção produz o resultado correto — quickstart C4.

### Implementation for User Story 2

- [X] T010 [P] [US2] Adicionar helper de escolha bloqueante em `src/ui/ToastOverlay.ts` (ao lado de `confirmAction` L64): SEM fechamento por `Escape`, SEM clique fora no backdrop e SEM confirmação acidental por `Enter` (exigir clique explícito nos botões); botão primário com estilo `tb-btn-primary` (NÃO `tb-btn-danger`) e secundário neutro; resolve apenas pela escolha explícita; reuso do CSS `confirm-*` existente (contracts/restore-offer-ui.md §Interação).

- [X] T011 [US2] Wiring de boot em `src/main.ts`: bloquear interação de edição (overlay/`inert` leve enquanto a checagem assíncrona roda) até concluir `sessionCacheStore.read()` + validação/decode único via política (impede edição antes da oferta — FR-004); havendo oferta pendente (`offerPending === true`), exibir o diálogo "Sessão anterior encontrada" / "Deseja restaurar a última sessão ou começar do zero?" com as duas ações: primária → handler de restauração de T009 reaproveitando `{ loaded, audioBlobs }` já decodificado; secundária ("Começar do zero") → `sessionCacheStore.clear()` + projeto default; sem terceira opção, sem auto-restauração por timeout; oferta visível ≤ 1 s (SC-002). Cache inválido ou erro de infra ⇒ liberar edição direto no estado padrão, sem diálogo.

**Checkpoint**: escolha explícita honrada; modal realmente bloqueante

---

## Phase 5: User Story 3 - Nenhuma oferta quando não há trabalho a recuperar (Priority: P2)

**Goal**: sessão sem alterações = sem cache = sem oferta; "Novo" confirmado limpa o cache.

**Independent Test**: abrir sem alterações (ou pós-"Começar do zero"), fechar e reabrir: nenhum diálogo, estado padrão — quickstart C2 e C3.

### Implementation for User Story 3

- [X] T012 [US3] Em `src/main.ts`: `handleNewShow()` confirmado (`L2333+`) chama `sessionCacheStore.clear()` e realinha `lastSeenAuthorialRevision` (mesmo efeito de "Começar do zero" — spec edge case "Novo show em branco"); garantir que eventos não autorais (`loadProject`, `resetNew`, `updateView`, `toggleLayerCollapsed`) nunca agendam gravação e que, após "Começar do zero" sem novas edições, nenhum record residual existe (FR-003/FR-006). Estender `tests/unit/session-autosave.test.ts` se alguma regra de gating precisar de caso novo.

**Checkpoint**: fluxo limpo validado — C2/C3 do quickstart

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T013 Gates finais: `npm test` completo + `npm run build` + `npm run typecheck:mcp` + `npm run build:mcp` (features tocaram `src/show/`) + smoke MCP via `python3 scripts/mcp-stdio-smoke.py --expect-tools 20` (contagem real de tools em `createMcpServer.ts`; bundle regenerado). Verificar drift de contagens/textos em docs se algum número mudou.

- [X] T014 Validação end-to-end do quickstart: executar C1–C4 e C7 (obrigatórios) via dev server + sessão de navegador nomeada (screenshots com caminhos absolutos reportados); C5/C6 podem ser cobertos por stubs em teste conforme quickstart §Critério de pronto; anexar `## Registro de validação` datado em `specs/017-session-autosave-restore/quickstart.md` mapeando cada critério/cenário ao mecanismo que o verificou, listar pendências manuais honestas e só então marcar os critérios.

---

## Dependencies & Order

```text
T001 (branch) ─> T002 ─┬─> T005 ─> T006 ─> T007
                       ├─> T003 (paralelo com T004)
                       └─> T004 (paralelo com T003)
T002+T003 ─> T008 ─> T009 ─> T011 (US2 depende de T010 [P] e T009)
T005..T011 ─> T012 ─> T013 ─> T014
```

- US1 depende da Phase 2 inteira; US2 depende de US1 (restauração) + T010; US3 depende de US1/US2 (gating e descarte).
- Cada story é um incremento testável isoladamente: US1 sozinha já elimina a perda de dados (valor central); US2 adiciona o controle explícito; US3 remove o ruído.

## Parallel execution examples

- **Phase 2**: T003 (adapter IndexedDB) e T004 (testes da política) rodam em paralelo após T002 — arquivos distintos.
- **US2**: T010 (helper em `src/ui/ToastOverlay.ts`) em paralelo com o trabalho de `src/main.ts`.
- **Polish**: T013 e T014 sequenciais (T014 usa os gates de T013).

## Implementation strategy

1. **MVP = US1** (P1): gravação + restauração completas; entrega valor sozinho.
2. Incrementar com US2 (oferta explícita) e US3 (limpeza/não-ruído).
3. Polish: gates finais + validação quickstart completa.

## Phase 7: Convergence

- [X] T015 Capturar o snapshot de `authorialRevision` ANTES do encode/`writeSessionCache()` em `runAutosaveWrite()` (`src/main.ts`) e só limpar `pendingSave` via `markWritten()` quando a revisão não tiver avançado durante a escrita em voo — edições feitas no meio da escrita nunca devem ser silenciosamente descartadas do cache (mantendo `pendingSave === true`, o debounce já agendado regrava). US1/AC3, FR-001, SC-001 (parcial)
- [X] T016 Agendar uma gravação de autosave em `handleUndoAiUpdate()` (`src/main.ts`) após o restore da ponte MCP: hoje `store.loadProject()` + `cancelPendingAutosave()` alinham o baseline e, como `loadProject` não avança a revisão, o cache continua guardando o estado da IA caso já tenha sido gravado. Marcar `pendingSave` e reagenda gravação do estado restaurado. FR-001, FR-005 (parcial)
- [X] T017 Alinhar a redação de `contracts/session-cache-storage.md` com a superfície real de `src/ui/SessionCacheStore.ts`: o adaptador exporta `readSessionCache()`/`writeSessionCache()`/`clearSessionCache()` e a abertura idempotente é interno (`openDb()` via `dbPromise`) — o contrato lista `open()` como operação conceitual; documentar explicitamente que `open()` é o opener interno idempotente e que a superfície pública usa nomes namespaced. Sem mudança de código (opção "alinhar redação" da task). Plano: storage adapter contract (parcial)
