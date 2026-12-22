---

description: "Lista de tarefas executáveis para a feature Iluminação Realista de Partículas e Explosões de Fogos"
---

# Tasks: Iluminação Realista de Partículas e Explosões de Fogos

**Input**: Documentos de design em `/specs/011-realistic-firework-lighting/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `quickstart.md`, `contracts/lighting-pipeline-contract.md`, `references/fireworks-lighting-reference.jpg`)

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/lighting-pipeline-contract.md`, `quickstart.md`

**Tests**: Incluídos — `plan.md`, `contracts/lighting-pipeline-contract.md` e `quickstart.md` especificam explicitamente testes automatizados de contrato GLSL e simulação determinística em Vitest (`tests/unit/shaders-contract.test.ts`, `tests/unit/realistic-firework-lighting.test.ts` e `tests/unit/scenario-and-camera.test.ts`).

**Organization**: Tarefas agrupadas por User Story (em ordem de prioridade P1 → P2) para permitir implementação incremental e validação independente de cada história. Toda a implementação concentra-se em `src/engine/` e `tests/unit/` (zero alterações em `src/ui/`, `src/show/FwFormat.ts` ou `src/mcp/` — `FR-012`).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos distintos, sem dependência mútua após os pré-requisitos explícitos)
- **[Story]**: User Story correspondente (`[US1]` a `[US5]`) — omitido em Setup, Foundational e Polish
- Todos os itens especificam caminhos exatos de arquivo e citam explicitamente `data-model.md` (`Entity.field`) para campos com restrições canônicas

## Path Conventions

- **Single project (Vite + TypeScript + Three.js + Vitest)**: `src/engine/`, `tests/unit/` na raiz do repositório
- Comandos com Node local: `PATH="$HOME/.local/node/bin:$PATH" npm test`, `npm run build`, `npm run typecheck:mcp`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Validar a linha de base atual da engine/testes e expandir a capacidade compartilhada de luzes dinâmicas antes da construção da infraestrutura de iluminação em duas fases.

- [X] T001 Executar verificação de linha de base (`npm test`, `npm run build`, `npm run typecheck:mcp`) conforme scripts em `package.json` para confirmar estado inicial verde
- [X] T002 Expandir `MAX_DYNAMIC_LIGHTS` de `10` para `24` em `src/engine/shaders.ts` e garantir sincronização do tamanho dos arrays uniformes de luz em `src/engine/SceneRenderer.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Infraestrutura compartilhada de agrupamento SoA em `SparkPool`, barramento uniforme de 24 luzes com `uLightMeta`/`uLightCount`, agregador zero-GC de partículas vivas (`ParticleLightAggregator`) e `LightManager` em duas fases.

**⚠️ CRITICAL**: Nenhuma User Story pode iniciar antes da conclusão desta fase.

- [X] T003 [P] Adicionar campos SoA de agrupamento de luz (`SparkPool.burstGroupId`, `SparkPool.lobeHint`, `SparkPool.spawnBurstGroupId`, `SparkPool.spawnLobeHint` conforme `data-model.md`), escopos `beginBurstGroup()`/`endBurstGroup()`/`setSpawnLobeHint()`, herança automática em `spawn()` e cópia no swap-remove `remove()` em `src/engine/pools/SparkPool.ts`
- [X] T004 [P] Adicionar uniforms compartilhados `uLightMeta` (`vec4[MAX_LIGHTS]`) e `uLightCount` (`int`), assinatura retrocompatível de `setDynamicLight()` com metadados opcionais (`cloudGain`, `areaRadius`, `hazeGain`), atualização de `uLightCount` em `clearDynamicLightsFrom()` e vínculo em `smokeMat` e `waterMat` conforme `contracts/lighting-pipeline-contract.md` em `src/engine/SceneRenderer.ts`
- [X] T005 [P] Implementar `ParticleLightAggregator` zero-GC com pool fixo de `ActiveBurstGroup` (`ActiveBurstGroup.active`, `ActiveBurstGroup.originX`, `ActiveBurstGroup.originY`, `ActiveBurstGroup.originZ`, `ActiveBurstGroup.visualScale`, `ActiveBurstGroup.isGroundEffect`, `ActiveBurstGroup.isMulticolor`, `ActiveBurstGroup.minVisibleY`, `ActiveBurstGroup.popEnergy`, `ActiveBurstGroup.popR`, `ActiveBurstGroup.popG`, `ActiveBurstGroup.popB`, `ActiveBurstGroup.popX`, `ActiveBurstGroup.popY`, `ActiveBurstGroup.popZ` conforme `data-model.md`) e acumuladores `Float32Array` pré-alocados de 96 sub-lóbulos para passe único O(N) sobre `SparkPool` em `src/engine/systems/ParticleLightAggregator.ts` (depends on T003)
- [X] T006 [P] Propagar `SparkPool.burstGroupId` e `SparkPool.lobeHint` (conforme `data-model.md`) das estrelas-mãe para faíscas de rastro em `emitTrailSparks()` e comportamentos secundários em `handleBehavior()` em `src/engine/systems/PhysicsSystem.ts` (depends on T003)
- [X] T007 [P] Receber e vincular os uniforms compartilhados `uLightMeta` e `uLightCount` em `skyMat` e `oceanMat` conforme `contracts/lighting-pipeline-contract.md` em `src/engine/scenarios/NightBeachScenario.ts` (depends on T004)
- [X] T008 Evoluir `LightManager` em `src/engine/systems/LightManager.ts` para gerenciar entradas tipadas com metadados (`DynamicLightEntry.x`, `DynamicLightEntry.y`, `DynamicLightEntry.z`, `DynamicLightEntry.r`, `DynamicLightEntry.g`, `DynamicLightEntry.b`, `DynamicLightEntry.falloff`, `DynamicLightEntry.cloudGain`, `DynamicLightEntry.areaRadius`, `DynamicLightEntry.hazeGain`, `DynamicLightEntry.priority` e `ResolvedLightSlot.x`, `ResolvedLightSlot.y`, `ResolvedLightSlot.z`, `ResolvedLightSlot.r`, `ResolvedLightSlot.g`, `ResolvedLightSlot.b`, `ResolvedLightSlot.falloff`, `ResolvedLightSlot.cloudGain`, `ResolvedLightSlot.areaRadius`, `ResolvedLightSlot.hazeGain`, `ResolvedLightSlot.priority` conforme `data-model.md`), unificar pulsos transientes, emissores sustentados de `ParticleLightAggregator` e foguetes em subida, e enviar até `MAX_DYNAMIC_LIGHTS = 24` slots para `SceneRenderer` (depends on T004, T005)
- [X] T009 Integrar ciclo de vida de `ParticleLightAggregator` em `src/engine/FireworkEngine.ts`: alocar `ActiveBurstGroup` em `handleDetonate()`, envolver geração do burst com `beginBurstGroup()`/`endBurstGroup()`, remover a antiga luz secundária estática de decaimento fixo, avançar `aggregator.step(dt)` em `stepSimulation()`, agregar e enviar luzes em `commitToRenderer()` e limpar o agregador em `clearPoolsInMemory()` (depends on T003, T005, T006, T008)

**Checkpoint**: Fundação pronta — 24 luzes dinâmicas com metadados e agregação contínua zero-GC de partículas vivas estão operacionais; todas as User Stories podem ser implementadas de forma incremental.

---

## Phase 3: User Story 1 - Reflexo vivo e iluminação sustentada das partículas no mar, espuma e areia (Priority: P1) 🎯 MVP

**Goal**: Entregar reflexo planar espelhado HDR dedicado a partículas (`PlanarReflectionPass`) com câmera espelhada segura para enquadramento off-screen, composição híbrida física por zona do mar (quebrado pelas ondas na arrebentação/costa e progressivamente mais contínuo no mar aberto), iluminação sustentada de área (24 luzes) na espuma e areia úmida, e paridade no plano opcional **"Reflexo / Horizonte"** do **"Fundo Preto"**.

**Independent Test**: No cenário **"Praia à Noite"**, disparar *Willow* dourada, *Peony* multicolorido, *Mine* baixa e *Strobe* verificando alargamento contínuo do reflexo com a copa, queda gravitacional, múltiplas cores por região, foco intenso sob partículas baixas e realce em espuma/areia; testar **"Reflexo / Horizonte"** em **"Fundo Preto"**; validar aprovação dos testes de contrato e unitários de US1 via `npm test`.

### Tests for User Story 1

> **NOTE: Escrever e validar que falham antes da implementação de US1**

- [X] T010 [P] [US1] Expandir contratos GLSL verificando `MAX_LIGHTS 24`, uniforms planares (`uReflSharpTex`, `uReflBlurTex`, `uReflViewProj`, `uReflUvScale`, `uHasReflTex`) em `BEACH_OCEAN_FRAGMENT_SHADER` e `WATER_FRAGMENT_SHADER`, e recorte `WATER_Y` em `FLASH_FRAGMENT_SHADER` conforme `contracts/lighting-pipeline-contract.md` em `tests/unit/shaders-contract.test.ts`
- [X] T011 [P] [US1] Criar testes unitários determinísticos de US1 validando energia luminosa sustentada por `>= 85%` da vida visível (`willow`, `kamuro`, `brocade`), descida do centroide, crescimento de `areaRadius`, intensidade mais alta sob partículas baixas e projeção da câmera espelhada `mirrorCamera` quando a câmera principal inclina para baixo (`pitchDeg = -25°`) em `tests/unit/realistic-firework-lighting.test.ts`

### Implementation for User Story 1

- [X] T012 [P] [US1] Adicionar recorte suave em `WATER_Y` (`uWaterEnabled`, `uWaterY`, `uSoftScale`) em `FLASH_VERTEX_SHADER`/`FLASH_FRAGMENT_SHADER` e implementar os shaders de blur separável anisotrópico de 2 passos (`PLANAR_BLUR_VERTEX_SHADER`, `PLANAR_BLUR_FRAGMENT_SHADER`) conforme `contracts/lighting-pipeline-contract.md` em `src/engine/shaders.ts`
- [X] T013 [P] [US1] Adicionar suporte a override temporário de `uWaterEnabled`/`depthTest` e sub-viewport opcional `(viewportW, viewportH)` alinhado a `uReflUvScale` durante o passe planar em `GpuSparkSystem.renderToTarget()` em `src/engine/GpuSparkSystem.ts`, garantindo alternância limpa de recorte `WATER_Y` e `depthTest` em `src/engine/RibbonRenderer.ts`
- [X] T014 [US1] Implementar `PlanarReflectionPass` (`PlanarReflectionState.mirrorCamera`, `PlanarReflectionState.reflViewProj`, `PlanarReflectionState.sharpTarget`, `PlanarReflectionState.blurTempTarget`, `PlanarReflectionState.blurTarget`, `PlanarReflectionState.uvScale`, `PlanarReflectionState.hasActiveContent` conforme `data-model.md`) com cálculo puro exportável da câmera espelhada off-screen (`syncMirrorCamera`), FBOs `HalfFloatType` pré-alocados, blur anisotrópico em 2 passos e salto completo em repouso em `src/engine/PlanarReflectionPass.ts` (depends on T012)
- [X] T015 [US1] Integrar `PlanarReflectionPass` em `src/engine/SceneRenderer.ts` (promover `flashMesh`, `sparkMesh` e `statelessMesh` para campos `private readonly`; executar pré-passe em `render()` sobre esses meshes, `ribbons.mesh` e `gpuSparks` ativo com sub-viewport `(activeW, activeH)` apenas quando `isSurfaceWaterActive()` e houver emissivos vivos; limpeza em `resize()` e `dispose()`) e vincular `uReflSharpTex`, `uReflBlurTex`, `uReflViewProj`, `uReflUvScale` e `uHasReflTex` em `waterMat` e `NightBeachScenario.oceanMat` em `src/engine/SceneRenderer.ts` e `src/engine/scenarios/NightBeachScenario.ts` (depends on T013, T014)
- [X] T016 [P] [US1] Evoluir `BEACH_OCEAN_FRAGMENT_SHADER` em `src/engine/scenarios/beachShaders.ts` com amostragem planar híbrida por zona do mar ancorando o ponto base de projeção em `y = WATER_Y` (`vec3(vWorldPos.x, WATER_Y, vWorldPos.z)` para compensar `getEarthDrop` e o declive da areia úmida antes do deslocamento pelas normais das ondas; `uReflBlurTex` esticado na arrebentação/costa transicionando progressivamente para `uReflSharpTex` nas águas abertas), resposta física à altura/distância das `uLightCount` luzes de área (`uLightMeta[i].y`) na espuma e areia úmida/seca, brilho borrado sutil na areia molhada e ombro HDR preservador de croma (depends on T015)
- [X] T017 [P] [US1] Evoluir `WATER_FRAGMENT_SHADER` em `src/engine/shaders.ts` para o controle **"Reflexo / Horizonte"** no **"Fundo Preto"** (`FR-008`) amostrar `uReflSharpTex`/`uReflBlurTex` via `uReflViewProj`/`uReflUvScale` junto com as `uLightCount` luzes de área sustentadas (depends on T015)

**Checkpoint**: User Story 1 (MVP) concluída e testável de forma independente — mar, espuma, areia e plano opcional de água refletem continuamente posição, largura, cores e altura das partículas acesas, inclusive com câmera 3D inclinada para baixo.

---

## Phase 4: User Story 2 - Iluminação realista em duas fases nas nuvens e no céu noturno (Priority: P1)

**Goal**: Substituir o portão implícito por `falloff` nas nuvens volumétricas da **"Praia à Noite"** por iluminação calibrada em duas fases (`uLightMeta[li].x` `cloudGain`): pico breve no clarão aéreo (`1.0`) seguido de brilho difuso sustentado (~25%–40%) proporcional às estrelas vivas e modulado por cintilação coletiva (*Strobe*), mantendo contribuição estritamente zero para foguetes em subida, morteiros de superfície e *Mine*.

**Independent Test**: Na **"Praia à Noite"**, disparar *Peony*, *Kamuro*, *Multi-Break*, *Strobe* e *Crackling*; confirmar zero iluminação nas nuvens durante a subida e em *Mine*, pico claro breve no estouro, brilho difuso suave (~25%–40%) sustentado enquanto a copa brilha, pulsações coerentes em *Strobe* e contraste preservado das estrelas; validar testes unitários e de contrato de US2 via `npm test`.

### Tests for User Story 2

- [X] T018 [P] [US2] Expandir contratos GLSL de `BEACH_SKY_FRAGMENT_SHADER` verificando `uLightMeta`, `uLightCount` e o uso explícito de `uLightMeta[li].x` no portão das nuvens mantendo preservados `uLightPos[li].w`, `MAX_LOCAL_FW`, `fwPosInvR2`, `odFw` e `beerDirect` conforme `contracts/lighting-pipeline-contract.md` em `tests/unit/shaders-contract.test.ts`
- [X] T019 [P] [US2] Adicionar testes unitários de US2 validando `cloudGain` de clarão aéreo, faixa `25%–40%` para copas sustentadas aéreas, bloqueio estrito (`cloudGain === 0`) para foguetes em subida, ignição de morteiro na superfície e `mine`, e modulação temporal coletiva de `strobe` em `tests/unit/realistic-firework-lighting.test.ts`

### Implementation for User Story 2

- [X] T020 [P] [US2] Atualizar o bloco de iluminação volumétrica das nuvens em `BEACH_SKY_FRAGMENT_SHADER` em `src/engine/scenarios/beachShaders.ts` para usar early-out por `uLightCount`, portão explícito `uLightMeta[li].x` (`cloudGain`), alcance ampliado por `uLightMeta[li].y` (`areaRadius`) e ombro HDR preservador de contraste que mantém as estrelas dos fogos sempre mais brilhantes que as nuvens iluminadas
- [X] T021 [P] [US2] Implementar avaliação da modulação real de cintilação (`flickerMode`, `flickerFreq`, `flickerPhase` no `elapsedTime` atual) para `strobe`/glitter e calibração de `ResolvedLightSlot.cloudGain` (conforme `data-model.md` e `contracts/lighting-pipeline-contract.md`, diferenciando copas aéreas sustentadas de `ActiveBurstGroup.isGroundEffect` conforme `data-model.md`) em `src/engine/systems/ParticleLightAggregator.ts`
- [X] T022 [US2] Calibrar `DynamicLightEntry.cloudGain` (conforme `data-model.md`) e cor aquecida de núcleo no clarão aéreo de detonação vs. bloqueio rigoroso de nuvens em `emitSurfaceLaunchFlash()` e foguetes ascendentes em `src/engine/FireworkEngine.ts` e `src/engine/systems/LightManager.ts` (depends on T021)

**Checkpoint**: User Story 2 concluída e testável de forma independente — nuvens volumétricas respondem em duas fases físicas sem piscadas durante a subida ou disparos de superfície (`Mine`).

---

## Phase 5: User Story 3 - Fumaça local e entorno imediato iluminados de dentro para fora pelas partículas (Priority: P1)

**Goal**: Iluminar continuamente a fumaça local de dentro para fora com relevo direcional 3D e cores fiéis às partículas próximas em ambos os cenários, diferenciando presença por cenário (discreta e 100% invisível sem luz no **"Fundo Preto"**; plumas ligeiramente mais encorpadas + bruma costeira atmosférica sutil acompanhando a copa aberta na **"Praia à Noite"**).

**Independent Test**: Disparar *Pistil*, *Saturn*, *Willow* e *Peony* multicolorido em **"Fundo Preto"** e **"Praia à Noite"**, pausar em `+1,5 s` após o estouro e confirmar iluminação local multicor contínua na fumaça, presença de bruma costeira sutil somente na praia e céu 100% preto puro no **"Fundo Preto"** assim que as estrelas apagam; validar testes de contrato e unitários de US3 via `npm test`.

### Tests for User Story 3

- [X] T023 [P] [US3] Expandir contratos GLSL verificando `SMOKE_FRAGMENT_SHADER` (`MAX_LIGHTS 24`, `uLightCount`, `uLightMeta`, espalhamento direcional e guarda `totalLight <= 0.002` `discard`) e a bruma costeira local via `uLightMeta[li].z` exclusivamente em `BEACH_SKY_FRAGMENT_SHADER` conforme `contracts/lighting-pipeline-contract.md` em `tests/unit/shaders-contract.test.ts`
- [X] T024 [P] [US3] Adicionar testes unitários de US3 validando diferenciação de volume/opacidade de fumaça por cenário (`black` vs. `night-beach`), calibração de `hazeGain` e extinção completa de luz na fumaça após o fim das partículas em `tests/unit/realistic-firework-lighting.test.ts`

### Implementation for User Story 3

- [X] T025 [P] [US3] Evoluir `SMOKE_VERTEX_SHADER` e `SMOKE_FRAGMENT_SHADER` em `src/engine/shaders.ts` para consumir `uLightCount` e `uLightMeta[i].y` (`areaRadius`) sobre os 24 slots com espalhamento direcional 3D sutil por pluma, preservando estritamente `if (totalLight <= 0.002) discard;` (`SC-007`)
- [X] T026 [P] [US3] Adicionar bruma costeira atmosférica sutil (espalhamento Mie local em torno das fontes com `uLightMeta[li].z` `hazeGain > 0` e `uLightMeta[li].y` `areaRadius`, atenuada pela altitude e limitada estritamente abaixo do limiar de bloom `<= 0.13`) exclusivamente em `BEACH_SKY_FRAGMENT_SHADER` em `src/engine/scenarios/beachShaders.ts`
- [X] T027 [P] [US3] Calibrar `DynamicLightEntry.hazeGain` e `ResolvedLightSlot.hazeGain` (conforme `data-model.md`) para clarões aéreos, partículas aéreas sustentadas, `mine` e foguetes em `src/engine/systems/ParticleLightAggregator.ts` e `src/engine/systems/LightManager.ts`
- [X] T028 [US3] Implementar diferenciação de fumaça física por cenário (`black` discreta atual vs. `night-beach` ~1.35x plumas e opacidade suave) em `src/engine/FireworkEngine.ts` sorteando as plumas extras da **"Praia à Noite"** após `BURST_REGISTRY[type]` (ou com sub-seed isolada para preservar geometria idêntica das estrelas entre cenários), e adicionar emissão sutil de fumaça nos rastros densos (`willow`, `kamuro`, `palm`, `brocade`, `mine`) apenas na **"Praia à Noite"** em `src/engine/systems/PhysicsSystem.ts` respeitando `MAX_SMOKE` e usando derivação determinística sem consumir `sp.rngState[i]` (preservando `skipRngDraws()` no fast-forward de `seekShowToTime()`) (depends on T025, T026, T027)

**Checkpoint**: User Story 3 concluída e testável de forma independente — fumaça iluminada de dentro para fora nas cores locais em ambos os cenários, bruma costeira fotográfica apenas na praia e céu preto 100% puro no **"Fundo Preto"**.

---

## Phase 6: User Story 4 - Fidelidade de iluminação para todos os 17 tipos de fogos, câmera lenta e profundidades (Priority: P2)

**Goal**: Garantir fidelidade espacial, cromática, temporal e de profundidade para todos os 17 tipos de fogos, todas as 11 paletas (incluindo cor livre hexadecimal), câmera lenta (`0,6 s–30,0 s`), eventos secundários (*Crossette*, *Crackling*, *Time Rain*, *Multi-Break*, *Mine*) e camadas de `250 cm` a `5000+ cm` (com supressão abaixo do horizonte curvo).

**Independent Test**: Montar e simular sequência contendo *Willow* esticada para `12,0 s`, camada próxima (`400 cm`) vs. alto-mar (`3500 cm`), fogos bicolores/multicoloridos (*Pistil*, *Saturn*, *Palm*, *Falling Leaves*) e *Crossette*/*Crackling*/*Time Rain*/*Multi-Break*/*Mine* em cor livre hexadecimal; validar todos os critérios via `npm test`.

### Tests for User Story 4

- [X] T029 [P] [US4] Adicionar testes unitários de US4 cobrindo os 17 tipos de fogos, as 11 paletas (incluindo `#38f2a8` e separação cromática espacial em `multicolor`, `pistil`, `saturn`, `palm` e `falling-leaves`), `willow` em câmera lenta `12,0 s`, atenuação por profundidade (`400 cm` vs. `3500 cm`), supressão abaixo do horizonte curvo e pulsos sincronizados de `crossette`, `crackling`, `timerain`, `multibreak` e `mine` em `tests/unit/realistic-firework-lighting.test.ts`

### Implementation for User Story 4

- [X] T030 [P] [US4] Expor hook `burstLighting` (`addPopPulse`, `beginSubBurst`) na interface `BurstContext` em `src/engine/bursts/index.ts` e conectá-lo ao `ParticleLightAggregator` em `src/engine/FireworkEngine.ts`
- [X] T031 [P] [US4] Marcar `SparkPool.spawnLobeHint` (conforme `data-model.md`) separando anel/ramos externos vs. núcleo interno e manter os núcleos primários de `burstPistil` (115 estrelas) e `burstPalm` (40 estrelas) em `SparkPool` mesmo com GPU-TF ativo em `src/engine/bursts/structural.ts`, e marcar `SparkPool.spawnLobeHint` (conforme `data-model.md`) entre anel e núcleo em `burstSaturn` em `src/engine/bursts/patterns.ts`
- [X] T032 [US4] Marcar `burstMine` como efeito de superfície (`ActiveBurstGroup.isGroundEffect` e `DynamicLightEntry.cloudGain` conforme `data-model.md`, mantendo iluminação contínua pelas 90 estrelas) em `src/engine/bursts/ground.ts` e injetar pulsos determinísticos e picos de estágio aéreo para `triggerCrossetteSplit`, `triggerCrackleBurst`, `triggerTimeRainPop` e `triggerNextMultiBreak` via `ctx.burstLighting` em `src/engine/bursts/secondary.ts` (depends on T030)
- [X] T033 [US4] Completar particionamento de sub-lóbulos cromáticos (`ActiveBurstGroup.isMulticolor`, `ActiveBurstGroup.visualScale`, `ActiveBurstGroup.minVisibleY` e `SparkPool.lobeHint` conforme `data-model.md`), aproximação das curvas térmicas (`curveId` 0–7 incluindo troca complementar `curveId = 4` e preservação de cor livre hexadecimal), acompanhamento exato de câmera lenta (`0,6 s–30,0 s`) e preenchimento/atualização de `ActiveBurstGroup.minVisibleY` via `computeVisibleHorizonFloorY()` para exclusão de partículas abaixo da superfície ou do horizonte curvo em `src/engine/systems/ParticleLightAggregator.ts` e `src/engine/FireworkEngine.ts` (depends on T030, T031, T032)

**Checkpoint**: User Story 4 concluída e testável de forma independente — todos os 17 fogos, 11 paletas, câmera lenta extrema e profundidades até alto-mar têm iluminação fisicamente coerente.

---

## Phase 7: User Story 5 - Coerência determinística no Planejador, Câmera 3D livre, Modo Teste, Play Show e cenas densas (Priority: P2)

**Goal**: Garantir fusão aglomerativa conservadora de energia sem piscadas em grandes finais (20+ fogos simultâneos), escalonamento automático suave (`AdaptiveLightingTier`) sem desligar reflexos nem interferir no scrubbing, determinismo bit-a-bit no Planejador (pausa, scrubbing, edição ao vivo, `previewSingleCue`), coerência 360° da Câmera 3D livre, paridade GPU-TF no Modo Teste e encerramento/reinício limpo em **Play Show + Loop**.

**Independent Test**: Executar clímax com 20–25 fogos simultâneos na **"Praia à Noite"**, testar scrubbing ida/volta e pausa confirmando luzes idênticas bit-a-bit, orbitar/inclinar a Câmera 3D livre, disparar rajadas no Modo Teste e rodar **Play Show** com **Loop** confirmando retorno integral ao escuro noturno e reinício após 3s; validar testes unitários e regressão via `npm test`.

### Tests for User Story 5

- [X] T034 [P] [US5] Adicionar testes unitários de US5 para fusão aglomerativa com `25+` fogos simultâneos (`activeSlots <= 24`, separação `sameCloudGate`, conservação de energia sem cortes abruptos), identidade bit-a-bit em `seekShowToTime` ida/volta, histerese de `AdaptiveLightingTier` sem desligar reflexo planar e retorno limpo de `FireworkEngine.isIdle()` em `tests/unit/realistic-firework-lighting.test.ts`, confirmando retrocompatibilidade preservada em `tests/unit/scenario-and-camera.test.ts`

### Implementation for User Story 5

- [X] T035 [P] [US5] Implementar fusão aglomerativa zero-GC conservadora de energia (`mergeToCapacity` respeitando separação `sameCloudGate`, média ponderada por luminância, expansão de `DynamicLightEntry.areaRadius`/`ResolvedLightSlot.areaRadius` e preservação de `DynamicLightEntry.priority`/`ResolvedLightSlot.priority` conforme `data-model.md`) em `src/engine/systems/LightManager.ts`
- [X] T036 [P] [US5] Implementar controlador de histerese `AdaptiveLightingTier` (`PlanarReflectionState.tier` e `PlanarReflectionState.uvScale` conforme `data-model.md`) ajustando apenas o viewport ativo do FBO sem realocação de texturas e sem nunca desabilitar o reflexo contínuo em `src/engine/PlanarReflectionPass.ts`
- [X] T037 [US5] Coordenar `AdaptiveLightingTier` entre `PlanarReflectionPass` (`uvScale`) e `NightBeachScenario` (`cloudSteps`) dentro de `SceneRenderer.updateScenario()` garantindo que o tier nunca avance durante `seekShowToTime` determinístico em `src/engine/SceneRenderer.ts` e `src/engine/scenarios/NightBeachScenario.ts` (depends on T036)
- [X] T038 [US5] Consolidar coerência determinística em `seekShowToTime()`, pausa, edição ao vivo (`previewSingleCue()`), renderização GPU-TF no passe planar em Modo Teste e encerramento/reinício limpo de `Play Show` + `Loop` (`isIdle()` intacto, zero luzes ou reflexos residuais em repouso) em `src/engine/FireworkEngine.ts` e `src/engine/SceneRenderer.ts` (depends on T035, T037)

**Checkpoint**: User Story 5 concluída — grandes finais com 20+ fogos, scrubbing determinístico, Câmera 3D 360°, Modo Teste e Play Show + Loop operam com fluidez, zero piscadas e 100% de paridade.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Auditoria final de invariantes (zero-GC, HDR + AgX, zero regressão em `.fw`/MCP/UI) e validação automatizada + visual completa segundo `quickstart.md`.

- [X] T039 [P] Auditar invariantes de zero alocações no loop crítico (zero `new`/arrays/objetos por frame) e preservação de `renderer.toneMapping = THREE.NoToneMapping` (HDR + AgX) em `src/engine/pools/SparkPool.ts`, `src/engine/systems/ParticleLightAggregator.ts`, `src/engine/systems/LightManager.ts`, `src/engine/PlanarReflectionPass.ts`, `src/engine/SceneRenderer.ts` e `src/engine/FireworkEngine.ts`
- [X] T040 [P] Executar suíte completa de validação automatizada (`npm test` cobrindo `tests/unit/fw-format.test.ts`, `tests/unit/mcp-server-tools.test.ts`, `tests/unit/show-playback.test.ts`, `tests/unit/scenario-and-camera.test.ts`, `tests/unit/shaders-contract.test.ts` e `tests/unit/realistic-firework-lighting.test.ts`; `npm run build`; `npm run typecheck:mcp`) conforme `specs/011-realistic-firework-lighting/quickstart.md`
- [X] T041 Executar o roteiro visual completo dos 6 cenários em navegador de `specs/011-realistic-firework-lighting/quickstart.md` comparando com `specs/011-realistic-firework-lighting/references/fireworks-lighting-reference.jpg`, ajustar eventuais calibrações finais e registrar o resumo da Feature 011 em `AGENTS.md` (depends on T040) — resumo da Feature 011 registrado em `AGENTS.md`; inspeção visual interativa pendente de execução em navegador pelo usuário via `./dev.sh` (sem browser CLI instalado no ambiente)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Sem dependências — inicia imediatamente (`T001` → `T002`).
- **Phase 2 (Foundational)**: Depende de Phase 1 — **BLOQUEIA** todas as User Stories (`T003`–`T009`).
- **Phases 3–7 (User Stories)**: Todas dependem da conclusão de Phase 2.
  - **US1 (P1 🎯 MVP)**, **US2 (P1)** e **US3 (P1)** podem avançar em ordem de prioridade (US1 → US2 → US3) ou em paralelo por desenvolvedores distintos (com leve coordenação em `src/engine/scenarios/beachShaders.ts` e `src/engine/shaders.ts`).
  - **US4 (P2)** depende de Phase 2 (e aproveita os ganhos de nuvem/bruma de US2/US3 na validação visual, mantendo testabilidade unitária independente sobre `ParticleLightAggregator` e `LightManager`).
  - **US5 (P2)** depende de Phase 2 e de `PlanarReflectionPass` (US1 — `T014`/`T015`) para a coordenação de `AdaptiveLightingTier` (`T036`–`T038`).
- **Phase 8 (Polish)**: Depende de todas as User Stories desejadas estarem completas (`T039`–`T041`).

### User Story Dependency Graph

```text
Phase 1 (Setup: T001–T002)
  └──► Phase 2 (Foundational: T003–T009)
         ├──► Phase 3: US1 [P1 MVP] — Reflexo planar + mar/espuma/areia/água (T010–T017)
         │       └──► Phase 7: US5 [P2] — Fusão 25+ fogos, Tier adaptativo, scrub/3D/Loop (T034–T038)
         ├──► Phase 4: US2 [P1] — Nuvens em duas fases + cloudGain (T018–T022)
         ├──► Phase 5: US3 [P1] — Fumaça direcional + bruma costeira (T023–T028)
         └──► Phase 6: US4 [P2] — 17 fogos, 11 cores, câmera lenta, profundidades (T029–T033)
                  └──► Phase 8 (Polish & Validação Final: T039–T041)
```

### Within Each User Story

- Escrever/atualizar testes de contrato e unitários primeiro (confirmando falha antes da implementação).
- Implementar shaders/estruturas puras antes da integração em `SceneRenderer` / `FireworkEngine`.
- Validar checkpoint independente (`npm test` + checagem visual da história) antes de avançar para a próxima prioridade.

---

## Parallel Execution Examples

### Phase 2 (Foundational)

```bash
# Onda 1 (arquivos distintos):
Task: "T003 [P] Adicionar campos SoA de agrupamento de luz em src/engine/pools/SparkPool.ts"
Task: "T004 [P] Adicionar uniforms uLightMeta/uLightCount em src/engine/SceneRenderer.ts"

# Onda 2 (após T003 e T004):
Task: "T005 [P] Implementar ParticleLightAggregator em src/engine/systems/ParticleLightAggregator.ts"
Task: "T006 [P] Propagar burstGroupId/lobeHint em src/engine/systems/PhysicsSystem.ts"
Task: "T007 [P] Vincular uLightMeta/uLightCount em src/engine/scenarios/NightBeachScenario.ts"
```

### User Story 1 (P1 🎯 MVP)

```bash
# Onda 1 — Testes (escrever primeiro e confirmar falha):
Task: "T010 [P] [US1] Contratos GLSL planares em tests/unit/shaders-contract.test.ts"
Task: "T011 [P] [US1] Testes unitários sustentados e mirrorCamera em tests/unit/realistic-firework-lighting.test.ts"

# Onda 2 — Preparação de shaders e clipping em paralelo:
Task: "T012 [P] [US1] Recorte WATER_Y em FLASH e shaders de blur planar em src/engine/shaders.ts"
Task: "T013 [P] [US1] Suporte planar em src/engine/GpuSparkSystem.ts e src/engine/RibbonRenderer.ts"

# Onda 3 (após T015) — Evolução paralela dos dois shaders de água:
Task: "T016 [P] [US1] Reflexo híbrido e área em src/engine/scenarios/beachShaders.ts"
Task: "T017 [P] [US1] Reflexo planar em WATER_FRAGMENT_SHADER em src/engine/shaders.ts"
```

### User Story 2 (P1)

```bash
# Onda 1 — Testes:
Task: "T018 [P] [US2] Contratos GLSL de nuvens em tests/unit/shaders-contract.test.ts"
Task: "T019 [P] [US2] Testes de cloudGain e Strobe em tests/unit/realistic-firework-lighting.test.ts"

# Onda 2 — Shader de nuvens e agregação Strobe em paralelo:
Task: "T020 [P] [US2] Iluminação volumétrica de nuvens em src/engine/scenarios/beachShaders.ts"
Task: "T021 [P] [US2] Modulação flicker/Strobe e cloudGain em src/engine/systems/ParticleLightAggregator.ts"
```

### User Story 3 (P1)

```bash
# Onda 1 — Testes:
Task: "T023 [P] [US3] Contratos GLSL de fumaça e bruma em tests/unit/shaders-contract.test.ts"
Task: "T024 [P] [US3] Testes de fumaça por cenário e hazeGain em tests/unit/realistic-firework-lighting.test.ts"

# Onda 2 — Shaders de fumaça/bruma e calibração de hazeGain em paralelo:
Task: "T025 [P] [US3] Fumaça direcional 24 luzes em src/engine/shaders.ts"
Task: "T026 [P] [US3] Bruma costeira local em src/engine/scenarios/beachShaders.ts"
Task: "T027 [P] [US3] Calibração de hazeGain em ParticleLightAggregator.ts e LightManager.ts"
```

### User Story 4 (P2)

```bash
# Onda 1 — Testes:
Task: "T029 [P] [US4] Testes dos 17 fogos, 11 cores, câmera lenta e profundidades em tests/unit/realistic-firework-lighting.test.ts"

# Onda 2 — Hook BurstContext e marcação de sub-lóbulos bicolores em paralelo:
Task: "T030 [P] [US4] Expor burstLighting em src/engine/bursts/index.ts e src/engine/FireworkEngine.ts"
Task: "T031 [P] [US4] Marcar lobeHint e núcleos primários em src/engine/bursts/structural.ts e src/engine/bursts/patterns.ts"
```

### User Story 5 (P2)

```bash
# Onda 1 — Testes:
Task: "T034 [P] [US5] Testes de 25+ fogos, scrub determinístico e tier em tests/unit/realistic-firework-lighting.test.ts"

# Onda 2 — Fusão aglomerativa em LightManager e histerese em PlanarReflectionPass em paralelo:
Task: "T035 [P] [US5] Fusão aglomerativa conservadora de energia em src/engine/systems/LightManager.ts"
Task: "T036 [P] [US5] Controlador AdaptiveLightingTier em src/engine/PlanarReflectionPass.ts"
```

---

## Implementation Strategy

### MVP First (Phase 1 + Phase 2 + User Story 1)

1. Concluir **Phase 1: Setup** (`T001`–`T002`)
2. Concluir **Phase 2: Foundational** (`T003`–`T009`) — desbloqueia toda a arquitetura de 24 luzes e agregação viva de partículas
3. Concluir **Phase 3: User Story 1** (`T010`–`T017`) — entrega o maior impacto visual imediato (reflexo planar vivo no mar/espuma/areia e plano de água)
4. **STOP and VALIDATE**: rodar `npm test` + `npm run build` e comparar visualmente com `references/fireworks-lighting-reference.jpg`

### Incremental Delivery

1. **MVP**: Setup + Foundational + **US1** (reflexo vivo e iluminação sustentada no mar, espuma, areia e água)
2. **Incremento 2**: **US2** (nuvens volumétricas em duas fases, zero vazamento em subida/`Mine`)
3. **Incremento 3**: **US3** (fumaça direcional iluminada de dentro para fora + bruma costeira diferenciada por cenário)
4. **Incremento 4**: **US4** (fidelidade total para 17 fogos, 11 paletas, câmera lenta até `30s` e profundidades até alto-mar)
5. **Incremento 5**: **US5** (fusão aglomerativa para 20+ fogos sem piscadas, escalonamento adaptativo suave, determinismo absoluto e Play Show + Loop)
6. **Fechamento**: **Phase 8** (auditoria zero-GC, validação completa `quickstart.md`, `AGENTS.md`)

---

## Notes

- Tarefas com `[P]` atuam em arquivos distintos e podem ser executadas em paralelo assim que os pré-requisitos explícitos estiverem concluídos.
- Todas as restrições canônicas de tipo/intervalo de campo são referenciadas diretamente a `data-model.md` (`Entity.field`) sem duplicação de prosa.
- Nenhum arquivo em `src/ui/`, `src/show/FwFormat.ts` ou `src/mcp/` é modificado nesta feature (`FR-012`).
- Commitar ao concluir cada fase/checkpoint após confirmar `npm test` e `npm run build` verdes.
