# Implementation Plan: Vidro Fumê v2 e Correção de Bugs de UI

**Branch**: `007-smoked-glass-ui-bugfixes` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

## Summary

Calibrar o tema Smoked Glass Pro (tokens `:root` e seletores pontuais em `src/style.css`) para um vidro fumê realmente translúcido, e corrigir 5 bugs do planejador (A–E) em `Sidebar.ts`, `TimelineView.ts`, `ShowStore.ts` e `main.ts`. A referência numérica e de código é [SPEC_UI_E_BUGFIXES_SMOKED_GLASS_V2.md](../../SPEC_UI_E_BUGFIXES_SMOKED_GLASS_V2.md), ajustada pelas 3 clarificações da spec (clipe permanece na faixa com horário livre; clique em cor livre seleciona na hora; colisão de início reverte com toast).

## Technical Context

**Language/Version**: TypeScript 5 (`strict`), Node 26 local (`~/.local/node/bin`)

**Primary Dependencies**: Vite 6, Three.js, postprocessing (não tocados); apenas CSS/DOM e camada pura `src/show/*`

**Storage**: N/A (formato `.fw` inalterado)

**Testing**: Vitest (`tests/unit/show-store.test.ts`) + validação visual manual via `npm run dev`

**Target Platform**: Navegadores desktop modernos (Chrome/Firefox, Linux)

**Project Type**: Web app client-side (planejador 3D)

**Performance Goals**: Sem regressão de FPS; `backdrop-filter` mantido nos mesmos painéis (apenas parâmetros mudam)

**Constraints**: Zero alterações em `src/engine/`, `src/audio/`, `src/mcp/`; preservar IDs/classes do DOM e dimensões estruturais; sem assets/dependências externas

**Scale/Scope**: 5 arquivos-fonte, ~15 pontos de edição

## Constitution Check

`.specify/memory/constitution.md` é apenas o template não preenchido; não há princípios formais. Gates aplicados a partir de `AGENTS.md`:

| Gate | Status |
|---|---|
| Engine/áudio/MCP intocados | PASS |
| `ShowStore.resizeCueDuration` retrocompatível (parâmetro opcional; MCP continua chamando sem ele) | PASS |
| Camada `src/show/*` permanece pura (sem DOM) | PASS |
| `npm run build` e `npm test` obrigatórios ao final | Planejado |
| Idioma: UI em pt-BR, código em inglês | PASS |

Re-avaliação pós-design: sem violações.

## Project Structure

### Documentation (this feature)

```text
specs/007-smoked-glass-ui-bugfixes/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── ui-callbacks.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── style.css            # tokens :root, .color-palette, .fw-btn:hover, .tl-body, cores residuais
├── main.ts              # debug overlay, onResizeCueDuration(peakRatio), toast de colisão
├── ui/
│   ├── Sidebar.ts       # Bug B
│   └── TimelineView.ts  # Bugs A, C, D, E
└── show/
    └── ShowStore.ts     # Bug D (peakRatio opcional)
tests/unit/show-store.test.ts   # novos casos de resize com peakRatio
```

**Structure Decision**: projeto único existente; nenhuma estrutura nova.

## Complexity Tracking

Sem violações a justificar.
