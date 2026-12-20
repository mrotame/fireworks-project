# Contratos Internos dos Subsistemas de Engine — PyroLab (M1–M14)

**Feature**: `001-pyrolab-evolution` | **Data**: `2026-12-20` | **Spec**: [`../spec.md`](../spec.md)

Define as interfaces mínimas entre `FireworkEngine`, `pools/`, `systems/`, `bursts/` e renderizadores GPU.

---

## 1. Pools Zero-GC (`src/engine/pools/`)

- **`SparkPool`** (`capacity`: `55000` CPU / `4096` mães com M3):
  - `spawn(x, y, z, vx, vy, vz, maxLife, r, g, b, curveId, size, brightness, heat, streakTime, quadDrag, linDrag, gravScale, turbulence): number` (retorna índice ou `-1` se cheio; zero alocações).
  - Modificadores opcionais pós-`spawn`: `setFlicker(idx, freq, mode)`, `setTrail(idx, rate, life, size, r, g, b, curveId, flickerMode?)`, `setBehavior(idx, behavior, triggerTime, popsRemaining?)`, `setFlutter(idx, amp, freq)`, `setRibbon(idx, ribbonId)`, `setPan(idx, pan)`.
  - `onReleaseRibbon?: (ribbonId: number) => void`
  - `remove(i: number): void` — **obrigatoriamente** lê `deadRibbon = ribbonId[i]` antes de copiar `[last] → [i]` e dispara `onReleaseRibbon?.(deadRibbon)` mesmo quando `i === last`.
- **`SmokePool`** (`capacity = 480`):
  - `spawn(...)`, `update(dt, curlField?, elapsedTime?)`, `writeTo(buffers: SmokeBuffers)` (calcula `burn = 0.85 * Math.exp(-14.0 * u)`).
- **`FlashPool`** (`capacity = 36`):
  - `spawn(...)`, `update(dt)`, `writeTo(buffers: FlashBuffers)`.

---

## 2. Sistemas (`src/engine/systems/` e `src/engine/CurlField3D.ts`)

- **`AdaptiveLOD`:**
  - `update(dt, activeSparks, capacity): void` (`EMA_ALPHA = 0.1`, `FPS_THRESHOLD_DT = 0.022`, `FPS_CRITICAL_DT = 0.036`, `LOD_MIN_SCALE = 0.45`, `FILL_THRESHOLD = 0.80`, resposta `0.25` descida / `0.04` recuperação).
  - `scaleCount(baseCount: number): number` (`min = 8`) e `scaleShedRate(baseRate: number): number`.
- **`CurlField3D`:**
  - `bake()` com as 6 derivadas parciais corretas (`cx = dPz/dy - dPy/dz`, `cy = dPx/dz - dPz/dx`, `cz = dPy/dx - dPx/dy`), normalizado para magnitude média `1.0`.
  - `sample(wx, wy, wz, time, out: Float32Array): void` (interpolação trilinear periódica com scroll `CURL_TIME_SPEED = 0.18`, zero-GC).
  - `getData(): Float32Array` (para upload nativo `gl.texImage3D` em `GpuSparkSystem` sem acesso a `__webglTexture`).
  - `createData3DTexture(): THREE.Data3DTexture` (utilitário opcional).
- **`RocketSystem`:**
  - Preserva parábola analítica exata (`INV-05`) e wobble multiplicado por `sin(π * progress)`.
  - Se `preset.ascentStyle === 'none'` (`mine`), aciona `onDetonate` imediatamente em `(target.x, bottomY, target.z)` sem criar `Rocket`.
  - Chama `audio?.onLaunch(pan, ascentStyle, flightTime)`.
- **`LightManager`:**
  - Mantém até `MAX_DYNAMIC_LIGHTS * 2` luzes, decai por `pow(1 - u, 1.85)` e envia as `10` mais fortes (incluindo foguetes ativos) aos uniforms `uLightPos` / `uLightColor`.
- **`PhysicsSystem`:**
  - Arrasto quadrático implícito com aumento de arrasto por perda de massa (`1 + 0.95 * lifeRatio`), vento estratificado `clamp(0.4 + 0.035 * y, 0.4, 2.2)`, `CurlField3D.sample(...)`, *flutter* anisotrópico quando `flutterAmp > 0.01`, e despacho de gatilhos `BEHAVIOR_CROSSETTE (1)`, `BEHAVIOR_CRACKLE (2)`, `BEHAVIOR_TIMERAIN (3)` e `BEHAVIOR_MULTIBREAK (4)`.

---

## 3. Geradores de Explosão (`src/engine/bursts/`)

- Tabela exaustiva `BURST_REGISTRY: Record<FireworkTypeId, BurstGenerator>` (17 entradas):
  - `classic.ts`: `peony`, `chrysanthemum`, `willow`, `brocade`, `kamuro`
  - `structural.ts`: `palm`, `pistil`, `strobe`
  - `secondary.ts`: `crossette`, `crackling`, `multibreak`, `timerain`
  - `patterns.ts`: `ring`, `heart`, `saturn` (`tiltMaxRad = 0.55 rad`; `heart` `maxRollRad = 0.22 rad`)
  - `ground.ts`: `mine` (cone `thetaMax = 0.38 rad`, `bottomY`, `onSalute`)
  - `leaves.ts`: `falling-leaves` (`flutterAmp: 2.5..5.5`, `flutterFreq: 6..12`)
- **Zero-GC em `BurstContext`:** fornece `tmpQuat`, `tmpEuler`, `tmpVec`, `tmpAx1`, `tmpAx2` pré-alocados (eliminando `new THREE.Vector3` e `.clone()` em `triggerCrossetteSplit`).
- **Roteamento M3:** estrelas com `shedRate === 0 && behavior === NONE && flutterAmp === 0 && ribbonId < 0` podem ser enviadas diretamente via `ctx.gpuSparks?.queueSpawn(...)` (ou ficam em `SparkPool` no modo fallback CPU+M14).

---

## 4. Renderizadores GPU e Ciclo de Vida (`dispose()`)

- **`GpuSparkSystem` + `GpuSparkRenderPass` (`postprocessing@6.39.6`):**
  - `static isSupported(renderer: THREE.WebGLRenderer): boolean` (verifica `WebGL2RenderingContext`, TF link OK e VAOs).
  - `queueSpawn(...): boolean` (escreve em `staging: Float32Array(8192 * 24)`; descarta se cheio sem exceção).
  - `step(dt, elapsedTime): void` (flush com *wrap split* via `gl.bufferSubData(target, dstByteOffset, srcData, srcOffset, length)`, TF *ping-pong* com `RASTERIZER_DISCARD`, swap, **`renderer.state.reset()`**).
  - `GpuSparkRenderPass extends Pass`: `needsSwap = false`, assinatura `render(renderer, inputBuffer, outputBuffer, deltaTime?, stencilTest?)`, chama `renderer.setRenderTarget(inputBuffer)`, desenha instanciado aditivo, **`renderer.state.reset()`**.
  - `dispose()`: deleta VBOs, VAOs, `tf`, `tfProgram`, `renderProgram`, `curlGlTex`, `lutGlTex`.
- **`RibbonRenderer`:**
  - `allocate(x, y, z, r, g, b, width, curveId): number` (pré-preenche todos os `14` nós com `(x, y, z)`).
  - `pushSample(id, x, y, z, dt): void` (`SAMPLE_INTERVAL = 0.025 s`, mantém nó `head` colado à estrela).
  - `release(id): void`, `writeGpuBuffers(): void`, `dispose(): void`.
- **`StatelessSparkSystem` (em `SceneRenderer`):**
  - `spawn(x, y, z, vx, vy, vz, maxLife, dragK, gravScale, size, brightness, streakTime, curveId, r, g, b): void` (ring cursor, upload apenas do range alterado via `addUpdateRange`).
- **`SceneRenderer.dispose()`:** encadeia descarte de `smokeNoiseTex`, `gradientLutTex`, `ribbonRenderer`, `gpuSparkSystem`, `waterGeo/waterMat`, geometrias e materiais.
