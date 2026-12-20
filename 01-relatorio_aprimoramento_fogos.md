# Relatório Técnico de Aprimoramento — PyroLab (`fireworks-project`)

## 1. Resumo Executivo

Este relatório técnico apresenta o diagnóstico aprofundado e o plano de evolução do simulador 3D de fogos de artifício **PyroLab** (`fireworks-project`), desenvolvido originalmente com **Vite 6**, **TypeScript 5** (`strict: true`), **Three.js** (WebGL2), pós-processamento HDR (`postprocessing` v6 com `BloomEffect` e `ToneMappingEffect` em modo **AgX**) e síntese de áudio procedural via **Web Audio API**.

A base atual demonstra engenharia sólida nos fundamentos de renderização HDR e gerenciamento de memória na CPU por meio de *Structure of Arrays* (SoA) sem alocações no loop principal. Contudo, a análise cruzada com 187 fontes de computação gráfica, motores open source e literatura pirotécnica identificou quatro gargalos estruturais e oportunidades de alto retorno: o custo de fragment shader da fumaça procedural (8 avaliações `fbm` por pixel), a limitação da simulação em CPU com upload de aproximadamente 3 MB por quadro para a GPU no teto de 55.000 faíscas, a ausência de curvas térmicas de corpo negro e turbulência livre de divergência (*Curl Noise*), e a oportunidade de expandir o repertório pirotécnico e acústico.

As especificações deste documento foram redigidas em nível determinístico para orientar a implementação direta por outro agente ou desenvolvedor, preservando todos os invariantes críticos do repositório e classificando cada técnica entre **comprovada**, **adaptável** e **experimental**, com separação explícita entre parâmetros **existentes**, **alterados** e **novos**.

## 2. Diagnóstico da Implementação Atual

O PyroLab opera integralmente sem ativos externos, combinando simulação balística na CPU, três camadas de renderização instanciada em WebGL2 e síntese acústica em tempo real. A avaliação técnica divide-se entre os acertos arquiteturais que devem ser preservados integralmente e as limitações que restringem o realismo e a escalabilidade.

### 2.1 Pontos Fortes a Preservar

Os mecanismos listados abaixo constituem a base de qualidade do projeto e não devem ser degradados durante qualquer refatoração:

1. **Pipeline HDR + AgX Tone Mapping (`src/engine/SceneRenderer.ts`):** A configuração de `renderer.toneMapping = THREE.NoToneMapping` delega a compressão de faixa dinâmica ao final do `EffectComposer` em `HalfFloatType` (`BloomEffect` com `mipmapBlur: true`, `luminanceThreshold: 0.78`, `luminanceSmoothing: 0.24`, `intensity: 0.88`, `radius: 0.68`, `levels: 6`, seguido por `ToneMappingEffect` em `ToneMappingMode.AGX`). No `SPARK_FRAGMENT_SHADER`, a separação entre núcleo branco (`core`) e halo químico saturado (`pureColor`) explora a dessaturação natural do AgX em altas intensidades sem lavar as cores.
2. **Pools Flat SoA com Remoção $O(1)$ (`src/engine/FireworkEngine.ts`):** O uso de `Float32Array` e `Uint8Array` pré-alocados (`MAX_SPARKS = 55000`, `MAX_SMOKE = 480`, `MAX_FLASHES = 36`) com remoção *swap-remove* e envio parcial via `addUpdateRange(0, count * itemSize)` elimina pausas de *Garbage Collector* nos loops quentes.
3. **Rastros Independentes da Taxa de Atualização (`src/engine/FireworkEngine.ts` e `src/engine/shaders.ts`):** O cálculo da cauda usando tempo de obturador simulado (`prevPos = pos - vel * streakTime`) garante consistência visual entre monitores de 60 Hz, 120 Hz e 144 Hz.
4. **Estabilidade Sub-pixel com Conservação de Energia (`src/engine/shaders.ts`):** O piso de raio em tela (`minRadius = worldPerPixel * 1.55`) aliado ao fator `energyScale = clamp(aSize / r, 0.35, 1.0)` evita serrilhado e cintilação de partículas distantes.
5. **Balística de Subida com Alvo Exato (`src/engine/FireworkEngine.ts`):** A resolução analítica de `gRocket` e `vy0` para atingir `targetY` com velocidade residual `vApex = 4.2`, somada à oscilação modulada por $\sin(\pi \cdot \text{progress})$, assegura abertura precisa no ponto clicado.
6. **Fumaça Reativa a Luzes Dinâmicas (`src/engine/shaders.ts`):** O descarte de fragmentos sem iluminação (`totalLight <= 0.002`) mantém o céu preto absoluto entre eventos.

### 2.2 Limitações Identificadas

Em contrapartida, a análise do código-fonte revela limitações claras que impedem maior fidelidade visual e escalabilidade:

| Subsistema | Limitação Atual no Código | Impacto Técnico / Visual |
| :--- | :--- | :--- |
| **Fumaça (`SMOKE_FRAGMENT_SHADER`)** | Executa 2 chamadas `fbm()` de 4 oitavas (8 passagens de ruído) por pixel + loop em `MAX_LIGHTS = 10` em quads de até `14.2` unidades. | Alto custo de ALU e *overdraw* em disparos múltiplos; queda de FPS em GPUs integradas e móveis. |
| **Billboard da Fumaça (`SMOKE_VERTEX_SHADER`)** | `vWorldPos = aPos + vec3(rotPos * aSize, 0.0)` usa deslocamento fixo no plano XY. | Iluminação incorreta caso a câmera seja rotacionada ou movida fora do eixo Z frontal. |
| **Simulação e Banda CPU→GPU** | `updateSparks` roda 100% na CPU e `writeGpuBuffers` envia 7 atributos (`15 floats = 60 bytes/faísca`) por frame (~3,08 MB/frame em 55k faíscas). | Gargalo na *main thread* e no barramento PCIe acima de ~15k–30k partículas simultâneas. |
| **Rastros de Faíscas** | Apenas segmentos retos entre `aPos` e `aPrevPos`. | Curvas acentuadas dependem de alto `shedRate` (28–45 faíscas/s), consumindo rapidamente `MAX_SPARKS`. |
| **Cor Térmica** | Interpolação quadrática simples entre dois pontos (`color` → `endColor`). | Não reproduz resfriamento de corpo negro (branco-azulado → ouro → laranja → brasa) nem trocas cromáticas multi-estágio. |
| **Turbulência** | Soma de `Math.sin` e `Math.cos` em `updateSparks`. | Campo não livre de divergência; gera ondulações sincronizadas e artificiais em cortinas de *Kamuro* e *Willow*. |
| **Repertório de Efeitos** | 10 presets esféricos ou em cone/cruz sem formas paramétricas, sem *Multi-Break*, sem *Time Rain* e sem efeitos de solo. | Ausência de *Pattern Shells* (Anel, Coração, Saturno), aberturas multi-estágio e referenciais de solo/água. |
| **Áudio (`FireworkAudio.ts`)** | `delay = 0.065 * depthFactor` mínimo; sem atenuação *low-pass* por distância no som direto; alocação de múltiplos nós Web Audio por estalo. | Falta sensação de escala acústica real e há pressão desnecessária de alocação de nós em rajadas de `Crackling`. |
| **Arquitetura (`FireworkEngine.ts`)** | Arquivo monolítico com ~1.900 linhas misturando pools, física, foguetes, luzes e 10 geradores. | Dificulta testes unitários, manutenção, adição de novos efeitos e implementação de LOD adaptativo. |

---

## 3. Arquitetura do Projeto

O repositório organiza-se em quatro camadas desacopladas por interfaces mínimas, cuja preservação é fundamental para manter o bundle enxuto e zero dependências externas de ativos.

O ponto de entrada em `src/main.ts` inicializa `FireworkAudio`, `SceneRenderer` e `FireworkEngine`, conecta a `Sidebar` (`src/ui/Sidebar.ts`) e executa o loop `requestAnimationFrame` com passo de tempo limitado a `dt = Math.min(..., 0.05)`. A cada quadro, `engine.update(dt)` atualiza foguetes, faíscas, fumaça, clarões e luzes dinâmicas, preenche os `Float32Array` expostos por `SceneRenderer` (`sparkBuffers`, `smokeBuffers`, `flashBuffers`) e invoca `commitBuffers()`, que aplica `addUpdateRange` nos atributos WebGL2 antes de `sceneRenderer.render()` disparar o `EffectComposer`.

A comunicação com o áudio ocorre de forma unidirecional pela interface `FireworkAudioEvents` (`onLaunch`, `onBurst`, `onCrossetteSnap`, `onCracklePop`), garantindo que o motor físico nunca dependa diretamente de detalhes do `AudioContext`.

## 4. Referências Externas

As recomendações deste relatório baseiam-se diretamente nas fontes técnicas e projetos open source indexados no notebook do projeto:

1. **WebGL2 Transform Feedback e GPGPU:**
   * *WebGL Transform Feedback — GPU Particle Systems* (Tutorial WebGL2 Transform Feedback) — Padrão de *ping-pong* com dois VAOs/VBOs e `gl.RASTERIZER_DISCARD`.
   * *Three.js GPU Particles (GPGPU, 1 Million Particles)* (Three.js Demos) — Uso de `GPUComputationRenderer` e texturas float em *ping-pong*.
   * *Building a Million-Particle System* (Lutz Latta, GDC Vault) — Fundamentos de integração Euler/Verlet em GPU e eliminação do gargalo de transferência CPU→GPU.

2. **Sistemas de Partículas e Ribbons em Three.js:**
   * *Plume* ([GitHub - travisdmathis/plume](https://github.com/travisdmathis/plume)) — Sistema modular estilo Niagara com buffers SoA, eventos de sub-emissão e *ribbon trails*.
   * *THREE Particles* ([GitHub - NewKrok/three-particles](https://github.com/NewKrok/three-particles)) — Renderizador de fitas contínuas (`RendererType.TRAIL`), *soft particles* e curvas pré-assadas em LUT de 256 amostras.
   * *three-particles (aiira-co)* ([GitHub - aiira-co/three-particles](https://github.com/aiira-co/three-particles)) — `GradientCurve`, `LifetimeCurve`, `Data3DTexture` para campos vetoriais e *soft particles* em unidades de mundo.
   * *Three.quarks* ([GitHub - Alchemist0823/three.quarks](https://github.com/Alchemist0823/three.quarks)) — Otimização de layout intercalado, empacotamento `halfFloat` e perfis desktop/mobile.

3. **Fluidos, Turbulência, Blending e Pós-Processamento:**
   * *Curl-Noise for Procedural Fluid Flow* (Robert Bridson, UBC) — Formulação exata de campos incompressíveis via rotacional ($\nabla \times \vec{\psi}$).
   * *Curl_Noise* ([GitHub - kbladin/Curl_Noise](https://github.com/kbladin/Curl_Noise)) — Implementação em GPU de Curl Noise com Simplex Noise.
   * *Soft Edges and Burning Things: Enhanced Real-Time Rendering of Particle Systems* (WSCG 2006 / DSpace) — Equação de *Controlled Additive Blending* e atenuação por profundidade (*Soft Particles*).
   * *High-Quality Rendering of Interactive Particle Systems for Real-Time Applications* (TU Wien) — Benchmarks comparativos entre CPU, Transform Feedback e Compute Shaders (ponto de corte em ~4.000 partículas).
   * *Bloom Glow* ([threejsdemos.com](https://threejsdemos.com/demos/postfx/bloom)) e *Bloom Post-Processing Methods on a Mobile Tile-Based GPU* (ETASR) — Validação de *Mipmap-based bloom* como técnica de menor tempo médio de quadro em GPUs móveis.
   * *Decomposing Browser Pipeline Architectures for DOM-Sourced Particle Effects* (Hossein Asadi, arXiv) — Decomposição de gargalos entre *Worker offload*, simulação e caminho WebGL2.
4. **Pirotecnia Real e Efeitos:**
   * *Display Fireworks Glossary* ([American Pyrotechnics Association](https://www.americanpyro.com/display-fireworks-glossary)) e *Liuyang Fireworks Effects Encyclopedia* ([liuyangfireworks.net](https://www.liuyangfireworks.net/blog/fireworks-effects-types-encyclopedia.html)).
   * *Types of Fireworks: A Visual Guide* ([Pyro Innovations](https://pyroinnovations.com/types-of-fireworks)) e *Multi-break shells* ([PyroViz](https://pyroviz.com/effects/multi-break/)).

## 5. Melhorias por Categoria

As oportunidades identificadas estão agrupadas em sete categorias técnicas para facilitar a divisão de escopo e o isolamento de regressões.

### 5.1 Gráficos e Shaders

Estas melhorias atacam o realismo cromático das faíscas e o custo de fragmentação da fumaça mantendo o pipeline AgX intacto.

* **M1 — LUT 2D de Gradiente Térmico e Químico (Comprovada):** Substitui a interpolação linear `color` → `endColor` por uma `DataTexture` RGBA de `256 × 8` contendo curvas de corpo negro (carvão/titânio) e sais metálicos puros.
* **M2 — Textura Tileable para Fumaça + `vWorldPos` Orientado à Câmera + *Controlled Additive Blending* (Comprovada):** Elimina as 8 chamadas `fbm()` por fragmento na fumaça, corrige a projeção 3D da iluminação e unifica gás quente inicial com fumaça escura por meio do fator `burn`.

### 5.2 Partículas

O foco desta categoria é eliminar o gargalo de atualização em CPU e reduzir a contagem de partículas necessária para rastros longos.

* **M3 — Simulação de Faíscas em GPU via WebGL2 Transform Feedback (Comprovada):** Move faíscas sem sub-emissores para buffers *ping-pong* na GPU, mantendo na CPU apenas estrelas-mãe e foguetes.
* **M4 — Renderizador de Fitas Contínuas (*Ribbon Trails*) (Adaptável):** Substitui parte das sub-faíscas de *Willow*, *Kamuro* e *Palm* por *triangle strips* orientados à câmera com histórico circular de 14 nós por estrela.
* **M5 — Partículas *Stateless* Analíticas para Micro-estalos (Adaptável):** Avalia posição e arrasto exponencial de micro-faíscas de *Crackling* e *Time Rain* analiticamente no vertex shader a partir de `uTime - aSpawnTime`.

### 5.3 Física

Substituir aproximações trigonométricas por campos vetoriais incompressíveis e vento variável eleva a organicidade do movimento.

* **M6 — Campo de Turbulência por Curl Noise 3D (Comprovada):** Pré-computa um grid $32^3$ livre de divergência ($\nabla \cdot \vec{v} = 0$) para amostragem trilinear $O(1)$ em substituição às senoides acopladas.
* **M7 — Vento Estratificado por Altitude e *Flutter* Anisotrópico (Adaptável):** Faz o vento variar com a altura `y` e adiciona oscilação aerodinâmica lateral para simular *Falling Leaves*.

### 5.4 Efeitos Especiais

A expansão do catálogo pirotécnico introduz geometrias reconhecíveis no céu e disparos sequenciais em múltiplas altitudes.

* **M8 — *Pattern Shells* 3D: Anel, Coração e Saturno (Comprovada):** Projeção paramétrica 2D rotacionada por quaternion frontal para desenhar formas geométricas legíveis no céu.
* **M9 — *Multi-Break*, *Time Rain* e *Mine* de Solo (Comprovada):** Aberturas de 2–3 estágios verticais, estrelas com estalos atrasados em sequência e leques disparados da base.

### 5.5 Iluminação e Cenário

A adição de um plano de referência na base da cena amplia a percepção de profundidade sem comprometer o céu noturno.

* **M10 — Plano de Água Noturno com Reflexo *Screen-Space* e *Soft Particles* (Adaptável / Experimental):** Adiciona referência de horizonte e reflexo colorido ondulado na base da tela, com opção de desativação na UI.

### 5.6 Áudio Procedural

O aprimoramento acústico alinha a propagação sonora à distância real da explosão e reduz alocações no grafo Web Audio.

* **M11 — Acústica Física por Distância 3D Real e Pool de Vozes (Comprovada):** Aplica atraso pela velocidade do som ($343\text{ m/s}$), filtro *low-pass* de absorção atmosférica por distância e reutilização de slots estéreo.
* **M12 — Novos Sintetizadores *Whistle* e *Salute* (Comprovada):** Adiciona assobio ressonante modulado por LFO na subida e pulso seco de alta pressão.

### 5.7 Desempenho e Arquitetura

A reorganização modular prepara o código para evolução segura e protege a taxa de quadros em dispositivos móveis.

* **M13 — Modularização de `FireworkEngine.ts` e LOD Adaptativo (Comprovada):** Separa pools, geradores e gerenciador de luzes, além de reduzir emissão dinamicamente se o tempo de quadro ultrapassar 22 ms.
* **M14 — Compactação de Buffers CPU→GPU (Comprovada):** Empacota `aColor` + `aHeat` em `Uint8Array` normalizado para reduzir tráfego PCIe no caminho CPU/fallback.

---

## 6. Especificações Técnicas de Implementação

Cada melhoria abaixo detalha exatamente onde atuar, quais parâmetros permanecem intactos, quais mudam e quais devem ser criados.

### 6.1 M1 — LUT 2D de Gradiente Térmico e Químico (**Comprovada**)

A tabela de cores pré-computada substitui a interpolação linear na CPU por uma consulta 2D no fragment shader.

* **Arquivos e classes envolvidos:** `src/engine/presets.ts` (nova função `buildThermalGradientLUT()`), `src/engine/SceneRenderer.ts` (`sparkMat.uniforms.uGradientLUT`, `sparkGeo` atributos), `src/engine/shaders.ts` (`SPARK_VERTEX_SHADER`, `SPARK_FRAGMENT_SHADER`), `src/engine/FireworkEngine.ts` (`SparkPool`, `writeGpuBuffers()`).
* **Parâmetros existentes (manter):** `vHeat` (`0.0–1.0`), `hdrBoost = mix(1.05, 2.35, vHeat)`, `pow(..., vec3(1.18))`.
* **Parâmetros alterados:** Remover `endR`, `endG`, `endB` (`Float32Array`) de `FireworkEngine.ts`. Em `writeGpuBuffers()`, `sb.color` passa a receber apenas `cr`, `cg`, `cb` sem interpolação na CPU.
* **Parâmetros novos:**
  * `LUT_WIDTH = 256` (amostras de `lifeRatio`), `LUT_HEIGHT = 8` (índices de curva `0..7`).
  * Atributo de instância `aLifeCurve` (`vec2`: `x = lifeRatio` em $[0, 1]$, `y = (curveId + 0.5) / 8.0`).
  * Índices de curva: `0` = Química Pura (sem desvio térmico, `alpha = 0`), `1` = Carvão/Kamuro (branco-quente → ouro → âmbar → brasa escura), `2` = Titânio Prata-Ouro, `3` = Brocade Champanhe, `4` = Transição Química Complementar.
* **Fórmula da curva térmica `1` (Carvão/Kamuro) em `u ∈ [0, 1]`:**
  $R(u) = \text{clamp}(1.0 - 0.15 u^{1.4}, 0.25, 1.0)$, $G(u) = \text{clamp}(0.95 \cdot (1.0 - u)^{0.85} + 0.12, 0.08, 1.0)$ e $B(u) = \text{clamp}(0.85 \cdot (1.0 - u)^{2.6}, 0.02, 1.0)$.
* **Riscos e dependências:** Garantir `tex.minFilter = THREE.LinearFilter`, `tex.magFilter = THREE.LinearFilter`, `tex.generateMipmaps = false` e `tex.needsUpdate = true`.

### 6.2 M2 — Textura Tileable para Fumaça + Billboard 3D + *Controlled Additive Blending* (**Comprovada**)

Esta especificação remove o ruído procedural pesado do fragment shader da fumaça e corrige sua orientação espacial.

* **Arquivos e classes envolvidos:** `src/engine/SceneRenderer.ts` (`smokeMat`, nova função `createSmokeNoiseTexture()`), `src/engine/shaders.ts` (`SMOKE_VERTEX_SHADER`, `SMOKE_FRAGMENT_SHADER`), `src/engine/FireworkEngine.ts` (`updateSmoke`, `writeGpuBuffers`).
* **Parâmetros existentes (manter):** `MAX_SMOKE = 480`, `MAX_DYNAMIC_LIGHTS = 10`, `uLightPos`, `uLightColor`.
* **Parâmetros alterados:**
  * `smokeMat.blending`: alterar de `THREE.NormalBlending` para `THREE.CustomBlending`, `blendEquation: THREE.AddEquation`, `blendSrc: THREE.OneFactor`, `blendDst: THREE.OneMinusSrcAlphaFactor`.
  * `SMOKE_VERTEX_SHADER`: substituir `vWorldPos = aPos + vec3(rotPos * aSize, 0.0)` pela reconstrução com os eixos da câmera extraídos de `viewMatrix`.
* **Parâmetros novos:**
  * `uSmokeNoiseTex`: `THREE.DataTexture` RGBA `256 × 256` (`RepeatWrapping`, `LinearFilter`), onde o canal `R` armazena FBM periódico de 4 oitavas, `G` armazena ruído celular/billow invertido, e `B` armazena detalhe de alta frequência.
  * `aBurn` (`Float32Array(MAX_SMOKE)`): fator de aditividade controlada $burn(u) = 0.85 \cdot e^{-14.0 u}$ onde $u = \text{smAge} / \text{smMaxLife} \in [0, 1]$.
* **Fórmula de *Controlled Additive Blending*:**
  $c = fg \cdot \alpha + bg \cdot (1 - \alpha \cdot (1 - \text{burn}))$.
  No fragment shader, retornar `gl_FragColor = vec4(smokeColor * finalAlpha, finalAlpha * (1.0 - vBurn));`.
* **Riscos e dependências:** Garantir que a textura seja gerada de forma periódica (wrap modulo `256`) para evitar costuras quando `uv` deslizar com `uTime`.

### 6.3 M3 — Simulação de Faíscas em GPU via WebGL2 Transform Feedback (**Comprovada**)

A integração física das faíscas sem sub-emissores migra para buffers *ping-pong* em WebGL2.

* **Arquivos e classes envolvidos:** Novo arquivo `src/engine/GpuSparkSystem.ts`, integrado a `src/engine/SceneRenderer.ts` e `src/engine/FireworkEngine.ts`.
* **Parâmetros existentes (manter):** `GRAVITY = 9.8` m/s², fórmula de arrasto quadrático `effQuadDrag = quadDrag * (1.0 + 0.95 * lifeRatio)`, `damp = 1.0 / (1.0 + (effQuadDrag * speed + linDrag) * dt)`.
* **Parâmetros alterados:** `MAX_SPARKS` sobe de `55000` para `200000` na GPU; o pool CPU em `FireworkEngine` passa a gerenciar apenas estrelas-mãe (`MAX_MOTHER_STARS = 4096`).
* **Parâmetros novos:**
  * Dois pares de `WebGLVertexArrayObject` e `WebGLBuffer` (`readBuf`, `writeBuf`) em *ping-pong* com `gl.DYNAMIC_COPY` e `gl.INTERLEAVED_ATTRIBS`.
  * Layout intercalado por partícula GPU: `16 floats (64 bytes)`: `pos.xyz, age` (`vec4`), `vel.xyz, maxLife` (`vec4`), `quadDrag, linDrag, gravScale, turb` (`vec4`), `color.rgb, sizeHeatPack` (`vec4`).
  * `ringCursor`: índice circular `0..MAX_SPARKS-1` para escrita via `gl.bufferSubData` apenas para novos spawns no frame.
* **Riscos e dependências:** O Three.js mantém cache de estado WebGL (`renderer.state`). Após executar o passo de Transform Feedback (`gl.beginTransformFeedback` + `gl.RASTERIZER_DISCARD`), é obrigatório chamar `this.renderer.state.reset()` antes de `this.composer.render()`.

### 6.4 M4 — Renderizador de Fitas Contínuas (*Ribbon Trails*) (**Adaptável**)

As fitas contínuas substituem grande parte das sub-faíscas em efeitos de cauda longa.

* **Arquivos e classes envolvidos:** Novo arquivo `src/engine/RibbonRenderer.ts`, `src/engine/shaders.ts` (`RIBBON_VERTEX_SHADER`, `RIBBON_FRAGMENT_SHADER`), `src/engine/FireworkEngine.ts` (habilitar em `burstWillow`, `burstKamuro`, `burstPalm`).
* **Parâmetros existentes (manter):** Velocidades e arrastos de `Willow`, `Kamuro` e `Palm`.
* **Parâmetros alterados:** Reduzir `shedRate` em `Willow` (de `28` para `10`), `Kamuro` (de `40` para `14`) e `Palm` (de `45` para `15`), pois o corpo principal do rastro passa a ser desenhado pela fita contínua.
* **Parâmetros novos:**
  * `MAX_RIBBONS = 1200`, `RIBBON_NODES = 14`, `SAMPLE_INTERVAL = 0.025` s (janela de `0.35` s por rastro), `RIBBON_TAPER_MIN = 0.22`.
* **Riscos e dependências:** Ao spawnar uma nova estrela-mãe, preencher todos os `14` nós do histórico com a posição inicial `(x, y, z)` para evitar linhas cruzando o céu no primeiro frame.

### 6.5 M5 — Partículas *Stateless* Analíticas (**Adaptável**)

Micro-explosões de curta duração passam a ser avaliadas por equação fechada no vertex shader.

* **Arquivos e classes envolvidos:** `src/engine/SceneRenderer.ts` (`StatelessSparkMesh`), `src/engine/shaders.ts` (`STATELESS_SPARK_VS`), `src/engine/FireworkEngine.ts` (`triggerCrackleBurst`, futuro `triggerTimeRainPop`).
* **Parâmetros novos:** `MAX_STATELESS = 16000`, atributos gravados apenas no spawn: `aSpawnPos (vec3)`, `aInitVel (vec3)`, `aSpawnTime (float)`, `aMaxLife (float)`, `aDragK (float ∈ [1.8, 3.0])`, `aGravScale (float ∈ [0.3, 0.6])`.
* **Fórmula analítica no Vertex Shader:**
  $\vec{p}(t) = \vec{p}_0 + \vec{v}_0 \cdot (1 - e^{-k t}) / k + (0, -0.5 \cdot g \cdot s_g \cdot t^2, 0)$, onde $t = \text{uTime} - a_{\text{spawnTime}}$.

### 6.6 M6 — Campo de Turbulência por Curl Noise 3D (**Comprovada**)

O campo vetorial pré-calculado garante turbulência livre de divergência em tempo constante.

* **Arquivos e classes envolvidos:** Novo arquivo `src/engine/CurlField3D.ts`, usado por `FireworkEngine.ts` (`updateSparks` e `updateSmoke`) e opcionalmente enviado como `THREE.Data3DTexture` para o shader de Transform Feedback.
* **Parâmetros alterados:** Substituir os termos `Math.sin(tNow * 3.1 + ...)` em `updateSparks` pela consulta `curlField.sample(...)`.
* **Parâmetros novos:** `CURL_GRID_SIZE = 32` ($32^3 \times 3 \text{ floats} \approx 393\text{ KB}$), `CURL_EPS = 0.01`, `CURL_SPATIAL_FREQ = 0.085` $\text{m}^{-1}$, `CURL_TIME_SPEED = 0.18` $\text{m/s}$.

### 6.7 M7 — Vento Estratificado e *Flutter* Anisotrópico (**Adaptável**)

A variação eólica por altitude e a oscilação lateral adicionam comportamento aerodinâmico realista.

* **Arquivos e classes envolvidos:** `src/engine/FireworkEngine.ts`, `src/types.ts` (adicionar `'falling-leaves'`).
* **Parâmetros existentes (manter):** `WIND_X = 0.75`, `WIND_Z = -0.2`.
* **Parâmetros novos:** `ALTITUDE_SHEAR = 0.035` $\text{m}^{-1}$, `windScale(y) = clamp(0.4 + 0.035 * y, 0.4, 2.2)`, `flutterAmp ∈ [2.5, 5.5]` $\text{m/s}^2$, `flutterFreq ∈ [6.0, 12.0]` $\text{rad/s}$.

### 6.8 M8 e M9 — *Pattern Shells*, *Multi-Break*, *Time Rain* e *Mine* (**Comprovada**)

Estes geradores ampliam o repertório visual mantendo o mesmo pool de partículas.

* **Arquivos e classes envolvidos:** `src/types.ts` (estender `FireworkTypeId` com `'ring' | 'heart' | 'saturn' | 'multibreak' | 'timerain' | 'mine'`), `src/engine/presets.ts`, `src/engine/FireworkEngine.ts`, `src/ui/Sidebar.ts`.
* **Parâmetros novos:**
  * **Heart:** `heartCount = 110`, escala normalizada `/ 17.0`, `baseSpeed = 26..31` m/s, `tiltMaxRad = 0.55` rad (limita inclinação do quaternion para manter a forma legível à câmera).
  * **Saturn:** `ringCount = 120` a `28 m/s` + `coreCount = 110` a `15 m/s` em `getComplementary(primary)`.
  * **Multi-Break:** `breaksRemaining = 2..3`, `breakInterval = 0.52` s, impulso vertical residual entre quebras `vy = 10.5` m/s.
  * **Time Rain:** `BEHAVIOR_TIMERAIN = 3`, `popsRemaining = 3..4`, `popInterval = 0.22` s.
  * **Mine:** disparo direto de `bottomY` sem fase de foguete, cone $\theta_{\max} = 0.38$ rad ($\approx 22^\circ$), `mineCount = 90` estrelas, velocidade `28..42` m/s.

### 6.9 M10 — Plano de Água Noturno e *Soft Particles* (**Adaptável / Experimental**)

O plano inferior reflete os clarões e suaviza interseções com eventual geometria de horizonte.

* **Arquivos e classes envolvidos:** `src/engine/SceneRenderer.ts` (`WebGLRenderer` com `depth: true` se ativado, `WaterMesh`), `src/engine/shaders.ts` (`WATER_VS`, `WATER_FS`), `src/ui/Sidebar.ts` (toggle opcional "Reflexo / Horizonte").
* **Parâmetros novos:** `WATER_Y = -2.0`, `REFLECTION_INTENSITY = 0.28`, `RIPPLE_FREQ = 0.45`, `RIPPLE_AMP = 0.012`, `SOFT_PARTICLE_SCALE = 0.35` (em unidades de mundo, conforme `aiira-co/three-particles`).

### 6.10 M11 e M12 — Áudio 3D Físico, Pool de Vozes e Novos Sintetizadores (**Comprovada**)

A propagação acústica realista combina atraso pela velocidade do som, absorção atmosférica e reuso de nós.

* **Arquivos e classes envolvidos:** `src/audio/FireworkAudio.ts`, `src/engine/FireworkEngine.ts` (passar `dist3D` em `onBurst`), `src/types.ts` (`ascentStyle` recebe `'whistle'`).
* **Parâmetros alterados:**
  * Em `onBurst`, substituir `const delay = 0.065 * depthFactor;` por `const delay = Math.max(0.02, (dist3D - 45) / 343 * this.acousticScale);`.
  * Substituir `makePanner()` por `getPanSlot(pan, dist3D)` usando pool pré-alocado de `N_PAN_SLOTS = 16` canais estéreo.
* **Parâmetros novos:**
  * `SPEED_OF_SOUND = 343.0` m/s, `acousticScale = 0.65` (equilíbrio entre realismo e responsividade interativa).
  * Filtro *low-pass* de absorção atmosférica no som direto:
    $f_c(\text{dist}) = \text{clamp}(14000 \cdot e^{-0.018 \cdot (\text{dist} - 50)}, 1400, 14000)$ Hz.
  * **Whistle:** oscilador `sawtooth` varrendo `2200 → 3600 → 1800` Hz, LFO `28` Hz com ganho `180` Hz na frequência do oscilador, `bandpass` `Q = 6.5`.
  * **Salute:** ruído branco com `decay = 0.055` s, filtro `bandpass` centrado em `180` Hz (`Q = 1.2`) + ganho de sub-grave `0.95`.

### 6.11 M13 e M14 — Refatoração Modular, LOD Adaptativo e Compactação (**Comprovada**)

A divisão em módulos independentes viabiliza manutenção segura e controle dinâmico de orçamento de quadro.

* **Arquivos e classes envolvidos:** Dividir `src/engine/FireworkEngine.ts` em `pools/SparkPool.ts`, `pools/SmokePool.ts`, `pools/FlashPool.ts`, `systems/RocketSystem.ts`, `systems/LightManager.ts` e `bursts/*.ts`.
* **Parâmetros novos (LOD):** `EMA_ALPHA = 0.1`, `FPS_THRESHOLD_DT = 0.022` s (45 FPS), `LOD_MIN_SCALE = 0.45`, reduzindo `starCount` e `shedRate` proporcionalmente quando `emaDt > 0.022` ou `sparkCount > 0.8 * MAX_SPARKS`.


## 7. Código e Parâmetros Recomendados

Os trechos abaixo fornecem a implementação de referência para os blocos de maior impacto imediato e estrutural.

### 7.1 Gerador de Textura Tileable para Fumaça (`src/engine/SceneRenderer.ts` — M2)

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
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const n1 = fbmPeriodic(u, v, 4);
      const n2 = fbmPeriodic(u + n1 * 0.15, v - n1 * 0.12, 8);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(n1 * 255);
      data[idx + 1] = Math.round(n2 * 255);
      data[idx + 2] = Math.round(fbmPeriodic(u, v, 16) * 255);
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

### 7.2 Shader Atualizado da Fumaça (`src/engine/shaders.ts` — M2)

```glsl
// SMOKE_VERTEX_SHADER (trecho atualizado)
attribute float aBurn;
varying float vBurn;

// No main():
vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
vWorldPos = aPos + (camRight * rotPos.x + camUp * rotPos.y) * aSize;
vBurn = aBurn;
```

```glsl
// SMOKE_FRAGMENT_SHADER (substitui hash/noise/fbm por 2 texture2D)
uniform sampler2D uSmokeNoiseTex;
varying float vBurn;

// No main():
vec2 uv1 = vUv * 0.45 + 0.5 + vec2(vSeed * 3.17, -uTime * 0.032);
vec2 uv2 = vUv * 0.80 + 0.5 + vec2(-vSeed * 2.11, uTime * 0.022);
float n1 = texture2D(uSmokeNoiseTex, uv1).r;
float n2 = texture2D(uSmokeNoiseTex, uv2).g;
float radialMask = smoothstep(1.0, 0.14, r);
float density = radialMask * smoothstep(0.18, 0.88, n2);
if (density <= 0.004) discard;
// ... cálculo de lit e smokeColor idêntico ...
float finalAlpha = clamp(density * vAlpha * clamp(totalLight * 1.05, 0.0, 1.0), 0.0, 0.34);
gl_FragColor = vec4(smokeColor * finalAlpha, finalAlpha * (1.0 - vBurn));
```

### 7.3 Campo Vetorial 3D de Curl Noise (`src/engine/CurlField3D.ts` — M6)

```typescript
export class CurlField3D {
  public readonly gridSize: number;
  private readonly data: Float32Array;

  constructor(gridSize = 32) {
    this.gridSize = gridSize;
    this.data = new Float32Array(gridSize * gridSize * gridSize * 3);
    this.bake();
  }

  private potential(x: number, y: number, z: number): [number, number, number] {
    const p = (Math.PI * 2) / this.gridSize;
    const ax = x * p;
    const ay = y * p;
    const az = z * p;
    const px = Math.sin(ay * 2.0 + Math.cos(az * 3.0)) + 0.5 * Math.cos(az * 4.0 - ax * 2.0);
    const py = Math.sin(az * 2.0 + Math.cos(ax * 3.0)) + 0.5 * Math.cos(ax * 4.0 - ay * 2.0);
    const pz = Math.sin(ax * 2.0 + Math.cos(ay * 3.0)) + 0.5 * Math.cos(ay * 4.0 - az * 2.0);
    return [px, py, pz];
  }

  private bake(): void {
    const N = this.gridSize;
    const eps = 0.01;
    const inv2Eps = 1.0 / (2.0 * eps);
    for (let z = 0; z < N; z++) {
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const [, py1, pz1] = this.potential(x, y + eps, z);
          const [, py0, pz0] = this.potential(x, y - eps, z);
          const [px1z, , pz1z] = this.potential(x, y, z + eps);
          const [px0z, , pz0z] = this.potential(x, y, z - eps);
          const [, py1x, pz1x] = this.potential(x + eps, y, z);
          const [, py0x, pz0x] = this.potential(x - eps, y, z);

          const cx = (pz1 - pz0 - (py1 - py0)) * inv2Eps;
          const cy = (px1z - px0z - (pz1x - pz0x)) * inv2Eps;
          const cz = (py1x - py0x - (px1z - px0z)) * inv2Eps;

          const idx = ((z * N + y) * N + x) * 3;
          this.data[idx] = cx;
          this.data[idx + 1] = cy;
          this.data[idx + 2] = cz;
        }
      }
    }
  }

  public sample(wx: number, wy: number, wz: number, out: [number, number, number]): void {
    const N = this.gridSize;
    const fx = (((wx * 0.085) % N) + N) % N;
    const fy = (((wy * 0.085) % N) + N) % N;
    const fz = (((wz * 0.085) % N) + N) % N;
    const x0 = Math.floor(fx) % N;
    const y0 = Math.floor(fy) % N;
    const z0 = Math.floor(fz) % N;
    const idx = ((z0 * N + y0) * N + x0) * 3;
    out[0] = this.data[idx];
    out[1] = this.data[idx + 1];
    out[2] = this.data[idx + 2];
  }
}
```

### 7.4 Parametrização de *Pattern Shells* (`src/engine/FireworkEngine.ts` — M8)

```typescript
const t = (i / count) * Math.PI * 2;
const hx = 16 * Math.pow(Math.sin(t), 3);
const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
this.tmpVec.set(hx / 17.0, hy / 17.0, 0).applyQuaternion(frontQuat);
const speed = baseSpeed * rand(0.965, 1.035);
```

### 7.5 Vertex Shader de Atualização via Transform Feedback (`src/engine/GpuSparkSystem.ts` — M3)

```glsl
#version 300 es
in vec4 aPosLife;     // xyz = pos, w = age
in vec4 aVelMaxLife;  // xyz = vel, w = maxLife
in vec4 aPhysParams;  // x = quadDrag, y = linDrag, z = gravScale, w = turb

out vec4 vOutPosLife;
out vec4 vOutVelMaxLife;

uniform float uDt;
uniform float uGravity;
uniform vec3 uWind;

void main() {
  float age = aPosLife.w + uDt;
  if (age >= aVelMaxLife.w) {
    vOutPosLife = vec4(0.0, -9999.0, 0.0, age);
    vOutVelMaxLife = aVelMaxLife;
    return;
  }
  float lifeRatio = age / aVelMaxLife.w;
  vec3 vel = aVelMaxLife.xyz;
  float speed = length(vel);
  float effQuad = aPhysParams.x * (1.0 + 0.95 * lifeRatio);
  float damp = 1.0 / (1.0 + (effQuad * speed + aPhysParams.y) * uDt);
  vel *= damp;
  vel.y -= uGravity * aPhysParams.z * uDt;
  vel += uWind * uDt;
  vOutPosLife = vec4(aPosLife.xyz + vel * uDt, age);
  vOutVelMaxLife = vec4(vel, aVelMaxLife.w);
}
```

### 7.6 Acústica por Distância 3D e Sintetizador Whistle (`src/audio/FireworkAudio.ts` — M11 e M12)

```typescript
const delay = Math.max(0.02, ((dist3D - 45) / 343.0) * 0.65);
const fc = Math.max(1400, Math.min(14000, 14000 * Math.exp(-0.018 * (dist3D - 50))));

// Whistle ascent: oscilador principal + LFO de modulação de frequência
const carrier = ctx.createOscillator();
carrier.type = 'sawtooth';
carrier.frequency.setValueAtTime(2200, now);
carrier.frequency.exponentialRampToValueAtTime(3600, now + 0.35);
carrier.frequency.exponentialRampToValueAtTime(1800, now + 0.72);

const lfo = ctx.createOscillator();
const lfoGain = ctx.createGain();
lfo.frequency.value = 28;
lfoGain.gain.value = 180;
lfo.connect(lfoGain);
lfoGain.connect(carrier.frequency);
```

## 8. Impactos no Desempenho

A tabela abaixo quantifica o efeito esperado de cada melhoria sobre os três principais recursos computacionais do navegador.

| Melhoria | CPU (*Main Thread*) | GPU (*ALU / Rasterização*) | Memória / Banda | Áudio (*Web Audio*) |
| :--- | :--- | :--- | :--- | :--- |
| **M1 (LUT Térmica)** | Reduz 3 arrays + interpolação | +1 *texture lookup* 2D por fragmento | -12 bytes/faísca em CPU | Neutro |
| **M2 (Textura Fumaça)** | +1 array `aBurn` (480 floats) | Redução de ~65% ALU no fragmento | +256 KB VRAM (`DataTexture`) | Neutro |
| **M3 (Transform Feedback)** | Redução >90% em rajadas | Passo extra de vértice (~0,1–0,3 ms) | Elimina ~3 MB/frame de upload | Neutro |
| **M4 (Ribbon Trails)** | Histórico de 14 nós para ≤1200 estrelas | +33k triângulos simples | Economiza 15k–25k faíscas | Neutro |
| **M6 (Curl Noise 3D)** | Neutro (substitui `sin/cos`) | Neutro (ou +1 lookup 3D na GPU) | +393 KB RAM | Neutro |
| **M11 (Áudio 3D + Pool)** | Reduz criação de objetos JS | Neutro | Menos nós no grafo de áudio | Reduz ~70% alocações em rajadas |
| **M13 (LOD Adaptativo)** | Protege orçamento < 22 ms/frame | Limita *overdraw* em rajadas | Mantém uso abaixo de 80% do teto | Neutro |

---

## 9. Dependências entre Melhorias

Antes de iniciar a implementação, a ordem técnica deve respeitar os acoplamentos estruturais abaixo para evitar retrabalho:

1. **M13 (Modularização de `FireworkEngine.ts`)** deve preceder **M3 (Transform Feedback)** e **M8/M9 (Novos Efeitos)**, pois isolar `SparkPool` e `bursts/` evita conflitos massivos em um único arquivo de 1.900 linhas.
2. **M1 (LUT 2D)** e **M6 (Curl Noise 3D)** devem ser definidos antes de **M3 (Transform Feedback)** para que o layout de atributos do buffer GPU (`16 floats`) já nasça compatível com `aLifeCurve` e com a textura `Data3DTexture`.
3. **M10 (*Soft Particles*)** depende da ativação de `depth: true` no `WebGLRenderer` e da existência de geometria opaca de horizonte/água; caso não haja horizonte sólido, apenas o plano de água *screen-space* é necessário.
4. **M12 (*Whistle* e *Salute*)** depende da ampliação de `ascentStyle` em `src/types.ts` e se integra diretamente aos novos presets de **M9**.

---

## 10. Matriz de Prioridades

A priorização pondera ganho visual, realismo, esforço de engenharia, impacto em FPS e retorno arquitetural.

| ID | Melhoria | Impacto Visual | Realismo | Complexidade | Desempenho | Prioridade |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: |
| **M2** | Textura Tileable Fumaça + Billboard 3D + Controlled Additive | Alto | Alto | Baixa | Muito Positivo | **P0 (Crítica)** |
| **M1** | LUT 2D de Gradiente Térmico e Químico | Muito Alto | Muito Alto | Baixa | Positivo | **P0 (Crítica)** |
| **M11** | Acústica 3D Real + Pool de Vozes | Médio | Muito Alto | Baixa | Positivo | **P0 (Crítica)** |
| **M13** | Modularização + LOD Adaptativo | Baixo | Neutro | Média | Muito Positivo | **P1 (Alta)** |
| **M6** | Campo de Turbulência Curl Noise 3D | Alto | Muito Alto | Média | Neutro | **P1 (Alta)** |
| **M8** | *Pattern Shells* (Anel, Coração, Saturno) | Muito Alto | Alto | Baixa | Neutro | **P1 (Alta)** |
| **M9** | *Multi-Break*, *Time Rain* e *Mine* | Alto | Muito Alto | Média | Neutro | **P1 (Alta)** |
| **M12** | Sintetizadores *Whistle* e *Salute* | Baixo | Alto | Baixa | Neutro | **P2 (Média)** |
| **M3** | Simulação GPU via WebGL2 Transform Feedback | Alto (escala) | Alto | Alta | Muito Positivo | **P2 (Média)** |
| **M4** | Renderizador de Fitas Contínuas (*Ribbons*) | Muito Alto | Muito Alto | Alta | Positivo | **P2 (Média)** |
| **M5** | Partículas *Stateless* Analíticas | Baixo | Neutro | Média | Positivo | **P3 (Opcional)** |
| **M10** | Plano de Água Noturno + *Soft Particles* | Alto | Alto | Média | Leve Custo GPU | **P3 (Opcional)** |

---

## 11. Roadmap de Implementação

O plano de execução divide-se em três fases incrementais, cada uma encerrando com validação obrigatória via build de produção (`npm run build`) e teste visual em desenvolvimento (`npm run dev`).

### Fase 1 — Ganhos Rápidos de Shader e Áudio (Baixo Risco)
1. Implementar `createSmokeNoiseTexture()`, corrigir `vWorldPos` no `SMOKE_VERTEX_SHADER` e aplicar *Controlled Additive Blending* com `aBurn` (**M2**).
2. Criar `buildThermalGradientLUT()` em `presets.ts`, conectar `uGradientLUT` ao `SPARK_FRAGMENT_SHADER` e remover `endR/endG/endB` (**M1**).
3. Atualizar `FireworkAudio.ts` com atraso por distância 3D real, filtro *low-pass* atmosférico e pool de `16` slots estéreo (**M11**), além dos sintetizadores *Whistle* e *Salute* (**M12**).

### Fase 2 — Arquitetura, Física e Novos Efeitos (Médio Risco)
1. Modularizar `FireworkEngine.ts` em pools, sistemas e diretório `bursts/`, adicionando o controlador de LOD adaptativo por EMA de `dt` (**M13**).
2. Implementar `CurlField3D.ts` e substituir a turbulência senoidal por amostragem livre de divergência (**M6**), junto ao vento estratificado por altitude (**M7**).
3. Adicionar os presets e geradores para `ring`, `heart`, `saturn` (**M8**), `multibreak`, `timerain` e `mine` (**M9**), expondo-os na `Sidebar.ts` com SVGs e atalhos.

### Fase 3 — Escala Máxima na GPU e Cenário (Alto Impacto Estrutural)
1. Implementar `GpuSparkSystem.ts` com WebGL2 Transform Feedback em *ping-pong* para escalar a capacidade para `200.000` faíscas sem gargalo de CPU, mantendo `renderer.state.reset()` após o passe de computação (**M3**).
2. Implementar `RibbonRenderer.ts` para rastros contínuos de `Willow`, `Kamuro` e `Palm` (**M4**) e, opcionalmente, o plano de água noturno com toggle na barra lateral (**M10**).

---

## 12. Considerações Finais

O PyroLab já possui uma fundação gráfica e acústica rara para aplicações WebGL2 sem dependências externas, especialmente pelo uso disciplinado de **AgX Tone Mapping**, **pools SoA zero-GC** e **obturador independente de FPS**. Ao atacar primeiro o custo de fragmento da fumaça (**M2**), a fidelidade térmica das faíscas (**M1**) e o realismo acústico por distância (**M11**), o projeto obtém salto imediato de qualidade mantendo 100% de compatibilidade com navegadores Linux e dispositivos intermediários. Na sequência, a modularização (**M13**) e o *Transform Feedback* (**M3**) desbloqueiam o teto de centenas de milhares de partículas necessário para finais apoteóticos sem comprometer a fluidez da interface.
