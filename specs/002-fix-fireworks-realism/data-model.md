# Data Model — `002-fix-fireworks-realism`

**Created**: 2026-12-20  
**Scope**: Alterações mínimas de estado e parâmetros necessárias para resolver `B1–B22` e atender `FR-001`–`FR-019`, mantendo **zero alocações no loop** (pools SoA flat).

## 1. Entidades Modificadas

### 1.1 `SparkPool` (`src/engine/pools/SparkPool.ts`)

Adição mínima para propagação de paleta fixa no *Multi-Break* (`B6` / Q3 Opção A), mantendo sincronização no swap-remove (`remove(i)`):

| Campo | Tipo | Padrão | Propósito |
| :--- | :--- | :--- | :--- |
| `paletteId` | `Uint8Array` | `0` (`'authentic'`) | Índice compacto da paleta selecionada pelo usuário para propagar em estrelas `BEHAVIOR_MULTIBREAK` (evita hardcode `'authentic'` em `triggerNextMultiBreak`). |

Mapeamento compacto (sem alocação de strings no loop):
- `0`: `'authentic'`
- `1`: `'gold'`
- `2`: `'strontium'`
- `3`: `'barium'`
- `4`: `'copper'`
- `5`: `'sodium'`
- `6`: `'violet'`
- `7`: `'silver'`
- `8`: `'multicolor'`

### 1.2 `SceneRenderer` — Estado de *Stateless Micro-Sparks* (`B13`) e Água (`B4`, `B8`)

| Campo / Uniform | Tipo | Propósito |
| :--- | :--- | :--- |
| `statelessMaxEndTime` | `number` | Maior `lastElapsedTime + maxLife` entre micro-faíscas *stateless* ativas; quando `elapsedTime > statelessMaxEndTime`, reseta `statelessHighWater = 0`, `statelessCursor = 0` e `statelessGeo.instanceCount = 0`. |
| `waterEnabled` | `boolean` (estado espelhado de `waterMesh.visible`) | Exposto por `isWaterEnabled()` para ajustar a altura de spawn da *Mine* (`Math.max(bottomY, WATER_Y + 0.55)`). |
| `uWaterEnabled`, `uWaterY`, `uSoftScale` | uniforms `float` | Sincronizados em `smokeMat`, `sparkMat`, `statelessMat`, `ribbons` **e** `GpuSparkSystem`. |

### 1.3 `GpuSparkSystem` — Uniforms de Transform Feedback e Render (`B1`, `B2`, `B8`)

| Uniform | Shader | Valor / Regra |
| :--- | :--- | :--- |
| `uCurlTex` | `SPARK_TF_VERTEX_SHADER` | Declaração obrigatória `precision highp sampler3D;`. |
| `uCurlGridSize` | `SPARK_TF_VERTEX_SHADER` | `32.0` (`CURL_GRID_SIZE`) — divide `pos * uCurlSpatialFreq` e `tShift` para paridade exata com `CurlField3D.sample()`. |
| `uWaterEnabled` | `GPU_SPARK_RENDER_FS` | `0.0` ou `1.0`. |
| `uWaterY` | `GPU_SPARK_RENDER_FS` | `-2.0` (`WATER_Y`). |
| `uSoftScale` | `GPU_SPARK_RENDER_FS` | `0.35` (`SOFT_PARTICLE_SCALE`). |

### 1.4 `Heart` — Tabela Pré-computada de Comprimento de Arco (`B14`)

| Estrutura | Dimensão | Propósito |
| :--- | :--- | :--- |
| `HEART_ARC_TABLE_X` / `HEART_ARC_TABLE_Y` | `Float32Array(256)` | Amostras normalizadas (`1 / HEART_NORM`) da curva paramétrica do coração, reamostradas por comprimento de arco acumulado (`arcLen`) uma única vez na carga do módulo. |

### 1.5 `FireworkAudioEvents` (`src/types.ts`, opcional compatível)

| Método | Assinatura | Propósito |
| :--- | :--- | :--- |
| `onMineLaunch?` | `(pan: number, dist3D: number, weight?: number) => void` | Lift seco + chiado/jato contínuo de ejeção cônica (`0.9–1.2s`) para *Mine* (`B18`), substituindo `onSalute` em `burstMine`. |

## 2. Transições de Estado Relevantes

- **`Multi-Break` (`B6`):**
  - Detonação inicial (`breaksRemaining = 2 ou 3`) grava `paletteId` e `cr/cg/cb` no `carrier`.
  - No `triggerTime = 0.68s`, `triggerNextMultiBreak` lê `paletteId` do `carrier`:
    - Se paleta fixa (`1..7`), mantém exatamente a cor primária escolhida em todas as estrelas da quebra seguinte.
    - Se `nextRem === 1` (quebra final), dispara **um único** clarão branco-prateado breve (`1.0, 0.96, 0.9`) e **não** repete o flash em `burstMultiBreak`.
- **`Stateless High-Water` (`B13`):**
  - `spawnStateless()` atualiza `statelessMaxEndTime = Math.max(statelessMaxEndTime, lastElapsedTime + maxLife)`.
  - `commitBuffers()` verifica `if (this.statelessHighWater > 0 && elapsedTime > this.statelessMaxEndTime)` → reseta `statelessHighWater = 0`, `statelessCursor = 0`, `statelessGeo.instanceCount = 0`.
- **Água / *Mine* (`B4`):**
  - Ao disparar `mine`, se `waterEnabled === true`, `launchY = Math.max(bottomY, WATER_Y + 0.55)`. Caso contrário, `launchY = bottomY`.
