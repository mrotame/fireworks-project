# Implementation Plan: Otimização de Tokens e Lotes do Servidor MCP

**Branch**: `024-mcp-token-optimization` (a ser cortada de `main` na fase de implementação) | **Date**: 2026-12-27 | **Spec**: [spec.md](./spec.md)

## Summary

Reduzir drasticamente o consumo de tokens e o número de requisições dos clientes MCP do PyroLab sem quebrar contratos existentes: (1) resumo compacto (`responseMode: "summary"`, novo padrão) nas 4 tools de escrita com formato atual preservado em `"full"`; (2) nova tool `batch_execute` que encadeia até 100 operações de domínio/arquivo/catálogo em uma requisição; (3) modo `updates` heterogêneo e atômico em `update_cues` (até 500 pares `{cueId, patch}`); (4) leitura tabular compacta em `inspect_show` (`format: "compact"` + projeção `fields`, limite até 2500 cues). A abordagem técnica é concentrar toda serialização/resumo em funções puras testáveis (Vitest), dispatcher interno único de ferramentas reutilizado pelo `batch_execute`, e manter a camada pura `src/show/` intocada além do necessário.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) via `tsconfig.mcp.json` (Node/ESM); Node.js LTS v26 em `~/.local/node/bin`

**Primary Dependencies**: `@modelcontextprotocol/sdk` (registro de tools via `server.registerTool` + zod), `zod`; camada pura compartilhada `src/show/*` (`ShowDiagnostics.inspectShow`, `ShowChoreography`, `ShowStore`)

**Storage**: N/A — estado in-memory na `ShowSession`; arquivos `.fw`/`.fwc` via `FwFileAccess` (não tocado por esta feature)

**Testing**: Vitest (`tests/unit/mcp-server-tools.test.ts`, `mcp-standalone.test.ts`, `live-bridge.test.ts`); verificação obrigatória `npm test` + `npm run build` + `npm run typecheck:mcp && npm run build:mcp` (bundle único `dist-mcp/index.mjs` servido em `public/mcp/pyrolab-mcp.mjs`)

**Target Platform**: Servidor MCP local (stdio padrão + `--http` 127.0.0.1); bundle single-file sem DOM

**Project Type**: MCP server (ferramentas expostas a agentes de IA) dentro de app web 100% client-side — impacto restrito a `src/mcp/`, ajuste mínimo de `maxLimit` em `src/show/ShowDiagnostics.ts` e raiz do repositório (`pyrolab_mcp_spec.md`)

**Performance Goals**: SC-001 ≥70% menos caracteres em escritas com summary; SC-002 ≥60% menos payload em leitura compacta de 1000+ cues; requisições reduzidas em ordem de grandeza via `batch_execute` e `updates`

**Constraints**: Retrocompatibilidade total exceto a mudança documentada do padrão `responseMode` → `"summary"` nas escritas (FR-016); `add_cues` 200→500; limites 500 updates / 100 operações / 2500 cue-limit compacto; atomicidade em `updates`; `batch_execute` bloqueia recurse e ferramentas de ponte (`sync_to_browser`, `pull_from_browser`, `control_browser_preview`, `get_live_bridge_status`)

**Scale/Scope**: Show típico 500–2500 cues; contagem de tools 20 → 21; zero mudanças em UI web, `.fw` ou áudio

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

O arquivo `.specify/memory/constitution.md` está no template placeholder não preenchido (nenhum princípio real ratificado). Gates avaliados contra as convenções efetivas do projeto (`AGENTS.md` + histórico de features):

| Gate | Status | Nota |
|------|--------|------|
| TypeScript estrito, zero erros no build | ✅ Pass | Nenhuma alteração de tipos quebrados; mudanças isoladas em `src/mcp/` e `maxLimit` opcional em `src/show/ShowDiagnostics.ts` |
| Camada pura `src/show/` testável (Vitest) | ✅ Pass | Novos summarizers/projeção em módulos puros sem DOM; testes unitários obrigatórios (FR-018) |
| Zero assets externos / bundle single-file MCP | ✅ Pass | Sem novas dependências; `npm run build:mcp` regenera `public/mcp/pyrolab-mcp.mjs` |
| Paridade da ponte local 127.0.0.1 preservada | ✅ Pass | `batch_execute` bloqueia ferramentas de ponte; demais tools mantêm contrato |
| Documentação pública sincronizada (`pyrolab_mcp_spec.md`) | ✅ Pass | FR-017 exige atualização do contrato público na mesma feature |

Nenhuma violação → sem entradas em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/024-mcp-token-optimization/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   ├── mcp-write-response-modes.md
│   ├── mcp-batch-execute.md
│   └── mcp-inspect-compact.md
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
src/show/
└── ShowDiagnostics.ts   # Ajuste mínimo: opção `maxLimit` (padrão 500, 2500 em compact) em `inspectShow`

src/mcp/
├── createMcpServer.ts   # Refator: extração de invocadores puros por tool + registro
│                        # batch_execute; responseMode nas 4 escritas; updates em update_cues;
│                        # format/fields em inspect_show; limites atualizados
├── ShowSession.ts       # addCues (limite 500), updateCues (modo updates atômico)
├── ToolSummarizers.ts   # NOVO — funções puras full→summary, compact table, batch result
├── FwFileAccess.ts      # Intocado (invocado via batch)
└── McpError.ts          # Intocado

pyrolab_mcp_spec.md      # Contrato público sincronizado (21 tools, novos parâmetros/limites)

tests/unit/
├── mcp-server-tools.test.ts       # Extensões: summary/full, limites, updates, batch, compact
├── tool-summarizers.test.ts       # NOVO — summarizers puros (summary, tabela compacta, dedup avisos)
└── mcp-standalone.test.ts         # Ajuste de contagem de tools 20 → 21 e smoke do batch
```

**Structure Decision**: Estrutura única existente (monorepo do app web + `src/mcp/`); nenhuma pasta nova fora do padrão. Um módulo novo (`ToolSummarizers.ts`) para toda lógica de serialização — mantém `ShowSession` focado em domínio e `createMcpServer` fino, e dá reuso direto a `batch_execute`, à ponte e aos testes.

## Complexity Tracking

> Sem violações de gate — seção não aplicável.