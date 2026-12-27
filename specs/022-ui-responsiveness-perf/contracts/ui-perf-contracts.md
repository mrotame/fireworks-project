# Contracts: Desempenho e Fluidez da Interface do Planejador

**Feature**: `022-ui-responsiveness-perf`  
**Date**: 2026-12-27

> Sem novos endpoints HTTP, ferramentas MCP ou formatos de arquivo externos. Os contratos abaixo definem as interfaces internas entre módulos para garantir desacoplamento e testabilidade.

## 1. Contrato de Assinatura Segmentada do `ShowStore`

```ts
export type ShowStoreListener = (
  project: ShowProject,
  isDirty: boolean,
  changes: ShowChangeFlags
) => void;
```

- **Retrocompatibilidade**: TypeScript permite listeners com 2 parâmetros `(project, isDirty) => void` (função com menos parâmetros é sempre atribuível). Nenhum teste ou consumidor existente precisa ser quebrado.
- **Matriz mínima de reação em `src/main.ts`**:

| Flags verdadeiras | Ação executada | Ação evitada |
|---|---|---|
| apenas `selection` | `timeline.updateSelectionFast(project)`, `skyOverlay.render(project)`, `refreshHeatmap()` se escopo `selected` | `renderRuler`, `renderLanesAndClips`, `layerTabs.render`, `settingsModal.syncProject`, `syncBuilderSkyToPlayhead`, `mcpBridge.notifyManualEdit` |
| apenas `playhead` | `timeline.setPlayheadFast(playheadSec)`, `skyOverlay.updatePlayhead(playheadSec)`, `syncBuilderSkyToPlayhead(false)` | `timeline.render`, `layerTabs.render`, `settingsModal.syncProject`, `refreshHeatmap`, `mcpBridge.notifyManualEdit` |
| apenas `timelineHeight` | `topBar` não muda; ajuste de altura da dock e `ResizeObserver` redimensiona o palco | `timeline.render`, `layerTabs.render`, `settingsModal.syncProject`, `syncBuilderSkyToPlayhead` |
| apenas `zoomOrSnap` | `timeline.render(project)` (somente janela visível da régua/clips + toolbar) | `layerTabs.render`, `settingsModal.syncProject`, `syncBuilderSkyToPlayhead`, `mcpBridge.notifyManualEdit` |
| apenas `activeLayer` | `timeline.render(project)`, `layerTabs.render(project)`, `skyOverlay.render(project)` | `settingsModal.syncProject`, `mcpBridge.notifyManualEdit` |
| `settings` | `sceneRenderer.setScenario`, `syncAscentPresentationToEngine`, `sidebar.setScenarioWaterOverride`, áudio/volume, `topBar.syncProject`, `settingsModal.syncProject` (se aberto) | `timeline.render` quando não afetar faixas/cues |
| `authorial` / `structure` / `audio` | rebuild necessário dos painéis afetados + `refreshHeatmap()` + `mcpBridge.notifyManualEdit()` + `syncBuilderSkyToPlayhead(false)` | `settingsModal.syncProject` se o modal estiver fechado |

## 2. Contrato de Medição do Palco (`SceneRenderer` + `SkyStageOverlay`)

- Todas as projeções 2D ↔ 3D e conversões de ponteiro usam `canvas.getBoundingClientRect()` como sistema de referência:
  - `width = rect.width > 0 ? rect.width : Math.max(window.innerWidth, 1)`
  - `height = rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1)`
  - `localX = clientX - rect.left`, `localY = clientY - rect.top`
- Em `main.ts`, um `ResizeObserver` conectado a `#stage-viewport` (além de `window.resize`) chama `sceneRenderer.resize(width, height)` e `skyOverlay.render(store.getProject())` sempre que a área útil do palco mudar (drag da timeline, toggle da sidebar, troca de modo `builder` ↔ `play-show` ↔ `sandbox`, resize da janela).

## 3. Contrato do `TimelineView` (Fast Paths & Windowing)

- `updateSelectionFast(project: ShowProject): void`
  - Atualiza `this.currentProject = project`.
  - Percorre apenas os `.tl-clip` e `.tl-audio-clip` atualmente montados no DOM para alternar `.selected` e `.primary-selected`.
  - Atualiza `this.renderInspector(project)`.
  - Nunca altera `rulerEl`, `lanesEl.innerHTML` ou `trackLabelsEl`.
- `renderRuler(project, zoom)` e `renderLanesAndClips(project, rows, zoom, totalHeight)`:
  - Filtram elementos pela `TimelineViewportWindow` atual com overscan (`150px` régua, `300px` clips).
  - Um listener `scroll` passivo em `scrollEl` agenda atualização via `requestAnimationFrame` quando `scrollLeft` muda em modo horizontal.
- `bindEvents` (`pointermove` / `pointerup`):
  - Agrupa eventos contínuos por `requestAnimationFrame` (máximo 1 execução por frame).
  - No `pointerup`/`pointercancel`, cancela o frame pendente e faz flush síncrono do último evento antes de finalizar o gesto.

## 4. Contrato de Autosave Não Bloqueante

- `scheduleAutosaveWrite()` mantém a constante `AUTOSAVE_LEADING_IDLE_MS = 2000`.
- Quando `Date.now() - lastAutosaveWriteAt >= AUTOSAVE_LEADING_IDLE_MS`, despacha a gravação para o `AutosaveWorker` imediatamente **sem** chamar `encodeFwFile` de forma síncrona na main thread.
- `flushAndMarkSaved()` continua aguardando a gravação em voo (promise resolvida pela resposta do worker) e garante que o estado mais recente foi gravado antes de `store.markSaved()`.
- Em `beforeunload` / `visibilitychange` (hidden), tenta flush em melhor esforço com o caminho atual se o worker não responder a tempo.
