# Phase 1 Data Model: Painel Vertical de Camadas, Miniatura Visual, Controles e Seleção Explícita

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

## Visão geral

Esta feature **não adiciona nenhum campo ao domínio persistido**. O `.fw` permanece v7 (byte-idêntico), `UndoHistory`/`ShowStore`/`FwFormat` não mudam. Os conceitos são: (1) dois estados de UI transitórios no orquestrador (`selectedLayerId` e `previewHiddenLayerIds`), (2) o campo já existente `ShowLayer.visible` (explicitamente mapeado para o botão **Desativar**) e (3) os dados derivados de renderização das miniaturas.

```text
ShowProject (inalterado — .fw v7)
├── layers[].visible ──────► botão Desativar (power): false = remove do preview E do show
├── tracks[] ──────────────► mapa trackId → layerId (agrupamento das miniaturas)
├── cues[] ────────────────► marks: startSec, durationSec (resolveCueTiming), colorHex (resolveCueColorHex)
└── view.activeLayerId ────► invariante: selecionada ⇒ sempre a ativa

UI-local (main.ts, fora do undo, fora do .fw, fora do MCP)
├── selectedLayerId: string | null
└── previewHiddenLayerIds: Set<string>  ◄── botão Ocultar (olhinho): só preview, mantém play-show
```

---

## Entidade 1 — `selectedLayerId` (estado de UI transitório)

**Onde mora**: variável em `src/main.ts` (+ estado espelhado em `LayerTabsBar` para pintura/no-op).

| Campo | Tipo | Regra |
|---|---|---|
| `selectedLayerId` | `string \| null` | id de uma camada existente; no máximo uma por vez |

**Invariante central**: `selectedLayerId !== null ⇒ selectedLayerId === store.getActiveLayerId()`. Validado a cada emit do store antes de `layerTabs.render()`.

**Transições**:
- **Seleciona**: clique no cartão, `Ctrl+PageUp/PageDown`, `Alt+1..9`, botão `+`, colagem de camada OK (`result.layerId`), clique direito no cartão. Todo gesto selecionante limpa `selectedCueIds` (exclusividade mútua).
- **Limpa**: `Esc`, seleção de elemento (timeline ou céu) não vazia, pointerdown fora do painel de camadas/menu/modal de confirmação, exclusão ou troca de ativa por caminho não-selecionante (via invariante), abrir/criar show.

---

## Entidade 2 — `previewHiddenLayerIds` (estado de UI transitório)

**Onde mora**: `Set<string>` em `src/main.ts` (passado para `LayerTabsBar.render()` e consultado pela renderização de preview do Planejador/Modo Teste).

| Campo | Tipo | Regra |
|---|---|---|
| `previewHiddenLayerIds` | `Set<string>` | ids das camadas ocultadas **apenas no preview do editor** |

**Semântica e ciclo de vida**:
- Alternado pelo botão **Ocultar (olhinho)** e pelo item correspondente no menu `⋮` / clique direito.
- **Planejador e Modo Teste (`builder`/`sandbox`)**: camadas presentes no `Set` não renderizam fogos nem marcadores no céu.
- **Apresentação (`play-show`)**: **ignora** `previewHiddenLayerIds` — camadas ocultas só no preview disparam normalmente no show final (FR-014).
- **Limpeza automática**: ao abrir/criar show, o `Set` é esvaziado; a cada emit, ids de camadas removidas são podados do `Set`.
- **Não persiste** em `.fw`, **não entra** em undo e **não é exposto** no MCP.
- Se uma camada estiver em `previewHiddenLayerIds` **e** tiver `visible: false`, o estado mais restritivo (`desativada`) prevalece na renderização e no badge do cartão.

---

## Entidade 3 — `LayerThumbMark` (dado derivado de renderização)

**Onde mora**: módulo puro novo `src/show/LayerThumbnails.ts` (Vitest).

| Campo | Tipo | Origem | Regra |
|---|---|---|---|
| `startSec` | `number` | `cue.startTime` | clamp `[0, project.durationSec]` |
| `durationSec` | `number` | `resolveCueTiming(cue).totalDurationSec` | > 0; clamp de borda no fim do show |
| `colorHex` | `string` | `resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex)` | hex sólido efetivo; `random` → `#ffffff` |

**Agrupamento**: `cues.filter(c => trackIdMap.get(c.trackId) === layerId)`, ordenado por `startSec` ascendente.

**Estados visuais do cartão**:
- Sem cues ⇒ groove `.ltb-thumb` vazio (discreto, sem marcas).
- `previewHidden` ⇒ esmaecimento leve + ícone olho-cortado âmbar + badge `"oculta"`.
- `!layer.visible` (`desativada`) ⇒ esmaecimento mais forte + ícone power desligado + badge `"desativada"` (prevalece se ambos ativos).

---

## Entidade 4 — Fingerprint da miniatura (chave de diff)

**Onde mora**: `layerThumbFingerprint(marks): string` em `src/show/LayerThumbnails.ts`.

| Propriedade | Regra |
|---|---|
| Determinismo | mesma lista de marks ⇒ mesma string |
| Sensibilidade | muda se `startSec`, `durationSec` ou `colorHex` muda (quantização ≥ 2 casas decimais) |
| Eixo global | chave de diff por camada = `project.durationSec + fingerprint(marks)`: mudar duração total do show reescala todas as miniaturas (FR-002) |
| Uso | `LayerTabsBar` reescreve o DOM de `.ltb-thumb` apenas quando a chave mudou |

---

## Relações com entidades existentes (todas inalteradas)

| Entidade existente | Impacto da 013 |
|---|---|
| `ShowLayer.visible` (`ShowTypes.ts`) | reutilizado sem mudança como estado **Desativar** (remove do preview e do show, persistido no `.fw` v7 e undo) |
| `ShowTrack` / `ShowCue` / `TimelineViewState` | leitura apenas; nenhum campo novo |
| `FwFormat` (`.fw` v7) | inalterado — byte-idêntico |
| `UndoHistory` / `UndoSnapshot` | inalterado (`visible` já está; `selectedLayerId` e `previewHiddenLayerIds` ficam fora) |
| `ShowClipboard` (v1) | inalterado — conteúdo da cópia de camada e `Ctrl+V` seguem 012 |
| MCP / bridge | inalterado — nenhuma tool nova |

## Fluxo de decisão do `Ctrl+C`

```text
Ctrl+C (fora de campo editável focado)
├── selectedCueIds.length > 0 ──► copia elementos (012 intacto; FR-009)
├── selectedLayerId !== null ───► copia camada inteira via serializeLayerToClipboard (FR-010)
└── null ───────────────────────► NÃO grava clipboard; toast informativo discreto (~2600ms, 'info') (FR-008)
```
