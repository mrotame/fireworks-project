# Research: Correção Definitiva de Artefatos de Iluminação e Sombras nas Nuvens

**Feature**: `018-fix-cloud-lighting-seams` | **Date**: 2026-12-25

## 1. Diagnóstico Confirmado (Causa Raiz dos 4 Sintomas)

A investigação combinada das capturas de tela (análise de perfis RGB, curvatura subpixel dos arcos e regiões de aberturas entre nuvens) com o código-fonte em `src/engine/scenarios/beachShaders.ts`, `src/engine/systems/LightManager.ts` e `src/engine/systems/ParticleLightAggregator.ts` isolou quatro mecanismos acoplados:

1. **Roubo de slot por pixel (`MAX_LOCAL_FW = 8` + culling `dot(rayDiff, rayDiff) > maxRange²`) em `BEACH_SKY_FRAGMENT_SHADER`:**
   - O shader executa por pixel um loop de até `24` luzes (`uLightCount`), projeta cada luz para o teto de nuvens (`BASE = 2200 m`), aplica o teste binário `if (dot(rayDiff, rayDiff) > maxRange * maxRange) continue;` e empacota as luzes sobreviventes em um array local fixo de **8 slots** (`fwPosInvR2[8]`, `fwCol[8]`).
   - Apenas **3–4 fogos simultâneos** (especialmente bicolores/multicoloridos com 2–3 sub-lobos em `ParticleLightAggregator` + flash transitório em `LightManager`) geram **> 8 luzes aéreas** cujas projeções no plano `BASE = 2200 m` se ampliam `30×–100×` e ultrapassam o limiar de fusão `d2m < 176400.0` (`420 m`).
   - Assim que há `> 8` luzes aéreas, cruzar a fronteira `maxRange = 4.2 * rEff` de uma luz distante `A` (cuja contribuição real naquela borda é `0.0`) faz `A` ocupar um dos 8 slots e **expulsar** uma luz brilhante local `B` para o fallback `fwCol[nearestSlot] += effCol * exp(-nearestD2 / (2 * sigma2))` (commit `09b70d3`).
   - Isso cria um **corte seco de 1 pixel** em forma de arco curvo (faixas paralelas quando duas bordas se sobrepõem; blocos/quadrados quando 3–4 bordas se cruzam), com salto instantâneo de energia, teleporte de posição/atenuação e salto súbito do vetor `fwDir` de auto-sombreamento volumétrico.
2. **Inversão brusca do auto-sombreamento multi-fonte (`fwDir`) quando luzes opostas se equilibram:**
   - Em `BEACH_SKY_FRAGMENT_SHADER`, `fwDir = fwDirAccum / max(length(fwDirAccum), 1e-4)` normaliza a soma vetorial ponderada por luminância para um vetor unitário de peso sempre 100%, mesmo quando `length(fwDirAccum) ≈ 0` (fogos de brilho semelhante em lados opostos da mesma nuvem). Uma pequena variação de intensidade inverte `fwDir` em `180°`, fazendo o auto-sombreamento (`odFw`) e a função de fase (`fwPhase`) pularem bruscamente.
3. **Piscadas temporais em `LightManager.mergeToCapacity` acima de 24 fontes:**
   - Em `src/engine/systems/LightManager.ts`, ao fundir uma luz `b` muito fraca (`wB → 0`) em uma luz brilhante `a` distante `distAB`, `areaRadius` usa `Math.max(maxRad, 0.5 * distAB + 0.5 * minRad)` e `spreadSoften` usa `1 / (1 + distAB * 0.012)` — ambos **independentes do peso `wB`**. Quando a contagem cruza `24 ↔ 25` por causa de uma fonte residual morrendo, `a.areaRadius` e `a.falloff` saltam em degrau.
   - Além disso, `MAX_CANDIDATE_LIGHTS = 128` pode ser saturado em finais extremos com `64` transientes + `32×3` sub-lobos (`160`), descartando candidatos tardios sem aviso.
4. **Fusão binária por limiar fixo (`d2m < 176400.0`) no shader:**
   - Quando sub-lobos de um mesmo fogo se afastam além de `420 m` projetados nas nuvens, o desacoplamento binário altera subitamente posição e atenuação.

---

## 2. Decisões Técnicas

### Decisão 1 — Projeção única na CPU (`CloudLightProjector`) + Uniforms uniformes de até 24 luzes de nuvem + Bitmask per-pixel sem teto de 8 slots

- **Decision**:
  - Criar `src/engine/systems/CloudLightProjector.ts` (módulo puro TypeScript, zero-GC, determinístico) que, 1× por frame em `SceneRenderer.render()` (quando `night-beach` estiver ativo), projeta todas as `uLightCount` (`<= MAX_DYNAMIC_LIGHTS = 24`) luzes ativas para o plano do teto de nuvens (`pEff`, `invR2`, `effCol`), aplicando exatamente os mesmos gates físicos (`cloudGain`, `falloffGate`, `altitude`, `horizVis`, `farCloudFade`).
  - Enviar esse conjunto **espacialmente uniforme** ao `BEACH_SKY_FRAGMENT_SHADER` via uniforms dedicados (`uCloudLightPosInvR2[24]`, `uCloudLightColor[24]`, `uCloudLightCount`).
  - No `BEACH_SKY_FRAGMENT_SHADER`, substituir completamente o array local `fwPosInvR2[8]`/`fwCol[8]` e o loop `24×8` por um **bitmask `uint activeMask` de 32 bits** (1 bit por luz para todas as até 24 luzes) + `int maxActiveIdx`:
    - Antes do raymarch, cada luz `fi < uCloudLightCount` testa `dot(rayDiff, rayDiff) * invR2 < 17.64`; se verdadeiro, liga `1u << uint(fi)`.
    - **Não existe teto de 8 slots**, portanto nenhuma luz jamais expulsa outra. Na fronteira `normD2 == 17.64`, `farWin = 1.0 - smoothstep(9.0, 17.64, normD2) === 0.0`, garantindo continuidade matemática **C¹ exata** em todos os pixels do hemisfério 360°.
    - Não existe fusão binária por `420 m`: sub-lobos próximos somam suas contribuições suavemente em suas posições exatas, preservando separação espacial de cores mesmo em finais com 20+ fogos (`FR-011`, `SC-006`).
- **Rationale**:
  - Elimina **por construção** a própria possibilidade de roubo de slot, faixas, quadrados e bordas duras — matematicamente impossível gerar descontinuidade espacial.
  - **Mais rápido na GPU** do que o shader anterior: elimina `24×` projeções (`length`/`normalize`/`sqrt`/`exp`) e `24×8 = 192` iterações por pixel (inclusive em pixels sem nuvens!), remove 56 registradores float locais (`vec4[8]` + `vec3[8]`) eliminando *register spilling*, e pula o bloco inteiro no raymarch quando `activeMask == 0u`.
  - Mantém total compatibilidade WebGL2 / GLSL ES 3.00 (`highp uint` garantido ≥ 32 bits; uniforms totais ~135 `vec4`, bem abaixo do piso WebGL2 de 224 `MAX_FRAGMENT_UNIFORM_VECTORS`).
  - Funciona automaticamente com a Câmera 3D livre inclusive com o show pausado porque roda em `SceneRenderer.render()` lendo `camera.position`.
- **Alternatives considered**:
  - *Apenas reduzir na CPU para 8 slots fixos (sem bitmask de 24)*: eliminaria bordas espaciais, mas fundiria fogos coloridos distintos em finais com 15–25 fogos (pior separação de cores que 24 slots independentes e maior risco de saltos temporais ao fundir pares nas nuvens). Rejeitada porque 24 slots com bitmask de 1 `uint` é mais fiel **e** mais simples.
  - *Aumentar `MAX_LOCAL_FW` de 8 para 24 mantendo array local no shader*: estouraria registradores locais da GPU (`24 × 7 = 168` floats por thread → spill grave para memória local e queda severa de FPS) além de desperdiçar projeções repetidas por pixel. Rejeitada.
  - *Remover totalmente o culling por ray-segment e avaliar todas as 24 luzes em todo passo de nuvem*: custo desnecessário em cenas com 15–24 luzes onde cada raio só intercepta 3–6 luzes; o bitmask `uint` recupera 100% da economia de culling com **zero** risco de eviction.

### Decisão 2 — Coerência direcional suave (`dirCoherence`) para auto-sombreamento multi-fonte (`FR-004`, Q2=A)

- **Decision**:
  - No raymarch de nuvens do `BEACH_SKY_FRAGMENT_SHADER`, calcular a coerência direcional da luz incidente no voxel `p`:
    ```glsl
    float dirMag = length(fwDirAccum);
    float dirCoherence = clamp(dirMag / max(fwWeightSum, 1e-4), 0.0, 1.0);
    float dirFactor = smoothstep(0.08, 0.72, dirCoherence);
    ```
  - Quando `dirFactor > 0.005`, executar o light-march volumétrico de 4 passos ao longo de `fwDir = fwDirAccum / max(dirMag, 1e-4)` para obter `fwShadowDir` e `fwPhaseDir`.
  - Interpolar suavemente entre um preenchimento isotrópico calibrado (`fwShadowIso = mix(0.68, 0.42, clamp(d * 3.0, 0.0, 1.0))` e fase isotrópica `1.0`) e o relevo direcional (`fwShadowDir`, `fwPhaseDir`) usando `dirFactor`.
- **Rationale**:
  - Para 1 fogo isolado (ou fogos do mesmo lado), `dirCoherence ≈ 1.0 → dirFactor = 1.0`: **0% de perda de relevo** comparado ao visual atual.
  - Quando fogos opostos se equilibram (`dirCoherence → 0`), `dirFactor` zera **antes** de `dirMag` chegar perto da singularidade `0`, eliminando 100% das inversões bruscas de 180° na direção das sombras e economizando inclusive o light-march de 4 passos quando a luz é totalmente omnidirecional.
- **Alternatives considered**:
  - *Light-march individual por cada uma das 24 luzes*: multiplicaria por até 24× as leituras de textura 3D no raymarch (inviável para 60 FPS). Rejeitada.
  - *Remover totalmente o auto-sombreamento dos fogos*: perderia o relevo tridimensional característico das nuvens sob explosões isoladas (violaria `FR-004` / Q2=A). Rejeitada.

### Decisão 3 — Endurecimento temporal de `LightManager.mergeToCapacity` (variância ponderada por luminância + capacidade 192 candidatos, Q1=B)

- **Decision**:
  - Em `src/engine/systems/LightManager.ts`:
    1. Aumentar `MAX_CANDIDATE_LIGHTS` de `128` para `192` para acomodar `64` transientes + `32×3` sub-lobos + foguetes sem descarte silencioso em finais extremos.
    2. Substituir o cálculo em degrau de `areaRadius` e `spreadSoften` na fusão aglomerativa por fórmulas **continuamente ponderadas pela luminância relativa** (`wA`, `wB`):
       - Teorema dos eixos paralelos (segundo momento ponderado):
         `mergedRadius = sqrt(wA * rA² + wB * rB² + wA * wB * distAB²)` (respeitando clamp `[0.8, 60.0]` e piso `min(rA, rB)`).
       - Suavização de falloff ponderada por equilíbrio de par (`pairBalance = 2 * sqrt(wA * wB)` ∈ `[0, 1]`):
         `spreadSoften = a.cloudGain > 0.0005 ? 1.0 / (1.0 + distAB * 0.012 * pairBalance) : 1.0`.
    3. Garantir desempate determinístico na busca de pares e preservação integral das garantias de `sameCloudGate` e conservação de energia.
- **Rationale**:
  - Quando uma luz morrendo (`wB → 0`) provoca a fusão de `25 → 24` slots, `wA * wB * distAB² → 0` e `pairBalance → 0`, garantindo **transição C⁰/C¹ suave** sem nenhum pulo repentino de `areaRadius` ou `falloff` em nuvens, fumaça ou oceano.
  - Quando duas luzes iguais (`wA = wB = 0.5`) se fundem, `pairBalance = 1.0` e `sqrt(r² + 0.25 * distAB²)` expande o raio de área exatamente como esperado fisicamente (mantendo 100% compatibilidade com os testes de regressão da feature 011).
- **Alternatives considered**:
  - *Filtro temporal exponencial (EMA) entre frames em `LightManager`*: quebraria o determinismo bit-exato exigido por `FR-009` / `SC-004` ao fazer scrubbing para frente e para trás no Planejador. Rejeitada.

### Decisão 4 — Preservação de integridade sob adaptação de desempenho (`FR-011`, Q3=A)

- **Decision**:
  - Manter intacto o `AdaptiveLightingController` em `PlanarReflectionPass.ts` (ajusta apenas `uvScale` do reflexo planar e `cloudSteps` de `36 → 28 → 22`).
  - `CloudLightProjector` e `BEACH_SKY_FRAGMENT_SHADER` **nunca** reduzem `MAX_CLOUD_LIGHTS` nem fundem antecipadamente luzes em tiers 1 ou 0.
- **Rationale**:
  - Garante comportamento visual idêntico de iluminação/cores nas nuvens entre tiers 2, 1 e 0, sem transições abruptas ao mudar de tier. Como a mudança já **reduz** o custo de GPU do shader do céu, o orçamento de performance melhora em vez de piorar.
