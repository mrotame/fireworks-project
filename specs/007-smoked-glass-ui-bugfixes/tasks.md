# Tasks: Vidro Fumê v2 e Correção de Bugs de UI

**Input**: Design documents from `/specs/007-smoked-glass-ui-bugfixes/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/ui-callbacks.md](./contracts/ui-callbacks.md)

**Tests**: Apenas o teste unitário do `ShowStore` (US4) é incluído, pois o plano e o quickstart o exigem. Demais validações são manuais (quickstart).

**Referência de código/valores**: [SPEC_UI_E_BUGFIXES_SMOKED_GLASS_V2.md](../../SPEC_UI_E_BUGFIXES_SMOKED_GLASS_V2.md)

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência)
- Comandos Node: prefixar `PATH="$HOME/.local/node/bin:$PATH"`

---

## Phase 1: Setup

- [X] T001 Rodar `npm run build` e `npm test` no estado atual para registrar a linha de base verde (raiz do repositório)

---

## Phase 2: Foundational

Não há pré-requisitos bloqueantes além da linha de base (T001); as histórias podem começar em seguida. Atenção: US2–US5 editam `src/ui/TimelineView.ts`, portanto são sequenciais entre si nesse arquivo.

---

## Phase 3: User Story 1 - Painéis de vidro fumê translúcido legível (Priority: P1) 🎯 MVP

**Goal**: HUD com vidro fumê translúcido real, paleta de cores sem “borrão preto”.

**Independent Test**: Quickstart passo 1 (Play Preview com fogos coloridos; painéis, paleta, hover e `?debug=1`).

- [X] T002 [P] [US1] Substituir o bloco `:root` de `src/style.css` pelos tokens calibrados do documento do revisor (§2.2), preservando as dimensões estruturais (`--sidebar-width`, `--topbar-height`, `--timeline-height`, `--track-label-width`, `--hud-gap`)
- [X] T003 [US1] Em `src/style.css`, converter todo consumidor de `var(--surface-glass)`/`var(--surface-glass-heavy)` para a propriedade `background:` (não `background-color:`), verificando com `grep` (depende de T002)
- [X] T004 [US1] Em `src/style.css`, atualizar `.color-palette` conforme §2.3.1 e remover `border-color` de `.fw-btn:hover` (§2.3.2)
- [X] T005 [US1] Em `src/style.css`, trocar `#ffae38` (`.brand-dot`) e fallbacks `#ffbe55` (`.tl-insp-badge`, `.tl-insp-ico`, `.tl-clip-icon`, `.fw-drag-ghost-icon`, `.tl-drop-ghost`) por `var(--accent-amber)`; confirmar que `.tl-body` não empilha fundo opaco (FR-002)
- [X] T006 [P] [US1] Em `src/main.ts`, atualizar `debugEl.style.cssText` do overlay `?debug=1` conforme §2.3.4, mantendo-o acima da timeline

**Checkpoint**: `npm run build` ok e inspeção visual dos painéis aprovada.

---

## Phase 4: User Story 2 - Seleção correta de cor livre (Priority: P1)

**Goal**: Cor livre selecionada na hora, sem gravar `colorPalette` indefinido.

**Independent Test**: Quickstart passo 2.

- [X] T007 [P] [US2] Em `src/ui/Sidebar.ts` (`renderColorPalette`), no `click` do `picker` manter `stopPropagation()` e chamar `this.selectColor('custom')` (Bug B, FR-008)
- [X] T008 [US2] Em `src/ui/TimelineView.ts` (`renderInspector`), restringir o listener a `.tl-mini-swatch[data-color]` ignorando `data-color` vazio e adicionar `click` no `#tl-cue-custom-color` com `stopPropagation()` e `onChangeCueColor(cue.id, 'custom', customInput.value)` (Bug A, FR-007/FR-009); garantir que `ShowCue.colorPalette` em [data-model.md](./data-model.md) nunca receba `undefined`

**Checkpoint**: clicar no seletor livre (sidebar e inspetor) seleciona “livre”; cores da paleta continuam funcionando.

---

## Phase 5: User Story 3 - Arrastar clipes sem entrar em camada recolhida (Priority: P2)

**Goal**: Clipe permanece na faixa atual ao passar sobre camada recolhida, com horário acompanhando o ponteiro.

**Independent Test**: Quickstart passo 3.

- [X] T009 [US3] Em `src/ui/TimelineView.ts`, fazer `resolveTargetTrackFromY` retornar `null` quando `row.layer.collapsed` (Bug C)
- [X] T010 [US3] Em `src/ui/TimelineView.ts` (`handleClipDragMove`), usar `resolveTargetTrackFromY(clientY) ?? movingCue?.trackId` e aplicar o horário normalmente, sem expandir a camada (FR-010; depende de T009)

**Checkpoint**: soltar sobre camada recolhida não muda de faixa; camadas expandidas seguem aceitando.

---

## Phase 6: User Story 4 - Estiramento reversível do clipe (Priority: P2)

**Goal**: Comprimir a 0,6 s e esticar de volta preserva a proporção subida/partículas.

**Independent Test**: Quickstart passo 4 e `npm test`.

- [X] T011 [P] [US4] Em `src/show/ShowStore.ts`, adicionar `peakRatio?: number` a `resizeCueDuration`, clampando a `[0.05, 0.95]` quando finito, conforme [data-model.md](./data-model.md) (`peakRatio` em `resizeCueDuration`) e [contracts/ui-callbacks.md](./contracts/ui-callbacks.md); sem o parâmetro, comportamento idêntico ao atual (FR-011/FR-012)
- [X] T012 [P] [US4] Em `tests/unit/show-store.test.ts`, adicionar casos: (a) comprimir a 0,6 s e esticar de volta com `peakRatio` inicial restaura subida/partículas (±0,01 s); (b) chamada sem `peakRatio` mantém resultados atuais
- [X] T013 [US4] Em `src/ui/TimelineView.ts`, adicionar `initialPeakRatio?` ao `stretchDrag` (campo `stretchDrag.initialPeakRatio` de [data-model.md](./data-model.md), `ascentSec / max(0.1, totalDurationSec)`, `undefined` sem subida), capturá-lo no `pointerdown` de `.tl-resize-right`, estender `TimelineViewCallbacks.onResizeCueDuration` com `peakRatio?` e repassá-lo em `handleStretchDragMove`
- [X] T014 [US4] Em `src/main.ts`, repassar `peakRatio` em `onResizeCueDuration` para `store.resizeCueDuration` (depende de T011, T013)

**Checkpoint**: `npm test` verde e estiramento reversível no navegador.

---

## Phase 7: User Story 5 - Campo de início do inspetor reflete valor válido (Priority: P3)

**Goal**: Colisão reverte o campo e informa com toast.

**Independent Test**: Quickstart passo 5.

- [X] T015 [US5] Em `src/ui/TimelineView.ts`, adicionar callback opcional `onCueStartRejected?(cueId)` em `TimelineViewCallbacks` e, no `change` de `#tl-cue-start`, após `onMoveCue` reler o cue, reescrever o input com `startTime.toFixed(2)` e chamar o callback se o início efetivo diferir do solicitado (Bug E, FR-013)
- [X] T016 [US5] Em `src/main.ts`, implementar `onCueStartRejected` exibindo toast pt-BR “Horário ocupado por outro bloco nesta faixa.” via `toast.showToast` (depende de T015)

**Checkpoint**: início colidente não move o clipe, o campo volta ao valor real e o toast aparece; início válido move normalmente.

---

## Phase 8: Polish & Cross-Cutting

- [ ] T017 Rodar `PATH="$HOME/.local/node/bin:$PATH" npm run build` e `npm test` sem erros (SC-006)
- [X] T018 Confirmar via `git diff --stat` que `src/engine/`, `src/audio/` e `src/mcp/` não foram alterados e que nenhum `id`/`class` do DOM foi removido (FR-014)
- [ ] T019 Executar o roteiro manual completo de [quickstart.md](./quickstart.md), incluindo regressão em Modo Teste e Play Show

---

## Dependencies & Execution Order

- T001 → todas as histórias.
- US1 (CSS/`main.ts`), US2-Sidebar (T007) e US4-Store (T011/T012) tocam arquivos distintos e podem andar em paralelo.
- `src/ui/TimelineView.ts` é compartilhado: executar na ordem T008 → T009 → T010 → T013 → T015.
- `src/main.ts`: T006, T014, T016 em sequência.
- Polish (T017–T019) por último.

## Parallel Example

```text
T002 (style.css) | T006 (main.ts debug) | T007 (Sidebar.ts) | T011 + T012 (ShowStore + teste)
```

## Implementation Strategy

- **MVP**: US1 (problema mais visível) + US2 (corrupção de dados), ambos P1.
- **Incremental**: P2 (US3, US4), depois P3 (US5); validar com `npm run build` ao fim de cada fase.
