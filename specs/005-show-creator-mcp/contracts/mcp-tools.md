# Contract: PyroLab MCP Tools, Resources & Prompts

**Feature**: `005-show-creator-mcp` | **Protocol**: Model Context Protocol (MCP) sobre `stdio` (padrão) ou Streamable HTTP local (`--http` em `127.0.0.1`) | **Date**: 2026-12-20

Este documento especifica a superfície completa exposta pelo servidor MCP do PyroLab (`pyrolab-mcp`). Todas as ferramentas retornam respostas estruturadas em JSON (no bloco `text` padrão MCP) e erros acionáveis (`isError: true`) contendo `code`, `message` e `hint` quando uma validação falhar.

---

## 1. MCP Resources (Leitura)

| URI | MIME Type | Descrição |
| --- | --------- | --------- |
| `pyrolab://catalog` | `application/json` | Catálogo completo dos 17 fogos, 9 paletas químicas, tempos padrão de subida/apagamento, guia de coordenadas do céu, limites de domínio e dicas de composição coreográfica. |
| `pyrolab://show/current` | `application/json` | Resumo atualizado do rascunho de show atualmente ativo na sessão MCP (`ShowInspectionSummary`). |

---

## 2. MCP Prompts (Workflows Guiados)

| Nome | Argumentos | Finalidade |
| ---- | ---------- | ---------- |
| `create_custom_fireworks_show` | `theme: string`, `durationSec?: number`, `colors?: string`, `mood?: string` | Guia a IA no fluxo recomendado: consultar catálogo → estruturar camadas temáticas → compor atos com `compose_choreography` e `add_cues` → rodar `diagnose_show` → corrigir alertas desejados → sincronizar ao vivo (se conectado) ou perguntar ao usuário onde salvar o `.fw`. |

---

## 3. MCP Tools

### Grupo A — Referência & Catálogo

#### 1. `get_pyrolab_catalog`
- **Descrição**: Retorna todos os 17 tipos de fogos, 9 paletas químicas, perfis de tempo padrão (subida e pós-explosão), sistema de coordenadas do céu (`x: 0.04..0.96`, `y: 0.06..0.82`), limites do PyroLab e recomendações coreográficas.
- **Input**: `{}` (nenhum obrigatório)
- **Output**: `PyroLabCatalog`

---

### Grupo B — Ciclo de Vida do Show e Arquivos `.fw`

#### 2. `create_show`
- **Descrição**: Inicia um novo show em branco no rascunho ativo da sessão MCP.
- **Input**:
  - `title?: string` (`1..120` chars, default `"Novo Show"`)
  - `durationSec?: number` (`5..3600`, default `30`)
  - `settings?: { waterEnabled?: boolean; loopShow?: boolean; muted?: boolean }`
  - `initialLayers?: string[]` (opcional: nomes das camadas iniciais; cada camada nasce com 1 faixa `"Faixa 1"`; se omitido, cria `"Camada 1"` com `"Faixa 1"`)
- **Output**: `{ revision, show: ShowInspectionSummary }`

#### 3. `open_fw_show`
- **Descrição**: Lê um arquivo `.fw` (v1 ou v2) existente no disco, valida extensão `.fw` e integridade binária (magic, CRC-32, sentinela), carrega no rascunho ativo preservando 100% do estado autoral e retorna o resumo completo.
- **Input**:
  - `filePath: string` (obrigatório; deve terminar em `.fw`)
- **Erros**:
  - `INVALID_EXTENSION`: caminho não termina em `.fw`
  - `FILE_NOT_FOUND` / `PATH_IS_DIRECTORY`
  - `INVALID_FW_FILE`: erro de integridade ou versão não suportada (propagando código e mensagem amigável de `FwFileError`)
- **Output**: `{ revision, filePath, show: ShowInspectionSummary }`

#### 4. `save_fw_show`
- **Descrição**: Salva o rascunho ativo em um arquivo nativo `.fw` v2. **Regra obrigatória na descrição da tool**: *Sempre pergunte ao usuário em qual pasta/nome salvar antes de chamar esta ferramenta, caso o usuário ainda não tenha informado explicitamente o destino.*
- **Input**:
  - `filePath: string` (obrigatório; deve terminar em `.fw`, sem valor padrão)
  - `overwrite?: boolean` (default `false`; se `false` e o arquivo já existir, recusa sem modificar o disco)
- **Erros**:
  - `INVALID_EXTENSION`: caminho não termina em `.fw`
  - `FILE_ALREADY_EXISTS`: arquivo já existe e `overwrite !== true` (instrui a IA a confirmar com o usuário ou escolher outro nome)
  - `WRITE_FAILED`: falha de permissão ou diretório pai inválido
- **Output**: `{ filePath, bytesWritten, revision, title, cueCount, durationSec }`

#### 5. `update_show_settings`
- **Descrição**: Atualiza metadados globais e configurações de apresentação do show ativo.
- **Input**:
  - `title?: string` (`1..120` chars)
  - `durationSec?: number` (`5..3600`)
  - `waterEnabled?: boolean`
  - `loopShow?: boolean`
  - `muted?: boolean`
- **Output**: `{ revision, title, durationSec, settings }`

---

### Grupo C — Hierarquia Camada → Faixa

#### 6. `manage_layer`
- **Descrição**: Gerencia camadas do show ativo mantendo sempre no mínimo 1 camada.
- **Input** (discriminado por `action`):
  - `action: 'create'` — `name?: string`, `visible?: boolean`, `collapsed?: boolean`
  - `action: 'rename'` — `layerId: string`, `name: string`
  - `action: 'set_visibility'` — `layerId: string`, `visible: boolean`
  - `action: 'set_collapsed'` — `layerId: string`, `collapsed: boolean`
  - `action: 'remove'` — `layerId: string`, `force?: boolean` (exige `force: true` se contiver fogos; rejeita se for a última camada)
- **Output**: `{ revision, layer?, layers }`

#### 7. `manage_track`
- **Descrição**: Gerencia faixas dentro de uma camada mantendo sempre no mínimo 1 faixa por camada.
- **Input** (discriminado por `action`):
  - `action: 'create'` — `layerId: string`, `name?: string`
  - `action: 'rename'` — `trackId: string`, `name: string`
  - `action: 'remove'` — `trackId: string`, `force?: boolean` (exige `force: true` se contiver fogos; rejeita se for a única faixa da camada)
- **Output**: `{ revision, track?, layerId }`

---

### Grupo D — Autoria Granular de Fogos (Unitária e em Lote)

#### 8. `add_cues`
- **Descrição**: Adiciona um ou mais fogos (1..200 por chamada) alocando automaticamente faixas livres sem sobreposição dentro da camada alvo (criando faixas adicionais na mesma camada quando necessário).
- **Input**:
  - `layerId?: string` (opcional; prioridade se informado)
  - `layerName?: string` (opcional; busca por nome ou cria nova camada se `createLayerIfMissing: true`)
  - `createLayerIfMissing?: boolean` (default `true` quando `layerName` é informado)
  - `cues: Array<{`
    - `type: FireworkTypeId` (um dos 17)
    - `colorPalette?: ColorPaletteId` (default `'authentic'`)
    - `startTime?: number` (`0..3600` — obrigatório se `burstTime` não for informado)
    - `burstTime?: number` (`0..3600` — alternativa conveniente: calcula `startTime = max(0, burstTime - ascentSec)` para sincronizar o pico da explosão!)
    - `x?: number` (`0.04..0.96`)
    - `y?: number` (`0.06..0.82`)
    - `customAscentSec?: number` (`0.25..29.65` para foguetes; erro explícito se `> 0` para `'mine'`)
    - `customAfterglowSec?: number` (`0.35..30.0`)
    - `trackId?: string` (preferência opcional de faixa; se ocupada, aloca outra livre na mesma camada)
  - `}>`
- **Validações**:
  - Limite total de `2000` fogos no show (`MAX_CUES_EXCEEDED`).
  - Soma `ascentSec + afterglowSec` dentro de `[0.6, 30.0]`s.
  - `mine` com `customAscentSec > 0` retorna erro claro `MINE_HAS_NO_ASCENT`.
  - Coordenadas fora de `[0.04, 0.96]` / `[0.06, 0.82]` retornam erro claro `COORDINATE_OUT_OF_RANGE`.
- **Output**: `{ revision, layerId, createdCount, cues: Array<{ id, trackId, type, colorPalette, startTime, burstTime, endTime, x, y }> }`

#### 9. `update_cues`
- **Descrição**: Atualiza atributos de fogos específicos por ID ou em lote por filtro (camada e/ou janela temporal).
- **Input**:
  - `cueIds?: string[]` OU `filter?: { layerId?: string; fromSec?: number; toSec?: number; type?: FireworkTypeId }`
  - `patch: {`
    - `type?: FireworkTypeId`
    - `colorPalette?: ColorPaletteId`
    - `startTime?: number` (ou `burstTime?: number` para alinhar o pico de explosão, ou `shiftTimeSec?: number` para deslocar um grupo inteiro no tempo!)
    - `x?: number`, `y?: number`
    - `customAscentSec?: number | null` (`null` restaura padrão)
    - `customAfterglowSec?: number | null` (`null` restaura padrão)
    - `targetLayerId?: string` (move mantendo exclusividade de faixa na camada destino)
  - `}`
- **Output**: `{ revision, updatedCount, updatedCueIds }`

#### 10. `remove_cues`
- **Descrição**: Remove fogos por lista de IDs ou por filtro (camada / janela temporal).
- **Input**:
  - `cueIds?: string[]` OU `filter?: { layerId?: string; fromSec?: number; toSec?: number; type?: FireworkTypeId }`
- **Output**: `{ revision, removedCount, remainingCueCount }`

---

### Grupo E — Compositores Coreográficos de Alto Nível

#### 11. `compose_choreography`
- **Descrição**: Gera e insere na camada especificada (criando-a automaticamente se `layerName` não existir) um padrão coreográfico completo com coordenadas seguras, tempos coordenados e faixas sem sobreposição.
- **Input**:
  - `layerId?: string`
  - `layerName?: string` (default nome descritivo do padrão, ex.: `"Abertura em Leque"`)
  - `pattern`: `'salvo' | 'fan' | 'wave' | 'symmetric_pair' | 'rhythm' | 'finale'`
  - Parâmetros específicos do padrão conforme `ChoreographyPatternSpec` em [data-model.md](../data-model.md).
- **Output**: `{ revision, result: ChoreographyResult }`

---

### Grupo F — Inspeção & Diagnóstico de Qualidade

#### 12. `inspect_show`
- **Descrição**: Retorna um resumo estruturado e enxuto do show ativo para revisão sem renderização 3D.
- **Input**:
  - `bucketSec?: number` (tamanho de cada janela temporal no mapa de densidade, default automático: `2`s para shows ≤60s, `5`s para maiores)
  - `includeCues?: boolean` (default `false`)
  - `layerId?: string` (filtra lista detalhada de cues)
  - `fromSec?: number`, `toSec?: number` (filtra janela de cues)
  - `limit?: number` (default `100`, máx `500`)
- **Output**: `ShowInspectionSummary`

#### 13. `diagnose_show`
- **Descrição**: Executa análise determinística não bloqueante de qualidade coreográfica sobre o show ativo, identificando lacunas longas, acúmulos espaciais/temporais, desequilíbrio no céu, camadas ocultas com fogos e excesso de silêncio final.
- **Input**:
  - `maxGapSec?: number` (default `4.5`)
  - `maxTrailingSilenceSec?: number` (default `8.0`)
- **Output**: `ShowDiagnosticsReport`

---

### Grupo G — Ponte Local Opcional de Sincronização ao Vivo

#### 14. `get_live_bridge_status`
- **Descrição**: Garante que a ponte estritamente local (`127.0.0.1`) esteja ativa e retorna o código curto de pareamento, link pronto de conexão local (`connectUrl`) e estado atual da aba conectada (se houver).
- **Input**: `{}`
- **Output**: `{ running, host, port, pairingCode, connectUrl, connected, tabStatus: BrowserTabStatus | null }`

#### 15. `sync_to_browser`
- **Descrição**: Envia o rascunho ativo do MCP para a aba conectada do PyroLab (que salva automaticamente um ponto de restauração "Desfazer" antes de aplicar). Nunca interrompe uma apresentação `Play Show`.
- **Input**:
  - `summaryLabel?: string` (rótulo curto exibido no toast de sincronização do navegador, ex.: `"Gran finale adicionado"`)
- **Erros / Estados**:
  - `NO_BROWSER_CONNECTED`: nenhuma aba pareada no momento (orienta exibir o código/link ou salvar `.fw`)
  - `PLAY_SHOW_ACTIVE`: apresentação em tela cheia ativa no navegador — atualização recusada de forma segura sem interromper o show
- **Output**: `{ synced: true, revision, tabMode, undoSnapshotSaved: true }`

#### 16. `pull_from_browser`
- **Descrição**: Carrega no rascunho ativo do MCP o último snapshot espelhado pela aba conectada do PyroLab (incluindo o snapshot capturado no handshake inicial, caso a IA ainda não tenha sincronizado) e retorna o resumo atualizado (`ShowInspectionSummary`).
- **Input**: `{}`
- **Output**: `{ revision, syncedFromBrowser: boolean, show: ShowInspectionSummary }`

#### 17. `control_browser_preview`
- **Descrição**: Executa ações seguras de pré-visualização exclusivamente no modo planejador (`builder`). **Nunca** entra em `Play Show` (tela cheia) nem interrompe uma apresentação `Play Show` ativa.
- **Input**:
  - `action: 'seek' | 'play_preview' | 'pause_preview' | 'stop_preview'`
  - `timeSec?: number` (usado em `'seek'` e opcionalmente como ponto inicial em `'play_preview'`)
- **Erros / Estados**:
  - `NO_BROWSER_CONNECTED`
  - `PLAY_SHOW_ACTIVE`: rejeitado sem interromper a apresentação
  - `NOT_IN_BUILDER_MODE`: aba está em `sandbox` (orienta o usuário a voltar ao planejador)
- **Output**: `{ executed: true, action, playheadSec, playbackState, audioNeedsGesture?: boolean }`
