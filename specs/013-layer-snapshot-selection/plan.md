# Implementation Plan: Camadas como Faixas com Miniatura Visual e Seleção Explícita para Cópia

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

**Nota de empilhamento**: esta feature é incrementação direta da 012 (ainda não mesclada em `main`); a branch foi cortada de `012-clipboard-layer-tabs`. O `/speckit-tasks` deve preservar a dependência: os FRs da 012 referenciados (FR-003, FR-008, FR-018, FR-019, FR-024, FR-026) permanecem válidos, exceto o gatilho de cópia de camada inteira, aqui refinado.

## Summary

Duas mudanças coordenadas na barra de camadas do Planejador (construída pela 012):

1. **Miniaturas ("quadradinho")**: cada tab vira um cartão compacto com nome + uma faixa-miniatura derivada do conteúdo temporal da camada — marks posicionados no eixo de tempo global do show (`startSec/durationSec`), largura proporcional à duração efetiva (`resolveCueTiming`) e cor efetiva (`resolveCueColorHex`). Geometria em módulo puro novo `src/show/LayerThumbnails.ts` (Vitest); render com diff por fingerprint dentro de `LayerTabsBar.render()` para refleto imediato de qualquer edição sem reconstruir tabs.
2. **Seleção explícita de camada (modelo pasta-Windows)**: clique em camada a destaca e a seleciona (`selectedLayerId`, estado UI-local no orquestrador — fora do `.fw` v7, fora do undo, fora do MCP). `Ctrl+C` de camada inteira passa a exigir camada **selecionada** (não mais "ativa por omissão"); sem nada selecionado, não copia e dá toast informativo discreto. Invariante "selecionada ⇒ ativa" auto-curada a cada emit do store; dismiss por clique fora, seleção de elemento e `Esc`.

Abordagem técnica: toda lógica testável em `src/show/` puro (convenção do repo); DOM confinado a `src/ui/LayerTabsBar.ts` + wiring em `src/main.ts` + estilos no bloco `.ltb-*` de `src/style.css`; superfícies MCP/`.fw` intocadas por construção (FR-013). Decisões completas em [research.md](./research.md); contratos em [contracts/](./contracts/).

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + Vite 6; UI em DOM vanilla (módulos `src/ui/*.ts` sem framework)

**Primary Dependencies**: nenhum novo — `three`/`postprocessing` intocados por esta feature (barra é DOM puro); reuso de `resolveCueTiming`/`resolveCueColorHex` (`src/show/FireworkTiming.ts`) e `SHOW_LIMITS` (`ShowTypes.ts`); `ToastOverlay` com variants existentes `'info'|'success'|'warning'|'error'`

**Storage**: `.fw` binário v7 (`FwFormat.ts`) — **inalterado, byte-idêntico**; seleção de camada é estado UI transitório que não existe no domínio (não persiste, não entra em `UndoSnapshot`, não é serializado)

**Testing**: Vitest (`npm test`, suíte pura em `tests/unit/`; novo `layer-thumbnails.test.ts`); gates visuais com screenshots + eventos sintéticos no browser (recipes da 012); `npm run build` obrigatório após mudanças; `typecheck:mcp` + `build:mcp` porque `src/show/` é compartilhado com o servidor MCP

**Target Platform**: navegador desktop (Chrome/Firefox Linux) — Planejador 100% client-side; servidor MCP local separado intocado

**Project Type**: web application (SPA Vite) com camada de domínio pura compartilhada (`src/show/`) e servidor MCP Node opcional (`src/mcp/`, `tsconfig.mcp.json` inclui `src/show`)

**Performance Goals**: passe de miniaturas O(cues) por emit com diff por fingerprint (no-op de DOM em emits só de playhead a 60fps); sem rebuild de todos os tabs por edit de cue; rename em andamento nunca clobberado

**Constraints**: FR-024 da 012 preservada (rótulos completos, scroll horizontal + auto-scroll); invariante "selecionada ⇒ ativa"; `Ctrl+C` prioridade elementos > camada selecionada > nada (toast); nenhum campo novo em `ShowTypes.ts`/view state; nenhuma tool MCP nova; módulo puro não entra no bundle MCP

**Scale/Scope**: ~5-8 camadas típicas, dezenas a centenas de cues por camada; barra já tem scroll horizontal; eixo global do show ∈ [5, 3600]s

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` é **template não preenchido** (placeholders `[PRINCIPLE_1_NAME]`, `[CONSTITUTION_VERSION]` etc. intactos — verificado em 2026-12-23): não há princípios materiáveis que gerem gates mensuráveis. Gates de fato aplicados (convenções do repo/AGENTS.md, herdadas da 012):

| Gate | Status |
|---|---|
| Lógica testável em `src/show/` puro, coberta por Vitest | ✅ Miniatura é módulo puro novo; UI/DOM confinado a `src/ui/` + `main.ts` |
| Zero erros de TypeScript + bundle íntegro (`npm run build`) | ✅ Planejado na Definition of Done de cada task |
| Superfícies compartilhadas com MCP não quebram (`typecheck:mcp`, `build:mcp`, bundle sem crescimento indevido) | ✅ `src/show/LayerThumbnails.ts` passa pelo typecheck MCP; grep no bundle garante ausência |
| `.fw` permanece v7 / retrocompatibilidade | ✅ Seleção não existe no domínio — nada a serializar |
| Idioma: UI/docs pt-BR, código/comentários técnicos follows arquivo tocado | ✅ Wording de toasts em pt-BR; contratos especificam comportamento, não texto exato |
| Estilo de UI minimalista/discreto (céu é o foco) | ✅ Cartão compacto + marks pequenos; destaque de seleção só no tab |

**Resultado**: sem violações constitucionais (constituição é template não preenchido); todos os gates de convenção do repo endereçados pelo design. Re-check pós-design: idem (Fase 1 não introduziu nenhuma superfície nova fora do padrão existente).

## Project Structure

### Documentation (this feature)

```text
specs/013-layer-snapshot-selection/
├── plan.md              # This file (/speckit-plan command output)
├── spec.md              # Feature specification (013)
├── research.md          # Phase 0 output — decisões R1..R8
├── data-model.md        # Phase 1 output — selectedLayerId, LayerThumbMark, fingerprint
├── quickstart.md        # Phase 1 output — cenários de validação A/B/C
├── contracts/           # Phase 1 output
│   ├── layer-selection-copy.md   # seleção + prioridade do Ctrl+C + hooks visuais
│   └── layer-thumbnails.md       # API do módulo puro + ciclo de atualização
├── checklists/
│   └── requirements.md  # checklist de qualidade da spec (16/16)
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── main.ts                          # MODIFICADO — selectedLayerId + setLayerSelection();
│                                    #   dismiss no callback da barra; Esc limpa seleção;
│                                    #   gestos FR-011 selecionam (Alt+digit, PageUp/Down, "+",
│                                    #   paste de camada com result.layerId); validação do
│                                    #   invariante no subscribe (~1788-1809); reestruturação
│                                    #   do Ctrl+C (~2131-2191) com prioridade elementos >
│                                    #   camada selecionada > toast informativo
├── show/
│   ├── LayerThumbnails.ts           # NOVO — módulo puro: buildLayerThumbMarks(),
│   │                                #   layerThumbFingerprint(), tipos LayerThumbMark
│   └── (ShowTypes/ShowStore/FwFormat/UndoHistory)  # INTACTOS — FR-012/FR-013
├── ui/
│   ├── LayerTabsBar.ts              # MODIFICADO — cartão nome + .ltb-thumb por tab; passe de
│   │                                #   miniaturas com diff por fingerprint independente do
│   │                                #   early-return estrutural; applySelection()/classe
│   │                                #   .selected + data-layer-selected; clique direito
│   │                                #   seleciona antes de openMenu; dismiss em pointerdown
│   │                                #   fora (listener ~212-216) → onLayerSelectionDismiss
│   └── (TimelineView/ToastOverlay/…)               # INTACTOS
├── style.css                        # MODIFICADO — bloco .ltb-* (~4412-4560): cartão em duas
│                                    #   linhas, .ltb-thumb (groove + marks <i> com left/width
│                                    #   em %, piso max(...,2px)), .selected (destaque),
│                                    #   ajustes de altura/radius do pill para caber o cartão
└── mcp/                             # INTACTO — nenhuma tool nova; bundle MCP regenerado só
                                     #   para validar ausência de LayerThumbnails

tests/
└── unit/
    └── layer-thumbnails.test.ts     # NOVO — geometria (frações, clamps), cores efetivas,
                                     #   agrupamento trackId→layerId, ordenação, estado vazio,
                                     #   determinismo/sensibilidade do fingerprint
```

**Structure Decision**: estrutura única existente (SPA Vite + domínio puro compartilhado), sem novas pastas. Segue as convenções da 012: lógica testável em `src/show/` (Vitest), DOM em `src/ui/` ("owns DOM only", mutações via callbacks do `main.ts`), orquestração/atalhos/clipboard no `main.ts`, estilos no bloco de feature do `style.css`. A seleção de camada fica **fora** do domínio por decisão (research R1): estado UI-local no orquestrador, porque a spec a define como transitória (fora de `.fw`/undo/MCP) e todos os gestos que a movem já convergem no `main.ts`.

## Complexity Tracking

> Preencher apenas se o Constitution Check tiver violações a justificar — nenhuma houve; tabela mantida vazia por convenção do template.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| — | — | — |
