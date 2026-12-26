# Implementation Plan: Foguetes Invisíveis em Ascensão

**Branch**: `019-invisible-rockets` (a ser cortada de `main` na fase de implementação; artefatos não commitados enquanto a branch `018-fix-cloud-lighting-seams` segue em andamento) | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

Adicionar duas opções independentes e desativadas por padrão nas Configurações do projeto:

1. **Ocultar ascensão dos foguetes (visual)** — quando ativa, nenhum elemento da fase de subida é apresentado em Play Preview, Play Show e Modo Teste: corpo/cabeça do foguete, rastro, fumaça de lançamento, clarão/local de disparo na base (`onSurfaceLaunchFlash`), luz dinâmica da ascensão (slot de foguete subindo no `LightManager`) e, por consequência automática (nenhum spark de subida ⇒ nada para espelhar), o reflexo da subida na água. A simulação permanece intacta: os foguetes continuam existendo, detonam nos mesmos instantes/posições e a reconstrução determinística não é tocada (FR-004/FR-006).
2. **Silenciar áudio de subida/morteiro (acústico)** — quando ativa, `RocketSystem.launch()` não emite `audio.onLaunch` (morteiro/apito); explosões, jato contínuo do `Mine` e sincronia acústica permanecem inalterados (FR-003/Q4).

Persistência via `.fw` v10 (byte de flags de apresentação de subida apêndice após a tabela de Audio Cues; leitura v1–v9 intacta — ambas desativadas por padrão). UI: dois checkboxes no modal `Configurações…` (`src/ui/SettingsModal.ts`), com undo via `ShowStore.updateSettings` (FR-010). Paridade MCP completa em `create_show`/`update_show_settings`/`inspect_show` + ponte ao vivo (que sincroniza o projeto via codec `.fw`, herdando a paridade de graça).

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + GLSL ES 3.00 sem alterações de shader

**Primary Dependencies**: Three.js (WebGL2), Vite 6, Vitest, `@modelcontextprotocol/sdk` (servidor MCP local)

**Storage**: `.fw` v10 (extensão apêndice do contêiner little-endian existente; CRC-32 e sentinela `FWEN` intocados)

**Testing**: Vitest (`PATH="$HOME/.local/node/bin:$PATH" npm test`) + `npm run build` + paridade MCP (`typecheck:mcp` + `build:mcp`) + smoke stdio (`scripts/mcp-stdio-smoke.py`)

**Target Platform**: Navegadores desktop (Chrome/Firefox Linux) WebGL2, 100% client-side; servidor MCP Node.js stdio/HTTP loopback

**Project Type**: Aplicação web 3D interativa (Vite + TypeScript) com servidor MCP local compartilhando a camada pura `src/show/*`

**Performance Goals**: Opções ativadas sem degradação perceptível (SC-005 — na prática reduzem custo de GPU/áudio: menos sparks e menos eventos de áudio); zero alocações no loop de simulação

**Constraints**: Determinismo bit-exato do scrubbing preservado (mesma flag constante durante replay); `Mine` intocado (Q4); retrocompat `.fw` v1–v9 sem edição da matriz legada; strings de UI em pt-BR; estilo minimalista

**Scale/Scope**: 2 campos booleanos em `ShowSettings`, ~6 arquivos tocados (`ShowTypes.ts`, `ShowStore.ts`, `FwFormat.ts`, `FireworkEngine.ts`, `RocketSystem.ts`, `SettingsModal.ts`) + wiring em `src/main.ts` + paridade MCP (`ShowSession.ts`, `createMcpServer.ts`, `ShowDiagnostics.ts`) + testes

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Como `.specify/memory/constitution.md` é template não preenchido, aplicam-se os gates de convenção do repositório (AGENTS.md + skill pyrolab-spec-workflow):

| Gate / Invariante | Pré-Design | Pós-Design | Evidência |
| :--- | :---: | :---: | :--- |
| Lógica pura em `src/show/` com Vitest; engine/UI é fiação | PASS | PASS | Novos campos + patch em `ShowTypes.ts`/`ShowStore.ts`/`FwFormat.ts`; supressão visual/acústica é gate de apresentação na engine (não toca física/coreografia) |
| `npm run build` verde por tarefa | PASS | PASS | Nenhum tipo novo obrigacional; campos opcionais com default clássico |
| Paridade MCP: `typecheck:mcp` + `build:mcp` quando `src/mcp/` ou `src/show/` mudam | PASS | PASS | `ShowSession.ts` e `createMcpServer.ts` são tocados ⇒ par obrigatória; contagem de tools NÃO muda (19) |
| Retrocompat `.fw` sem reestruturação do codec | PASS | PASS | Seção apêndice após Audio Cues, lida apenas por `version >= 10`; matriz legada intocada por construção |
| Zero alocações no loop RAF/física | PASS | PASS | Flags booleanas passadas por launch; nenhum objeto temporário novo |
| Strings de UI em pt-BR; estilo minimalista/discreto | PASS | PASS | Dois checkboxes no modal existente de Configurações do projeto |
| `.fw` backward-compat testada (matriz v1–v9 verde sem edições) | PASS | PASS | Teste novo cobre round-trip v10 + leitura legada; matriz existente permanece inalterada |

## Project Structure

### Documentation (this feature)

```text
specs/019-invisible-rockets/
├── spec.md              # Especificação clarificada (Q1=C, Q2=A, Q3=A, Q4=A)
├── plan.md              # Este arquivo (/speckit-plan)
├── research.md          # Phase 0 — decisões R1..R6
├── data-model.md        # Phase 1 — entidades e validação
├── quickstart.md        # Phase 1 — guia de validação end-to-end
├── contracts/           # Phase 1 — fw-format-v10.md, mcp-settings-parity.md
│   ├── fw-format-v10.md
│   └── mcp-settings-parity.md
└── tasks.md             # Phase 2 (/speckit-tasks — NÃO criado por /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── show/
│   ├── ShowTypes.ts          # ShowSettings += hideAscentVisuals?: boolean; muteLaunchAudio?: boolean
│   ├── ShowStore.ts          # updateSettings: 2 campos no patch + snapshot/clonagem
│   ├── FwFormat.ts           # FORMAT_VERSION_V10 + seção apêndice (uint8 flags) + decode gated
│   └── ShowDiagnostics.ts    # inspect_show reporta estados efetivos das 2 opções
├── engine/
│   ├── FireworkEngine.ts     # setter setAscentPresentation({hideVisuals, muteAudio}); propaga nas chamadas de launch
│   └── systems/RocketSystem.ts # gates de apresentação: sparks/rastro/fumaça, onSurfaceLaunchFlash, audio.onLaunch
├── ui/
│   ├── SettingsModal.ts      # 2 checkboxes + callbacks pt-BR
│   └── main wiring (src/main.ts) # aplica settings→engine em troca de modo/settings; toast/undo já via store
├── mcp/
│   ├── ShowSession.ts        # validação do patch de settings (2 booleans)
│   └── createMcpServer.ts    # zod schemas de create_show/update_show_settings; inspect_show efetivos
└── audio/FireworkAudio.ts    # SEM ALTERAÇÃO (gate é na engine: não chamar onLaunch)

tests/unit/
├── fw-format.test.ts         # round-trip v10 + matriz legada v1–v9 intacta
├── show-store.test.ts        # updateSettings com os 2 campos
├── mcp-server-tools.test.ts  # paridade create/update/inspect
└── (novo) ascent-presentation.test.ts # gates puros de launch (Mine intocado, RNG/explosão inalterados)
```

**Structure Decision**: Estrutura single-project existente; nenhuma mudança de layout. A supressão visual é implementada como gates na engine (`RocketSystem`) — nunca como remoção de foguetes da simulação — preservando FR-004/FR-006 por construção.

## Complexity Tracking

> Vazio — Constitution Check sem violações.