# Pesquisa Técnica e Decisões Arquiteturais — Evolução do PyroLab (M1–M14)

**Feature**: `001-pyrolab-evolution` | **Data**: `2026-12-20` | **Spec**: [`spec.md`](./spec.md)

Este documento consolida as decisões técnicas de Fase 0 para todas as áreas com risco arquitetural, integrações de baixo nível WebGL2, acústica Web Audio e estratégia de testes. Não restam itens `NEEDS CLARIFICATION`.

---

## R1. Estratégia de Fumaça Procedural Sem Custo ALU (M2)

- **Decision:** Pré-computar uma `THREE.DataTexture` periódica `256 × 256` RGBA (`R`: FBM base freq `4`, `G`: FBM *domain-warped* freq `8`, `B`: FBM freq `16`, `A`: `255`) com `wrapS/T = RepeatWrapping`, `LinearFilter` e `generateMipmaps = false`. Substituir as 8 avaliações ALU `fbm()` por 2 leituras `texture2D`, corrigir `vWorldPos` usando `camRight/camUp` de `viewMatrix`, e aplicar `THREE.CustomBlending` (`One`, `OneMinusSrcAlpha`, `premultipliedAlpha: false`) dirigido por `aBurn = 0.85 * exp(-14.0 * u)`.
- **Rationale:** Reduz ~65% do custo de fragmento da fumaça sem sacrificar aparência filamentosa nem violar `INV-06` (`totalLight <= 0.002 -> discard`). Como as frequências base (`4, 8, 16`) dividem `256` e `hash2` faz wrap modular positivo, a textura é 100% *tileable* sem costuras.
- **Alternatives considered:**
  - *Manter `fbm()` em GLSL reduzindo para 2 oitavas:* ainda caro em *overdraw* sobre quads grandes e visualmente borrado.
  - *Textura celular Worley no canal `G`:* menos adequada a plumas filamentosas de pólvora e incompatível com o `smoothstep(0.18, 0.88, n2)` calibrado.

---

## R2. Curvas Térmicas e Preservação de `shiftTips` (M1)

- **Decision:** Adotar uma `THREE.DataTexture` `256 × 8` RGBA (`LinearFilter`, `ClampToEdgeWrapping`, `generateMipmaps = false`) com 8 linhas (`curveId = 0..7`) amostradas no centro exato do texel vertical `y = (curveId + 0.5) / 8.0`. Para a linha `4` (`peony` com `shiftTips`), manter o peso de transição no canal `A` da LUT e calcular `pyrotechnicComplement(vColor)` em GLSL (espelhando `presets.ts:getComplementary()`).
- **Rationale:** Elimina os arrays `endR/endG/endB` (`-605 KB` líquidos em RAM em 55k faíscas), desloca avaliação térmica para GPU e mantém paridade total com a troca cromática arbitrária de `peony` sob `ToneMappingEffect(AGX)` (`INV-01`).
- **Alternatives considered:**
  - *Manter `endR/endG/endB` apenas para `peony`:* desperdiça memória e atributos para um único efeito.
  - *Usar `curveId / 7.0` na coordenada V:* causaria *bleed* bilinear entre curvas adjacentes.

---

## R3. Acústica Física 3D, Pool de Vozes e Sincronização de `whistle` (M11, M12)

- **Decision:** Mover `FireworkAudioEvents` para `src/types.ts`, trocar `depthFactor` por `dist3D` euclidiano da câmera (`delay = max(0.02, ((dist3D - 45) / 343) * 0.65)`), aplicar *low-pass* exponencial de absorção atmosférica (`1400–14000 Hz`) e particionar um pool circular fixo de `16` slots (`0..7` para eventos longos `onBurst`/`onSalute`/`onLaunch`; `8..15` para micro-eventos `onCrossetteSnap`/`onCracklePop`). Atribuir `ascentStyle: 'whistle'` exclusivamente a `timerain` (`Y`) (`multibreak` usa `'thick-gold'`), adicionando `flightTimeSec?: number` em `onLaunch` para sincronizar o sweep Doppler até o ápice.
- **Rationale:** Garante percepção espacial coerente, reduz ~70% de alocações dinâmicas de nós Web Audio em rajadas de *Crackling*, impede que micro-estalos roubem slots de explosões principais e evita fadiga auditiva durante rajadas de `multibreak`.
- **Alternatives considered:**
  - *`PannerNode` HRTF 3D nativo do Web Audio:* custo de CPU maior sem ganho real para vista frontal fixa em `(0, 17, 66)`.
  - *Pool único não particionado de 16 slots:* rajadas densas de `crackling` poderiam sobrescrever o pan/LPF de booms ainda soando.
  - *Duração fixa `0.72 s` para `whistle`:* dessincronizava da detonação em cliques altos (`1.1–1.3 s`) ou curtos (`0.62 s`).

---

## R4. Arquitetura Modular Zero-GC e LOD Adaptativo (M13)

- **Decision:** Decompor `src/engine/FireworkEngine.ts` (1.904 linhas → orquestrador `≤ 280` linhas) em `pools/` (`SparkPool`, `SmokePool`, `FlashPool`), `systems/` (`RocketSystem`, `LightManager`, `AdaptiveLOD`, `PhysicsSystem`) e `bursts/` (`index`, `classic`, `structural`, `secondary`, `patterns`, `ground`, `leaves`). Substituir `spawnSpark({ ... })` por `SparkPool.spawn(...)` (19 args core escalares) + modificadores `setFlicker/setTrail/setBehavior/setFlutter/setRibbon/setPan`, e usar vetores scratch em `BurstContext` (eliminando `new THREE.Vector3` em `triggerCrossetteSplit`). `AdaptiveLOD` usa EMA (`α = 0.1`), limiar `22 ms`, piso `0.45` e resposta assimétrica (`0.25` descida / `0.04` recuperação).
- **Rationale:** Elimina alocações em loops quentes (`INV-02`), isola responsabilidades antes de adicionar `M6–M9` e `M3–M5`, e previne colapso de FPS em GPUs integradas sem oscilação brusca de emissão.
- **Alternatives considered:**
  - *Adicionar novos efeitos no monolito `FireworkEngine.ts`:* aumentaria complexidade para >2.600 linhas e ampliaria risco de regressão no `swap-remove`.
  - *Assinatura posicional de 36 argumentos em `spawn()`:* propensa a erro silencioso de ordem.

---

## R5. Curl Noise 3D Livre de Divergência e Aerodinâmica (M6, M7)

- **Decision:** Corrigir integralmente as 6 derivadas parciais do rotacional em `CurlField3D.bake()` (`cx = dPz/dy - dPy/dz`, `cy = dPx/dz - dPz/dx`, `cz = dPy/dx - dPx/dy`), normalizar magnitude média para `1.0`, usar interpolação trilinear periódica $O(1)$ com scroll temporal (`CURL_TIME_SPEED = 0.18`) sem alocação de memória e expor o array bruto (`getData(): Float32Array`) além de `createData3DTexture()` para interoperabilidade futura. Aplicar vento estratificado (`clamp(0.4 + 0.035 * y, 0.4, 2.2)`) e *flutter* anisotrópico em CPU para `falling-leaves`.
- **Rationale:** Resolve o bug matemático `D2` do relatório técnico (garantindo divergência média `< 0.05`), produz vórtices orgânicos e mantém estrelas com `flutterAmp > 0` fora do shader TF para evitar ramificação desnecessária.
- **Alternatives considered:**
  - *Avaliar 3D Simplex/Perlin noise por partícula em runtime:* muito mais lento na CPU do que 8 leituras trilineares numa grade `32³` (`384 KiB`).

---

## R6. Compactação CPU→GPU `Uint8Array` Normalizado (M14)

- **Decision:** Unir `aColor` (`Float32×3`) e `aHeat` (`Float32×1`) em `aColorHeat` (`Uint8Array(MAX_SPARKS * 4)`, `normalized = true`) no caminho CPU/fallback, preservando `aAlpha` em `Float32` (pois `brightness` pode chegar a `1.9`).
- **Rationale:** Reduz o upload de `55.000` faíscas pós-M1 de `3,74 MB/frame` (68 B) para `3,08 MB/frame` (56 B, **-17,6%**) sem perda perceptível de HDR (o boost HDR ocorre no fragment shader pós-fetch).
- **Alternatives considered:**
  - *Compactar `aAlpha` em `Uint8`:* saturaria micro-flashes de `crackling` (`brightness = 1.9 > 1.0`).

---

## R7. WebGL2 Transform Feedback *Ping-Pong* no `EffectComposer` (M3)

- **Decision:** Usar shaders `#version 300 es` com layout intercalado de **24 floats (96 B/faísca)** preservando todos os atributos (`aPosLife`, `aVelMaxLife`, `aPhysParams`, `aColorCurve`, `aRenderParams`, `aFlicker`) nas 6 saídas `transformFeedbackVaryings` em `gl.INTERLEAVED_ATTRIBS`, buffer circular `GPU_MAX_SPARKS = 200_000` (`38,4 MB` VRAM) com *wrap split* via `gl.bufferSubData(target, dstByteOffset, srcData, srcOffset, length)`. Criar `curlGlTex` (`gl.TEXTURE_3D`) e `lutGlTex` nativamente sem acessar propriedades privadas (`__webglTexture` / `__webglFramebuffer`). Integrar `GpuSparkRenderPass extends Pass` (`postprocessing@6.39.6`) entre `RenderPass` e `EffectPass(Bloom, AgX)` usando `renderer.setRenderTarget(inputBuffer)`, `needsSwap = false` e **`renderer.state.reset()`** ao final de `step()` e `render()`.
- **Rationale:** Garante paridade visual completa (incluindo `strobe`, `brocade`, `kamuro` e `streakTime` independente de FPS — `INV-03`), evita hacks em campos privados do Three.js, sincroniza o cache interno de estado WebGL2 e mantém fallback transparente para CPU+M14 quando TF falhar ou `?cpu=1` estiver ativo.
- **Alternatives considered:**
  - *Layout de 16 floats do relatório original:* perdia `streakTime`, `brightness`, `flicker`, `curveId` e atributos de física no ping-pong (`D7`).
  - *Instanced texture-based GPGPU (FBO float ping-pong):* requer *vertex texture fetch* com extensões adicionais e mais código de empacotamento que Transform Feedback em WebGL2.
  - *Usar `three/webgpu` Compute Shaders:* viola `INV-08` (compatibilidade Chrome/Firefox Linux sem flags).

---

## R8. Ribbons Contínuos e Partículas *Stateless* (M4, M5)

- **Decision:** Implementar `RibbonRenderer` (`MAX_RIBBONS = 1200`, `RIBBON_NODES = 14`, `SAMPLE_INTERVAL = 0.025 s`, `31.200` triângulos) com pré-preenchimento obrigatório dos 14 nós em `allocate()`, liberação segura via callback `onReleaseRibbon` no `SparkPool.remove()` e redução de `shedRate` a partir dos valores reais (`willow: 30→10`, `kamuro: 40→14`, `palm: 58/30→18/10`). Implementar `StatelessSparkSystem` (`MAX_STATELESS = 16_000`, `64 B/partícula`, equação fechada com `exp(-k*t)` e derivada analítica de velocidade para `INV-03`) para micro-estalos de `crackling` e `timerain`, com fallback automático ao `SparkPool`.
- **Rationale:** Elimina pontilhado em arcos rápidos, economiza `15k–25k` sub-faíscas por rajada e zera custo CPU por frame de micro-faíscas de vida curta (`0.18–0.36 s`).
- **Alternatives considered:**
  - *Aumentar `shedRate` das partículas SDF:* eleva drasticamente banda e *overdraw* sem garantir continuidade em curvas fechadas.

---

## R9. Água Noturna e *Soft Particles* Sem Feedback Loop WebGL2 (M10)

- **Decision:** Implementar `WaterMesh` (`renderOrder = -1`, `visible = false` por padrão em todo carregamento, sem `localStorage`, toggle apenas na sidebar) usando reflexo procedural/Fresnel sobre as até `10` luzes dinâmicas (`uLightPos`/`uLightColor`) e *soft intersection* analítica `smoothstep(0.0, uSoftScale, vWorldPos.y - uWaterY)` nos shaders de fumaça/faísca quando `uWaterEnabled > 0.5`.
- **Rationale:** Resolve o *feedback loop* proibido em WebGL2 (`D11`) de ler a `DepthTexture` do mesmo FBO ativo em `RenderPass`, custa `0 MB` de VRAM extra e `0` re-renders de cena, mantendo fundo `#000000` absoluto quando não há luz ativa. (`Pass.needsDepthTexture` fica reservado somente se geometria opaca 3D for adicionada no futuro.)
- **Alternatives considered:**
  - *Planar reflection com segundo `RenderPass` espelhado:* dobra draw calls e custo de pós-processamento para um efeito opcional.
  - *Ler `DepthTexture` no mesmo `RenderPass`:* gera `GL_INVALID_OPERATION` em WebGL2.

---

## R10. Estratégia de Testes Automatizados e Telemetria Discreta (RNF-08, Q3, Q4)

- **Decision:** Adicionar **Vitest** como `devDependency` (com script `"test": "vitest run"` em `package.json`, zero impacto no bundle `dist/`) cobrindo lógica pura determinística (`CurlField3D`, `AdaptiveLOD`, `SparkPool`, `buildThermalGradientLUT`, fórmulas acústicas de `M11`). Expor `EngineStats` apenas por meio de mini overlay discreto quando `?debug=1` estiver na URL (e `?cpu=1` para forçar fallback CPU+M14), mantendo zero UI permanente adicional.
- **Rationale:** Vitest reaproveita a configuração Vite 6 + TypeScript 5 estrita nativamente e permite validar invariantes matemáticos em CI/local sem introduzir binários de browser headless pesados.
- **Alternatives considered:**
  - *Playwright E2E:* alto custo de setup/manutenção em Linux para um simulador visual sem backend.
  - *Zero testes automatizados:* risco elevado de regressões silenciosas em `CurlField3D.bake()` e `SparkPool.remove()`.

---

## R11. Versão Verificada de `postprocessing`

- **Decision:** `node_modules/postprocessing/package.json` confirma **`postprocessing@6.39.6`** (`three@0.175.x` compatível com `peerDependencies: ">= 0.168.0 < 0.188.0"`). `Pass.render(renderer, inputBuffer, outputBuffer, deltaTime?, stencilTest?)` está confirmado em `node_modules/postprocessing/build/types/index.d.ts:2940`.
- **Rationale:** Verificação direta elimina incerteza sobre assinatura de `GpuSparkRenderPass` e propriedade `needsSwap`.
