# Implementation Plan: Evolução do PyroLab (M1–M14)

**Branch**: `001-pyrolab-evolution` | **Date**: `2026-12-20` | **Spec**: [spec.md](./spec.md)

**Note**: Este plano consolida as fases 0 e 1 do `/speckit-plan` para todas as 14 melhorias obrigatórias (`M1–M14`) em ordem sequencial com gates entre Fases 1, 2 e 3.

## Summary

Evoluir o **PyroLab** (simulador 3D procedural de fogos de artifício em WebGL2 + HDR/AgX + Web Audio) sem introduzir ativos externos, executando três estágios sequenciais:
- **Fase 1 (`M2 → M1 → M11 → M12`):** textura periódica de fumaça + *Controlled Additive Blending*, LUT 2D térmica/química (`256×8`), acústica física por distância 3D real com pool particionado de `16` slots estéreo e sintetizadores *Whistle* (escala pelo `flightTimeSec`, exclusivo de `timerain`) e *Salute*.
- **Fase 2 (`M13 → M6 → M7 → M8 → M9`):** modularização de `FireworkEngine.ts` (1.904 → `≤ 280` linhas) em `pools/`, `systems/` e `bursts/` zero-GC + `AdaptiveLOD`, campo *Curl Noise 3D* $32^3$ livre de divergência, vento estratificado + *flutter* (`falling-leaves`), *pattern shells* 3D (`ring`, `heart`, `saturn`), `multibreak`, `timerain`, `mine` e atualização da `Sidebar.ts` (17 presets, atalhos `1–0, Q–U`).
- **Fase 3 (`M14 → M3 → M4 → M5 → M10`):** compactação `Uint8Array` normalizado para o caminho CPU/fallback, simulação GPU WebGL2 Transform Feedback *ping-pong* (`200.000` faíscas, 24 floats/faísca, `GpuSparkRenderPass` + `renderer.state.reset()`), *ribbon trails* (`1.200 × 14`), partículas *stateless* analíticas (`16.000`) e plano de água noturno opcional (sempre desligado ao carregar, sem persistência, *soft intersection* analítica sem feedback loop WebGL2).

## Technical Context

**Language/Version**: TypeScript `^5.8.0` (`strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`), GLSL ES 1.00 e `#version 300 es` (WebGL2)

**Primary Dependencies**: Vite `^6.2.0`, Three.js `^0.175.0`, `postprocessing@6.39.6` (verificado em `node_modules/postprocessing/package.json`), Web Audio API nativa

**Storage**: N/A (zero banco de dados; zero persistência em `localStorage` — `waterEnabled` inicia `false` em todo carregamento)

**Testing**: Vitest (a adicionar como `devDependency` para testes unitários de lógica pura: `CurlField3D`, `AdaptiveLOD`, `SparkPool`, `buildThermalGradientLUT`, fórmulas acústicas `M11`), mais `npm run build` e validação visual/sonora manual em Chrome e Firefox (Linux)

**Target Platform**: Navegadores desktop Linux (Chrome e Firefox) com WebGL2 padrão, sem flags experimentais de WebGPU

**Project Type**: Aplicação web SPA single-project (simulador 3D interativo em tempo real, zero ativos externos)

**Performance Goals**: `≥ 60 FPS` em desktop e `≥ 45 FPS` (`emaDt ≤ 22 ms`) em GPUs integradas durante rajadas; `AdaptiveLOD` mantém piso `0.45`; `GPU Transform Feedback` suporta até `200.000` faíscas (`38,4 MB` VRAM)

**Constraints**: Zero ativos externos (`INV-09`), zero-GC nos loops quentes (`INV-02`), WebGL2 puro (`INV-08`), HDR + `ToneMappingMode.AGX` (`INV-01`), UI minimalista (zero telemetria permanente — overlay só com `?debug=1`), fallback CPU+M14 forçável via `?cpu=1`

**Scale/Scope**: 17 tipos de fogos (`1–0`, `Q–U`), 9 paletas químicas, 14 melhorias obrigatórias (`M1–M14`) entregues em 3 gates sequenciais

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

> **Nota sobre `.specify/memory/constitution.md`:** o arquivo contém apenas o template não preenchido do Spec Kit. Os gates abaixo são avaliados contra as regras autoritativas reais do repositório: `AGENTS.md` e `INV-01` a `INV-09` em [`00-invariantes-e-contratos.md`](./00-invariantes-e-contratos.md).

| Gate / Invariante | Pré-Design | Pós-Design | Status |
| :--- | :---: | :---: | :--- |
| `INV-01` Pipeline HDR (`NoToneMapping`) + `BloomEffect` → `ToneMappingEffect(AGX)` | OK | OK (`GpuSparkRenderPass` escreve no `inputBuffer` HDR antes do `EffectPass`; fumaça `≤ 0.52`) | PASS |
| `INV-02` Pools SoA Zero-GC, `swap-remove O(1)` e `addUpdateRange` | Dívida conhecida (`D12`) | Resolvido em `M13` (`SparkPool.spawn` escalar + vetores scratch em `BurstContext`) | PASS |
| `INV-03` Rastros independentes de FPS (`streakTime`) | OK | OK em `M3` (`GPU_SPARK_RENDER_VS`) e `M5` (derivada analítica) | PASS |
| `INV-04` Estabilidade sub-pixel com conservação de energia | OK | OK em `M3`, `M4` e `M5` | PASS |
| `INV-05` Balística exata com alvo clicado | OK | Preservado em `RocketSystem`; `mine` (`ascentStyle: 'none'`) dispara da base | PASS |
| `INV-06` Fumaça invisível (`#000000`) fora de luzes dinâmicas | OK | Preservado em `M2` (`discard` pré-blending aditivo controlado) e `M10` | PASS |
| `INV-07` `FireworkAudioEvents` desacoplado de `src/engine/` | OK | Movido para `src/types.ts` (evita dependência circular pós-`M13`) | PASS |
| `INV-08` Compatibilidade WebGL2 (sem WebGPU) | OK | `M3` verifica `WebGL2RenderingContext` e faz fallback automático p/ CPU+`M14` | PASS |
| `INV-09` Zero ativos externos | OK | Todas as texturas (`smoke`, `LUT`, `curl3D`) e áudios gerados proceduralmente | PASS |
| Convenções `AGENTS.md` (`pt-BR` docs/UI, inglês código, UI minimalista, `npm run build` estrito) | OK | Confirmado (`?debug=1` p/ stats, `M10` default `false`, `tsconfig` estrito) | PASS |

**Resultado do Gate:** **PASS** (nenhuma violação; nenhuma justificativa necessária em *Complexity Tracking*).

## Project Structure

### Documentation (this feature)

```text
specs/001-pyrolab-evolution/
├── spec.md                              # Índice mestre + Clarifications (Session 2026-12-20)
├── 00-invariantes-e-contratos.md        # INV-01..INV-09 e contratos detalhados
├── 01-fase-1-shaders-e-audio.md         # Detalhamento M2, M1, M11, M12
├── 02-fase-2-arquitetura-fisica-e-efeitos.md # Detalhamento M13, M6, M7, M8, M9
├── 03-fase-3-gpu-ribbons-e-cenario.md   # Detalhamento M14, M3, M4, M5, M10
├── plan.md                              # Este arquivo (/speckit-plan)
├── research.md                          # Decisões técnicas consolidadas (Fase 0)
├── data-model.md                        # Entidades, SoA pools e buffers (Fase 1)
├── quickstart.md                        # Guia executável de validação por fase (Fase 1)
├── contracts/
│   ├── types-and-events.md              # FireworkAudioEvents, SidebarCallbacks, URL flags, EngineStats
│   ├── engine-subsystems.md             # Pools, Sistemas, Geradores, GPU renderers
│   └── gpu-and-shaders.md               # Pipeline HDR, layouts de buffer, shaders
└── checklists/
    └── requirements.md                  # Checklist de qualidade (16/16 passing)
```

### Source Code (repository root)

```text
index.html                               # Hint "Teclas 1–0, Q–U" e slot do toggle de água (M10)
package.json                             # + devDependency vitest, script "test": "vitest run"
src/
├── main.ts                              # Loop RAF, ?cpu=1, ?debug=1, toggle de água, dispose
├── style.css                            # Estilo do toggle de água e lista compacta p/ 17 presets
├── types.ts                             # Fonte única: 17 FireworkTypeId, AscentStyle, ThermalCurveId, FireworkAudioEvents, LODState, EngineStats
├── audio/
│   └── FireworkAudio.ts                 # dist3D, LPF atmosférico, pool 16 slots (0..7 / 8..15), whistle & salute
├── ui/
│   └── Sidebar.ts                       # 17 SVGs inline, atalhos Q–U (case-insensitive), toggle água
└── engine/
    ├── presets.ts                       # 17 presets, buildThermalGradientLUT(), rand/pick/pickVivid
    ├── shaders.ts                       # SMOKE_*, SPARK_*, RIBBON_*, STATELESS_SPARK_*, WATER_*, SPARK_TF_*, GPU_SPARK_RENDER_*
    ├── SceneRenderer.ts                 # HDR+AgX, textures procedurais, M14 Uint8, integração M3/M4/M5/M10
    ├── FireworkEngine.ts                # Orquestrador fino (<= 280 linhas)
    ├── CurlField3D.ts                   # [NOVO] Grade 32³ livre de divergência + trilinear zero-GC
    ├── GpuSparkSystem.ts                # [NOVO] WebGL2 Transform Feedback ping-pong + GpuSparkRenderPass
    ├── RibbonRenderer.ts                # [NOVO] 1.200 ribbons × 14 nós (triangle strips)
    ├── pools/
    │   ├── SparkPool.ts                 # [NOVO] SoA flat zero-GC + swap-remove O(1) + ribbon release
    │   ├── SmokePool.ts                 # [NOVO] SoA fumaça + aBurn + advecção Curl/vento
    │   └── FlashPool.ts                 # [NOVO] SoA clarões
    ├── systems/
    │   ├── RocketSystem.ts              # [NOVO] Parábola analítica exata, whistle flightTime, mine sem foguete
    │   ├── LightManager.ts              # [NOVO] Top 10 luzes dinâmicas + foguetes
    │   ├── AdaptiveLOD.ts               # [NOVO] EMA dt, limiar 22ms, piso 0.45
    │   └── PhysicsSystem.ts             # [NOVO] Arrasto implícito, Curl, vento estratificado, flutter, gatilhos
    └── bursts/
        ├── index.ts                     # [NOVO] BurstContext, BurstParams, BURST_REGISTRY (17 entradas)
        ├── classic.ts                   # [NOVO] peony, chrysanthemum, willow, brocade, kamuro
        ├── structural.ts                # [NOVO] palm, pistil, strobe
        ├── secondary.ts                 # [NOVO] crossette, crackling, multibreak, timerain
        ├── patterns.ts                  # [NOVO] ring, heart, saturn (tiltMaxRad = 0.55)
        ├── ground.ts                    # [NOVO] mine (cone 0.38 rad)
        └── leaves.ts                    # [NOVO] falling-leaves (flutter anisotrópico)

tests/
└── unit/                                # [NOVO] Vitest (lógica pura, zero WebGL obrigatório)
    ├── lut.test.ts                      # buildThermalGradientLUT (256×8, linhas 0..7)
    ├── audio-acoustics.test.ts          # computeDelay, computeAirAbsorptionHz (M11)
    ├── curl-field.test.ts               # Divergência média < 0.05, periodicidade, zero NaN (M6)
    ├── adaptive-lod.test.ts             # EMA, limiar 22ms, piso 0.45, resposta assimétrica (M13)
    └── spark-pool.test.ts               # swap-remove O(1), liberação única de ribbonId (M13/M4)
```

**Structure Decision**: Projeto único frontend (`Single project`), mantendo a organização existente em `src/` (`audio/`, `ui/`, `engine/`) e expandindo apenas `src/engine/` com subpastas `pools/`, `systems/` e `bursts/` + `tests/unit/` para Vitest.

## Phase Execution Gates (Resumo para `/speckit-tasks`)

1. **Fase 1 (`M2 → M1 → M11 → M12`):** Setup Vitest + [01-fase-1-shaders-e-audio.md](./01-fase-1-shaders-e-audio.md) → Gate: `npm run build` + `npm test` (`lut`, `audio-acoustics`) + verificação visual/sonora Chrome & Firefox ([quickstart.md §2](./quickstart.md#2-gate-de-validação--fase-1-m2--m1--m11--m12)).
2. **Fase 2 (`M13 → M6 → M7 → M8 → M9`):** [02-fase-2-arquitetura-fisica-e-efeitos.md](./02-fase-2-arquitetura-fisica-e-efeitos.md) → Gate: `npm run build` + `npm test` (`curl-field`, `adaptive-lod`, `spark-pool`) + verificação visual/sonora e atalhos `1–0, Q–U` ([quickstart.md §3](./quickstart.md#3-gate-de-validação--fase-2-m13--m6--m7--m8--m9)).
3. **Fase 3 (`M14 → M3 → M4 → M5 → M10`):** [03-fase-3-gpu-ribbons-e-cenario.md](./03-fase-3-gpu-ribbons-e-cenario.md) → Gate: `npm run build` + `npm test` + validação `?cpu=1&debug=1`, `?debug=1` (`gpu-tf`), ribbons, stateless, toggle água desligado ao carregar e bundle final ([quickstart.md §4](./quickstart.md#4-gate-de-validação--fase-3-m14--m3--m4--m5--m10)).

## Complexity Tracking

> Nenhuma violação de constituição/invariante identificada. Não aplicável.
