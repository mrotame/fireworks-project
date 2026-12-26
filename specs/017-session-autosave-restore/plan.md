# Implementation Plan: Autosave de Sessão e Restauração ao Reabrir

**Branch**: `017-session-autosave-restore` | **Date**: 2026-12-24 | **Spec**: [spec.md](./spec.md)

## Summary

Adicionar autosave invisível do show em construção: toda alteração autoral (camadas, faixas, cues, configurações, stash e blocos de áudio) é gravada em um cache local persistente do navegador com debounce; na abertura do site, se existir sessão com alterações, o app oferece restaurar ou começar do zero. Sem alterações = sem cache = sem oferta. O payload do cache reusa a codificação binária `.fw` v9 existente (`encodeFwFile`/`decodeFwFileWithBlobs` em `src/show/FwFormat.ts`), que já cobre 100% do estado autoral e os bytes de áudio; o armazenamento é IndexedDB (assíncrono, capacidade adequada para áudio). Estado visual transitório da interface (`project.view` e `layer.collapsed`) não integra o cache nem dispara autosave (clarificação 2026-12-24) e a oferta é um diálogo modal bloqueante sem descarte por `ESC`/clique fora.

## Technical Context

**Language/Version**: TypeScript 5 (`strict`, `noUnusedLocals`) sobre Vite 6; Node.js v26 local em `~/.local/node/bin`

**Primary Dependencies**: nenhum novo — reuso de `src/show/FwFormat.ts` (encode/decode v9), `ShowStore.loadProject(loaded, audioBlobs)` e diálogos existentes em `src/ui/ToastOverlay.ts`; IndexedDB via API nativa do navegador (sem biblioteca)

**Storage**: IndexedDB (record único de sessão + bytes de áudio embutidos no payload `.fw`); localStorage NÃO usado (limite ~5 MB síncrono insuficiente para áudio)

**Testing**: Vitest (`npm test`) — lógica pura de política/gating em `src/show/` coberta por testes; adaptador IndexedDB validado via quickstart manual + testes com stub

**Target Platform**: navegador desktop (Chrome/Firefox Linux), 100% client-side, offline-first

**Project Type**: web app client-side (Planejador PyroLab)

**Performance Goals**: gravação em cache sem atraso perceptível na edição (debounce ~800 ms–1 s após a última alteração); oferta de restauração visível ≤ 1 s após o app ficar utilizável (SC-002); restauração completa do show em tempo indistinguível da abertura de um `.fw` equivalente

**Constraints**: zero assets externos; camada `src/show/` permanece pura (sem DOM/IndexedDB) — acesso a storage fica fora dela; gravação nunca bloqueia a thread principal de forma perceptível; estouro de cota do IndexedDB deve falhar com aviso único (FR-008), nunca corromper o cache existente

**Scale/Scope**: 1 show ativo por vez; caches de dezenas de MB possíveis (áudio); 1 record de sessão por origem (perfil/navegador)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` está no template original não preenchido (sem princípios ratificados). Gates ativos vêm de `AGENTS.md`:

- **Gate 1 — pureza da camada `src/show/`**: política do autosave (quando gravar/oferecer) vive em módulo puro testável; acesso a IndexedDB e UI ficam fora. PASS (design respeita).
- **Gate 2 — build limpo obrigatório**: `npm run build` + `npm test` antes de finalizar. PASS (processo, não design).
- **Gate 3 — sem assets externos / stack preservada**: IndexedDB é API nativa; nenhuma dependência nova. PASS.

Pós-design (Phase 1): reavaliado — nenhuma violação; Complexity Tracking não aplicável.

## Project Structure

### Documentation (this feature)

```text
specs/017-session-autosave-restore/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── contracts/           # Phase 1 output (/speckit-plan command)
│   ├── session-cache-storage.md
│   └── restore-offer-ui.md
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── show/
│   ├── SessionAutosavePolicy.ts   # NOVO: política pura (gating dirty→save, decidir oferta,
│   │                              #        descartar em "começar do zero", tratamento de cache
│   │                              #        inválido; 100% testável sem DOM)
│   ├── ShowStore.ts               # existente: authorialRevision/subscribe expõem o gatilho; ajustar
│   │                              #            toggleLayerCollapsed para não marcar dirty (estado visual transitório)
│   └── FwFormat.ts                # existente: encodeFwFile/decodeFwFileWithBlobs reutilizados como payload
├── ui/
│   ├── SessionCacheStore.ts       # NOVO: adaptador IndexedDB (abrir DB, get/put/clear do record,
│   │                              #        captura de QuotaExceededError) — único ponto com storage
│   └── ToastOverlay.ts            # existente: adicionar helper de escolha bloqueante sem estilo danger
│                                  #            nem fechamento por ESC/clique fora (reuso do CSS confirm-*)
└── main.ts                        # wiring: store.subscribe(...) → flag pendingSave → debounce → gravação;
                                   # flush antes de markSaved(); limpar cache em handleNewShow();
                                   # boot: checar cache → oferecer restauração → helper compartilhado de
                                   # abertura (engine.reset + loadProject + decode assíncrono de áudio + undo.clear)

tests/
└── unit/
    └── session-autosave.test.ts   # NOVO: testes da política pura (gating, oferta, descarte, invalidação)
```

**Structure Decision**: estrutura existente preservada (app web client-side único). Novos arquivos seguem a separação canônica do repo: lógica de domínio em `src/show/` (pura), acesso a browser/storage e UI em `src/ui/`, orquestração em `src/main.ts`. Testes em `tests/unit/` conforme convenção Vitest do projeto.

## Complexity Tracking

> Preenchido apenas se houver violação de constitution — nenhuma.