---

description: "Task list for 002-fix-fireworks-realism implementation"
---

# Tasks: Correção de Bugs, Realismo Visual e Diferenciação dos Fogos

**Input**: Design documents from `specs/002-fix-fireworks-realism/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/shaders-and-gpu.md](./contracts/shaders-and-gpu.md), [contracts/burst-parameters.md](./contracts/burst-parameters.md), [quickstart.md](./quickstart.md)

**Tests**: Incluídos conforme solicitado explicitamente em `FR-019` e `SC-008` da especificação (`tests/unit/`).

**Organization**: Tarefas agrupadas por User Story (`US1`–`US5`) para implementação, validação e entrega independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos distintos, sem dependência em tarefa incompleta)
- **[Story]**: User Story correspondente (`[US1]`–`[US5]`)
- Todos os caminhos são relativos à raiz do repositório.

---

## Phase 1: Setup (Baseline & Verification)

**Purpose**: Confirmar estado atual de build/testes antes de iniciar as correções.

- [X] T001 Confirm baseline build and unit tests pass (`PATH="$HOME/.local/node/bin:$PATH" npm run build && PATH="$HOME/.local/node/bin:$PATH" npm test`) matching `package.json`

---

## Phase 2: Foundational (Shared Prerequisites)

**Purpose**: Contratos e campos compartilhados exigidos por múltiplas User Stories.

**⚠️ CRITICAL**: Concluir antes de iniciar as fases das User Stories.

- [X] T002 [P] Update `getComplementary` (`rgb.b < 0.45` → `rgb.b < 0.62`) and `resolveShellColors` defaults for `timerain` in `src/engine/presets.ts` per `contracts/burst-parameters.md` (`B3`, `Q2`)
- [X] T003 [P] Add `SparkPool.paletteId` (`Uint8Array` defaulting to `0` and synced in `remove(i)` swap-remove) plus palette index helpers in `src/engine/pools/SparkPool.ts` per `data-model.md` (`SparkPool.paletteId`, `B6`)
- [X] T004 [P] Add optional `onMineLaunch?(pan: number, dist3D: number, weight?: number): void` to `FireworkAudioEvents` in `src/types.ts` per `data-model.md` (`FireworkAudioEvents.onMineLaunch?`, `B18`)

**Checkpoint**: Fundação pronta — User Stories podem avançar.

---

## Phase 3: User Story 1 - Simulação Completa em Aceleração Gráfica Consistente (Priority: P1) 🎯 MVP

**Goal**: Restaurar compilação WebGL2 Transform Feedback (`B1`), paridade espacial/temporal do campo Curl (`B2`) e recorte de água uniforme nas camadas GPU/Ribbon (`B8`).

**Independent Test**: Abrir `/?debug=1` em navegador WebGL2 (ou Brave Headless) e confirmar `0` erros/avisos de compilação, modo `gpu-tf` ativo com `gpu > 0`, deriva de turbulência equivalente à de `/?cpu=1` e recorte de água suave em todas as camadas.

### Tests for User Story 1

- [X] T005 [P] [US1] Create static GLSL shader contract tests for `SPARK_TF_VERTEX_SHADER` (`precision highp sampler3D;`, `uCurlGridSize`), `GPU_SPARK_RENDER_FS` (`uWaterEnabled`, `uWaterY`, `uSoftScale`), `RIBBON_FRAGMENT_SHADER` (`uWaterEnabled`), and `pyrotechnicComplement` in `tests/unit/shaders-contract.test.ts` per `contracts/shaders-and-gpu.md` (`B1`, `B2`, `B3`, `B8`, `B19`) (static GLSL contract checks in Node; real WebGL2 compilation is validated in T029)

### Implementation for User Story 1

- [X] T006 [US1] Update `SPARK_TF_VERTEX_SHADER` (`precision highp sampler3D;` and `uCurlGridSize` division), `GPU_SPARK_RENDER_VS`/`GPU_SPARK_RENDER_FS` (`vWorldY`, `uWaterEnabled`, `uWaterY`, `uSoftScale`), `RIBBON_VERTEX_SHADER`/`RIBBON_FRAGMENT_SHADER` (`vWorldY`, `uWaterEnabled`, `uWaterY`, `uSoftScale`), and `SPARK_FRAGMENT_SHADER` (`pyrotechnicComplement` `c.b < 0.62`) in `src/engine/shaders.ts` per `contracts/shaders-and-gpu.md` and `data-model.md` (`GpuSparkSystem.uCurlTex`, `GpuSparkSystem.uCurlGridSize`, `GpuSparkSystem.uWaterEnabled`, `GpuSparkSystem.uWaterY`, `GpuSparkSystem.uSoftScale`)
- [X] T007 [US1] Wire `uCurlGridSize` (`curlField.gridSize`) and water uniforms (`setWaterEnabled(enabled, waterY, softScale)`) in `src/engine/GpuSparkSystem.ts` per `data-model.md` (`GpuSparkSystem.uCurlGridSize`, `GpuSparkSystem.uWaterEnabled`, `GpuSparkSystem.uWaterY`, `GpuSparkSystem.uSoftScale`)
- [X] T008 [US1] Add water uniform propagation to `RibbonRenderer` (`setWaterEnabled(enabled, waterY, softScale)`) in `src/engine/RibbonRenderer.ts` per `contracts/shaders-and-gpu.md` (`B8`) (defensive parity; ribbons remain dormant under Q1=A)
- [X] T009 [US1] Expose `isWaterEnabled(): boolean` and propagate `setWaterEnabled` to `ribbons` and `gpuSparks` in `src/engine/SceneRenderer.ts` per `data-model.md` (`SceneRenderer.waterEnabled`, `SceneRenderer.uWaterEnabled`, `SceneRenderer.uWaterY`, `SceneRenderer.uSoftScale`, `B4`, `B8`)

**Checkpoint**: `US1` funcional e testável de forma independente — `gpu-tf` compila e executa com paridade Curl e água.

---

## Phase 4: User Story 2 - Rastros 100% Granulados em *Willow*, *Palm* e *Kamuro* (Priority: P1)

**Goal**: Eliminar o aspecto de "bastões/lasers lisos" e o despawn súbito em 1 frame (`B5`, `B15`, `B20–B22`) voltando a rastros 100% granulados densos (`Q1=A`) e reforçando a diferenciação *Willow* vs. *Kamuro* (`Q2=A`).

**Independent Test**: Disparar *Willow* (`3`), *Palm* (`5`) e *Kamuro* (`0`) individualmente e em rajada (5+ *Kamuro*); confirmar `rib:0`, textura orgânica granulada, ausência de sumiço súbito em 1 frame e contraste claro entre *Willow* (carvão âmbar escuro sem cintilação) e *Kamuro* (champanhe-prata ultra-denso e cintilante).

### Tests for User Story 2

- [X] T010 [P] [US2] Add unit assertions verifying zero ribbon allocations and expected granular `shedRate`/flicker differentiation for `burstWillow`, `burstKamuro`, and `burstPalm` in `tests/unit/bursts-realism.test.ts` per `contracts/burst-parameters.md` (`B5`, `B20`, `Q1`, `Q2`)

### Implementation for User Story 2

- [X] T011 [P] [US2] Remove `ribbons.allocate`/`setRibbon` in `burstWillow` and `burstKamuro`, restore `shedRate` (`30` / `40`), tune `Willow` (`GOLD_CHARCOAL`, `heat = 0.65`, no flicker, `maxLife = 3.5–4.6`) and `Kamuro` (`count = 280`, `baseSpeed = 33–40`, `quadDrag = 0.125`, `curveId = 3`, glitter `flickerMode = 0.5`) in `src/engine/bursts/classic.ts` per `contracts/burst-parameters.md` (`B5`, `B15`, `B20–B22`, `Q1`, `Q2`)
- [X] T012 [P] [US2] Remove `ribbons.allocate`/`setRibbon` in `burstPalm` and restore dense `shedRate` (`58` leader / `30` bundle) in `src/engine/bursts/structural.ts` per `contracts/burst-parameters.md` (`B5`, `B20–B22`, `Q1`)

**Checkpoint**: `US2` concluída — zero fitas lisas, zero despawn súbito, identidade distinta entre *Willow* e *Kamuro*.

---

## Phase 5: User Story 3 - Fidelidade de Cores, Escala e Estrutura dos Novos Efeitos (Priority: P1)

**Goal**: Corrigir *Saturn* (`B3`, `B17`), *Multi-Break* (`B6`, `Q3=A`), *Mine* com/sem água e áudio (`B4`, `B18`), *Falling Leaves* (`B9`) e distribuição uniforme do *Heart* (`B14`).

**Independent Test**: Disparar *Saturn* (autêntica), *Multi-Break* (Vermelho), *Mine* (água ligada e desligada), *Falling Leaves* (autêntica) e *Heart* (autêntica) confirmando todos os critérios de `SC-003`, `SC-004` e `SC-005`.

### Tests for User Story 3

- [X] T013 [P] [US3] Create `tests/unit/presets-complementary.test.ts` verifying `getComplementary(GOLD_CHAMPAGNE)` returns sapphire blue and `resolveShellColors('saturn', 'authentic')` returns champagne ring + blue core (`B3`, `B19`)
- [X] T014 [P] [US3] Extend `tests/unit/bursts-realism.test.ts` with assertions for `Heart` arc-length spacing uniformity (max/min adjacent distance ratio `< 1.5`) and `Saturn` tilt/trail (`B14`, `B17`, `B19`)

### Implementation for User Story 3

- [X] T015 [P] [US3] Fix `burstSaturn` (use `p.secondary`, enforce minimum `tiltX >= 0.28 rad`, route to `ctx.sparks` with `shedRate = 10`) and replace uniform `burstHeart` sampling with precomputed 256-sample arc-length table (`HEART_ARC_TABLE_X`/`HEART_ARC_TABLE_Y`) in `src/engine/bursts/patterns.ts` per `data-model.md` (`HEART_ARC_TABLE_X`, `HEART_ARC_TABLE_Y`) and `contracts/burst-parameters.md` (`B3`, `B14`, `B17`)
- [X] T016 [P] [US3] Fix `burstMultiBreak` and `triggerNextMultiBreak` to propagate `SparkPool.paletteId` and base RGB on fixed palettes, trigger a single brief white-silver flash on final break (no double flash), and raise `carrier` vertical separation (`vy = 23.0`, `gravScale = 0.25`, `linDrag = 0.08`, `triggerTime = 0.68s`, `maxLife = 0.75s`) in `src/engine/bursts/secondary.ts` per `data-model.md` (`SparkPool.paletteId`) and `contracts/burst-parameters.md` (`B6`, `Q3`)
- [X] T017 [P] [US3] Upgrade `burstFallingLeaves` (`baseSpeed = 26–33`, `quadDrag = 0.145`, `linDrag = 0.92`, `gravScale = 0.42`, `brightness = 1.45–1.80`, `flutterAmp = 3.5–7.0`, `flutterFreq = 5.5–9.5`, warm/varied palette in `authentic`) in `src/engine/bursts/leaves.ts` per `contracts/burst-parameters.md` (`B9`)
- [X] T018 [P] [US3] Implement `onMineLaunch` continuous lift + conical hiss synthesis in `src/audio/FireworkAudio.ts` per `data-model.md` (`FireworkAudioEvents.onMineLaunch?`, `B18`)
- [X] T019 [P] [US3] Increase `burstMine` ejection speed/height (`speed = 40–58`, `gravScale = 0.78`, `linDrag = 0.28`) and switch audio call from `onSalute` to `ctx.audio?.onMineLaunch` in `src/engine/bursts/ground.ts` per `contracts/burst-parameters.md` (`B4`, `B18`)
- [X] T020 [US3] Elevate `mine` spawn Y to `Math.max(bottomY, WATER_Y + 0.55)` when `waterEnabled === true` in `src/engine/systems/RocketSystem.ts` and pass `this.renderer.isWaterEnabled()` from `src/engine/FireworkEngine.ts` per `data-model.md` (`SceneRenderer.waterEnabled`, `B4`)

**Checkpoint**: `US3` concluída — todos os novos efeitos fiéis à paleta, geometria, altura e compatíveis com água.

---

## Phase 6: User Story 4 - Nitidez de Efeitos Secundários, Fumaça e Diferenciação (Priority: P2)

**Goal**: Eliminar cintilação sincronizada em *stateless* (`B7`), suavizar fumaça central (`B10`), destacar núcleo "coco" da `Palm` (`B11`), preservar pureza cromática da `Peony` (`B16`) e diferenciar *Time Rain* como cortina dourada descendente retardada (`Q2=A`).

**Independent Test**: Disparar *Crackling*, *Time Rain*, *Pistil*, *Heart*, *Ring*, *Palm* e *Peony* (Azul/Verde) e confirmar cintilação assíncrona, fumaça sutil sem lavar núcleos, coco verde visível na `Palm`, *Peony* pura e *Time Rain* claramente distinta de *Crackling*.

### Implementation for User Story 4

- [X] T021 [P] [US4] Replace shared `aTiming.x` strobe phase in `STATELESS_SPARK_VS` with per-spark deterministic seed derived from `aInitVel.xz + aSpawnPos.xy` in `src/engine/shaders.ts` per `contracts/shaders-and-gpu.md` (`B7`)
- [X] T022 [P] [US4] Reduce initial burst `smokePuffs` (`10` kamuro/brocade, `6` mine, `8` others) and `baseAlpha` (`rand(0.08, 0.13)`) in `src/engine/FireworkEngine.ts` per `contracts/burst-parameters.md` (`B10`)
- [X] T023 [P] [US4] Boost `burstPalm` center "coconut" cluster (`maxLife = 1.4–1.9`, `brightness = 1.55`, `size = 0.22–0.32`, `speed = 7.5–13.5`) in `src/engine/bursts/structural.ts` per `contracts/burst-parameters.md` (`B11`)
- [X] T024 [P] [US4] Set `Peony` `curveId = shiftTips ? 4 : 0` (preserve pure chemical color) in `src/engine/bursts/classic.ts` per `contracts/burst-parameters.md` (`B16`)
- [X] T025a [P] [US4] Redesign `burstTimeRain` into a delayed descending golden curtain (`curveId = 1`, `speed = 20–26` with upward bias `dir.y * 0.8 + 0.25`, `gravScale = 1.05`, first pop `1.15–1.55s`, `3–4` pops) in `src/engine/bursts/secondary.ts` per `contracts/burst-parameters.md` (`Q2`)
- [X] T025b [P] [US4] Update `BEHAVIOR_TIMERAIN` pop interval from `0.22s` to `0.28s` in `src/engine/systems/PhysicsSystem.ts` per `contracts/burst-parameters.md` (`Q2`)

**Checkpoint**: `US4` concluída — fumaça equilibrada, estalos orgânicos, *Palm* e *Peony* nítidas e *Time Rain* inconfundível.

---

## Phase 7: User Story 5 - Diagnóstico Limpo e Proteção Contra Regressões (Priority: P3)

**Goal**: Reposicionar `#debug-overlay` para evitar colisão com `#sidebar-toggle` (`B12`) e resetar `statelessHighWater` após o término das micro-faíscas (`B13`).

**Independent Test**: Abrir `/?debug=1`, alternar a barra lateral, disparar `Crackling` e aguardar tela limpa confirmando `0` sobreposição e `stl:0`.

### Implementation for User Story 5

- [X] T026 [P] [US5] Reposition `#debug-overlay` from `top:12px;left:12px` to `bottom:12px;right:12px` in `src/main.ts` per `contracts/burst-parameters.md` (`B12`)
- [X] T027 [P] [US5] Track `statelessMaxEndTime` in `spawnStateless()` and reset `statelessHighWater = 0`, `statelessCursor = 0`, and `statelessGeo.instanceCount = 0` in `commitBuffers()` once expired in `src/engine/SceneRenderer.ts` per `data-model.md` (`SceneRenderer.statelessMaxEndTime`, `B13`)

**Checkpoint**: `US5` concluída — diagnóstico 100% legível e preciso.

---

## Phase 8: Polish & Cross-Cutting Verification

**Purpose**: Verificação completa de build, testes e validação visual frame a frame de ponta a ponta.

- [X] T028 Run full TypeScript check, production build, and unit test suite (`PATH="$HOME/.local/node/bin:$PATH" npm run build && PATH="$HOME/.local/node/bin:$PATH" npm test`) matching `quickstart.md` (`SC-008`)
- [X] T029 Capture and visually inspect frame-by-frame 4×4 contact sheets in Brave Headless covering all 17 fireworks + `Multi-Break` (Red) + `Mine` (water ON) + `Kamuro` barrage + `?debug=1` (`SC-001`–`SC-007`) per `quickstart.md`
- [X] T030 Update `AGENTS.md` (documenting 17 fireworks & active invariants) and append verification status note to `02-relatorio_analise_fogos.md` if applicable

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Sem dependências — início imediato.
- **Phase 2 (Foundational)**: Depende da Phase 1 — bloqueia US1–US5 (principalmente `presets.ts`, `SparkPool.paletteId` e `FireworkAudioEvents.onMineLaunch?`).
- **Phase 3 (US1 — P1)**: Depende da Phase 2 (`T002` antes de `T006` para espelho `pyrotechnicComplement`).
- **Phase 4 (US2 — P1)**: Depende da Phase 2 (independente de US1; recomendável rodar após US1 para máxima densidade GPU ao testar visualmente).
- **Phase 5 (US3 — P1)**: Depende da Phase 2 (`T002` → `T013`/`T015`, `T003` → `T016`, `T004` → `T018`/`T019`) e `T009` (`isWaterEnabled()`) → `T020`.
- **Phase 6 (US4 — P2)**: Depende de `T006` (mesmo arquivo `shaders.ts` para `T021`), `T011`/`T012` (`classic.ts`/`structural.ts` para `T023`/`T024`), `T016` (`secondary.ts` para `T025a`) e `T020` (`FireworkEngine.ts` para `T022`). `T025b` (`PhysicsSystem.ts`) é independente.
- **Phase 7 (US5 — P3)**: `T026` independente; `T027` depende de `T009` (mesmo arquivo `SceneRenderer.ts`).
- **Phase 8 (Polish)**: Depende de US1–US5 concluídas.

### Parallel Opportunities

- **Phase 2**: `T002`, `T003`, `T004` (arquivos distintos).
- **Phase 4**: `T010`, `T011`, `T012` (arquivos distintos).
- **Phase 5**: `T013`, `T014`, `T015`, `T016`, `T017`, `T018`, `T019` (arquivos distintos).
- **Phase 6**: `T021`, `T022`, `T023`, `T024`, `T025a`, `T025b` (após suas dependências de arquivo nas fases anteriores).
- **Phase 7**: `T026`, `T027` (arquivos distintos).

### Parallel Example: User Story 3

```bash
# Rodar em paralelo (todos em arquivos diferentes):
T013: tests/unit/presets-complementary.test.ts
T014: tests/unit/bursts-realism.test.ts
T015: src/engine/bursts/patterns.ts
T016: src/engine/bursts/secondary.ts
T017: src/engine/bursts/leaves.ts
T018: src/audio/FireworkAudio.ts
T019: src/engine/bursts/ground.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Concluir Phase 1 + Phase 2.
2. Concluir Phase 3 (`US1`: `B1`, `B2`, `B8`).
3. Validar `gpu-tf` ativo com zero avisos WebGL2 e paridade Curl.

### Incremental Delivery

1. `Setup + Foundational` → base pronta.
2. `+ US1` → aceleração GPU e paridade de água restauradas.
3. `+ US2` → *Willow*, *Palm* e *Kamuro* realistas sem despawn súbito.
4. `+ US3` → *Saturn*, *Multi-Break*, *Mine*, *Falling Leaves* e *Heart* corrigidos.
5. `+ US4` → estalos independentes, fumaça sutil, *Palm*/*Peony*/*Time Rain* refinados.
6. `+ US5` → diagnóstico `?debug=1` limpo e preciso.
7. `Polish` → build, testes e nova captura frame a frame dos 17 fogos.
