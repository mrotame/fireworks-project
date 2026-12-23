# Contract: Miniaturas de Camada (`LayerThumbnails` + render da barra)

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23
**Alcance**: módulo puro novo em `src/show/LayerThumbnails.ts` e o passe de miniaturas dentro de `LayerTabsBar`. Definição de API + regras normativas de geometria/atualização; métricas px finas são iteração visual (gates), não contrato.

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
- **Eixo global**: a posição horizontal de um mark é `startSec / project.settings.durationSec` (fração do tempo total do show, ∈ [5, 3600]s via `SHOW_LIMITS`) — mesma correspondência horizontal da timeline (FR-002). A barra **não** usa `view.zoomPxPerSec`.
- **Largura**: proporcional a `durationSec / project.settings.durationSec`, com piso de visibilidade no DOM (`max(<piso>%, 2px)` — valor fino é ajuste visual).
- **Cor**: cor efetiva do elemento via `resolveCueColorHex`; quirk documentado: paleta `random` resolve para `#ffffff`. Proibido usar `resolveCueSwatchCss` (pode ser gradiente/cônico — impróprio para marks e para diff).
- **Agrupamento**: cues da camada via mapa `trackId → layerId` construído uma vez por chamada; saída ordenada por `startSec` ascendente.
- **Determinismo**: mesma entrada ⇒ mesmas marks e mesmo fingerprint (quantização ≥ 2 casas decimais no fingerprint).
- **Sem estado**: módulo puro, sem DOM, sem Three.js — testável em Vitest (`tests/unit/`).

## 2. Render na barra (`LayerTabsBar`)

- Cada tab vira cartão compacto em duas linhas: nome (+ badge olho-off existente) e contêiner `.ltb-thumb` (faixa-miniatura fixa e pequena; marks como elementos `<i>` posicionados em `%`).
- **Hook estável para gates/testes manuais**: `#layer-tabs-bar .ltb-tab[data-layer-id] .ltb-thumb` com marks preenchendo left/width/background; contêiner decorativo com `aria-hidden="true"`.
- Camada sem cues ⇒ `.ltb-thumb` vazio (groove discreto, sem marks) — distinguível de camada com conteúdo (FR-004).
- Camada oculta ⇒ esmaecimento + badge da 012 aplicados ao cartão inteiro, miniatura inclusa.

## 3. Ciclo de atualização (normativo — FR-003)

1. `store.emit()` → `subscribe` no `main.ts` → `layerTabs.render(project)` (todos os meios convergem aqui: edição local, drag, coreografia, colagem, ponte MCP/bridge, abrir `.fw`, undo/redo).
2. Dentro de `render()`: o passe de miniaturas roda **independentemente** do early-return da assinatura estrutural de tabs.
3. Diff por fingerprint: reescrever o DOM de `.ltb-thumb` apenas quando a chave da camada (`project.settings.durationSec` + fingerprint dos marks) mudou ou o tab foi recém-reconstruído — mudança da duração total do show reescala todas as miniaturas (clarify Q2, FR-002). Emits só de playhead ⇒ aritmética pura + no-op de DOM.
4. Rename em andamento nunca é clobberado pelo passe de miniaturas (preserva a guarda `renamingLayerId` da 012 para rebuild estrutural).

## 4. Fronteiras

- Nenhum dado novo no `.fw` v7; nenhum campo novo em `ShowTypes.ts`; módulo puro não entra no bundle MCP (validar com `build:mcp` + grep no bundle gerado).
- Desempenho: passes O(cues) por emit toleráveis (mesma ordem do que a timeline já faz por render); proibido any rebuild de todos os tabs por edit de cue.
