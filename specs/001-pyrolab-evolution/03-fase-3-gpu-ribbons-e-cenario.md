# 03 — Fase 3: GPU, Ribbons e Cenário (M14, M3, M4, M5, M10)

**Documento vinculado ao índice:** [`spec.md`](./spec.md)  
**Invariantes obrigatórios:** [`00-invariantes-e-contratos.md`](./00-invariantes-e-contratos.md)  
**Pré-requisitos:** Fases 1 e 2 concluídas (`M1`, `M2`, `M6`, `M7`, `M9`, `M13`)  
**Ordem recomendada de implementação:** `M14` → `M3` → `M4` → `M5` → `M10`  
**Risco geral:** Alto (acesso direto a WebGL2 Transform Feedback, gerenciamento de FBO/estado do Three.js e profundidade no `EffectComposer`).

> [!NOTE]
> Todas as melhorias desta fase possuem estratégia explícita de **fallback** (CPU + M14 para M3, `shedRate` padrão para M4, pool dinâmico para M5, e toggle desligável para M10), garantindo operação plena em qualquer navegador WebGL2 Linux.

---

## M14 — Compactação de Buffers CPU → GPU (`Uint8Array` Normalizado)

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (padrão de empacotamento de atributos normalizados em `Uint8Array`, usado em `three.quarks` e motores móveis).
- **Prioridade:** **P2 (Média)** *(lacuna **D8** do relatório §10/§11 resolvida aqui)*.
- **Justificativa:** Reduz o tráfego CPU→GPU do caminho CPU e do fallback de **M3** em **12 bytes/faísca**. Embora `M3` elimine o upload para faíscas simples, estrelas-mãe, efeitos com `flutter` e navegadores sem suporte TF continuam dependendo do caminho CPU.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/engine/SceneRenderer.ts` | Modificar | **Existentes:** `SparkBuffers`, `sparkColorAttr`, `sparkHeatAttr`, `commitBuffers()`. **Remover:** `sparkColorAttr` (`Float32×3`), `sparkHeatAttr` (`Float32×1`). **Novo:** `colorHeat: Uint8Array(MAX_SPARKS * 4)` e `sparkColorHeatAttr = new THREE.InstancedBufferAttribute(colorHeat, 4, true)` (`normalized = true`). |
| `src/engine/shaders.ts` | Modificar | **Existentes:** `SPARK_VERTEX_SHADER`. Substituir `attribute vec3 aColor; attribute float aHeat;` por `attribute vec4 aColorHeat;` (`vColor = aColorHeat.rgb; vHeat = aColorHeat.a;`). |
| `src/engine/FireworkEngine.ts` | Modificar | Em `writeGpuBuffers()`: gravar `colorHeat[i4..i4+3]` quantizado em `[0..255]`. |

### 3. Contratos de Dados e Parâmetros (Cálculo Exato — Resolve D4)

| Cenário | Atributos de Faísca no Caminho CPU | Floats / Bytes por Faísca | Upload em `55.000` Faíscas |
| :--- | :--- | :---: | :---: |
| Baseline atual (`src/`) | `pos(3) + prevPos(3) + color(3) + size(1) + alpha(1) + heat(1) + flicker(3)` | `15 floats = 60 B` | `3.300.000 B` (**3,30 MB / 3,147 MiB**) |
| Pós-M1 (antes de M14) | + `lifeCurve(2)` | `17 floats = 68 B` | `3.740.000 B` (**3,74 MB / 3,567 MiB**) |
| **Pós-M1 + M14** | `color(3) + heat(1)` → `colorHeat(4 × Uint8)` | **`13 floats + 4 B = 56 B`** | **`3.080.000 B` (3,08 MB / 2,937 MiB)** (-17,6% vs. pós-M1) |

- **Por que `aColor` e `aHeat` são seguros em `Uint8` (sem perda de HDR):**
  - Em `src/engine/presets.ts` e `FireworkEngine.ts`, todas as cores químicas de entrada (`cr, cg, cb`) e `heat` (`heatInit * pow(1-lifeRatio, 1.4)`) residem em `[0.0, 1.0]`.
  - Todo o ganho HDR (`hdrBoost = mix(1.05, 2.35, vHeat)`) ocorre **no fragment shader**, depois do fetch de atributo.
  - **Não** compactar `aAlpha` em `Uint8`, pois `brightness` atinge `1.9` em micro-flashes de `crackling` (saturaria em `1.0`).
- **Avaliação de precisão:** 256 níveis (`1/255 ≈ 0,0039`). Como o `SPARK_FRAGMENT_SHADER` aplica `pow(vColor, vec3(1.18))` e passa por `ToneMappingEffect(AGX)`, a diferença máxima de quantização é `< 0,4%` em linear — imperceptível em movimento.

### 4. Procedimento de Implementação

```typescript
// SceneRenderer.ts
const colorHeat = new Uint8Array(MAX_SPARKS * 4);
this.sparkColorHeatAttr = new THREE.InstancedBufferAttribute(colorHeat, 4, true); // normalized = true
this.sparkColorHeatAttr.setUsage(THREE.DynamicDrawUsage);
this.sparkGeo.setAttribute('aColorHeat', this.sparkColorHeatAttr);

// commitBuffers():
this.sparkColorHeatAttr.clearUpdateRanges();
this.sparkColorHeatAttr.addUpdateRange(0, sparkCount * 4);
this.sparkColorHeatAttr.needsUpdate = true;

// FireworkEngine.ts — writeGpuBuffers() (zero-GC; remove sparkColorAttr & sparkHeatAttr from SceneRenderer.commitBuffers!)
const heat = this.heatInit[i] * Math.pow(1.0 - lifeRatio, 1.4);
const i4 = i << 2;
const ch = sb.colorHeat;
const rByte = (this.cr[i] * 255.0 + 0.5) | 0;
const gByte = (this.cg[i] * 255.0 + 0.5) | 0;
const bByte = (this.cb[i] * 255.0 + 0.5) | 0;
const hByte = (heat * 255.0 + 0.5) | 0;
ch[i4]     = rByte < 0 ? 0 : rByte > 255 ? 255 : rByte;
ch[i4 + 1] = gByte < 0 ? 0 : gByte > 255 ? 255 : gByte;
ch[i4 + 2] = bByte < 0 ? 0 : bByte > 255 ? 255 : bByte;
ch[i4 + 3] = hByte < 0 ? 0 : hByte > 255 ? 255 : hByte;
```

**Remoções obrigatórias em `SceneRenderer.ts`:** excluir `color`/`heat` de `SparkBuffers`, excluir `sparkColorAttr`/`sparkHeatAttr` dos campos e de `commitBuffers()`, e atualizar `SPARK_VERTEX_SHADER` (`attribute vec4 aColorHeat;`).

*(Nota: **M3** é independente de **M14** — o buffer de Transform Feedback usa `vec4 aColorCurve` float direto na GPU.)*

### 5. Dependências e Riscos Técnicos

- **Dependências:** Requer **M1** e **M13**. Independente de **M3** (otimiza especificamente o caminho CPU/fallback).
- **Risco:** Esquecer `normalized = true` no construtor de `InstancedBufferAttribute` faria o shader receber cores `[0..255]` explodindo o bloom em branco total. **Verificação:** confirmar `attr.normalized === true`.

---

## M3 — Simulação de Faíscas em GPU via WebGL2 Transform Feedback

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (padrão WebGL2 Transform Feedback *ping-pong* com `gl.RASTERIZER_DISCARD`, validado em benchmarks TU Wien — ponto de corte vantajoso acima de ~4.000 partículas).
- **Prioridade:** **P2 (Média)**.
- **Justificativa:** Move até **`200.000` faíscas sem sub-emissores** (sub-faíscas de rastro, faíscas de subida, estrelas simples de *Peony*, *Strobe*, *Ring*, *Heart*, *Saturn* sem *shed*) totalmente para a GPU, eliminando `3,30 MB/frame` de upload e reduzindo em **> 90%** o tempo de *main thread* em finais apoteóticos.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/engine/GpuSparkSystem.ts` | **Criar** | Classe `GpuSparkSystem` (ping-pong VAOs/VBOs, `ringCursor`, `queueSpawn(...)`, `step(dt, time)` via TF, `render(camera, viewportHeight)`), classe `GpuSparkRenderPass extends Pass` (`postprocessing`), detecção `isSupported(renderer)`. |
| `src/engine/shaders.ts` | Modificar | **Novos:** `SPARK_TF_VERTEX_SHADER` (`#version 300 es`), `SPARK_TF_FRAGMENT_SHADER` (dummy), `GPU_SPARK_RENDER_VS` (`#version 300 es`), `GPU_SPARK_RENDER_FS` (`#version 300 es`, reutilizando a lógica de **M1** e **INV-01**). |
| `src/engine/SceneRenderer.ts` | Modificar | Integrar `GpuSparkSystem` + `GpuSparkRenderPass` entre `RenderPass` e `EffectPass(Bloom, AgX)` (**zero hacks em `__webglBuffer` privado do Three.js!** — Resolve **D7**). |
| `src/engine/FireworkEngine.ts` / `pools/SparkPool.ts` | Modificar | Quando `gpuSparks.enabled`: estrelas sem sub-emissores e sem `flutter` são roteadas via `gpuSparks.queueSpawn(...)`; CPU `SparkPool` gerencia apenas até `MAX_MOTHER_STARS = 4096` estrelas-mãe com `shedRate > 0`, `behavior !== NONE`, `flutterAmp > 0` ou `ribbonId >= 0`. |

### 3. Contratos de Dados e Parâmetros (Layout Definitivo Unificado: 24 Floats / 96 Bytes — Resolve D7!)

> [!IMPORTANT]
> **Resolução da lacuna D7 do relatório §6.3/§7.5:** o shader TF do relatório mantinha apenas `16 floats`, não preservava `aPhysParams` nem `aColorPack` nas saídas `out`, e omitia o empacotamento de `streakTime`, `brightness`, `flicker` e `curveId`. Para evitar perda de precisão, respeitar **INV-03** e suportar 100% dos efeitos (incluindo `strobe`, `brocade` e `kamuro`) na GPU, o layout intercalado **definitivo** é de **24 floats = 96 bytes/faísca** (`2 × 200.000 × 96 B = 38,4 MB` VRAM total):

| Offset (bytes) | Atributo TF (`in` / `out`) | Tipo | Componentes Exatos |
| :---: | :--- | :---: | :--- |
| `0` | `aPosLife` / `vOutPosLife` | `vec4` | `x, y, z` = posição mundo; `w` = `age` (`>= maxLife` → morta) |
| `16` | `aVelMaxLife` / `vOutVelMaxLife` | `vec4` | `x, y, z` = velocidade mundo; `w` = `maxLife` |
| `32` | `aPhysParams` / `vOutPhysParams` | `vec4` | `x` = `quadDrag`, `y` = `linDrag`, `z` = `gravScale`, `w` = `turbulence` |
| `48` | `aColorCurve` / `vOutColorCurve` | `vec4` | `x, y, z` = `cr, cg, cb` (`[0, 1]`); `w` = `(curveId + 0.5) / 8.0` |
| `64` | `aRenderParams` / `vOutRenderParams` | `vec4` | `x` = `size`, `y` = `brightness`, `z` = `heatInit`, `w` = `streakTime` |
| `80` | `aFlicker` / `vOutFlicker` | `vec4` | `x` = `flickerFreq`, `y` = `flickerPhase`, `z` = `flickerMode`, `w` = `0.0` (reservado) |

**Constantes e Capacidades:**

| Nome | Valor | Unidade | Finalidade |
| :--- | :--- | :--- | :--- |
| `GPU_MAX_SPARKS` | `200_000` | faíscas | Capacidade do ring buffer GPU (`2 × 19,2 MB = 38,4 MB` VRAM) |
| `MAX_MOTHER_STARS` | `4096` | estrelas | Capacidade CPU quando `gpuSparks.enabled === true` |
| `SPAWN_STAGING_MAX` | `8192` | spawns/frame | Buffer temporário pré-alocado (`Float32Array(8192 * 24)`) para `gl.bufferSubData` |
| `STRIDE_FLOATS` / `STRIDE_BYTES` | `24` / `96` | floats / B | Layout intercalado idêntico em `readBuf` e `writeBuf` |
| `ringCursor` | `0 .. GPU_MAX_SPARKS-1` | índice | Avança em módulo `GPU_MAX_SPARKS`; evita *swap-remove* na GPU |

### 4. Procedimento de Implementação

#### A. Vertex Shader de Atualização (`SPARK_TF_VERTEX_SHADER` + `SPARK_TF_FRAGMENT_SHADER` — `#version 300 es`)

*(Nota: assim como em `FireworkEngine.ts:1537`, vento + curl aplicam-se apenas quando `turb > 0.01`. No link do `tfProgram`, chamar obrigatoriamente `gl.transformFeedbackVaryings(tfProgram, ['vOutPosLife','vOutVelMaxLife','vOutPhysParams','vOutColorCurve','vOutRenderParams','vOutFlicker'], gl.INTERLEAVED_ATTRIBS)` **antes** de `gl.linkProgram(tfProgram)`.)*

```glsl
// SPARK_TF_FRAGMENT_SHADER (dummy obrigatório para link WebGL2)
#version 300 es
precision lowp float;
void main() {}
```

```glsl
#version 300 es
precision highp float;

layout(location = 0) in vec4 aPosLife;
layout(location = 1) in vec4 aVelMaxLife;
layout(location = 2) in vec4 aPhysParams;
layout(location = 3) in vec4 aColorCurve;
layout(location = 4) in vec4 aRenderParams;
layout(location = 5) in vec4 aFlicker;

out vec4 vOutPosLife;
out vec4 vOutVelMaxLife;
out vec4 vOutPhysParams;
out vec4 vOutColorCurve;
out vec4 vOutRenderParams;
out vec4 vOutFlicker;

uniform float uDt;
uniform float uTime;
uniform float uGravity;
uniform float uWindX;
uniform float uWindZ;
uniform float uAltShear;
uniform float uCurlSpatialFreq;
uniform float uCurlTimeSpeed;
uniform float uCurlStrength;
uniform sampler3D uCurlTex;

void main() {
  // Pass-through immutable attributes so interleaved ping-pong buffer stays intact
  vOutPhysParams = aPhysParams;
  vOutColorCurve = aColorCurve;
  vOutRenderParams = aRenderParams;
  vOutFlicker = aFlicker;

  float age = aPosLife.w + uDt;
  if (age >= aVelMaxLife.w) {
    vOutPosLife = vec4(0.0, -9999.0, 0.0, aVelMaxLife.w);
    vOutVelMaxLife = aVelMaxLife;
    return;
  }

  float lifeRatio = age / aVelMaxLife.w;
  vec3 pos = aPosLife.xyz;
  vec3 vel = aVelMaxLife.xyz;

  float speed = length(vel);
  float effQuad = aPhysParams.x * (1.0 + 0.95 * lifeRatio);
  float damp = 1.0 / (1.0 + (effQuad * speed + aPhysParams.y) * uDt);
  vel *= damp;
  vel.y -= uGravity * aPhysParams.z * uDt;

  // M7 Stratified wind + M6 Curl Noise 3D
  float windScale = clamp(0.4 + uAltShear * pos.y, 0.4, 2.2);
  float turb = aPhysParams.w;
  if (turb > 0.01) {
    vec3 curlUv = pos * uCurlSpatialFreq + vec3(uTime * uCurlTimeSpeed, 0.0, -uTime * uCurlTimeSpeed * 0.6);
    vec3 curl = texture(uCurlTex, curlUv).xyz;
    float turbScale = turb * uCurlStrength * (0.25 + 0.75 * lifeRatio) * uDt;
    vel.x += uWindX * 0.45 * windScale * uDt + curl.x * turbScale;
    vel.y += curl.y * turbScale * 0.55;
    vel.z += uWindZ * 0.45 * windScale * uDt + curl.z * turbScale;
  }

  vOutPosLife = vec4(pos + vel * uDt, age);
  vOutVelMaxLife = vec4(vel, aVelMaxLife.w);
}
```

#### B. `flushPendingSpawns` (Wrap Split Seguro), `curlGlTex` Nativo e `renderer.state.reset()`

- **Textura 3D nativa (`curlGlTex`):** criar com `gl.createTexture()`, `gl.bindTexture(gl.TEXTURE_3D, this.curlGlTex)`, `gl.texImage3D(gl.TEXTURE_3D, 0, hasFloatLinear ? gl.RGBA32F : gl.RGBA16F, N, N, N, 0, gl.RGBA, gl.FLOAT, rgba)` (ou `gl.RGBA8` mapeando `[-max, +max] → [0..255]` se `OES_texture_float_linear` e `RGBA16F` linear não existirem), `gl.texParameteri` (`LINEAR`, `REPEAT`) — **zero acesso a `__webglTexture` privado do Three.js**.
- **Wrap split obrigatório em `gl.bufferSubData`:** se `this.ringCursor + count > this.capacity`, gravar em duas chamadas para evitar `GL_INVALID_VALUE`:

```typescript
private flushPendingSpawns(gl: WebGL2RenderingContext): void {
  const count = this.pendingCount;
  if (count === 0) return;

  gl.bindBuffer(gl.ARRAY_BUFFER, this.readBuf);
  const firstPart = Math.min(count, this.capacity - this.ringCursor);
  gl.bufferSubData(
    gl.ARRAY_BUFFER,
    this.ringCursor * STRIDE_BYTES,
    this.staging.subarray(0, firstPart * STRIDE_FLOATS)
  );
  const remainder = count - firstPart;
  if (remainder > 0) {
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      0,
      this.staging.subarray(firstPart * STRIDE_FLOATS, count * STRIDE_FLOATS)
    );
  }
  this.ringCursor = (this.ringCursor + count) % this.capacity;
  this.pendingCount = 0;
}
```

*(Nota: `.subarray()` apenas cria uma *view* — zero cópia de dados; para zero-GC estrito usar `gl.bufferSubData(target, dstByteOffset, srcData, srcOffset, length)` nativo do WebGL2!)*

```typescript
// GpuSparkSystem.ts — step(dt, elapsedTime)
public step(dt: number, elapsedTime: number): void {
  const gl = this.gl;

  // 1. Flush queued spawns into current readBuf via ring buffer (zero allocations)
  this.flushPendingSpawns(gl);

  // 2. Transform Feedback update pass (readVAO -> writeBuf)
  gl.bindVertexArray(this.readVao);
  gl.useProgram(this.tfProgram);
  gl.uniform1f(this.uTfDt, dt);
  gl.uniform1f(this.uTfTime, elapsedTime);
  gl.uniform1f(this.uTfGravity, 9.8);
  gl.uniform1f(this.uTfWindX, 0.75);
  gl.uniform1f(this.uTfWindZ, -0.2);
  gl.uniform1f(this.uTfAltShear, 0.035);
  gl.uniform1f(this.uTfCurlFreq, 0.085);
  gl.uniform1f(this.uTfCurlSpeed, 0.18);
  gl.uniform1f(this.uTfCurlStrength, 0.65);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_3D, this.curlGlTex);
  gl.uniform1i(this.uTfCurlTex, 0);

  gl.enable(gl.RASTERIZER_DISCARD);
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.tf);
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.writeBuf);

  gl.beginTransformFeedback(gl.POINTS);
  gl.drawArrays(gl.POINTS, 0, this.capacity);
  gl.endTransformFeedback();

  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
  gl.disable(gl.RASTERIZER_DISCARD);
  gl.bindVertexArray(null);

  // 3. Swap ping-pong buffers & VAOs
  this.swapBuffers();

  // 4. CRITICAL: sync Three.js cached WebGL state!
  this.threeRenderer.state.reset();
}
```

#### C. `GpuSparkRenderPass` (`postprocessing` `Pass`) e Shaders `#version 300 es`

- `GpuSparkRenderPass extends Pass` (`import { Pass } from 'postprocessing'`), `super('GpuSparkRenderPass')`, `this.needsSwap = false`.
- Inserido no `EffectComposer` em `SceneRenderer.ts` **entre** `RenderPass` e `EffectPass(Bloom, AgX)`.
- Assinatura exata compatível com `postprocessing` v6.39.0:
  ```typescript
  public override render(
    renderer: THREE.WebGLRenderer,
    inputBuffer: THREE.WebGLRenderTarget | null
  ): void {
    if (!inputBuffer) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    renderer.setRenderTarget(inputBuffer); // evita acesso a __webglFramebuffer privado!
    gl.viewport(0, 0, inputBuffer.width, inputBuffer.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);

    // bind renderProgram, uViewMatrix = camera.matrixWorldInverse, uProjMatrix = camera.projectionMatrix,
    // uInvFocal, uViewportHeight, uTime, uGradientLUT (tex nativa criada via gl.texImage2D com os mesmos bytes de buildThermalGradientLUT!)
    gl.bindVertexArray(this.renderVao);
    gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, this.capacity);
    gl.bindVertexArray(null);

    renderer.state.reset(); // CRITICAL
  }
  ```

```glsl
// GPU_SPARK_RENDER_VS (#version 300 es)
#version 300 es
precision highp float;

layout(location = 0) in vec2 aQuadPos;       // divisor = 0: (-1,0), (1,0), (1,1), (-1,1)
layout(location = 1) in vec4 aPosLife;       // divisor = 1
layout(location = 2) in vec4 aVelMaxLife;    // divisor = 1
layout(location = 3) in vec4 aColorCurve;    // divisor = 1: rgb + (curveId+0.5)/8
layout(location = 4) in vec4 aRenderParams;  // divisor = 1: size, brightness, heatInit, streakTime
layout(location = 5) in vec4 aFlicker;       // divisor = 1: freq, phase, mode, 0

uniform mat4 uViewMatrix;
uniform mat4 uProjMatrix;
uniform float uInvFocal;
uniform float uViewportHeight;
uniform float uTime;

out vec2 vLocal;
out float vSegLenRatio;
out vec3 vColor;
out float vAlpha;
out float vHeat;
out float vFlickerMod;
out vec2 vLifeCurve;

void main() {
  float age = aPosLife.w;
  float maxLife = aVelMaxLife.w;
  if (age >= maxLife || maxLife <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float lifeRatio = clamp(age / maxLife, 0.0, 1.0);
  float shutter = aRenderParams.w * (1.0 - lifeRatio * 0.25);
  vec3 pos = aPosLife.xyz;
  vec3 prevPos = pos - aVelMaxLife.xyz * shutter; // INV-03: FPS-independent

  vec3 viewHead = (uViewMatrix * vec4(pos, 1.0)).xyz;
  if (viewHead.z > -0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 viewTail = (uViewMatrix * vec4(prevPos, 1.0)).xyz;

  float baseSize = aRenderParams.x * (0.45 + 0.55 * (1.0 - lifeRatio));
  float worldPerPixel = (-viewHead.z * uInvFocal) / max(uViewportHeight, 1.0);
  float r = max(baseSize, worldPerPixel * 1.55); // INV-04
  float energyScale = clamp(baseSize / r, 0.35, 1.0);

  vec3 viewDir = normalize(-viewHead);
  vec3 delta = viewTail - viewHead;
  vec3 tangent = delta - dot(delta, viewDir) * viewDir;
  float segLen = length(tangent);
  float L = min(segLen, max(r * 32.0, 7.5));
  vec3 axisAlong = (segLen > 0.0002) ? (tangent / segLen) : vec3(0.0, 1.0, 0.0);
  vec3 axisPerp = normalize(cross(axisAlong, viewDir));

  float s = mix(-r, L + r, aQuadPos.y);
  vec3 viewPos = viewHead + axisAlong * s + axisPerp * (aQuadPos.x * r);
  viewPos.z += (segLen > 0.0002) ? (delta.z * (L / segLen) * aQuadPos.y * 0.25) : 0.0;

  float fadeOut = (lifeRatio < 0.65)
    ? (1.0 - lifeRatio * 0.22)
    : pow(max(0.0, 1.0 - (lifeRatio - 0.65) / 0.35), 1.45) * 0.857;
  float fadeIn = min(1.0, age * 35.0);

  float flick = 1.0;
  if (aFlicker.z > 0.75) {
    float wave = 0.5 + 0.5 * sin(uTime * aFlicker.x + aFlicker.y);
    flick = 0.05 + 1.55 * smoothstep(0.58, 0.94, wave);
  } else if (aFlicker.z > 0.25) {
    float w1 = 0.5 + 0.5 * sin(uTime * aFlicker.x + aFlicker.y);
    float w2 = 0.5 + 0.5 * sin(uTime * aFlicker.x * 1.73 + aFlicker.y * 2.1);
    flick = 0.42 + 0.95 * pow(w1 * w2, 1.4);
  }

  vLocal = vec2(aQuadPos.x, s / r);
  vSegLenRatio = L / r;
  vColor = aColorCurve.rgb;
  vAlpha = aRenderParams.y * fadeOut * fadeIn * energyScale;
  vHeat = aRenderParams.z * pow(1.0 - lifeRatio, 1.4);
  vFlickerMod = flick;
  vLifeCurve = vec2(lifeRatio, aColorCurve.w);
  gl_Position = uProjMatrix * vec4(viewPos, 1.0);
}

// GPU_SPARK_RENDER_FS (#version 300 es)
#version 300 es
precision highp float;
uniform sampler2D uGradientLUT;
in vec2 vLocal;
in float vSegLenRatio;
in vec3 vColor;
in float vAlpha;
in float vHeat;
in float vFlickerMod;
in vec2 vLifeCurve;
out vec4 fragColor;

vec3 pyrotechnicComplement(vec3 c) {
  if (c.r > 0.8 && c.g < 0.35 && c.b < 0.4) return vec3(0.18, 1.0, 0.52);
  if (c.g > 0.8 && c.r < 0.35) return vec3(1.0, 0.22, 0.45);
  if (c.b > 0.8 && c.r < 0.35) return vec3(1.0, 0.76, 0.30);
  if (c.r > 0.8 && c.g > 0.6 && c.b < 0.45) return vec3(0.20, 0.58, 1.0);
  if (c.r > 0.6 && c.b > 0.8) return vec3(0.22, 0.98, 0.85);
  return vec3(1.0, 0.78, 0.36);
}

void main() {
  float t = clamp(vLocal.y, 0.0, vSegLenRatio);
  float along = (vSegLenRatio > 0.001) ? (t / vSegLenRatio) : 0.0;
  float widthAtT = mix(1.0, 0.34, along);
  float dist = length(vec2(vLocal.x, vLocal.y - t)) / widthAtT;
  if (dist >= 1.0) discard;

  float core = exp(-dist * dist * 22.0);
  float midGlow = exp(-dist * 3.8) * (1.0 - dist);
  float softEdge = pow(1.0 - dist, 2.4) * 0.24;
  float tailFalloff = mix(1.0, 0.14, pow(along, 0.72));

  vec4 lut = texture(uGradientLUT, vLifeCurve);
  float isShiftRow = step(0.50, vLifeCurve.y) * step(vLifeCurve.y, 0.625);
  vec3 shadedColor = mix(vColor, mix(lut.rgb, pyrotechnicComplement(vColor), isShiftRow), lut.a);

  vec3 pureColor = pow(max(shadedColor, vec3(0.001)), vec3(1.18));
  vec3 coreColor = mix(shadedColor, vec3(1.0, 0.97, 0.92), clamp((0.32 + 0.42 * vHeat) * (1.0 - along * 0.65), 0.0, 0.78));
  float hdrBoost = mix(1.05, 2.35, vHeat);
  vec3 emission = (coreColor * core * 1.45 + pureColor * (midGlow * 0.95 + softEdge)) * tailFalloff;
  fragColor = vec4(emission * vAlpha * vFlickerMod * hdrBoost, 1.0);
}
```

### 5. Dependências e Riscos Técnicos

- **Dependências:** Requer **M1** (LUT), **M6** (`uCurlTex`), **M7** (vento estratificado) e **M13** (separação estrelas-mãe vs. faíscas simples).
- **Cuidado crítico — `renderer.state.reset()` após Transform Feedback:**
  - *Por quê:* O Three.js faz cache interno de `currentBoundVAO`, `currentProgram`, `activeTexture`, `enabledAttributes`, `blend`, `depthTest` e `cullFace`. As chamadas diretas `gl.bindVertexArray`, `gl.useProgram`, `gl.enable(gl.RASTERIZER_DISCARD)` e `gl.bindBufferBase` dessincronizam esse cache. Sem `this.renderer.state.reset()`, o `EffectComposer` pode renderizar tela preta, ignorar o `BloomEffect` ou falhar silenciosamente com `GL_INVALID_OPERATION` em draw calls subsequentes.
  - *Como verificar:* Zero erros no console (`gl.getError() === 0`), smoke/flash/bloom/AgX funcionando identicamente ao modo CPU ao disparar rajadas mistas (`kamuro` + `peony` + `crossette`).
- **Limitação WebGL2 (`OES_texture_float_linear` em `Data3DTexture`):** verificar `gl.getExtension('OES_texture_float_linear')`; se ausente, exportar `CurlField3D` como `THREE.HalfFloatType` ou `THREE.RGBAFormat` + `UnsignedByteType` (com remapeamento `* 2.0 - 1.0` multiplicado por `curlMaxMag` no shader).
- **Fallback automático:** `GpuSparkSystem.isSupported(renderer)` valida `gl instanceof WebGL2RenderingContext`, criação dos VAOs/TF e `gl.getProgramParameter(tfProgram, gl.LINK_STATUS)`. Se falhar (ou via flag debug `?cpu=1`), o motor roda 100% no `SparkPool` CPU + **M14** (`55.000` faíscas).
- **Descarte (`dispose()`):** deletar `readBuf`, `writeBuf`, `quadVbo`, `quadIbo`, `readVao`, `writeVao`, `renderVao`, `tf`, `tfProgram`, `renderProgram` e `curlTex3D`.

---

## M4 — Renderizador de Fitas Contínuas (*Ribbon Trails*)

### 1. Classificação e Prioridade

- **Classificação técnica:** **Adaptável** (inspirado em `RendererType.TRAIL` de `NewKrok/three-particles` e `plume`, adaptado com histórico circular fixo para estrelas de cauda longa).
- **Prioridade:** **P2 (Média)**.
- **Justificativa:** Desenha caudas contínuas e sedosas em `willow`, `kamuro` e `palm` sem pontilhado em curvas acentuadas, economizando `15k–25k` sub-faíscas por rajada.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/engine/RibbonRenderer.ts` | **Criar** | Classe `RibbonRenderer` (`MAX_RIBBONS = 1200`, `RIBBON_NODES = 14`, free-list `Int16Array`, `allocate(x, y, z, r, g, b, width, curveId)`, `release(id)`, `pushSample(id, x, y, z, dt)`, `writeGpuBuffers()`, `dispose()`). |
| `src/engine/shaders.ts` | Modificar | **Novos:** `RIBBON_VERTEX_SHADER`, `RIBBON_FRAGMENT_SHADER`. |
| `src/engine/SceneRenderer.ts` | Modificar | Adicionar `ribbonMesh` (`renderOrder = 2`, `AdditiveBlending`, `depthWrite: false`, `depthTest: false`, `DoubleSide`). |
| `src/engine/pools/SparkPool.ts` | Modificar | Campo `ribbonId: Int16Array` (`-1` se inativo); ao executar `remove(i)` em estrela com `ribbonId >= 0`, chamar `ribbons.release(ribbonId)`. |
| `src/engine/bursts/classic.ts` & `structural.ts` | Modificar | Ativar ribbons em `willow`, `kamuro` e `palm` e reduzir `shedRate` (valores reais corrigidos — **D3**!). |

### 3. Contratos de Dados e Parâmetros

#### A. Valores Reais de `shedRate` a Alterar (Correção D3!)

| Efeito | `shedRate` Atual no Código (`FireworkEngine.ts`) | `shedRate` Alvo com Ribbon | Motivo |
| :--- | :---: | :---: | :--- |
| `willow` | **`30`** (linha 751) *(relatório dizia 28)* | **`10`** | Corpo principal do arco agora é fita contínua |
| `kamuro` | **`40`** (linha 1350) | **`14`** | Mantém fios de glitter esparsos ao redor da fita |
| `palm` (líder `b === 0`) | **`58`** (linha 892) *(relatório dizia 45)* | **`18`** | Tronco espesso + 6 fitas por ramo |
| `palm` (seguidores `b = 1..5`) | **`30`** (linha 892) | **`10`** | Ramo cheio sem estourar `MAX_SPARKS` |

#### B. Novos Parâmetros

| Nome | Tipo | Valor Inicial | Mín / Máx | Unidade | Finalidade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `MAX_RIBBONS` | `number` | `1200` | `512 / 2048` | fitas | Capacidade simultânea (**`1200 × 13 quads × 2 = 31.200` triângulos**) |
| `RIBBON_NODES` | `number` | `14` | `8 / 24` | nós/fita | Histórico circular por estrela |
| `SAMPLE_INTERVAL` | `number` | `0.025` | `0.016 / 0.04` | s | Janela temporal total: `14 × 0.025 = 0.35 s` |
| `RIBBON_TAPER_MIN` | `number` | `0.22` | `0.10 / 0.40` | razão | Largura na ponta mais antiga da fita |
| `RIBBON_WIDTH_WORLD` | `number` | `0.22` (`willow`/`kamuro`), `0.30` (`palm` líder) | `0.14 / 0.45` | mundo | Espessura base orientada à câmera (+ piso `minRadius` **INV-04**) |

### 4. Procedimento de Implementação

- **Geometria (`BufferGeometry` pré-alocada):**
  - Para cada ribbon `r ∈ [0, MAX_RIBBONS)`, `14` nós × `2` vértices (`side = -1 / +1`) = `28` vértices/ribbon (`33.600` vértices totais), indexados em `13` quads (`26` triângulos/ribbon, **`31.200` triângulos totais**).
  - Atributos dinâmicos por vértice: `aCurrPos (vec3)`, `aPrevPos (vec3)`, `aNextPos (vec3)`, `aColor (vec3)`, `aSideAndAge (vec2: x=±1, y=t∈[0,1])`, `aWidthCurve (vec2: x=width, y=(curveId+0.5)/8)`.
  - No `RIBBON_VERTEX_SHADER`, calcular tangente `T = normalize(aNextPos - aPrevPos)`, `viewDir = normalize(cameraPosition - aCurrPos)`, `perp = normalize(cross(T, viewDir))`, aplicar `width = max(aWidth * mix(1.0, 0.22, t), worldPerPixel * 1.55)` (**INV-04**) e deslocar `aCurrPos + perp * side * width`.
  - No `RIBBON_FRAGMENT_SHADER`, amostrar `uGradientLUT` (**M1**) usando `(t, curveY)` e aplicar perfil gaussiano transversal (`exp(-side*side*6.0)`) + `tailFalloff = pow(1.0 - t, 1.35)` em `AdditiveBlending`.

- **Avanço circular (`pushSample`) e `writeGpuBuffers`:**
  ```typescript
  public pushSample(id: number, x: number, y: number, z: number, dt: number): void {
    if (id < 0 || !this.active[id]) return;
    const base = id * RIBBON_NODES * 3;
    // Always keep node[head] glued to the live star head for zero lag
    const h = this.head[id];
    this.nodePos[base + h * 3] = x;
    this.nodePos[base + h * 3 + 1] = y;
    this.nodePos[base + h * 3 + 2] = z;

    this.sampleAccum[id] += dt;
    if (this.sampleAccum[id] >= SAMPLE_INTERVAL) {
      this.sampleAccum[id] -= SAMPLE_INTERVAL;
      const nextHead = (h + 1) % RIBBON_NODES;
      this.head[id] = nextHead;
      this.nodePos[base + nextHead * 3] = x;
      this.nodePos[base + nextHead * 3 + 1] = y;
      this.nodePos[base + nextHead * 3 + 2] = z;
    }
  }
  ```
  - Em `writeGpuBuffers()`, para cada fita `r` ativa, percorre `n = 0..RIBBON_NODES-1` na ordem `(head - n + RIBBON_NODES) % RIBBON_NODES` (`n=0` é a ponta viva, `n=13` é a cauda), escreve os pares de vértices `side = -1 / +1` com `ageT = n / (RIBBON_NODES - 1)`, e `prev`/`next` clampados em `[0, RIBBON_NODES - 1]`. Para fitas inativas, escreve `width = 0` (descartado pelo vertex shader).

- **Cuidado crítico — Preenchimento inicial dos 14 nós:**
  ```typescript
  public allocate(x: number, y: number, z: number, r: number, g: number, b: number, width: number, curveId: number): number {
    if (this.freeTop === 0) return -1;
    const id = this.freeList[--this.freeTop];
    const base = id * RIBBON_NODES * 3;
    // CRITICAL: fill ALL 14 nodes with initial position (x, y, z)
    // to prevent streak artifacts crossing the sky from (0,0,0) or old burst!
    for (let n = 0; n < RIBBON_NODES; n++) {
      const o = base + n * 3;
      this.nodePos[o] = x;
      this.nodePos[o + 1] = y;
      this.nodePos[o + 2] = z;
    }
    this.head[id] = 0;
    this.sampleAccum[id] = 0;
    this.active[id] = 1;
    this.colR[id] = r; this.colG[id] = g; this.colB[id] = b;
    this.width[id] = width;
    this.curveId[id] = curveId;
    return id;
  }
  ```

### 5. Dependências e Riscos Técnicos

- **Dependências:** Requer **M1** (LUT) e **M13** (`SparkPool`).
- **Cuidado crítico (14 nós):** Sem o pré-preenchimento acima, a fita reciclada liga a posição do fogo anterior até o novo disparo formando um "raio" atravessando toda a tela no primeiro frame. *Verificação:* disparar `kamuro`, aguardar acabar, disparar `willow` no lado oposto do céu — zero linhas conectando os dois pontos.
- **Risco de largura zero / `NaN`:** Quando todos os nós são iguais no frame 0, `aNextPos - aPrevPos` é zero. O vertex shader deve checar `float lenT = length(delta); vec3 T = (lenT > 1e-4) ? delta / lenT : vec3(0.0, 1.0, 0.0);` para evitar `NaN` (quad preto).

---

## M5 — Partículas *Stateless* Analíticas para Micro-estalos

### 1. Classificação e Prioridade

- **Classificação técnica:** **Adaptável** (cinemática fechada no vertex shader baseada exclusivamente em `uTime - aSpawnTime`).
- **Prioridade:** **P3 (Opcional)**.
- **Justificativa:** Micro-faíscas de `crackling` e `timerain` vivem apenas `0.18–0.36 s` e não têm sub-emissores; avaliá-las analiticamente elimina atualização CPU por frame e não consome slots de `SparkPool` nem de `GpuSparkSystem`.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/engine/SceneRenderer.ts` | Modificar | **Novos:** `StatelessSparkBuffers`, `statelessGeo` (`MAX_STATELESS = 16000`), `statelessMat`, `statelessMesh` (`renderOrder = 3`, `AdditiveBlending`), `spawnStateless(...)`. |
| `src/engine/shaders.ts` | Modificar | **Novo:** `STATELESS_SPARK_VS` (reaproveita `SPARK_FRAGMENT_SHADER` de **M1**!). |
| `src/engine/bursts/secondary.ts` | Modificar | Rotear micro-faíscas de `triggerCrackleBurst` e `triggerTimeRainPop` para `ctx.stateless?.spawn(...)` com fallback para `ctx.sparks.spawn(...)`. |

### 3. Contratos de Dados e Parâmetros

| Atributo (gravado só no spawn) | Tipo | Capacidade / Faixa | Finalidade |
| :--- | :---: | :--- | :--- |
| `aSpawnPos` | `vec3` | mundo | Posição inicial $\vec{p}_0$ |
| `aInitVel` | `vec3` | m/s | Velocidade inicial $\vec{v}_0$ |
| `aTiming` | `vec2` | `x = spawnTime (s)`, `y = maxLife (0.18..0.36 s)` | $t = uTime - spawnTime$ |
| `aPhys` | `vec2` | `x = dragK ∈ [1.8, 3.0]`, `y = gravScale ∈ [0.3, 0.6]` | Equação fechada |
| `aVisual` | `vec4` | `x=size`, `y=brightness`, `z=streakTime`, `w=(curveId+0.5)/8` | Aparência + **M1** + **INV-03** |
| `aColor` | `vec3` | linear `[0, 1]` | Cor base |

**Total:** `16.000 × 68 B` (`17 floats` = `1.088.000 B ≈ 1,04 MiB`) VRAM, **zero upload por frame fora de spawns** (ring cursor + `addUpdateRange` apenas no bloco alterado!).

### 4. Procedimento de Implementação

**Equação fechada de posição e velocidade (preserva INV-03 e INV-04):**
$$\vec{p}(t) = \vec{p}_0 + \vec{v}_0 \cdot \frac{1 - e^{-k t}}{k} + \left(0, -\frac{1}{2} g s_g t^2, 0\right)$$
$$\vec{v}(t) = \frac{d\vec{p}}{dt} = \vec{v}_0 \cdot e^{-k t} + \left(0, -g s_g t, 0\right)$$

```glsl
// STATELESS_SPARK_VS (trecho central)
float t = uTime - aTiming.x;
if (t < 0.0 || t >= aTiming.y) {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  return;
}
float lifeRatio = t / aTiming.y;
float k = max(aPhys.x, 0.01);
float expKt = exp(-k * t);
float g = 9.8 * aPhys.y;

vec3 pos = aSpawnPos + aInitVel * ((1.0 - expKt) / k) + vec3(0.0, -0.5 * g * t * t, 0.0);
vec3 vel = aInitVel * expKt + vec3(0.0, -g * t, 0.0);
float shutter = aVisual.z * (1.0 - lifeRatio * 0.25);
vec3 prevPos = pos - vel * shutter; // INV-03: FPS-independent!
```

### 5. Dependências e Riscos Técnicos

- **Dependências:** Requer **M1** (`uGradientLUT`) e **M9** (`timerain`).
- **Risco:** Como `uTime` cresce continuamente, garantir `precision highp float` no vertex shader para manter precisão sub-milissegundo após horas de execução aberta.

---

## M10 — Plano de Água Noturno com Reflexo *Screen-Space* e *Soft Particles*

### 1. Classificação e Prioridade

- **Classificação técnica:** **Experimental** *(reflexo planar procedural/screen-space em pipeline HDR sem geometria sólida prévia; o subcomponente **Soft Particles** isolado é **Adaptável** quando geometria opaca 3D existir)*.
- **Prioridade:** **P3 (Opcional)**.
- **Justificativa:** Enriquece dramaticamente a composição visual com reflexo colorido ondulado na base da tela e referencial de horizonte, com toggle explícito para manter o céu preto minimalista quando desejado.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/engine/SceneRenderer.ts` | Modificar | Criar `WaterMesh` (`PlaneGeometry` em `y = WATER_Y`, `renderOrder = -1`, `visible = false` por padrão), método `setWaterEnabled(enabled: boolean)`. **Não** ler `DepthTexture` do mesmo FBO dentro de `RenderPass` (**Resolve D11!**). |
| `src/engine/shaders.ts` | Modificar | **Novos:** `WATER_VS`, `WATER_FS` (lê `uLightPos`/`uLightColor` + `uTime` para reflexos especulares ondulados e linha de horizonte sutil) e fade analítico suave de interseção com a água (`uWaterY`, `uSoftScale`). |
| `src/ui/Sidebar.ts`, `index.html`, `src/style.css`, `src/main.ts` | Modificar | Adicionar botão toggle discreto "Reflexo / Horizonte" no rodapé da sidebar (`onToggleWater(enabled)`). |

### 3. Contratos de Dados e Parâmetros

| Nome | Tipo | Valor Inicial | Mín / Máx | Unidade | Finalidade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `WATER_Y` | `number` | `-2.0` | `-6.0 / 0.0` | m | Altura do plano de água abaixo dos lançamentos |
| `REFLECTION_INTENSITY` | `number` | `0.28` | `0.10 / 0.50` | razão | Escala de brilho refletido (abaixo do bloom exagerado) |
| `RIPPLE_FREQ` | `number` | `0.45` | `0.2 / 1.2` | m⁻¹ | Frequência das ondulações procedurais |
| `RIPPLE_AMP` | `number` | `0.012` | `0.004 / 0.03` | rad | Perturbação da normal / UV de reflexo |
| `SOFT_PARTICLE_SCALE` | `number` | `0.35` | `0.15 / 1.0` | m | Distância de suavização analítica acima de `WATER_Y` |
| `waterEnabled` (default) | `boolean` | `false` | — | flag | Preserva céu preto minimalista na abertura; usuário ativa pelo toggle |

### 4. Procedimento de Implementação

> [!WARNING]
> **Resolução crítica do feedback loop WebGL2 (D11):** no `postprocessing` v6, `EffectComposer` **já cria `depthBuffer: true` por padrão** nos render targets internos mesmo com `WebGLRenderer({ depth: false })`. Porém, tentar ler uma `DepthTexture` do **mesmo FBO** onde `SmokeMesh`/`SparkMesh` estão sendo desenhados dentro de `RenderPass` gera `GL_INVALID_OPERATION: Feedback loop formed between Framebuffer and active Texture`.
>
> **Estratégia correta em 2 níveis:**
> 1. **Para o plano de água (sem geometria opaca 3D extra):** usar *soft intersection* analítico nos shaders de fumaça/faísca quando `uWaterEnabled > 0.5`:
>    ```glsl
>    float waterFade = (uWaterEnabled > 0.5)
>      ? smoothstep(0.0, uSoftScale, vWorldPos.y - uWaterY)
>      : 1.0;
>    ```
>    Zero feedback loop, zero `DepthTexture` extra (`0 MB` VRAM!), zero custo de re-render!
> 2. **Se geometria opaca 3D (silhueta de cidade/montanhas) for adicionada no futuro:** renderizá-la em um `RenderPass` dedicado antes de partículas e consumir a profundidade em um `Pass` separado via API nativa do `postprocessing` v6 (`this.needsDepthTexture = true` + `override setDepthTexture(depthTexture, depthPacking)`), nunca dentro do mesmo `RenderPass`.

- **Reflexo Planar Híbrido (`WATER_FS`, zero re-render da cena):**
  - `WATER_FS` projeta o raio refletido `reflect(-viewDir, rippleNormal)` sobre as até `MAX_DYNAMIC_LIGHTS = 10` luzes ativas (`uLightPos`, `uLightColor`) — produz reflexo imediato e vibrante dos clarões, cores e fumaça com zero custo de *scene re-render*!
  - `rippleNormal`: combinação de 2 ondas direcionais com `uTime` e `RIPPLE_FREQ` / `RIPPLE_AMP`.
  - Fresnel Schlick simplificado (`0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 4.0)`) atenua o reflexo próximo à borda inferior e destaca o horizonte.
  - Descarta fragmentos (`if (totalLight <= 0.002) discard;`) mantendo o fundo `#000000` sem luz ativa.
- **Descarte:** ao alternar `setWaterEnabled(false)`, apenas `waterMesh.visible = false` e `uWaterEnabled = 0.0`. Em `SceneRenderer.dispose()`, liberar `waterGeo` e `waterMat`.

### 5. Dependências e Riscos Técnicos

- **Dependências:** Reutiliza `uLightPos`/`uLightColor` de **M2** / `LightManager`. Independente de **M3–M5**.
- **Risco de UX:** O plano de água não pode competir com os fogos nem elevar o preto do céu acima de `rgb(0,0,0)` quando não houver explosões ativas (`REFLECTION_INTENSITY = 0.28`, zero luz = `discard`).

---

## Critérios Objetivos de Verificação e Checklist de Aceitação da Fase 3

- [ ] **M14:** `colorHeat` usa `Uint8Array(MAX_SPARKS * 4)` com `normalized = true`; upload em 55k reduzido para `3,08 MB/frame` (56 B/faísca) no caminho CPU/fallback.
- [ ] **M3:** `GpuSparkSystem.ts` executa ping-pong WebGL2 Transform Feedback com todas as 6 saídas `out` preservadas (`24 floats = 96 B/faísca`) e capacidade `200.000`.
- [ ] **M3:** `renderer.state.reset()` é chamado ao final de `step()` e de `GpuSparkRenderPass.render()`; `gl.getError() === 0`; `BloomEffect` + `AgX` intactos.
- [ ] **M3:** Fallback automático para CPU + **M14** confirmado (ex.: testando flag de bypass TF).
- [ ] **M4:** Todos os `14` nós do `RibbonRenderer` são inicializados com `(x, y, z)` no `allocate()`; zero linhas cruzando o céu ao reciclar ribbons.
- [ ] **M4:** `shedRate` reduzido a partir dos valores reais do código (`willow: 30→10`, `kamuro: 40→14`, `palm: 58/30→18/10`); liberação garantida de `ribbonId` no `swap-remove`.
- [ ] **M5:** `STATELESS_SPARK_VS` calcula posição e velocidade analítica (`prevPos = pos - vel * shutter`, **INV-03**) sem atualização CPU após spawn.
- [ ] **M10:** Toggle "Reflexo / Horizonte" inicia desligado (`#000000` preservado), ativa reflexos ondulados sincronizados às explosões com fade analítico em `uWaterY` (zero feedback loop WebGL2) quando ligado.
- [ ] **Descarte e Build:** `SceneRenderer.dispose()` libera todos os recursos GPU novos; `PATH="$HOME/.local/node/bin:$PATH" npm run build` conclui com código `0` e zero erros TypeScript.
