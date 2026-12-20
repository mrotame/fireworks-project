# Contratos GPU, Shaders e Layouts de Buffer — PyroLab (M1–M14)

**Feature**: `001-pyrolab-evolution` | **Data**: `2026-12-20` | **Spec**: [`../spec.md`](../spec.md)

Consolida a ordem de renderização, os contratos de blending HDR e os layouts exatos de atributos/uniforms GLSL em WebGL2.

---

## 1. Pipeline HDR e Ordem de Renderização (`INV-01`, `INV-06`, `INV-08`)

- `WebGLRenderer`: `toneMapping = THREE.NoToneMapping`, `outputColorSpace = THREE.SRGBColorSpace`, `depth: false`, `stencil: false`, `antialias: false`, `alpha: false`.
- `EffectComposer` (`HalfFloatType`, `multisampling: 0`):
  1. `RenderPass` (executa camadas por `renderOrder`):
     - `-1`: `WaterMesh` (M10, `visible = false` por padrão; descarta se `totalLight <= 0.002`)
     - `0`: `SmokeMesh` (M2, `CustomBlending`: `One / OneMinusSrcAlpha`, `AddEquation`, `premultipliedAlpha: false`)
     - `1`: `FlashMesh` (`AdditiveBlending`)
     - `2`: `RibbonMesh` (M4, `AdditiveBlending`)
     - `3`: `SparkMesh` (CPU/mães + fallback M14, `AdditiveBlending`) e `StatelessSparkMesh` (M5, `AdditiveBlending`)
  2. `GpuSparkRenderPass` (M3, `needsSwap = false`, aditivo `gl.ONE / gl.ONE` no `inputBuffer` HDR via `renderer.setRenderTarget(inputBuffer)`, encerra com `renderer.state.reset()`)
  3. `EffectPass` (`BloomEffect(mipmapBlur, ADD, luminanceThreshold: 0.78, luminanceSmoothing: 0.24, intensity: 0.88, radius: 0.68, levels: 6)` → `ToneMappingEffect(AGX)`)
- Todos os materiais de partículas/fumaça/fitas usam `depthWrite: false`, `depthTest: false`, `side: THREE.DoubleSide`.

---

## 2. Layouts de Buffer por Camada

### 2.1 `SmokeMesh` (M2)

| Atributo / Uniform | Tipo | Regra |
| :--- | :--- | :--- |
| `aPos`, `aSize`, `aAlpha`, `aRotation`, `aSeed` | `Float32` | Existentes |
| `aBurn` | `Float32` (`1`) | `0.85 * exp(-14.0 * u)` |
| `uSmokeNoiseTex` | `sampler2D` (`256×256` RGBA) | `RepeatWrapping`, `LinearFilter`; 2 leituras substituem 8 `fbm()` |
| `vWorldPos` | `vec3` | `aPos + (camRight * rotPos.x + camUp * rotPos.y) * aSize` |
| `gl_FragColor` | `vec4` | `vec4(smokeColor * finalAlpha, finalAlpha * (1.0 - vBurn))`, `smokeColor <= 0.52` |

### 2.2 `SparkMesh` CPU / Fallback (M1 + M14)

- **Compactação:** `13 floats + 4 bytes = 56 B/faísca` (`3,08 MB` para `55.000` faíscas, vs. `3,74 MB` pós-M1 e `3,30 MB` baseline).
- **Novos / Alterados:**
  - `aLifeCurve` (`vec2` Float32): `x = lifeRatio ∈ [0, 1]`, `y = (curveId + 0.5) / 8.0`.
  - `aColorHeat` (`vec4` **`Uint8Array`, `normalized = true`**): substitui `aColor (3f)` + `aHeat (1f)`. `aAlpha` permanece `Float32`.
  - `uGradientLUT` (`sampler2D`, `256×8` RGBA, `ClampToEdge`, `LinearFilter`): linhas `0..7`; linha `4` usa `pyrotechnicComplement(vColor)` em GLSL.
  - Atenuação analítica de água (M10): `uWaterEnabled`, `uWaterY`, `uSoftScale`.

### 2.3 `GpuSparkSystem` Transform Feedback (M3 — `#version 300 es`)

Layout intercalado exato: **24 floats = 96 B/faísca** (`2 × 200.000 × 96 B = 38,4 MB` VRAM):

| Offset | `in` / `out` | Tipo | Campos |
| :---: | :--- | :---: | :--- |
| `0` | `aPosLife` / `vOutPosLife` | `vec4` | `x, y, z, age` |
| `16` | `aVelMaxLife` / `vOutVelMaxLife` | `vec4` | `vx, vy, vz, maxLife` |
| `32` | `aPhysParams` / `vOutPhysParams` | `vec4` | `quadDrag, linDrag, gravScale, turbulence` |
| `48` | `aColorCurve` / `vOutColorCurve` | `vec4` | `r, g, b, (curveId + 0.5) / 8.0` |
| `64` | `aRenderParams` / `vOutRenderParams` | `vec4` | `size, brightness, heatInit, streakTime` |
| `80` | `aFlicker` / `vOutFlicker` | `vec4` | `freq, phase, mode, 0.0` |

- `gl.transformFeedbackVaryings(..., gl.INTERLEAVED_ATTRIBS)` obrigatório **antes** de `gl.linkProgram`.
- `uCurlTex`: `sampler3D` nativo (`gl.TEXTURE_3D`), `RGBA32F` / `RGBA16F` / `RGBA8` conforme suporte de filtragem linear.
- `GPU_SPARK_RENDER_VS` preserva `INV-03` (`prevPos = pos - vel * shutter`) e `INV-04` (`minRadius = worldPerPixel * 1.55`).

### 2.4 `RibbonMesh` (M4)

- Atributos por vértice: `aCurrPos (3f)`, `aPrevPos (3f)`, `aNextPos (3f)`, `aColor (3f)`, `aSideAndAge (2f: x=±1, y=t)`, `aWidthCurve (2f: x=width, y=(curveId+0.5)/8)`.
- Guarda `lenT > 1e-4` para tangente (evita `NaN` no frame 0 quando os 14 nós coincidem).
- `uGradientLUT` compartilhada com `SparkMesh`.

### 2.5 `StatelessSparkMesh` (M5)

- Atributos por instância (`17 floats = 68 B`): `aSpawnPos (3f)`, `aInitVel (3f)`, `aTiming (2f: spawnTime, maxLife)`, `aPhys (2f: dragK, gravScale)`, `aVisual (4f: size, brightness, streakTime, curveY)`, `aColor (3f)`.
- Equação fechada em `precision highp float` com `exp(-k * t)` e derivada analítica de velocidade (`INV-03`).

### 2.6 `WaterMesh` (M10)

- Plano em `y = WATER_Y (-2.0)`, `renderOrder = -1`, `visible = false` por padrão.
- Uniforms compartilhados: `uTime`, `uLightPos[10]`, `uLightColor[10]`, `uReflectionIntensity (0.28)`, `uRippleFreq (0.45)`, `uRippleAmp (0.012)`.
- Nenhuma leitura de `DepthTexture` dentro de `RenderPass` (evita *feedback loop* WebGL2).
