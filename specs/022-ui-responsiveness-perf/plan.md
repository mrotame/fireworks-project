# Implementation Plan: Desempenho e Fluidez da Interface do Planejador

**Branch**: `022-ui-responsiveness-perf` | **Date**: 2026-12-27 | **Spec**: [spec.md](spec.md)  
**Input**: Feature specification from `/specs/022-ui-responsiveness-perf/spec.md`

## Summary

Eliminar os travamentos percebidos na interface do planejador (~10 FPS em gestos contínuos, < 0,5 FPS em cliques) mantendo paridade funcional absoluta (FR-011), por meio de cinco frentes coordenadas:

1. **Separação do palco 3D em regiões independentes de layout (FR-009 / US5):** mover `#fireworks-canvas`, `#sky-stage-overlay` e overlays de palco para `#stage-viewport` (CSS Grid ao lado de `#sidebar` e entre `#top-bar` e `#timeline-dock`), removendo a composição contínua de `backdrop-filter` sobre o WebGL animado no modo `builder` e mantendo `100vw × 100vh` em `play-show` e `sandbox`. Ajustar `SceneRenderer` e `SkyStageOverlay` para usarem o retângulo real do `#stage-viewport` com `ResizeObserver`.
2. **Notificações segmentadas no `ShowStore` (FR-001..FR-003, FR-008 / US1):** adicionar `ShowChangeFlags` ao `emit()` (retrocompatível) para que seleção, playhead, zoom, altura da dock, configurações e alterações autorais acionem somente os painéis e recalculações realmente necessários (nunca reconstruindo `SettingsModal`, timeline inteira ou céu 3D em mudanças puramente visuais).
3. **Coalescing por `requestAnimationFrame` em gestos contínuos (FR-004 / US2):** agrupar eventos de `pointermove` na `TimelineView` (e `scroll` horizontal) em no máximo 1 atualização por quadro, com flush síncrono no `pointerup`/`pointercancel`.
4. **Virtualização horizontal da régua e dos blocos + fast path de seleção (FR-005, FR-006 / US3):** renderizar apenas os ticks da régua e os blocos dentro da janela visível (com overscan suave) e aplicar seleção/foco incrementalmente via `updateSelectionFast`.
5. **Autosave leading-edge em Web Worker dedicado (FR-007 / US4):** manter o gatilho imediato após 2s de inatividade (feature 017) executando `encodeFwFile` + `writeSessionCache` fora da main thread em `src/show/autosaveWorker.ts` com cache incremental de blobs de áudio e fallback transparente para `setTimeout(0)`.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`)  
**Primary Dependencies**: Vite 6, Three.js (WebGL2), `postprocessing` v6, Web Audio API, Vitest (zero novas dependências)  
**Storage**: IndexedDB (sessão local, schema inalterado) + formato binário `.fw` v11 / `.fwc` (inalterado)  
**Testing**: Vitest (testes unitários de lógica pura) + `npm run build` + `npm run typecheck:mcp` + verificação manual/browser de performance e layout  
**Target Platform**: Navegadores modernos (Linux/Windows/macOS) com foco especial em GPUs integradas e drivers modestos  
**Project Type**: Aplicação web SPA 100% client-side + servidor MCP local opcional  
**Performance Goals**: Seleção < 16 ms em show de 2.000 fogos; gestos contínuos ≥ 30 FPS (máx. 1 update/frame); régua com ≥ 75% menos nós DOM em shows ≥ 700s; primeiro clique pós-inatividade com áudio 10–30 MB < 20 ms na main thread  
**Constraints**: Zero mudanças em fluxos, atalhos, controles visíveis ou formato `.fw` v11 (FR-011); manter compatibilidade com 100% da suíte Vitest (553+ testes)  
**Scale/Scope**: Shows de 1 a 2.000+ fogos, durações de 10s a 700s+, blobs de áudio de até dezenas de MB

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` ainda é o template padrão não preenchido; verificam-se os invariantes do repositório (`AGENTS.md`):

- [x] **WebGL2 / Pipeline HDR + AgX preservado** — nenhuma alteração em shaders, `SceneRenderer` toneMapping ou ordem de renderização.
- [x] **Pools flat SoA sem alocações no loop** — nenhuma alteração em `FireworkEngine.ts`.
- [x] **Camada pura `src/show/*` sem DOM nem Three.js** — `ShowChangeFlags` e helpers puros de janela visível/protocolo do worker ficam puros e testáveis em Vitest; apenas `autosaveWorker.ts` usa APIs de Worker/IndexedDB (e nunca entra no bundle MCP).
- [x] **Paridade funcional e visual (FR-011)** — zero novos botões/toggles/controles; apenas separação arquitetural de layout do palco em `builder`.
- [x] **Compatibilidade `.fw` v11 e MCP** — nenhuma alteração em `FwFormat.ts` ou contratos MCP.

## Project Structure

### Documentation (this feature)

```text
specs/022-ui-responsiveness-perf/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── ui-perf-contracts.md
├── checklists/
│   └── requirements.md
└── spec.md
```

### Source Code (files touched)

```text
index.html                         # Container #stage-viewport envolvendo canvas + overlays de palco
src/style.css                      # CSS Grid de regiões no #app.mode-builder + fullscreen em play-show/sandbox + ajuste de backdrop-filter
src/engine/SceneRenderer.ts        # Uso de rect.width/height/left/top do próprio canvas (em vez de max com window.inner*)
src/ui/SkyStageOverlay.ts          # Uso de rect do próprio overlay/palco (alinhado com #stage-viewport)
src/show/ShowStore.ts              # ShowChangeFlags + emissão segmentada + combinação em batch()
src/show/TimelineWindow.ts         # Helper puro para cálculo de janela visível e overscan (100% testável em Vitest)
src/show/autosaveWorker.ts         # Web Worker ESM executando encodeFwFile + writeSessionCache fora da main thread
src/ui/TimelineView.ts             # Coalescing rAF em pointermove/scroll, virtualização régua/clips, updateSelectionFast()
src/ui/SettingsModal.ts            # Evitar rebuild quando dados exibidos não mudaram / modal fechado
src/main.ts                        # ResizeObserver em #stage-viewport, subscriber segmentado, cliente do AutosaveWorker + fallback
src/show/__tests__/
├── show-change-flags.test.ts      # Testes de flags segmentadas e combinação em batch()
└── timeline-window.test.ts        # Testes puros de cálculo da janela visível e overscan
```

**Structure Decision**: Reutiliza exatamente a arquitetura existente (`src/show/`, `src/ui/`, `src/engine/`, `src/main.ts`) com apenas 2 arquivos pequenos novos em `src/show/` (`TimelineWindow.ts` puro + `autosaveWorker.ts`).

## Complexity Tracking

Nenhuma violação de constituição ou complexidade desnecessária. Cada mudança resolve diretamente uma das 5 causas raiz verificadas no diagnóstico.

## Post-Design Re-Check

- [x] Todos os artifacts de Phase 0 (`research.md`) e Phase 1 (`data-model.md`, `contracts/ui-perf-contracts.md`, `quickstart.md`) concluídos e alinhados com `spec.md`.
- [x] Pronto para `/speckit-tasks`.
