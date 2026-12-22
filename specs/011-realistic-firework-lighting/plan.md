# Implementation Plan: Iluminação Realista de Partículas e Explosões de Fogos

**Branch**: `011-realistic-firework-lighting` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/011-realistic-firework-lighting/spec.md` (with visual reference [fireworks-lighting-reference.jpg](./references/fireworks-lighting-reference.jpg)).

## Summary

Substituir o modelo atual de iluminação baseado em apenas 2 luzes pontuais estáticas por explosão (`MAX_DYNAMIC_LIGHTS = 10`) por uma arquitetura híbrida fisicamente calibrada em duas camadas — **100% automática, determinística, zero-GC e sem alterações em UI, `.fw` ou MCP**:

1. **Sistema Unificado de Iluminação Dinâmica em Duas Fases (`ParticleLightAggregator` + `LightManager`, `MAX_DYNAMIC_LIGHTS = 24`)**: separa clarões transientes de detonação/lançamento da emissão luminosa sustentada derivada diretamente das partículas vivas em `SparkPool` (acompanhando centroide em queda, raio de abertura, sub-lóbulos cromáticos locais para *Multicolor*/*Pistil*/*Saturn*/*Palm*/*Falling Leaves*, cintilação de *Strobe*, pulsos de *Crackling*/*Time Rain*/*Crossette*, estágios de *Multi-Break*, jatos de *Mine*, câmera lenta `0,6s–30s` e fusão aglomerativa conservadora de energia em finais com 20+ fogos sem piscadas). Metadados explícitos (`uLightMeta`: `cloudGain`, `areaRadius`, `hazeGain`) garantem equilíbrio fotográfico de `~25%–40%` nas nuvens sustentadas e bloqueio rigoroso (`cloudGain = 0`) para foguetes, morteiros e *Mine*.
2. **Passe de Reflexo Planar Espelhado Dedicado a Partículas (`PlanarReflectionPass`)**: renderiza apenas as camadas emissivas (clarões, faíscas CPU, micro-faíscas stateless, ribbons e GPU-TF no sandbox) através de uma câmera 3D espelhada em `y = WATER_Y` com FOV expandido (garantindo reflexo completo mesmo quando a Câmera 3D inclina para baixo deixando os fogos fora do topo da tela) para um par de texturas HDR `HalfFloatType` (`reflSharpTex` + `reflBlurTex` anisotrópico) com viewport adaptativo sem realocação. O oceano combina ambos por zona do mar (quebrado pelas ondas na arrebentação/costa e progressivamente mais contínuo em águas abertas) junto com iluminação difusa das 24 luzes na espuma e areia úmida, estendendo a mesma melhoria ao plano opcional **"Reflexo / Horizonte"** no **"Fundo Preto"** e diferenciando fumaça física + bruma costeira sutil por cenário.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + GLSL ES 1.00 / 3.00 (WebGL2)  
**Primary Dependencies**: Three.js (`WebGLRenderer` / WebGL2), `postprocessing` (`EffectComposer`, `HalfFloatType`, `BloomEffect`, `ToneMappingEffect(AGX)`), Vite 6  
**Storage**: N/A para esta feature (zero alterações no formato binário `.fw` v6 ou persistência — `FR-012`)  
**Testing**: Vitest (`npm test`), TypeScript + Vite production build (`npm run build`), `npm run typecheck:mcp`, validação visual interativa no navegador (`./dev.sh`)  
**Target Platform**: Navegadores desktop modernos Linux/macOS/Windows com WebGL2 (100% client-side, 100% offline, zero assets externos)  
**Project Type**: Aplicação web 3D interativa (single-package Vite + TypeScript)  
**Performance Goals**: `>= 30 FPS` em 1080p com 15–20 fogos simultâneos na "Praia à Noite" (meta `60 FPS` em GPU dedicada); passe planar `< 0,5 ms`; agregação de partículas `< 0,2 ms`; zero custo extra em repouso ou em "Fundo Preto" sem água  
**Constraints**: Zero alocações no loop RAF/simulação (SoA + typed arrays pré-alocados); determinismo bit-a-bit em `seekShowToTime`/pausa/scrubbing; `renderer.toneMapping = THREE.NoToneMapping` (HDR + AgX preservado); 100% retrocompatibilidade com `.fw`, MCP e testes existentes  
**Scale/Scope**: 17 tipos de fogos, 11 modos de cor, 2 cenários (`black` + `night-beach`), até `MAX_SPARKS = 55.000` (CPU) / `200.000` (GPU-TF), `MAX_DYNAMIC_LIGHTS = 24`, até 32 copas simultâneas fundidas sem descarte abrupto

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

O arquivo `.specify/memory/constitution.md` encontra-se no template padrão; os princípios arquiteturais e invariantes normativos do projeto são governados por `AGENTS.md`:

| Gate / Invariante (`AGENTS.md`) | Pré-Phase 0 | Pós-Phase 1 | Evidência no Design |
| ------------------------------- | ----------- | ----------- | ------------------- |
| **WebGL2 compatível Linux (sem WebGPU)** | PASS | PASS | Todo o passe planar, blur e iluminação usam exclusivamente WebGL2 / Three.js padrão |
| **Pipeline HDR + AgX (`renderer.toneMapping = NoToneMapping`)** | PASS | PASS | `PlanarReflectionPass` usa `HalfFloatType` HDR antes de `EffectComposer`; nenhum tone mapping duplicado |
| **Ordem de renderização & blending (`Smoke=0`, `Flash=1`, `Spark=3`)** | PASS | PASS | Passe planar renderiza apenas camadas emissivas em target separado antes do `RenderPass`, mantendo `renderOrder` da cena principal intacto |
| **Pools Flat SoA sem alocações no loop** | PASS | PASS | `SparkPool` adiciona apenas 2 `Uint8Array`; `ParticleLightAggregator`, `LightManager` e `PlanarReflectionPass` pré-alocam 100% de buffers/vetores/FBOs |
| **Rastros FPS-independentes & Determinismo (`FIXED_SIM_DT = 1/60`)** | PASS | PASS | Agregação luminosa e reflexo planar derivam puramente do estado vivo determinístico de `SparkPool` + `LightManager` no `elapsedTime` atual |
| **Zero assets externos / 100% offline** | PASS | PASS | 100% procedural em GLSL e matemática 3D |
| **Zero quebra em `.fw`, MCP e `isIdle()` do Loop** | PASS | PASS | Nenhuma alteração em `src/show/FwFormat.ts`, `src/mcp/*` ou semântica de `FireworkEngine.isIdle()` |

## Project Structure

### Documentation (this feature)

```text
specs/011-realistic-firework-lighting/
├── plan.md                                  # Este documento (/speckit-plan)
├── research.md                              # Decisões técnicas e alternativas avaliadas (Phase 0)
├── data-model.md                            # Estruturas SoA, clusters de luz, metadados e estado planar (Phase 1)
├── quickstart.md                            # Roteiro executável de testes automatizados e validação visual (Phase 1)
├── contracts/
│   └── lighting-pipeline-contract.md        # Contratos de uniforms, shaders, passe planar e compatibilidade (Phase 1)
├── references/
│   └── fireworks-lighting-reference.jpg     # Fotografia real de referência fornecida pelo usuário
└── checklists/
    └── requirements.md                      # Checklist de qualidade da especificação (16/16 aprovados)
```

### Source Code (repository root)

```text
src/
└── engine/
    ├── shaders.ts                           # MAX_DYNAMIC_LIGHTS=24, uLightCount, uLightMeta, fumaça direcional, WATER_FRAGMENT_SHADER planar, FLASH recorte y=WATER_Y, shaders de blur planar
    ├── PlanarReflectionPass.ts              # [NEW] Câmera espelhada 3D (off-screen safe), FBOs HalfFloat pré-alocados, blur anisotrópico 2 passos, tier adaptativo via viewport/uvScale
    ├── SceneRenderer.ts                     # Uniforms compartilhados (24 luzes + uLightMeta + uLightCount), integração PlanarReflectionPass no render(), propagação de emaDtMs/tier
    ├── FireworkEngine.ts                    # Integração ParticleLightAggregator + burstGroupId, diferenciação sutil de fumaça por cenário, remoção de fade fixo desacoplado, suporte completo a scrub/pause
    ├── GpuSparkSystem.ts                    # Suporte a override temporário de uWaterEnabled/depthTest e sub-viewport (viewportW, viewportH) durante renderToTarget no passe planar
    ├── RibbonRenderer.ts                    # Uso de setWaterEnabled/setDepthTestEnabled no recorte WATER_Y durante o passe planar (sem quebra de estado)
    ├── pools/
    │   └── SparkPool.ts                     # Campos SoA burstGroupId (Uint8Array) e lobeHint (Uint8Array) + escopos beginBurstGroup/endBurstGroup
    ├── systems/
    │   ├── ParticleLightAggregator.ts       # [NEW] Agregação O(N) zero-GC de partículas vivas por copa/sub-lóbulo, modulação flicker/térmica, corte superfície/horizonte e pulsos de estalos
    │   ├── LightManager.ts                  # Metadados explícitos (cloudGain, areaRadius, hazeGain), fusão aglomerativa conservadora de energia para 24 slots sem piscadas
    │   └── PhysicsSystem.ts                 # Propagação de burstGroupId/lobeHint em rastros e comportamentos secundários; fumaça leve de rastros densos na Praia à Noite
    ├── bursts/
    │   ├── index.ts                         # Exposição de burstLighting hook em BurstContext para micro-estalos e sub-lóbulos
    │   ├── structural.ts                    # Marcação lobeHint em Pistil/Saturn/Palm + manter núcleos primários de Pistil/Palm em SparkPool para paridade sandbox/builder
    │   ├── patterns.ts                      # Marcação lobeHint (anel vs núcleo) em Saturn
    │   ├── secondary.ts                     # Injeção determinística de pulsos em Crossette, Crackling, Time Rain e Multi-Break
    │   └── ground.ts                        # Marcação Mine como efeito de superfície (cloudGain = 0.0, iluminação sustentada pelas 90 estrelas)
    └── scenarios/
        ├── NightBeachScenario.ts            # Bind de uLightMeta, uLightCount, texturas/matriz planar e coordenação de cloudSteps com AdaptiveLightingTier
        └── beachShaders.ts                  # Nuvens com cloudGain explícito (~0.34 sustentado, 0.0 Mine/foguete), bruma costeira local (hazeGain), oceano híbrido por zona (reflSharpTex + reflBlurTex + 24 luzes difusas)

tests/
└── unit/
    ├── shaders-contract.test.ts             # Atualização/expansão dos contratos GLSL (24 luzes, uLightMeta, planar reflection, bruma costeira)
    ├── realistic-firework-lighting.test.ts  # [NEW] Testes determinísticos de agregação sustentada (>85% vida), sub-lóbulos de cor, cloudGain=0 em Mine/foguete, câmera lenta 12s, fusão aglomerativa 25+ fogos, scrub determinístico e câmera espelhada off-screen
    └── scenario-and-camera.test.ts          # Verificação de compatibilidade preservada com LightManager e NightBeach
```

**Structure Decision**: Toda a implementação concentra-se estritamente na engine gráfica/física (`src/engine/`) e nos testes unitários correspondentes (`tests/unit/`), respeitando `FR-012` (zero alterações em `src/ui/`, `src/show/FwFormat.ts` ou `src/mcp/`). Apenas dois novos módulos coesos são introduzidos (`ParticleLightAggregator.ts` e `PlanarReflectionPass.ts`) para manter separação limpa de responsabilidades e alta testabilidade unitária em Vitest sem depender de DOM/WebGL real para a lógica de agregação e matemática de câmera espelhada.

## Complexity Tracking

> Nenhuma violação arquitetural ou de constituição identificada — todas as decisões respeitam integralmente os invariantes de desempenho, zero-GC, WebGL2, HDR+AgX e retrocompatibilidade do repositório.
