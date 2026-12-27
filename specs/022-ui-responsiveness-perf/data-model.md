# Data Model: Desempenho e Fluidez da Interface do Planejador

**Feature**: `022-ui-responsiveness-perf`  
**Date**: 2026-12-27

> Esta feature **não** altera o formato binário `.fw` v11, `ShowProject`, `ShowLayer`, `ShowTrack`, `ShowCue`, `AudioAsset` nem o schema persistido no IndexedDB. Todos os tipos abaixo são **efêmeros / internos em memória** para coordenar atualizações segmentadas, virtualização e autosave não bloqueante.

## 1. `ShowChangeFlags` (novo tipo em `src/show/ShowTypes.ts` ou `src/show/ShowStore.ts`)

Descreve a natureza exata de uma emissão do `ShowStore` para que cada consumidor da UI reaja apenas ao que lhe diz respeito.

```ts
export interface ShowChangeFlags {
  /** Mudanças autorais em fogos (cues, timings, seeds, trajetórias, cores). */
  authorial: boolean;
  /** Mudanças estruturais (camadas, faixas, ordem, load/reset, duração). */
  structure: boolean;
  /** Mudanças em settings do projeto (cenário, câmera, água, volume, mudo, loop, profundidades, ascent). */
  settings: boolean;
  /** Mudanças em camadas/assets/cues de áudio. */
  audio: boolean;
  /** Mudança na seleção de blocos (`view.selectedCueIds`). */
  selection: boolean;
  /** Mudança na posição do cursor de tempo (`view.playheadSec`). */
  playhead: boolean;
  /** Mudança de zoom ou snap da timeline. */
  zoomOrSnap: boolean;
  /** Mudança na aba de camada ativa (`view.activeLayerId`). */
  activeLayer: boolean;
  /** Mudança na altura da dock da timeline (`view.timelineHeightPx`). */
  timelineHeight: boolean;
  /** Flag explícita indicando alteração que exige recalcular o mapa de calor (quando escopo depender). */
  heatmap: boolean;
}
```

- **Default (`ALL_SHOW_CHANGES`)**: usado quando um mutador não passa flags específicas (ou em `loadProject`, `resetNew`, `undo`, `redo`, `batch` heterogêneo) — garante segurança total sem risco de UI desatualizada.
- **Combinação em `batch()`**: dentro de `store.batch(...)`, as flags de todas as mutações internas são combinadas com OR lógico e emitidas uma única vez ao sair do batch.
- **Imutabilidade de persistência**: nunca é serializado em `.fw`/`.fwc`, `UndoHistory` ou clipboard.

## 2. `TimelineViewportWindow` (interno em `src/ui/TimelineView.ts`)

Representa a faixa horizontal visível da timeline em pixels/segundos, com margem (overscan) para rolagem suave sem pop-in.

| Campo | Tipo | Descrição |
|---|---|---|
| `scrollLeftPx` | `number` | Posição atual de rolagem horizontal (`scrollEl.scrollLeft`). |
| `clientWidthPx` | `number` | Largura visível do container rolável (`scrollEl.clientWidth`). |
| `overscanPx` | `number` | Margem extra renderizada antes e depois da janela (padrão `150` na régua, `300` nos clips). |
| `visibleStartPx` | `number` | `Math.max(0, scrollLeftPx - overscanPx)`. |
| `visibleEndPx` | `number` | `scrollLeftPx + clientWidthPx + overscanPx`. |
| `visibleStartSec` | `number` | `visibleStartPx / zoom`. |
| `visibleEndSec` | `number` | `visibleEndPx / zoom`. |

- **Invariante**: ao alterar `zoom`, `durationSec`, `clientWidthPx` ou `scrollLeftPx` além de uma fração da margem, a régua e os clips são reconciliados com a nova janela.

## 3. Protocolo de Mensagens do `AutosaveWorker` (interno em `src/show/autosaveWorker.ts`)

### Main → Worker (`AutosaveWorkerRequest`)

```ts
export type AutosaveWorkerRequest =
  | {
      type: 'write';
      requestId: number;
      revisionAtStart: number;
      schemaVersion: number;
      savedAt: string;
      project: ShowProject;
      /** Apenas blobs novos ou alterados desde a última gravação confirmada. */
      upsertAudioBlobs: Array<[string, Uint8Array]>;
      /** IDs de blobs removidos do projeto. */
      deleteAudioIds: string[];
    }
  | {
      type: 'reset-audio-cache';
    };
```

### Worker → Main (`AutosaveWorkerResponse`)

```ts
export type AutosaveWorkerResponse = {
  type: 'write-result';
  requestId: number;
  revisionAtStart: number;
  ok: boolean;
  isQuotaError: boolean;
  errorMessage?: string;
};
```

- **Regra de consistência**:
  - `pendingSave` só é limpo (`markWritten`) quando `response.ok === true` **e** `store.getAuthorialRevision() === response.revisionAtStart`.
  - Se a revisão avançou durante a escrita em voo, `pendingSave` permanece `true` e o debounce já agendado regrava o estado mais recente.
  - Quando `resetNew()` ou `loadProject()` ocorre, envia-se `reset-audio-cache` ao worker para liberar memória de blobs do show anterior.
  - Fallback sem suporte a `Worker`: executa `encodeFwFile` + `writeSessionCache` via `setTimeout(0)` fora do handler síncrono de clique.

## 4. Layout de Regiões do App (`#app` em `index.html` + `src/style.css`)

```text
#app.mode-builder (CSS Grid)
├── #top-bar          (linha 1, col 2 — permanece no topo da área principal)
├── #sidebar          (col 1, linhas 1..3 — permanece na lateral esquerda; largura 0 quando recolhida)
├── #stage-viewport   (linha 2, col 2 — espaço restante livre!)
│   ├── #fireworks-canvas
│   ├── #sky-stage-overlay
│   ├── #launch-depth-overlay
│   └── #heatmap-overlay (quando ativo)
└── #timeline-dock    (linha 3, col 2 — permanece na base, altura --timeline-height)
```

- `#app.mode-play-show` e `#app.mode-sandbox`: `#stage-viewport` cobre `100vw × 100vh` (UI do planejador oculta, mantendo 100% do comportamento atual de apresentação e modo teste).
- `#sidebar-toggle`: posicionado sobre a borda entre `#sidebar` e `#stage-viewport` (comportamento visual idêntico ao atual).
