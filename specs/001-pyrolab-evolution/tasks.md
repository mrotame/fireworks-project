---

description: "Lista executável de tarefas para a evolução completa do PyroLab (M1–M14)"
---

# Tasks: Evolução do PyroLab (M1–M14)

**Input**: Documentos de design em `specs/001-pyrolab-evolution/`  
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`  
**Tests**: Incluídos explicitamente conforme `RNF-08` (**Vitest** para módulos de lógica pura, zero impacto no bundle `dist/`).  
**Organization**: Tarefas organizadas em Fases de entrega sequenciais (`Fase 1 → Fase 2 → Fase 3`) e por *User Story* (`US1`–`US6`), respeitando os gates obrigatórios de build + testes + verificação visual/sonora entre fases.

## Format: `[ID] [P?] [Story?] Description with file path`

- **[P]**: Pode rodar em paralelo (arquivos distintos, sem dependência pendente)
- **[Story]**: História/etapa à qual a tarefa pertence (`US1`–`US6`)
- Todos os caminhos são relativos à raiz do repositório (`/home/otame/dev/fireworks-project/`)

---

## Phase 1: Setup (Infraestrutura de Testes e Estrutura)

**Purpose**: Configurar Vitest (integrado ao Vite 6 + TypeScript 5 estrito) e diretórios base antes das alterações de código.

- [X] T001 Install `vitest` as a `devDependency` and add `"test": "vitest run"` script in `package.json`
- [X] T002 [P] Create Vitest config (or verify reuse of `vite.config.ts`) excluding `dist/` in `vitest.config.ts`
- [X] T003 [P] Create target directory scaffolding `src/engine/pools/`, `src/engine/systems/`, `src/engine/bursts/`, and `tests/unit/`

---

## Phase 2: Foundational (Contratos Compartilhados — Fase 1 Retrocompatível)

**Purpose**: Centralizar tipos compartilhados e utilitários puros que bloqueiam todas as demais fases, mantendo `FireworkTypeId` nos 10 tipos clássicos durante a Fase 1 (conforme `00-invariantes-e-contratos.md` §2).

**⚠️ CRITICAL**: Concluir antes de iniciar `US1`–`US6`.

- [X] T004 Update `src/types.ts` to export canonical `AscentStyle` (including `'whistle'`, per `data-model.md` `AscentStyle`), `ThermalCurveId` (per `data-model.md` `ThermalCurveId`), `RGB` (per `data-model.md` `RGB`), `FireworkAudioEvents` (`onLaunch(pan, style, flightTimeSec?)`, `onBurst(pan, dist3D, weight, type)`, `onCrossetteSnap(pan, dist3D?)`, `onCracklePop(pan, dist3D?)`, `onSalute(pan, dist3D, weight)` per `contracts/types-and-events.md`), `LODState` (per `data-model.md` `LODState`), and `EngineStats` (per `data-model.md` `EngineStats`), keeping `FireworkTypeId` at the 10 classic values for Phase 1
- [X] T005 [P] Export shared helpers `rand`, `pick`, `pickVivid`, `jitterRgb`, and `getComplementary` from `src/engine/presets.ts` and replace duplicated `ascentStyle` union with `AscentStyle` from `src/types.ts`

**Checkpoint**: `PATH="$HOME/.local/node/bin:$PATH" npm run build` passa sem erros; fundação pronta para `US1`.

---

## Phase 3: User Story 1 — Shaders de Fumaça, LUT Térmica e Acústica 3D (Fase 1: M2, M1, M11, M12) 🎯 MVP

**Goal**: Entregar ganho imediato de ALU na fumaça (`M2`), curvas térmicas reais de corpo negro (`M1`), propagação acústica 3D com pool de 16 slots (`M11`) e sintetizadores `whistle`/`salute` (`M12`).

**Independent Test**: Executar `quickstart.md §2` (`npm run build`, `npm test`, validação visual de fumaça/cores e atraso/LPF/pool de áudio no Chrome e Firefox Linux).

### Tests for User Story 1 ⚠️

> **NOTE**: Escrever antes da implementação e confirmar falha inicial antes de codificar.

- [X] T006 [P] [US1] Write unit tests for `buildThermalGradientLUT()` (`256×8` dimensions, rows `0..7` bounds, row `0` alpha `=== 0`, row `4` smoothstep shift weight, no `NaN`) in `tests/unit/lut.test.ts`
- [X] T007 [P] [US1] Write unit tests for acoustic helpers `computeDelay(dist3D)` and `computeAirAbsorptionHz(dist3D)` (monotonicity, clamp bounds `[0.02, ...]`, `[1400, 14000]`) in `tests/unit/audio-acoustics.test.ts`

### Implementation for User Story 1

- [X] T008 [US1] **M2**: Rewrite `SMOKE_VERTEX_SHADER` (`aBurn`, `vBurn`, `camRight`/`camUp` billboard world position) and `SMOKE_FRAGMENT_SHADER` (`uSmokeNoiseTex`, 2 `texture2D` lookups replacing 8 `fbm()` passes, *Controlled Additive Blending*, `totalLight <= 0.002 -> discard`, `smokeColor <= 0.52`) in `src/engine/shaders.ts`
- [X] T009 [US1] **M2**: Add `createSmokeNoiseTexture(256)` (`R` base FBM 4, `G` domain-warped FBM 8, `B` FBM 16, `RepeatWrapping`, `LinearFilter`, no mipmaps), `burn: Float32Array` in `SmokeBuffers`, `smokeBurnAttr`, `CustomBlending` (`One` / `OneMinusSrcAlpha`, `premultipliedAlpha: false`), `uSmokeNoiseTex`, and `dispose()` cleanup in `src/engine/SceneRenderer.ts`
- [X] T010 [US1] **M2**: Compute `smb.burn[i] = 0.85 * Math.exp(-14.0 * u)` (per `data-model.md` `SmokePool` burn decay) inside `writeGpuBuffers()` in `src/engine/FireworkEngine.ts`
- [X] T011 [P] [US1] **M1**: Add `LUT_WIDTH = 256`, `LUT_HEIGHT = 8`, and `buildThermalGradientLUT(): THREE.DataTexture` (rows `0..7` per `01-fase-1-shaders-e-audio.md`) in `src/engine/presets.ts`
- [X] T012 [US1] **M1**: Add `aLifeCurve` (`vec2`) and `uGradientLUT` with `pyrotechnicComplement()` for row `4` (`Peony` `shiftTips`) in `SPARK_VERTEX_SHADER` and `SPARK_FRAGMENT_SHADER` inside `src/engine/shaders.ts`
- [X] T013 [US1] **M1**: Wire `gradientLutTex`, `lifeCurve: Float32Array`, `sparkLifeCurveAttr` (`itemSize = 2`, `addUpdateRange`), `uGradientLUT`, and `dispose()` cleanup in `src/engine/SceneRenderer.ts`
- [X] T014 [US1] **M1**: Remove `endR/endG/endB`, add `curveId` and `shedCurveId` (`Uint8Array` per `data-model.md` `SparkPool.curveId` / `SparkPool.shedCurveId`), update `spawnSpark`, `removeSpark`, all 10 classic burst generators (using the exact `curveId` mapping table in `01-fase-1-shaders-e-audio.md`), and `writeGpuBuffers()` (`(curveId + 0.5) / 8.0`) in `src/engine/FireworkEngine.ts`
- [X] T015 [US1] **M11 & M12**: Export pure `computeDelay(dist3D)` and `computeAirAbsorptionHz(dist3D)`, implement partitioned `16`-slot `PanSlot` pool (`0..7` long, `8..15` short per `data-model.md` `PanSlot` and `contracts/types-and-events.md`), migrate `onBurst` to `dist3D`, add `whistle` synthesis scaled by `flightTimeSec` (`clamp(flightTimeSec ?? 0.72, 0.50, 1.35)`), add `onSalute(pan, dist3D, weight)`, and clean up slots in `dispose()` in `src/audio/FireworkAudio.ts`
- [X] T016 [US1] **M11 & M12**: Import `FireworkAudioEvents` from `src/types.ts`, pass zero-GC Euclidean `dist3D` from `camera.position` to `onBurst`, `onCrossetteSnap`, and `onCracklePop`, and pass `flightTime` to `onLaunch(pan, ascentStyle, flightTime)` in `src/engine/FireworkEngine.ts`
- [X] T017 [US1] **GATE FASE 1**: Run `PATH="$HOME/.local/node/bin:$PATH" npm test`, `PATH="$HOME/.local/node/bin:$PATH" npm run build`, and verify `quickstart.md §2` (`M2`, `M1`, `M11`, `M12`, `INV-01`–`INV-09`) in Chrome and Firefox Linux

**Checkpoint**: Fase 1 concluída e validada (`MVP` de shaders e áudio pronto).

---

## Phase 4: User Story 2 — Modularização Zero-GC e LOD Adaptativo (Fase 2: M13)

**Goal**: Decompor o monolito `src/engine/FireworkEngine.ts` (1.904 linhas → orquestrador `≤ 280` linhas) em `pools/`, `systems/` e `bursts/`, eliminar a dívida de GC (`D12`) e proteger o frame rate via `AdaptiveLOD`.

**Independent Test**: `FireworkEngine.ts ≤ 280` linhas, zero alocações nos loops quentes, testes Vitest (`adaptive-lod`, `spark-pool`) passando e os 10 fogos clássicos idênticos ao baseline.

### Tests for User Story 2 ⚠️

- [X] T018 [P] [US2] Write unit tests for `AdaptiveLOD` (`EMA_ALPHA = 0.1`, threshold `0.022 s`, critical `0.036 s`, floor `0.45` per `data-model.md` `LODState.scale`, fill threshold `0.80`, asymmetric response `0.25`/`0.04`) in `tests/unit/adaptive-lod.test.ts`
- [X] T019 [P] [US2] Write unit tests for `SparkPool` (positional `spawn()`, `set*` modifiers, `swap-remove O(1)` copying every array, `onReleaseRibbon` called exactly once including when `i === last`, per `data-model.md` `SparkPool.ribbonId`) in `tests/unit/spark-pool.test.ts`

### Implementation for User Story 2

- [X] T020 [P] [US2] Create `src/engine/pools/SparkPool.ts` with pre-allocated SoA arrays (`SparkPool.curveId`, `SparkPool.shedCurveId`, `SparkPool.flutterAmp`, `SparkPool.flutterFreq`, `SparkPool.flickerMode`, `SparkPool.behavior` constants `0..4`, `SparkPool.popsRemaining`, and `SparkPool.ribbonId` defaulting to `-1`, per `data-model.md`), positional zero-GC `spawn(...)` + `setFlicker`/`setTrail`/`setBehavior`/`setFlutter`/`setRibbon`/`setPan`, and safe `onReleaseRibbon` inside `remove(i)`
- [X] T021 [P] [US2] Create `src/engine/pools/SmokePool.ts` (with `writeTo` computing `burn`) and `src/engine/pools/FlashPool.ts` per `contracts/engine-subsystems.md`
- [X] T022 [P] [US2] Create `src/engine/systems/AdaptiveLOD.ts` implementing `LODState.emaDt`, `LODState.scale`, and `LODState.sparkFillRatio` (per `data-model.md`) with `update()`, `scaleCount()`, and `scaleShedRate()`
- [X] T023 [P] [US2] Create `src/engine/systems/LightManager.ts` managing up to `MAX_DYNAMIC_LIGHTS = 10` strongest active lights + rockets per `contracts/engine-subsystems.md`
- [X] T024 [US2] Create `src/engine/systems/RocketSystem.ts` preserving exact analytic parabola (`INV-05`), wobble `sin(π*progress)`, sub-stepped launch trail, `onLaunch(pan, ascentStyle, flightTime)`, and `'none'` ground-trigger bypass placeholder for `mine`
- [X] T025 [US2] Create `src/engine/bursts/index.ts` defining `BurstContext` (with scratch `tmpQuat`, `tmpEuler`, `tmpVec`, `tmpAx1`, `tmpAx2`), `BurstParams`, `BurstGenerator`, and initial `BURST_REGISTRY` for the 10 classic types
- [X] T026 [P] [US2] Extract `peony`, `chrysanthemum`, `willow`, `brocade`, and `kamuro` into `src/engine/bursts/classic.ts` using zero-GC `SparkPool.spawn` + `ctx.scaleCount`/`ctx.scaleShedRate`
- [X] T027 [P] [US2] Extract `palm`, `pistil`, and `strobe` into `src/engine/bursts/structural.ts` using zero-GC `SparkPool.spawn` + `ctx.scaleCount`/`ctx.scaleShedRate`
- [X] T028 [P] [US2] Extract `crossette` (zero-GC `triggerCrossetteSplit` using `ctx.tmpVec`, `ctx.tmpAx1`, `ctx.tmpAx2` — resolves `D12`) and `crackling` into `src/engine/bursts/secondary.ts`
- [X] T029 [US2] Create `src/engine/systems/PhysicsSystem.ts` encapsulating implicit quadratic drag (`1 + 0.95 * lifeRatio`), secondary stage triggers, and `shedRate` emission (using scratch vectors)
- [X] T030 [US2] Refactor `src/engine/FireworkEngine.ts` into a thin orchestrator (`≤ 280` lines) delegating to `pools/`, `systems/`, and `bursts/`, exposing `getStats(): EngineStats` (per `data-model.md` `EngineStats`) and optional `{ forceCpu?: boolean }`
- [X] T031 [US2] Wire `?cpu=1` (passing `{ forceCpu }` to both `SceneRenderer` and `FireworkEngine`, per `contracts/types-and-events.md`, so TF VRAM is skipped when forced to CPU) and `?debug=1` discreet `EngineStats` overlay (updated at `~4 Hz`, `pointer-events: none`, no DOM created without `?debug=1`, per `data-model.md` URL flags) plus `beforeunload` `dispose()` in `src/main.ts`
- [X] T032 [US2] Verify `M13` checkpoint: run `PATH="$HOME/.local/node/bin:$PATH" npm test`, `PATH="$HOME/.local/node/bin:$PATH" npm run build`, confirm `FireworkEngine.ts ≤ 280` lines, and verify visual parity of the 10 classic fireworks

**Checkpoint**: Arquitetura modular zero-GC + LOD pronta para receber `M6–M9` e Fase 3.

---

## Phase 5: User Story 3 — Física Orgânica e Novos Efeitos Pirotécnicos (Fase 2: M6, M7, M8, M9 + Sidebar)

**Goal**: Substituir turbulência senoidal por `CurlField3D` livre de divergência (`M6`), adicionar vento estratificado e `falling-leaves` (`M7`), adicionar `ring`, `heart`, `saturn` (`M8`), `multibreak`, `timerain`, `mine` (`M9`), e atualizar `Sidebar.ts` para 17 presets (`1–0, Q–U`).

**Independent Test**: Executar `quickstart.md §3` (testes Vitest `curl-field` com divergência `< 0.05`, todos os 17 presets e atalhos `1–0, Q–U` funcionando em `1280×720`, `timerain` com `whistle` sincronizado e `mine` saindo do solo).

### Tests for User Story 3 ⚠️

- [X] T033 [P] [US3] Write unit tests for `CurlField3D` (fixed 6 curl derivatives, mean absolute divergence `< 0.05`, normalized mean magnitude `≈ 1.0`, periodic wrap boundaries, trilinear continuity, zero `NaN`, temporal scroll) in `tests/unit/curl-field.test.ts`

### Implementation for User Story 3

- [X] T034 [US3] **M6**: Create `src/engine/CurlField3D.ts` (`CURL_GRID_SIZE = 32`, exact 6 partial derivatives correcting `D2`, normalized magnitude `1.0`, zero-GC periodic trilinear `sample()`, `getData(): Float32Array`, and `createData3DTexture(): THREE.Data3DTexture` per `data-model.md` `CurlField3D.data`)
- [X] T035 [US3] **M6 & M7**: Integrate `CurlField3D.sample()`, altitude-stratified wind (`clamp(0.4 + 0.035 * y, 0.4, 2.2)`), and anisotropic `flutter` (`flutterAmp > 0.01`) into `src/engine/systems/PhysicsSystem.ts` and `src/engine/pools/SmokePool.ts`
- [X] T036 [US3] **M7–M9**: Extend `FireworkTypeId` (10→17: `falling-leaves`, `ring`, `heart`, `saturn`, `multibreak`, `timerain`, `mine` per `data-model.md` `FireworkTypeId`) and `AscentStyle` (add `'none'` per `data-model.md` `AscentStyle`) in `src/types.ts`
- [X] T037 [US3] **M7–M9**: Add the 7 new presets in `src/engine/presets.ts` with canonical `FireworkPreset.shortcut` (`Q–U`), `accentHex`, `FireworkPreset.boomWeight`, and `FireworkPreset.ascentStyle` (`multibreak: 'thick-gold'`, `timerain: 'whistle'`, `mine: 'none'`, per `data-model.md` and `02-fase-2-arquitetura-fisica-e-efeitos.md`)
- [X] T038 [P] [US3] **M7**: Create `src/engine/bursts/leaves.ts` implementing `burstFallingLeaves` (`flutterAmp: 2.5..5.5`, `flutterFreq: 6..12`, `gravScale: 0.28`, `linDrag: 1.45`)
- [X] T039 [P] [US3] **M8**: Create `src/engine/bursts/patterns.ts` implementing `frontBiasedOrientation` (`tiltMaxRad = 0.55`, `heart` `maxRollRad = 0.22`), `burstRing`, `burstHeart`, and `burstSaturn`
- [X] T040 [P] [US3] **M9**: Create `src/engine/bursts/ground.ts` implementing `burstMine` (cone `thetaMax = 0.38 rad`, `bottomY`, `onSalute`)
- [X] T041 [US3] **M9**: Add `burstMultiBreak`, `triggerNextMultiBreak` (final break calls `onSalute`), `burstTimeRain`, and `triggerTimeRainPop` (with optional `ctx.stateless` routing ready for `M5`) in `src/engine/bursts/secondary.ts`
- [X] T042 [US3] **M9**: Wire `BEHAVIOR_TIMERAIN` (decrement `popsRemaining` & re-arm `triggerTime += 0.22 * rand(0.85, 1.15)`) and `BEHAVIOR_MULTIBREAK` in `src/engine/systems/PhysicsSystem.ts`, and verify `'none'` instant ground detonation in `src/engine/systems/RocketSystem.ts`
- [X] T043 [US3] Register all 7 new burst generators in `BURST_REGISTRY` inside `src/engine/bursts/index.ts` (exhaustive `Record<FireworkTypeId, BurstGenerator>`)
- [X] T044 [P] [US3] Update `src/ui/Sidebar.ts` with 7 new inline SVGs (`FIREWORK_ICONS` per `02-fase-2-arquitetura-fisica-e-efeitos.md`) and case-insensitive shortcut matching (`preset.shortcut.toLowerCase() === e.key.toLowerCase()`)
- [X] T045 [P] [US3] Update shortcut hint to `Teclas 1–0, Q–U` in `index.html` and compact card spacing for 17 presets on `720px` height viewports in `src/style.css`
- [X] T046 [US3] **GATE FASE 2**: Run `PATH="$HOME/.local/node/bin:$PATH" npm test`, `PATH="$HOME/.local/node/bin:$PATH" npm run build`, and verify `quickstart.md §3` (`M13`, `M6`, `M7`, `M8`, `M9`, 17 presets/shortcuts) in Chrome and Firefox Linux

**Checkpoint**: Fase 2 concluída e validada (17 fogos completos, física Curl 3D e LOD ativo).

---

## Phase 6: User Story 4 — Compactação CPU→GPU e Simulação GPU Transform Feedback (Fase 3: M14, M3)

**Goal**: Reduzir o upload do caminho CPU/fallback para `56 B/faísca` (`M14`) e habilitar simulação de até `200.000` faíscas sem sub-emissores na GPU via WebGL2 Transform Feedback *ping-pong* (`M3`) com fallback automático transparente.

**Independent Test**: Abrir `./dev.sh?cpu=1&debug=1` (`mode: 'cpu'`) e `./dev.sh?debug=1` (`mode: 'gpu-tf'`), confirmar `gl.getError() === 0`, bloom/AgX/fumaça preservados após `renderer.state.reset()`.

### Implementation for User Story 4

- [X] T047 [US4] **M14**: Replace `aColor`/`aHeat` with normalized `aColorHeat` (`vec4` from `Uint8Array(MAX_SPARKS * 4)`, `normalized = true`; keep `aAlpha` in `Float32`) in `src/engine/shaders.ts`, `src/engine/SceneRenderer.ts` (remove `sparkColorAttr`/`sparkHeatAttr`), and `writeGpuBuffers()` in `src/engine/FireworkEngine.ts` (per `contracts/gpu-and-shaders.md` §2.2)
- [X] T048 [US4] **M3**: Add `#version 300 es` shaders `SPARK_TF_VERTEX_SHADER` (24-float layout preserving all 6 `out` varyings, M6 curl, M7 wind shear), `SPARK_TF_FRAGMENT_SHADER`, `GPU_SPARK_RENDER_VS` (`INV-03` `streakTime` & `INV-04` sub-pixel floor), and `GPU_SPARK_RENDER_FS` (M1 LUT + AgX core/halo) in `src/engine/shaders.ts`
- [X] T049 [US4] **M3**: Create `src/engine/GpuSparkSystem.ts` with `isSupported(renderer)`, ping-pong VAOs/VBOs (`GPU_MAX_SPARKS = 200_000`, `24 floats / 96 B` per `data-model.md` `GpuSparkSystem` and `contracts/gpu-and-shaders.md` §2.3), `staging: Float32Array(8192 * 24)`, wrap-split `gl.bufferSubData(target, dstByteOffset, srcData, srcOffset, length)`, native `gl.texImage3D` (`RGBA32F`/`RGBA16F`/`RGBA8` fallback) from `CurlField3D.getData()`, native `lutGlTex`, `step()` calling `renderer.state.reset()`, `GpuSparkRenderPass extends Pass` (`postprocessing@6.39.6`, `needsSwap = false`, `renderer.setRenderTarget(inputBuffer)`, `renderer.state.reset()`), and full `dispose()`
- [X] T050 [US4] **M3**: Accept optional `{ forceCpu?: boolean }` in `SceneRenderer` constructor (skipping TF init and `38.4 MB` VRAM allocation when `true`), integrate `GpuSparkSystem` and `GpuSparkRenderPass` between `RenderPass` and `EffectPass`, and chain `dispose()` in `src/engine/SceneRenderer.ts`
- [X] T051 [US4] **M3**: Route simple stars/trail sub-sparks (`shedRate === 0`, `behavior === NONE`, `flutterAmp === 0`, `ribbonId < 0`) via `ctx.gpuSparks?.queueSpawn(...)` while keeping mother stars (`MAX_MOTHER_STARS = 4096`) on CPU in `src/engine/FireworkEngine.ts`, `src/engine/systems/PhysicsSystem.ts`, and `src/engine/bursts/*`

**Checkpoint**: Tanto `?cpu=1&debug=1` (CPU+`M14`) quanto `?debug=1` (`gpu-tf`) operam sem erros WebGL2 nem regressão de bloom/AgX.

---

## Phase 7: User Story 5 — Fitas Contínuas e Micro-estalos Analíticos (Fase 3: M4, M5)

**Goal**: Substituir pontilhado em arcos de `willow`/`kamuro`/`palm` por fitas contínuas (`M4`) e descarregar micro-faíscas de `crackling`/`timerain` em avaliação analítica `Stateless` (`M5`).

**Independent Test**: Reciclar fitas disparando `kamuro` → `willow` em lados opostos sem linhas cruzando o céu; verificar micro-estalos idênticos em 60 Hz e 120/144 Hz (`INV-03`).

### Implementation for User Story 5

- [X] T052 [P] [US5] **M4**: Add `RIBBON_VERTEX_SHADER` (tangent guard `lenT > 1e-4`, `INV-04` min width, `uGradientLUT`) and `RIBBON_FRAGMENT_SHADER` in `src/engine/shaders.ts`
- [X] T053 [US5] **M4**: Create `src/engine/RibbonRenderer.ts` (`MAX_RIBBONS = 1200`, `RIBBON_NODES = 14`, `SAMPLE_INTERVAL = 0.025 s`, free-list `Int16Array`, pre-filling all `14` nodes with `(x, y, z)` in `allocate()` per `data-model.md` `RibbonRenderer.nodePos`, `pushSample`, `release`, `writeGpuBuffers`, `dispose`)
- [X] T054 [US5] **M4**: Mount `ribbonMesh` (`renderOrder = 2`, `AdditiveBlending`, `DoubleSide`, `depthWrite: false`, `depthTest: false`) in `src/engine/SceneRenderer.ts`, wire `sparks.onReleaseRibbon` in `src/engine/FireworkEngine.ts`, and call `ribbons.pushSample` inside `src/engine/systems/PhysicsSystem.ts`
- [X] T055 [US5] **M4**: Enable ribbons and lower `shedRate` from real baselines (`willow: 30→10`, `kamuro: 40→14`, `palm leader: 58→18`, `palm follower: 30→10`, resolving `D3`) in `src/engine/bursts/classic.ts` and `src/engine/bursts/structural.ts`
- [X] T056 [P] [US5] **M5**: Add `STATELESS_SPARK_VS` (`precision highp float`, closed-form `exp(-k*t)` position + analytical velocity for `INV-03`, reusing `SPARK_FRAGMENT_SHADER`) in `src/engine/shaders.ts`
- [X] T057 [US5] **M5**: Add `StatelessSparkSystem` (`MAX_STATELESS = 16_000`, `17 floats = 68 B/spark`, `~1.04 MiB` VRAM, ring cursor + `addUpdateRange`, `StatelessSparkSystem.aTiming`, `StatelessSparkSystem.aPhys`, and `StatelessSparkSystem.aVisual` per `data-model.md` and `contracts/gpu-and-shaders.md` §2.5, `renderOrder = 3`, `dispose()`) in `src/engine/SceneRenderer.ts`
- [X] T058 [US5] **M5**: Route micro-sparks in `triggerCrackleBurst` and `triggerTimeRainPop` to `ctx.stateless?.spawn(...)` with `SparkPool` fallback in `src/engine/bursts/secondary.ts` and report `ribbons`/`stateless` counts in `FireworkEngine.getStats()`

**Checkpoint**: Ribbons contínuos sem artefatos de reciclagem e micro-estalos stateless ativos.

---

## Phase 8: User Story 6 — Plano de Água Noturno e *Soft Particles* Analíticas (Fase 3: M10)

**Goal**: Oferecer plano de água noturno opcional com reflexos ondulados e suavização analítica em `WATER_Y` (zero feedback loop WebGL2), sempre desligado por padrão em todo carregamento.

**Independent Test**: Executar `quickstart.md §4` item 6 (inicia `false`, liga/desliga via sidebar sem atalho extra, volta a `false` após reload, zero erros WebGL).

### Implementation for User Story 6

- [X] T059 [P] [US6] **M10**: Add `WATER_VS`, `WATER_FS` (procedural ripple normal, Schlick Fresnel, dynamic light reflection over `uLightPos`/`uLightColor`, `totalLight <= 0.002 -> discard`) and analytical soft-intersection fade (`uWaterEnabled`, `uWaterY`, `uSoftScale`) in `src/engine/shaders.ts`
- [X] T060 [US6] **M10**: Create `waterMesh` (`PlaneGeometry` at `y = -2.0`, `renderOrder = -1`, `visible = false` by default), wire `setWaterEnabled(enabled: boolean)` updating `uWaterEnabled` across smoke/spark materials (no `DepthTexture` read inside `RenderPass`, resolving `D11`), and dispose `waterGeo`/`waterMat` in `src/engine/SceneRenderer.ts`
- [X] T061 [P] [US6] **M10**: Add discreet "Reflexo / Horizonte" toggle button (no keyboard shortcut, no `localStorage`, always starts `false` per `spec.md` `RF-09`) in `index.html`, `src/style.css`, and `SidebarCallbacks.onToggleWater` in `src/ui/Sidebar.ts`
- [X] T062 [US6] **M10**: Connect `onToggleWater` in `src/main.ts` to `sceneRenderer.setWaterEnabled(enabled)`

**Checkpoint**: Camada de água opcional funcional e reversível sem alterar o céu preto padrão.

---

## Phase 9: Polish & Cross-Cutting Verification (Gate Final Fase 3)

**Purpose**: Auditoria final de invariantes, zero-GC, memória GPU, bundle de produção e validação completa nos navegadores alvo.

- [X] T063 Audit zero-GC compliance across `src/engine/systems/PhysicsSystem.ts`, `src/engine/pools/SmokePool.ts`, `src/engine/pools/FlashPool.ts`, `src/engine/CurlField3D.ts`, `src/engine/FireworkEngine.ts`, and `src/engine/bursts/secondary.ts` (confirm zero `new`, `.clone()`, or object literals inside hot loops — `INV-02`)
- [X] T064 Audit `dispose()` chain in `src/engine/SceneRenderer.ts`, `src/engine/GpuSparkSystem.ts`, `src/engine/RibbonRenderer.ts`, and `src/audio/FireworkAudio.ts` ensuring every procedural texture, VBO, VAO, TF, program, geometry, material, and audio slot is released
- [X] T065 [P] Run full validation: `PATH="$HOME/.local/node/bin:$PATH" npm test`, `PATH="$HOME/.local/node/bin:$PATH" npm run build`, inspect `dist/` (only `index.html`, `.js`, `.css` — `INV-09`), and execute `quickstart.md §4` in Chrome and Firefox Linux
- [X] T066 [P] Update `AGENTS.md` to reflect the modular `src/engine/` layout, 17 presets (`1–0, Q–U`), Vitest `npm test` command, `?debug=1`/`?cpu=1` flags, and optional water toggle

---

## Dependencies & Execution Order

### Phase Dependencies

```mermaid
flowchart LR
  P1["Phase 1: Setup"] --> P2["Phase 2: Foundational"]
  P2 --> US1["Phase 3: US1 (Fase 1: M2, M1, M11, M12)"]
  US1 --> US2["Phase 4: US2 (Fase 2: M13)"]
  US2 --> US3["Phase 5: US3 (Fase 2: M6–M9 + UI)"]
  US3 --> US4["Phase 6: US4 (Fase 3: M14, M3)"]
  US4 --> US5["Phase 7: US5 (Fase 3: M4, M5)"]
  US5 --> US6["Phase 8: US6 (Fase 3: M10)"]
  US6 --> P9["Phase 9: Polish & Final Gate"]
```

- **Phase 1 → Phase 2**: Bloqueantes globais.
- **US1 (Fase 1 Gate)** → obrigatório antes de **US2** (conforme `spec.md` §4).
- **US2 (M13)** → obrigatório antes de **US3 (`M6–M9`)** e Fase 3 (`M14`, `M3`, `M4`).
- **US3 (Fase 2 Gate)** → obrigatório antes de **US4 (`M14`, `M3`)**.
- **US4 (`M14`, `M3`)**, **US5 (`M4`, `M5`)** e **US6 (`M10`)** executam em ordem recomendada; `US6` (`M10`) é tecnicamente independente de `M3–M5` após `M2` se houver execução paralela.

### Parallel Opportunities

- **Phase 1**: `T002` e `T003` em paralelo após `T001`.
- **Phase 3 (`US1`)**: `T006` e `T007` (testes) em paralelo; `T011` em paralelo com `T008–T010`.
- **Phase 4 (`US2`)**: `T018`, `T019` (testes) em paralelo; `T020`, `T021`, `T022`, `T023` (pools/sistemas) em paralelo; `T026`, `T027`, `T028` (bursts) em paralelo.
- **Phase 5 (`US3`)**: `T038`, `T039`, `T040` (novos bursts) em paralelo; `T044` e `T045` (UI/HTML/CSS) em paralelo.
- **Phase 7 (`US5`)**: `T052` (ribbon shaders) e `T056` (stateless shader) em paralelo.
- **Phase 8 (`US6`)**: `T059` (shaders) e `T061` (UI toggle) em paralelo.
- **Phase 9**: `T065` e `T066` em paralelo após auditorias `T063–T064`.

---

## Parallel Example: User Story 2 (`M13`)

```bash
# Testes primeiro em paralelo:
T018: "tests/unit/adaptive-lod.test.ts"
T019: "tests/unit/spark-pool.test.ts"

# Pools e sistemas independentes em paralelo:
T020: "src/engine/pools/SparkPool.ts"
T021: "src/engine/pools/SmokePool.ts & FlashPool.ts"
T022: "src/engine/systems/AdaptiveLOD.ts"
T023: "src/engine/systems/LightManager.ts"

# Geradores clássicos em paralelo após T025 (bursts/index.ts):
T026: "src/engine/bursts/classic.ts"
T027: "src/engine/bursts/structural.ts"
T028: "src/engine/bursts/secondary.ts"
```

---

## Implementation Strategy

### MVP First (Gate 1 — US1)

1. Complete **Phase 1 (Setup)** + **Phase 2 (Foundational)**
2. Complete **Phase 3 (US1: `M2 → M1 → M11 → M12`)**
3. **STOP and VALIDATE** using `quickstart.md §2` (`npm test` + `npm run build` + Chrome/Firefox)

### Incremental Delivery (Gates 2 & 3)

4. Complete **Phase 4 (US2: `M13`)** + **Phase 5 (US3: `M6 → M7 → M8 → M9`)** → **Gate 2** (`quickstart.md §3`)
5. Complete **Phase 6 (US4: `M14 → M3`)** + **Phase 7 (US5: `M4 → M5`)** + **Phase 8 (US6: `M10`)** + **Phase 9 (Polish)** → **Gate 3** (`quickstart.md §4`)

---

## Notes

- Todo novo código/identificador/comentário em inglês; textos de UI e documentação em `pt-BR` (`AGENTS.md`).
- Sempre executar `PATH="$HOME/.local/node/bin:$PATH" npm run build` após cada etapa significativa.
- Respeitar estritamente `renderer.state.reset()` (`M3`), pré-preenchimento dos `14` nós (`M4`), `normalized = true` em `aColorHeat` (`M14`), `wrap` periódico `256×256` (`M2`), `tiltMaxRad = 0.55` (`M8`) e *soft intersection* analítica sem `DepthTexture` no `RenderPass` (`M10`).
