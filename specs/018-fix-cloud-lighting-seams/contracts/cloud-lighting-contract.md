# Internal Contract: Cloud Lighting Projection & Shader Uniform Interface

**Feature**: `018-fix-cloud-lighting-seams` | **Date**: 2026-12-25

Este documento formaliza o contrato interno entre `LightManager`, `CloudLightProjector`, `NightBeachScenario`, `SceneRenderer` e `BEACH_SKY_FRAGMENT_SHADER`. (Não há APIs externas, novos endpoints, alterações de formato `.fw`/`.fwc` nem ferramentas MCP nesta feature.)

---

## 1. Contrato de `CloudLightProjector` (`src/engine/systems/CloudLightProjector.ts`)

### Constantes Exportadas

- `MAX_CLOUD_LIGHTS = MAX_DYNAMIC_LIGHTS` (`24`)
- `CLOUD_FAR_WIN_START_SQ = 9.0` (`3.0²`)
- `CLOUD_FAR_WIN_END_SQ = 17.64` (`4.2²`)

### Assinatura Pública

```ts
export interface CloudLightProjectorUniforms {
  readonly uCloudLightPosInvR2: { value: THREE.Vector4[] };
  readonly uCloudLightColor: { value: THREE.Vector3[] };
  readonly uCloudLightCount: { value: number };
}

export class CloudLightProjector {
  public readonly uniforms: CloudLightProjectorUniforms;

  /**
   * Projects active dynamic lights into uniform cloud-deck light sources for the current camera
   * position. Pure/stateless with respect to prior frames, deterministic, and zero-allocation.
   * Returns the number of active projected cloud lights written (0..MAX_CLOUD_LIGHTS).
   */
  public project(
    cameraPos: Readonly<{ x: number; y: number; z: number }>,
    lightPos: readonly Readonly<{ x: number; y: number; z: number; w: number }>[],
    lightColor: readonly Readonly<{ x: number; y: number; z: number }>[],
    lightMeta: readonly Readonly<{ x: number; y: number; z: number; w: number }>[],
    lightCount: number
  ): number;

  public clear(): void;
}
```

### Garantias do Contrato

1. **Zero alocações por chamada**: `project()` escreve apenas nos `Vector4`/`Vector3` pré-alocados em `this.uniforms`.
2. **Invariância espacial (tela inteira)**: a saída depende apenas de `cameraPos` e das luzes ativas — nunca da direção de visão de um pixel individual.
3. **Sem descarte por teto**: como `MAX_CLOUD_LIGHTS === MAX_DYNAMIC_LIGHTS (24)`, todas as luzes aéreas válidas são preservadas em slots individuais.
4. **Determinismo puro**: chamadas repetidas com os mesmos argumentos produzem saída bit-a-bit idêntica.
5. **Isolamento estrito**: luzes com `cloudGain <= 0.005`, `falloff >= 0.028`, `y <= 2.0` ou `lightDir.y <= -0.045` produzem zero contribuição (não entram em `uCloudLightCount`).
6. **Função auxiliar pura de avaliação (`evaluateCloudVoxelLighting`)**: o módulo pode exportar um helper puro espelhando a avaliação de irradiância, `activeMask`, `dirCoherence` e `dirFactor` do shader para testes unitários determinísticos de continuidade C¹ (espacial e direcional) em Vitest sem WebGL.

---

## 2. Contrato de Uniforms em `BEACH_SKY_FRAGMENT_SHADER` (`src/engine/scenarios/beachShaders.ts`)

### Novos Uniforms

```glsl
#define MAX_CLOUD_LIGHTS 24

uniform int uCloudLightCount;
uniform vec4 uCloudLightPosInvR2[MAX_CLOUD_LIGHTS]; // xyz = pEff, w = invR2 = 1 / (rEff * rEff)
uniform vec3 uCloudLightColor[MAX_CLOUD_LIGHTS];    // rgb = effCol (already weighted by burstWeight, horizVis, farCloudFade)
```

### Uniforms Mantidos Sem Quebra

- `uLightCount`, `uLightPos[MAX_LIGHTS]`, `uLightColorFw[MAX_LIGHTS]`, `uLightMeta[MAX_LIGHTS]` permanecem intactos para o bloco de `coastalHaze` (que já avalia todas as luzes sem limite de 8 slots).

### Invariantes do Shader

1. **Nenhum array local `fwPosInvR2[8]` / `fwCol[8]`**: substituído por `uint activeMask = 0u;` + `int maxActiveIdx = -1;`.
2. **Continuidade exata na fronteira do bitmask**:
   - Bitmask testa `dot(rayDiff, rayDiff) * invR2 < 17.64`.
   - Avaliação no voxel testa `farWin = 1.0 - smoothstep(9.0, 17.64, normD2)`.
   - Como para todo ponto `p` no segmento `[t0, t1]` vale `dot(pEff - p, pEff - p) >= dot(rayDiff, rayDiff)`, todo raio com bit `0` teria `normD2 >= 17.64` e portanto `farWin === 0.0`.
3. **Suavização direcional contínua (`dirCoherence`)**:
   - `dirFactor = smoothstep(0.08, 0.72, dirCoherence)`.
   - Quando `dirFactor <= 0.005`, o light-march de 4 passos é dispensado e aplica-se `fwShadowIso` + `fwPhase = 1.0`.
   - Quando `dirFactor > 0.005`, interpola-se linearmente `(fwShadowIso → fwShadowDir)` e `(1.0 → fwPhaseDir)` por `dirFactor`.

---

## 3. Contrato de Sincronização em `NightBeachScenario` e `SceneRenderer`

- `NightBeachScenario` possui uma instância interna de `CloudLightProjector`, liga seus uniforms ao `skyMat` no construtor e expõe:
  ```ts
  public syncCloudLights(cameraPos: THREE.Vector3): void;
  ```
- `SceneRenderer.render()` chama `this.nightBeachScenario.syncCloudLights(this.camera.position)` imediatamente antes de `this.composer.render()` sempre que `this.currentScenario === 'night-beach'` e `this.nightBeachScenario` existir.
- `NightBeachScenario.setCloudSteps(steps)` e `AdaptiveLightingController` continuam controlando apenas `uCloudSteps` (`36 / 28 / 22`) e `uReflUvScale` (`1.0 / 0.7 / 0.5`), **sem nunca** reduzir `uCloudLightCount` (`FR-011`).

---

## 4. Contrato de Continuidade de `LightManager.mergeToCapacity`

- Capacidade interna de candidatos: `MAX_CANDIDATE_LIGHTS = 192`.
- Na fusão de `(a, b)` com pesos de luminância `wA` e `wB`:
  - Quando `wB → 0`, `Δ(a.x, a.y, a.z) → 0`, `Δ(a.r, a.g, a.b) → 0`, `Δ(a.areaRadius) → 0` e `Δ(a.falloff) → 0`.
  - Isolamento `sameCloudGate` e conservação de energia (`>= 75%` em finais de 26+ luzes) permanecem 100% preservados.
