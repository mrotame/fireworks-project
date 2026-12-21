# Contract: Callbacks internos UI ↔ Store

Interfaces internas entre `TimelineView`, `main.ts` e `ShowStore` alteradas por esta feature. Nenhuma interface externa (MCP, `.fw`, URL flags) muda.

## `TimelineViewCallbacks`

```ts
// Antes
onResizeCueDuration(cueId: string, nextTotalSec: number): void;
// Depois (parâmetro opcional, retrocompatível)
onResizeCueDuration(cueId: string, nextTotalSec: number, peakRatio?: number): void;

// Novo, opcional
onCueStartRejected?(cueId: string): void; // chamado quando o início digitado no inspetor não foi aplicado (colisão)
```

## `ShowStore.resizeCueDuration`

```ts
resizeCueDuration(cueId: string, nextTotalSec: number, peakRatio?: number): ShowCue | null
```

- Sem `peakRatio`: comportamento idêntico ao atual (MCP e inspetor não mudam).
- Com `peakRatio` finito: usa `clamp(peakRatio, 0.05, 0.95)` como razão subida/total.

## `onChangeCueColor`

Contrato reforçado: o argumento `colorPalette` MUST ser um `ColorPaletteId` válido; `'custom'` exige `customColorHex`.

## Toast de colisão (main.ts)

Mensagem pt-BR: "Horário ocupado por outro bloco nesta faixa." via `ToastOverlay.showToast`.
