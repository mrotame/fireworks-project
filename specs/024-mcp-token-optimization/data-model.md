# Phase 1 Data Model: Otimização de Tokens e Lotes do Servidor MCP

Todas as entidades são estruturas de retorno/entrada do MCP (JSON serializado nas respostas), sem estado persistente novo. Nada entra em `.fw` ou undo.

## 1. WriteSummary (retorno padrão das escritas — FR-002)

Emitido por `add_cues`, `update_cues`, `remove_cues`, `compose_choreography` quando `responseMode: "summary"` (novo padrão).

| Campo | Tipo | Regras |
|-------|------|--------|
| `ok` | `true` | Sempre presente em sucesso; erros seguem o envelope existente de `McpDomainError` (`isError: true`) |
| `tool` | `string` | Nome da tool que produziu o resumo |
| `affectedCount` | `number` ≥ 0 | Itens afetados (cues criados/atualizados/removidos/compostos) |
| `revision` | `number` | Revision da sessão (como hoje) |
| `context` | `object` | Contexto mínimo: ex. `{layerId}` quando aplicável |
| `warningsTotal` | `number` | Contagem TOTAL de avisos gerados (mesmo truncada a lista) |
| `warnings` | `string[]` ≤ 10 | Deduplicados preservando ordem de ocorrência, primeiros 10 únicos |
| `firstId`, `lastId` | `string?` (opcional) | Primeiro/último ID afetado na ordem da chamada; identificador natural quando a tool não tem cue IDs (ex.: `layerId`). Omitidos quando `affectedCount === 0` |

Validação: `ok: true` é sempre emitido no JSON de sucesso; nunca contém array completo de cues.

## 2. CueUpdateItem (entrada `updates` — FR-005/006)

Par dentro da lista `updates` de `update_cues`.

| Campo | Tipo | Regras |
|-------|------|--------|
| `cueId` | `string` | Deve existir no show; duplicado na mesma lista → recusa atômica com índice + cueId |
| `patch` | `McpUpdateCuePatch` (existente) | Validação idêntica ao patch único atual (type, palette, coords, seed, trajectory…, null = restaura auto) |

Restrições de lista: ≤ 500 itens; mistura com `cueIds`, `filter` ou `patch` → recusa por ambiguidade ANTES de qualquer mutação (FR-007). Semântica: tudo validado → nada aplicado se qualquer item falhar.

## 3. BatchOperation (entrada `operations` — FR-008)

Item da lista ordenada de `batch_execute`.

| Campo | Tipo | Regras |
|-------|------|--------|
| `tool` | `string` ∈ allowlist | Ferramentas de domínio do show + `open_fw_show`, `save_fw_show`, `get_pyrolab_catalog`. Recusadas: `batch_execute` (recursão, qualquer profundidade), `sync_to_browser`, `pull_from_browser`, `control_browser_preview`, `get_live_bridge_status`, nome desconhecido |
| `args` | `object` | Argumentos da tool; validados pelo schema/validador da própria tool no momento da execução |
| `responseMode` | `"summary" \| "full"` (opcional) | Se informado, prevalece sobre o `responseMode` do lote para este passo (clarification) |

Restrições: lista 1..100 itens (vazia → erro); ordem garantida; `stopOnError` padrão `true`.

## 4. BatchResultEnvelope (retorno de `batch_execute` — FR-012)

| Campo | Tipo | Regras |
|-------|------|--------|
| `status` | `"ok" \| "partial" \| "error"` | `ok` = todas concluíram; `partial` = ≥1 concluiu e ≥1 falhou; `error` = nenhuma concluiu (clarification) |
| `completedCount` / `totalCount` | `number` | Ex.: `4/6` |
| `results` | `Array<BatchStepResult>` | Indexado por passo (mesma ordem de `operations`) |

### BatchStepResult

| Campo | Tipo | Regras |
|-------|------|--------|
| `index` | `number` | Posição em `operations` (0-based) |
| `ok` | `boolean` | — |
| `result` | `object` | Presente se ok: resumo compacto do passo (ou formato completo se modo `full` explícito do passo) |
| `error` | `{code, message}` | Presente se falhou: mensagem de erro EXATA da operação que falhou (payload de `McpDomainError`) |

Comportamento: com `stopOnError: true`, ao primeiro erro as etapas anteriores permanecem aplicadas, as posteriores NÃO executam e `results` termina no índice falho; o envelope informa índice + mensagem exata. Com `stopOnError: false`, todas executam e falhas viram passos `ok:false`.

## 5. CompactCueTable (retorno de `inspect_show` modo `"compact"` — FR-013/014/015)

| Campo | Tipo | Regras |
|-------|------|--------|
| `columns` | `string[]` | Ordens canônicas: se `fields` informado, exatamente as colunas pedidas (na ordem pedida); senão a lista padrão de campos de cue |
| `rows` | `any[][]` | Uma linha por cue, alinhandose a `columns`; omitindo chaves repetidas |
| `truncated` / `totalCues` / `limit` | — | Contexto de paginação já presente na inspeção; teto de `limit`: 2500 em `"compact"`, 500 em `"json"` (padrão). Quando `includeCues: false`, `columns`/`rows` são omitidos (mesma presença opcional de `cues`) |

Campos canônicos alinhados às chaves reais de `InspectedCueDetail` (`src/show/ShowDiagnostics.ts`): `id, layerId, trackId, type, colorPalette, customColorHex, seed, startTime, ascentSec, burstTime, afterglowSec, endTime, totalDurationSec, x, y, customAscentSec, customAfterglowSec, launchX, launchAngleDeg, swayIntensity, launchXMode, launchAngleMode, swayMode, explosionScalePct, ascent`. Campo fora da lista → `McpDomainError` citando o campo desconhecido (nada serializado). Em `format: "json"`, `fields` filtra as propriedades de cada cue objeto.

## 6. Parâmetros novos por tool (resumo)

| Tool | Parâmetros novos | Padrões/limites |
|------|------------------|-----------------|
| `add_cues` | `responseMode` | `"summary"`; teto de cues 200 → **500** |
| `update_cues` | `responseMode`, `updates: CueUpdateItem[]` | `"summary"`; ≤ 500 itens; atômico; anti-mistura |
| `remove_cues` | `responseMode` | `"summary"` |
| `compose_choreography` | `responseMode` | `"summary"` |
| `inspect_show` | `format`, `fields` | `format: "json"` padrão; teto compact 2500 |
| `batch_execute` (nova) | `operations`, `stopOnError`, `responseMode` | ≤ 100 ops; `stopOnError: true`; `"summary"` |

## Transições de estado

Nenhuma entidade persistida nova. Efeitos colaterais: mutações dentro do batch seguem a cascata normal `ShowSession` → `bumpRevision` → undo/dirty (uma revisão por chamada de tool executada dentro do batch, sem consolidação).