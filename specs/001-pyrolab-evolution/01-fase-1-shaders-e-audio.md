# 01 — Fase 1: Shaders e Áudio (M2, M1, M11, M12)

**Documento vinculado ao índice:** [`spec.md`](./spec.md)  
**Invariantes obrigatórios:** [`00-invariantes-e-contratos.md`](./00-invariantes-e-contratos.md)  
**Ordem recomendada de implementação:** `M2` → `M1` → `M11` → `M12`  
**Risco geral:** Baixo (todos os itens preservam o fluxo CPU/WebGL2 atual e têm ganho visual/sonoro imediato).

---

## M2 — Textura Tileable para Fumaça + Billboard 3D + *Controlled Additive Blending*

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (pré-computação de ruído periódico 2D em textura `DataTexture` e equação clássica de *Controlled Additive Blending* de WSCG 2006 / DSpace).
- **Prioridade:** **P0 (Crítica)**.
- **Justificativa:** Remove o maior gargalo de ALU do projeto (`SMOKE_FRAGMENT_SHADER` executa atualmente 2 chamadas `fbm()` de 4 oitavas = 8 avaliações de ruído por fragmento sobre quads de até `14.2 * boomWeight` unidades), corrige a projeção 3D errada de `vWorldPos` e unifica o gás quente inicial (aditivo) com a fumaça fria residual (alfa) sem costuras nem aumento de `draw calls`.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/engine/SceneRenderer.ts` | Modificar | **Existentes:** `SmokeBuffers`, `smokeGeo`, `smokeMat`, `commitBuffers()`, `dispose()`. **Novos:** método `createSmokeNoiseTexture(size = 256): THREE.DataTexture`, campo `smokeNoiseTex: THREE.DataTexture`, atributo `smokeBurnAttr: THREE.InstancedBufferAttribute`, campo `burn: Float32Array` em `SmokeBuffers`, uniform `uSmokeNoiseTex`. |
| `src/engine/shaders.ts` | Modificar | **Existentes:** `SMOKE_VERTEX_SHADER`, `SMOKE_FRAGMENT_SHADER`, `MAX_DYNAMIC_LIGHTS = 10`. **Novos:** atributo `aBurn`, varying `vBurn`, uniform `uSmokeNoiseTex`, remoção de `hash()`, `noise()` e `fbm()` em GLSL. |
| `src/engine/FireworkEngine.ts` | Modificar | **Existentes:** `writeGpuBuffers()` (seção `// 2. Smoke`, linha 1854). **Novos:** gravação de `smb.burn[i] = 0.85 * Math.exp(-14.0 * u)` (nenhum array extra necessário na CPU enquanto estiver antes da **M13**; na **M13** passa para `SmokePool.ts`). |

### 3. Contratos de Dados e Parâmetros

#### A. Parâmetros Existentes a Manter

| Nome | Valor Atual | Unidade | Finalidade | Motivo da Preservação |
| :--- | :--- | :--- | :--- | :--- |
| `MAX_SMOKE` | `480` | partículas | Capacidade máxima do pool de fumaça | Equilibra volume visual e *overdraw* |
| `MAX_DYNAMIC_LIGHTS` | `10` | luzes | Teto de luzes dinâmicas simultâneas | Compatível com `LightManager` e shaders |
| `uLightPos` / `uLightColor` | arrays de `10` `vec4`/`vec3` | mundo / HDR | Luzes ativas (explosões + foguetes) | Preserva iluminação reativa |
| `totalLight <= 0.002` | `0.002` | luminância linear | `discard` de fumaça não iluminada | **INV-06**: mantém céu `#000000` |
| `smokeColor` clamp | `min(..., vec3(0.52))` | HDR linear | Mantém fumaça abaixo do limiar de bloom (`0.78`) | **INV-01**: evita bloom indevido |
| `finalAlpha` clamp | `0.0 .. 0.34` | alfa | Mantém fumaça delicada e fotográfica | Preserva contraste das faíscas |
| `radialMask` | `smoothstep(1.0, 0.14, r)` | UV | Suaviza bordas do quad billboard | Evita recortes quadrados |
| `density` smoothstep | `smoothstep(0.18, 0.88, n2)` | densidade | Modulação filamentosa | Assinatura visual de pólvora |
| `depthWrite` / `depthTest` / `side` | `false` / `false` / `THREE.DoubleSide` | render state | Evita oclusão/culling de billboards | Invariante de camada |

#### B. Parâmetros Existentes a Alterar

| Nome | Valor Atual | Valor Recomendado | Unidade | Justificativa Técnica |
| :--- | :--- | :--- | :--- | :--- |
| `smokeMat.blending` | `THREE.NormalBlending` | `THREE.CustomBlending` com `blendEquation: AddEquation`, `blendSrc: OneFactor`, `blendDst: OneMinusSrcAlphaFactor`, `blendEquationAlpha: AddEquation`, `blendSrcAlpha: OneFactor`, `blendDstAlpha: OneMinusSrcAlphaFactor` | enum WebGL | Habilita transição contínua entre gás quente aditivo (`vBurn ≈ 0.85`) e fumaça escura normal (`vBurn ≈ 0`). |
| `vWorldPos` (`SMOKE_VERTEX_SHADER`) | `aPos + vec3(rotPos * aSize, 0.0)` | `aPos + (camRight * rotPos.x + camUp * rotPos.y) * aSize` | mundo | Corrige iluminação 3D caso a câmera rotacione ou saia do eixo Z frontal (alinha com `viewPos`). |
| Fonte de `n1` e `n2` (`SMOKE_FRAGMENT_SHADER`) | `fbm(p)` e `fbm(p * 1.45 + ...)` (8 avaliações ALU) | 2 leituras `texture2D(uSmokeNoiseTex, uv1).r` e `uv2.g` | sampler2D | Reduz ~65% do custo ALU por fragmento com equivalência visual. |

#### C. Novos Parâmetros

| Nome | Tipo | Valor Inicial | Mín / Máx | Unidade | Fórmula / Regra | Finalidade |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `SMOKE_TEX_SIZE` | `number` | `256` | `128 / 512` | px | Divisível por potências de 2 até `128` | Resolução periódica da `DataTexture` (`256×256×4 = 256 KB` VRAM) |
| `uSmokeNoiseTex` | `THREE.DataTexture` | RGBA `256×256` | — | texel | `R = fbmPeriodic(4)`, `G = fbmPeriodic_warp(8)`, `B = fbmPeriodic(16)`, `A = 255` | Substitui `hash`/`noise`/`fbm` em GLSL (**Nota D6**: canal `G` é FBM *domain-warped*, não Worley) |
| `aBurn` / `vBurn` | `Float32Array(MAX_SMOKE)` | `0.85` em `u=0` | `0.0 / 0.85` | razão | $burn(u) = 0.85 \cdot e^{-14.0 u}$, onde $u = \text{smAge} / \text{smMaxLife}$ | Controla mistura entre blending aditivo (`burn → 1`) e alfa normal (`burn → 0`) |
| `SMOKE_BURN_DECAY` | `number` | `14.0` | `8.0 / 22.0` | adim. | `0.85 * Math.exp(-14.0 * u)` | Em `u = 0.16` (ex.: ~`0.7 s` numa pluma de `4.5 s`), `burn ≈ 0.09` (fumaça já esfriou) |
| `uv1` drift | `vec2` | `0.45` scale, `-0.032` v/s | — | UV | `vUv * 0.45 + 0.5 + vec2(vSeed * 3.17, -uTime * 0.032)` | Camada larga de espalhamento (`scatter`) |
| `uv2` drift | `vec2` | `0.80` scale, `+0.022` v/s | — | UV | `vUv * 0.80 + 0.5 + vec2(-vSeed * 2.11, uTime * 0.022)` | Camada de detalhe filamentoso (`density`) |

### 4. Procedimento de Implementação

1. **Criar `createSmokeNoiseTexture(size = 256)` em `src/engine/SceneRenderer.ts`** (e armazenar em `this.smokeNoiseTex` para liberar em `dispose()`):

```typescript
private createSmokeNoiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const hash2 = (ix: number, iy: number, period: number): number => {
    const x = ((ix % period) + period) % period;
    const y = ((iy % period) + period) % period;
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const vNoise = (x: number, y: number, period: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, period);
    const b = hash2(ix + 1, iy, period);
    const c = hash2(ix, iy + 1, period);
    const d = hash2(ix + 1, iy + 1, period);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const fbmPeriodic = (u: number, v: number, baseFreq: number): number => {
    let sum = 0;
    let amp = 0.5;
    let freq = baseFreq;
    for (let o = 0; o < 4; o++) {
      sum += amp * vNoise(u * freq, v * freq, freq);
      freq *= 2;
      amp *= 0.5;
    }
    return sum;
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = fbmPeriodic(u, v, 4);
      const n2 = fbmPeriodic(u + n1 * 0.15, v - n1 * 0.12, 8);
      const n3 = fbmPeriodic(u, v, 16);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(n1 * 255);
      data[idx + 1] = Math.round(n2 * 255);
      data[idx + 2] = Math.round(n3 * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
```

2. **Adicionar `burn: Float32Array` a `SmokeBuffers`, `smokeBurnAttr` a `smokeGeo` e atualizar `smokeMat` em `src/engine/SceneRenderer.ts`:**
   - Adicionar `burn: new Float32Array(MAX_SMOKE)` em `this.smokeBuffers`.
   - Criar `this.smokeBurnAttr = this.makeDynamicAttr(this.smokeBuffers.burn, 1)` e registrar `this.smokeGeo.setAttribute('aBurn', this.smokeBurnAttr)`.
   - Adicionar `uSmokeNoiseTex: { value: this.smokeNoiseTex }` em `this.smokeMat.uniforms`.
   - Configurar `blending: THREE.CustomBlending`, `blendEquation: THREE.AddEquation`, `blendSrc: THREE.OneFactor`, `blendDst: THREE.OneMinusSrcAlphaFactor`, `blendEquationAlpha: THREE.AddEquation`, `blendSrcAlpha: THREE.OneFactor`, `blendDstAlpha: THREE.OneMinusSrcAlphaFactor`, `premultipliedAlpha: false`.
   - Em `commitBuffers()`, adicionar `clearUpdateRanges()` / `addUpdateRange(0, smokeCount)` / `needsUpdate = true` para `this.smokeBurnAttr`.
   - Em `dispose()`, chamar `this.smokeNoiseTex.dispose()`.

3. **Substituir integralmente `SMOKE_VERTEX_SHADER` e `SMOKE_FRAGMENT_SHADER` em `src/engine/shaders.ts`:**

```glsl
export const SMOKE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPos;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aRotation;
  attribute float aSeed;
  attribute float aBurn;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vAlpha;
  varying float vSeed;
  varying float vBurn;

  void main() {
    if (aAlpha <= 0.001 || aSize <= 0.01) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float c = cos(aRotation);
    float s = sin(aRotation);
    vec2 rotPos = vec2(
      position.x * c - position.y * s,
      position.x * s + position.y * c
    );

    vec3 viewCenter = (modelViewMatrix * vec4(aPos, 1.0)).xyz;
    if (viewCenter.z > -1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec3 viewPos = viewCenter + vec3(rotPos * aSize, 0.0);

    // Camera-aligned world-space axes from orthonormal viewMatrix rows
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vWorldPos = aPos + (camRight * rotPos.x + camUp * rotPos.y) * aSize;

    vUv = position.xy; // -1..1
    vAlpha = aAlpha;
    vSeed = aSeed;
    vBurn = aBurn;

    gl_Position = projectionMatrix * vec4(viewPos, 1.0);
  }
`;

export const SMOKE_FRAGMENT_SHADER = /* glsl */ `
  #define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}

  uniform float uTime;
  uniform sampler2D uSmokeNoiseTex;
  uniform vec4 uLightPos[MAX_LIGHTS];   // xyz = pos, w = falloff factor
  uniform vec3 uLightColor[MAX_LIGHTS]; // rgb = HDR color * intensity

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vAlpha;
  varying float vSeed;
  varying float vBurn;

  void main() {
    float r = length(vUv);
    if (r >= 1.0) discard;

    // Periodic tiled smoke lookup (replaces 8 fbm ALU passes)
    vec2 uv1 = vUv * 0.45 + 0.5 + vec2(vSeed * 3.17, -uTime * 0.032);
    vec2 uv2 = vUv * 0.80 + 0.5 + vec2(-vSeed * 2.11, uTime * 0.022);
    float n1 = texture2D(uSmokeNoiseTex, uv1).r;
    float n2 = texture2D(uSmokeNoiseTex, uv2).g;

    float radialMask = smoothstep(1.0, 0.14, r);
    float density = radialMask * smoothstep(0.18, 0.88, n2);
    if (density <= 0.004) discard;

    // Compute illumination from active flashes and burning bursts
    vec3 lit = vec3(0.0);
    for (int i = 0; i < MAX_LIGHTS; i++) {
      vec3 lCol = uLightColor[i];
      if (lCol.r + lCol.g + lCol.b <= 0.0005) continue;

      vec3 toLight = uLightPos[i].xyz - vWorldPos;
      float distSq = dot(toLight, toLight);
      float atten = 1.0 / (1.0 + distSq * uLightPos[i].w);
      float scatter = 0.55 + 0.65 * n1;
      lit += lCol * atten * scatter;
    }

    // Smoke stays invisible against pure black sky unless illuminated
    float totalLight = max(lit.r, max(lit.g, lit.b));
    if (totalLight <= 0.002) discard;

    float lum = dot(lit, vec3(0.299, 0.587, 0.114));
    vec3 smokeColor = mix(vec3(lum), lit, 0.72);
    smokeColor = smokeColor / (1.0 + smokeColor * 1.35);
    smokeColor = min(smokeColor, vec3(0.52));

    float finalAlpha = clamp(density * vAlpha * clamp(totalLight * 1.05, 0.0, 1.0), 0.0, 0.34);

    // Controlled Additive Blending:
    // dstRGB' = srcRGB * 1 + dstRGB * (1 - srcAlpha)
    //         = smokeColor * finalAlpha + bg * (1 - finalAlpha * (1 - vBurn))
    gl_FragColor = vec4(smokeColor * finalAlpha, finalAlpha * (1.0 - vBurn));
  }
`;
```

4. **Atualizar `writeGpuBuffers()` em `src/engine/FireworkEngine.ts`:**
   ```typescript
   smb.burn[i] = 0.85 * Math.exp(-14.0 * u);
   ```

### 5. Dependências e Riscos Técnicos

- **Dependências:** Nenhuma (primeira melhoria da Fase 1).
- **Cuidado crítico — Wrap periódico `256 × 256`:**
  - *Por quê:* `uv2` cobre amplitude `1.6` (`-0.3` a `1.3`) e desliza continuamente com `uTime * 0.022`. Se `hash2` não fizer wrap módulo `period` com sinal positivo (`((ix % period) + period) % period`), ou se `baseFreq` não dividir `256` (aqui `4, 8, 16, 32, 64, 128` todos dividem `256` com Nyquist `< 256`), aparecerão costuras retas horizontais/verticais visíveis sobre as plumas.
  - *Como verificar:* Inspecionar `kamuro` em rajada com 2–3 detonações seguidas observando se alguma nuvem exibe linha reta cruzando a textura durante o drift vertical.
- **Risco de `CustomBlending` com Three.js r175:** `premultipliedAlpha: false` é explícito para impedir que o WebGL aplique pré-multiplicação extra; `blendSrc: OneFactor` assume que `smokeColor * finalAlpha` já sai pré-multiplicado do shader.
- **Fallback:** Se o visual ficar aditivo demais em `kamuro`, reduzir `0.85` → `0.65` ou aumentar o decaimento de `14.0` → `18.0`.

---

## M1 — LUT 2D de Gradiente Térmico e Químico

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (padrão de *baked curve LUT* em `DataTexture` 2D, equivalente às curvas de 256 amostras do `NewKrok/three-particles`).
- **Prioridade:** **P0 (Crítica)**.
- **Justificativa:** Substitui a interpolação quadrática pobre (`color` → `endColor`) por curvas físicas reais de resfriamento de corpo negro (branco-quente → ouro → âmbar → brasa escura), elimina 3 arrays `Float32Array` (`endR/G/B`, `-660 KB` em 55k) e centraliza a identidade cromática de todos os efeitos em `presets.ts`.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/types.ts` | Modificar | **Novo:** `export type ThermalCurveId = 0 \| 1 \| 2 \| 3 \| 4 \| 5 \| 6 \| 7;` |
| `src/engine/presets.ts` | Modificar | **Novos:** constantes `LUT_WIDTH = 256`, `LUT_HEIGHT = 8`, função `buildThermalGradientLUT(): THREE.DataTexture`. |
| `src/engine/SceneRenderer.ts` | Modificar | **Existentes:** `SparkBuffers`, `sparkGeo`, `sparkMat`, `commitBuffers()`, `dispose()`. **Novos:** `gradientLutTex: THREE.DataTexture`, `lifeCurve: Float32Array` em `SparkBuffers`, `sparkLifeCurveAttr: THREE.InstancedBufferAttribute`, uniform `uGradientLUT`. |
| `src/engine/shaders.ts` | Modificar | **Existentes:** `SPARK_VERTEX_SHADER`, `SPARK_FRAGMENT_SHADER`. **Novos:** atributo `aLifeCurve` (`vec2`), varyings `vLifeCurve`, uniform `uGradientLUT`. |
| `src/engine/FireworkEngine.ts` | Modificar | **Existentes:** `SparkPool` arrays (`cr/cg/cb`), `spawnSpark()`, `removeSpark()`, `writeGpuBuffers()` e os 10 geradores `burst*`. **Remover:** `endR`, `endG`, `endB`. **Novo:** `curveId = new Uint8Array(MAX_SPARKS)`. |

### 3. Contratos de Dados e Parâmetros

#### A. Parâmetros Existentes a Manter

| Nome | Valor Atual | Unidade | Finalidade | Motivo da Preservação |
| :--- | :--- | :--- | :--- | :--- |
| `vHeat` | `0.0 .. 1.0` | razão | Incandescência do núcleo | Alimenta `coreColor` e `hdrBoost` |
| `hdrBoost` | `mix(1.05, 2.35, vHeat)` | escala HDR | Realce para `BloomEffect` (`0.78`) | **INV-01** |
| `pureColor` gamma | `pow(max(baseRgb, vec3(0.001)), vec3(1.18))` | linear | Preserva joia cromática nos halos sob AgX | **INV-01** |
| `coreColor` | `mix(baseRgb, warmWhite, clamp((0.32 + 0.42 * vHeat) * (1.0 - along * 0.65), 0.0, 0.78))` | linear | Núcleo branco-quente concentrado | **INV-01** |
| `tailFalloff` | `mix(1.0, 0.14, pow(along, 0.72))` | razão | Queda suave da cabeça à cauda | Assinatura SDF |

#### B. Parâmetros Existentes a Alterar

| Nome | Valor Atual | Valor Recomendado | Unidade | Justificativa Técnica |
| :--- | :--- | :--- | :--- | :--- |
| `endR`, `endG`, `endB` (`FireworkEngine.ts`) | 3 × `Float32Array(55000)` (`660 KB`) | **Removidos** | — | Substituídos por `curveId: Uint8Array(55000)` (`55 KB`, **-605 KB** RAM) + `uGradientLUT` |
| `writeGpuBuffers()` cálculo de `sb.color` | `cr + (endR - cr) * colorT` | `sb.color[i3..i3+2] = cr, cg, cb` (sem lerp) | RGB linear | Desloca avaliação térmica para GPU via LUT 2D |
| `endColor` nos argumentos de `spawnSpark` | `RGB` | `curveId: ThermalCurveId` | índice `0..7` | Contrato mais limpo e determinístico |

#### C. Novos Parâmetros (Tabela Definitiva das 8 Linhas da LUT `256 × 8` — Resolve D5)

| `curveId` | Nome | Uso nos Efeitos | Fórmula RGB (`u ∈ [0, 1]`) | Canal `A` (`mixFactor`) |
| :---: | :--- | :--- | :--- | :--- |
| `0` | Química Pura | `strobe`, `pistil` núcleo, `peony` sólido | `(1, 1, 1)` (não usado) | `0.0` (sem desvio térmico) |
| `1` | Carvão / Kamuro | `willow`, `kamuro`, `palm` | $R = \text{clamp}(1 - 0.15 u^{1.4}, 0.25, 1)$<br>$G = \text{clamp}(0.95(1-u)^{0.85} + 0.12, 0.08, 1)$<br>$B = \text{clamp}(0.85(1-u)^{2.6}, 0.02, 1)$ | $\text{clamp}(0.15 + 0.85 u^{1.1}, 0, 1)$ |
| `2` | Titânio Prata-Ouro | `rocket` silver, `mine` prata, `salute` | $R = \text{clamp}(0.96 + 0.04(1-u), 0.72, 1)$<br>$G = \text{clamp}(0.96(1-u)^{0.42}, 0.38, 1)$<br>$B = \text{clamp}(1.0(1-u)^{1.65}, 0.08, 1)$ | $\text{clamp}(0.85 u^{1.05}, 0, 1)$ |
| `3` | Brocade Champanhe | `brocade`, rastros `kamuro` | $R = \text{clamp}(1.0 - 0.10 u^{1.3}, 0.55, 1)$<br>$G = \text{clamp}(0.88(1-u)^{0.72} + 0.06, 0.22, 1)$<br>$B = \text{clamp}(0.62(1-u)^{2.1}, 0.04, 1)$ | $\text{clamp}(0.80 u^{1.15}, 0, 1)$ |
| `4` | Complementar (*Shift Tips*) | `peony` com `shiftTips === true` | No shader: rotação complementar `vec3(g, b, r)` / complementar pirotécnica (ver código GLSL abaixo) — **resolve D5** sem manter `endR/G/B` | $\text{smoothstep}(0.25, 0.85, u)$ (sinalizado via `vCurveIdx`) |
| `5` | Ouro Quente / Crisântemo | `chrysanthemum`, `crossette` sub, `pistil` anel | $R = \text{clamp}(1.0 - 0.22 u^{1.3}, 0.45, 1)$<br>$G = \text{clamp}(0.72(1-u)^{0.9}, 0.16, 1)$<br>$B = \text{clamp}(0.30(1-u)^{2.2}, 0.02, 1)$ | $\text{clamp}(0.48 u^{1.3}, 0, 1)$ |
| `6` | Fumaça / Prata Fria | faíscas de subida `silver-fine`, `falling-leaves` frio | $R = \text{clamp}(0.90(1-0.55 u), 0.30, 1)$<br>$G = \text{clamp}(0.95(1-0.48 u), 0.40, 1)$<br>$B = \text{clamp}(1.00(1-0.30 u), 0.60, 1)$ | $\text{clamp}(0.75 u, 0, 1)$ |
| `7` | Dragon Egg / Crackle | `crackling`, `timerain`, `rocket` crackling | $R = 1.0$<br>$G = \text{clamp}(0.94(1-u)^{0.55}, 0.42, 1)$<br>$B = \text{clamp}(0.70(1-u)^{2.4}, 0.06, 1)$ | $\text{clamp}(0.90 u^{0.9}, 0, 1)$ |

| Novo Atributo / Uniform | Tipo | Fórmula | Finalidade |
| :--- | :--- | :--- | :--- |
| `aLifeCurve` | `vec2` (`Float32Array(MAX_SPARKS * 2)`) | `x = lifeRatio` ∈ `[0, 1]`, `y = (curveId + 0.5) / 8.0` | Endereço exato no centro do texel vertical da LUT (evita bleed entre linhas!) |
| `uGradientLUT` | `THREE.DataTexture` | `256 × 8` RGBA (`LinearFilter`, `ClampToEdgeWrapping`, `generateMipmaps = false`) | Lookup 2D na GPU |

### 4. Procedimento de Implementação

1. **Adicionar `ThermalCurveId` em `src/types.ts`** (conforme `00-invariantes-e-contratos.md`).
2. **Criar `buildThermalGradientLUT()` em `src/engine/presets.ts`:**

```typescript
import * as THREE from 'three';

export const LUT_WIDTH = 256;
export const LUT_HEIGHT = 8;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampRange = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;
const toByte = (v: number): number => Math.round(clamp01(v) * 255);

export function buildThermalGradientLUT(): THREE.DataTexture {
  const data = new Uint8Array(LUT_WIDTH * LUT_HEIGHT * 4);

  const write = (row: number, x: number, r: number, g: number, b: number, a: number) => {
    const idx = (row * LUT_WIDTH + x) * 4;
    data[idx] = toByte(r);
    data[idx + 1] = toByte(g);
    data[idx + 2] = toByte(b);
    data[idx + 3] = toByte(a);
  };

  for (let x = 0; x < LUT_WIDTH; x++) {
    const u = x / (LUT_WIDTH - 1);

    // Row 0: Pure chemical color (alpha = 0 -> no thermal tint)
    write(0, x, 1, 1, 1, 0);

    // Row 1: Charcoal / Kamuro blackbody
    write(
      1, x,
      clampRange(1.0 - 0.15 * Math.pow(u, 1.4), 0.25, 1.0),
      clampRange(0.95 * Math.pow(1.0 - u, 0.85) + 0.12, 0.08, 1.0),
      clampRange(0.85 * Math.pow(1.0 - u, 2.6), 0.02, 1.0),
      clamp01(0.15 + 0.85 * Math.pow(u, 1.1))
    );

    // Row 2: Titanium silver-gold
    write(
      2, x,
      clampRange(0.96 + 0.04 * (1.0 - u), 0.72, 1.0),
      clampRange(0.96 * Math.pow(1.0 - u, 0.42), 0.38, 1.0),
      clampRange(Math.pow(1.0 - u, 1.65), 0.08, 1.0),
      clamp01(0.85 * Math.pow(u, 1.05))
    );

    // Row 3: Brocade champagne
    write(
      3, x,
      clampRange(1.0 - 0.10 * Math.pow(u, 1.3), 0.55, 1.0),
      clampRange(0.88 * Math.pow(1.0 - u, 0.72) + 0.06, 0.22, 1.0),
      clampRange(0.62 * Math.pow(1.0 - u, 2.1), 0.04, 1.0),
      clamp01(0.80 * Math.pow(u, 1.15))
    );

    // Row 4: Complementary chemical shift weight (RGB computed in shader from base vColor)
    const tShift = clamp01((u - 0.25) / 0.60);
    const sShift = tShift * tShift * (3 - 2 * tShift);
    write(4, x, 1, 1, 1, sShift);

    // Row 5: Warm gold tail / Chrysanthemum ember fade
    write(
      5, x,
      clampRange(1.0 - 0.22 * Math.pow(u, 1.3), 0.45, 1.0),
      clampRange(0.72 * Math.pow(1.0 - u, 0.9), 0.16, 1.0),
      clampRange(0.30 * Math.pow(1.0 - u, 2.2), 0.02, 1.0),
      clamp01(0.48 * Math.pow(u, 1.3))
    );

    // Row 6: Cool silver fade
    write(
      6, x,
      clampRange(0.90 * (1.0 - 0.55 * u), 0.30, 1.0),
      clampRange(0.95 * (1.0 - 0.48 * u), 0.40, 1.0),
      clampRange(1.00 * (1.0 - 0.30 * u), 0.60, 1.0),
      clamp01(0.75 * u)
    );

    // Row 7: Dragon-egg / Crackle flash
    write(
      7, x,
      1.0,
      clampRange(0.94 * Math.pow(1.0 - u, 0.55), 0.42, 1.0),
      clampRange(0.70 * Math.pow(1.0 - u, 2.4), 0.06, 1.0),
      clamp01(0.90 * Math.pow(u, 0.9))
    );
  }

  const tex = new THREE.DataTexture(data, LUT_WIDTH, LUT_HEIGHT, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
```

3. **Integrar em `src/engine/SceneRenderer.ts`:**
   - Criar `this.gradientLutTex = buildThermalGradientLUT()`.
   - Adicionar `lifeCurve: new Float32Array(MAX_SPARKS * 2)` em `sparkBuffers`, criar `sparkLifeCurveAttr` (`itemSize = 2`), conectar em `sparkGeo.setAttribute('aLifeCurve', this.sparkLifeCurveAttr)`.
   - Adicionar `uGradientLUT: { value: this.gradientLutTex }` em `sparkMat.uniforms`.
   - Em `commitBuffers()`, atualizar `sparkLifeCurveAttr` com `addUpdateRange(0, sparkCount * 2)`.
   - Em `dispose()`, chamar `this.gradientLutTex.dispose()`.

4. **Atualizar `SPARK_VERTEX_SHADER` e `SPARK_FRAGMENT_SHADER` em `src/engine/shaders.ts`:**

```glsl
// Trecho adicionado a SPARK_VERTEX_SHADER:
attribute vec2 aLifeCurve; // x: lifeRatio [0..1], y: (curveId + 0.5) / 8.0
varying vec2 vLifeCurve;
// No main():
vLifeCurve = aLifeCurve;

// Trecho atualizado em SPARK_FRAGMENT_SHADER:
uniform sampler2D uGradientLUT;
varying vec2 vLifeCurve;

vec3 pyrotechnicComplement(vec3 c) {
  // Mirrors presets.ts getComplementary() in GLSL for Peony shiftTips (row 4)
  if (c.r > 0.8 && c.g < 0.35 && c.b < 0.4) return vec3(0.18, 1.0, 0.52);
  if (c.g > 0.8 && c.r < 0.35) return vec3(1.0, 0.22, 0.45);
  if (c.b > 0.8 && c.r < 0.35) return vec3(1.0, 0.76, 0.30);
  if (c.r > 0.8 && c.g > 0.6 && c.b < 0.45) return vec3(0.20, 0.58, 1.0);
  if (c.r > 0.6 && c.b > 0.8) return vec3(0.22, 0.98, 0.85);
  return vec3(1.0, 0.78, 0.36);
}

void main() {
  // ... geometria SDF e dist/core/midGlow/softEdge inalterados ...
  vec4 lut = texture2D(uGradientLUT, vLifeCurve);
  float isShiftRow = step(0.50, vLifeCurve.y) * step(vLifeCurve.y, 0.625); // row 4: 4.5/8 = 0.5625
  vec3 targetColor = mix(lut.rgb, pyrotechnicComplement(vColor), isShiftRow);
  vec3 shadedColor = mix(vColor, targetColor, lut.a);

  vec3 pureColor = pow(max(shadedColor, vec3(0.001)), vec3(1.18));
  vec3 warmWhite = vec3(1.0, 0.97, 0.92);
  vec3 coreColor = mix(shadedColor, warmWhite, clamp((0.32 + 0.42 * vHeat) * (1.0 - along * 0.65), 0.0, 0.78));

  float hdrBoost = mix(1.05, 2.35, vHeat);
  vec3 emission = (coreColor * core * 1.45 + pureColor * (midGlow * 0.95 + softEdge)) * tailFalloff;
  gl_FragColor = vec4(emission * vAlpha * vFlickerMod * hdrBoost, 1.0);
}
```

5. **Atualizar `src/engine/FireworkEngine.ts`:**
   - Remover `endR`, `endG`, `endB` dos campos, `spawnSpark()` e `removeSpark()`.
   - Adicionar `curveId = new Uint8Array(MAX_SPARKS)` e `shedCurveId = new Uint8Array(MAX_SPARKS)`.
   - Em `writeGpuBuffers()`:
     ```typescript
     const i2 = i * 2;
     sb.color[i3] = this.cr[i];
     sb.color[i3 + 1] = this.cg[i];
     sb.color[i3 + 2] = this.cb[i];
     sb.lifeCurve[i2] = lifeRatio;
     sb.lifeCurve[i2 + 1] = (this.curveId[i] + 0.5) / 8.0;
     ```

   **Mapeamento exato de `curveId` para todos os efeitos existentes (evita ambiguidade na migração):**

   | Efeito / Parte | `curveId` (Estrela) | `shedCurveId` (Rastro) | Observação |
   | :--- | :---: | :---: | :--- |
   | Rocket head | `0` | — | Cor pura (`trailColor`) |
   | Rocket tail (`silver-fine`) | `6` | — | Prata fria |
   | Rocket tail (`thick-gold` / `standard`) | `1` | — | Carvão / ouro |
   | Rocket tail (`crackling-tail`) | `7` | — | Dragon-egg |
   | `peony` (`shiftTips === true`) | `4` | `0` | Rotação complementar pirotécnica em GLSL |
   | `peony` (`shiftTips === false`) | `5` | `0` | Preserva leve aquecimento de fim de vida (`FireworkEngine.ts:621`) |
   | `chrysanthemum` | `5` | `1` | Ouro quente → brasa |
   | `willow` | `1` | `1` | Carvão / Kamuro |
   | `brocade` | `3` | `3` | Champanhe → âmbar |
   | `palm` (líder e seguidores) | `1` | `1` | Carvão / ouro |
   | `palm` (núcleo "coconut") | `5` | — | Núcleo complementar → âmbar |
   | `crossette` (cometa pai) | `0` | `5` | Cor pura + rastro dourado |
   | `crossette` (cruz `+` filha) | `5` | `3` | Ouro quente / champanhe |
   | `pistil` (anel externo) | `5` | `5` | Leve aquecimento |
   | `pistil` (núcleo interno) | `0` | — | Cor pura contrastante |
   | `strobe` | `0` | `6` | Cor pura + poeira prata fria |
   | `crackling` (estrela pai) | `3` | `5` | Champanhe |
   | `crackling` (core flash + micro) | `7` | — | Dragon-egg branco-ouro → laranja |
   | `kamuro` | `1` | `3` | Cúpula carvão + fios champanhe |

   *(Nota de paridade `getComplementary`: na cor `sodium` `{1.0, 0.42, 0.06}`, `g = 0.42` não entra nos ifs `< 0.35` nem `> 0.6`, caindo no retorno `{1.0, 0.78, 0.36}` tanto em `presets.ts:212` quanto em `pyrotechnicComplement()` GLSL.)*

### 5. Dependências e Riscos Técnicos

- **Dependências:** Nenhuma. Prepara o layout de atributos para **M3** e **M14**.
- **Cuidado crítico com filtragem bilinear vertical:** Como `minFilter = magFilter = LinearFilter` e `wrapT = ClampToEdgeWrapping`, amostrar exatamente `y = (curveId + 0.5) / 8.0` impede mistura com linhas vizinhas. **Nunca** passe `curveId / 7.0` ou `curveId / 8.0`.
- **Risco de regressão cromática:** Em `strobe`, `pistil` núcleo e `peony` sem `shiftTips`, usar obrigatoriamente `curveId = 0` (`alpha = 0`) para preservar 100% da cor química original.
- **Fallback:** Se uma linha da LUT ficar escura cedo demais no fim da vida, calibrar expoentes (`0.85`, `2.6`) ou escalar `lut.a * 0.85` no shader sem mexer na arquitetura.

---

## M11 — Acústica Física por Distância 3D Real e Pool de Vozes

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (propagação sonora por velocidade do som $c = 343\text{ m/s}$, absorção atmosférica exponencial de altas frequências e pooling de nós Web Audio).
- **Prioridade:** **P0 (Crítica)**.
- **Justificativa:** Eleva drasticamente a sensação de escala espacial (explosões fundas/altas chegam atrasadas e com agudos filtrados) e reduz em ~70% a criação dinâmica de `GainNode`/`StereoPannerNode` durante rajadas de *Crackling*.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/types.ts` | Modificar | **Novo:** mover `FireworkAudioEvents` para `src/types.ts` com `onBurst(pan, dist3D, weight, type)` e `dist3D?` em `onCrossetteSnap`/`onCracklePop`. |
| `src/engine/FireworkEngine.ts` | Modificar | **Existente:** `detonateRocket()` linha 515–516 (substitui `depthFactor` por `dist3D` calculado de `camera.position` sem alocar `Vector3`). Passar `dist3D` também em `onCrossetteSnap`/`onCracklePop` calculando no instante do pop a partir de `(px[i], py[i], pz[i])` e `camera.position`. |
| `src/audio/FireworkAudio.ts` | Modificar | **Existentes:** `setupGraph()`, `onBurst()`, `onLaunch()`, `onCrossetteSnap()`, `onCracklePop()`, `makePanner()`. **Novos:** pool `panSlots: PanSlot[]` (`N_PAN_SLOTS = 16`), `acquirePanSlot(pan, dist3D, sendReverb)`, `computeDelay(dist3D)`, `computeAirAbsorptionHz(dist3D)`. |

### 3. Contratos de Dados e Parâmetros

#### A. Parâmetros Existentes a Manter

| Nome | Valor Atual | Unidade | Finalidade | Motivo da Preservação |
| :--- | :--- | :--- | :--- | :--- |
| `compressor` | `threshold: -9`, `knee: 14`, `ratio: 6`, `attack: 0.003`, `release: 0.18` | dB / s | Protege contra clipping em rajadas | Estabilidade acústica |
| `masterGain` | `0.85` (muted `0`, `setTargetAtTime` `0.025 s`) | ganho | Volume mestre suave | UX de mute |
| `dryBus` / `reverbGain` | `0.82` / `0.42` | ganho | Balanço direto vs. céu aberto (`2.2 s`) | Timbre validado |
| `whiteNoise` / `pinkNoise` | `2.2 s` / `3.0 s` | s | Buffers reutilizáveis gerados no `unlock()` | Zero alocação de áudio |
| Throttle `Crossette` / `Crackle` | `0.022 s` / `0.014 s` | s | Evita saturação em rajadas simultâneas | Preserva nitidez |

#### B. Parâmetros Existentes a Alterar

| Nome | Valor Atual | Valor Recomendado | Unidade | Justificativa Técnica |
| :--- | :--- | :--- | :--- | :--- |
| `onBurst` arg 2 (`FireworkAudioEvents`) | `depthFactor` (`0.65..1.35`) | `dist3D` (`~58..92`) | m (mundo) | Usa distância euclidiana real da câmera `(0, 17, 66)` até `(cx, cy, cz)` |
| `delay` em `onBurst` | `0.065 * depthFactor` (`42..88 ms`) | `Math.max(0.02, ((dist3D - 45) / 343.0) * acousticScale)` | s | Velocidade do som real escalada (`~31 ms` perto, `~40 ms` centro, `~73 ms` fundo/borda) |
| Roteamento `makePanner()` | Cria 3 novos nós por chamada (`GainNode`, `StereoPannerNode`, `send`) | `acquirePanSlot(pan, dist3D, sendReverb)` em pool fixo de `16` slots | nós Web Audio | Reduz ~70% alocações de nós Web Audio |

#### C. Novos Parâmetros

| Nome | Tipo | Valor Inicial | Mín / Máx | Unidade | Fórmula / Regra | Finalidade |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `SPEED_OF_SOUND` | `number` | `343.0` | constante | m/s | Ar a ~20 °C | Base física do atraso |
| `ACOUSTIC_REF_DIST` | `number` | `45.0` | `30 / 55` | m | Subtraído de `dist3D` para evitar lag excessivo no clique | Responsividade interativa |
| `acousticScale` | `number` | `0.65` | `0.4 / 1.0` | razão | Escala sobre o atraso físico real | Equilibra realismo e resposta |
| `N_PAN_SLOTS` | `number` | `16` | `8 / 32` | slots | Pool circular com proteção de slot ocupado | Reutilização de `StereoPannerNode` + `BiquadFilterNode` + `GainNode` |
| `fc(dist3D)` | `number` | `14000` (perto) | `1400 / 14000` | Hz | `clamp(14000 * exp(-0.018 * (dist3D - 50)), 1400, 14000)` | Absorção atmosférica de agudos no som direto |
| `distAtten(dist3D)` | `number` | `1.0` | `0.55 / 1.15` | ganho | `clamp(66 / max(dist3D, 35), 0.55, 1.15)` | Leve atenuação de volume por distância (complementa o LPF) |

### 4. Procedimento de Implementação

1. **Mover `FireworkAudioEvents` para `src/types.ts`** (e reexportar temporariamente de `FireworkEngine.ts` caso necessário, mas já atualizar `FireworkAudio.ts` para importar de `../types`).
2. **Design do pool seguro de 16 slots em `src/audio/FireworkAudio.ts` (Resolve D10):**
   - Cada `PanSlot` contém: `{ input: GainNode; lp: BiquadFilterNode; panner: StereoPannerNode; reverbSend: GainNode; freeAt: number }`.
   - Topologia criada uma única vez em `setupGraph()`: `input → lp (lowpass, Q = 0.7) → panner → dryBus` e `panner → reverbSend → reverbBus`.
   - Seleção em `acquirePanSlot(pan, dist3D, sendReverb, startTime, durationSec, poolKind)`:
     - Pool **particionado** (unifica contrato e mitigação de rajadas): `poolKind === 'long'` (`onBurst`, `onSalute`, `onLaunch`) usa índices **`0..7`**; `poolKind === 'short'` (`onCrossetteSnap`, `onCracklePop`) usa índices **`8..15`**.
     - Procura primeiro o slot livre (`slot.freeAt <= startTime`). Se todos os 8 slots daquele sub-pool estiverem ocupados, reutiliza o de **menor `freeAt`**.
     - Atualiza parâmetros com `setTargetAtTime(..., startTime, ramp)` e grava **`slot.freeAt = startTime + durationSec`** (usando `startTime = t0`, não `now`, para respeitar o atraso acústico!).

```typescript
interface PanSlot {
  input: GainNode;
  lp: BiquadFilterNode;
  panner: StereoPannerNode;
  reverbSend: GainNode;
  freeAt: number;
}

private acquirePanSlot(
  pan: number,
  dist3D: number,
  sendReverb: number,
  startTime: number,
  durationSec: number,
  poolKind: 'long' | 'short'
): GainNode {
  const start = poolKind === 'long' ? 0 : 8;
  const end = poolKind === 'long' ? 8 : this.panSlots.length;
  let chosen = this.panSlots[start];

  for (let i = start; i < end; i++) {
    const slot = this.panSlots[i];
    if (slot.freeAt <= startTime) {
      chosen = slot;
      break;
    }
    if (slot.freeAt < chosen.freeAt) {
      chosen = slot;
    }
  }

  const clampedPan = Math.max(-0.9, Math.min(0.9, pan));
  const fc = this.computeAirAbsorptionHz(dist3D);
  const ramp = chosen.freeAt > startTime ? 0.012 : 0.002;

  chosen.panner.pan.setTargetAtTime(clampedPan, startTime, ramp);
  chosen.lp.frequency.setTargetAtTime(fc, startTime, ramp);
  chosen.reverbSend.gain.setTargetAtTime(sendReverb, startTime, ramp);
  chosen.freeAt = startTime + durationSec;

  return chosen.input;
}

private computeDelay(dist3D: number): number {
  return Math.max(0.02, ((dist3D - 45.0) / 343.0) * 0.65);
}

private computeAirAbsorptionHz(dist3D: number): number {
  return Math.max(1400, Math.min(14000, 14000 * Math.exp(-0.018 * (dist3D - 50))));
}
```

3. **Cálculo de `dist3D` zero-GC em `FireworkEngine.ts`:**
   ```typescript
   const cam = this.renderer.camera.position;
   const dx = cx - cam.x;
   const dy = cy - cam.y;
   const dz = cz - cam.z;
   const dist3D = Math.sqrt(dx * dx + dy * dy + dz * dz);
   this.audio?.onBurst(r.pan, dist3D, r.boomWeight, r.type);
   ```

4. **Atualizar `onBurst`:** aplicar `const delay = this.computeDelay(dist3D);`, `const t0 = ctx.currentTime + delay;`, `const distAtten = Math.max(0.55, Math.min(1.15, 66 / Math.max(dist3D, 35)));` e multiplicar `scale` por `distAtten`. Chamar `this.acquirePanSlot(pan, dist3D, 0.72, t0, boomDur + 0.1, 'long')`.

5. **Limpeza em `dispose()`:** desconectar e limpar `this.panSlots.length = 0` antes de `this.ctx.close()`.

### 5. Dependências e Riscos Técnicos

- **Dependências:** Nenhuma (pode iniciar imediatamente após ou em paralelo a M1/M2). Pré-requisito para **M12**.
- **Risco:** Em rajadas muito densas de `crackling` (mais de 16 sons simultâneos em `0.1 s`), um slot reutilizado poderia cortar levemente o pan do boom anterior. Mitigação: reservar índices `0..7` preferencialmente para `onBurst`/`onSalute`/`onLaunch` e `8..15` para `onCrossetteSnap`/`onCracklePop` (micro-eventos de `< 0.08 s`).
- **Fallback:** Se `panSlots` não estiver inicializado (ex.: erro de criação), retornar silenciosamente sem lançar exceção.

---

## M12 — Novos Sintetizadores *Whistle* e *Salute*

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (síntese subtrativa/FM clássica em Web Audio API com oscilador dente-de-serra + LFO + filtro bandpass ressonante para apito pirotécnico, e transiente de ruído filtrado + sub-grave para *Salute*).
- **Prioridade:** **P2 (Média)** — incluída no roadmap da **Fase 1** pela baixa complexidade e reuso direto de `FireworkAudio.ts`.
- **Justificativa:** Expande a assinatura sonora do PyroLab sem ativos externos, preparando o suporte acústico para `multibreak` e `mine` (**M9**).

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/types.ts` | Modificar | **Existente:** `AscentStyle` (adicionar `'whistle'`). **Novo:** parâmetro opcional `flightTimeSec?: number` em `onLaunch` e método `onSalute(pan: number, dist3D: number, weight: number): void` em `FireworkAudioEvents`. |
| `src/audio/FireworkAudio.ts` | Modificar | **Existentes:** `onLaunch(pan, style, flightTimeSec?)`. **Novos:** ramo `'whistle'` em `onLaunch()` (com duração sincronizada a `flightTimeSec`) e método público `onSalute(pan, dist3D, weight)`. |
| `src/engine/presets.ts` | Modificar (opcional na Fase 1, ativo na Fase 2) | Atribuir `ascentStyle: 'whistle'` exclusivamente a `timerain` (`Y`) na Fase 2 (`multibreak` usa `'thick-gold'`). |

> **Resolução da lacuna D10 (`salute`):** O relatório técnico descreve o sintetizador `salute`, mas não define se ele é um novo `FireworkTypeId`. Nesta especificação, `salute` é implementado como método acústico `onSalute(...)` em `FireworkAudioEvents` (disparado pela quebra final de `multibreak` e opcionalmente pelo disparo de `mine` na Fase 2), preservando os 17 presets de `FireworkTypeId`.

### 3. Contratos de Dados e Parâmetros

#### A. Parâmetros Existentes a Manter

| Nome | Valor Atual | Finalidade |
| :--- | :--- | :--- |
| `whiteNoise` / `pinkNoise` | `2.2 s` / `3.0 s` | Fontes de ruído reaproveitadas |
| `compressor` / `masterGain` | `-9 dB`, ratio `6`, ganho `0.85` | Protege contra clipping do pulso `salute` |
| Estilos existentes de `onLaunch` | `'standard'`, `'thick-gold'`, `'silver-fine'`, `'crackling-tail'` | Mantidos integralmente |

#### B. Parâmetros Existentes a Alterar

| Nome | Valor Atual | Valor Recomendado | Justificativa Técnica |
| :--- | :--- | :--- | :--- |
| `AscentStyle` | 4 valores literais duplicados em 3 arquivos | Centralizado em `src/types.ts` incluindo `'whistle'` (e `'none'` na Fase 2) | Elimina duplicação e viabiliza `whistle` |

#### C. Novos Parâmetros

**Whistle (`onLaunch` quando `style === 'whistle'`):**

| Nome | Tipo | Valor Inicial | Mín / Máx | Unidade | Finalidade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `carrier.type` | `OscillatorType` | `'sawtooth'` | — | — | Harmônicos ricos para assobio realista |
| `carrier.frequency` | curva exponencial | `2200 → 3600 → 1800` | `1500 / 4200` | Hz | `dur = clamp(flightTimeSec ?? 0.72, 0.50, 1.35)`; `0s: 2200`, `dur*0.48: 3600`, `dur: 1800` (subida + Doppler até o ápice) |
| `lfo.frequency` | `number` | `28` | `20 / 38` | Hz | Modulação turbulenta do gás no tubo |
| `lfoGain.gain` | `number` | `180` | `100 / 260` | Hz | Desvio de frequência (vibrato áspero) |
| `bandpass.frequency` / `Q` | `BiquadFilterNode` | acompanha `2400 → 3400 → 1900` / `Q = 6.5` | `Q: 4 / 10` | Hz / adim. | Ressonância característica de tubo pirotécnico (pico em `dur*0.48`, fim em `dur`) |
| `whistleGain` | envelope | `0.0008 → 0.11 → 0.0008` | pico `≤ 0.16` | ganho | Evita desconforto auditivo em altas frequências; decai em `dur` |

**Salute (`onSalute(pan, dist3D, weight)`):**

| Nome | Tipo | Valor Inicial | Mín / Máx | Unidade | Finalidade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `noiseDecay` | `number` | `0.055` | `0.04 / 0.08` | s | Transiente seco de onda de choque |
| `bandpass.frequency` / `Q` | `BiquadFilterNode` | `180` / `1.2` | `140–240` / `0.9–1.8` | Hz / adim. | Corpo de alta pressão sem chiado longo |
| `crackPeak` | `number` | `0.95 * scale` | `0.7 / 1.15` | ganho | Estouro seco dominante |
| `subFreq` | curva exponencial | `118 → 26` em `0.24 s` | — | Hz | Soco no peito mais rápido e duro que o boom normal |
| `subPeak` | `number` | `0.95 * scale` | `0.7 / 1.15` | ganho | Pressão sub-grave de morteiro |

### 4. Procedimento de Implementação

```typescript
// Trecho em src/audio/FireworkAudio.ts — Whistle (dentro de onLaunch)
// IMPORTANTE: quando style === 'whistle', substitui o bloco de propellant hiss
// (mantendo o THOOMP inicial de morteiro e compartilhando o mesmo slot 'long'!)
if (style === 'whistle') {
  const dur = Math.max(0.50, Math.min(1.35, flightTimeSec ?? 0.72));
  const peakT = dur * 0.48;

  const carrier = ctx.createOscillator();
  carrier.type = 'sawtooth';
  carrier.frequency.setValueAtTime(2200, now);
  carrier.frequency.exponentialRampToValueAtTime(3600, now + peakT);
  carrier.frequency.exponentialRampToValueAtTime(1800, now + dur);

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 28;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 180;
  lfo.connect(lfoGain);
  lfoGain.connect(carrier.frequency);

  const resBp = ctx.createBiquadFilter();
  resBp.type = 'bandpass';
  resBp.Q.value = 6.5;
  resBp.frequency.setValueAtTime(2400, now);
  resBp.frequency.exponentialRampToValueAtTime(3400, now + peakT);
  resBp.frequency.exponentialRampToValueAtTime(1900, now + dur);

  const wGain = ctx.createGain();
  wGain.gain.setValueAtTime(0.0008, now);
  wGain.gain.linearRampToValueAtTime(0.11, now + 0.045);
  wGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

  carrier.connect(resBp);
  resBp.connect(wGain);
  wGain.connect(out); // reuses slot acquired at top of onLaunch(..., 'long')

  lfo.start(now);
  carrier.start(now);
  lfo.stop(now + dur + 0.03);
  carrier.stop(now + dur + 0.03);
} else {
  // existing propellant hiss block (pinkNoise + bandpass)
}

// Novo método em src/audio/FireworkAudio.ts — Salute
public onSalute(pan: number, dist3D: number, weight: number): void {
  if (this.muted) return;
  this.unlock();
  if (!this.ctx || !this.whiteNoise) return;

  const ctx = this.ctx;
  const t0 = ctx.currentTime + this.computeDelay(dist3D);
  const scale = Math.max(0.75, Math.min(1.4, weight));
  const out = this.acquirePanSlot(pan, dist3D, 0.80, t0, 0.65, 'long');

  const burst = ctx.createBufferSource();
  burst.buffer = this.whiteNoise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 180;
  bp.Q.value = 1.2;

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.001, t0);
  g.gain.linearRampToValueAtTime(0.95 * scale, t0 + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.055);

  burst.connect(bp);
  bp.connect(g);
  g.connect(out);
  burst.start(t0, Math.random() * 0.6);
  burst.stop(t0 + 0.08);

  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(118, t0);
  sub.frequency.exponentialRampToValueAtTime(26, t0 + 0.24);
  const subG = ctx.createGain();
  subG.gain.setValueAtTime(0.001, t0);
  subG.gain.linearRampToValueAtTime(0.95 * scale, t0 + 0.005);
  subG.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.28);

  sub.connect(subG);
  subG.connect(out);
  sub.start(t0);
  sub.stop(t0 + 0.30);
}
```

### 5. Dependências e Riscos Técnicos

- **Dependências:** Requer **M11** (`acquirePanSlot`, `computeDelay`) e `AscentStyle` centralizado em `src/types.ts`.
- **Risco auditivo:** O *Whistle* concentra energia em `2–3.6 kHz` (região de alta sensibilidade do ouvido humano). Manter ganho de pico `≤ 0.11` e compressor master ativo (`-9 dB`).
- **Nota de integração Fase 1:** Como nenhum dos 10 presets clássicos usa `'whistle'` nativamente, validar via console/teste temporário na Fase 1; na Fase 2, `'whistle'` é atribuído exclusivamente a `timerain` (`Y`), enquanto `multibreak` (`T`) usa `'thick-gold'`.

---

## Critérios Objetivos de Verificação e Checklist de Aceitação da Fase 1

- [ ] **M2:** `SMOKE_FRAGMENT_SHADER` não contém mais funções `hash`, `noise` ou `fbm`; usa exatamente 2 leituras `texture2D(uSmokeNoiseTex, ...)`.
- [ ] **M2:** `smokeMat.blending === THREE.CustomBlending` com fatores `One` / `OneMinusSrcAlpha` e `premultipliedAlpha: false`.
- [ ] **M2:** `vWorldPos` utiliza `camRight` e `camUp` extraídos de `viewMatrix`.
- [ ] **M2:** Zero costuras visíveis na fumaça durante rajadas de `kamuro` e céu 100% `#000000` após extinção das luzes.
- [ ] **M1:** `endR`, `endG`, `endB` completamente removidos de `FireworkEngine.ts`; `uGradientLUT` `256 × 8` ativa com `LinearFilter` e `generateMipmaps = false`.
- [ ] **M1:** `kamuro` e `willow` exibem transição física branco-quente → ouro → âmbar → brasa escura; `peony` preserva `shiftTips` complementar; `strobe` e `pistil` núcleo mantêm cor pura.
- [ ] **M1:** `SceneRenderer.dispose()` libera `smokeNoiseTex` e `gradientLutTex`.
- [ ] **M11:** `FireworkAudioEvents` reside em `src/types.ts` e `onBurst` recebe `dist3D` em metros de mundo; pool `panSlots` de `16` canais criado uma única vez no `setupGraph()`.
- [ ] **M11:** Explosões no fundo (`targetZ ≈ -8`) e bordas têm atraso perceptivelmente maior e menos agudos do que explosões próximas (`targetZ ≈ +5`).
- [ ] **M12:** `ascentStyle: 'whistle'` reproduz assobio ressonante com vibrato `28 Hz` e `onSalute()` reproduz pulso seco de alta pressão sem clipping no master.
- [ ] **Build:** `PATH="$HOME/.local/node/bin:$PATH" npm run build` conclui sem erros ou avisos TypeScript.
- [ ] **Invariantes:** `INV-01` a `INV-09` preservados (confirmados em `npm run dev` no Chrome e Firefox Linux).
