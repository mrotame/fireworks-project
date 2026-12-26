# Implementation Plan: Mapa de Calor de Explosões (Burst Heatmap)

**Branch**: `020-burst-heatmap` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

Camada pura nova em `src/show/BurstHeatmap.ts` resolve deterministicamente o ponto de detonação de cada cue (posição normalizada `cue.x`/`cue.y` + profundidade efetiva via cascata `resolveCueLaunchDepth`/`resolveCueBurstDepth`) e acumula calor em uma grade 2D fixa (`HEATMAP_GRID_W × HEATMAP_GRID_H = 96 × 54`) com **splat radial simétrico** (`HEATMAP_SPLAT_RADIUS = 2`, kernel 5×5 normalizado para soma exata `1.0` por cue) e normalização ao máximo com piso mínimo (`normMax = Math.max(maxHeat, 4 * HEATMAP_SINGLE_CUE_PEAK)` — Q6), com escopo "somente camadas visíveis" por padrão + opção "todas as camadas". Overlay de UI (canvas 2D dedicado, recalculado só em mudanças de store/seleção/vista — nunca por frame) desenha a rampa transparente → azul → roxo → amarelo → laranja → vermelho: na vista **frontal** fixado no plano canônico 2D sobre o palco (independente da Câmera 3D — Q8); na vista de **topo** como painel/minimapa compacto translúcido em um canto do palco com eixos rotulados (`Largura` × `Profundidade` — Q7), acionado por toggle discreto na barra superior. Paridade MCP via tool nova `get_heatmap` (escopo global, `cueIds[]` ou janela temporal filtrada pela detonação: `startSec + estimateAscentDuration`), retornando representação esparsa das células não-zero + metadados (`maxHeat`, `normMax`, `cueCount`). Zero mudança de codec `.fw` (estado efêmero de UI) e zero alocação no loop RAF.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`)

**Primary Dependencies**: Three.js/Vite (apenas fiação de UI; o cálculo do mapa não toca WebGL), Vitest, `@modelcontextprotocol/sdk` (tool nova)

**Storage**: N/A — estado 100% efêmero de UI/sessão; nenhuma alteração no `.fw` v9 nem no undo

**Testing**: Vitest (`npm test`) + `npm run build` + paridade MCP (`typecheck:mcp` + `build:mcp`) + smoke stdio (`scripts/mcp-stdio-smoke.py --expect-tools 20`)

**Target Platform**: Navegadores desktop (Chrome/Firefox Linux) WebGL2 client-side; servidor MCP Node.js stdio/HTTP loopback

**Project Type**: Aplicação web 3D interativa com servidor MCP local compartilhando a camada pura `src/show/*`

**Performance Goals**: Grade 96×54 (~5.184 células) reconstruída em < 100 ms para 200 cues (SC-001); recálculo apenas sob demanda (store subscribe / seleção / vista), nunca por frame; grade alocada uma única vez e reutilizada (sem GC no editor)

**Constraints**: Determinismo bit a bit entre app web e MCP (SC-002); HUD recolhida (drag tracejado / Câmera 3D) esconde o controle e o overlay; strings pt-BR; estilo minimalista; contagem de tools MCP 19 → 20 com as 3 asserções `toHaveLength(19)` + título "(19 tools)" em tests/unit/mcp-server-tools.test.ts atualizadas no mesmo lote

**Scale/Scope**: ~7 arquivos (`BurstHeatmap.ts` novo, `ShowStore.ts` sem mudança, `main.ts`, novo `src/ui/HeatmapOverlay.ts`, `TopBar.ts`, `createMcpServer.ts`, `ShowSession.ts`) + 1 arquivo de teste novo + extensões em `mcp-server-tools.test.ts`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Como `.specify/memory/constitution.md` é template não preenchido, aplicam-se os gates de convenção do repositório (AGENTS.md + skill pyrolab-spec-workflow):

| Gate / Invariante | Pré-Design | Pós-Design | Evidência |
| :--- | :---: | :---: | :--- |
| Lógica pura em `src/show/` com Vitest; engine/UI é fiação | PASS | PASS | `BurstHeatmap.ts` puro (sem DOM/Three.js), reuso de `resolveCueTrajectory`/`resolveCueLaunchDepth`/`resolveCueBurstDepth`/`estimateAscentDuration`; overlay e toggle são fiação em `src/ui/` + `main.ts` |
| `npm run build` verde por tarefa | PASS | PASS | Tipos novos opcionais/enum; nada obrigacional em `ShowTypes.ts` |
| Paridade MCP: `typecheck:mcp` + `build:mcp` quando `src/mcp/` ou `src/show/` mudam | PASS | PASS | `createMcpServer.ts`/`ShowSession.ts` tocados ⇒ par obrigatória; tool 19 → 20 com atualização das asserções de contagem no mesmo lote (grep `toBe(19)`) |
| Retrocompat `.fw` sem reestruturação do codec | PASS | PASS | Sem mudança de formato — estado efêmero não persiste; matriz legada intocada por construção |
| Zero alocações no loop RAF/física | PASS | PASS | Recálculo sob demanda via `store.subscribe`; buffer `Float32Array` da grade pré-alocado e reutilizado; nada entra no `animate` |
| Strings de UI em pt-BR; estilo minimalista/discreto | PASS | PASS | Toggle na TopBar + popover pequeno (vista/escopo); overlay translúcido sobre o palco |
| MCP smoke + bundle estático regenerados quando tools mudam | PASS | PASS | `build:mcp` + `scripts/mcp-stdio-smoke.py --expect-tools 20` no gate da tarefa MCP |

## Project Structure

### Documentation (this feature)

```text
specs/020-burst-heatmap/
├── spec.md              # Especificação clarificada (Q1–Q8)
├── plan.md              # Este arquivo (/speckit-plan)
├── research.md          # Phase 0 — decisões R1..R6
├── data-model.md        # Phase 1 — entidades e validação
├── quickstart.md        # Phase 1 — guia de validação end-to-end
├── contracts/           # Phase 1
│   └── mcp-get-heatmap.md
└── tasks.md             # Phase 2 (/speckit-tasks — NÃO criado por /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── show/
│   └── BurstHeatmap.ts        # NOVO — cálculo puro: pontos de detonação, grade, escopos, esparsificação
├── ui/
│   ├── HeatmapOverlay.ts      # NOVO — canvas 2D sobre o palco: render da grade + rampa de cores
│   └── TopBar.ts              # Toggle "Mapa de calor" + popover (vista frontal/topo; escopo visíveis/todas)
├── main.ts                    # Fiação: store.subscribe → recálculo; modo builder apenas; HUD recolhida esconde
├── mcp/
│   ├── ShowSession.ts         # Handler get_heatmap sobre o store da sessão
│   └── createMcpServer.ts     # Registro da tool #20 + schema zod + catálogo/limites se necessário
tests/
├── unit/
│   ├── burst-heatmap.test.ts  # NOVO — grade, escopos, janela temporal, determinismo web↔MCP
│   └── mcp-server-tools.test.ts # Extensão: tool #20 + validações + contagem 19→20
```

**Structure Decision**: Estrutura existente do repositório (feature única npm/Vite). O cálculo mora em `src/show/` (puro, testado), a apresentação em `src/ui/` + `main.ts`, e a superfície MCP em `src/mcp/` consumindo a mesma função pura — garantindo SC-002 por construção.

## Complexity Tracking

> Preenchido apenas se o Constitution Check tiver violações a justificar — nenhuma.