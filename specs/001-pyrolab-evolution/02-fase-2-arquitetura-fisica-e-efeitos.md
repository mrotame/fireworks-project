# 02 — Fase 2: Arquitetura, Física e Efeitos (M13, M6, M7, M8, M9)

**Documento vinculado ao índice:** [`spec.md`](./spec.md)  
**Invariantes obrigatórios:** [`00-invariantes-e-contratos.md`](./00-invariantes-e-contratos.md)  
**Pré-requisito:** Fase 1 concluída (`M2`, `M1`, `M11`, `M12`)  
**Ordem recomendada de implementação:** `M13` (obrigatório primeiro) → `M6` → `M7` → `M8` → `M9` → integração `Sidebar.ts`  
**Risco geral:** Médio (refatoração estrutural e expansão de tipos/UI).

---

## M13 — Modularização de `FireworkEngine.ts` e LOD Adaptativo

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (separação de responsabilidades SoA em pools/sistemas/geradores e controle adaptativo de orçamento por EMA de tempo de quadro).
- **Prioridade:** **P1 (Alta)**.
- **Justificativa:** `src/engine/FireworkEngine.ts` possui hoje **1.904 linhas** misturando pools, foguetes, luzes, física e 10 geradores. Modularizar antes de **M6–M9** e **M3–M4** evita conflitos massivos, elimina a dívida técnica de GC (`spawnSpark({...})` e `new THREE.Vector3` em `triggerCrossetteSplit` — **D12**) e protege a fluidez em GPUs integradas/móveis via LOD adaptativo.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Responsabilidade / Conteúdo |
| :--- | :---: | :--- |
| `src/engine/FireworkEngine.ts` | Refatorar | Orquestrador fino (`≤ 280` linhas): `launchAtScreenPoint()`, `update(dt)`, `writeGpuBuffers()`, `getStats()`. |
| `src/engine/pools/SparkPool.ts` | **Criar** | Pool flat SoA de faíscas/estrelas (`capacity = MAX_SPARKS`), `spawn(...)` posicional escalar zero-GC, `remove(i)` *swap-remove* $O(1)$. |
| `src/engine/pools/SmokePool.ts` | **Criar** | Pool flat SoA de fumaça (`capacity = MAX_SMOKE`) + cálculo de `burn` em `writeTo(smokeBuffers)`. |
| `src/engine/pools/FlashPool.ts` | **Criar** | Pool flat SoA de clarões (`capacity = MAX_FLASHES`). |
| `src/engine/systems/RocketSystem.ts` | **Criar** | `Rocket[]`, parábola balística exata (**INV-05**), wobble `sin(π*progress)`, rastro de subida sub-stepped, estilo `'whistle'` e disparo de `onDetonate`. |
| `src/engine/systems/LightManager.ts` | **Criar** | `DynamicLight[]` (até `MAX_DYNAMIC_LIGHTS * 2`), decaimento `pow(1-u, 1.85)`, upload das 10 luzes mais fortes + foguetes em subida. |
| `src/engine/systems/AdaptiveLOD.ts` | **Criar** | EMA de `dt` (`EMA_ALPHA = 0.1`), escala `[LOD_MIN_SCALE, 1.0]` baseada em `emaDt` e ocupação de `SparkPool`. |
| `src/engine/systems/PhysicsSystem.ts` | **Criar** | Loop `updateSparks(dt)` (arrasto quadrático implícito, gatilhos secundários, integração **M6** Curl + **M7** vento estratificado/flutter, emissão contínua `shedRate` escalada pelo LOD). |
| `src/engine/bursts/index.ts` | **Criar** | `BurstContext`, `BurstParams`, `BurstGenerator` e mapa `BURST_REGISTRY: Record<FireworkTypeId, BurstGenerator>`. |
| `src/engine/bursts/classic.ts` | **Criar** | `burstPeony`, `burstChrysanthemum`, `burstWillow`, `burstBrocade`, `burstKamuro`. |
| `src/engine/bursts/structural.ts` | **Criar** | `burstPalm`, `burstPistil`, `burstStrobe`. |
| `src/engine/bursts/secondary.ts` | **Criar** | `burstCrossette`, `triggerCrossetteSplit` (zero-GC com vetores scratch!), `burstCrackling`, `triggerCrackleBurst` (e futuros `burstMultiBreak`, `burstTimeRain` na **M9**). |
| `src/types.ts` | Modificar | Adicionar `LODState` e `EngineStats`. |

### 3. Contratos de Dados e Parâmetros

#### A. Parâmetros Existentes a Manter

| Nome | Valor Atual | Unidade | Finalidade | Motivo da Preservação |
| :--- | :--- | :--- | :--- | :--- |
| `GRAVITY` | `9.8` | m/s² | Aceleração gravitacional padrão | Base física calibrada |
| `MAX_SPARKS` / `MAX_SMOKE` / `MAX_FLASHES` | `55000` / `480` / `36` | partículas | Capacidades pré-alocadas | Zero redimensionamento em runtime |
| `dt` clamp | `Math.min(dt, 0.05)` | s | Protege física contra saltos de aba | **INV-03** |
| `vApex` (`RocketSystem`) | `4.2` | m/s | Velocidade residual no ápice | **INV-05** |
| `flightTime` clamp | `[0.62, 1.32]` | s | `clamp(0.55 + sqrt(height)*0.088, 0.62, 1.32)` | Cadência de lançamento |
| Fórmula de `effQuadDrag` | `quadDrag * (1.0 + 0.95 * lifeRatio)` | adim. | Perda de massa durante queima | Assinatura física real |
| `shedRate` margem de segurança | `MAX_SPARKS - 64` | faíscas | Evita estouro durante emissão secundária | Estabilidade do pool |

#### B. Parâmetros Existentes a Alterar

| Nome | Valor Atual | Valor Recomendado | Justificativa Técnica |
| :--- | :--- | :--- | :--- |
| Assinatura de `spawnSpark` | Objeto literal `{ x, y, ... }` | `SparkPool.spawn(...)` (19 args core) + `setFlicker`/`setTrail`/`setBehavior`/`setFlutter`/`setRibbon`/`setPan` sobre o índice retornado | Elimina alocação de heap (**D12**) sem risco de erro posicional de 36 argumentos |
| Helpers `rand`, `pick`, `pickVivid` | Privados em `FireworkEngine.ts:81–87` | Exportados em `src/engine/presets.ts` | Compartilhados por todos os arquivos de `bursts/`, `systems/` e `pools/` |
| `triggerCrossetteSplit` | `new THREE.Vector3(...)` (`FireworkEngine.ts:1003–1004`) e `.clone()` | 3 vetores scratch em `BurstContext` (`tmpVec`, `tmpAx1`, `tmpAx2`) | Elimina 4 alocações `Vector3` por cometa partido (**D12**) |
| Contagem de estrelas e `shedRate` em `bursts/*` | Fixas | `ctx.scaleCount(n)` e `ctx.scaleShedRate(r)` | Permite LOD adaptativo suave sem reescrever geradores |

#### C. Novos Parâmetros (`AdaptiveLOD.ts`)

| Nome | Tipo | Valor Inicial | Mín / Máx | Unidade | Fórmula / Regra | Finalidade |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `EMA_ALPHA` | `number` | `0.1` | `0.05 / 0.25` | adim. | `emaDt = emaDt * (1 - α) + dt * α` | Suaviza ruído de tempo de quadro |
| `FPS_THRESHOLD_DT` | `number` | `0.022` | `0.016 / 0.033` | s | `~45,45 FPS` | Limiar para iniciar redução de LOD |
| `FPS_CRITICAL_DT` | `number` | `0.036` | `0.028 / 0.050` | s | `~27,7 FPS` | Ponto onde `dtFactor` atinge `LOD_MIN_SCALE` |
| `LOD_MIN_SCALE` | `number` | `0.45` | `0.30 / 0.65` | razão | Piso mínimo para preservar legibilidade do efeito | Nunca reduz um fogo a menos de 45% |
| `FILL_THRESHOLD` | `number` | `0.80` | `0.65 / 0.90` | razão | `sparkCount / capacity > 0.80` | Começa a aliviar emissão antes de saturar |

### 4. Procedimento de Implementação

```typescript
// src/engine/systems/AdaptiveLOD.ts
export const EMA_ALPHA = 0.1;
export const FPS_THRESHOLD_DT = 0.022;
export const FPS_CRITICAL_DT = 0.036;
export const LOD_MIN_SCALE = 0.45;
export const FILL_THRESHOLD = 0.80;

export class AdaptiveLOD {
  public emaDt = 1 / 60;
  public scale = 1.0;
  public sparkFillRatio = 0;

  public update(dt: number, activeSparks: number, capacity: number): void {
    this.emaDt = this.emaDt * (1.0 - EMA_ALPHA) + dt * EMA_ALPHA;
    this.sparkFillRatio = capacity > 0 ? activeSparks / capacity : 0;

    let dtScale = 1.0;
    if (this.emaDt > FPS_THRESHOLD_DT) {
      const t = Math.min(1.0, (this.emaDt - FPS_THRESHOLD_DT) / (FPS_CRITICAL_DT - FPS_THRESHOLD_DT));
      dtScale = 1.0 - t * (1.0 - LOD_MIN_SCALE);
    }

    let fillScale = 1.0;
    if (this.sparkFillRatio > FILL_THRESHOLD) {
      const t = Math.min(1.0, (this.sparkFillRatio - FILL_THRESHOLD) / (1.0 - FILL_THRESHOLD));
      fillScale = 1.0 - t * (1.0 - LOD_MIN_SCALE);
    }

    const target = Math.min(dtScale, fillScale);
    // Drop fast to protect frame time, recover gradually to avoid oscillation
    const response = target < this.scale ? 0.25 : 0.04;
    this.scale = Math.max(LOD_MIN_SCALE, Math.min(1.0, this.scale + (target - this.scale) * response));
  }

  public scaleCount(baseCount: number): number {
    return Math.max(8, Math.round(baseCount * this.scale));
  }

  public scaleShedRate(baseRate: number): number {
    return baseRate * (0.35 + 0.65 * this.scale);
  }
}
```

**Sequência de extração segura (zero regressão visual):**
1. Extrair `SparkPool`, `SmokePool`, `FlashPool` e `AdaptiveLOD`.
2. Extrair `LightManager` e `RocketSystem` mantendo exatamente as mesmas constantes balísticas.
3. Extrair `PhysicsSystem` com `tmpVec` scratch e `BURST_REGISTRY` (`classic`, `structural`, `secondary`).
4. Substituir `FireworkEngine.ts` pelo orquestrador fino e validar `npm run build` + teste visual dos 10 fogos clássicos antes de prosseguir para **M6**.

### 5. Dependências e Riscos Técnicos

- **Dependências:** Deve ocorrer após **M1** e **M2** (assim `SparkPool` já nasce sem `endR/G/B` e `SmokePool` já nasce com `burn`). É pré-requisito obrigatório de **M6**, **M8**, **M9**, **M3**, **M4** e **M14**.
- **Risco de regressão sutil no `swap-remove`:** Garantir que **todos** os arrays (incluindo `curveId`, `shedCurveId`, `flutterAmp`, `flutterFreq`, `popsRemaining`, `ribbonId`) sejam copiados no `remove(i)`. Adicionar comentário/checklist de contagem de campos em `SparkPool.ts`.
- **Risco de oscilação de LOD:** Mitigado pela resposta assimétrica (`0.25` na descida vs. `0.04` na recuperação).

---

## M6 — Campo de Turbulência por Curl Noise 3D

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (formulação exata de Robert Bridson, UBC — campo vetorial incompressível $\nabla \times \vec{\psi}$ pré-computado em grade $32^3$ periódica).
- **Prioridade:** **P1 (Alta)**.
- **Justificativa:** Substitui as senoides acopladas (`Math.sin(tNow * 3.1 + oldY * 0.35 + phase)`) por turbulência verdadeiramente orgânica, contínua e livre de divergência ($\nabla \cdot \vec{v} = 0$), eliminando ondulações artificiais em cortinas de *Kamuro*, *Willow* e fumaça.

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/engine/CurlField3D.ts` | **Criar** | Classe `CurlField3D` com `bake()`, `sample(wx, wy, wz, time, out)` (trilinear periódico zero-GC) e `createData3DTexture(): THREE.Data3DTexture` (para **M3**). |
| `src/engine/systems/PhysicsSystem.ts` | Modificar | Substituir `Math.sin`/`Math.cos` por `curlField.sample(oldX, oldY, oldZ, tNow, this.tmpCurl)`. |
| `src/engine/pools/SmokePool.ts` | Modificar | Adicionar leve advecção por `CurlField3D` (`curlAmp = 0.45`) em `update(dt, curlField, tNow)`. |

### 3. Contratos de Dados e Parâmetros

#### A. Parâmetros Existentes a Manter

| Nome | Valor Atual | Unidade | Finalidade |
| :--- | :--- | :--- | :--- |
| `turbulence[i]` por efeito | `0.0` a `4.5` | m/s² | Escala individual (ex.: `peony: 0.45`, `willow: 1.1`, `kamuro: 1.55`, `strobe: 1.9`, `crackle micro: 4.5`) |
| `turbScale` envelope | `turb * (0.25 + 0.75 * lifeRatio) * dt` | m/s | Turbulência cresce à medida que a estrela desacelera e esfria |

#### B. Parâmetros Existentes a Alterar

| Nome | Valor Atual | Valor Recomendado | Justificativa Técnica |
| :--- | :--- | :--- | :--- |
| Termos de turbulência em `updateSparks` | `Math.sin(tNow * 3.1 + ...)` etc. | `curlField.sample(oldX, oldY, oldZ, tNow, tmpCurl)` multiplicado por `CURL_STRENGTH_SCALE` | Remove padrões sincronizados; campo passa a satisfazer $\nabla \cdot \vec{v} = 0$ |

#### C. Novos Parâmetros

| Nome | Tipo | Valor Inicial | Mín / Máx | Unidade | Fórmula / Regra | Finalidade |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `CURL_GRID_SIZE` | `number` | `32` | `16 / 64` | células/eixo | $32^3 \times 3 \text{ floats} = 393.216\text{ B}$ (~384 KiB) | Resolução do volume periódico |
| `CURL_EPS` | `number` | `0.01` | `0.005 / 0.05` | células | Diferenças finitas centrais $1/(2\varepsilon)$ | Precisão numérica do rotacional |
| `CURL_SPATIAL_FREQ` | `number` | `0.085` | `0.04 / 0.16` | células/m | Mapeia espaço de mundo para índice do grid | Escala dos vórtices (~11,8 m/célula) |
| `CURL_TIME_SPEED` | `number` | `0.18` | `0.05 / 0.50` | células/s | Deslocamento temporal `(t * speed)` no eixo X/Z | Evolução suave do campo ao longo do tempo |
| `CURL_STRENGTH_SCALE` | `number` | `0.65` | `0.35 / 1.1` | adim. | Normalização após `bake()` para média `\|v\| ≈ 1.0` | Mantém intensidade compatível com `turbulence[i]` atual |

### 4. Procedimento de Implementação (Correção do Bug D2!)

> [!WARNING]
> **Correção obrigatória de bug do relatório §7.3 (D2):** no código de referência do relatório, `cx` subtraía `(py1 - py0)` ($\partial\psi_y/\partial y$) em vez de $\partial\psi_y/\partial z$, e `cz` subtraía `(px1z - px0z)` ($\partial\psi_x/\partial z$) em vez de $\partial\psi_x/\partial y$. Além disso, `sample()` fazia vizinho mais próximo (`Math.floor`) e ignorava o tempo. A implementação abaixo corrige **todas** as 6 derivadas parciais do rotacional, normaliza o módulo médio e implementa **interpolação trilinear periódica $O(1)$ com scroll temporal**.

```typescript
// src/engine/CurlField3D.ts
import * as THREE from 'three';

export const CURL_GRID_SIZE = 32;
export const CURL_EPS = 0.01;
export const CURL_SPATIAL_FREQ = 0.085;
export const CURL_TIME_SPEED = 0.18;

export class CurlField3D {
  public readonly gridSize: number;
  private readonly data: Float32Array;

  constructor(gridSize = CURL_GRID_SIZE) {
    this.gridSize = gridSize;
    this.data = new Float32Array(gridSize * gridSize * gridSize * 3);
    this.bake();
  }

  private potentialX(x: number, y: number, z: number): number {
    const p = (Math.PI * 2) / this.gridSize;
    const ax = x * p; const ay = y * p; const az = z * p;
    return Math.sin(ay * 2.0 + Math.cos(az * 3.0)) + 0.5 * Math.cos(az * 4.0 - ax * 2.0);
  }

  private potentialY(x: number, y: number, z: number): number {
    const p = (Math.PI * 2) / this.gridSize;
    const ax = x * p; const ay = y * p; const az = z * p;
    return Math.sin(az * 2.0 + Math.cos(ax * 3.0)) + 0.5 * Math.cos(ax * 4.0 - ay * 2.0);
  }

  private potentialZ(x: number, y: number, z: number): number {
    const p = (Math.PI * 2) / this.gridSize;
    const ax = x * p; const ay = y * p; const az = z * p;
    return Math.sin(ax * 2.0 + Math.cos(ay * 3.0)) + 0.5 * Math.cos(ay * 4.0 - az * 2.0);
  }

  private bake(): void {
    const N = this.gridSize;
    const eps = CURL_EPS;
    const inv2Eps = 1.0 / (2.0 * eps);
    let magSum = 0;

    for (let z = 0; z < N; z++) {
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          // Exact divergence-free curl: (dPz/dy - dPy/dz, dPx/dz - dPz/dx, dPy/dx - dPx/dy)
          const dPz_dy = (this.potentialZ(x, y + eps, z) - this.potentialZ(x, y - eps, z)) * inv2Eps;
          const dPy_dz = (this.potentialY(x, y, z + eps) - this.potentialY(x, y, z - eps)) * inv2Eps;

          const dPx_dz = (this.potentialX(x, y, z + eps) - this.potentialX(x, y, z - eps)) * inv2Eps;
          const dPz_dx = (this.potentialZ(x + eps, y, z) - this.potentialZ(x - eps, y, z)) * inv2Eps;

          const dPy_dx = (this.potentialY(x + eps, y, z) - this.potentialY(x - eps, y, z)) * inv2Eps;
          const dPx_dy = (this.potentialX(x, y + eps, z) - this.potentialX(x, y - eps, z)) * inv2Eps;

          const cx = dPz_dy - dPy_dz;
          const cy = dPx_dz - dPz_dx;
          const cz = dPy_dx - dPx_dy;

          const idx = ((z * N + y) * N + x) * 3;
          this.data[idx] = cx;
          this.data[idx + 1] = cy;
          this.data[idx + 2] = cz;
          magSum += Math.sqrt(cx * cx + cy * cy + cz * cz);
        }
      }
    }

    // Normalize average magnitude to 1.0 for predictable tuning with turbulence[i]
    const avgMag = magSum / (N * N * N);
    const invAvg = avgMag > 1e-6 ? 1.0 / avgMag : 1.0;
    for (let i = 0; i < this.data.length; i++) {
      this.data[i] *= invAvg;
    }
  }

  /** Periodic trilinear lookup — ZERO heap allocations */
  public sample(wx: number, wy: number, wz: number, time: number, out: Float32Array): void {
    const N = this.gridSize;
    const tShift = time * CURL_TIME_SPEED;
    const fx = (((wx * CURL_SPATIAL_FREQ + tShift) % N) + N) % N;
    const fy = (((wy * CURL_SPATIAL_FREQ) % N) + N) % N;
    const fz = (((wz * CURL_SPATIAL_FREQ - tShift * 0.6) % N) + N) % N;

    const x0 = Math.floor(fx) % N;
    const y0 = Math.floor(fy) % N;
    const z0 = Math.floor(fz) % N;
    const x1 = (x0 + 1) % N;
    const y1 = (y0 + 1) % N;
    const z1 = (z0 + 1) % N;

    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const tz = fz - Math.floor(fz);
    const ox = 1.0 - tx;
    const oy = 1.0 - ty;
    const oz = 1.0 - tz;

    const d = this.data;
    const i000 = ((z0 * N + y0) * N + x0) * 3;
    const i100 = ((z0 * N + y0) * N + x1) * 3;
    const i010 = ((z0 * N + y1) * N + x0) * 3;
    const i110 = ((z0 * N + y1) * N + x1) * 3;
    const i001 = ((z1 * N + y0) * N + x0) * 3;
    const i101 = ((z1 * N + y0) * N + x1) * 3;
    const i011 = ((z1 * N + y1) * N + x0) * 3;
    const i111 = ((z1 * N + y1) * N + x1) * 3;

    for (let c = 0; c < 3; c++) {
      const c00 = d[i000 + c] * ox + d[i100 + c] * tx;
      const c10 = d[i010 + c] * ox + d[i110 + c] * tx;
      const c01 = d[i001 + c] * ox + d[i101 + c] * tx;
      const c11 = d[i011 + c] * ox + d[i111 + c] * tx;
      const c0 = c00 * oy + c10 * ty;
      const c1 = c01 * oy + c11 * ty;
      out[c] = c0 * oz + c1 * tz;
    }
  }

  /** Export RGBA Float32 Data3DTexture for GPU Transform Feedback (M3) */
  public createData3DTexture(): THREE.Data3DTexture {
    const N = this.gridSize;
    const rgba = new Float32Array(N * N * N * 4);
    for (let i = 0, j = 0; i < N * N * N * 3; i += 3, j += 4) {
      rgba[j] = this.data[i];
      rgba[j + 1] = this.data[i + 1];
      rgba[j + 2] = this.data[i + 2];
      rgba[j + 3] = 1.0;
    }
    const tex = new THREE.Data3DTexture(rgba, N, N, N);
    tex.format = THREE.RGBAFormat;
    tex.type = THREE.FloatType;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.wrapR = THREE.RepeatWrapping;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    return tex;
  }
}
```

> **Nota WebGL2 (`OES_texture_float_linear`):** se o contexto não suportar filtragem linear em `THREE.FloatType` para `Data3DTexture`, usar `THREE.HalfFloatType` (padrão no WebGL2 com `THREE.DataUtils.toHalfFloat`) ou `THREE.UnsignedByteType` mapeando `[-max, +max] → [0..255]`. Verificado na **M3**.

### 5. Dependências e Riscos Técnicos

- **Dependências:** Requer **M13** (`PhysicsSystem.ts`). Base para **M7** e **M3** (`uCurlTex`).
- **Verificação matemática de divergência-zero:** Em teste unitário ou console dev, calcular $\frac{v_x(x+1)-v_x(x-1)}{2} + \frac{v_y(y+1)-v_y(y-1)}{2} + \frac{v_z(z+1)-v_z(z-1)}{2}$ sobre células internas; o valor médio absoluto deve ser `< 0.05` (muito próximo de zero).
- **Risco:** `Math.floor(fx)` com `fx === N` raro por ponto flutuante; o `% N` final protege contra leitura fora do array.

---

## M7 — Vento Estratificado por Altitude e *Flutter* Anisotrópico (*Falling Leaves*)

### 1. Classificação e Prioridade

- **Classificação técnica:** **Adaptável** (cisalhamento eólico vertical + oscilação lateral aerodinâmica de tiras de papel/composto em queda lenta).
- **Prioridade:** **P2 (Média)** *(lacuna **D8** do relatório §10 resolvida aqui)*.
- **Justificativa:** Adiciona profundidade atmosférica a todas as quedas longas (*Willow*, *Kamuro*, fumaça) com custo CPU desprezível e introduz o efeito clássico pirotécnico **Falling Leaves** (atalho `Q`).

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/types.ts` | Modificar | Adicionar `'falling-leaves'` em `FireworkTypeId`. |
| `src/engine/presets.ts` | Modificar | Adicionar preset `falling-leaves` (atalho `'q'`, `ascentStyle: 'silver-fine'`, `boomWeight: 0.92`, `accentHex: '#ff9e66'`). |
| `src/engine/pools/SparkPool.ts` | Modificar | Adicionar `flutterAmp: Float32Array` e `flutterFreq: Float32Array` (padrão `0`). |
| `src/engine/systems/PhysicsSystem.ts` | Modificar | Aplicar `windScale(oldY)` e força lateral de *flutter*. |
| `src/engine/pools/SmokePool.ts` | Modificar | Aplicar `windScale(smY[i])` ao arraste do vento na fumaça. |
| `src/engine/bursts/leaves.ts` | **Criar** | `burstFallingLeaves(ctx, params)`. |
| `src/ui/Sidebar.ts` | Modificar | Adicionar ícone SVG e atalho `Q` (Seção "Integração com `Sidebar.ts`" abaixo). |

### 3. Contratos de Dados e Parâmetros

#### A. Parâmetros Existentes a Manter

| Nome | Valor Atual | Unidade | Finalidade |
| :--- | :--- | :--- | :--- |
| `WIND_X` | `0.75` | m/s² | Brisa horizontal base |
| `WIND_Z` | `-0.2` | m/s² | Deriva leve em profundidade |

#### B. Parâmetros Existentes a Alterar

| Nome | Valor Atual | Valor Recomendado | Justificativa Técnica |
| :--- | :--- | :--- | :--- |
| Vento em `PhysicsSystem` e `SmokePool` | Constante `WIND_X`, `WIND_Z` | Multiplicado por `windScale(y) = clamp(0.4 + 0.035 * y, 0.4, 2.2)` | Em altitudes maiores (`y ≈ 35–45`), estrelas derivam mais forte; perto da base (`y ≈ 0–10`), o ar é mais calmo |

#### C. Novos Parâmetros

| Nome | Tipo | Valor Inicial | Mín / Máx | Unidade | Fórmula / Regra | Finalidade |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ALTITUDE_SHEAR` | `number` | `0.035` | `0.015 / 0.06` | m⁻¹ | `clamp(0.4 + ALTITUDE_SHEAR * y, 0.4, 2.2)` | Gradiente eólico vertical |
| `flutterAmp` | `Float32Array` | `0` (geral); `2.5 .. 5.5` (leaves) | `0 / 6.0` | m/s² | Ativo quando `flutterAmp > 0.01` | Amplitude de oscilação aerodinâmica lateral |
| `flutterFreq` | `Float32Array` | `6.0 .. 12.0` | `4.0 / 16.0` | rad/s | Frequência senoidal por folha | Dessincroniza movimento das folhas |

**Parâmetros de `burstFallingLeaves`:**
- `count = ctx.scaleCount(145)`
- `baseSpeed = rand(18, 24)` m/s, `quadDrag = 0.24`, `linDrag = 1.45` (freio abrupto!)
- `gravScale = 0.28` (queda suave tipo folha), `maxLife = rand(3.6, 4.9)` s
- `turbulence = 2.2`, `flutterAmp = rand(2.5, 5.5)`, `flutterFreq = rand(6.0, 12.0)`
- `streakTime = 0.048` s, `size = rand(0.24, 0.34)`, `curveId = 0` (ou `6` para prata), `shedRate = 10`

```typescript
// src/engine/bursts/leaves.ts
import { BurstContext, BurstParams } from './index';
import { jitterRgb, pickVivid, rand } from '../presets';

export function burstFallingLeaves(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(145);
  const baseSpeed = rand(18, 24);
  const shed = ctx.scaleShedRate(10);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.14);
    const speed = baseSpeed * rand(0.72, 1.15);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.06);
    const curveId = p.palette === 'silver' ? 6 : 0;

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4, p.cy + dir.y * 0.4, p.cz + dir.z * 0.4,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(3.6, 4.9),
      col.r, col.g, col.b, curveId,
      rand(0.24, 0.34), rand(1.15, 1.45), 0.9, 0.048,
      0.24, 1.45, 0.28, 2.2
    );
    if (idx >= 0) {
      ctx.sparks.setFlutter(idx, rand(2.5, 5.5), rand(6.0, 12.0));
      ctx.sparks.setTrail(idx, shed, 0.36, 0.09, col.r, col.g, col.b, curveId, 0);
    }
  }
}
```

### 4. Procedimento de Implementação

```typescript
// Trecho em src/engine/systems/PhysicsSystem.ts
const windScale = Math.max(0.4, Math.min(2.2, 0.4 + 0.035 * oldY));
vxi += WIND_X * 0.45 * windScale * dt;
vzi += WIND_Z * 0.45 * windScale * dt;

// Anisotropic aerodynamic flutter (Falling Leaves)
const fAmp = sp.flutterAmp[i];
if (fAmp > 0.01) {
  const fFreq = sp.flutterFreq[i];
  const fPhase = sp.flickerPhase[i];
  const swing = Math.sin(tNow * fFreq + fPhase);
  vxi += swing * fAmp * dt;
  vzi += Math.cos(tNow * fFreq * 0.78 + fPhase * 1.4) * fAmp * 0.65 * dt;
  // Brief aerodynamic glide lift on each pendulum sweep
  vyi += Math.abs(swing) * fAmp * 0.28 * dt;
}
```

### 5. Dependências e Riscos Técnicos

- **Dependências:** Requer **M13** e **M6**. Integra-se à **M3** (estrelas com `flutterAmp > 0` permanecem no pool CPU para evitar ramificação desnecessária no TF shader).
- **Risco:** `WIND_X` muito alto em `y = 40` (`windScale = 1.8`) poderia empurrar `kamuro` para fora da borda direita; se notar deriva excessiva, reduzir `ALTITUDE_SHEAR` para `0.025` ou `clamp(..., 0.4, 1.8)`.

---

## M8 — *Pattern Shells* 3D (Anel, Coração e Saturno)

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (projeção paramétrica 2D rotacionada por quaternion frontal — padrão da indústria pirotécnica em simuladores).
- **Prioridade:** **P1 (Alta)**.
- **Justificativa:** Alto impacto visual e reconhecimento instantâneo pelo usuário com baixíssimo custo de engenharia (reutiliza 100% do `SparkPool` existente).

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/types.ts` | Modificar | Adicionar `'ring' \| 'heart' \| 'saturn'` em `FireworkTypeId`. |
| `src/engine/presets.ts` | Modificar | Adicionar presets `ring` (`'w'`), `heart` (`'e'`), `saturn` (`'r'`). |
| `src/engine/bursts/patterns.ts` | **Criar** | `burstRing`, `burstHeart`, `burstSaturn`. |
| `src/engine/bursts/index.ts` | Modificar | Registrar os 3 geradores e implementar `frontBiasedOrientation(maxTiltRad)`. |
| `src/ui/Sidebar.ts` | Modificar | Adicionar ícones SVG e atalhos `W, E, R`. |

### 3. Contratos de Dados e Parâmetros

#### A. Novos Presets

| ID | Atalho | Nome / `ptName` | `ascentStyle` | `boomWeight` | `accentHex` |
| :--- | :---: | :--- | :--- | :---: | :--- |
| `'ring'` | `W` | Ring / Anel | `'standard'` | `0.95` | `#5eead4` |
| `'heart'` | `E` | Heart / Coração | `'silver-fine'` | `1.0` | `#ff4d88` |
| `'saturn'` | `R` | Saturn / Saturno | `'standard'` | `1.12` | `#fbbf24` |

#### B. Novos Parâmetros Geométricos

| Padrão | Parâmetro | Valor Inicial | Mín / Máx | Unidade | Fórmula / Regra |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Todos** | `tiltMaxRad` | `0.55` | `0.25 / 0.70` | rad (~31,5°) | Limita `pitch`/`yaw` de `frontQuat`; `roll` em `[-0.22, 0.22]` (`heart`) ou `[-π, π]` (`ring`/`saturn`) |
| **Ring** | `ringCount` | `135` | `90 / 180` | estrelas | $x = \cos(t),\, y = \sin(t),\, z = 0$ |
| **Ring** | `baseSpeed` | `26..30` | — | m/s | `quadDrag = 0.095`, `linDrag = 0.48`, `gravScale = 0.65`, `maxLife = 1.6..2.05` s |
| **Heart** | `heartCount` | `110` | `80 / 160` | estrelas | $hx = 16\sin^3(t)$, $hy = 13\cos(t)-5\cos(2t)-2\cos(3t)-\cos(4t)$, normalizado por `/ 17.0` |
| **Heart** | `baseSpeed` | `26..31` | — | m/s | Multiplicado por `rand(0.965, 1.035)` (jitter mínimo para manter contorno nítido!) |
| **Saturn** | `ringCount` | `120` | `80 / 160` | estrelas | Plano XZ inclinado (`pitch ≈ ±0.42 rad`), velocidade `28 m/s`, `rand(0.95, 1.05)` |
| **Saturn** | `coreCount` | `110` | `70 / 150` | estrelas | Esfera Fibonacci central a `15 m/s` com `getComplementary(primary)` |

### 4. Procedimento de Implementação

```typescript
// src/engine/bursts/patterns.ts
import { BurstContext, BurstParams } from './index';
import { getComplementary, jitterRgb, pickVivid, rand } from '../presets';

const HEART_NORM = 17.0;
const TILT_MAX_RAD = 0.55;

export function frontBiasedOrientation(
  ctx: BurstContext,
  maxTiltRad = TILT_MAX_RAD,
  maxRollRad = Math.PI
) {
  ctx.tmpEuler.set(
    rand(-maxTiltRad, maxTiltRad),
    rand(-maxTiltRad, maxTiltRad),
    rand(-maxRollRad, maxRollRad)
  );
  ctx.tmpQuat.setFromEuler(ctx.tmpEuler);
  return ctx.tmpQuat;
}

export function burstRing(ctx: BurstContext, p: BurstParams): void {
  const quat = frontBiasedOrientation(ctx, TILT_MAX_RAD, Math.PI);
  const count = ctx.scaleCount(135);
  const baseSpeed = rand(26, 30);
  const shed = ctx.scaleShedRate(8);

  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    ctx.tmpVec.set(Math.cos(t), Math.sin(t), rand(-0.02, 0.02)).applyQuaternion(quat);
    const speed = baseSpeed * rand(0.96, 1.04);
    const col = p.palette === 'multicolor' ? jitterRgb(pickVivid(), 0.05) : jitterRgb(p.primary, 0.05);

    const idx = ctx.sparks.spawn(
      p.cx + ctx.tmpVec.x * 0.35,
      p.cy + ctx.tmpVec.y * 0.35,
      p.cz + ctx.tmpVec.z * 0.35,
      ctx.tmpVec.x * speed, ctx.tmpVec.y * speed, ctx.tmpVec.z * speed,
      rand(1.6, 2.05),
      col.r, col.g, col.b, 0,
      rand(0.25, 0.33), rand(1.25, 1.5), 0.95, 0.048,
      0.095, 0.48, 0.65, 0.25
    );
    ctx.sparks.setTrail(idx, shed, 0.26, 0.09, col.r, col.g, col.b, 0, 0);
  }
}

export function burstHeart(ctx: BurstContext, p: BurstParams): void {
  const quat = frontBiasedOrientation(ctx, TILT_MAX_RAD, 0.22);
  const count = ctx.scaleCount(110);
  const baseSpeed = rand(26, 31);
  const shed = ctx.scaleShedRate(8);

  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    const hx = 16.0 * Math.pow(Math.sin(t), 3);
    const hy =
      13.0 * Math.cos(t) -
      5.0 * Math.cos(2 * t) -
      2.0 * Math.cos(3 * t) -
      Math.cos(4 * t);

    ctx.tmpVec.set(hx / HEART_NORM, hy / HEART_NORM, rand(-0.025, 0.025)).applyQuaternion(quat);
    const speed = baseSpeed * rand(0.965, 1.035);
    const col = p.palette === 'multicolor' ? jitterRgb(pickVivid(), 0.05) : jitterRgb(p.primary, 0.04);

    const idx = ctx.sparks.spawn(
      p.cx + ctx.tmpVec.x * 0.35,
      p.cy + ctx.tmpVec.y * 0.35,
      p.cz + ctx.tmpVec.z * 0.35,
      ctx.tmpVec.x * speed,
      ctx.tmpVec.y * speed,
      ctx.tmpVec.z * speed,
      rand(1.65, 2.15),
      col.r, col.g, col.b,
      0, // curveId 0: pure color keeps heart vivid
      rand(0.26, 0.34), rand(1.25, 1.55), 0.95, 0.046,
      0.095, 0.48, 0.58, 0.25 // low gravity & low turbulence preserve silhouette
    );
    ctx.sparks.setTrail(idx, shed, 0.26, 0.09, col.r, col.g, col.b, 0, 0);
  }
}

export function burstSaturn(ctx: BurstContext, p: BurstParams): void {
  const ringQuat = frontBiasedOrientation(ctx, 0.48, 0.45);
  const ringCount = ctx.scaleCount(120);
  const ringSpeed = 28.0;

  for (let i = 0; i < ringCount; i++) {
    const t = (i / ringCount) * Math.PI * 2;
    ctx.tmpVec.set(Math.cos(t), rand(-0.02, 0.02), Math.sin(t)).applyQuaternion(ringQuat);
    const speed = ringSpeed * rand(0.96, 1.04);
    const col = jitterRgb(p.primary, 0.05);
    ctx.sparks.spawn(
      p.cx, p.cy, p.cz,
      ctx.tmpVec.x * speed, ctx.tmpVec.y * speed, ctx.tmpVec.z * speed,
      rand(1.75, 2.15),
      col.r, col.g, col.b, 0,
      rand(0.24, 0.31), rand(1.25, 1.5), 0.95, 0.048,
      0.095, 0.48, 0.62, 0.25
    );
  }

  // Complementary central sphere
  const coreQuat = ctx.randomOrientation();
  const coreCount = ctx.scaleCount(110);
  const coreBase = p.palette === 'authentic' ? getComplementary(p.primary) : p.secondary;
  for (let i = 0; i < coreCount; i++) {
    const dir = ctx.fibonacciDirection(i, coreCount, coreQuat, 0.06);
    const speed = 15.0 * rand(0.92, 1.08);
    const col = jitterRgb(coreBase, 0.05);
    ctx.sparks.spawn(
      p.cx, p.cy, p.cz,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(1.55, 1.95),
      col.r, col.g, col.b, 0,
      rand(0.23, 0.30), rand(1.3, 1.55), 1.0, 0.042,
      0.11, 0.55, 0.65, 0.3
    );
  }
}
```

### 5. Dependências e Riscos Técnicos

- **Dependências:** Requer **M13**.
- **Cuidado crítico — Limitação de inclinação do quaternion (`tiltMaxRad = 0.55 rad`):**
  - *Por quê:* Uma rotação 3D totalmente aleatória (`randomOrientation()`) colocaria o `heart` ou `ring` de lado (`yaw ≈ 90°`), transformando a silhueta em uma linha irreconhecível para a câmera frontal em `(0, 17, 66)`. No `heart`, `maxRollRad = 0.22` evita ainda que o coração apareça de cabeça para baixo.
  - *Como verificar:* Disparar 10 vezes seguidas `heart` (`E`), `ring` (`W`) e `saturn` (`R`) e confirmar que 100% das aberturas permanecem claramente legíveis.

---

## M9 — *Multi-Break*, *Time Rain* e *Mine* de Solo

### 1. Classificação e Prioridade

- **Classificação técnica:** **Comprovada** (efeitos clássicos documentados pela American Pyrotechnics Association e Liuyang Encyclopedia).
- **Prioridade:** **P1 (Alta)**.
- **Justificativa:** Introduz progressão temporal multi-estágio (*Multi-Break*), cadência sonora atrasada (*Time Rain*) e variedade espacial saindo diretamente do solo (*Mine*), conectando diretamente aos sintetizadores **M12** (`whistle` e `onSalute`).

### 2. Arquivos e Componentes Envolvidos

| Arquivo (relativo à raiz) | Ação | Componentes Existentes / Novos |
| :--- | :---: | :--- |
| `src/types.ts` | Modificar | Adicionar `'multibreak' \| 'timerain' \| 'mine'` em `FireworkTypeId`; `'none'` em `AscentStyle`. |
| `src/engine/presets.ts` | Modificar | Adicionar presets `multibreak` (`'t'`, `ascentStyle: 'thick-gold'`), `timerain` (`'y'`, `ascentStyle: 'whistle'`), `mine` (`'u'`, `ascentStyle: 'none'`). |
| `src/engine/pools/SparkPool.ts` | Modificar | Adicionar `popsRemaining: Uint8Array` e constantes `BEHAVIOR_TIMERAIN = 3`, `BEHAVIOR_MULTIBREAK = 4`. |
| `src/engine/systems/RocketSystem.ts` | Modificar | Quando `preset.ascentStyle === 'none'` (`mine`), acionar `onDetonate` imediatamente em `(target.x, bottomY, target.z)` sem criar `Rocket`. |
| `src/engine/systems/PhysicsSystem.ts` | Modificar | Tratar `BEHAVIOR_TIMERAIN` (re-armar `triggerTime += popInterval` enquanto `popsRemaining > 0`) e `BEHAVIOR_MULTIBREAK` (próxima quebra + `onSalute` na última). |
| `src/engine/bursts/secondary.ts` | Modificar | Adicionar `burstMultiBreak`, `triggerNextMultiBreak`, `burstTimeRain`, `triggerTimeRainPop`. |
| `src/engine/bursts/ground.ts` | **Criar** | `burstMine`. |
| `src/ui/Sidebar.ts` | Modificar | Adicionar ícones SVG e atalhos `T, Y, U`. |

### 3. Contratos de Dados e Parâmetros

| Efeito | Parâmetro | Valor Inicial | Mín / Máx | Unidade | Comportamento Esperado |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Multi-Break** (`T`) | `breaksRemaining` | `2` ou `3` | `2 / 3` | quebras | Primeira abertura é uma *Peony/Chrysanthemum* média + estrela portadora invisível/brilhante |
| **Multi-Break** | `breakInterval` | `0.52` | `0.40 / 0.70` | s | Intervalo vertical entre estágios |
| **Multi-Break** | `carrierVy` | `10.5` | `8 / 14` | m/s | Impulso ascendente entre quebras (`gravScale = 0.35`, `quadDrag = 0.02`) |
| **Multi-Break** | Última quebra | `onSalute` | — | áudio | Estouro final de alta pressão + clarão branco-titânio (`curveId = 2`) |
| **Time Rain** (`Y`) | `starCount` | `95` | `70 / 130` | estrelas | `BEHAVIOR_TIMERAIN = 3`, `quadDrag = 0.08`, `maxLife = 2.6..3.4` s |
| **Time Rain** | `popsRemaining` | `3` ou `4` | `3 / 4` | estalos/estrela | Re-arma `triggerTime += popInterval` |
| **Time Rain** | `popInterval` | `0.22` | `0.16 / 0.30` | s | Atraso entre estalos sequenciais (primeiro `triggerTime = rand(0.65, 1.05)` s) |
| **Mine** (`U`) | `thetaMax` | `0.38` | `0.28 / 0.48` | rad (~22°) | Cone ascendente a partir de `bottomY` |
| **Mine** | `mineCount` | `90` | `60 / 130` | estrelas | Sem fase de foguete; `ascentStyle = 'none'` |
| **Mine** | `speed` | `28..42` | — | m/s | `quadDrag = 0.075`, `gravScale = 0.95`, `shedRate = 24`, áudio `onSalute` ou `onBurst` imediato |

### 4. Procedimento de Implementação

```typescript
// src/engine/bursts/ground.ts — Mine de Solo
export function burstMine(ctx: BurstContext, p: BurstParams): void {
  const count = ctx.scaleCount(90);
  const thetaMax = 0.38; // ~22 deg half-angle cone
  const dist3D = ctx.computeDist3D(p.cx, p.cy, p.cz);

  ctx.flashes.spawn(p.cx, p.cy + 1.0, p.cz, p.primary, 1.8, 12.0, 0.2, 1.2);
  ctx.lights.add(p.cx, p.cy + 2.0, p.cz, p.primary, 0.009, 2.4, 0.45);
  ctx.audio?.onSalute(p.pan, dist3D, 0.95);

  for (let i = 0; i < count; i++) {
    const phi = rand(0, Math.PI * 2);
    const theta = Math.sqrt(Math.random()) * thetaMax; // uniform solid angle inside cone
    const sinT = Math.sin(theta);
    const dx = sinT * Math.cos(phi);
    const dy = Math.cos(theta);
    const dz = sinT * Math.sin(phi) * 0.6;
    const speed = rand(28, 42);
    const col = p.palette === 'multicolor' ? jitterRgb(pickVivid(), 0.05) : jitterRgb(p.primary, 0.06);

    const idx = ctx.sparks.spawn(
      p.cx + rand(-0.6, 0.6), p.cy + 0.3, p.cz + rand(-0.4, 0.4),
      dx * speed, dy * speed, dz * speed,
      rand(1.6, 2.5),
      col.r, col.g, col.b, 5,
      rand(0.22, 0.32), rand(1.15, 1.55), 0.95, 0.062,
      0.075, 0.38, 0.95, 0.8
    );
    ctx.sparks.setFlicker(idx, rand(24, 42), 0.5);
    ctx.sparks.setTrail(idx, ctx.scaleShedRate(24), 0.55, 0.13, col.r, col.g, col.b, 1, 0.5);
  }
}

// src/engine/bursts/secondary.ts — Multi-Break (usa popsRemaining como breaksRemaining!)
export function burstMultiBreak(ctx: BurstContext, p: BurstParams): void {
  const remaining = p.breaksRemaining ?? (Math.random() < 0.5 ? 2 : 3);
  const count = ctx.scaleCount(remaining === 1 ? 190 : 145);
  const baseSpeed = remaining === 1 ? rand(28, 33) : rand(21, 26);
  const quat = ctx.randomOrientation();
  const colBase = remaining === 1 ? p.secondary : p.primary;

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.08);
    const speed = baseSpeed * rand(0.92, 1.08);
    const col = p.palette === 'multicolor' ? jitterRgb(pickVivid(), 0.05) : jitterRgb(colBase, 0.06);
    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.35, p.cy + dir.y * 0.35, p.cz + dir.z * 0.35,
      dir.x * speed, dir.y * speed, dir.z * speed,
      remaining === 1 ? rand(1.8, 2.2) : rand(1.25, 1.65),
      col.r, col.g, col.b, remaining === 1 ? 2 : 5,
      rand(0.24, 0.33), remaining === 1 ? 1.55 : 1.3, 0.95, 0.052,
      0.088, 0.44, 0.78, 0.5
    );
    ctx.sparks.setTrail(idx, ctx.scaleShedRate(remaining === 1 ? 28 : 16), 0.45, 0.12, col.r, col.g, col.b, 1, 0);
  }

  // Spawn carrier star for next break stage if remaining > 1
  if (remaining > 1) {
    const carrier = ctx.sparks.spawn(
      p.cx, p.cy, p.cz,
      rand(-1.8, 1.8), 10.5, rand(-1.0, 1.0),
      0.60,
      1.0, 0.85, 0.55, 2,
      0.34, 1.5, 1.0, 0.055,
      0.02, 0.15, 0.35, 0.2
    );
    ctx.sparks.setTrail(carrier, 60, 0.28, 0.14, 1.0, 0.8, 0.45, 1, 0.5);
    ctx.sparks.setBehavior(carrier, BEHAVIOR_MULTIBREAK, 0.52, remaining - 1);
    ctx.sparks.setPan(carrier, p.pan);
  } else {
    const dist3D = ctx.computeDist3D(p.cx, p.cy, p.cz);
    ctx.flashes.spawn(p.cx, p.cy, p.cz, 1.0, 0.95, 0.88, 2.8, 22.0, 0.24, 1.5);
    ctx.audio?.onSalute(p.pan, dist3D, p.boomWeight);
  }
}

export function triggerNextMultiBreak(ctx: BurstContext, i: number): void {
  const sp = ctx.sparks;
  const x = sp.px[i]; const y = sp.py[i]; const z = sp.pz[i];
  const nextRem = sp.popsRemaining[i];
  const pan = sp.panAttr[i];
  const dist3D = ctx.computeDist3D(x, y, z);
  const prim = pickVivid();
  const sec = nextRem === 1 ? { r: 0.96, g: 0.96, b: 1.0 } : getComplementary(prim);
  ctx.flashes.spawn(x, y, z, prim.r, prim.g, prim.b, 2.0, 15.0, 0.2, 1.15);
  ctx.lights.add(x, y, z, prim, 0.007, 2.2, 0.35);
  if (nextRem > 1) ctx.audio?.onBurst(pan, dist3D, 0.95, 'multibreak');
  burstMultiBreak(ctx, { cx: x, cy: y, cz: z, primary: prim, secondary: sec, palette: 'authentic', pan, boomWeight: 1.15, breaksRemaining: nextRem });
}

// src/engine/bursts/secondary.ts — Time Rain
export function burstTimeRain(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(95);
  const baseSpeed = rand(23, 29);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.1);
    const speed = baseSpeed * rand(0.85, 1.12);
    const col = p.palette === 'multicolor' ? jitterRgb(pickVivid(), 0.05) : jitterRgb(p.primary, 0.06);
    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4, p.cy + dir.y * 0.4, p.cz + dir.z * 0.4,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(2.6, 3.4),
      col.r, col.g, col.b, 1,
      rand(0.22, 0.30), 1.25, 0.9, 0.062,
      0.08, 0.42, 0.88, 0.65
    );
    ctx.sparks.setTrail(idx, ctx.scaleShedRate(22), 0.42, 0.12, col.r, col.g, col.b, 1, 0);
    ctx.sparks.setBehavior(idx, BEHAVIOR_TIMERAIN, rand(0.65, 1.05), Math.random() < 0.5 ? 3 : 4);
    ctx.sparks.setPan(idx, p.pan);
  }
}

export function triggerTimeRainPop(ctx: BurstContext, i: number): void {
  const sp = ctx.sparks;
  const x = sp.px[i]; const y = sp.py[i]; const z = sp.pz[i];
  const dist3D = ctx.computeDist3D(x, y, z);
  ctx.audio?.onCracklePop(sp.panAttr[i], dist3D);

  const microCount = 6;
  for (let m = 0; m < microCount; m++) {
    const a1 = rand(0, Math.PI * 2);
    const a2 = Math.acos(rand(-1, 1));
    const spd = rand(7.5, 14.0);
    const vx = Math.sin(a2) * Math.cos(a1) * spd;
    const vy = Math.cos(a2) * spd;
    const vz = Math.sin(a2) * Math.sin(a1) * spd;
    // M5 routes here if ctx.stateless exists; otherwise falls back to SparkPool
    if (ctx.stateless) {
      ctx.stateless.spawn(x, y, z, vx, vy, vz, 0.28, 2.4, 0.48, 0.16, 1.6, 0.04, 7, 1.0, 0.92, 0.66);
    } else {
      ctx.sparks.spawn(x, y, z, vx, vy, vz, rand(0.20, 0.34), 1.0, 0.92, 0.66, 7, 0.16, 1.55, 1.0, 0.04, 0.22, 1.8, 0.48, 3.8);
    }
  }
}

// Em PhysicsSystem.ts — tratamento de BEHAVIOR_TIMERAIN e BEHAVIOR_MULTIBREAK
if (beh === BEHAVIOR_MULTIBREAK && nextAge >= sp.triggerTime[i]) {
  sp.behavior[i] = BEHAVIOR_NONE;
  triggerNextMultiBreak(ctx, i);
  sp.remove(i);
  continue;
}
if (beh === BEHAVIOR_TIMERAIN && nextAge >= sp.triggerTime[i]) {
  triggerTimeRainPop(ctx, i);
  const left = sp.popsRemaining[i];
  if (left > 1) {
    sp.popsRemaining[i] = left - 1;
    sp.triggerTime[i] = nextAge + 0.22 * rand(0.85, 1.15);
  } else {
    sp.behavior[i] = BEHAVIOR_NONE;
  }
}
```

### 5. Dependências e Riscos Técnicos

- **Dependências:** Requer **M13**, **M12** (`whistle` / `onSalute`). Prepara **M5** (*Stateless* para micro-estalos de `timerain`).
- **Risco de rajada:** `timerain` com 95 estrelas × 4 pops × 6 micro-faíscas = `~2.280` micro-faíscas por bomba (muito leve para `MAX_SPARKS = 55000`, e ainda menor com **M5**). Respeitar o throttle de `0.014 s` em `onCracklePop`.

---

## Integração Obrigatória com `src/ui/Sidebar.ts` (M7, M8, M9)

Como `FIREWORK_ICONS` é tipado como `Record<FireworkTypeId, string>`, o TypeScript (`strict: true`) exige entradas SVG para os 7 novos efeitos.

### Atalhos Sem Conflito (Resolve D9)

| Tecla | `FireworkTypeId` | SVG Inline (`viewBox="0 0 24 24"`) |
| :---: | :--- | :--- |
| `1–0` | 10 clássicos | Existentes e inalterados |
| `Q` | `falling-leaves` | `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8 5c2 3-2 6 0 11M12 4c2.5 3.5-2.5 7 0 14M16 6c2 3-2 6 0 11"/></svg>` |
| `W` | `ring` | `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="7.2" stroke-dasharray="2.4 2.2"/></svg>` |
| `E` | `heart` | `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12 19s-6.8-4.4-6.8-9.2A3.9 3.9 0 0 1 12 7.2a3.9 3.9 0 0 1 6.8 2.6C18.8 14.6 12 19 12 19z"/></svg>` |
| `R` | `saturn` | `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="4"/><ellipse cx="12" cy="12" rx="9" ry="3.2" transform="rotate(-18 12 12)"/></svg>` |
| `T` | `multibreak` | `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="12" cy="7.5" r="3.2" stroke-dasharray="1.8 1.8"/><path d="M12 11v3" stroke-dasharray="1 1.6"/><circle cx="12" cy="17" r="3.6" stroke-dasharray="1.8 1.8"/></svg>` |
| `Y` | `timerain` | `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="1.4 2.2"><path d="M12 6c-3 2-5.5 5-6 11M12 6v12M12 6c3 2 5.5 5 6 11"/></svg>` |
| `U` | `mine` | `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 19h12M12 19L7 6M12 19V5M12 19l5-13"/></svg>` |

**Atualizações em `Sidebar.ts`, `index.html` e `style.css`:**
1. Em `Sidebar.ts` linha 198 (`keydown`), comparar `preset.shortcut.toLowerCase() === e.key.toLowerCase()` (ignora Shift/CapsLock para `Q–U`).
2. Atualizar `index.html` linha 45: `<span>Tipos de Fogos</span><span class="section-hint">Teclas 1–0, Q–U</span>`.
3. Em `style.css`, `.firework-list` já tem `overflow-y: auto` e scrollbar fina — apenas garantir `padding-bottom: 4px` e que os cards permaneçam compactos (`padding: 6px 9px`) em viewports `720px` de altura.

---

## Critérios Objetivos de Verificação e Checklist de Aceitação da Fase 2

- [ ] **M13:** `src/engine/FireworkEngine.ts` reduzido para `≤ 280` linhas; diretórios `pools/`, `systems/` e `bursts/` criados e sem dependências circulares.
- [ ] **M13:** Nenhum `new THREE.Vector3`, `.clone()` ou literal `{ ... }` dentro de `PhysicsSystem`, `SmokePool`, `FlashPool` e `triggerCrossetteSplit`.
- [ ] **M13:** `AdaptiveLOD` reduz `scale` suavemente quando `emaDt > 0.022 s` ou ocupação `> 80%`, nunca abaixo de `0.45`.
- [ ] **M6:** `CurlField3D.bake()` usa todas as 6 derivadas parciais corretas do rotacional; `sample()` executa interpolação trilinear periódica com scroll temporal (`CURL_TIME_SPEED = 0.18`).
- [ ] **M6:** Divergência numérica média do campo `CurlField3D` `< 0.05`.
- [ ] **M7:** Estrelas e fumaça derivam mais em altitudes altas (`y > 30`) do que perto da base (`y < 10`); `falling-leaves` (`Q`) exibe queda flutuante em oscilação lateral.
- [ ] **M8:** `ring` (`W`), `heart` (`E`) e `saturn` (`R`) mantêm silhueta legível de frente para a câmera em 100% dos lançamentos (`tiltMaxRad = 0.55 rad`).
- [ ] **M9:** `multibreak` (`T`) abre 2–3 estágios verticais terminando com `onSalute`; `timerain` (`Y`) estala `3–4` vezes a cada `~0.22 s`; `mine` (`U`) dispara diretamente de `bottomY` em cone `≤ 22°`.
- [ ] **UI:** `Sidebar.ts` exibe os 17 presets com SVGs inline e responde a `1–0`, `Q–U`, `M` e `Tab`.
- [ ] **Build:** `PATH="$HOME/.local/node/bin:$PATH" npm run build` conclui com código `0` e zero erros TypeScript.
