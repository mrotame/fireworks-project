# Implementation Plan: Painel Vertical de Camadas com Miniatura Visual, Controles estilo Photoshop e Seleção Explícita

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

**Nota de empilhamento**: esta feature é incrementação direta da 012 (ainda não mesclada em `main`); a branch foi cortada de `012-clipboard-layer-tabs`. Os FRs da 012 referenciados (FR-003, FR-008, FR-018, FR-019, FR-024, FR-026) permanecem válidos, adaptados ao painel vertical e refinados pelo gatilho explícito de `Ctrl+C` (FR-008) e pelos controles estilo Photoshop/Illustrator (FR-014..FR-017).

## Summary

Três mudanças coordenadas no Planejador (evoluindo a barra da 012):

1. **Painel vertical `Camadas` acoplado à direita da timeline + cartões em 2 linhas com groove-miniatura**: o dock inferior passa a ter 3 áreas alinhadas lado a lado — coluna de faixas (`Faixa 1`, `Faixa 2`…), grade temporal central, divisor vertical e painel vertical `Camadas` (cabeçalho `Camadas` + `+`). Cada camada é um cartão compacto em duas linhas: topo com nome + 4 ícones rápidos; linha inferior com groove escuro largo contendo barras arredondadas proporcionais ao eixo global (`startSec/durationSec`), largura proporcional à duração (`resolveCueTiming`) e cor efetiva (`resolveCueColorHex`). Geometria pura em `src/show/LayerThumbnails.ts` (Vitest); render com diff por fingerprint.
2. **Controles estilo Photoshop/Illustrator por camada** (FR-014..FR-017):
   - **Ocultar (olhinho)**: alterna `previewHiddenLayerIds: Set<string>` (estado UI-local transitório no `main.ts`) — remove apenas do preview do editor (Planejador e Modo Teste), mantendo disparo normal no `play-show`. Ícone olho-cortado âmbar + badge `"oculta"`.
   - **Desativar (power)**: alterna `ShowLayer.visible` (já existente e persistido no `.fw` v7) — remove do preview **e** do show/apresentação. Cartão mais esmaecido + badge `"desativada"`.
   - **Deletar (lixeira vermelha)**: confirmação explícita (diálogo/modal smoked-glass reutilizável) antes de remover; desabilitada com 1 única camada; suporta `Ctrl+Z`.
   - **Opções (`⋮`)**: abre o menu contextual completo ancorado ao botão (mesmo menu do clique direito).
3. **Seleção explícita de camada (modelo pasta do Windows)**: `selectedLayerId: string | null` (estado UI-local no `main.ts`, fora do `.fw` v7, undo e MCP). `Ctrl+C` de camada inteira exige camada **selecionada**; sem nada selecionado, não copia e exibe toast informativo discreto. Exclusividade mútua com `selectedCueIds`, invariante `selecionada ⇒ ativa`, dismiss por clique fora / seleção de elemento / `Esc`.

Abordagem técnica: toda lógica testável em `src/show/` puro; DOM confinado a `src/ui/LayerTabsBar.ts` (reaproveitado/refatorado como painel vertical) + `src/main.ts` + `src/style.css`; `.fw` v7 e MCP permanecem intocados por construção (FR-012/FR-013).

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + Vite 6; UI em DOM vanilla (`src/ui/*.ts`)

**Primary Dependencies**: nenhuma nova — reuso de `resolveCueTiming`/`resolveCueColorHex` (`src/show/FireworkTiming.ts`), `SHOW_LIMITS` (`ShowTypes.ts`) e `ToastOverlay` (`'info'|'success'|'warning'|'error'`)

**Storage**: `.fw` binário v7 (`FwFormat.ts`) — **inalterado, byte-idêntico**; `selectedLayerId` e `previewHiddenLayerIds` são estados UI transitórios; `ShowLayer.visible` (botão **Desativar**) já é persistido via `LAYER_FLAG_VISIBLE`

**Testing**: Vitest (`npm test`, novo `tests/unit/layer-thumbnails.test.ts`); `npm run build` obrigatório; `typecheck:mcp` + `build:mcp` porque `src/show/` é compartilhado com o servidor MCP; validação visual com screenshots + eventos sintéticos no browser

**Target Platform**: navegador desktop (Chrome/Firefox Linux) — Planejador client-side; servidor MCP Node separado intocado

**Performance Goals**: passe de miniaturas O(cues) por emit com diff por fingerprint (no-op de DOM em emits só de playhead a 60fps); sem rebuild de cartões em edição de cue; rename em andamento nunca clobberado

**Constraints**: scroll vertical com auto-scroll até a camada ativa; drag-and-drop vertical de reordenação (`Y`); invariante `selecionada ⇒ ativa`; exclusividade mútua com `selectedCueIds`; `Ctrl+C` prioridade elementos > camada selecionada > nada (toast); nenhum campo novo em `ShowTypes.ts`/.fw v7; nenhuma tool MCP nova; `previewHiddenLayerIds` nunca afeta `play-show`

**Scale/Scope**: ~5-8 camadas típicas (suportando dezenas com scroll vertical), dezenas a centenas de cues por camada; eixo global ∈ [5, 3600]s

## Constitution Check

| Gate | Status |
|---|---|
| Lógica testável em `src/show/` puro, coberta por Vitest | ✅ `src/show/LayerThumbnails.ts` puro; UI/DOM confinado a `src/ui/` + `main.ts` |
| Zero erros de TypeScript + bundle íntegro (`npm run build`) | ✅ Obrigatório na validação |
| Superfícies compartilhadas com MCP não quebram (`typecheck:mcp`, `build:mcp`) | ✅ Validado; `LayerThumbnails.ts` fora do bundle MCP |
| `.fw` permanece v7 / retrocompatibilidade | ✅ `selectedLayerId` e `previewHiddenLayerIds` fora do domínio; `visible` já existe |
| Idioma: UI/docs pt-BR, código segue convenção do arquivo | ✅ Rótulos, tooltips, badges, confirmação e toasts em pt-BR |
| Estilo smoked-glass minimalista | ✅ Cartão 2 linhas, groove escuro largo, ícones discretos (olho âmbar quando oculta, lixeira vermelha sutil→vívida no hover) |

## Project Structure

### Documentation (this feature)

```text
specs/013-layer-snapshot-selection/
├── plan.md              # Este arquivo
├── spec.md              # Especificação atualizada (painel vertical + controles Photoshop)
├── research.md          # Decisões técnicas
├── data-model.md        # selectedLayerId, previewHiddenLayerIds, LayerThumbMark, fingerprint
├── quickstart.md        # Cenários de validação ponta a ponta
├── contracts/
│   ├── layer-selection-copy.md   # Seleção, controles de ação e prioridade do Ctrl+C
│   └── layer-thumbnails.md       # API do módulo puro e ciclo de atualização
├── checklists/
│   └── requirements.md  # Checklist de qualidade da spec
└── tasks.md             # Tarefas executáveis organizadas por User Story
```

### Source Code (repository root)

```text
src/
├── main.ts                          # MODIFICADO — selectedLayerId + setLayerSelection();
│                                    #   previewHiddenLayerIds + togglePreviewHidden() (filtrado
│                                    #   apenas no preview do Planejador/Modo Teste, NUNCA no
│                                    #   play-show); confirmação de exclusão antes de removeLayer;
│                                    #   invariante no subscribe; Esc limpa seleção; gestos FR-011;
│                                    #   Ctrl+C (elementos > camada selecionada > toast info)
├── show/
│   ├── LayerThumbnails.ts           # NOVO — módulo puro: buildLayerThumbMarks(),
│   │                                #   layerThumbFingerprint(), tipo LayerThumbMark
│   └── (ShowTypes/ShowStore/FwFormat/UndoHistory)  # INTACTOS — FR-012/FR-013
├── ui/
│   ├── LayerTabsBar.ts              # MODIFICADO — refatorado para painel vertical acoplado à
│   │                                #   direita da timeline (#layer-tabs-bar): header "Camadas" +
│   │                                #   "+"; cartões 2 linhas (nome + 4 ícones: olhinho, power,
│   │                                #   lixeira vermelha, "⋮" | .ltb-thumb largo); DnD vertical;
│   │                                #   diff por fingerprint; click/contextmenu/stopPropagation;
│   │                                #   confirmação de exclusão smoked-glass (ou callback)
│   └── TimelineView.ts / index.html # AJUSTE MÍNIMO DE LAYOUT — acoplar #layer-tabs-bar como
│                                    #   coluna vertical à direita da timeline no dock inferior,
│                                    #   separado por divisor vertical
├── style.css                        # MODIFICADO — layout flex/grid do dock inferior com coluna
│                                    #   direita #layer-tabs-bar; cartões 2 linhas estilo "Abertura",
│                                    #   .ltb-thumb largo (groove + marks <i> em %, min 2px),
│                                    #   .selected (glow cyan/âmbar), .layer-preview-hidden (olho
│                                    #   âmbar + esmaecimento leve), .layer-hidden-tab (desativada),
│                                    #   ícones (olhinho/power/lixeira vermelha/⋮), diálogo de
│                                    #   confirmação smoked-glass
└── mcp/                             # INTACTO

tests/
└── unit/
    └── layer-thumbnails.test.ts     # NOVO — geometria, clamps, cores, agrupamento, ordenação,
                                     #   estado vazio, determinismo/sensibilidade do fingerprint
```

## Complexity Tracking

Nenhuma violação constitucional; tabela vazia por convenção.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| — | — | — |
