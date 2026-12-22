# Contrato: tool MCP `duplicate_layer` + catálogo sem teto (012)

Superfície MCP local (`src/mcp/`, bundle único `public/mcp/pyrolab-mcp.mjs`). Impacto da 012: **uma tool nova** (FR-022), **um campo a menos no catálogo** (FR-025) e erros `MAX_CUES_EXCEEDED` removidos. Bridge ao vivo e undo do bridge permanecem intocados (FR-021).

## Tool nova: `duplicate_layer` (18ª tool — de 17 para 18 em `createMcpServer.ts`)

Duplica uma camada inteira (camada + faixas + cues) numa **única chamada atômica** (Q3). Reutiliza a operação pura de domínio `ShowStore.duplicateLayer` (R11), a mesma do paste de camada no UI.

### Input

| Parâmetro | Tipo | Obrigatório | Regra |
|---|---|---|---|
| `layerId` | string | sim | id de camada existente na sessão ativa |

### Output (sucesso)

| Campo | Tipo | Descrição |
|---|---|---|
| `layer` | objeto `ShowLayer` | nova camada criada (id regenerado) |
| `name` | string | `<original> cópia`, truncada a `MAX_LAYER_NAME_LEN` (40), com sufixo numérico único em colisão de nome |
| `trackCount` | number | faixas clonadas |
| `cueCount` | number | cues clonados |
| `position` | number | índice da nova camada na ordem canônica (imediatamente após a original) |

Posicionamento: a cópia entra **imediatamente após a camada de origem**; a ordem canônica é a mesma exibida pelas abas do UI e persistida no `.fw` (FR-026).

### Erros estruturados (`McpError`)

| Código | Condição |
|---|---|
| `LAYER_NOT_FOUND` | `layerId` inexistente na sessão |
| sessão inexistente/fechada | mesmo padrão das demais tools de ciclo de vida `.fw` (guard estrito) |

Atomicidade: ou a camada inteira é clonada, ou nada muda (sem faixas/cues órfãos).

## Catálogo: remoção do `maxCues` (FR-025)

`get_pyrolab_catalog()` deixa de expor `limits.maxCues` (`src/show/FireworkCatalog.ts:610` + tipo do espelho). Consumidores devem tolerar a ausência do campo. Demais limites permanecem anunciados (duração, seed, ranges, nomes, camadas/faixas 65535).

## Erros `MAX_CUES_EXCEEDED` removidos

- `ShowSession.ts` (~linhas 1052 e 1225): mensagens de estouro de teto saem do código; lotes gigantes passam a ser aceitos até os limites que permanecem (duração, ranges, nomes, 65535 binário).
- Compositores (`ShowChoreography.ts` ~673/~709) deixam de recusar lote por contagem (a recusa pode ocorrer apenas por violação real de outro limite).

## O que NÃO muda (verificado)

- **Encaixe headless (FR-020)**: `add_cues`/coreografias sem camada/faixa continuam usando a **primeira camada visível** — `findTrackForSkyDrop` já aceita `preferredLayerId` opcional (`ShowStore.ts:917`) e o MCP simplesmente não o passa. A 012 não altera essa callers headless; apenas o UI passa a informar a camada ativa da aba.
- **Ponte ao vivo (FR-021)**: `LiveBridgeServer.ts` e sua pilha de undo inalterados; o payload de sync carrega o projeto serializado, que já inclui a nova ordem de camadas e o view state estendido automaticamente.
- **Guard estrito `.fw`** (`FwFileAccess.ts`): destino obrigatório, `overwrite=false` padrão e gravação atômica inalterados; arquivos v7 passam pelo mesmo pipeline (encode/decode v7).

## Requisitos de teste

- `duplicate_layer`: sucesso com paridade de cues/faixas/configuração da origem; nome em colisão ganha sufixo; posição correta na ordem canônica.
- `duplicate_layer` com id inexistente → `LAYER_NOT_FOUND`, sessão inalterada.
- Catálogo: `limits.maxCues` ausente; demais limites presentes (atualiza asserção atual em `tests/unit/firework-catalog.test.ts:~71`).
- `add_cues` acima de 2000 cues: aceito (sem `MAX_CUES_EXCEEDED`).
- Bundle MCP: `npm run typecheck:mcp` + `npm run build:mcp` verdes; contagem de tools registrada em README-MCP/AGENTS.md atualizada na implementação (17 → 18).