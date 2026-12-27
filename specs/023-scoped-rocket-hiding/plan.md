# Implementation Plan: Esconder Foguetes por Camada e Individualmente

**Branch**: `023-scoped-rocket-hiding` (a ser cortada de `main` na fase de implementação; artefatos não commitados enquanto a árvore mantém mudanças não relacionadas a esta feature) | **Date**: 2026-12-27 | **Spec**: [spec.md](./spec.md)

## Summary

Generalizar o escondimento de ascensão da feature 019 (dois booleans globais em `ShowSettings`) para três escopos com cascata de sobrescrita: cue → camada → projeto, com duas decisões independentes por escopo (visual e áudio), cada uma tri-state (`herdar`/`ocultar-silenciar`/`mostrar-audível`).

Abordagem técnica (detalhes em [research.md](./research.md)):

1. **Domínio puro**: quatro campos booleanos opcionais novos (`hideAscentVisuals?`, `muteLaunchAudio?` em `ShowLayer` e em `ShowCue`; `undefined` = herdar) + resolver puro `resolveAscentPresentation(cue, layer?, settings)` em novo módulo `src/show/AscentCascade.ts`, no mesmo formato de cascata das profundidades (features 010/015). Mutadores do store com snapshot undo automático.
2. **Engine**: os gates de apresentação já existem por foguete em `RocketSystem` mas leem flags GLOBAIS; a mudança é torná-los POR-FOGUETE — campos no entry `Rocket`, alimentados por `CueLaunchOptions` resolvidos na cascata nos dois caminhos de lançamento (`onFireCue` em `main.ts` e `fireCueDeterministic` do scrub via callback resoltor). Simulação/determinismo intactos (mesma política da 019: só spawn de sparks/fumaça/flash/luz/áudio é suprimido).
3. **UI**: toggles tri-state na `SettingsModal.openLayer` (camada) e no `CueContextMenu`/inspetor (cue); ícones de status interativos (foguete/som, branco×vermelho) entre o ícone do tipo e o nome em cada bloco da timeline, exceto `Mine`, com regras de truncamento estreito; toggles próprios no Modo Teste (sessão local, ignoram o show).
4. **Persistência `.fw` v12**: flag bit + byte de apêndice por camada/cue (2 bits por canal), gated por `hasV12Fields`; matriz legada v1–v11 intocada; writer bump v11→v12 com asserções atualizadas.
5. **Clipboard**: campos opcionais novos nos payloads `cues`/`layer` (envelope v1 mantido — ausente = herdar); `duplicateLayer` preserva tudo.
6. **MCP**: `manage_layer` ganha ação `set_ascent` + campos em `create`; `add_cues`/`update_cues` aceitam os dois campos por cue; `inspect_show` reporta estados brutos e EFETIVOS; contagem de tools NÃO muda (20).

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + GLSL intocado

**Primary Dependencies**: Three.js (WebGL2), Vite 6, Vitest, `@modelcontextprotocol/sdk`

**Storage**: `.fw` v12 (extensão apêndice do contêiner little-endian existente; CRC-32 e sentinela `FWEN` intocados)

**Testing**: Vitest (`PATH="$HOME/.local/node/bin:$PATH" npm test`) + `npm run build` + paridade MCP (`typecheck:mcp` + `build:mcp`) + smoke stdio (`scripts/mcp-stdio-smoke.py --expect-tools 20`)

**Target Platform**: Navegadores desktop (Chrome/Firefox Linux) WebGL2, 100% client-side; servidor MCP Node.js stdio/HTTP loopback

**Project Type**: Aplicação web 3D interativa (Vite + TypeScript) com servidor MCP local compartilhando a camada pura `src/show/*`

**Performance Goals**: SC-006 — alternar escondimentos sem degradação perceptível (≤5% de frames); gates por-foguete são campos booleanos lidos no loop existente (zero alocações novas, AGENTS.md §4)

**Constraints**: Determinismo bit-exato do scrubbing preservado (escondimento é só apresentação); `Mine` intocado (FR-012); retrocompat `.fw` v1–v11 sem edição da matriz legada; strings de UI em pt-BR; estilo minimalista; ícones de status sem disparar arrasto do bloco

**Scale/Scope**: 4 campos novos em `ShowLayer`/`ShowCue`, ~8 arquivos de `src/show/`+`src/engine/`, 4–5 de `src/ui/` + wiring `src/main.ts`, paridade MCP (`ShowSession.ts`, `createMcpServer.ts`, `ShowDiagnostics.ts`) + testes

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Como `.specify/memory/constitution.md` é template não preenchido, aplicam-se os gates de convenção do repositório (AGENTS.md + skill pyrolab-spec-workflow):

| Gate / Invariante | Pré-Design | Pós-Design | Evidência |
| :--- | :---: | :---: | :--- |
| Lógica pura em `src/show/` com Vitest; engine/UI é fiação | PASS | PASS | Novo `AscentCascade.ts` puro (resolver + validação tri-state); mutadores no `ShowStore`; engine só recebe booleans resolvidos por lançamento |
| `npm run build` verde por tarefa | PASS | PASS | Campos opcionais com default clássico; nenhum tipo obrigacional novo |
| Paridade MCP: `typecheck:mcp` + `build:mcp` quando `src/mcp/` ou `src/show/` mudam | PASS | PASS | Ambos tocados ⇒ par obrigatória; contagem de tools NÃO muda (20) — sem bump de asserções de contagem |
| Retrocompat `.fw` sem reestruturação do codec | PASS | PASS | Flag bit + byte apêndice por registro, lidos só com `hasV12Fields`; matriz legada intocada por construção; writer bump v11→v12 atualiza as 16 asserções `toBe(11)` (grep confirmado) |
| Zero alocações no loop RAF/física | PASS | PASS | Flags booleanas por entry `Rocket` (campos primitivos); sem objeto temporário novo |
| Strings de UI em pt-BR; estilo minimalista/discreto | PASS | PASS | Labels pt-BR no modal de camada/menu/inspetor; ícones SVG discretos com classe de estado vermelho |
| Undo via snapshot estrutural pré-mutação | PASS | PASS | Todos os mutadores novos passam pelo `ShowStore` existente (`captureGestureEdit` + snapshot) — nenhum caminho fora do undo |

Sem violações; Complexity Tracking fica vazio.

## Project Structure

### Documentation (this feature)

```text
specs/023-scoped-rocket-hiding/
├── spec.md              # Especificação clarificada (Q1–Q3 + 4 Q sem número)
├── plan.md              # Este arquivo (/speckit-plan)
├── research.md          # Phase 0 — decisões R1..R8
├── data-model.md        # Phase 1 — entidades e validação
├── quickstart.md        # Phase 1 — guia de validação end-to-end
├── contracts/           # Phase 1
│   ├── fw-format-v12.md      # byte de apresentação por camada/cue
│   ├── mcp-ascent-parity.md  # manage_layer/add_cues/update_cues/inspect_show
│   └── timeline-status-icons.md # FR-013 — ícones interativos do bloco
└── tasks.md             # Phase 2 (/speckit-tasks — NÃO criado por /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── show/
│   ├── ShowTypes.ts          # ShowLayer/ShowCue += hideAscentVisuals?, muteLaunchAudio? (undefined = herdar)
│   ├── AscentCascade.ts      # NOVO: resolver puro cue→camada→projeto + validação tri-state + inversão p/ toggle rápido
│   ├── ShowStore.ts          # mutador de camada (set_ascent) + patch em updateCue + duplicateLayer preserva
│   ├── FwFormat.ts           # FORMAT_VERSION_V12 + flag bits/bytes apêndice camada e cue + decode hasV12Fields
│   ├── ShowClipboard.ts      # 2 campos opcionais nos payloads cues/layer (envelope v1)
│   └── ShowDiagnostics.ts    # inspect reporta brutos + efetivos por camada/cue
├── engine/
│   ├── FireworkEngine.ts     # CueLaunchOptions += presentation; propaga no launch; fireCueDeterministic via callback
│   └── systems/RocketSystem.ts # flags por entry Rocket (sparks/fumaça/flash/onLaunch); gates leem r.* em vez de globais
├── ui/
│   ├── SettingsModal.ts      # openLayer: 2 seletores tri-state (camada)
│   ├── CueContextMenu.ts     # 2 itens tri-state (cue)
│   ├── TimelineView.ts       # ícones de status interativos no bloco (FR-013) + regras de truncamento; inspetor
│   └── SandboxAscentPanel.ts # NOVO: toggles de sessão do Modo Teste (FR-007)
└── main.ts                   # resolve cascata nos 2 caminhos de lançamento; wiring sandbox; ícones→store

tests/unit/
├── ascent-cascade.test.ts    # NOVO: resolver puro + mutadores + undo + duplicação + clipboard
├── fw-format.test.ts         # round-trip v12 + matriz legada verde sem edições + bump de asserções do writer
└── mcp-server-tools.test.ts  # paridade manage_layer/add_cues/update_cues/inspect_show (contagem 20 inalterada)
```

**Structure Decision**: Projeto único existente; nenhum diretório novo fora da estrutura consolidada — lógica pura em `src/show/`, gates de apresentação em `src/engine/systems/`, UI em `src/ui/`, um painel novo (`SandboxAscentPanel.ts`) seguindo o padrão dos painéis sandbox existentes.

## Complexity Tracking

> Preencher SOMENTE se o Constitution Check tiver violações a justificar — nenhuma.