# Data Model: Iluminação Realista de Partículas e Explosões de Fogos

**Feature**: `011-realistic-firework-lighting`  
**Date**: 2026-12-21  
**Spec**: [spec.md](./spec.md)

> Nota: Conforme `FR-012` (Q3=A), esta feature **não** altera o formato binário `.fw`, os modelos de dados autorais em `src/show/` nem os esquemas MCP. Todas as entidades abaixo residem na camada de simulação e renderização em tempo real (`src/engine/`), pré-alocadas sem alocação no loop principal (zero-GC).

---

## 1. `SparkPool` — Extensão de Agrupamento de Luz (SoA)

Campos adicionais pré-alocados em `src/engine/pools/SparkPool.ts` (capacidade `MAX_SPARKS = 55000`, apenas 2 bytes extras por partícula = ~110 KB total):

| Campo | Tipo | Descrição | Regras / Invariantes |
| ----- | ---- | --------- | -------------------- |
| `burstGroupId` | `Uint8Array` | Índice do grupo de explosão ativo (`0..MAX_BURST_GROUPS - 1`) ou `255` (`NO_BURST_GROUP`) para faíscas sem grupo | Herdado automaticamente por faíscas filhas (*Crossette*, *Crackling*, *Time Rain*, rastros) durante `spawn()`; copiado no swap-remove `remove(i)` |
| `lobeHint` | `Uint8Array` | Dica determinística de sub-lóbulo (`0` = núcleo/geral, `1` = anel/exterior ou setor A, `2` = setor B) | Permite separar cores de núcleo vs. anel em *Pistil*, *Saturn* e *Palm*, além de setores espaciais em *Multicolor* e *Falling Leaves* |

### Escopo de Spawn em `SparkPool`
- `spawnBurstGroupId: number` (default `255`), configurado via `beginBurstGroup(groupId)` / `endBurstGroup()` em `FireworkEngine.handleDetonate` e preservado em `PhysicsSystem.handleBehavior` / `emitTrailSparks`.
- `spawnLobeHint: number` (default `0`), configurável por geradores bicolores (`burstPistil`, `burstSaturn`, `burstPalm`).

---

## 2. `ActiveBurstGroup` — Registro de Copa Ativa (`ParticleLightAggregator`)

Pool fixo de `MAX_BURST_GROUPS = 32` slots pré-alocados em `src/engine/systems/ParticleLightAggregator.ts`:

| Campo | Tipo | Descrição | Regras / Invariantes |
| ----- | ---- | --------- | -------------------- |
| `active` | `boolean` | Indica se o slot pertence a uma explosão ativa | Liberado automaticamente quando `liveEnergy <= 0` e sem pulsos pendentes |
| `originX`, `originY`, `originZ` | `number` | Ponto de detonação (ou origem do jato em `Mine`) | Referência para particionar setores espaciais esquerdo/direito em fogos largos e multicoloridos |
| `visualScale` | `number` | Fator de escala compensada da profundidade (`>= 0.05`) | Ajusta alcance/falloff e raio base da iluminação conforme a profundidade da camada |
| `isGroundEffect` | `boolean` | `true` para `mine` (e disparos de superfície) | Garante `cloudGain = 0.0` (bloqueio estrito nas nuvens altas — `FR-005`, `FR-007`) |
| `isMulticolor` | `boolean` | `true` para paleta `multicolor`, `falling-leaves` autêntico ou fogos bicolores (`pistil`, `saturn`, `palm`) | Habilita emissão de até 2–3 sub-lóbulos cromáticos distintos no mesmo fogo (`FR-002`) |
| `minVisibleY` | `number` | Piso mínimo de visibilidade em unidades de mundo (`max(surfaceY, visibleHorizonY)`) | Inicializado no disparo/detonação e atualizado por `FireworkEngine` conforme a altura da câmera em `night-beach`; partículas com `py < minVisibleY` são excluídas da agregação (`FR-013`) |
| `popEnergy` | `number` | Energia transitória acumulada de micro-estalos (*Crackling*, *Time Rain*, *Crossette*) | Decai exponencialmente em `step(dt)` com passo determinístico; soma-se à energia do grupo para pulsar mar, fumaça e nuvens (`FR-007`) |
| `popR`, `popG`, `popB` | `number` | Cor ponderada dos micro-estalos recentes no grupo | Tipicamente branco-dourado quente em *Crackling*/*Time Rain* ou cor do cometa em *Crossette* |
| `popX`, `popY`, `popZ` | `number` | Centroide recente dos micro-estalos | Mantém os pulsos alinhados espacialmente à nuvem onde os estalos estão ocorrendo |

### Acumuladores de Frame por Grupo (Zero-GC, `Float32Array`)
Para cada grupo `g` e até `3` sub-lóbulos (`0..2`, total `96` acumuladores fixos):
- `sumWeight`, `sumWX`, `sumWY`, `sumWZ`, `sumWX2`, `sumWY2`, `sumWZ2`, `sumWR`, `sumWG`, `sumWB`, `maxHeight`, `minHeight`.
- Ao fim do passe em `SparkPool`:
  - `cx = sumWX / sumWeight`, `cy = sumWY / sumWeight`, `cz = sumWZ / sumWeight`
  - `varXYZ = max(0, (sumWX2 + sumWY2 + sumWZ2) / sumWeight - (cx*cx + cy*cy + cz*cz))`
  - `areaRadius = clamp(sqrt(varXYZ), 1.5 * visualScale, 42.0 * visualScale)`
  - `intensity` = função sublinear calibrada sobre `sumWeight` (evita explosão de brilho em copas de 280 estrelas mantendo excelente visibilidade quando restam apenas 15–30 estrelas caindo — garantindo `SC-001 >= 85%` de vida luminosa!).

---

## 3. `DynamicLightEntry` e `ResolvedLightSlot` (`LightManager`)

Unificação em `src/engine/systems/LightManager.ts` para até `MAX_DYNAMIC_LIGHTS = 24` slots enviados à GPU:

| Campo | Tipo | Intervalo / Unidade | Descrição |
| ----- | ---- | ------------------- | --------- |
| `x`, `y`, `z` | `number` | Unidades de mundo 3D | Posição 3D efetiva da fonte (centro do flash, posição do foguete ou centroide dinâmico da copa/sub-lóbulo) |
| `r`, `g`, `b` | `number` | Linear HDR `[0..∞)` | Cor × intensidade já modulada por envelope temporal ou energia real das partículas |
| `falloff` | `number` | `(0.0001..0.2]` | Fator de decaimento quadrático inverso (`1 / (1 + d² * falloff)`); para foguetes permanece `>= 0.05` (preservando contratos existentes) |
| `cloudGain` | `number` | `[0.0 .. 1.0]` | Multiplicador explícito de contribuição nas nuvens volumétricas (`1.0` = flash aéreo, `0.34` = copa sustentada aérea, `0.0` = morteiro / foguete / `Mine`) |
| `areaRadius` | `number` | `[0.8 .. 60.0]` | Raio efetivo da fonte luminosa de área (alarga suavemente o lobo especular no mar, o alcance na fumaça e a projeção sob a base das nuvens) |
| `hazeGain` | `number` | `[0.0 .. 1.0]` | Multiplicador da bruma costeira local na "Praia à Noite" (`0.85` flash aéreo, `1.0` partículas aéreas, `0.35` `Mine`, `0.0` foguetes distantes/submersos) |
| `priority` | `number` | `[0 .. 3]` | Prioridade de preservação durante fusão aglomerativa (`3` = flash aéreo recente, `2` = copa de partículas alta energia, `1` = sub-lóbulo secundário, `0` = foguete) |

### Regra de Fusão Aglomerativa (`mergeToCapacity`)
Quando `candidates.length > MAX_DYNAMIC_LIGHTS` (ex.: finais com 20–30 fogos simultâneos):
1. Nunca descarta abruptamente uma luz viva com energia significativa.
2. Seleciona o par compatível (`sameCloudGate`: ambos com `cloudGain > 0` ou ambos com `cloudGain === 0`) de menor custo `distSq * min(energyA, energyB)` (priorizando mesclar luzes espacialmente próximas e menos intensas).
3. Mescla em um único emissor conservando energia total:
   - `r = rA + rB`, `g = gA + gB`, `b = bA + bB` (com leve amortecimento de pico para manter equilíbrio)
   - `(x, y, z)` = média ponderada por luminância
   - `areaRadius = max(radiusA, radiusB, 0.5 * distAB + 0.5 * min(radiusA, radiusB))`
   - `cloudGain` e `hazeGain` = médias ponderadas por luminância
   - `falloff` = média harmônica ponderada suavizada pelo novo `areaRadius`.
4. Repete até `count <= MAX_DYNAMIC_LIGHTS` (máximo de ~10–25 iterações sobre ≤ 48 candidatos, `< 0.02 ms`, 100% determinístico).

---

## 4. `PlanarReflectionState` e `AdaptiveLightingTier` (`PlanarReflectionPass` + `SceneRenderer`)

Gerencia o reflexo planar HDR das partículas e o escalonamento automático (`FR-003`, `FR-008`, `FR-012`, `FR-013`):

| Campo | Tipo | Descrição |
| ----- | ---- | --------- |
| `mirrorCamera` | `THREE.PerspectiveCamera` | Câmera espelhada em `y = WATER_Y` (`-2.0`), `fov = min(mainCam.fov + 16, 116)`, sincronizada a cada frame antes do passe planar |
| `reflViewProj` | `THREE.Matrix4` | `mirrorCamera.projectionMatrix * mirrorCamera.matrixWorldInverse` enviada ao oceano e ao plano legado de água |
| `sharpTarget` | `THREE.WebGLRenderTarget` | FBO `HalfFloatType` (sem mipmaps, `LinearFilter`), pré-alocado a `0.5x` do viewport (máx `960×540`) |
| `blurTempTarget` | `THREE.WebGLRenderTarget` | FBO auxiliar `HalfFloatType` a `0.25x` do viewport (máx `480×270`) para o passo horizontal do blur |
| `blurTarget` | `THREE.WebGLRenderTarget` | FBO `HalfFloatType` a `0.25x` do viewport (máx `480×270`) com a reflexão suavizada/anisotrópica (`uReflBlurTex`) |
| `tier` | `0 \| 1 \| 2` | Nível adaptativo automático (`2` = full `1.0x` do FBO + 36 cloud steps; `1` = `0.70x` viewport do FBO + 28 cloud steps; `0` = `0.50x` viewport do FBO + 22 cloud steps) |
| `uvScale` | `THREE.Vector2` | Fator de escala de UV ativo (`[0.5..1.0]`) permitindo trocar de tier sem realocar FBO |
| `hasActiveContent` | `boolean` | `false` quando não há partículas/clarões/foguetes ativos (pula 100% do passe planar com zero custo em repouso) |

### Transições de Estado do Tier Adaptativo (`FR-012` / Q4=A)
- **Initial**: `tier = 2` (Full).
- **Downgrade** (`2 → 1` ou `1 → 0`): ocorre apenas após `>= 1.0 s` contínuo com `emaDtMs > 26 ms` (para `2 → 1`) ou `emaDtMs > 33 ms` (para `1 → 0`), reduzindo apenas a escala de viewport do FBO (`uvScale`) e `cloudSteps` — **nunca** desliga o reflexo planar nem a iluminação sustentada.
- **Upgrade** (`0 → 1` ou `1 → 2`): ocorre apenas após `>= 2.5 s` contínuo com `emaDtMs < 18 ms` (histerese anti-oscilação).
- **Deterministic Scrub / Pause**: `updateAdaptiveTier` não é avançado durante `seekShowToTime`, mantendo determinismo absoluto.
