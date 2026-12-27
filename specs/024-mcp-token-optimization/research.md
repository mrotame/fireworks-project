# Phase 0 Research: Otimização de Tokens e Lotes do Servidor MCP

Todas as decisões abaixo foram tiradas do código real do repositório (nenhum NEEDS CLARIFICATION pendente da spec — as 5 clarifications da sessão 2026-12-27 já estão resolvidas na spec).

## R1 — Onde fica a lógica de summary?

- **Decision**: Módulo novo puro `src/mcp/ToolSummarizers.ts` com funções determinísticas (`summarizeWriteResult(tool, result)`, `compactCueTable(cues, fields)`, `batchResultEnvelope(...)`) sem DOM/Three/zod.
- **Rationale**: `ShowSession` hoje retorna objetos ricos (`{revision, createdCount, cues: AddedCueSummary[], warnings}` etc.); resumir é serialização de apresentação, não domínio. Manter em módulo puro dá teste unitário trivial (Vitest) e reuso em `batch_execute`, ponte local e tools — sem tocar `src/show/`.
- **Alternatives considered**: (a) resumir dentro de `ShowSession` — acopla apresentação ao domínio e quebra a assinatura existente das chamadas diretas dos testes; (b) resumir inline no handler de cada tool — duplicação em 4 tools + batch.

## R2 — Como o `batch_execute` invoca outras tools?

- **Decision**: Refatorar `createMcpServer.ts` extraindo, por tool, um invocador puro `async (args) => data` (hoje os corpos anônimos dos `registerTool`). Os registradores passam a envolver esse invocador com try/catch + `formatMcpJsonResult/formatMcpErrorResult`. `batch_execute` chama os mesmos invocadores.
- **Rationale**: É a única forma de reutilizar validação zod/domínio existente sem duplicar lógica; o dispatcher também resolve o bloqueio de recursão e das 4 ferramentas de ponte (que não têm invocador de domínio — ficam fora do mapa).
- **Alternatives considered**: reimplementar dispatch por nome com switch — divergiria dos schemas e seria frágil; chamar via transporte MCP in-process — overhead e acoplamento.

## R3 — Lista permitida de tools no batch (FR-010)

- **Decision**: Mapa estático `BATCHABLE_TOOLS` em `createMcpServer.ts` (ou em `ToolSummarizers.ts`) contendo as 16 demais tools (20 registradas − 4 de ponte: 13 de domínio + `open_fw_show`, `save_fw_show`, `get_pyrolab_catalog`); `batch_execute`, `sync_to_browser`, `pull_from_browser`, `control_browser_preview`, `get_live_bridge_status` recusadas na validação (erro `INVALID_INPUT` antes de qualquer mutação). Notar: `get_live_bridge_status` é ferramenta da ponte — confirmada a exclusão pela clarification.
- **Rationale**: Allowlist explícita > blocklist (nova tool futura não entra por acidente no batch).
- **Alternatives considered**: Blocklist — arriscado; validação só na borda do SDK — não dá o erro com índice do passo.

## R4 — Semântica atômica de `update_cues(updates)` (FR-006)

- **Decision**: Fazer duas fases dentro de `ShowSession.updateCues`: fase 1 resolve e valida TODOS os pares (cueId existe? patch válido pelos validators existentes? cueId duplicado na lista?) acumulando erros com índice; qualquer falha → zero mutação + `McpDomainError` citando índice e cueId. Fase 2 aplica os patches reaproveitando o caminho de patch atual. Recusar mistura `updates` com `cueIds|filter|patch` antes de tudo (FR-007). Limite: 500 itens.
- **Rationale**: `addCues` já usa "pre-validate all before mutating state" — mesmo padrão, extensão natural.
- **Alternatives considered**: validação durante mutação com rollback — mais complexa e propensa a vazamento de estado em store com undo/revision.

## R5 — Limite `limit` do `inspect_show` por formato (FR-015)

- **Decision**: No handler, se `format === "compact"` o teto do zod/domínio sobe para 2500 (via `maxLimit` opcional em `inspectShow` de `src/show/ShowDiagnostics.ts`, mantendo 500 como padrão); `"json"` (padrão) mantém 500. O teto padrão sem `format` é 500 (retrocompat).
- **Rationale**: Clarification explícita da spec; a implementação atual (`limit` máx 500, linha ~1381 de createMcpServer.ts) apenas ganha ramificação.

## R6 — `fields` nos dois formatos + tabela compacta

- **Decision**: Validação única de nomes de campo contra a lista canônica de chaves reais de `InspectedCueDetail` (`src/show/ShowDiagnostics.ts`): `id, layerId, trackId, type, colorPalette, customColorHex, seed, startTime, ascentSec, burstTime, afterglowSec, endTime, totalDurationSec, x, y, customAscentSec, customAfterglowSec, launchX, launchAngleDeg, swayIntensity, launchXMode, launchAngleMode, swayMode, explosionScalePct, ascent`. Campo desconhecido → `McpDomainError` listando o campo. Em `"compact"`: `{columns: string[], rows: any[][]}`; em `"json"`: cada cue vira objeto só com as propriedades pedidas (assumption da spec).
- **Rationale**: Clarification + Assumptions da spec; coluna canônica fixa preserva ordem determinística (relevante p/ SC-002 e testes).

## R7 — Mudança de padrão `responseMode` nas escritas (FR-016)

- **Decision**: Padrão `"summary"` nas 4 tools (`add_cues`, `update_cues`, `remove_cues`, `compose_choreography`). `"full"` retorna integralmente o payload atual. `batch_execute.responseMode` age como padrão dos passos; modo explícito no passo prevalece (clarification).
- **Rationale**: Exigência direta da spec; única quebra intencional, documentada em `pyrolab_mcp_spec.md`.

## R8 — Avisos deduplicados (≤10) + IDs de referência

- **Decision**: Dedup preservando ordem de ocorrência, truncar em 10 únicos mantendo `warningsTotal` com a contagem completa; `firstId`/`lastId` = primeiro/último ID afetado na ordem da chamada; tools sem IDs de cue usam seu identificador natural (`layerId` p/ manage_layer etc.).
- **Rationale**: Edge case explícito da spec (contagem total permanece informada).

## R9 — Leitura dentro do batch

- **Decision**: Ferramentas de leitura em batch retornam summary compacto quando existe versão compacta (`inspect_show` → tabela compacta; `diagnose_show` → resumo se disponível), senão o formato atual íntegro (assumption da spec).
- **Rationale**: Evita trabalho extra de serialização dupla sem perder informação.

## R10 — Contagem de tools e testes

- **Decision**: 20 → 21 tools; ajustar asserções repo-wide (5 `toHaveLength(20)` + 1 `toBe(20)` em `tests/unit/mcp-server-tools.test.ts`, 2 `toBe(20)` em `tests/unit/mcp-standalone.test.ts`, e 2 títulos `(20 tools)`) e criar `tests/unit/tool-summarizers.test.ts`. Suíte existente de retrocompatibilidade roda sem mudanças de contrato.
- **Rationale**: Assumption da spec ("consequência mecânica registrada em FR-017/FR-018").