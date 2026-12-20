# Contrato Técnico — Shaders e Pipeline WebGL2

**Escopo**: `src/engine/shaders.ts`, `src/engine/GpuSparkSystem.ts`, `src/engine/RibbonRenderer.ts`, `src/engine/SceneRenderer.ts`

## 1. `SPARK_TF_VERTEX_SHADER` (`#version 300 es`)

1. **Declaração obrigatória de precisão (`B1`)**:
   - Deve conter `precision highp sampler3D;` antes de `uniform sampler3D uCurlTex;`.
2. **Paridade espacial/temporal do campo Curl (`B2`)**:
   - Deve dividir a coordenada de voxel por `uCurlGridSize` (`32.0`):
     ```glsl
     vec3 curlUv = (pos * uCurlSpatialFreq + vec3(uTime * uCurlTimeSpeed, 0.0, -uTime * uCurlTimeSpeed * 0.6)) / uCurlGridSize;
     ```
   - `GpuSparkSystem` deve enviar `uCurlGridSize = curlField.gridSize` (`32.0`).

## 2. `GPU_SPARK_RENDER_VS` / `GPU_SPARK_RENDER_FS` (`#version 300 es`)

1. `GPU_SPARK_RENDER_VS` exporta `out float vWorldY;` com `aPosLife.y`.
2. `GPU_SPARK_RENDER_FS` declara:
   - `uniform float uWaterEnabled;`
   - `uniform float uWaterY;`
   - `uniform float uSoftScale;`
3. A emissão final é multiplicada por:
   ```glsl
   float waterFade = (uWaterEnabled > 0.5) ? smoothstep(0.0, uSoftScale, vWorldY - uWaterY) : 1.0;
   ```
4. `GpuSparkSystem.setWaterEnabled(enabled, waterY, softScale)` (ou parâmetros em `renderToTarget`) sincroniza os uniforms sempre que `SceneRenderer.setWaterEnabled()` é chamado.

## 3. `RIBBON_VERTEX_SHADER` / `RIBBON_FRAGMENT_SHADER`

1. `RIBBON_VERTEX_SHADER` exporta `varying float vWorldY;` com `worldPos.y`.
2. `RIBBON_FRAGMENT_SHADER` aplica o mesmo `waterFade` com `uWaterEnabled`, `uWaterY` e `uSoftScale` (`B8`).
3. Em execução normal dos 17 fogos atuais, `Willow`, `Palm` e `Kamuro` **não** alocam fitas (`ribbons.activeCount === 0`, `Q1 Opção A`).

## 4. `STATELESS_SPARK_VS` (`B7`)

1. A fase de cintilação **não** pode depender exclusivamente de `aTiming.x`.
2. Deve derivar uma semente determinística por partícula a partir de `aInitVel` e `aSpawnPos`:
   ```glsl
   float sparkSeed = fract(sin(dot(aInitVel.xz + aSpawnPos.xy, vec2(12.9898, 78.233))) * 43758.5453);
   float flick = 0.55 + 0.85 * abs(sin(uTime * 58.0 + sparkSeed * 6.28318));
   ```
   (preservando zero bytes extras nos buffers de instância).

## 5. `SPARK_FRAGMENT_SHADER` (`pyrotechnicComplement`, `B3`)

- Espelhar exatamente a condição atualizada de `getComplementary()` em `src/engine/presets.ts`:
  ```glsl
  if (c.r > 0.8 && c.g < 0.35 && c.b < 0.4) return vec3(0.18, 1.0, 0.52);
  if (c.g > 0.8 && c.r < 0.35) return vec3(1.0, 0.22, 0.45);
  if (c.b > 0.8 && c.r < 0.35) return vec3(1.0, 0.76, 0.30);
  if (c.r > 0.8 && c.g > 0.6 && c.b < 0.62) return vec3(0.20, 0.58, 1.0);
  if (c.r > 0.6 && c.b > 0.8) return vec3(0.22, 0.98, 0.85);
  return vec3(1.0, 0.78, 0.36);
  ```

## 6. `SceneRenderer` — Contratos Adicionais

- `isWaterEnabled(): boolean` — retorna `this.waterMesh.visible`.
- `getStatelessHighWater(): number` — retorna `0` assim que `elapsedTime > statelessMaxEndTime` (`B13`).
- `setWaterEnabled(enabled: boolean): void` — propaga estado para `waterMesh`, `smokeMat`, `sparkMat`, `statelessMat`, `ribbons` e `gpuSparks`.
