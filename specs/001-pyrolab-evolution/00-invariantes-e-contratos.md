# 00 — Invariantes e Contratos Arquiteturais (PyroLab)

**Documento vinculado ao índice:** [`spec.md`](./spec.md)  
**Escopo:** Transversal às Fases 1, 2 e 3 (M1–M14)  
**Idioma:** Documentação em `pt-BR`; código, tipos e comentários técnicos em inglês.

---

## 1. Invariantes Críticos a Preservar (INV-01 a INV-09)

Cada invariante abaixo protege um pilar real já validado no código-fonte atual. Nenhuma melhoria (M1–M14) pode violá-lo sem aprovação arquitetural explícita.

### INV-01 — Pipeline HDR + AgX Tone Mapping

- **Finalidade:** Preservar faixa dinâmica linear `> 1.0` até o `BloomEffect` e garantir dessaturação fílmica natural sob **AgX**, mantendo halos químicos saturados (vermelho Sr, verde Ba, azul Cu) e núcleo branco incandescente apenas no centro (`core`).
- **Implementação atual:**
  - `src/engine/SceneRenderer.ts:105` — `this.renderer.toneMapping = THREE.NoToneMapping;`
  - `src/engine/SceneRenderer.ts:106` — `this.renderer.outputColorSpace = THREE.SRGBColorSpace;`
  - `src/engine/SceneRenderer.ts:122–141` — `EffectComposer` com `frameBufferType: THREE.HalfFloatType`, `multisampling: 0`, `RenderPass` → `EffectPass(BloomEffect, ToneMappingEffect)`.
  - `BloomEffect`: `blendFunction: BlendFunction.ADD`, `mipmapBlur: true`, `luminanceThreshold: 0.78`, `luminanceSmoothing: 0.24`, `intensity: 0.88`, `radius: 0.68`, `levels: 6`.
  - `ToneMappingEffect`: `mode: ToneMappingMode.AGX`.
  - `src/engine/shaders.ts:110–116` — `SPARK_FRAGMENT_SHADER` separa `pureColor = pow(max(vColor, 0.001), vec3(1.18))` de `coreColor` e multiplica por `hdrBoost = mix(1.05, 2.35, vHeat)`.
- **Dependências:** Afeta diretamente **M1** (LUT), **M2** (fumaça abaixo do limiar de bloom `0.52 < 0.78`), **M3** (render pass GPU deve escrever no `inputBuffer` HDR antes do `EffectPass`), **M4** (ribbons), **M5** (stateless), **M10** (água reflete valores pós-render ou HDR pré-tone-mapping).
- **Critério de verificação:**
  1. `renderer.toneMapping === THREE.NoToneMapping` em runtime.
  2. `BloomEffect` e `ToneMappingEffect(AGX)` executam exclusivamente na ordem `RenderPass` → (passes HDR extras como `GpuSparkRenderPass`) → `EffectPass(Bloom, AgX)`.
  3. Cor da fumaça limitada a `≤ 0.52` (abaixo de `luminanceThreshold = 0.78`) para não disparar bloom indevido.
  4. Halo de estrelas vermelhas/azuis/verdes permanece saturado sem virar branco chapado.

---

### INV-02 — Pools Flat SoA Zero-GC, *Swap-Remove* $O(1)$ e `addUpdateRange`

- **Finalidade:** Eliminar pausas de *Garbage Collector* nos loops quentes e minimizar banda CPU→GPU enviando apenas a fatia ativa `[0, count * itemSize)`.
- **Implementação atual:**
  - `src/engine/FireworkEngine.ts:100–177` — 3 pools em `Float32Array` / `Uint8Array` (`MAX_SPARKS = 55000`, `MAX_SMOKE = 480`, `MAX_FLASHES = 36`).
  - `removeSpark`, `removeSmoke`, `removeFlash` executam *swap-remove* $O(1)$ (`last = --count`).
  - `src/engine/SceneRenderer.ts:352–425` — `clearUpdateRanges()` + `addUpdateRange(0, count * itemSize)` + `needsUpdate = true` em todos os atributos dinâmicos.
  - **Dívida técnica auditada (a corrigir em M13):** `triggerCrossetteSplit` (`FireworkEngine.ts:1003–1004`) ainda aloca `new THREE.Vector3` e `.clone()`; chamadas `spawnSpark({ ... })` e `color: { r, g, b }` em `updateSparks` (`FireworkEngine.ts:1582`) criam literais de objeto por partícula emitida.
- **Dependências:** Transversal a **M1**, **M2**, **M6**, **M7**, **M9**, **M13** e **M14**. (Na **M3**, o buffer GPU usa *ring buffer* com `ringCursor`, enquanto as estrelas-mãe na CPU mantêm `swap-remove O(1)`.)
- **Critério de verificação:**
  1. Inspeção de código: nenhum `new`, `{ ... }`, `[...]` ou `.clone()` dentro de `updateSparks`, `updateSmoke`, `updateFlashes`, `writeGpuBuffers` e `CurlField3D.sample` após **M13**.
  2. `clearUpdateRanges()` + `addUpdateRange(0, count * itemSize)` chamados somente quando `count > 0`.
  3. Chrome DevTools Performance: ausência de picos de *Major GC* durante rajada contínua de `10 s`.

---

### INV-03 — Independência dos Rastros em Relação ao FPS (`streakTime`)

- **Finalidade:** Garantir comprimento de rastro fotográfico idêntico em monitores 60 Hz, 120 Hz e 144 Hz, evitando estiramento/encolhimento dependente do `dt`.
- **Implementação atual:**
  - `src/engine/FireworkEngine.ts:1810–1817` — `shutter = this.streakTime[i] * (1.0 - lifeRatio * 0.25); prevPos = pos - vel * shutter;`.
  - O shader `SPARK_VERTEX_SHADER` usa `aPos` e `aPrevPos` (nunca `prevPos` do quadro anterior).
- **Dependências:** Obrigatório em **M3** (o vertex shader de renderização GPU deve calcular `prevPos = aPos - aVel * shutter` usando `streakTime` armazenado por partícula!) e em **M5** (a derivada analítica $\vec{v}(t) = \vec{v}_0 e^{-kt} + (0, -g s_g t, 0)$ define `prevPos = pos - vel * shutter`).
- **Critério de verificação:** Comparar captura de um `chrysanthemum` e de um `willow` simulados com `dt = 1/60` e `dt = 1/144`: o comprimento das cápsulas SDF deve coincidir dentro de `< 2%`.

---

### INV-04 — Estabilidade Sub-pixel com Conservação de Energia

- **Finalidade:** Impedir cintilação (*aliasing*/popping) de partículas distantes ou muito finas sem inflar artificialmente o brilho total do céu.
- **Implementação atual:**
  - `src/engine/shaders.ts:39–44`:
    ```glsl
    float worldPerPixel = (-viewHead.z * uInvFocal) / max(uViewportHeight, 1.0);
    float minRadius = worldPerPixel * 1.55;
    float r = max(aSize, minRadius);
    float energyScale = clamp(aSize / r, 0.35, 1.0);
    ```
  - `vAlpha = aAlpha * energyScale;`
- **Dependências:** Deve ser replicado integralmente nos shaders de **M3** (GPU sparks), **M4** (largura mínima do ribbon em tela) e **M5** (`STATELESS_SPARK_VS`).
- **Critério de verificação:** Reduzir a janela ou afastar `targetZ` para `-8`: partículas continuam visíveis, contínuas e sem piscar intermitente fora do modo `strobe`/`glitter`.

---

### INV-05 — Balística de Subida com Alvo Exato

- **Finalidade:** Assegurar que todo foguete lançado por clique detone exatamente na coordenada 3D clicada `(targetX, targetY, targetZ)`.
- **Implementação atual:**
  - `src/engine/FireworkEngine.ts:214–228`:
    - `flightTime = clamp(0.55 + Math.sqrt(height) * 0.088, 0.62, 1.32)`
    - `vApex = 4.2`
    - `gRocket = Math.max(12, (2 * (height - vApex * flightTime)) / (flightTime * flightTime))`
    - `vy0 = vApex + gRocket * flightTime`
    - `vx0 = (target.x - startX) / flightTime`, `vz0 = (target.z - startZ) / flightTime`
  - `src/engine/FireworkEngine.ts:295–302`: oscilação multiplicada por `wobbleEnv = Math.sin(progress * Math.PI)` (zero em `progress = 0` e `progress = 1`).
- **Dependências:** Preservado dentro de `src/engine/systems/RocketSystem.ts` em **M13**. Não se aplica a `mine` (**M9**), pois ela não possui foguete de subida e dispara diretamente de `bottomY`.
- **Critério de verificação:** No instante `r.age >= r.flightTime`, a distância entre `(x, y, z)` e `(r.targetX, r.targetY, r.targetZ)` é `< 0.01` unidade de mundo.

---

### INV-06 — Fumaça Invisível Fora das Luzes Dinâmicas

- **Finalidade:** Manter o fundo `#000000` absoluto entre eventos; a fumaça só se revela quando iluminada por clarões, queima sustentada ou foguetes em ascensão.
- **Implementação atual:**
  - `src/engine/shaders.ts:223–225` — `float totalLight = max(lit.r, max(lit.g, lit.b)); if (totalLight <= 0.002) discard;`.
  - `MAX_DYNAMIC_LIGHTS = 10`.
- **Dependências:** Preservado em **M2** (textura tileable + `aBurn`) e **M13** (`LightManager.ts`). O *Controlled Additive Blending* de **M2** só é aplicado após o `discard` quando `totalLight > 0.002`, garantindo zero alteração do preto absoluto fora da luz.
- **Critério de verificação:** Com todas as luzes expiradas (`dynLights.length === 0` e `rockets.length === 0`), qualquer pixel de céu fora das faíscas permanece exatamente `rgb(0, 0, 0)`.

---

### INV-07 — Interface `FireworkAudioEvents` Desacoplada

- **Finalidade:** O motor físico nunca importa `AudioContext`, `GainNode` ou qualquer API Web Audio diretamente; toda comunicação ocorre via contrato unidirecional.
- **Implementação atual:**
  - `src/engine/FireworkEngine.ts:23–28` define `export interface FireworkAudioEvents`.
  - `src/audio/FireworkAudio.ts:4` implementa `FireworkAudio implements FireworkAudioEvents`.
  - `src/main.ts:13` injeta `audio` em `new FireworkEngine(sceneRenderer, audio)`.
- **Evolução planejada:** Mover `FireworkAudioEvents` para `src/types.ts` (evitando dependência circular quando `FireworkEngine.ts` for modularizado em **M13**) e estender de forma explícita para **M11** (`dist3D`) e **M12** (`'whistle'` e `onSalute`).
- **Critério de verificação:** Nenhum arquivo em `src/engine/` referencia `AudioContext`, `GainNode`, `BiquadFilterNode` ou importa `src/audio/`. `FireworkEngine` continua instanciável com `audio = undefined` (ex.: testes headless).

---

### INV-08 — Compatibilidade WebGL2

- **Finalidade:** Garantir 100% de execução em navegadores Linux (Chrome e Firefox) sem flags experimentais de WebGPU ou extensões proprietárias.
- **Implementação atual:** `THREE.WebGLRenderer` padrão (Three.js r175 cria contexto WebGL2 automaticamente quando disponível). Shaders atuais em GLSL ES 1.00 (compatível com WebGL2) e futuros shaders de Transform Feedback (**M3**) em `#version 300 es`.
- **Dependências:** **M3** (Transform Feedback) exige verificação explícita `gl instanceof WebGL2RenderingContext` e fallback para CPU (**SparkPool + M14**). **M6** (`Data3DTexture`) exige WebGL2 ou fica exclusivamente na CPU no modo fallback. **M10** (`DepthTexture`) exige verificação de suporte sem travar inicialização.
- **Critério de verificação:** Nenhum import de `three/webgpu` ou chamada `navigator.gpu`. Teste funcional em Chrome e Firefox Linux sem flags extras.

---

### INV-09 — Zero Ativos Externos

- **Finalidade:** Garantir carregamento instantâneo, portabilidade offline e bundle autossuficiente.
- **Implementação atual:** Todos os shaders (GLSL), ícones (SVG inline em `Sidebar.ts`) e áudio (buffers gerados proceduralmente em `FireworkAudio.ts`) são construídos em runtime.
- **Dependências:** **M1** (`DataTexture` gerada em código), **M2** (`DataTexture` periódica `256×256` gerada em código), **M6** (`Float32Array`/`Data3DTexture` gerada em código), **M10** (reflexo procedural/screen-space sem cubemap externo).
- **Critério de verificação:** Nenhum `fetch()`, arquivo `.png/.jpg/.hdr/.mp3/.wav/.glb` adicionado em `public/` ou `src/`. Build `dist/` contém apenas `index.html`, `.js` e `.css`.

---

## 2. Contratos Compartilhados (`src/types.ts`)

Para eliminar duplicações existentes (o union `ascentStyle` aparece hoje em 3 arquivos diferentes) e preparar Fases 1, 2 e 3 sem dependências circulares, `src/types.ts` passa a ser a única fonte de verdade dos contratos centrais:

```typescript
// src/types.ts — Contrato Alvo (Evolução Completa M1–M14)

export type FireworkTypeId =
  // 10 clássicos existentes (atalhos 1–0)
  | 'peony'
  | 'chrysanthemum'
  | 'willow'
  | 'brocade'
  | 'palm'
  | 'crossette'
  | 'pistil'
  | 'strobe'
  | 'crackling'
  | 'kamuro'
  // Fase 2 — M7 (Q)
  | 'falling-leaves'
  // Fase 2 — M8 (W, E, R)
  | 'ring'
  | 'heart'
  | 'saturn'
  // Fase 2 — M9 (T, Y, U)
  | 'multibreak'
  | 'timerain'
  | 'mine';

export type AscentStyle =
  | 'standard'
  | 'thick-gold'
  | 'silver-fine'
  | 'crackling-tail'
  | 'whistle'   // M12 (Fase 1)
  | 'none';     // M9: disparo de solo sem foguete (mine)

export type ColorPaletteId =
  | 'authentic'
  | 'gold'
  | 'strontium'
  | 'barium'
  | 'copper'
  | 'sodium'
  | 'violet'
  | 'silver'
  | 'multicolor';

export type ThermalCurveId =
  | 0 // Pure chemical color (no thermal drift)
  | 1 // Charcoal / Kamuro blackbody (white-hot -> gold -> amber -> ember)
  | 2 // Titanium silver-gold
  | 3 // Brocade champagne-amber
  | 4 // Complementary chemical shift (used by Peony shiftTips)
  | 5 // Warm gold tail / Chrysanthemum ember fade
  | 6 // Silver-cool fade (blue-white -> slate)
  | 7; // Dragon-egg / Crackle flash (blazing white-gold -> bright orange)

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface FireworkPreset {
  id: FireworkTypeId;
  name: string;
  ptName: string;
  tagline: string;
  shortcut: string;
  accentHex: string;
  ascentStyle: AscentStyle;
  boomWeight: number; // 0.7 - 1.4 audio & flash scale
}

export interface ColorOption {
  id: ColorPaletteId;
  label: string;
  chemical: string;
  swatchCss: string;
  rgb?: RGB;
}

export interface FireworkAudioEvents {
  onLaunch(pan: number, style: AscentStyle, flightTimeSec?: number): void;
  onBurst(
    pan: number,
    dist3D: number,
    weight: number,
    type: FireworkTypeId
  ): void;
  onCrossetteSnap(pan: number, dist3D?: number): void;
  onCracklePop(pan: number, dist3D?: number): void;
  onSalute(pan: number, dist3D: number, weight: number): void; // M12
}

export interface EngineStats {
  rockets: number;
  sparks: number;
  gpuSparks: number;
  ribbons: number;
  stateless: number;
  smoke: number;
  lodScale: number;
  emaDtMs: number;
  mode: 'cpu' | 'gpu-tf';
}

export interface LODState {
  emaDt: number;
  scale: number; // [LOD_MIN_SCALE, 1.0]
  sparkFillRatio: number;
}
```

### Compatibilidade Retroativa na Fase 1

- Durante a **Fase 1**, `FireworkTypeId` permanece com os 10 tipos originais (os 7 novos são adicionados na **Fase 2** com `sidebar` e `bursts/` simultaneamente, preservando exaustividade de `Record<FireworkTypeId, string>` em `Sidebar.ts` sob `strict: true`).
- Em `M11`, o segundo parâmetro de `onBurst` muda de `depthFactor` para `dist3D` (metros em coordenadas de mundo, tipicamente `55–95 m`). A migração é atômica nos dois únicos pontos de chamada/implementação (`FireworkEngine.ts` e `FireworkAudio.ts`).

---

## 3. Contratos dos Novos Subsistemas (Pools, Sistemas e Geradores)

### 3.1 `src/engine/pools/SparkPool.ts` (Zero-GC)

Para eliminar as alocações de objeto literal `{ ... }` de `spawnSpark(opts)`, a assinatura quente passa a ser posicional escalar (com valores padrão explícitos para opcionais):

```typescript
export const BEHAVIOR_NONE = 0;
export const BEHAVIOR_CROSSETTE = 1;
export const BEHAVIOR_CRACKLE = 2;
export const BEHAVIOR_TIMERAIN = 3;   // M9
export const BEHAVIOR_MULTIBREAK = 4; // M9

export class SparkPool {
  public count = 0;
  public readonly capacity: number;

  // Kinematics
  public readonly px: Float32Array;
  public readonly py: Float32Array;
  public readonly pz: Float32Array;
  public readonly vx: Float32Array;
  public readonly vy: Float32Array;
  public readonly vz: Float32Array;
  public readonly age: Float32Array;
  public readonly maxLife: Float32Array;

  // Color & Thermal LUT (M1 removes endR/endG/endB)
  public readonly cr: Float32Array;
  public readonly cg: Float32Array;
  public readonly cb: Float32Array;
  public readonly curveId: Uint8Array;

  // Render appearance
  public readonly size: Float32Array;
  public readonly brightness: Float32Array;
  public readonly heatInit: Float32Array;
  public readonly streakTime: Float32Array;

  // Physics
  public readonly quadDrag: Float32Array;
  public readonly linDrag: Float32Array;
  public readonly gravScale: Float32Array;
  public readonly turbulence: Float32Array;
  public readonly flutterAmp: Float32Array;   // M7 (0 disables)
  public readonly flutterFreq: Float32Array;  // M7

  // Flicker
  public readonly flickerFreq: Float32Array;
  public readonly flickerPhase: Float32Array;
  public readonly flickerMode: Float32Array;

  // Trail shedding (mother stars)
  public readonly shedRate: Float32Array;
  public readonly shedAccum: Float32Array;
  public readonly shedLife: Float32Array;
  public readonly shedSize: Float32Array;
  public readonly shedR: Float32Array;
  public readonly shedG: Float32Array;
  public readonly shedB: Float32Array;
  public readonly shedCurveId: Uint8Array;
  public readonly shedFlicker: Float32Array;

  // Secondary stage triggers
  public readonly behavior: Uint8Array;
  public readonly triggerTime: Float32Array;
  public readonly popsRemaining: Uint8Array;  // M9 (Time Rain / Multi-Break)
  public readonly ribbonId: Int16Array;       // M4 (-1 if no ribbon)
  public readonly panAttr: Float32Array;

  constructor(capacity: number) { /* pre-allocate all typed arrays */ }

  /** Core positional spawn — ZERO heap allocations, safe arity (returns slot index or -1 if full) */
  public spawn(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    maxLife: number,
    r: number, g: number, b: number,
    curveId: ThermalCurveId,
    size: number, brightness: number, heat: number, streakTime: number,
    quadDrag: number, linDrag: number, gravScale: number, turbulence: number
  ): number { /* initializes all optional arrays to defaults (0 / NONE / -1) */ }

  /** Optional zero-GC modifiers applied to slot returned by spawn() */
  public setFlicker(idx: number, freq: number, mode: number): void { /* if idx < 0 return */ }
  public setTrail(
    idx: number,
    rate: number, life: number, size: number,
    r: number, g: number, b: number,
    curveId: ThermalCurveId, flickerMode = 0
  ): void { /* if idx < 0 return; shedAccum[idx] = Math.random() */ }
  public setBehavior(idx: number, behavior: number, triggerTime: number, popsRemaining = 0): void { /* if idx < 0 return */ }
  public setFlutter(idx: number, amp: number, freq: number): void { /* if idx < 0 return */ }
  public setRibbon(idx: number, ribbonId: number): void { /* if idx < 0 return */ }
  public setPan(idx: number, pan: number): void { /* if idx < 0 return */ }

  public onReleaseRibbon?: (ribbonId: number) => void;

  public remove(i: number): void {
    const deadRibbon = this.ribbonId[i];
    const last = --this.count;
    if (i !== last) {
      // copy all arrays from [last] -> [i] (including ribbonId, flutter*, popsRemaining, curveId)
    }
    if (deadRibbon >= 0) {
      this.onReleaseRibbon?.(deadRibbon);
    }
  }
}
```

> **Invariante de acoplamento com `RibbonRenderer` (M4):** ler `deadRibbon = this.ribbonId[i]` **antes** de copiar `[last] → [i]` e liberar `deadRibbon` mesmo quando `i === last` previne *double-free* e *ribbon leak*.

### 3.1.1 Contratos de `SmokePool.ts` e `FlashPool.ts`

```typescript
export class SmokePool {
  public count = 0;
  public readonly capacity: number;
  constructor(capacity = MAX_SMOKE) { /* pre-allocate smX..smSeed Float32Arrays */ }
  public spawn(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    startSize: number, endSize: number, maxLife: number, baseAlpha: number
  ): void;
  public update(dt: number, curlField?: CurlField3D, elapsedTime = 0): void;
  public writeTo(buffers: SmokeBuffers): void; // computes burn = 0.85 * exp(-14 * u)
}

export class FlashPool {
  public count = 0;
  public readonly capacity: number;
  constructor(capacity = MAX_FLASHES) { /* pre-allocate flX..flPeak Float32Arrays */ }
  public spawn(
    x: number, y: number, z: number,
    r: number, g: number, b: number,
    startSize: number, endSize: number, maxLife: number, peak: number
  ): void;
  public update(dt: number): void;
  public writeTo(buffers: FlashBuffers): void;
}
```

### 3.2 `src/engine/bursts/index.ts` — Contrato de Geradores

```typescript
export interface BurstContext {
  readonly sparks: SparkPool;
  readonly smoke: SmokePool;
  readonly flashes: FlashPool;
  readonly lights: LightManager;
  readonly lod: AdaptiveLOD;
  readonly gpuSparks?: GpuSparkSystem;
  readonly ribbons?: RibbonRenderer;
  readonly stateless?: StatelessSparkSystem;
  readonly audio?: FireworkAudioEvents;
  readonly elapsedTime: number;
  readonly tmpQuat: THREE.Quaternion;
  readonly tmpEuler: THREE.Euler;
  readonly tmpVec: THREE.Vector3;
  readonly tmpAx1: THREE.Vector3; // scratch for Crossette split (zero-GC)
  readonly tmpAx2: THREE.Vector3; // scratch for Crossette split (zero-GC)
  readonly cameraPos: THREE.Vector3;
  scaleCount(baseCount: number): number;
  scaleShedRate(baseRate: number): number;
  randomOrientation(): THREE.Quaternion;
  frontBiasedOrientation(maxTiltRad: number): THREE.Quaternion;
  fibonacciDirection(
    index: number,
    total: number,
    quat: THREE.Quaternion,
    jitter?: number
  ): THREE.Vector3;
  computeDist3D(x: number, y: number, z: number): number;
}

export interface BurstParams {
  cx: number;
  cy: number;
  cz: number;
  primary: RGB;
  secondary: RGB;
  palette: ColorPaletteId;
  pan: number;
  boomWeight: number;
  breaksRemaining?: number; // M9 Multi-Break
}

export type BurstGenerator = (ctx: BurstContext, params: BurstParams) => void;
```

### 3.3 `SceneRenderer` — Contratos de Renderização

- **Ordem obrigatória (`renderOrder` / execução de passe):**
  1. `WaterMesh` (M10, se ativo): `renderOrder = -1` (fundo aquático com `CustomBlending`/aditivo reativo às luzes dinâmicas).
  2. `SmokeMesh` (M2): `renderOrder = 0`, `CustomBlending` (`One`, `OneMinusSrcAlpha`, `AddEquation`), `depthWrite: false`, `depthTest: false`, `DoubleSide`. **Deve executar antes** de todas as camadas aditivas.
  3. `FlashMesh`: `renderOrder = 1`, `AdditiveBlending`, `depthWrite: false`, `depthTest: false`, `DoubleSide`.
  4. `RibbonMesh` (M4, se ativo): `renderOrder = 2`, `AdditiveBlending`, `depthWrite: false`, `depthTest: false`, `DoubleSide`.
  5. `SparkMesh` (CPU/mães + fallback) **e** `StatelessSparkMesh` (M5): `renderOrder = 3`, `AdditiveBlending`, `depthWrite: false`, `depthTest: false`, `DoubleSide`.
  6. `GpuSparkRenderPass` (M3, se ativo): `Pass` no `EffectComposer` imediatamente **após** `RenderPass` e **antes** de `EffectPass(Bloom, AgX)`, `needsSwap = false`, chamando `renderer.setRenderTarget(inputBuffer)` + `gl.viewport(0, 0, inputBuffer.width, inputBuffer.height)` + `gl.blendFunc(gl.ONE, gl.ONE)` e **`renderer.state.reset()`** no final. *(Como adição é comutativa, renderizar `GpuSparks` após `Flash`/`Ribbon`/`SparkCPU`/`Stateless` preserva o mesmo resultado visual no `inputBuffer` HDR.)*

---

## 4. Convenções de Memória, Nomenclatura e Ciclo de Vida GPU

| Categoria | Convenção |
| :--- | :--- |
| **Idioma** | Código, tipos, nomes de variáveis, uniforms e comentários em inglês; strings visíveis na UI e documentação em `pt-BR`. |
| **Uniforms GLSL** | Prefixo `u` em `camelCase` (`uTime`, `uGradientLUT`, `uSmokeNoiseTex`, `uCurlTex`). |
| **Atributos GLSL** | Prefixo `a` em `camelCase` (`aPos`, `aLifeCurve`, `aBurn`, `aColorHeat`). |
| **Varyings GLSL** | Prefixo `v` em `camelCase` (`vLocal`, `vBurn`, `vCurveId`, `vWorldPos`). |
| **Constantes** | `UPPER_SNAKE_CASE` exportadas no módulo dono (`MAX_SPARKS`, `LUT_WIDTH`, `CURL_GRID_SIZE`). |
| **Typed Arrays** | Nunca redimensionar em runtime; pré-alocar no construtor com capacidade máxima fixa. |
| `onCrossetteSnap` / `onCracklePop` | Recebem `dist3D` calculado no instante do evento a partir de `ctx.cameraPos` (zero bytes extras em `SparkPool`). |
| **Descarte (`dispose()`)** | Todo novo recurso GPU (`DataTexture`, `Data3DTexture`, `WebGLBuffer`, `WebGLVertexArrayObject`, `WebGLTransformFeedback`, `WebGLProgram`, `ShaderMaterial`, `BufferGeometry`, `DepthTexture`) **deve** ser liberado em um método `dispose()` encadeado a partir de `SceneRenderer.dispose()`. |
| **Regras Zero-GC** | Nos métodos `update*` e `writeGpuBuffers`: (a) zero `new` / closures / `.map` / `.filter` / `.slice`; (b) zero objetos literais retornados ou passados como argumento; (c) usar buffers/vetores scratch privados (`tmpVec`, `tmpCurl`) ou parâmetros escalares. |
| **Validação de estado WebGL2** | Qualquer uso direto de `gl.*` (M3 Transform Feedback) deve ocorrer em bloco isolado encerrando com `gl.bindVertexArray(null)`, `gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null)`, `gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null)` e **`this.renderer.state.reset()`**. |
| **Validação de build** | Toda etapa altera tipos somente mantendo `tsconfig.json` estrito (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`) com build limpo via `PATH="$HOME/.local/node/bin:$PATH" npm run build`. |
