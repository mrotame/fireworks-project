# Implementation Plan: Correção de Bugs, Realismo Visual e Diferenciação dos Fogos

**Branch**: `002-fix-fireworks-realism` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)

**Note**: Plano técnico gerado pelo `/speckit-plan` a partir da spec clarificada e dos contratos em `./contracts/`.

## Summary

Corrigir todos os 22 achados (`B1–B22`) levantados em [02-relatorio_analise_fogos.md](../../02-relatorio_analise_fogos.md): restaurar a compilação WebGL2 e a paridade de escala Curl do `GpuSparkSystem` (`B1`, `B2`, `B8`), remover o uso de `RibbonRenderer` em `Willow`, `Palm` e `Kamuro` voltando a rastros 100% granulados densos (`B5`, `B15`, `B20–B22`, Q1=A), corrigir `Saturn` (`B3`, `B17`), `Multi-Break` (`B6`, Q3=A), `Mine` com e sem água (`B4`, `B18`), *Falling Leaves* (`B9`), `Heart` por comprimento de arco (`B14`), `Peony` (`B16`), núcleo da `Palm` (`B11`), fumaça central (`B10`), cintilação independente em *stateless* (`B7`), telemetria `?debug=1` (`B12`, `B13`), diferenciação forte de `Time Rain`/`Crackling` e `Willow`/`Kamuro` (Q2=A) e testes automatizados de regressão (`B19`).

## Technical Context

**Language/Version**: TypeScript 5.8 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`), GLSL ES 1.00 / 3.00  
**Primary Dependencies**: Three.js `^0.175.0`, `postprocessing` `^6.39.0`, Vite `^6.2.0` (zero assets externos, zero novas dependências)  
**Storage**: N/A (estado totalmente em memória)  
**Testing**: Vitest `^5.1.2` (`npm test`) + build `tsc && vite build` (`npm run build`) + validação visual frame a frame em navegador WebGL2 (Brave Headless / Chrome / Firefox)  
**Target Platform**: Navegadores modernos desktop/mobile com WebGL2 (fallback automático ou via `?cpu=1` para CPU)  
**Project Type**: Aplicação web SPA (simulador 3D interativo em tempo real)  
**Performance Goals**: 60+ fps em GPU dedicada no modo `gpu-tf` (até 200k partículas GPU) e degradação graciosa via `AdaptiveLOD` em hardware modesto/software GL  
**Constraints**: Preservar invariantes do `AGENTS.md` (WebGL2 sem WebGPU, pipeline HDR + `NoToneMapping` + AgX, zero alocações nos loops de física/buffer, rastros independentes de FPS, água desligada por padrão, zero dependências novas)  
**Scale/Scope**: 17 tipos de fogos, 9 paletas químicas, ~12 arquivos de código-fonte + novos testes unitários em `tests/unit/`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- `.specify/memory/constitution.md` permanece no template padrão (sem princípios ratificados específicos); adotam-se como gates ativos os **invariantes arquiteturais obrigatórios de `AGENTS.md`**:
  - [x] **WebGL2 (sem WebGPU)** preservado.
  - [x] **HDR + AgX Tone Mapping** (`renderer.toneMapping = THREE.NoToneMapping`) preservado.
  - [x] **Zero-GC nos loops quentes** (`updateSparks`, `writeGpuBuffers`, `SparkPool` swap-remove com `paletteId` em `Uint8Array`).
  - [x] **Rastros independentes de FPS** (`pos - vel * streakTime`, sem fitas com `sampleAccum` desregulado).
  - [x] **Água opcional desligada por padrão** e recorte consistente em todas as camadas.
  - [x] **Zero assets/dependências externas** adicionadas.
- **Reavaliação pós-Phase 1:** Todos os contratos em `./contracts/` e `data-model.md` respeitam integralmente os gates acima. Nenhuma violação.

## Project Structure

### Documentation (this feature)

```text
specs/002-fix-fireworks-realism/
├── spec.md                              # Especificação clarificada (Q1=A, Q2=A, Q3=A)
├── checklists/requirements.md           # Checklist 16/16 aprovado
├── plan.md                              # Este arquivo
├── research.md                          # Decisões técnicas consolidadas (Phase 0)
├── data-model.md                        # Mudanças de estado e buffers SoA (Phase 1)
├── quickstart.md                        # Guia de validação ponta a ponta (Phase 1)
└── contracts/
    ├── shaders-and-gpu.md               # Contratos GLSL/WebGL2/SceneRenderer
    └── burst-parameters.md              # Contratos de bursts, presets, áudio e debug UI
```

### Source Code (repository root)

```text
src/
├── main.ts                              # B12: reposicionar #debug-overlay (bottom/right)
├── types.ts                             # B18: método opcional onMineLaunch? em FireworkAudioEvents
├── audio/
│   └── FireworkAudio.ts                 # B18: síntese de ejeção contínua da Mine
└── engine/
    ├── shaders.ts                       # B1, B2, B3, B7, B8: precision sampler3D, curlGridSize, complement, stateless seed, waterFade
    ├── GpuSparkSystem.ts                # B1, B2, B8: uCurlGridSize, uWaterEnabled/uWaterY/uSoftScale
    ├── SceneRenderer.ts                 # B4, B8, B13: isWaterEnabled(), propagação água, reset statelessHighWater
    ├── FireworkEngine.ts                # B10: redução sutil da fumaça central
    ├── presets.ts                       # B3: getComplementary (b < 0.62) e cores timerain/falling-leaves
    ├── pools/
    │   └── SparkPool.ts                 # B6: Uint8Array paletteId sincronizado no swap-remove
    └── bursts/
        ├── classic.ts                   # B5, B15, B16, Q1, Q2: Willow, Kamuro, Peony
        ├── structural.ts                # B5, B11, Q1: Palm (sem ribbon + coco mais visível)
        ├── patterns.ts                  # B3, B14, B17: Saturn (azul + tilt + trilha), Heart (arc-length)
        ├── secondary.ts                 # B6, Q2, Q3: Multi-Break (paleta + altura + 1 flash), Time Rain (cortina)
        ├── leaves.ts                    # B9: Falling Leaves (abertura, brilho, paleta)
        └── ground.ts                    # B4, B18: Mine (velocidade, altura, onMineLaunch)
    └── systems/
        ├── PhysicsSystem.ts             # Q2: intervalo de pop de Time Rain (0.22s → 0.28s)
        └── RocketSystem.ts              # B4: spawn da Mine acima de WATER_Y quando água ligada

tests/
└── unit/
    ├── shaders-contract.test.ts         # B1, B2, B8, B19: verificações estáticas dos shaders
    ├── presets-complementary.test.ts    # B3, B19: getComplementary(GOLD_CHAMPAGNE) e Saturn autêntico
    └── bursts-realism.test.ts           # B5, B6, B14, B19: sem ribbon em Willow/Palm/Kamuro, Heart uniforme
```

**Structure Decision**: Arquitetura modular existente em `src/engine/{pools,systems,bursts}` e `tests/unit/`, sem criar novos diretórios nem abstrações desnecessárias.

## Complexity Tracking

Nenhuma violação dos gates arquiteturais — tabela vazia.
