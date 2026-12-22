# Data Model: Clipboard JSON entre janelas + abas de camadas (012)

Fase 1 do `/speckit-plan`. Entidades, campos, validações e transições de estado. Campos existentes que não mudam (`ShowCue`, `ShowTrack`, `ShowSettings`, `ShowLayer`) são referenciados por contrato em vez de duplicados — ver `src/show/ShowTypes.ts`.

## 1. TimelineViewState (MODIFICADO)

`src/show/ShowTypes.ts:81-87`

| Campo | Tipo | Mudança | Validação |
|---|---|---|---|
| `playheadSec` | number | inalterado | clamp à duração do show |
| `zoomPxPerSec` | number | inalterado | `SHOW_LIMITS.MIN/MAX_ZOOM_PX_PER_SEC` (16–240) |
| `snapEnabled` | boolean | inalterado | — |
| `timelineHeightPx` | number | inalterado | 176–900 |
| ~~`selectedCueId: string \| null`~~ | — | **REMOVIDO** (substituído por `selectedCueIds`) | — |
| `selectedCueIds` | `string[]` | **NOVO** (R4) | ids existentes ou descartados na renderização; ordem estável; último elemento = seleção primária; vazio = sem seleção |
| `activeLayerId` | `string \| undefined` (opcional) | **NOVO** (R7) | id de camada existente; `undefined`/desconhecido → fallback para a primeira camada da ordem canônica (edge case da spec); **não** entra no undo (R2) |

**Invariantes**:
- `activeLayerId` sobrevive à reordenação (FR-026) porque referencia por id, não por índice.
- Seleção persiste entre trocas de aba; cues selecionados de camada não ativa não renderizam blocos — apenas o indicador do inspetor os denuncia (FR-017/R12).

## 2. Ordem canônica de camadas (MODIFICADO — FR-026)

`ShowProject.layers: ShowLayer[]` passa a ter **duplo papel**: ordem de dados e ordem visual das abas (não há mais estrutura separada de "ordem").

- Operação nova `ShowStore.moveLayer(layerId: string, toIndex: number): boolean` — valida existência e bounds; reordena o array; emite mudança estrutural (captura de undo única por drop).
- `addLayer` continua acrescentando ao fim (a UI de abas torna a nova camada ativa após criar).
- Decodificação `.fw`: a ordem gravada é a ordem canônica (nenhum campo novo de ordem — R8).

## 3. UndoHistoryEntry (NOVO — R1/R2)

`src/show/UndoHistory.ts` (módulo puro novo)

| Campo | Tipo | Descrição |
|---|---|---|
| `title`, `durationSec`, `settings`, `layers`, `tracks`, `cues` | clones estruturais (`structuredClone`) | snapshot **apenas estrutural** — view state fica de fora (FR-009) |
| `bytes` | number | estimativa de custo (`JSON.stringify(...).length × 2`) para evicção |

**Política**:
- Piso: nunca evictar abaixo de **50** entradas; orçamento alvo: ~256 MB — evicção das mais antigas só acima do piso (FR-008).
- Captura: uma entrada por ação de UI; drag colapsa em entrada única (pointerdown→primeiro movimento captura; pointerup commits).
- Restore: aplica estrutura do snapshot preservando a view **atual**; seleção restaurada por id somente se os ids existirem; `dirty` passa a `true` se o estado restaurado difere do salvo.
- Reset: `loadProject` (abrir arquivo) e `resetNew` (novo show) limpam o histórico.

## 4. ShowClipboardEnvelope v1 (NOVO — R3/R6/R11)

Contrato completo em `contracts/clipboard-envelope-v1.md`. Resumo dos campos:

| Campo | Tipo | Regra |
|---|---|---|
| `app` | `"pyrolab"` literal | obrigatório; mismatch → rejeição |
| `format` | `"cues" \| "layer"` | obrigatório |
| `version` | number (inteiro) | `1` aceito; `> 1` → rejeição com toast ("payload de versão futura") |
| `cues[]` (format=cues) | payload de cues | campos por cue = subconjunto de `ShowCue` **sem** `id`/`trackId`; `startTime ≥ 0`; ranges de `SHOW_LIMITS` (seed, x/y, ascent/afterglow, launchX/angle/sway); `customColorHex` obrigatório quando `colorPalette === 'custom'` |
| `layer` (format=layer) | `{ name, visible, launchDepthCm?, tracks[], cues[] }` | `name` ≤ `MAX_LAYER_NAME_LEN`; `tracks[]` com `ref` local (string) + `name`; cues com `trackRef` apontando para um `ref` declarado; clone fiel de tempos absolutos (Q2) |

**Regras de validação**: payload inválido (JSON quebrado, campos faltantes, ranges violados, `trackRef` órfão) → rejeição **atômica** (nenhuma mutação parcial) + toast claro. Campos desconhecidos extras são ignorados (tolerância a evolução). Na colagem, ids de camada/faixa/cue são **sempre regenerados**.

## 5. Operações novas no ShowStore (MODIFICADO)

| Operação | Assinatura (destino) | Semântica |
|---|---|---|
| `moveLayer` | `(layerId, toIndex) → boolean` | reordenação canônica (FR-026) |
| `duplicateLayer` | `(layerId) → ShowLayer \| null` | clone completo imediato após a original; nome `<original> cópia` + sufixo único (R11); compartilhada por paste UI (FR-019) e MCP (FR-022) |
| `pasteCuesEnvelope` | `(envelope, anchorSec?) → paste result` ou equivalente | deserializa via `ShowClipboard`, aloca faixas na camada alvo (`preferredLayerId`), aplica âncora (R6); reutiliza `findTrackForSkyDrop`/`ensureDurationFits` |
| `removeCues` | `(ids: string[]) → number` | exclusão em lote (FR-023); 0..N removidos |
| `duplicateCues` | `(ids: string[]) → ShowCue[]` | duplicação em lote via `duplicateCue` por cue (FR-023) |
| `moveCues` | `(ids: string[], deltaSec: number) → boolean` | movimento rígido sequencial (R5); uma entrada de undo |

**Guard removido**: `ShowStore.addCue` deixa de rejeitar quando `cues.length >= SHOW_LIMITS.MAX_CUES` (`ShowStore.ts:~1052`); a constante sai de `SHOW_LIMITS` (`ShowTypes.ts:170`) — FR-025.

## 6. Limites — tabela de mudanças (FR-025)

| Limite | Antes | Depois |
|---|---|---|
| `MAX_CUES` | 2000 (`ShowTypes.ts:170`, 16 pontos de uso em 6 arquivos src + catálogo MCP) | **REMOVIDO** (constante, guards, asserts `.fw`, erros MCP, `maxCues` do catálogo) |
| Camadas/faixas (binário) | 65535 (`uint16`) | mantido |
| Duração do show | 5–3600 s | mantido |
| Seed | `MIN_SEED..MAX_SEED` | mantido |
| Coordenadas/launch | ranges normalizados | mantidos |
| Nomes | título 120, camada/faixa 40 | mantidos |
| Corpo HTTP ponte local | 2 MB | mantido (degradação anunciada em sync de shows gigantes; arquivo não é limitado) |

## 7. Transições de estado relevantes

**Seleção**: `{vazio} → clique` = `{[cue]}`; `+Shift+clique` = adiciona/remove do conjunto; `marquee` = substitui pelo interseccionado (acrescenta se Shift segurado durante o arraste); `clique em vazio` = limpa; `troca de aba` = persiste (inspetor indica a camada dona); `undo` = restaura por id se válidos; `cue removido` = filtrado da lista na próxima renderização.

**Camada ativa**: `undefined → primeira camada` (fallback); `troca de aba → moveLayer não afeta (id)`; `camada ativa removida → fallback primeira camada`; `criar camada via "+" ou paste → vira ativa`; `abrir .fw v<7 → fallback primeira camada`; `undo não altera aba ativa` (view fora do histórico).

**Undo**: `mutação de UI → capture (pré-mutação) → push → evicção se acima de piso+orçamento`; `drag único → uma captura`; `Ctrl+Z → pop → restore estrutural + view atual preservada`; `abrir/novo show → history.clear()`.