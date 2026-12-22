# Phase 0 Research: Ponto de Disparo Fixo e Profundidade em Cenários 3D

**Feature**: `010-launch-origin-depth`  
**Date**: 2026-12-21  
**Spec**: [spec.md](./spec.md)

## 1. Escala 1:10 em Centímetros (`cm`) e Geometria 3D da Cena

### Decision
Mapear a profundidade configurada pelo usuário em centímetros (`depthCm`, intervalo `[250, 5000]`) para a coordenada mundial `Z` do plano de disparo usando a relação linear exata:

```text
worldDistanceFromDefaultCamera = depthCm * 0.1      // 1 cm configurado = 10 cm (0.1 m) no mundo 3D
planeZ = DEFAULT_CAMERA_POSE.z - depthCm * 0.1      // DEFAULT_CAMERA_POSE.z = +66
depthCm = round((66 - planeZ) * 10)
```

### Rationale
- A câmera padrão do PyroLab (`DEFAULT_CAMERA_POSE`) fica em `(0, 17, 66)` olhando para `-Z` (`pitchDeg = +21°`, `FOV = 75°`), onde `1` unidade Three.js equivale a `1 metro` (`100 cm` reais).
- Com a escala **1:10** definida pelo usuário (`1 cm = 10 cm` no cenário):
  - `660 cm` → `66 m` à frente da câmera padrão → **`planeZ = 0.0`**, coincidindo exatamente com o palco clássico existente (paridade bit-a-bit no **Fundo Preto**).
  - `920 cm` → `92 m` → **`planeZ = -26.0`**, coincidindo exatamente com a linha d'água da **Praia à Noite** (`getNightBeachShoreZ(0) = -26.0`).
  - `1500 cm` → `150 m` → **`planeZ = -84.0`**, posicionando o padrão automático da **Praia à Noite** ~58 m além da arrebentação inicial (~85% na altura da tela padrão, bem no centro visual do mar noturno).
  - `250 cm` → `25 m` (`planeZ = +41.0`) na areia próxima; `5000 cm` → `500 m` (`planeZ = -434.0`) em alto-mar próximo ao horizonte (`ny ≈ 0.779`, abaixo do horizonte em `ny = 0.750`).
- Todos os valores são positivos, compactos (3–4 dígitos), intuitivos em mundo real e extensíveis a futuros cenários 3D (cidade, lago, montanha, estádio).

### Alternatives Considered
- **Escala 1:1 em `cm` (`2500`–`50000 cm`)**: rejeitada pelo usuário em favor da escala 1:10 por exigir números de 5 dígitos mais cansativos de digitar.
- **Deslocamento a partir da linha d'água com valores negativos**: rejeitada porque futuros cenários sem linha d'água (ex.: estádio ou cidade) não têm um marco natural de água.

---

## 2. Ancoragem na Superfície 3D Real e Projeção Horizontal Alinhada à Tela

### Decision
1. Em cenários com superfície 3D (`hasTerrainSurface = true`, como `night-beach`), todos os foguetes e efeitos de solo (`mine`) nascem na elevação real da superfície `surfaceY = getScenarioSurfaceY(scenario, worldX, worldZ)` (para `night-beach`, `getNightBeachSurfaceY(x, z)` retorna `WATER_Y = -2.0` sobre o mar e a inclinação exata das dunas/areia sobre a praia), eliminando o uso de `getStageBottomWorldY()` (que prendia o lançamento à borda inferior da janela).
2. No cenário `black` quando `source === 'scenario-default'` (`660 cm`), mantém-se `getStageBottomWorldY(targetZ)` para preservar 100% da aparência legada de todos os shows existentes.
3. A largura horizontal `4%`–`96%` (`launchX` e `x` do alvo) é projetada pelo frustum da `stageRefCamera` sobre o plano `z = planeZ`:
   - Para o alvo de explosão `(nx, ny)`: usa `normalizedStageToWorld(nx, ny, planeZ)` garantindo margem vertical segura `targetY >= surfaceY + minBurstClearance`.
   - Para a origem horizontal `launchX` na superfície real: calcula o ponto `(worldX, surfaceY, planeZ)` sobre o meridiano vertical de tela `ndcX = launchX * 2 - 1` intersectado com `z = planeZ` na altura da superfície (via solução analítica em 2 iterações sobre `getScenarioSurfaceY` para acompanhar a inclinação da areia), garantindo alinhamento pixel-a-pixel entre o overlay da barra tracejada/alça `Base X%` e o lançamento físico 3D.

### Rationale
- Em uma `PerspectiveCamera` inclinada `+21°` para cima, a projeção de um ponto em `ny = 1.0` tem distância radial diferente de um ponto em `ny = 0.85` (superfície do mar). Resolver o ponto exato na interseção `(meridiano ndcX, plano z = planeZ, altura surfaceY)` garante que `launchX = 50%` esteja exatamente no centro e `4%`–`96%` acompanhem toda a largura visível da tela naquela profundidade (conforme decisão Q4 = A).
- Manter o plano de explosão no mesmo `planeZ` da linha de disparo (com pequena variação determinística de morteiro `±3.5 m` em vez de `[-8, +5]` fixos em `z = 0`) garante foguetes subindo verticalmente acima da linha de disparo sob qualquer ângulo da câmera 3D.

### Alternatives Considered
- **Afastar apenas `startZ` mantendo `targetZ ≈ 0`**: rejeitada porque faz foguetes dispararem em diagonal sobre a cabeça do espectador quando vistos em 3D.
- **Largura física fixa em metros no mar**: rejeitada pelo usuário (Q4 = A) porque espremeria shows existentes para o centro do horizonte ao afastar a profundidade.

---

## 3. Escala Visual Compensada Suave (Cinematográfica) sem Alocações no Loop

### Decision
Introduzir uma função pura determinística `computeDepthVisualScale(depthCm: number): number`:

```text
ratio = (depthCm * 0.1) / 66.0           // 1.0 em 660 cm (clássico)
spatialScale = clamp(pow(ratio, 0.72), 0.50, 4.35)
```

Aplicar `spatialScale` de forma uniforme e **zero-GC** na camada de engine (`SparkPool`, `PhysicsSystem`, `RocketSystem`, `FireworkEngine`, `FlashPool`, `SmokePool`, `LightManager`, `GpuSparkSystem`, `RibbonRenderer`, `SceneRenderer.spawnStateless`), preservando a cinemática exata de todos os 17 tipos de fogos:

| Propriedade física/visual | Transformação com escala `s = spatialScale` | Invariante físico preservado |
| :--- | :--- | :--- |
| Offset inicial da partícula `(p - c)` | `× s` | Raio inicial proporcional |
| Velocidade inicial `(vx, vy, vz)` | `× s` | Diâmetro final proporcional no mesmo `maxLife` |
| Arrasto quadrático `quadDrag` | `÷ s` | Termo `quadDrag * \|v\|` 100% invariante em escala! |
| Arrasto linear `linDrag` | `× 1` | Decaimento exponencial invariante |
| Gravidade `gravScale` | `× s` | Arco parabólico (`Willow`, `Kamuro`, `Palm`) mantém proporção exata |
| Turbulência e `flutterAmp` | `× s` | Oscilação de `Falling Leaves` e dispersão coerentes |
| Tamanho de faísca / rastro (`size`, `shedSize`) | `× pow(s, 0.85)` | Estrelas nítidas sem virar bolhas borradas |
| Clarão (`flash`) e fumaça (`smoke` size/vel) | `× s` | Núcleo de explosão e nuvem de fumaça proporcionais |
| `falloff` da luz dinâmica (`LightManager`) | `÷ pow(s, 1.55)` | Reflexos na água e luz nas nuvens permanecem vívidos em alto-mar |
| Escala de subida do foguete (`headSize`, rastro, `wobbleAmp`) | `× pow(s, 0.80)` | Foguete claramente visível emergindo das ondas distantes |
| Clarão de lançamento na superfície (`RocketSystem`) | Flash curto no ponto `(startX, surfaceY, startZ)` | Feedback visual realista do morteiro na superfície do mar/areia |

### Rationale
- Em `660 cm` (`s = 1.0`), todas as multiplicações/divisões são identidade (`1.0`), garantindo **0% de regressão** nos shows clássicos.
- Em `1500 cm` (`s = 1.81`, padrão Praia à Noite), o tamanho angular aparente fica em ~80% do clássico; em `5000 cm` (`s = 4.30`, alto-mar), permanece em ~57% — grande, nítido e impressionante no céu, ao mesmo tempo em que a distância é inequivocamente percebida pela linha d'água próxima ao horizonte, reflexos deslocados, paralaxe 3D e áudio distante.
- Guardar `spatialScale` em um `Float32Array` pré-alocado no `SparkPool` garante que estágios secundários (`Crossette`, `Crackling`, `TimeRain`, `MultiBreak`) e emissão de rastros em `PhysicsSystem` herdem automaticamente a escala correta da bomba-mãe com **zero alocações no heap** e **zero alterações invasivas nos 17 geradores de explosão**.

### Alternatives Considered
- **Multiplicar cada um dos 17 arquivos em `src/engine/bursts/*` manualmente**: rejeitada por alto risco de inconsistência entre efeitos (ex.: esquecer `Crossette` ou `MultiBreak`) e manutenção frágil.
- **Escala `1.0` fixa (perspectiva estrita)**: rejeitada pelo usuário (Q2 = A) porque em alto-mar os fogos encolhem para ~13% do tamanho aparente.

---

## 4. Áudio Espacial Coerente com a Profundidade

### Decision
- Manter `computeDelay(dist3D)` e `computeAirAbsorptionHz(dist3D)` de `FireworkAudio.ts` para `onBurst`, `onSalute`, `onMineLaunch`, `onCrossetteSnap` e `onCracklePop` (que já usam `computeDist3D(cx, cy, cz)` real da câmera até o evento!).
- Estender `FireworkAudioEvents.onLaunch(pan, style, flightTimeSec?, dist3D?)` com parâmetro opcional `dist3D` (padrão `66`), aplicando `computeDelay(dist3D)` (suavizado para o tiro de morteiro), atenuação e absorção de altas frequências reais conforme a distância do ponto de partida na superfície 3D.

### Rationale
- Hoje `onLaunch` usava distância fixa `66`, fazendo o som de morteiro soar "colado ao ouvido" mesmo com a linha de disparo a 300 m no mar. Passar `dist3D` real fecha a coerência audiovisual de `FR-014` sem quebrar assinaturas existentes.

---

## 5. Menu Clássico de Arquivo/Configurações, Arraste Visual da Barra Tracejada e Recolhimento Total da HUD

### Decision
1. **Menu Clássico na `TopBar` (`Arquivo ▾`)**:
   - Substituir os botões soltos `Novo`, `Abrir .fw` e `Salvar .fw` por um botão dropdown clássico (`Arquivo ▾`) contendo: `Novo`, `Abrir existente…`, `Salvar`, `Salvar como…`, separador e `Configurações…`.
   - Para `Salvar` vs `Salvar como…`: suportar `File System Access API` (`window.showSaveFilePicker`) quando disponível no navegador (armazenando o `FileSystemFileHandle` atual para `Salvar` direto e sempre abrindo o seletor em `Salvar como…`), com fallback elegante via diálogo de nome de arquivo + download `.fw` em navegadores sem `showSaveFilePicker` (ex.: Firefox Linux).
2. **Modal de Configurações do Projeto (`SettingsModal.ts`) e Popover de Camada (`TimelineView.ts`)**:
   - Entrada numérica direta em `cm` (`250`–`5000`, `step="10"`, legenda clara da escala 1:10), botão de posicionamento visual no palco (`Posicionar no palco`), e ação de reset (`Usar padrão` no projeto / `Herdar do projeto` na camada).
3. **Modo Visual da Barra Tracejada (`LaunchDepthOverlay.ts`)**:
   - Ao entrar no modo visual (seja para o Projeto ou para uma Camada), aplica `#app.depth-drag-active` que oculta via CSS toda a HUD (`#top-bar`, `#sidebar`, `#sidebar-toggle`, `#timeline-dock`, `#sky-stage-overlay`, `#sandbox-return-btn`) preservando 100% do estado anterior da timeline e sidebar.
   - Renderiza em tela cheia a barra tracejada `- - - - - - - -` projetada em 3D sobre a superfície real (amostrando 24 pontos ao longo de `nx ∈ [0.04, 0.96]` em `z = planeZ` com `y = surfaceY(x, z)` e projetando pela câmera ativa), permitindo arrastar verticalmente com o mouse (raycast sobre o plano de superfície `y = WATER_Y` / terreno para mapear exatamente o ponteiro para `planeZ` → `depthCm`, com fallback vertical suave quando o raio aponta acima do horizonte ou olha de ângulos extremos).
   - Exibe barra flutuante compacta no topo (alvo em edição, leitura ao vivo em `cm`, `Usar padrão`/`Herdar`, `Cancelar (Esc)` que reverte o valor inicial, e `Concluir (Enter)` que confirma e restaura a HUD).
   - Ao editar uma camada, desenha uma segunda linha tracejada bem tênue mostrando a referência do Projeto quando diferente.
4. **Recolhimento Total da HUD no Modo Câmera 3D (`FR-017`)**:
   - Expandir as regras CSS de `#app.camera-mode-active` em `src/style.css` para ocultar `#top-bar`, `#sidebar`, `#sidebar-toggle`, `#timeline-dock`, `#sandbox-return-btn`, `#sandbox-camera-btn`, `#sandbox-camera-reset-btn` e `#launch-hint`, deixando apenas `#camera-hud-pill` visível (tanto no Planejador quanto no Modo Teste).
   - Garantir exclusividade mútua entre `CameraController3D` e `LaunchDepthOverlay` em `src/main.ts`.

### Rationale
- Na visão padrão da **Praia à Noite**, a areia e o mar ocupam os ~25% inferiores da janela — exatamente atrás da timeline dock. Ocultar a HUD via classe CSS no `#app` é instantâneo, sem layout thrashing, sem perda de altura da timeline ou scroll, e entrega a mesma experiência cinematográfica limpa nos dois modos espaciais (Barra Tracejada e Câmera 3D).

---

## 6. Evolução do Formato Binário `.fw` (v6) e Paridade MCP

### Decision
- Evoluir `FwFormat.ts` para `FORMAT_VERSION_V6 = 6` mantendo leitura integral de v1–v5:
  - Settings `flags`: novo bit `FLAG_CUSTOM_LAUNCH_DEPTH = 0x20`. Se ligado (v6), grava `float64 launchDepthCm` após o bloco opcional de câmera v5.
  - Layer `layerFlags`: novo bit `LAYER_FLAG_CUSTOM_LAUNCH_DEPTH = 0x04`. Se ligado (v6), grava `float64 launchDepthCm` logo após `layerFlags`.
- Expor `launchDepthCm` (e metadados resolvidos) no catálogo (`get_pyrolab_catalog`), `create_show`, `update_show_settings`, `manage_layer` (nova action `set_launch_depth` + suporte em `create`), `inspect_show` e `ShowDiagnostics`.
- A ponte ao vivo (`LiveBridgeServer` / `McpBridgeClient`) já transporta o binário `.fw` codificado/decodificado por `FwFormat.ts`, portanto herda sincronização bidirecional automática da profundidade de projeto e de todas as camadas ao atualizar para v6.

### Rationale
- Segue exatamente o mesmo padrão bitflag opcional provado nas versões v3 (seeds/cor livre), v4 (trajetória/balanço) e v5 (cenário/câmera), mantendo arquivos compactos, CRC-32 íntegro e 100% de retrocompatibilidade.
