# Contract: tool MCP `get_heatmap` (feature 020)

## Registro

- Tool nova no `src/mcp/createMcpServer.ts` — contagem de tools **19 → 20** (atualizar as 3 asserções `toHaveLength(19)` — linhas ~1286, ~1353, ~2042 — e o título com "(19 tools)" em `tests/unit/mcp-server-tools.test.ts`, no mesmo lote; smoke `scripts/mcp-stdio-smoke.py --expect-tools 20`).
- Handler em `ShowSession` sobre o store da sessão ativa; chama a MESMA função pura `computeBurstHeatmap` de `src/show/BurstHeatmap.ts` usada pelo app web (SC-002 — paridade bit a bit por construção).

## Schema de entrada (zod)

```ts
{
  view?: 'front' | 'top',            // default 'front' (R6/data-model)
  includeHiddenLayers?: boolean,     // default false (Q3) — booleano estrito, sem null
  cueIds?: string[],                 // restrição explícita; ids inexistentes ⇒ erro acionável
  timeRangeSec?: { start: number; end: number }  // filtra pela DETONAÇÃO (R2); start <= end
}
```

Validações e erros (padrão `McpDomainError` com `hint`):

- `view`/`includeHiddenLayers` não booleanos/enums ⇒ recusa citando valores aceitos.
- `cueIds` vazio ou contendo ids inexistentes ⇒ erro listando os inválidos.
- `timeRangeSec.start > end`, NaN/Infinity ⇒ erro acionável.
- Sem sessão ativa de show ⇒ erro padrão de sessão das demais tools.

## Retorno (sucesso)

```ts
{
  view: 'front' | 'top',
  grid: { width: 96, height: 54 },
  cells: Array<[x: number, y: number, heat: number]>, // SOMENTE heat > 0; ordenado por (y, x)
  maxHeat: number,                                     // 0 ⇒ show sem fogos no escopo
  normMax: number,                                     // max(maxHeat, 4 * HEATMAP_SINGLE_CUE_PEAK) (Q6)
  cueCount: number                                     // cues que contribuíram
}
```

Esparsa por decisão R5 (payload enxuto em stdio). Células com `heat === 0` não são retornadas.

## Semânticas de escopo

1. `cueIds` presente ⇒ escopo = esses cues (ignora visibilidade de camada — seleção explícita, FR-006/US2#3); `timeRangeSec` pode combinar.
2. Sem `cueIds` ⇒ global: camadas `kind === 'audio'` sempre excluídas (FR-010); camadas ocultas incluídas somente se `includeHiddenLayers === true` (Q3).
3. Filtro temporal usa `detonationSec = startSec + estimateAscentDuration(type, y)` (`mine` ⇒ subida 0).

## Paridade com o app web

- Web: `HeatmapOverlay.ts` → `computeBurstHeatmap(project, scope)`; MCP: `ShowSession` → mesmo import. Teste de paridade dedicado em `burst-heatmap.test.ts`: mesmo projeto+escopo calculado pelos dois caminhos ⇒ arrays idênticos.
- A ponte ao vivo (SSE 127.0.0.1) NÃO ganha endpoint novo: o heatmap é derivado do projeto, que já sincroniza via codec `.fw` (herança — mesmo padrão de R6 da feature 019).

## Catálogo

Sem alteração em `get_pyrolab_catalog` (limites de grid são constantes internas, não opções de autoria). Se a implementação julgar necessário expor `heatmapGrid`, fazer no mesmo lote das asserções de contagem.