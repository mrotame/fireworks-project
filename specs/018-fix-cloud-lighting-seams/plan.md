# Implementation Plan: Correção Definitiva de Artefatos de Iluminação e Sombras nas Nuvens

**Branch**: `018-fix-cloud-lighting-seams` | **Date**: 2026-12-25 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/018-fix-cloud-lighting-seams/spec.md`

## Summary

Eliminar definitivamente as faixas diagonais, blocos/quadrados recortados, piscadas e sombras bugadas sobre as nuvens volumétricas do cenário **"Praia à Noite"** — bem como endurecer a estabilidade temporal da consolidação de luzes em finais densos (20+ fogos) — através de três mudanças coordenadas e livres de regressão:

1. **Projeção uniforme na CPU (`CloudLightProjector`) + bitmask `uint` de 24 bits sem teto de 8 slots em `BEACH_SKY_FRAGMENT_SHADER`**: substitui o empacotamento per-pixel em `MAX_LOCAL_FW = 8` (que causava roubo de slot na fronteira `dot(rayDiff, rayDiff) == maxRange²`) por até `24` fontes pré-projetadas 1× por frame em `SceneRenderer.render()`, eliminando matematicamente qualquer descontinuidade espacial entre pixels (continuidade C¹ exata), removendo a fusão binária de `420 m` no shader e reduzindo o custo de registradores e ALU na GPU.
2. **Auto-sombreamento direcional suavizado por coerência (`dirCoherence`)**: no raymarch das nuvens, pondera o light-march direcional (`fwShadowDir`) e a fase (`fwPhaseDir`) por `smoothstep(0.08, 0.72, length(fwDirAccum) / fwWeightSum)` contra preenchimento isotrópico, mantendo 100% do relevo em fogos isolados e eliminando inversões súbitas de 180° quando fogos opostos se equilibram.
3. **Fusão aglomerativa temporalmente suave em `LightManager.mergeToCapacity`**: adota variância de segundo momento ponderada por luminância para `areaRadius` e fator `pairBalance = 2 * sqrt(wA * wB)` para `spreadSoften`, além de ampliar `MAX_CANDIDATE_LIGHTS` de `128` para `192`, impedindo saltos súbitos de raio/falloff quando luzes fracas cruzam o limite de 24 fontes em finais com 20+ fogos.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + GLSL ES 3.00 (`THREE.GLSL3`)

**Primary Dependencies**: Three.js (`WebGLRenderer` / WebGL2), `postprocessing` v6 (HDR `HalfFloatType` + Bloom + AgX), Vite 6

**Storage**: N/A (zero alterações em `.fw`, `.fwc`, `localStorage` ou MCP)

**Testing**: Vitest (`PATH="$HOME/.local/node/bin:$PATH" npm test`) + verificação de tipos e build (`npm run build`)

**Target Platform**: Navegadores desktop modernos (Chrome/Firefox em Linux/Windows/macOS) com WebGL2, 100% client-side e offline

**Project Type**: Aplicação web 3D interativa (single-project Vite + TypeScript)

**Performance Goals**: 60 FPS estáveis em "Praia à Noite" (inclusive finais com 20+ fogos); redução líquida de registradores e ALU no `BEACH_SKY_FRAGMENT_SHADER`; zero alocações no loop de renderização/simulação

**Constraints**: WebGL2 (sem WebGPU; uniforms de fragmento dentro do piso garantido `MAX_FRAGMENT_UNIFORM_VECTORS >= 224`; `highp uint` 32 bits), determinismo bit-exato no scrubbing do Planejador, zero controles novos de UI, zero impacto no cenário "Fundo Preto", zero assets externos

**Scale/Scope**: 1 novo módulo puro (`src/engine/systems/CloudLightProjector.ts`), 4 arquivos de engine ajustados (`beachShaders.ts`, `NightBeachScenario.ts`, `SceneRenderer.ts`, `LightManager.ts`) e 1 nova suíte de testes unitários (`tests/unit/cloud-lighting-continuity.test.ts`) complementando `tests/unit/realistic-firework-lighting.test.ts`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Como `.specify/memory/constitution.md` encontra-se no template padrão, aplicam-se os invariantes arquiteturais obrigatórios de `AGENTS.md`:

| Gate / Invariante | Pré-Design | Pós-Design | Evidência |
| :--- | :---: | :---: | :--- |
| **WebGL2 / GLSL ES 3.00 estrito** (sem WebGPU, respeitando limites mínimos de uniforms/bitmask) | PASS | PASS | `BEACH_SKY_FRAGMENT_SHADER` já usa `THREE.GLSL3`; `highp uint` 32-bit cobre 24 bits (`0..23`); total de uniforms ~135 `vec4` (< piso 224). |
| **Zero alocações no loop RAF / física / render** | PASS | PASS | `CloudLightProjector` pré-aloca `Vector4[24]` e `Vector3[24]`; `LightManager` pré-aloca `192` entradas fixas no construtor. |
| **Pipeline HDR + AgX e isolamento visual preservados** | PASS | PASS | Mantém exatamente a curva de ombro `fwLit / (1 + fwPeak * 1.15)`, cap `vec3(0.30)`, gates de `cloudGain`/subida/`Mine`/horizonte curvo e "Fundo Preto" intacto. |
| **Determinismo bit-exato no Planejador** | PASS | PASS | `CloudLightProjector` e `LightManager` são funções puras sem estado temporal acumulado (zero EMA); scrubbing repetido produz saída idêntica. |
| **Testabilidade unitária pura (Vitest sem DOM/WebGL)** | PASS | PASS | `CloudLightProjector` e o avaliador puro de continuidade de nuvens rodam diretamente em Vitest. |
| **Sem vazamento de escopo (UI / `.fw` / `.fwc` / MCP)** | PASS | PASS | Zero mudanças em `src/ui/`, `src/show/`, `src/mcp/` ou formatos salvos. |

## Project Structure

### Documentation (this feature)

```text
specs/018-fix-cloud-lighting-seams/
├── spec.md                              # Especificação clarificada (Q1=B, Q2=A, Q3=A)
├── plan.md                              # Este arquivo (/speckit-plan)
├── research.md                          # Diagnóstico matemático e decisões arquiteturais
├── data-model.md                        # Estruturas zero-GC de luzes de nuvem e fusão
├── quickstart.md                        # Guia de validação automatizada e visual
├── checklists/
│   └── requirements.md                  # Checklist de qualidade da spec (16/16)
└── contracts/
    └── cloud-lighting-contract.md       # Contrato interno CloudLightProjector ↔ Shader ↔ LightManager
```

### Source Code (repository root)

```text
src/
└── engine/
    ├── SceneRenderer.ts                 # Chama nightBeachScenario.syncCloudLights(camera.position) antes de composer.render()
    ├── scenarios/
    │   ├── beachShaders.ts              # Remove MAX_LOCAL_FW=8; adota uCloudLight* (24 slots), uint activeMask e dirCoherence
    │   └── NightBeachScenario.ts        # Instancia CloudLightProjector, vincula uniforms ao skyMat e expõe syncCloudLights()
    └── systems/
        ├── CloudLightProjector.ts       # [NOVO] Projeção CPU 1×/frame zero-GC + helper puro de avaliação para testes C¹
        └── LightManager.ts              # Variância ponderada por luminância (areaRadius/spreadSoften) + MAX_CANDIDATE_LIGHTS=192

tests/
└── unit/
    ├── realistic-firework-lighting.test.ts  # Suíte existente de regressão (Feature 011 — mantida 100% verde)
    └── cloud-lighting-continuity.test.ts    # [NOVO] Testes de continuidade espacial C¹, bitmask 24 luzes, dirCoherence e merge suave
```

**Structure Decision**: Arquitetura single-project existente (`src/engine/` + `tests/unit/`), isolando a projeção matemática de nuvens em um novo módulo puro `src/engine/systems/CloudLightProjector.ts` ao lado de `LightManager.ts` e `ParticleLightAggregator.ts` para máxima coesão, zero acoplamento a DOM/WebGL e cobertura determinística em Vitest.

## Complexity Tracking

Nenhuma violação de constituição ou invariante arquitetural; nenhuma justificativa de complexidade extra necessária.
