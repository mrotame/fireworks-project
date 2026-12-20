# Modelo de Dados e Estruturas SoA — Evolução do PyroLab (M1–M14)

**Feature**: `001-pyrolab-evolution` | **Data**: `2026-12-20` | **Spec**: [`spec.md`](./spec.md)

O PyroLab não utiliza banco de dados nem estado persistido (incluindo `waterEnabled`, que sempre inicia `false`). Todo o domínio reside em **estruturas de dados em memória pré-alocadas** (SoA — *Structure of Arrays*), texturas procedurais e buffers WebGL2.

---

## 1. Tipos e Enumerações de Domínio (`src/types.ts`)

| Entidade / Tipo | Valores / Campos | Regras e Validações |
| :--- | :--- | :--- |
| `FireworkTypeId` | 17 valores: 10 clássicos (`peony`, `chrysanthemum`, `willow`, `brocade`, `palm`, `crossette`, `pistil`, `strobe`, `crackling`, `kamuro`) + 7 novos (`falling-leaves`, `ring`, `heart`, `saturn`, `multibreak`, `timerain`, `mine`) | Exaustivo em `FIREWORK_PRESETS`, `FIREWORK_ICONS` (`Sidebar.ts`) e `BURST_REGISTRY` (`bursts/index.ts`) |
| `AscentStyle` | `'standard' \| 'thick-gold' \| 'silver-fine' \| 'crackling-tail' \| 'whistle' \| 'none'` | `'whistle'` usado apenas por `timerain` (`Y`); `'none'` usado apenas por `mine` (`U`) |
| `ColorPaletteId` | `'authentic' \| 'gold' \| 'strontium' \| 'barium' \| 'copper' \| 'sodium' \| 'violet' \| 'silver' \| 'multicolor'` | Inalterado |
| `ThermalCurveId` | `0 \| 1 \| 2 \| 3 \| 4 \| 5 \| 6 \| 7` | Indexa linhas da LUT `256 × 8`; V-coord sempre `(curveId + 0.5) / 8.0` |
| `RGB` | `{ r: number; g: number; b: number }` | Faixa linear `[0.0, 1.0]` |
| `FireworkPreset` | `id`, `name`, `ptName`, `tagline`, `shortcut`, `accentHex`, `ascentStyle`, `boomWeight` | `boomWeight ∈ [0.7, 1.4]`; `shortcut` único entre `1–0` e `Q–U` (case-insensitive) |
| `LODState` | `{ emaDt: number; scale: number; sparkFillRatio: number }` | `scale ∈ [0.45, 1.0]`; `emaDt` suavizado com `α = 0.1` |
| `EngineStats` | `{ rockets, sparks, gpuSparks, ribbons, stateless, smoke, lodScale, emaDtMs, mode }` | `mode: 'cpu' \| 'gpu-tf'`; exibido apenas com `?debug=1` |

### Mapeamento Canônico dos 7 Novos Presets

| `id` | Atalho | `ascentStyle` | `boomWeight` | `accentHex` | `curveId` principal |
| :--- | :---: | :--- | :---: | :--- | :---: |
| `'falling-leaves'` | `Q` | `'silver-fine'` | `0.92` | `#ff9e66` | `0` (ou `6` p/ `silver`) |
| `'ring'` | `W` | `'standard'` | `0.95` | `#5eead4` | `0` |
| `'heart'` | `E` | `'silver-fine'` | `1.00` | `#ff4d88` | `0` |
| `'saturn'` | `R` | `'standard'` | `1.12` | `#fbbf24` | `0` |
| `'multibreak'` | `T` | `'thick-gold'` | `1.15` | `#f59e0b` | `5` (final: `2` + `onSalute`) |
| `'timerain'` | `Y` | `'whistle'` | `1.05` | `#fde047` | `1` (pops: `7`) |
| `'mine'` | `U` | `'none'` | `0.95` | `#fb7185` | `5` (rastro: `1`) |

---

## 2. Pools Flat SoA em Memória (CPU)

### 2.1 `SparkPool` (`capacity`: `55.000` CPU / `4.096` mães com M3 ativo)

| Grupo | Campos (`Float32Array` / `Uint8Array` / `Int16Array`) | Observação / Invariante |
| :--- | :--- | :--- |
| Cinemática | `px, py, pz, vx, vy, vz, age, maxLife` | `age >= maxLife` → `remove(i)` (*swap-remove* $O(1)$) |
| Cor / LUT | `cr, cg, cb` (`Float32`), `curveId` (`Uint8`) | `endR/endG/endB` removidos na **M1** |
| Aparência | `size, brightness, heatInit, streakTime` | `streakTime` preserva `INV-03` |
| Física | `quadDrag, linDrag, gravScale, turbulence, flutterAmp, flutterFreq` | `flutterAmp === 0` desativa oscilação lateral |
| Flicker | `flickerFreq, flickerPhase, flickerMode` | `mode`: `0` (nenhum), `0.5` (glitter), `1.0` (strobe) |
| Rastro (*Shed*) | `shedRate, shedAccum, shedLife, shedSize, shedR, shedG, shedB, shedCurveId, shedFlicker` | `shedCurveId` (`Uint8`) substitui `shedEnd*` |
| Estágios / Vínculos | `behavior` (`Uint8`: `0..4`), `triggerTime`, `popsRemaining` (`Uint8`), `ribbonId` (`Int16`, default `-1`), `panAttr` | Ao remover, lê `deadRibbon = ribbonId[i]` **antes** da cópia `[last] → [i]` e dispara `onReleaseRibbon(deadRibbon)` |

**Transições de Estado (`behavior`):**

```mermaid
stateDiagram-v2
  [*] --> Active: spawn()
  Active --> CrossetteSplit: behavior==1 & age>=triggerTime
  CrossetteSplit --> Removed: remove(i)
  Active --> CrackleBurst: behavior==2 & age>=triggerTime
  CrackleBurst --> Removed: remove(i)
  Active --> TimeRainPop: behavior==3 & age>=triggerTime
  TimeRainPop --> Active: popsRemaining>1 (decrement & re-arm)
  TimeRainPop --> Removed: popsRemaining==1 -> behavior=0 até maxLife
  Active --> MultiBreakStage: behavior==4 & age>=triggerTime
  MultiBreakStage --> Removed: triggerNextMultiBreak() + remove(i)
  Active --> Removed: age>=maxLife
```

### 2.2 `SmokePool` (`capacity = 480`) e `FlashPool` (`capacity = 36`)

- **`SmokePool`:** `smX, smY, smZ, smVx, smVy, smVz, smAge, smMaxLife, smStartSize, smEndSize, smAlpha, smRot, smRotVel, smSeed`. No `writeTo()`, computa `u = age / maxLife` e `burn = 0.85 * Math.exp(-14.0 * u)` diretamente no buffer GPU.
- **`FlashPool`:** `flX, flY, flZ, flR, flG, flB, flAge, flMaxLife, flStartSize, flEndSize, flPeak`.

### 2.3 `RocketSystem` e `LightManager`

- **`Rocket`:** `{ x, y, z, startX, startY, startZ, targetX, targetY, targetZ, vx0, vy0, vz0, gRocket, flightTime, age, type, palette, primary, secondary, ascentStyle, boomWeight, pan, wobblePhase, wobbleFreq, wobbleAmp, shedAccum }`. Regra `INV-05`: se `ascentStyle === 'none'` (`mine`), não entra no array de foguetes e aciona `onDetonate` imediatamente em `(target.x, bottomY, target.z)`.
- **`DynamicLight`:** `{ x, y, z, r, g, b, falloff, intensity, age, maxLife }` (máximo ativo enviado à GPU: `MAX_DYNAMIC_LIGHTS = 10`, ordenados por maior intensidade efetiva incluindo foguetes em ascensão).

---

## 3. Estruturas Volumétricas, GPU e Áudio

### 3.1 `CurlField3D` (`32 × 32 × 32`)

- **Buffer CPU:** `data: Float32Array(32 * 32 * 32 * 3)` = `393.216 B` (~384 KiB), normalizado para magnitude média `1.0`.
- **Invariante matemático:** divergência discreta média absoluta `< 0.05` nas células internas.
- **Volume GPU (M3):** `gl.TEXTURE_3D` `32³` RGBA (`RGBA32F` se `OES_texture_float_linear`, senão `RGBA16F` ou `RGBA8` remapeado).

### 3.2 `GpuSparkSystem` Ring Buffer (M3 — `200.000` faíscas)

- **Double-buffer *ping-pong*:** `readBuf` e `writeBuf` intercalados, `24 floats = 96 B/faísca` → `19,2 MB` cada (`38,4 MB` VRAM total).
- **Staging CPU:** `Float32Array(8192 * 24)` (`786 KiB`), enviado por `gl.bufferSubData` com *wrap split* sobre `ringCursor ∈ [0, 200_000)`.
- **Regra de morte:** `age >= maxLife` move posição para `(0, -9999, 0)` e mantém `age = maxLife` (vertex shader descarta via clip `gl_Position = vec4(2.0)`).

### 3.3 `RibbonRenderer` (M4 — `1.200` fitas × `14` nós)

- **Buffers CPU:** `nodePos: Float32Array(1200 * 14 * 3)`, `head: Uint8Array(1200)`, `sampleAccum: Float32Array(1200)`, `active: Uint8Array(1200)`, `colR/G/B: Float32Array(1200)`, `width: Float32Array(1200)`, `curveId: Uint8Array(1200)`, `freeList: Int16Array(1200)`.
- **Geometria GPU:** `33.600` vértices (`1200 × 14 × 2`), `31.200` triângulos (`1200 × 13 × 2`).
- **Invariante de reciclagem:** `allocate()` preenche **todos os 14 nós** com `(x, y, z)` inicial.

### 3.4 `StatelessSparkSystem` (M5 — `16.000` micro-faíscas)

- **Atributos estáticos/ring:** `aSpawnPos (3f)`, `aInitVel (3f)`, `aTiming (2f)`, `aPhys (2f)`, `aVisual (4f)`, `aColor (3f)` = `17 floats = 68 B/faísca` (`1.088.000 B ≈ 1,04 MiB` VRAM).
- **Sem array de simulação CPU** — atualizado somente no spawn via `ringCursor` e `addUpdateRange`.

### 3.5 `PanSlot` Pool (`FireworkAudio` — `16` slots)

- **Estrutura:** `{ input: GainNode; lp: BiquadFilterNode; panner: StereoPannerNode; reverbSend: GainNode; freeAt: number }`.
- **Particionamento:** índices `0..7` reservados para sons longos (`onBurst`, `onSalute`, `onLaunch`); índices `8..15` reservados para micro-eventos (`onCrossetteSnap`, `onCracklePop`).

---

## 4. Texturas Procedurais (Zero Ativos Externos — `INV-09`)

| Textura | Dimensões / Formato | Wrapping / Filtering | Uso | Descarte |
| :--- | :--- | :--- | :--- | :--- |
| `uSmokeNoiseTex` | `256 × 256` RGBA (`256 KB`) | `Repeat` / `Linear` (sem mipmaps) | M2 fragment shader da fumaça | `SceneRenderer.dispose()` |
| `uGradientLUT` | `256 × 8` RGBA (`8 KB`) | `ClampToEdge` / `Linear` (sem mipmaps) | M1, M3, M4, M5 curvas térmicas `0..7` | `SceneRenderer.dispose()` + `gl.deleteTexture` em M3 |
| `curlGlTex` | `32 × 32 × 32` RGBA (`~524 KB` VRAM em `RGBA32F`) | `Repeat` (S/T/R) / `Linear` | M3 Transform Feedback | `GpuSparkSystem.dispose()` |

---

## 5. Configuração Efêmera (URL Flags)

| Parâmetro URL | Tipo | Padrão | Efeito |
| :--- | :--- | :---: | :--- |
| `?cpu=1` | query param | ausente | Desativa `GpuSparkSystem` (M3) e força caminho `SparkPool` CPU + `M14` |
| `?debug=1` | query param | ausente | Exibe mini overlay discreto com `EngineStats` (FPS, `emaDtMs`, `lodScale`, `mode`, contadores de pools) |
