# Phase 1 Data Model: Camadas como Faixas com Miniatura Visual e Seleção Explícita para Cópia

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

## Visão geral

Esta feature **não adiciona nenhum campo ao domínio persistido**. O `.fw` permanece v7 (byte-idêntico), `UndoHistory`/`ShowStore`/`FwFormat` não mudam. Os dois conceitos novos são: (1) um estado de UI transitório no orquestrador e (2) dados derivados de renderização computados a partir do projeto existente.

```text
ShowProject (inalterado — .fw v7)
├── layers[] ──────────────► dados-fonte das miniaturas (via cues→tracks→layerId)
├── tracks[] ──────────────► mapa trackId → layerId (agrupamento)
├── cues[] ────────────────► marks: startSec, durationSec (resolveCueTiming), colorHex (resolveCueColorHex)
└── view.activeLayerId ────► invariante: camada selecionada ⇒ sempre a ativa

UI-local (main.ts, fora do undo, fora do .fw, fora do MCP)
└── selectedLayerId: string | null
```

---

## Entidade 1 — `selectedLayerId` (estado de UI transitório)

**Onde mora**: variável no orquestrador `src/main.ts` (+ último valor aplicado dentro de `LayerTabsBar` apenas para pintura/no-op). Não é tipo de domínio; não entra em `ShowTypes.ts`.

| Campo | Tipo | Regra |
|---|---|---|
| `selectedLayerId` | `string \| null` | id de uma camada existente; no máximo uma por vez |

**Invariante central**: `selectedLayerId !== null ⇒ selectedLayerId === store.getActiveLayerId()`. Validado a cada emit do store (callback `subscribe` em `main.ts`, antes de `layerTabs.render`): se violado (camada excluída, ativa mudada por outro caminho, undo), limpar silenciosamente para `null`.

**Transições de estado**:

```text
            clique tab / ‹ › / Ctrl+PageUp|Down / Alt+1..9 / "+" /
  null ──────────────────────────────────────────────► selecionada(L)
   ▲                                                        │
   │   clique fora da barra/menu; seleção de elemento       │ clique em OUTRA camada →
   │   (não vazia); Esc; exclusão/derrubamento da           │ ativa muda → selecionada(L')
   │   camada selecionada (via invariante)                  ▼
   └──────────────────────────────  selecionada(L')
```

**Regras de validação (das FRs)**:
- Definir seleção apenas pelos gestos da FR-011 (clique no tab, `‹`/`›`, `Ctrl+PageUp/PageDown`, `Alt+1..9`, botão "+", colagem de camada bem-sucedida com `result.layerId`, clique direito no tab); todo gesto selecionante também limpa `selectedCueIds` (exclusividade mútua — clarify Q1).
- Limpar em: `Esc`; `onSelectCue`/`onSelectCues` com lista não vazia (timeline **e** sky overlay); pointerdown fora de `#layer-tabs-bar` e fora do menu contextual; exclusão da camada selecionada (via invariante no próximo emit).
- Nunca capturar em undo (estado de visão fora do histórico — convenção 012 FR-009 estendida).
- Nunca persistir em `.fw`; nunca expor via MCP/bridge (`inspect_show` não muda).

## Entidade 2 — `LayerThumbMark` (dado derivado de renderização)

**Onde mora**: módulo puro novo `src/show/LayerThumbnails.ts` (Vitest). Computado a cada `render()` da barra; nunca armazenado no projeto.

| Campo | Tipo | Origem | Regra |
|---|---|---|---|
| `startSec` | `number` | `cue.startTime` | clamp `[0, project.settings.durationSec]` |
| `durationSec` | `number` | `resolveCueTiming(cue).totalDurationSec` | > 0 por contrato do timing; clamp de borda no fim do show |
| `colorHex` | `string` | `resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex)` | hex sólido efetivo; `random` → `#ffffff` (quirk documentado) |

**Agrupamento**: cues da camada = `cues.filter(c => trackIdMap.get(c.trackId) === layerId)`, com `trackIdMap` construído uma vez por chamada a partir de `project.tracks`. Ordenação: `startSec` ascendente (estável).

**Estado vazio**: camada sem cues → array vazio → contêiner `.ltb-thumb` renderiza groove discreto sem marks (FR-004). Camada oculta (`visible: false`) mantém o esmaecimento/badge existentes da 012 aplicados ao cartão inteiro, incluindo a miniatura.

## Entidade 3 — Fingerprint da miniatura (chave de diff)

**Onde mora**: mesmo módulo puro (`layerThumbFingerprint(marks): string`).

| Propriedade | Regra |
|---|---|
| Determinismo | mesma lista de marks ⇒ mesma string; ordem dos marks importa (já ordenada por startSec) |
| Sensibilidade | muda se qualquer `startSec`, `durationSec` ou `colorHex` muda (quantização ≥ 2 casas decimais para custo baixo) |
| Eixo global | a chave de diff por camada é `project.settings.durationSec + fingerprint(marks)`: mudar a duração total do show reescala todas as miniaturas mesmo sem alteração de conteúdo (clarify Q2, FR-002) |
| Uso | `LayerTabsBar` guarda a chave por camada; reescreve o DOM da miniatura apenas quando mudou (ou quando o tab foi recém-reconstruído) |

**Contrato de atualização (FR-003)**: todo `store.emit()` (edição local, drag, coreografia, colagem, ponte MCP/bridge, abrir `.fw`, undo/redo) dispara `layerTabs.render(project)`; o passe de miniaturas roda **antes/independentemente** do early-return da assinatura estrutural de tabs, com diff por fingerprint garantindo que emits só de playhead custem aritmética pura + no-op de DOM.

## Relações e impacto nas entidades existentes (todas inalteradas)

| Entidade existente | Impacto da 013 |
|---|---|
| `ShowLayer` / `ShowTrack` / `ShowCue` (`ShowTypes.ts`) | nenhum campo novo; leituras apenas |
| `TimelineViewState.activeLayerId` | leitura apenas (invariante da seleção); nenhum campo novo no view |
| `FwFormat` (`.fw` v7) | inalterado — byte-idêntico; seleção não existe no domínio |
| `UndoHistory` / `UndoSnapshot` | inalterado — seleção fora do histórico por construção |
| `ShowClipboard` (envelopes v1) | inalterado — conteúdo da cópia de camada e Ctrl+V permanecem 012 (FR-010) |
| MCP (`ShowSession`, `createMcpServer`, bridge) | inalterado — nenhuma tool nova; `inspect_show` não expõe seleção (FR-013) |

## Fluxo de decisão do Ctrl+C (comportamento, não entidade)

```text
Ctrl+C (fora de input focado)
├── selectedCueIds.length > 0 ──► copia elementos (código 012 intacto; FR-009)
├── selectedLayerId !== null ───► copia camada inteira via serializeLayerToClipboard
│                                 (caminho 012 reutilizado; toast "Camada \"X\" copiada.")
└── null ───────────────────────► NÃO grava clipboard; toast informativo discreto (~2600ms,
                                   variant 'info'); nada é copiado (FR-008)
```
