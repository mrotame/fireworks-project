# Especificação Técnica Mestre — Evolução do PyroLab (M1–M14)

**Feature Directory**: `specs/001-pyrolab-evolution/`  
**Criado**: `2026-12-20`  
**Status**: Especificação Completa (Pronta para `/speckit-plan` — nenhum código-fonte alterado)  
**Fontes Obrigatórias**: `01-relatorio_aprimoramento_fogos.md` (Seções 1–12, na raiz do repositório) e código-fonte atual em `src/`, `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html` e `AGENTS.md`.

> [!IMPORTANT]
> **Nota de caminho e divergência documental:** o enunciado referencia `specs/01-relatorio_aprimoramento_fogos.md`, porém o arquivo existe fisicamente na raiz do repositório em [`01-relatorio_aprimoramento_fogos.md`](../../01-relatorio_aprimoramento_fogos.md). O diretório `specs/` não existia antes desta execução. Todas as referências e discrepâncias encontradas entre o relatório e o código-fonte real estão consolidadas na Seção 2.1 e detalhadas nos documentos de cada fase.

---

## Índice dos Documentos da Especificação

| Documento | Conteúdo | Melhorias Cobertas |
| :--- | :--- | :--- |
| [`spec.md`](./spec.md) | Índice mestre, arquitetura atual vs. alvo, divergências auditadas, tabela mestre M1–M14, grafo de dependências, matriz de impactos, requisitos funcionais/não funcionais e checklist global | Visão completa (M1–M14) |
| [`00-invariantes-e-contratos.md`](./00-invariantes-e-contratos.md) | 9 invariantes críticos a preservar, contratos compartilhados em `src/types.ts`, interfaces de pools/sistemas/geradores, convenções de memória, regras zero-GC e gestão de recursos WebGL2 | Transversal (M1–M14) |
| [`01-fase-1-shaders-e-audio.md`](./01-fase-1-shaders-e-audio.md) | Shaders de fumaça otimizados com textura tileable + *Controlled Additive Blending*, LUT 2D térmica/química, acústica 3D real com pool de vozes e sintetizadores *Whistle* / *Salute* | **M2, M1, M11, M12** |
| [`02-fase-2-arquitetura-fisica-e-efeitos.md`](./02-fase-2-arquitetura-fisica-e-efeitos.md) | Modularização de `FireworkEngine.ts` + LOD adaptativo, *Curl Noise 3D*, vento estratificado + *Flutter* (*Falling Leaves*), *Pattern Shells* 3D, *Multi-Break*, *Time Rain*, *Mine* e atualização da `Sidebar.ts` | **M13, M6, M7, M8, M9** |
| [`03-fase-3-gpu-ribbons-e-cenario.md`](./03-fase-3-gpu-ribbons-e-cenario.md) | Simulação em GPU via WebGL2 Transform Feedback, *Ribbon Trails*, partículas *Stateless* analíticas, plano de água noturno + *Soft Particles* e compactação de buffers CPU→GPU | **M3, M4, M5, M10, M14** |
| [`checklists/requirements.md`](./checklists/requirements.md) | Checklist de validação da especificação gerado pelo fluxo Spec Kit | Auditoria da Spec |

---

## Clarifications

### Session 2026-12-20

- Q: Quais melhorias da spec devem compor o escopo obrigatório deste ciclo (`001-pyrolab-evolution`)? → A: Todas as 14 melhorias (`M1–M14`) em ordem sequencial (`Fase 1 → Fase 2 → Fase 3`), com gate obrigatório de build + validação visual/sonora ao final de cada fase.
- Q: Quais presets devem usar o som de subida `whistle` (`M12`) e sua duração deve acompanhar o `flightTime` do foguete? → A: Apenas `timerain` (`Y`) usa `ascentStyle: 'whistle'` (`multibreak` usa `'thick-gold'`); `onLaunch` recebe `flightTimeSec?` opcional para sincronizar a varredura e queda Doppler exatamente até o ápice.
- Q: Qual estratégia de testes automatizados deve complementar o `npm run build` e a validação manual nos navegadores? → A: Adicionar **Vitest** para testes unitários de lógica pura (`CurlField3D`, `AdaptiveLOD`, `SparkPool`, LUT térmica e fórmulas acústicas), mantendo `npm run build` e verificação manual visual/sonora no Chrome e Firefox.
- Q: Como expor telemetria de runtime (`EngineStats`: FPS, LOD, modo `cpu`/`gpu-tf`) e o override de fallback GPU Transform Feedback? → A: Zero UI permanente — exibir um mini overlay discreto apenas com `?debug=1` e manter `?cpu=1` para forçar o fallback CPU+M14 durante testes e profiling.
- Q: Qual deve ser o estado inicial, persistência e forma de ativação da camada opcional de água/horizonte (`M10`)? → A: Sempre desligada (`false`) por padrão em cada carregamento (sem persistência em `localStorage`), ativável apenas pelo botão toggle na sidebar (sem novo atalho de teclado).

---

## 1. Visão Geral: Arquitetura Atual vs. Arquitetura Alvo

### 1.1 Arquitetura Atual (Baseline Auditado)

O **PyroLab** (`fireworks-simulator-mvp` v`0.1.0`) é um simulador 3D interativo de fogos de artifício em navegador, **100% procedural (zero ativos externos)**, construído com Vite 6, TypeScript 5 (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `noFallthroughCasesInSwitch: true`), Three.js `^0.175.0` (WebGL2) e `postprocessing` `^6.39.0`.

- **Entrada e loop (`src/main.ts`, 112 linhas):** instancia `FireworkAudio`, `SceneRenderer`, `FireworkEngine` e `Sidebar`. Executa `requestAnimationFrame` com `dt = Math.min((now - lastFrameTime) * 0.001, 0.05)`. Disparo por clique e rajada ao segurar (`setInterval` de `240 ms` com dispersão `±28 px` × `±22 px`).
- **Renderização (`src/engine/SceneRenderer.ts`, 486 linhas):** `WebGLRenderer` com `depth: false`, `stencil: false`, `antialias: false`, `alpha: false`, `toneMapping: THREE.NoToneMapping`, `outputColorSpace: THREE.SRGBColorSpace`. Câmera `PerspectiveCamera(48, aspect, 0.5, 400)` em `(0, 17, 66)` olhando para `(0, 22, 0)`. Pipeline `EffectComposer` (`HalfFloatType`, `multisampling: 0`) com `RenderPass` → `EffectPass(BloomEffect(mipmapBlur, ADD, luminanceThreshold: 0.78, luminanceSmoothing: 0.24, intensity: 0.88, radius: 0.68, levels: 6), ToneMappingEffect(AGX))`.
- **Três camadas instanciadas:**
  - `renderOrder = 0`: `smokeMesh` (`MAX_SMOKE = 480`, `NormalBlending`, `fbm` de 4 oitavas × 2 = 8 passagens por fragmento, até `MAX_DYNAMIC_LIGHTS = 10` luzes).
  - `renderOrder = 1`: `flashMesh` (`MAX_FLASHES = 36`, `AdditiveBlending`).
  - `renderOrder = 2`: `sparkMesh` (`MAX_SPARKS = 55000`, `AdditiveBlending`, cápsula SDF esticada por `streakTime`).
- **Motor físico (`src/engine/FireworkEngine.ts`, 1.904 linhas):** monolito contendo pools flat SoA (`Float32Array` / `Uint8Array`), foguetes analíticos, luzes dinâmicas, loop de física CPU com turbulência senoidal e 10 geradores de explosão (`peony`, `chrysanthemum`, `willow`, `brocade`, `palm`, `crossette`, `pistil`, `strobe`, `crackling`, `kamuro`). Upload por frame no teto: **15 floats = 60 bytes/faísca = 3.300.000 bytes (3,147 MiB)** para `55.000` faíscas.
- **Áudio (`src/audio/FireworkAudio.ts`, 422 linhas):** grafo Web Audio (`dryBus` + `ConvolverNode` de `2.2 s` → `DynamicsCompressorNode` → `masterGain` `0.85` → `destination`). Buffers de ruído branco (`2.2 s`) e rosa (`3.0 s`) pré-gerados no `unlock()`. Eventos acoplados à interface `FireworkAudioEvents` (atualmente declarada dentro de `FireworkEngine.ts`). Aloca novos `GainNode` e `StereoPannerNode` por evento via `makePanner()`.
- **UI (`src/ui/Sidebar.ts`, 241 linhas):** 10 presets com SVGs inline (`FIREWORK_ICONS: Record<FireworkTypeId, string>`), 9 paletas químicas, atalhos `1–0`, `M` (mudo) e `Tab` (recolher sidebar).

### 1.2 Arquitetura Alvo (Pós-Fases 1, 2 e 3)

A evolução preserva integralmente a ausência de ativos externos, o pipeline HDR+AgX e a compatibilidade WebGL2, mas transforma o simulador em uma arquitetura modular de alto desempenho:

```mermaid
flowchart LR
  UI["Sidebar.ts (17 presets + toggle água)"] --> Main["main.ts (RAF loop)"]
  Main --> Engine["FireworkEngine.ts (Orquestrador)"]
  Engine --> Rocket["systems/RocketSystem.ts"]
  Engine --> Lights["systems/LightManager.ts"]
  Engine --> LOD["systems/AdaptiveLOD.ts"]
  Engine --> Physics["systems/PhysicsSystem.ts"]
  Physics --> Curl["CurlField3D.ts (32³)"]
  Engine --> Bursts["bursts/* (17 geradores)"]
  Engine --> Pools["pools/* (Spark, Smoke, Flash)"]
  Engine --> Audio["FireworkAudio.ts (3D + Pool 16)"]
  Engine --> SR["SceneRenderer.ts (HDR + AgX)"]
  SR --> Smoke["SmokeMesh (M2: Tileable + aBurn)"]
  SR --> Flash["FlashMesh (Clarões)"]
  SR --> Water["WaterMesh (M10 opcional)"]
  SR --> GPU["GpuSparkSystem (M3: TF 200k)"]
  SR --> Rib["RibbonRenderer (M4: 1200×14)"]
  SR --> Stat["StatelessSparkMesh (M5: 16k)"]
  Pools -.fallback CPU + M14 Uint8.-> SR
```

### 1.3 Mapeamento Completo: Repositório Atual vs. Novos Módulos Propostos

| Caminho Relativo | Status | Responsabilidade Atual / Alvo | Melhorias |
| :--- | :---: | :--- | :--- |
| `index.html` | Modificar | Atualizar hint de atalhos (`1–0, Q–U`) e incluir container opcional do toggle de água/horizonte | M7, M8, M9, M10 |
| `src/style.css` | Modificar | Estilo do toggle discreto "Reflexo / Horizonte" e acomodação responsiva da lista com 17 presets | M7, M8, M9, M10 |
| `src/main.ts` | Modificar | Conectar toggle de água (`onToggleWater`), eventual `sceneRenderer.dispose()` em `beforeunload`, flag `?cpu=1` (fallback CPU+M14) e mini overlay de `EngineStats` exibido somente com `?debug=1` | M3, M10, M13 |
| `src/types.ts` | Modificar | Fonte única de verdade: `AscentStyle`, `FireworkTypeId` (10→17), `FireworkAudioEvents`, `LODState`, `EngineStats`, `ThermalCurveId` | M1, M7, M8, M9, M11, M12, M13 |
| `src/ui/Sidebar.ts` | Modificar | 7 novos SVGs inline (`falling-leaves`, `ring`, `heart`, `saturn`, `multibreak`, `timerain`, `mine`), atalhos `Q–U` e toggle "Reflexo / Horizonte" | M7, M8, M9, M10 |
| `src/audio/FireworkAudio.ts` | Modificar | Propagação por `dist3D` (`343 m/s`), LPF atmosférico, pool circular de 16 slots estéreo, sintetizadores *Whistle* e *Salute* | M11, M12 |
| `src/engine/presets.ts` | Modificar | 7 novos presets, `buildThermalGradientLUT()` (`256 × 8` RGBA), exportação de helpers `rand`, `pick`, `pickVivid` (extraídos de `FireworkEngine.ts`) | M1, M7, M8, M9, M12, M13 |
| `src/engine/shaders.ts` | Modificar | `SMOKE_*` (tileable + `camRight/camUp` + `aBurn`), `SPARK_*` (`uGradientLUT` + `aLifeCurve` + suporte compactado), novos `RIBBON_*`, `STATELESS_SPARK_*`, `WATER_*` e `SPARK_TF_VS` | M1, M2, M3, M4, M5, M10, M14 |
| `src/engine/SceneRenderer.ts` | Modificar | `createSmokeNoiseTexture()`, `uGradientLUT`, `CustomBlending` da fumaça, `aLifeCurve`, fallback `Uint8Array` (M14), integração de `GpuSparkRenderPass`, `RibbonRenderer`, `StatelessSparkMesh`, `WaterMesh` (fade analítico, zero `DepthTexture`) | M1, M2, M3, M4, M5, M10, M14 |
| `src/engine/FireworkEngine.ts` | Refatorar | Reduzido de 1.904 linhas para orquestrador enxuto (`≤ 280` linhas) delegando a `pools/`, `systems/` e `bursts/` | M1–M14 |
| `src/engine/CurlField3D.ts` | **Criar** | Campo vetorial $32^3$ livre de divergência ($\nabla \times \vec{\psi}$) com amostragem trilinear zero-GC e exportação `THREE.Data3DTexture` | M6, M3 |
| `src/engine/GpuSparkSystem.ts` | **Criar** | WebGL2 Transform Feedback *ping-pong* (VAOs/VBOs, `ringCursor`, `200.000` faíscas) + `GpuSparkRenderPass` com `renderer.state.reset()` | M3 |
| `src/engine/RibbonRenderer.ts` | **Criar** | Renderizador de *triangle strips* orientados à câmera (`1.200` fitas × `14` nós, `SAMPLE_INTERVAL = 0.025 s`) | M4 |
| `src/engine/pools/SparkPool.ts` | **Criar** | Pool flat SoA de faíscas/estrelas-mãe com `swap-remove O(1)`, `spawn(...)` escalar zero-GC e suporte a `curveId` / `flutter` / `popsRemaining` | M13, M1, M3, M7, M9 |
| `src/engine/pools/SmokePool.ts` | **Criar** | Pool flat SoA de fumaça com cálculo de `aBurn` | M13, M2 |
| `src/engine/pools/FlashPool.ts` | **Criar** | Pool flat SoA de clarões de detonação | M13 |
| `src/engine/systems/RocketSystem.ts` | **Criar** | Subida balística exata, wobble, rastro sub-stepped, estilo `whistle` e detecção de ápice | M13, M12 |
| `src/engine/systems/LightManager.ts` | **Criar** | Gerenciamento e ordenação das até `MAX_DYNAMIC_LIGHTS = 10` luzes dinâmicas | M13 |
| `src/engine/systems/AdaptiveLOD.ts` | **Criar** | Controlador EMA de `dt` (`α = 0.1`, limiar `22 ms`, piso `0.45`) | M13 |
| `src/engine/systems/PhysicsSystem.ts` | **Criar** | Arrasto quadrático implícito, amostragem `CurlField3D`, vento estratificado por `y` e *flutter* anisotrópico | M13, M6, M7 |
| `src/engine/bursts/index.ts` | **Criar** | `BurstContext`, `BurstParams` e tabela de despacho `Record<FireworkTypeId, BurstGenerator>` | M13, M7, M8, M9 |
| `src/engine/bursts/classic.ts` | **Criar** | Geradores `peony`, `chrysanthemum`, `willow`, `brocade`, `kamuro` | M13, M1, M4 |
| `src/engine/bursts/structural.ts` | **Criar** | Geradores `palm`, `pistil`, `strobe` | M13, M1, M4 |
| `src/engine/bursts/secondary.ts` | **Criar** | Geradores e gatilhos `crossette`, `crackling`, `multibreak`, `timerain` | M13, M5, M9, M12 |
| `src/engine/bursts/patterns.ts` | **Criar** | Geradores paramétricos 3D `ring`, `heart`, `saturn` com `tiltMaxRad` | M8 |
| `src/engine/bursts/ground.ts` | **Criar** | Gerador de solo `mine` (cone $\theta_{\max} = 0.38\text{ rad}$, sem foguete) | M9 |
| `src/engine/bursts/leaves.ts` | **Criar** | Gerador `falling-leaves` com *flutter* anisotrópico | M7 |

---

## 2. Validação Cruzada e Divergências Auditadas (Relatório vs. Código-Fonte)

A confrontação integral de `01-relatorio_aprimoramento_fogos.md` (Seções 1–12) com todos os arquivos em `src/` identificou os conflitos, bugs nos trechos do relatório e lacunas abaixo. Todas as decisões desta especificação resolvem esses pontos explicitamente:

| # | Origem | Conflito / Bug / Lacuna Identificada | Solução Determinística Adotada na Spec |
| :-: | :--- | :--- | :--- |
| **D1** | Enunciado vs. repo | Enunciado cita `specs/01-relatorio_aprimoramento_fogos.md`, mas o arquivo está em `/01-relatorio_aprimoramento_fogos.md` | Documentado em `spec.md`; nenhum arquivo original foi movido ou alterado. |
| **D2** | Relatório §7.3 (`M6`) | **Bug matemático em `CurlField3D.bake()`:** `cx` subtrai `(py1 - py0)` ($\partial\psi_y/\partial y$) em vez de $\partial\psi_y/\partial z$; `cz` subtrai `(px1z - px0z)` ($\partial\psi_x/\partial z$) em vez de $\partial\psi_x/\partial y$. Viola $\nabla \cdot \vec{v} = 0$. Além disso, `sample()` usa vizinho mais próximo (`Math.floor`) embora §5.3 prometa interpolação trilinear e ignora `CURL_TIME_SPEED = 0.18`. | `02-fase-2-arquitetura-fisica-e-efeitos.md` corrige as derivadas parciais do rotacional, implementa interpolação trilinear periódica $O(1)$ e scroll temporal com `uTime * CURL_TIME_SPEED`. |
| **D3** | Relatório §6.4 (`M4`) vs. `FireworkEngine.ts` | Relatório diz reduzir `shedRate` de `Willow` de `28 → 10` e `Palm` de `45 → 15`. No código real: `Willow` é **`30`** (linha 751); `Palm` tem líder **`58`** e 5 seguidores **`30`** (linha 892, média `34,67`). `Kamuro` (`40`, linha 1350) confere. | `03-fase-3-gpu-ribbons-e-cenario.md` usa os valores reais (`30`, `58/30`, `40`) como baseline "antes" e calibra `Willow → 10`, `Kamuro → 14`, `Palm líder → 18 / seguidor → 10`. |
| **D4** | Relatório §2.2 vs. `SceneRenderer.ts` | Relatório cita `~3,08 MB/frame` para 55k faíscas × 15 floats (60 bytes). Cálculo exato: $55.000 \times 60 = 3.300.000\text{ bytes} = 3,30\text{ MB}$ (`3,147 MiB`). | Corrigido na matriz de impactos e em `03-fase-3` (M14), incluindo impacto intermediário de `aLifeCurve` (+8 bytes/faísca = 68 bytes antes de M14; 56 bytes após M14). |
| **D5** | Relatório §6.1 (`M1`) vs. `FireworkEngine.ts` | Remover `endR/endG/endB` quebra a troca cromática arbitrária de `burstPeony` (`shiftTips`: ex. vermelho → esmeralda) se a LUT `256 × 8` armazenar apenas uma linha genérica `4` ("Transição Química Complementar"). | `01-fase-1` define exatamente as 8 linhas (`0..7`) da LUT e preserva o `shiftTips` de `peony` usando deslocamento de matiz complementar no shader para a curva `4` (sem reintroduzir `endR/endG/endB`). |
| **D6** | Relatório §6.2 vs. §7.1 (`M2`) | Texto de §6.2 diz canal `G` = "ruído celular/billow invertido", enquanto código §7.1 grava FBM periódico *domain-warped* (`fbmPeriodic(u + n1 * 0.15, v - n1 * 0.12, 8)`). | Padronizado no FBM *domain-warped* (mais adequado a fumaça filamentosa e compatível com `smoothstep(0.18, 0.88, n2)`). |
| **D7** | Relatório §6.3 vs. §7.5 (`M3`) | O shader TF de §7.5 não declara saídas `out` para `aPhysParams` nem `aColorPack` (necessárias em *ping-pong* `INTERLEAVED_ATTRIBS`), não especifica o empacotamento de `sizeHeatPack` (perde `streakTime`, `brightness`, `flicker`, `curveId`) e usa `vec3 uWind` estático em vez de Curl/vento estratificado. | `03-fase-3` especifica layout unificado de **24 floats (96 bytes/faísca)** sem perda de precisão (cobrindo `flicker` na GPU), todas as saídas `out` + `transformFeedbackVaryings`, `gl.texImage3D` nativo, *wrap split* no `bufferSubData`, shaders `#version 300 es` completos e `GpuSparkRenderPass` usando `renderer.setRenderTarget(inputBuffer)`. |
| **D8** | Relatório §10 vs. §5/§6 | **M7** e **M14** foram omitidas da Matriz de Prioridades (§10) e **M5/M14** omitidas do Roadmap (§11). | Todas as 14 melhorias estão presentes na Tabela Mestre (Seção 3), Grafo (Seção 4), Matriz de Impactos (Seção 5) e documentos das fases. |
| **D9** | Relatório §6.8 (`M7–M9`) | Todas as teclas `1–0` já estão ocupadas; o relatório não define atalhos para os 7 novos efeitos (`falling-leaves`, `ring`, `heart`, `saturn`, `multibreak`, `timerain`, `mine`). | Definidos atalhos `Q, W, E, R, T, Y, U` sem conflito com `1–0`, `M` e `Tab`. |
| **D10** | Relatório §6.10 (`M11–M12`) | Relatório não especifica: (a) como evitar mutação de `pan`/`lp` em slots ainda tocando no pool de 16 vozes; (b) se `salute` é um novo `FireworkTypeId` ou método de áudio. | `01-fase-1` define pool round-robin de 16 slots com *re-gate* seguro para sons curtos vs. canais dedicados para booms, e define `onSalute(pan, dist3D, weight)` acionado por `multibreak`/`mine` sem alterar a contagem de 17 presets (extensão opcional documentada). |
| **D11** | Relatório §6.9 (`M10`) | Ativar apenas `depth: true` no `WebGLRenderer` não resolve Soft Particles em `EffectComposer` (`postprocessing` v6 já cria `depthBuffer: true`, e ler a `DepthTexture` do mesmo FBO onde se desenha causa **feedback loop WebGL2 proibido**). | `03-fase-3` adota atenuação analítica de interseção com o plano da água (`smoothstep(0.0, uSoftScale, vWorldPos.y - uWaterY)`) sem feedback loop nem custo de `DepthTexture`; `Pass.needsDepthTexture` fica documentado apenas para eventual geometria opaca 3D futura. |
| **D12** | Invariante zero-GC vs. código real | `triggerCrossetteSplit` (`FireworkEngine.ts:1003–1004`) aloca `new THREE.Vector3` (linhas 1003–1004) e `.clone()`, e chamadas `spawnSpark({ ... })` (`FireworkEngine.ts:1582`) criam literais de objeto por partícula nos loops quentes. | Documentado em `00-invariantes-e-contratos.md` como dívida técnica pré-existente a ser eliminada na refatoração **M13** (API `spawn` + `setTrail/setFlicker/setBehavior/setFlutter/setRibbon` + scratch vectors). |

---

## 3. Tabela Mestre das 14 Melhorias (M1–M14)

| ID | Nome | Classificação | Prioridade | Fase | Documento |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **M1** | LUT 2D de Gradiente Térmico e Químico | Comprovada | **P0** | Fase 1 | [`01-fase-1-shaders-e-audio.md`](./01-fase-1-shaders-e-audio.md#m1--lut-2d-de-gradiente-térmico-e-químico) |
| **M2** | Textura Tileable para Fumaça + Billboard 3D + *Controlled Additive Blending* | Comprovada | **P0** | Fase 1 | [`01-fase-1-shaders-e-audio.md`](./01-fase-1-shaders-e-audio.md#m2--textura-tileable-para-fumaça--billboard-3d--controlled-additive-blending) |
| **M3** | Simulação de Faíscas em GPU via WebGL2 Transform Feedback | Comprovada | **P2** | Fase 3 | [`03-fase-3-gpu-ribbons-e-cenario.md`](./03-fase-3-gpu-ribbons-e-cenario.md#m3--simulação-de-faíscas-em-gpu-via-webgl2-transform-feedback) |
| **M4** | Renderizador de Fitas Contínuas (*Ribbon Trails*) | Adaptável | **P2** | Fase 3 | [`03-fase-3-gpu-ribbons-e-cenario.md`](./03-fase-3-gpu-ribbons-e-cenario.md#m4--renderizador-de-fitas-contínuas-ribbon-trails) |
| **M5** | Partículas *Stateless* Analíticas para Micro-estalos | Adaptável | **P3** | Fase 3 | [`03-fase-3-gpu-ribbons-e-cenario.md`](./03-fase-3-gpu-ribbons-e-cenario.md#m5--partículas-stateless-analíticas-para-micro-estalos) |
| **M6** | Campo de Turbulência por Curl Noise 3D | Comprovada | **P1** | Fase 2 | [`02-fase-2-arquitetura-fisica-e-efeitos.md`](./02-fase-2-arquitetura-fisica-e-efeitos.md#m6--campo-de-turbulência-por-curl-noise-3d) |
| **M7** | Vento Estratificado por Altitude e *Flutter* Anisotrópico (*Falling Leaves*) | Adaptável | **P2** | Fase 2 | [`02-fase-2-arquitetura-fisica-e-efeitos.md`](./02-fase-2-arquitetura-fisica-e-efeitos.md#m7--vento-estratificado-por-altitude-e-flutter-anisotrópico-falling-leaves) |
| **M8** | *Pattern Shells* 3D (Anel, Coração e Saturno) | Comprovada | **P1** | Fase 2 | [`02-fase-2-arquitetura-fisica-e-efeitos.md`](./02-fase-2-arquitetura-fisica-e-efeitos.md#m8--pattern-shells-3d-anel-coração-e-saturno) |
| **M9** | *Multi-Break*, *Time Rain* e *Mine* de Solo | Comprovada | **P1** | Fase 2 | [`02-fase-2-arquitetura-fisica-e-efeitos.md`](./02-fase-2-arquitetura-fisica-e-efeitos.md#m9--multi-break-time-rain-e-mine-de-solo) |
| **M10** | Plano de Água Noturno com Reflexo *Screen-Space* e *Soft Particles* | Experimental\* | **P3** | Fase 3 | [`03-fase-3-gpu-ribbons-e-cenario.md`](./03-fase-3-gpu-ribbons-e-cenario.md#m10--plano-de-água-noturno-com-reflexo-screen-space-e-soft-particles) |
| **M11** | Acústica Física por Distância 3D Real e Pool de Vozes | Comprovada | **P0** | Fase 1 | [`01-fase-1-shaders-e-audio.md`](./01-fase-1-shaders-e-audio.md#m11--acústica-física-por-distância-3d-real-e-pool-de-vozes) |
| **M12** | Novos Sintetizadores *Whistle* e *Salute* | Comprovada | **P2** | Fase 1 | [`01-fase-1-shaders-e-audio.md`](./01-fase-1-shaders-e-audio.md#m12--novos-sintetizadores-whistle-e-salute) |
| **M13** | Modularização de `FireworkEngine.ts` e LOD Adaptativo | Comprovada | **P1** | Fase 2 | [`02-fase-2-arquitetura-fisica-e-efeitos.md`](./02-fase-2-arquitetura-fisica-e-efeitos.md#m13--modularização-de-fireworkenginets-e-lod-adaptativo) |
| **M14** | Compactação de Buffers CPU → GPU (`Uint8Array` Normalizado) | Comprovada | **P2** | Fase 3 | [`03-fase-3-gpu-ribbons-e-cenario.md`](./03-fase-3-gpu-ribbons-e-cenario.md#m14--compactação-de-buffers-cpu--gpu-uint8array-normalizado) |

*\*M10 é classificada como **Experimental** pelo conjunto (reflexo planar screen-space em cena HDR sem geometria sólida prévia); o subcomponente isolado de Soft Particles com `DepthTexture` é **Adaptável** quando geometria sólida estiver ativa.*

---

## 4. Grafo e Ordem de Dependências

```mermaid
flowchart TD
  M2["M2 (P0, Fase 1): Fumaça Tileable + aBurn"]
  M1["M1 (P0, Fase 1): LUT 2D Térmica/Química"]
  M11["M11 (P0, Fase 1): Áudio 3D + Pool 16"]
  M12["M12 (P2, Fase 1): Whistle & Salute"]

  M13["M13 (P1, Fase 2): Modularização + LOD"]
  M6["M6 (P1, Fase 2): CurlField3D"]
  M7["M7 (P2, Fase 2): Vento Estrat. + Flutter"]
  M8["M8 (P1, Fase 2): Pattern Shells 3D"]
  M9["M9 (P1, Fase 2): Multi-Break, Time Rain, Mine"]

  M3["M3 (P2, Fase 3): GPU Transform Feedback"]
  M4["M4 (P2, Fase 3): Ribbon Trails"]
  M5["M5 (P3, Fase 3): Stateless Analíticas"]
  M10["M10 (P3, Fase 3): Água + Soft Particles"]
  M14["M14 (P2, Fase 3): Compactação Uint8Array"]

  M11 --> M12
  M1 --> M13
  M2 --> M13
  M13 --> M6
  M13 --> M8
  M13 --> M9
  M12 -.onSalute / whistle.-> M9
  M6 --> M7
  M1 --> M3
  M6 --> M3
  M7 --> M3
  M13 --> M3
  M13 --> M4
  M9 --> M5
  M1 --> M5
  M1 --> M14
  M13 --> M14
  M2 -.aBurn & profundidade.-> M10
```

**Escopo obrigatório e ordem cronológica estrita (`001-pyrolab-evolution`):** todas as 14 melhorias (`M1–M14`) fazem parte do escopo obrigatório deste ciclo, entregues em três estágios sequenciais com gate obrigatório de `npm run build` + verificação visual/sonora (além da checagem de `INV-01` a `INV-09`) antes de avançar para a fase seguinte:
1. **Fase 1:** `M2` → `M1` → `M11` → `M12` (gate: checklist da Fase 1 + build limpo).
2. **Fase 2:** `M13` (obrigatório antes dos demais da Fase 2) → `M6` → `M7` → `M8` → `M9` (gate: checklist da Fase 2 + build limpo).
3. **Fase 3:** `M14` (protege o caminho CPU/fallback imediatamente) → `M3` → `M4` → `M5` → `M10` (gate: checklist da Fase 3 + checklist global + build limpo).

---

## 5. Matriz Consolidada de Impactos (CPU, GPU, Memória/Banda, Áudio)

| ID | CPU (*Main Thread*) | GPU (*ALU / Vértice / Fragmento*) | Memória / Banda (no teto atual ou novo) | Áudio (*Web Audio*) |
| :---: | :--- | :--- | :--- | :--- |
| **M1** | Elimina 3 arrays (`endR/G/B`) e interpolação na CPU | +1 `texture2D` 2D por fragmento de faísca | **-12 B/faísca** em RAM (`-660 KB` em 55k); **+8 B/faísca** no upload (`aLifeCurve`, antes de M14); `+8 KB` VRAM (LUT `256×8×4`) | Neutro |
| **M2** | +1 array `aBurn` (`480` floats = `1,92 KB`) | **-65% ALU** no fragmento da fumaça (8 `fbm()` → 2 `texture2D`) | `+256 KB` VRAM (`DataTexture` `256×256×4`); `+1,92 KB/frame` upload | Neutro |
| **M3** | **>-90%** no loop de atualização em rajadas (CPU gerencia apenas ≤ `4.096` estrelas-mãe) | +1 passe vértice TF (`~0,1–0,3 ms` p/ 200k com `RASTERIZER_DISCARD`) | Elimina **3,30 MB/frame** de upload CPU→GPU; aloca `2 × 19,2 MB` = **`38,4 MB` VRAM** (`200k × 96 B`, 24 floats c/ `flicker`) | Neutro |
| **M4** | Histórico circular de 14 nós p/ `≤ 1.200` estrelas (`~200 KB` RAM) | **`+31.200` triângulos simples** (`1.200 × 13 quads × 2`) | Economiza `15k–25k` sub-faíscas (`-0,84 a -1,40 MB/frame` no caminho CPU com M14) | Neutro |
| **M5** | Zero atualização por frame após spawn (apenas escrita circular no spawn) | Avaliação analítica leve (1 `exp()`) no vertex shader | `+16k × 68 B` (`17 floats` ≈ `1,04 MiB`) VRAM estática/circular; reduz carga no pool dinâmico | Neutro |
| **M6** | Custo similar ou menor (substitui `sin/cos` por 8 leituras + lerp trilinear) | Neutro em CPU; +1 lookup `sampler3D` em GPU (M3) | `+393,2 KB` RAM (`32³ × 3 floats`); `+524 KB` VRAM se exportado como `RGBA16F`/`RGBA32F` | Neutro |
| **M7** | +3 operações aritméticas em estrelas com `flutterAmp > 0` | Neutro | `+2 floats/estrela` (`flutterAmp`, `flutterFreq`: `~440 KB` em 55k CPU; zero em TF sem flutter) | Neutro |
| **M8** | Neutro (mesmo pool de estrelas, `110–230` estrelas/shell) | Neutro | Neutro | Neutro |
| **M9** | Neutro (até 3 quebras sequenciais em `multibreak`, respeitando LOD) | Neutro | `+1 Uint8` (`popsRemaining`) em `SparkPool` (`+55 KB` em 55k) | Dispara `onBurst`/`onSalute`/`onCracklePop` extras (com throttle) |
| **M10** | Neutro quando desligado; 1 uniform + bind quando ativo | Custo baixo (1 quad inferior + ondas procedurais/Fresnel; zero re-render de cena) | ZERO `DepthTexture` obrigatória no modo água analítico (`~8 MB` somente se geometria opaca 3D futura exigir `needsDepthTexture`) | Neutro |
| **M11** | Reduz criação/GC de nós `StereoPannerNode`/`GainNode` por evento | Neutro | Pool fixo de 16 slots estéreo | **-70%** alocações de nós em rajadas de *Crackling* |
| **M12** | 2 osciladores + 1 filtro no `whistle`; 1 buffer + 1 filtro no `salute` | Neutro | Reutiliza buffers `whiteNoise`/`pinkNoise` existentes | Baixo (controlado pelo compressor master) |
| **M13** | Protege *main thread* contra spikes (`emaDt ≤ 22 ms`) | Limita *overdraw* em rajadas extremas | Mantém uso `< 80%` de `MAX_SPARKS` | Neutro |
| **M14** | Conversão float→u8 no `writeGpuBuffers` (custo mínimo, sem GC) | Desnormalização gratuita em hardware no fetch do atributo WebGL2 | **-12 B/faísca** no upload (`aColor`+`aHeat`: `16 B → 4 B`; 55k: `3,74 MB → 3,08 MB` com M1) | Neutro |

---

## 6. Cenários de Uso, Requisitos Funcionais e Requisitos Não Funcionais

### 6.1 Requisitos Funcionais (RF)

- **RF-01 (Fidelidade térmica e química — M1):** O sistema deve colorir faíscas por LUT 2D `256 × 8` RGBA com curvas de corpo negro (Carvão/Kamuro, Titânio, Brocade Champanhe) preservando pureza cromática nos halos sob AgX e mantendo a troca de cor nas pontas do `peony` (`shiftTips`).
- **RF-02 (Fumaça eficiente e fisicamente correta — M2):** O sistema deve renderizar fumaça a partir de textura periódica `256 × 256` RGBA com `vWorldPos` alinhado aos eixos da câmera e *Controlled Additive Blending* controlado por `aBurn`, permanecendo invisível contra o céu preto quando sem iluminação ativa.
- **RF-03 (Acústica espacial e novos timbres — M11, M12):** O sistema deve atrasar o som da explosão pela distância euclidiana 3D (`343 m/s`, `acousticScale = 0.65`), aplicar filtro *low-pass* de absorção atmosférica no som direto, reutilizar pool de 16 canais estéreo e sintetizar *Whistle* na subida (usado por `timerain`, com duração sincronizada ao `flightTimeSec` opcional de `onLaunch`) e *Salute* em detonações de alta pressão (`multibreak` final e `mine`).
- **RF-04 (Modularização e estabilidade de frame — M13):** O motor deve ser dividido em `pools/`, `systems/` e `bursts/` sem alterar o comportamento visual dos 10 fogos clássicos, aplicando escala dinâmica de emissão (`LOD_MIN_SCALE = 0.45`) quando `emaDt > 0.022 s` ou ocupação > `80%`.
- **RF-05 (Turbulência e aerodinâmica — M6, M7):** As faíscas e a fumaça devem responder a um campo vetorial *Curl Noise 3D* $32^3$ livre de divergência ($\nabla \cdot \vec{v} = 0$) com interpolação trilinear e vento estratificado pela altitude `y`, além do novo efeito `falling-leaves` (atalho `Q`).
- **RF-06 (Novos efeitos pirotécnicos — M8, M9):** O simulador deve suportar os 7 novos efeitos na `Sidebar.ts` (total 17 presets) com SVGs inline e atalhos `Q–U`: `falling-leaves` (`Q`), `ring` (`W`), `heart` (`E`), `saturn` (`R`), `multibreak` (`T`), `timerain` (`Y`) e `mine` (`U`).
- **RF-07 (Escala GPU com fallback — M3, M14):** Quando WebGL2 Transform Feedback estiver disponível (e `?cpu=1` não estiver presente), o sistema deve simular até `200.000` faíscas sem sub-emissores na GPU usando ping-pong e `renderer.state.reset()`. Caso contrário, deve operar integralmente no caminho CPU com compactação `Uint8Array` normalizado (M14). Não há UI permanente de telemetria; um overlay discreto de `EngineStats` é exibido apenas quando `?debug=1` está ativo.
- **RF-08 (Fitas contínuas e micro-estalos analíticos — M4, M5):** O sistema deve renderizar *ribbon trails* contínuos para `willow`, `kamuro` e `palm` (reduzindo `shedRate`) e partículas *stateless* analíticas para micro-estalos de `crackling` e `timerain`.
- **RF-09 (Horizonte/água opcional — M10):** O usuário deve poder ativar/desativar um plano de água noturno com reflexo *screen-space* e *soft particles* exclusivamente por meio do botão toggle na sidebar (sem novo atalho de teclado); o padrão inicial deve ser sempre desligado (`false`) em cada carregamento (sem persistência em `localStorage`), preservando o céu preto minimalista.

### 6.2 Requisitos Não Funcionais (RNF)

- **RNF-01 (Zero ativos externos):** nenhuma imagem, áudio, fonte ou modelo externo carregado por rede ou disco.
- **RNF-02 (Compatibilidade WebGL2):** execução plena em Chrome e Firefox no Linux sem flags experimentais de WebGPU.
- **RNF-03 (TypeScript estrito):** zero erros em `tsc` com `strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true` e `noFallthroughCasesInSwitch: true`.
- **RNF-04 (Zero-GC em loops quentes):** nenhuma alocação de objetos/vetores/arrays dentro de `updateSparks`, `updateSmoke`, `updateFlashes`, `writeGpuBuffers` e `CurlField3D.sample`.
- **RNF-05 (Orçamento de performance):** alvo de `≥ 60 FPS` em desktop e `≥ 45 FPS` (`emaDt ≤ 22 ms`) em GPUs integradas durante rajadas; LOD impede degradação catastrófica.
- **RNF-06 (Idioma e convenções):** textos de UI e documentação em `pt-BR`; código, tipos, identificadores e comentários técnicos em inglês.
- **RNF-07 (Reversibilidade/Fallback):** toda melhoria de Fase 3 (`M3`, `M4`, `M5`, `M10`) deve possuir caminho de fallback seguro ou flag de ativação limpa sem quebrar Fases 1 e 2.
- **RNF-08 (Testes automatizados de lógica pura):** usar **Vitest** (integrado ao Vite 6 + TypeScript, sem peso no bundle de produção) para validar deterministicamente `CurlField3D` (divergência média `< 0.05` e periodicidade), `AdaptiveLOD` (EMA e piso `0.45`), `SparkPool` (*swap-remove* $O(1)$ e liberação única de `ribbonId`), `buildThermalGradientLUT()` (`256×8`, linhas `0..7`) e fórmulas de atraso/absorção acústica (`M11`).

### 6.3 Casos de Borda (Edge Cases)

- **Clique próximo à base (`target.y < bottomY + 10`):** foguetes preservam elevação mínima; `mine` ignora fase de foguete e dispara diretamente de `bottomY`.
- **Rajada contínua segurando o ponteiro (`240 ms`):** pools atingindo teto (`MAX_SPARKS`, `MAX_SMOKE`, `MAX_FLASHES`, `MAX_RIBBONS`, `MAX_STATELESS`) ignoram ou reciclam em modo ring sem lançar exceções ou corromper índices.
- **Monitor de alta taxa (120/144 Hz) vs. queda de frame (`dt > 0.05 s`):** `clampedDt = Math.min(dt, 0.05)` e `streakTime` mantêm comprimento visual e física consistentes.
- **Contexto WebGL2 perdido ou sem Transform Feedback:** detecção explícita em `GpuSparkSystem.isSupported()` com fallback transparente ao `SparkPool` CPU + M14.
- **Aba em background / retorno abrupto:** `dt` limitado a `0.05 s` impede salto de idade em `AdaptiveLOD`, foguetes e *stateless sparks*.
- **Áudio bloqueado pelo navegador / modo mudo (`M`):** `onBurst`, `onLaunch`, `onSalute`, `onCrossetteSnap`, `onCracklePop` retornam imediatamente sem erro se `muted` ou `ctx === null`.

---

## 7. Checklist Global de Aceitação (M1–M14)

- [ ] **Build e tipos:** `PATH="$HOME/.local/node/bin:$PATH" npm run build` conclui com código `0` e zero erros/avisos de TypeScript (`strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`).
- [ ] **Testes unitários (Vitest):** `PATH="$HOME/.local/node/bin:$PATH" npx vitest run` (ou script `npm test`) passa em 100% dos testes de lógica pura (`CurlField3D`, `AdaptiveLOD`, `SparkPool`, LUT térmica e fórmulas acústicas).
- [ ] **Verificação de invariantes:** todos os 9 invariantes de [`00-invariantes-e-contratos.md`](./00-invariantes-e-contratos.md) verificados após cada fase.
- [ ] **Teste visual (`npm run dev`):**
  - [ ] Os 10 fogos clássicos (`1–0`) mantêm silhueta, cor e cadência idênticas ou superiores ao baseline.
  - [ ] Os 7 novos fogos (`Q–U`) abrem corretamente no ponto clicado (`mine` parte do solo) com ícones SVG e legendas corretas na sidebar.
  - [ ] Fumaça permanece 100% invisível sobre o céu preto fora do alcance das luzes dinâmicas e exibe transição gás quente → fumaça fria sem costuras (`wrap` periódico).
  - [ ] `heart`, `ring` e `saturn` permanecem legíveis de frente para a câmera (`tiltMaxRad = 0.55 rad`).
  - [ ] Sem linhas cruzando o céu no primeiro frame de `willow`, `kamuro` ou `palm` (pré-preenchimento dos 14 nós do Ribbon).
  - [ ] Sem artefatos de estado WebGL (quads corrompidos, tela preta, bloom perdido) após o passo de Transform Feedback (`renderer.state.reset()`).
  - [ ] Toggle de água/horizonte (M10) liga e desliga sem vazar recursos nem alterar o céu quando desligado.
- [ ] **Teste sonoro (`npm run dev`):**
  - [ ] Explosões distantes apresentam atraso perceptível proporcional a `dist3D` e atenuação de agudos (*low-pass*).
  - [ ] Rajadas intensas de `crackling` e `timerain` não causam clipping no master bus nem stutter na *main thread*.
  - [ ] *Whistle* na subida e *Salute* de alta pressão soam distintos, com pan estéreo coerente à posição X do clique.
  - [ ] Atalho `M` silencia/restaura suavemente todo o áudio.
- [ ] **Qualidade e limpeza:** nenhum ativo externo introduzido; zero erros no console do Chrome e Firefox (Linux).
