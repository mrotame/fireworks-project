# Data Model: Vidro Fumê v2 e Correção de Bugs de UI

Sem mudança de esquema persistido (`.fw` v3 inalterado). Apenas estado transitório de UI e um parâmetro opcional.

## ShowCue (existente, sem alterações)
Campos relevantes: `id`, `trackId`, `startTime`, `colorPalette` (`ColorPaletteId`), `customColorHex?`, durações de subida/partículas.

**Invariantes reforçadas**
- `colorPalette` nunca é `undefined` (Bug A): só valores de `ColorPaletteId`.
- `startTime` nunca se sobrepõe a outro cue da mesma faixa (Bug E: UI passa a refletir isso).

## Estado transitório: `stretchDrag` (TimelineView)
| Campo | Tipo | Observação |
|---|---|---|
| `cueId` | string | cue em estiramento |
| `startTime` | number | início fixo durante o arraste |
| `initialPeakRatio` | number \| undefined | `ascentSec / totalDurationSec` no `pointerdown`; `undefined` se o cue não tem subida |

Ciclo de vida: criado no `pointerdown` da borda direita; descartado no `pointerup`/cancel.

## Parâmetro: `peakRatio` em `resizeCueDuration`
- Tipo: `number | undefined`; se finito, clampado a `[0.05, 0.95]`; senão usa razão atual do cue.
- Resultado: `nextAscent = clamp(total * ratio, MIN_ASCENT_SEC, total - MIN_AFTERGLOW_SEC)`.

## Estado de camada
`ShowLayer.collapsed: boolean` (existente). Regra nova: faixas de camada recolhida não são destino de arraste.
