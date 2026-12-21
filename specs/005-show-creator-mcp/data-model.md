# Phase 1 Data Model: Integração MCP para Criação Assistida de Shows Pirotécnicos

**Feature**: `005-show-creator-mcp` | **Date**: 2026-12-20

Este documento define as entidades, contratos de dados, regras de validação e transições de estado do domínio compartilhado (`src/show/*`), do servidor MCP (`src/mcp/*`) e da ponte local opcional de sincronização (`src/ui/McpBridgeClient.ts`).

---

## 1. Entidades Existentes Reutilizadas (Fonte Única de Verdade)

Mantidas em `src/show/ShowTypes.ts` sem alterações incompatíveis no formato `.fw` v2:

| Entidade | Campos-Chave | Invariantes |
| -------- | ------------ | ----------- |
| `ShowProject` | `title`, `createdAt`, `updatedAt`, `durationSec`, `settings`, `layers`, `tracks`, `cues`, `view` | `title`: 1..120 chars; `durationSec`: `5..3600`s; `cues.length <= 2000`; `layers.length >= 1`; cada camada tem `>= 1` faixa |
| `ShowSettings` | `waterEnabled`, `loopShow`, `muted` | Todos booleanos |
| `ShowLayer` | `id`, `name`, `collapsed`, `visible` | `id` único; `name`: 1..40 chars; `visible = false` impede disparos e marcadores |
| `ShowTrack` | `id`, `layerId`, `name` | `id` único; `layerId` aponta para camada existente; `name`: 1..40 chars; ocupação exclusiva de cues sem sobreposição |
| `ShowCue` | `id`, `trackId`, `type`, `colorPalette`, `startTime`, `x`, `y`, `customAscentSec?`, `customAfterglowSec?` | `type` ∈ 17 tipos; `colorPalette` ∈ 9 paletas; `startTime`: `0..3600`s; `x`: `0.04..0.96`; `y`: `0.06..0.82`; total `0.6..30.0`s; se `type === 'mine'`, `customAscentSec` é proibido ou `0` |
| `TimelineViewState` | `playheadSec`, `zoomPxPerSec`, `snapEnabled`, `selectedCueId`, `timelineHeightPx` | Preservado integralmente em round-trip `.fw` v2 e live sync |

---

## 2. Novas Entidades de Domínio (`src/show/`)

### 2.1 `FireworkCatalogEntry` & `PyroLabCatalog` (`src/show/FireworkCatalog.ts`)

Representação estruturada e somente leitura dos recursos do PyroLab consumida tanto pela engine quanto pelo MCP.

- **`FireworkCatalogEntry`**:
  - `id: FireworkTypeId` (um dos 17 identificadores canônicos)
  - `name: string` (nome internacional, ex.: `"Brocade Crown"`)
  - `ptName: string` (nome em português, ex.: `"Coroa de Brocado"`)
  - `tagline: string` (descrição curta visual/física)
  - `shortcut: string` (`1`..`0`, `Q`..`U`)
  - `accentHex: string`
  - `ascentStyle: AscentStyle` (`'standard' | 'thick-gold' | 'silver-fine' | 'crackling-tail' | 'whistle' | 'none'`)
  - `hasAscent: boolean` (`false` apenas para `'mine'`)
  - `boomWeight: number`
  - `defaultAscentSec: { lowSky: number; midSky: number; highSky: number }` (calculado via `estimateAscentDuration`)
  - `defaultAfterglowSec: number` (de `POST_BURST_SPECS`)
  - `defaultTotalDurationSec: number` (para altura média `y = 0.28`)
  - `recommendedRoles: ReadonlyArray<'opener' | 'rhythm' | 'mid' | 'accent' | 'slow-motion' | 'finale' | 'ground'>`
  - `artisticNotes: string` (orientação concisa para a IA compor coreografias coerentes)

- **`ColorCatalogEntry`**:
  - `id: ColorPaletteId` (um dos 9 identificadores canônicos)
  - `label: string`
  - `chemical: string`
  - `swatchCss: string`
  - `rgb?: RGB`

- **`PyroLabCatalog`**:
  - `fireworks: readonly FireworkCatalogEntry[]` (17 entradas)
  - `colors: readonly ColorCatalogEntry[]` (9 entradas)
  - `limits`: espelho dos limites de `SHOW_LIMITS` (`minDurationSec`, `maxDurationSec`, `maxCues`, `xRange`, `yRange`, `ascentRange`, `afterglowRange`, `totalCueDurationRange`, `maxTitleLen`, `maxLayerNameLen`, `maxTrackNameLen`)
  - `coordinateGuide`: convenção explícita (`x`: `0.04` esquerda → `0.50` centro → `0.96` direita; `y`: `0.06` topo alto do céu → `0.28` altura clássica → `0.82` baixo/horizonte)
  - `compositionGuidelines: readonly string[]`

---

### 2.2 `ChoreographyPatternSpec` (`src/show/ShowChoreography.ts`)

União discriminada que modela os 6 compositores coreográficos de alto nível:

| Padrão (`pattern`) | Campos Principais | Regras de Expansão & Validação |
| ------------------ | ----------------- | ------------------------------ |
| `'salvo'` | `count` (`2..24`), `timeSec`, `syncByBurstTime?`, `types` (1+ tipos), `colors` (1+ paletas), `xMin?`, `xMax?`, `yMin?`, `yMax?`, `customAscentSec?`, `customAfterglowSec?` | Distribui `count` fogos uniformemente em X no mesmo instante (ou mesmo instante de explosão se `syncByBurstTime = true`), com leve variação opcional em Y |
| `'fan'` | `count` (`3..24`), `startTime`, `stepSec` (`0..3`), `direction` (`'outward' \| 'inward' \| 'simultaneous'`), `types`, `colors`, `xMin?`, `xMax?`, `yCenter?`, `yEdge?`, `customAscentSec?`, `customAfterglowSec?` | Forma um arco parabólico simétrico no céu (mais alto no centro ou nas bordas); em `'outward'` dispara do centro para as pontas em pares; em `'inward'` das pontas para o centro |
| `'wave'` | `count` (`3..36`), `startTime`, `durationSec` (`0.2..60`), `direction` (`'left-to-right' \| 'right-to-left' \| 'center-out'`), `types`, `colors`, `xMin?`, `xMax?`, `yStart?`, `yEnd?`, `customAscentSec?`, `customAfterglowSec?` | Varre o céu suavemente de ponta a ponta distribuindo os instantes linearmente ao longo de `durationSec` |
| `'symmetric_pair'` | `pairs` (`1..16`), `startTime`, `stepSec` (`0..10`), `spreadX` (`0.06..0.44`), `y` (`0.06..0.82`), `yStep?`, `types`, `colors`, `customAscentSec?`, `customAfterglowSec?` | Para cada par `k`, cria 2 fogos espelhados em `0.5 - spreadX` e `0.5 + spreadX` no mesmo instante |
| `'rhythm'` | `beats` (`2..64`), `startTime`, `bpm?` (`30..240`) ou `intervalSec?` (`0.15..10`), `types`, `colors`, `xPattern` (`'alternate' \| 'sweep' \| 'center-spread' \| 'balanced'`), `xMin?`, `xMax?`, `yMin?`, `yMax?`, `syncByBurstTime?`, `customAscentSec?`, `customAfterglowSec?` | Gera disparos cadenciados no ritmo especificado; se `syncByBurstTime = true`, alinha os picos de explosão exatamente nas batidas |
| `'finale'` | `startTime`, `durationSec` (`4..30`), `intensity` (`'medium' \| 'high' \| 'epic'`), `colors` (1+ paletas), `includeGroundMines?` (default `true`) | Cria uma sequência em 3 subfases crescentes: (1) aceleração rítmica + minas de base, (2) cúpula densa de `brocade`/`kamuro`/`chrysanthemum`/`crackling`, (3) salva final simultânea simétrica de encerramento |

**Resultado (`ChoreographyResult`)**:
- `layerId: string`, `layerName: string`
- `createdCueIds: string[]`
- `createdTrackIds: string[]`
- `timeSpanSec: { start: number; end: number }`
- `cueCount: number`

---

### 2.3 `ShowDiagnosticsReport` (`src/show/ShowDiagnostics.ts`)

Relatório determinístico e não bloqueante gerado sobre qualquer `ShowProject`.

- **`DiagnosticSeverity`**: `'info' | 'warning'`
- **`DiagnosticCategory`**:
  - `'empty_show'`
  - `'long_gap'`
  - `'spatial_overcrowding'`
  - `'launch_overload'`
  - `'spatial_imbalance'`
  - `'hidden_layer_cues'`
  - `'trailing_silence'`
- **`DiagnosticIssue`**:
  - `severity: DiagnosticSeverity`
  - `category: DiagnosticCategory`
  - `message: string` (descrição clara em `pt-BR`)
  - `suggestion: string` (ação prática que a IA pode executar)
  - `timeRangeSec?: { start: number; end: number }`
  - `region?: { x: number; y: number }`
  - `affectedLayerId?: string`
  - `affectedCueIds?: string[]`
- **`ShowDiagnosticsMetrics`**:
  - `totalCues: number`
  - `visibleCues: number`
  - `hiddenCues: number`
  - `layerCount: number`
  - `trackCount: number`
  - `configuredDurationSec: number`
  - `effectiveEndSec: number`
  - `longestGapSec: number`
  - `peakSimultaneousActiveCues: number`
  - `peakBurstsIn1sWindow: number`
  - `skyDistribution`: `{ leftPct: number; centerPct: number; rightPct: number }`
- **`ShowDiagnosticsReport`**:
  - `ok: boolean` (`true` quando não há `warning`s; meramente informativo, nunca bloqueia salvamento)
  - `summary: string`
  - `metrics: ShowDiagnosticsMetrics`
  - `issues: DiagnosticIssue[]`

**Limiares padrão (configuráveis em `DiagnoseOptions`)**:
- `maxGapSec`: `4.5`s (lacuna interna entre o fim de um fogo visível e o início do próximo)
- `maxClusterBursts`: `4` explosões em janela de `0.8`s dentro de raio normalizado `< 0.10`
- `maxConcurrentLaunches`: `16` disparos iniciados dentro de janela de `0.5`s
- `imbalanceThresholdPct`: `75`% em apenas um lado (`x < 0.45` ou `x > 0.55`) quando `visibleCues >= 6`
- `maxTrailingSilenceSec`: `8.0`s entre `effectiveEndSec` e `configuredDurationSec`

---

### 2.4 `ShowInspectionSummary` (`src/show/ShowDiagnostics.ts` ou `src/mcp/ShowSession.ts`)

Visão compacta do show para a IA sem depender de renderização 3D:
- `title`, `durationSec`, `effectiveEndSec`, `settings`, `sourceFilePath?`, `isDirty`
- `layers`: lista ordenada com `{ id, name, visible, collapsed, trackCount, cueCount, tracks: [{ id, name, cueCount }] }`
- `timelineBuckets`: fatias temporais (padrão `2s` ou `5s` conforme duração) com `{ fromSec, toSec, startsCount, burstsCount, activeCount, types, xMin, xMax }`
- `cues?`: lista detalhada opcional filtrada por `layerId` / `[fromSec, toSec]` / limite de paginação, incluindo tempos resolvidos (`ascentSec`, `burstTime`, `endTime`, `totalDurationSec`).

---

## 3. Entidades de Sessão MCP e Ponte Local (`src/mcp/` e `src/ui/`)

### 3.1 `McpShowSession` (`src/mcp/ShowSession.ts`)

Gerencia o estado autoral em memória no servidor MCP:
- `store: ShowStore` (instância ativa do show em edição)
- `revision: number` (inteiro monotônico incrementado a cada mutação local ou espelhamento recebido do navegador)
- `lastSavedPath: string | null` (caminho do último `.fw` aberto ou salvo, apenas informativo — `save_fw_show` continua exigindo `filePath` explícito)
- `lastMutationSource: 'mcp' | 'browser'`

### 3.2 `LiveBridgeState` (`src/mcp/LiveBridgeServer.ts`)

Estado da ponte local opcional (`127.0.0.1`):
- `running: boolean`
- `host: '127.0.0.1'`
- `port: number`
- `pairingCode: string` (6 caracteres alfanuméricos sem ambiguidade: alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`)
- `connectUrl: string` (`${appBaseUrl}/?mcpPort=${port}&mcpToken=${pairingCode}`)
- `connected: boolean` (true enquanto há cliente SSE autenticado ativo)
- `clientState: BrowserTabStatus | null`:
  - `mode: AppMode` (`'builder' | 'sandbox' | 'play-show'`)
  - `playbackState: PlaybackState`
  - `playheadSec: number`
  - `isDirty: boolean`
  - `browserRevision: number`
  - `audioUnlocked: boolean`
  - `lastHeartbeatAt: number`

### 3.3 Transições de Estado da Ponte Local (Browser Client `McpBridgeClient`)

```text
[disconnected] (estado inicial padrão — 0 requisições de rede)
     │ usuário clica "Conectar" (com código manual ou pré-preenchido via link)
     ▼
[connecting] ──(falha / 401 / timeout)──► [disconnected] + toast orientativo (.fw continua disponível)
     │ SSE aberto + POST /state inicial aceito
     ▼
[connected] ◄───► sincronização bidirecional (browser→MCP debounced 150ms; MCP→browser via SSE)
     │             ├─ show_update em builder/sandbox: salva lastAiUndoSnapshot → aplica → toast com "Desfazer"
     │             ├─ show_update em play-show: rejeita sem interromper → POST /ack rejected
     │             └─ preview_command: seek / play_preview / pause_preview / stop_preview (nunca play-show)
     │ usuário clica "Desconectar" ou MCP encerra / queda de conexão
     ▼
[disconnected] + aviso discreto + show atual preservado 100% intacto na ShowStore
```

### 3.4 `AiUndoSnapshot` (Lado Cliente — `src/main.ts` / `McpBridgeClient.ts`)

- `previousProject: ShowProject` (clone profundo via `cloneShowProject` capturado imediatamente antes de aplicar `show_update` da IA)
- `previousDirty: boolean`
- `receivedAtIso: string`
- `label: string` (ex.: resumo curto da atualização recebida)
- Mantém histórico leve (ex.: até últimas 10 atualizações da IA) permitindo desfazer em 1 clique tanto pelo botão no toast quanto pelo popover `MCP`.
