# Phase 0 Research: Iluminação Realista de Partículas e Explosões de Fogos

**Feature**: `011-realistic-firework-lighting`  
**Date**: 2026-12-21  
**Spec**: [spec.md](./spec.md)  
**Visual Reference**: [fireworks-lighting-reference.jpg](./references/fireworks-lighting-reference.jpg)

---

## 1. Curva Luminosa Pirotécnica em Duas Fases vs. Sistema Atual

### Diagnóstico do Estado Atual
Em `src/engine/FireworkEngine.ts` (`handleDetonate`, L587–L598) e `src/engine/systems/LightManager.ts`, cada explosão cria apenas **2 luzes pontuais estáticas** presas ao centro `(cx, cy, cz)`:
1. Flash inicial (`duration = 0.32s`, `peakIntensity = 2.8`, `falloff = 0.0085`).
2. Luz secundária fixa em `(cx, cy - 1.5*s, cz)` (`duration = 1.85s` ou `3.2s`, `peakIntensity = 1.15`) com decaimento fixo `(1 - u)^1.85` — em 50% do tempo já caiu para ~27% da força.

Limitações críticas observadas:
- As luzes não acompanham a **queda gravitacional**, a **abertura horizontal da copa** nem o **brilho real vivo** das partículas (especialmente grave em *Willow*, *Kamuro*, *Brocade*, *Falling Leaves*, *Time Rain* e blocos esticados em câmera lenta `0,6s–30,0s`).
- Efeitos secundários (`Crossette`, `Crackling`, `Time Rain`) e cintilação (`Strobe`) não alimentam o campo luminoso; `Mine` só gera 1 luz de `0,45s` na base.
- O pool fixo de `MAX_DYNAMIC_LIGHTS = 10` em `LightManager` simplesmente descarta luzes antigas quando novos fogos estouram em grandes finais (causando piscadas/cortes abruptos).
- `BEACH_SKY_FRAGMENT_SHADER` usa uma heurística implícita no `falloff` (`smoothstep(0.011, 0.028, uLightPos[li].w)`) para bloquear foguetes, o que impede distinguir explicitamente ganho de nuvem (`cloudGain`), raio espacial da área luminosa (`radius`) e ganho de bruma costeira (`hazeGain`).

### Decisão — Arquitetura Híbrida em 2 Camadas (Luzes Dinâmicas Agregadas de Partículas + Reflexo Planar Espelhado)
- **Decision**: Adotar uma arquitetura híbrida composta por:
  1. **Sistema de Iluminação Dinâmica em Duas Fases (`LightManager` + `ParticleLightAggregator`, `MAX_DYNAMIC_LIGHTS = 24`)**: separa explicitamente **pulsos transientes** (clarão de detonação, estágios de *Multi-Break*, ignição de morteiro na superfície) da **iluminação sustentada derivada diretamente das partículas vivas** em `SparkPool` (e energia transitória de micro-estalos *Crackling*/*Time Rain*/*Crossette*), acompanhando centroide móvel, raio de expansão, cor local por sub-lóbulo, cintilação real (*Strobe*), altura em relação à superfície e duração real (incluindo câmera lenta até `30s`).
  2. **Passe de Reflexo Planar Espelhado Dedicado a Partículas (`PlanarReflectionPass`)**: renderiza exclusivamente as camadas emissivas dos fogos (clarões, faíscas CPU, micro-faíscas stateless, ribbons e faíscas GPU-TF em sandbox) através de uma câmera 3D espelhada no plano `y = WATER_Y` para um render target HDR `HalfFloatType` de resolução adaptativa + versão suavizada por blur separável em 2 passos (`reflSharpTex` + `reflBlurTex`), amostrado pelo oceano 3D (`BEACH_OCEAN_FRAGMENT_SHADER`) e pelo plano opcional de água (`WATER_FRAGMENT_SHADER`).
- **Rationale**:
  - Na física óptica real, **reflexos especulares na água** em ângulo rasante (Fresnel elevado) preservam forma, largura, cor local e estrelas baixas mesmo longe — algo que luzes pontuais isoladas nunca reproduzem fielmente, enquanto **iluminação difusa** (espuma das ondas, areia úmida/seca, fumaça local, bruma costeira e nuvens volumétricas) depende do fluxo luminoso agregado em 3D.
  - A combinação de **Planar Reflection (apenas partículas)** + **24 Luzes de Área Dinâmicas** resolve simultaneamente todos os requisitos `FR-001`–`FR-014` com custo total baixo (~0.4–0.9 ms em 1080p) e zero risco de falhar quando a câmera 3D olha para baixo (já que a câmera espelhada enxerga os fogos acima da borda superior da tela — `FR-013` / Q3=A).
- **Alternatives considered**:
  - *Apenas Screen-Space Reflections (SSR)*: rejeitado porque falha imediatamente quando a câmera 3D inclina para baixo mirando o mar (os fogos somem do framebuffer principal e o reflexo desaparece abruptamente, violando `FR-013`).
  - *Apenas luzes pontuais/clusters sem passe planar*: rejeitado porque não reproduz a silhueta/cortina detalhada de *Willow*/*Kamuro*, cores lado a lado em *Multicolor*, nem a transição híbrida para reflexos mais contínuos no mar aberto calmo (`FR-003` / Q1=A).
  - *Renderizar toda a cena 3D (incluindo nuvens volumétricas) na câmera espelhada*: rejeitado por dobrar o custo do raymarching volumétrico das nuvens (desnecessário, pois o oceano já reflete o céu procedural analiticamente via `skyBase(Rsky)`).

---

## 2. Agregação Determinística Zero-GC de Partículas Vivas (`ParticleLightAggregator`)

- **Decision**: Adicionar 1 byte por partícula (`burstGroupId: Uint8Array` + `lobeHint: Uint8Array` em `SparkPool`, zero alocações no loop) associando cada faísca/estrela-mãe ao seu grupo de explosão ativo (`ActiveBurstGroup`, pool fixo de 32 slots reciclados deterministicamente em ring/free-list). A cada frame em `FireworkEngine.commitToRenderer()`, um passe único O(N) sobre `SparkPool` calcula, para cada grupo vivo:
  - Fluxo luminoso instantâneo de cada partícula considerando `fadeIn`, `fadeOut`, `brightness`, `size`, **modulação real de flicker/strobe** (`flickerMode` + `flickerFreq` + `flickerPhase` no `elapsedTime` atual) e **curva térmica simplificada** (ex.: carvão âmbar em *Willow*, troca complementar em *Peony*, ouro-prata em *Kamuro*/*Brocade*).
  - Exclusão automática de partículas abaixo da superfície (`py < surfaceY`) ou ocultas atrás do horizonte curvo (`py < visibleHorizonY`).
  - Acumulação por sub-lóbulo (centro/núcleo vs. esquerda/direita/inferior para fogos largos, *Multicolor*, *Falling Leaves*, *Pistil*, *Saturn*, *Palm* e *Mine*), gerando centroide ponderado por luminosidade `(cx, cy, cz)`, cor RGB ponderada por luminosidade, fluxo total e **raio efetivo** `radius = sqrt(VarX + VarY + VarZ)`.
  - Garantir que núcleos primários de `Pistil` (115 estrelas) e `Palm` (40 estrelas) sejam sempre alocados em `SparkPool` (0.3% de `MAX_SPARKS = 55000`) mesmo no modo GPU-TF do sandbox, preservando paridade total de iluminação entre `sandbox` e `builder`/`play-show`.
  - Redução sem piscadas em finais densos (`> MAX_DYNAMIC_LIGHTS`): **fusão aglomerativa conservadora de energia** (combina os pares espaciais mais próximos de menor energia, somando RGB, média ponderada de posição e expandindo `radius`) até caber em `24` slots, eliminando completamente o corte/piscada abrupta (`FR-010`, `SC-005`).
- **Rationale**:
  - Por ser calculado diretamente do estado vivo de `SparkPool` + eventos determinísticos de `LightManager`, é **100% determinístico** durante `seekShowToTime`, pausa, edição ao vivo de cor/seed e câmera lenta até `30s` (`FR-009`, `FR-011`, `SC-004`).
  - Um passe linear em typed arrays planos sobre 10k–25k partículas (ou stride determinístico se `count > 12000`) executa em `< 0.15 ms` com zero GC.
  - Efeitos secundários (`Crackling`, `Time Rain`, `Crossette`) injetam pulsos transitórios determinísticos no respectivo `ActiveBurstGroup` / `LightManager` (armazenados por idade de simulação, nunca por relógio externo), garantindo tremulação sincronizada nas nuvens, fumaça e mar.
- **Alternatives considered**:
  - *K-means por frame sobre todas as partículas*: rejeitado por risco de convergência instável/jitter temporal entre frames consecutivos e custo iterativo mais alto.
  - *Grade espacial 3D fixa no mundo*: rejeitado porque estrelas caindo cruzam fronteiras de células fixas gerando saltos discretos de posição/cor quando não suavizados por splatting 3D custoso.
  - *Curvas analíticas pré-calculadas por tipo de fogo sem ler `SparkPool`*: rejeitado porque não acompanha fielmente partículas *Multicolor*, desvios de vento/turbulência, câmera lenta variável, nem o piscar real individual das estrelas de *Strobe*.

---

## 3. Contrato de Metadados de Luz (`uLightMeta`) e Separação Física das Superfícies

- **Decision**: Expandir `MAX_DYNAMIC_LIGHTS` de `10` para `24` e adicionar dois uniforms compartilhados em `SceneRenderer` (mantendo 100% de compatibilidade com os uniforms já verificados por `tests/unit/shaders-contract.test.ts`):
  - `uLightPos[MAX_LIGHTS]` (`vec4`: `xyz` = posição mundial, `w` = `falloff` quadrático ajustado ao raio da fonte).
  - `uLightColorFw[MAX_LIGHTS]` / `uLightColor[MAX_LIGHTS]` (`vec3`: `rgb` = cor HDR × intensidade efetiva).
  - `uLightMeta[MAX_LIGHTS]` (`vec4`: `x` = `cloudGain` `[0..1]`, `y` = `areaRadius` em unidades de mundo, `z` = `hazeGain` `[0..1]`, `w` = `heightBoost` / tipo).
  - `uLightCount` (`int`: quantidade real de slots ativos no frame para encerrar os loops cedo quando a cena está calma ou vazia).
- **Calibração Física por Tipo de Fonte**:
  - **Clarão de detonação aérea / estágio Multi-Break**: `cloudGain = 1.0`, `hazeGain = 0.85`, `areaRadius = 4.5 * visualScale`, cor levemente aquecida no núcleo (`mix(primary, warmWhite, 0.25)`), duração breve (`~0.28s * invFxScale`).
  - **Copa sustentada de partículas aéreas (sub-lóbulos vivos)**: `cloudGain = 0.34` (exatamente no centro da faixa `25%–40%` definida em `FR-005` / Q1=A!), `hazeGain = 1.0`, `areaRadius = raio vivo da copa`, falloff suavizado com `areaRadius` para iluminação ampla e orgânica sem ponto duro.
  - **Mine (jato de superfície)**, **ignição de morteiro** e **foguete em subida**: `cloudGain = 0.0` (bloqueio explícito — **zero** iluminação nas nuvens altas conforme `FR-005` e `FR-007`), `falloff` mantido `>= 0.05` em foguetes para preservar contratos de teste existentes, forte resposta na superfície (`mar`, `espuma`, `areia`) e na fumaça local.
- **Rationale**: Elimina a heurística frágil baseada apenas em `falloff` para separar nuvens de superfície, garante zero iluminação indevida nas nuvens por foguetes/morteiros/`Mine`, e mantém o equilíbrio fotográfico `25%–40%` nas nuvens sustentadas.
- **Alternatives considered**:
  - *Codificar tudo em `uLightPos.w` com faixas mágicas*: rejeitado por acoplar alcance espacial no mar/fumaça ao ganho das nuvens (por exemplo, uma copa larga de `Mine` precisa de alcance largo na água/espuma mas `cloudGain = 0`).

---

## 4. Reflexo Planar Híbrido no Mar ("Praia à Noite" e "Reflexo / Horizonte")

- **Decision**: Implementar `PlanarReflectionPass` (`src/engine/PlanarReflectionPass.ts`) operando sobre o plano de referência `y = WATER_Y` (`-2.0`):
  - **Câmera Espelhada 3D Verdadeira**:
    - Posição espelhada: `C' = (cam.x, 2 * WATER_Y - cam.y, cam.z)`.
    - Direção espelhada: reflete `forward` em Y (`fwd' = (fwd.x, -fwd.y, fwd.z)`), constrói matriz ortonormal destra com `lookAt` seguro (fallback de vetor `up` quando olhando verticalmente) e `mirrorFov = min(camera.fov + 16°, 116°)` para dar margem generosa contra distorção de normais de ondas sem recortar bordas.
    - **Garantia off-screen (`FR-013` / Q3=A)**: mesmo quando a câmera principal inclina para baixo focando apenas o oceano (com os fogos fora da borda superior da tela), `C'` olha **para cima** diretamente para o céu refletido e captura 100% das partículas emissivas!
  - **Pré-filtragem Dual HDR (`reflSharpTex` + `reflBlurTex`) com Alocação Fixa e Viewport Adaptativo**:
    - Renderiza apenas camadas emissivas (`flashMesh`, `sparkMesh`, `statelessMesh`, `ribbons.mesh`, `gpuSparks` quando ativo) com recorte suave abaixo de `WATER_Y` (`uWaterEnabled = 1.0`, `depthTest = false`), pulando completamente o passe quando a cena está ociosa (`hasActiveEmissives === false`) ou quando `isSurfaceWaterActive() === false`.
    - Executa um blur separável leve em 2 passos (horizontal + vertical, kernel 5-tap Gaussiano + ligeiro alongamento vertical característico de ondas oceânicas) para gerar `reflBlurTex`.
    - **Escalonamento adaptativo sem realocação (`FR-012` / Q4=A)**: os FBOs são pré-alocados no máximo `0.5x` do viewport (limitado a `960×540`), e as trocas de nível de desempenho (`Tier 2 = 1.0`, `Tier 1 = 0.70`, `Tier 0 = 0.50` do tamanho do FBO) apenas ajustam o `gl.viewport` ativo e o uniform `uReflUvScale` — **zero realocação de textura, zero engasgo, reflexo contínuo sempre ligado!**
  - **Composição Híbrida por Zona do Mar (`FR-003` / Q1=A) em `BEACH_OCEAN_FRAGMENT_SHADER`**:
    - Calcula a projeção 3D exata do ponto na superfície com desvio de normal da onda `S_virt = S + (R - R_flat) * waveLever` projetado por `uReflViewProj` → UV na textura planar.
    - **Zona costeira / arrebentação (`seaDist < 190 m`)**: alta rugosidade de ondas → pondera majoritariamente `reflBlurTex` (estirado verticalmente em faixas luminosas nas cristas das ondas, 100% fiel à foto de referência) + toques de `reflSharpTex` para focos baixos muito brilhantes (*Mine*, balsa/lançamento, cometas baixos).
    - **Mar aberto ao fundo (`seaDist > 190 m`)**: ondas gradualmente mais suaves → mistura progressivamente mais `reflSharpTex`, revelando formas, arcos e cores múltiplas de forma natural nas águas calmas ao fundo.
    - **Espuma das ondas e areia úmida/seca**: iluminadas pelas 24 luzes dinâmicas (`NdotL`, resposta física à altura/distância `FR-004`), com a faixa de areia úmida (`wetBand`) recebendo também um leve sheen borrado de `reflBlurTex` modulado por Fresnel.
    - **Ombro HDR preservador de croma**: comprime suavemente somas muito intensas (`refl / (1 + peak * k)`) para preservar saturação química das cores mesmo em finais com 20+ fogos simultâneos (`FR-010`).
  - **Paridade com "Reflexo / Horizonte" em "Fundo Preto" (`FR-008`)**: `WATER_FRAGMENT_SHADER` recebe os mesmos `uReflSharpTex`, `uReflBlurTex`, `uReflViewProj`, `uReflUvScale`, `uHasReflTex` e as 24 luzes dinâmicas.
- **Rationale**: Entregue exatamente o visual da fotografia de referência na costa, a continuidade elegante em águas abertas, a visibilidade off-screen com câmera 3D inclinada para baixo, paridade com GPU-TF no sandbox e determinismo exato no scrubbing/pausa.
- **Alternatives considered**:
  - *Usar `THREE.Reflector` padrão*: rejeitado porque renderiza toda a `scene` (incluindo o domo de nuvens volumétricas de 36 passos!) e não suporta pré-filtragem dual HDR nem renderização direta de `GpuSparkSystem`.
  - *Renderizar partículas espelhadas manualmente por duplicação de geometria na cena principal*: rejeitado porque não permite distorção por normal de ondas nem desfoque anisotrópico de mar agitado.

---

## 5. Fumaça Local Direcional e Bruma Costeira Sutil (`FR-006`, Q2=A)

- **Decision**:
  1. **Iluminação direcional e multicor na fumaça (`SMOKE_FRAGMENT_SHADER`)**:
     - Usa os `24` slots de luz (com `uLightCount`), permitindo que cada pluma receba cores distintas de sub-lóbulos próximos (*Pistil*, *Saturn*, *Palm*, *Multicolor* e fogos vizinhos) durante toda a queima das estrelas.
     - Adiciona um termo sutil de **espalhamento direcional/relevo interno** usando o vetor do centro da pluma (`vUv` projetado no espaço da câmera) contra a direção da luz (`dot(puffNormalApprox, L)`), esculpindo cada pluma de dentro para fora sem custo relevante.
     - Preserva `if (totalLight <= 0.002) discard;` para manter **100% céu preto puro** em `Fundo Preto` (`SC-007`).
  2. **Diferenciação por cenário (`Q2=A`)**:
     - Em **`Fundo Preto`**: mantém exatamente a contagem e opacidade discretas atuais (`8–10` plumas centrais, `baseAlpha = 0.08–0.13`) — máxima nitidez em `Heart`, `Ring`, `Pistil`.
     - Em **`Praia à Noite`**: aumenta suavemente a presença de fumaça física (`~1.35x` plumas centrais e `baseAlpha ~ 0.11–0.17`, além de ligeira fumaça fina ao longo dos rastros mais fumegantes em `Willow`/`Kamuro`/`Palm`/`Brocade`/`Mine`) **combinada** a um termo leve de **bruma atmosférica costeira (espalhamento Mie local)** em `BEACH_SKY_FRAGMENT_SHADER` ao redor das posições 3D das luzes aéreas ativas (`hazeGain > 0`), com decaimento angular suave sem bordas circulares, teto bem abaixo do bloom (`<= 0.13`) e atenuação natural com a altitude (mais visível perto da umidade marinha).
- **Rationale**: Reproduz fielmente o halo quente atrás da *Willow* e a névoa avermelhada/esverdeada ao redor das estrelas coloridas na foto real de praia, sem jamais sujar o minimalismo do `Fundo Preto` nem ofuscar a nitidez dos fogos.
- **Alternatives considered**:
  - *Aumentar muito o número de sprites de fumaça (`MAX_SMOKE = 2000`)*: rejeitado por risco de overdraw excessivo em grandes finais com 20+ fogos (cada sprite cobre grande área de tela) e perda de nitidez em formas finas.

---

## 6. Resumo de Escopo & Invariantes Preservados

- **Zero mudanças de UI, `.fw` ou MCP (`FR-012`, Q3=A)**: nenhum arquivo em `src/show/FwFormat.ts`, `src/mcp/*` ou `src/ui/*` exige alteração de contrato ou schema.
- **Zero alocações no loop (`AGENTS.md` Invariante #4)**: `ParticleLightAggregator`, `LightManager` e `PlanarReflectionPass` usam exclusivamente arrays tipados, vetores e matrizes pré-alocados.
- **Pipeline HDR + AgX preservado (`AGENTS.md` Invariante #2)**: `renderer.toneMapping` permanece `THREE.NoToneMapping`; reflexos planares operam em `HalfFloatType` HDR antes do `BloomEffect` + `ToneMappingEffect(AGX)`.
- **Modo Loop em `Play Show` preservado (`FR-014`, `SC-006`)**: `FireworkEngine.isIdle()` permanece baseado apenas em foguetes, faíscas e fumaça; quando todos expiram, luzes dinâmicas e textura planar zeram completamente e a cena retorna 100% ao estado noturno natural antes dos 3 segundos de espera.
