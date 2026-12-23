# Contract: Miniaturas de Camada (`LayerThumbnails` + render no painel vertical)

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23
**Alcance**: módulo puro `src/show/LayerThumbnails.ts` e o passe de miniaturas nos cartões do painel vertical `LayerTabsBar`.

---

## 1. API do módulo puro (`src/show/LayerThumbnails.ts`)

```ts
export interface LayerThumbMark {
  startSec: number;    // clamp [0, durationSec]
  durationSec: number; // resolveCueTiming(cue).totalDurationSec (clamped na borda do show)
  colorHex: string;    // resolveCueColorHex(type, colorPalette, customColorHex) — hex sólido
}

export function buildLayerThumbMarks(
  project: ShowProject,
  layerId: string
): LayerThumbMark[];

export function layerThumbFingerprint(marks: LayerThumbMark[]): string;
```

**Regras normativas**:
- **Eixo global**: posição horizontal `startSec / project.durationSec` (fração de `durationSec`, não usa `view.zoomPxPerSec`).
- **Largura**: proporcional a `durationSec / project.durationSec`, com piso de visibilidade no DOM (`max(<piso>%, 2px)`).
- **Cor**: `resolveCueColorHex` (paleta `random` → `#ffffff`).
- **Agrupamento**: mapa `trackId → layerId`, saída ordenada por `startSec` ascendente.
- **Determinismo**: mesma entrada ⇒ mesmas marks e mesmo fingerprint (quantização ≥ 2 casas decimais).
- **Sem estado**: módulo puro, sem DOM, sem Three.js — testável em Vitest.

## 2. Render no painel vertical (`LayerTabsBar`)

- Cada cartão `.ltb-tab[data-layer-id]` tem 2 linhas: topo (nome + badge + 4 botões de ação) e linha inferior `.ltb-thumb` (groove escuro arredondado **ocupando toda a largura do cartão** com marks `<i>` arredondados em `%`).
- **Hook estável**: `#layer-tabs-bar .ltb-tab[data-layer-id] .ltb-thumb` (`aria-hidden="true"`).
- Camada sem cues ⇒ `.ltb-thumb` vazio (groove discreto, sem marcas).
- Camada oculta no preview (`previewHidden`) ⇒ esmaecimento leve + ícone olho âmbar + badge `"oculta"`.
- Camada desativada (`!visible`) ⇒ esmaecimento mais forte + ícone power desligado + badge `"desativada"` (prevalece se ambos ativos).

## 3. Ciclo de atualização (FR-003)

1. `store.emit()` → `subscribe` em `main.ts` → `layerTabs.render(project, ...)`.
2. O passe de miniaturas roda **independentemente** do early-return estrutural da lista de cartões.
3. Diff por fingerprint: reescrever `.ltb-thumb` apenas quando a chave (`project.durationSec + '|' + fingerprint`) mudou ou o cartão foi recém-construído. Emits só de playhead ⇒ no-op de DOM.
4. Rename em andamento nunca é clobberado pelo passe de miniaturas.

## 4. Fronteiras

- Nenhum dado novo no `.fw` v7; nenhum campo novo em `ShowTypes.ts`; módulo puro fora do bundle MCP (validar com `build:mcp` + grep).
