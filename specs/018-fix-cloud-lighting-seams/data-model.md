# Data Model: Correção Definitiva de Artefatos de Iluminação e Sombras nas Nuvens

**Feature**: `018-fix-cloud-lighting-seams` | **Date**: 2026-12-25

Esta feature não altera formatos persistidos (`.fw` / `.fwc`), estado autoral (`ShowStore`) nem contratos MCP. O modelo de dados abaixo descreve as estruturas em memória (zero-GC, pré-alocadas) usadas no pipeline de iluminação em tempo real.

---

## 1. `CloudLightSlot` (Representação Projetada de Fonte Luminosa de Nuvem)

Cada slot ativo (`0 <= i < count <= MAX_CLOUD_LIGHTS = 24`) representa uma luz aérea filtrada e projetada 1× por frame para o teto de nuvens volumétricas (`BASE = 2200 m`), compartilhada uniformemente por todos os pixels do hemisfério do céu.

| Campo | Tipo em GPU / CPU | Unidade / Faixa | Regra de Validação / Origem |
| :--- | :--- | :--- | :--- |
| `posInvR2.x` | `float` (`THREE.Vector4.x`) | metros (mundo) | `cloudAnchor.x` projetado a partir de `cameraPosition` ao longo de `anchorDir` |
| `posInvR2.y` | `float` (`THREE.Vector4.y`) | metros (`[1280, 1780]`) | `BASE - clamp(tCloud * 0.085, 420.0, 920.0)` — posicionado sob a base das nuvens |
| `posInvR2.z` | `float` (`THREE.Vector4.z`) | metros (mundo) | `cloudAnchor.z` projetado a partir de `cameraPosition` ao longo de `anchorDir` |
| `posInvR2.w` | `float` (`THREE.Vector4.w`) | `1 / m²` (`> 0`) | `1.0 / (rEff * rEff)`, onde `rEff ∈ [828, 4200] m` |
| `color.rgb` | `vec3` (`THREE.Vector3`) | HDR linear (`>= 0`) | `lCol * (burstWeight * horizVis * farCloudFade)` |

### Regras de Filtragem (Invariantes de Isolamento — `FR-007`)

Uma luz dinâmica `li` (`0 <= li < lightCount`) **só** gera um `CloudLightSlot` quando **todas** as condições abaixo são satisfeitas:
1. Luminosidade positiva: `lCol.r + lCol.g + lCol.b > 0.0005`
2. Gate explícito de nuvem: `cloudGain = lightMeta[li].x > 0.005` (bloqueia foguetes, morteiro de superfície e `Mine`)
3. Gate de segurança de falloff e altitude: `burstWeight = cloudGain * (1 - smoothstep(0.014, 0.028, falloff)) * smoothstep(2.0, 11.0, y) > 0.004`
4. Visibilidade acima do horizonte curvo: `horizVis = smoothstep(-0.045, 0.025, lightDir.y) > 0.005`

### Relações e Ciclo de Vida

- **Origem**: derivação pura, sem estado (stateless), de `(cameraPosition, lightPos[0..23], lightColor[0..23], lightMeta[0..23], lightCount)`.
- **Frequência de atualização**: 1× por frame em `SceneRenderer.render()` quando o cenário ativo é `'night-beach'` (inclusive com simulação pausada, garantindo coerência com Câmera 3D livre).
- **Reset / Idle**: quando `lightCount === 0` ou nenhuma luz passa os gates, `cloudLightCount = 0` e os slots remanescentes são zerados.

---

## 2. `CloudLightBuffer` (Buffers Pré-Alocados de Uniforms)

Estrutura pré-alocada (zero alocações por frame) mantida por `CloudLightProjector` e vinculada diretamente aos uniforms de `NightBeachScenario.skyMat`:

| Campo | Tipo | Capacidade | Uso |
| :--- | :--- | :--- | :--- |
| `posInvR2` | `THREE.Vector4[]` | `24` (`MAX_CLOUD_LIGHTS`) | Bound em `uCloudLightPosInvR2` |
| `color` | `THREE.Vector3[]` | `24` (`MAX_CLOUD_LIGHTS`) | Bound em `uCloudLightColor` |
| `count` | `{ value: number }` | `0..24` | Bound em `uCloudLightCount` |

---

## 3. Campo de Iluminação e Sombreamento Volumétrico (Por Voxel de Nuvem no Shader)

Estado efêmero avaliado por passo de raymarch (somente quando `d > 0.004` e `activeMask != 0u`):

| Grandezas | Domínio | Regra de Continuidade |
| :--- | :--- | :--- |
| `activeMask` (`uint`) | Bitmask `0..(2²⁴ - 1)` | Bit `fi` ativo iff `dot(rayDiff, rayDiff) * invR2 < 17.64`. Sem limite de slots; independente entre luzes; na fronteira `farWin === 0.0`. |
| `fwIrradiance` (`vec3`) | `>= 0` | Soma contínua de `uCloudLightColor[fi] * atten(normD2)` para todos os bits ativos. |
| `fwDirAccum` (`vec3`) | Vetor ponderado | Soma de `normalize(pEff - p) * lum_fi`. |
| `fwWeightSum` (`float`) | `>= 0` | Soma de `lum_fi`. |
| `dirCoherence` (`float`) | `[0, 1]` | `clamp(length(fwDirAccum) / max(fwWeightSum, 1e-4), 0.0, 1.0)`. |
| `dirFactor` (`float`) | `[0, 1]` | `smoothstep(0.08, 0.72, dirCoherence)`. Zera antes da singularidade `length(fwDirAccum) → 0`. |
| `fwShadow` (`float`) | `(0, 1]` | `mix(fwShadowIso, fwShadowDir, dirFactor)` — transição contínua entre preenchimento envolvente e relevo direcional. |
| `fwPhase` (`float`) | `> 0` | `mix(1.0, fwPhaseDir, dirFactor)` — fase isotrópica quando luzes opostas se equilibram, Henyey-Greenstein quando há direção dominante. |

---

## 4. `DynamicLightEntry` em `LightManager` (Refinamento de Fusão Aglomerativa)

Sem novos campos; apenas refinamento contínuo das regras de transição ao fundir dois candidatos `(a, b)` quando `candidateCount > MAX_DYNAMIC_LIGHTS (24)`:

- **Capacidade de entrada**: `MAX_CANDIDATE_LIGHTS = 192` (antes `128`).
- **Pesos relativos**: `wA = lumA / (lumA + lumB)`, `wB = lumB / (lumA + lumB)`.
- **Raio de área fundido (segundo momento ponderado)**:
  `areaRadius = clamp(Math.max(min(rA, rB), Math.sqrt(wA * rA² + wB * rB² + wA * wB * distAB²)), 0.8, 60.0)`
- **Fator de suavização de falloff ponderado pelo equilíbrio do par**:
  `pairBalance = 2.0 * Math.sqrt(wA * wB)` (varia continuamente de `0` quando `min(wA, wB) → 0` até `1` quando `wA = wB = 0.5`)
  `spreadSoften = a.cloudGain > 0.0005 ? 1.0 / (1.0 + distAB * 0.012 * pairBalance) : 1.0`
- **Invariante de isolamento (`sameCloudGate`)**: luzes com `cloudGain > 0.0005` nunca se fundem com luzes com `cloudGain <= 0.0005`.
