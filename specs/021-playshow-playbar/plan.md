# Implementation Plan: Controles de Reprodução do Show em Tela Cheia (Play Bar)

**Branch**: `021-playshow-playbar` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

Estender o `ShowPlayback` (camada pura) para suportar transporte completo no modo `play-show`: pausar/despausar (hoje os guards de `pause()`/`resume()`/`seekPreview()` restringem a `mode === 'preview'`), seek com clamp na duração total e congelamento coordenado de simulação + áudio. Nova duração total determinística `computeTotalShowDurationSec(project)` (timeline + cauda visual até a última faísca/fumaça apagar — Q9) reutilizando a mesma fórmula de `visualEnd` já usada em `seekShowToTime`. Novo componente de UI `src/ui/PlayShowBar.ts`: barra flutuante inferior escondida por padrão, revelada por proximidade do ponteiro à borda inferior (referência: Dock do Lucid), com linha de progresso clicável/arrastável (scrubbing contínuo com silêncio + avanço pausado — Q7), transporte (pausar, ±10 s), megafone + barra de volume arrastável e texto "decorrido / duração". Teclado no Play Show: espaço pausa/despausa, ←/→ ±10 s, ↑/↓ volume (passo de 5%). Volume do projeto (`ShowSettings.volumePct`, 0–100, ausente = 100) persiste via `.fw` **v11** (apêndice `uint8` appended após o byte de presentation flags do v10, gate `hasV11Fields`) e herda automaticamente o cache de sessão da feature 017 (payload = `encodeFwFile`). No planejador, o botão de áudio da `TopBar` ganha dropdown vertical aberto por hover com controlador de volume arrastável (clique continua mutando — Q2), mutuo-exclusivo com os popovers existentes. MCP: `create_show`/`update_show_settings` aceitam `volumePct` e `inspect_show` reporta o efetivo; contagem de tools permanece 20.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`)

**Primary Dependencies**: Three.js/Vite (apenas fiação de UI), Web Audio API (ganho de master escalado por volume), Vitest, `@modelcontextprotocol/sdk` (schema de settings ampliado — sem tool nova)

**Storage**: `.fw` v11 (apêndice appended `volumePct` uint8; retrocompat integral v1–v10) + cache IndexedDB da feature 017 (payload `.fw`, zero mudança de código)

**Testing**: Vitest (`npm test`) + `npm run build` + paridade MCP (`typecheck:mcp` + `build:mcp`) + smoke stdio (`scripts/mcp-stdio-smoke.py --expect-tools 20`) + gate de navegador para a barra/scrubbing

**Target Platform**: Navegadores desktop (Chrome/Firefox Linux) WebGL2 client-side; servidor MCP Node.js stdio/HTTP loopback

**Project Type**: Aplicação web 3D interativa com servidor MCP local compartilhando a camada pura `src/show/*`

**Performance Goals**: Scrubbing (clique ou arrasto) reflete no show em < 1 s em qualquer posição de 5 s a 3600 s (SC-002) — `seekShowToTime` determinístico já reconstrói em < 100 ms; barra revela em ≤ ~300 ms (SC-003); nenhuma alocação no loop RAF (barra é DOM, playback estende estado existente)

**Constraints**: Controles novos ONLY no modo `play-show` (+ dropdown do planejador — exceção FR-006); duplo ESC intocado; zero mudança de tools MCP (20); strings pt-BR; estilo minimalista/discreto; writer bump v10→v11 exige atualizar as 14 asserções `toBe(10)` em `tests/unit/fw-format.test.ts` no mesmo lote (matriz legada de decode intocada)

**Scale/Scope**: ~8 arquivos (`ShowPlayback.ts`, novo `src/ui/PlayShowBar.ts`, `main.ts`, `TopBar.ts`, `FireworkAudio.ts`, `MusicPlayer.ts`, `FwFormat.ts`, `ShowTypes.ts`/`ShowStore.ts`) + extensões em `show-playback.test.ts`, `fw-format.test.ts`, `mcp-server-tools.test.ts`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Como `.specify/memory/constitution.md` é template não preenchido, aplicam-se os gates de convenção do repositório (AGENTS.md + skill pyrolab-spec-workflow):

| Gate / Invariante | Pré-Design | Pós-Design | Evidência |
| :--- | :---: | :---: | :--- |
| Lógica pura em `src/show/` com Vitest; engine/UI é fiação | PASS | PASS | Transporte (pause/resume/seek play-show) e `computeTotalShowDurationSec` vivem em `ShowPlayback.ts` (puro, testável); barra/teclado/dropdown são fiação em `src/ui/` + `main.ts` |
| `npm run build` verde por tarefa | PASS | PASS | `volumePct?: number` opcional em `ShowSettings`/`UpdateSettingsPatch`; nada obrigacional |
| Paridade MCP: `typecheck:mcp` + `build:mcp` quando `src/mcp/` ou `src/show/` mudam | PASS | PASS | `createMcpServer.ts`/`ShowSession.ts` tocados ⇒ par obrigatória; contagem de tools permanece 20 (smoke `--expect-tools 20`) |
| Retrocompat `.fw` sem reestruturação do codec | PASS | PASS | Apêndice appended v11 após o byte de presentation flags; CRC/sentinela intocados; matriz legada v1–v10 verde sem edições |
| Zero alocações no loop RAF/física | PASS | PASS | Barra é DOM atualizado por `onTimeUpdate`; nada novo entra no `animate` além de leitura de estado do playback |
| Strings de UI em pt-BR; estilo minimalista/discreto | PASS | PASS | Barra translúcida flutuante; dropdown discreto na TopBar; toasts inalterados |
| MCP smoke + bundle estático regenerados quando tools mudam | PASS | PASS | `build:mcp` + smoke no gate MCP (sem bump de contagem) |

## Project Structure

### Documentation (this feature)

```text
specs/021-playshow-playbar/
├── spec.md              # Especificação clarificada (Q1–Q10)
├── plan.md              # Este arquivo (/speckit-plan)
├── research.md          # Phase 0 — decisões R1..R7
├── data-model.md        # Phase 1 — entidades e validação
├── quickstart.md        # Phase 1 — guia de validação end-to-end
├── contracts/           # Phase 1
│   ├── playshow-playbar.md   # Contrato de interação da barra + teclado
│   └── fw-format-v11.md      # Apêndice appended do volume no codec
└── tasks.md             # Phase 2 (/speckit-tasks — NÃO criado por /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── show/
│   ├── ShowPlayback.ts      # Transporte play-show: pause/resume/seek + computeTotalShowDurationSec
│   ├── ShowTypes.ts         # ShowSettings.volumePct?: number (0..100, ausente = 100)
│   ├── ShowStore.ts         # UpdateSettingsPatch.volumePct + cloneShowProject propaga o campo
│   └── FwFormat.ts          # FORMAT_VERSION_V11 + apêndice uint8 volumePct (gate hasV11Fields)
├── audio/
│   ├── FireworkAudio.ts     # setVolume(pct): escala masterGain 0.85 * pct/100 (mudo intocado)
│   └── MusicPlayer.ts       # setVolume(pct): escala masterGain 1.0 * pct/100
├── ui/
│   ├── PlayShowBar.ts       # NOVO — barra flutuante do Play Show (revelação, progresso, transporte, volume)
│   └── TopBar.ts            # Dropdown vertical de volume no botão de áudio (hover)
├── mcp/
│   ├── createMcpServer.ts   # Schema volumePct opcional em create_show/update_show_settings (contagem 20)
│   └── ShowSession.ts       # Validação estrita de volumePct e inspect_show efetivo (undefined ⇒ 100)
├── main.ts                  # Fiação: keydown play-show, scrubbing, dirty/undo, sync de volume nos 3 consumidores
└── style.css                # Estilos da PlayShowBar + dropdown da TopBar

tests/unit/
├── show-store.test.ts       # Propagação/strict-equality/clone de ShowSettings.volumePct
├── show-playback.test.ts    # Transporte play-show + duração total determinística
├── fw-format.test.ts        # Round-trip v11 + writer bump toBe(10)→toBe(11) ×14 + matriz legada
└── mcp-server-tools.test.ts # Paridade volumePct em create/update/inspect (contagem 20 inalterada)

AGENTS.md                    # Atualização de 1 linha da feature 021 e checagem de drift (.fw v11, 20 tools)
```

**Structure Decision**: Estrutura single-project existente. Lógica de transporte e duração total na camada pura `src/show/ShowPlayback.ts` (reaproveitando `resolveCueTiming`/fórmula de `visualEnd`); componente de barra novo em `src/ui/PlayShowBar.ts` seguindo a convenção de overlays (`ToastOverlay`/`HeatmapOverlay`) — construído uma vez, visível apenas em `mode-play-show` via classe CSS; volume aplicado aos dois consumidores de áudio existentes (`FireworkAudio`, `MusicPlayer`) sem novo nó degain global.

## Complexity Tracking

> Preencher SOMENTE se o Constitution Check tiver violações a justificar

Nenhuma violação — tabela vazia por intenção.