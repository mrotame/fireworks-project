# Research & Technical Decisions: Construtor de Shows Pirotécnicos (Show Builder)

**Feature**: `003-show-builder` | **Date**: 2026-12-20

## 1. Formato Binário Proprietário `.fw` (FR-014 a FR-019)

- **Decision**: Implementar um contêiner binário proprietário little-endian nativo (`src/show/FwFormat.ts`) utilizando `ArrayBuffer`, `DataView`, `TextEncoder`/`TextDecoder` e soma de verificação **CRC-32 (IEEE 802.3)** sem dependências externas.
- **Rationale**:
  - Atende integralmente ao requisito de formato binário compacto proprietário (assinatura mágica `"PYFW"`, versão `uint16 = 1`, flags `uint16`, tamanho do payload `uint32`, checksum CRC-32 `uint32`, carga binária tipada e sentinela final `"FWEN"`).
  - Compactação natural sem overhead de chaves textuais (~28 bytes por evento pirotécnico; um show com 100 eventos ocupa ~3–4 KB).
  - Detecção imediata de arquivos truncados, corrompidos, adulterados ou de formato estrangeiro antes de alterar qualquer estado do editor (`FR-018`).
  - Zero novas dependências no `package.json`, mantendo bundle enxuto e 100% testável em Vitest (Node + browser).
- **Alternatives considered**:
  - *JSON envelopado com extensão `.fw`*: Rejeitado na clarificação (Q2/Session 2026-12-20) em favor de formato binário proprietário compacto e protegido contra edição acidental.
  - *MessagePack / CBOR via biblioteca externa*: Rejeitado para manter zero dependências externas extras e controle absoluto sobre versionamento e validação estrita de enums/limites.

## 2. Coordenadas Espaciais Normalizadas Independentes de Resolução (FR-005, FR-019)

- **Decision**: Armazenar a posição espacial 2D de cada evento como coordenadas normalizadas `(x, y)` no espaço do canvas `[0.04, 0.96] × [0.06, 0.82]`, onde `(0, 0)` é o canto superior esquerdo do céu e `(1, 1)` é o canto inferior direito. Adicionar `FireworkEngine.launchAtNormalizedPoint(nx, ny, type, colorPalette)` projetando `(nx * canvasWidth, ny * canvasHeight)` via `SceneRenderer.screenToWorld(...)` e calculando `pan = clamp((nx * 2 - 1) * 0.8, -0.8, 0.8)`.
- **Rationale**:
  - Garante que um show salvo em monitor ultrawide ou janela pequena e reaberto em outra proporção (ou apresentado em tela cheia no `Play Show`) preserve fielmente a composição relativa do espetáculo sem fogos fora da tela.
  - Desacopla o arquivo `.fw` de dimensões em pixels (`window.innerWidth/Height`) e da geometria interna da câmera 3D.
  - Ao soltar um novo evento na timeline no modo Planejador, a posição padrão é atribuída dentro da zona visível central do céu acima da timeline e à direita da barra lateral (ex.: `x` distribuído suavemente em `[0.35, 0.72]`, `y` em `[0.22, 0.36]`), garantindo visualização imediata mesmo com a HUD aberta.
- **Alternatives considered**:
  - *Coordenadas 3D absolutas de mundo `(worldX, worldY, worldZ)`*: Rejeitado porque mudanças no aspect ratio da janela alteram o frustum horizontal da câmera perspectiva, podendo cortar fogos nas bordas em telas mais estreitas.
  - *Pixels absolutos*: Rejeitado pois viola diretamente `FR-019`.

## 3. Duração Proporcional de Blocos e Waveform Interna na Timeline (FR-024)

- **Decision**: Criar um módulo puro `src/show/FireworkTiming.ts` que modela a linha de vida temporal de cada um dos 17 tipos de fogos diretamente a partir dos parâmetros físicos reais de `RocketSystem.ts` e `src/engine/bursts/*.ts`, fornecendo:
  1. `estimateAscentDuration(type, ny)`: replica a fórmula balística de `RocketSystem` (`0s` para `mine`, `0.62s–1.32s` conforme altitude `ny` para os demais 16 tipos).
  2. `estimateTotalDuration(type, ny)`: soma tempo de subida + tempo real de dissipação das faíscas do efeito (de ~2,6s em *Mine* até ~5,6s em *Willow* e ~5,5s em *Kamuro*).
  3. `generateCueWaveform(type, ny, barCount)`: gera um vetor determinístico de barras normalizadas `[0.06 .. 1.0]` representando o envelope sonoro/energético do fogo (pulso de morteiro na esquerda, leve ruído de subida, pico principal dominante no instante exato da explosão, picos secundários em *Multi-Break*, *Crossette*, *Crackling* e *Time Rain*, e cauda decrescente até o fim do bloco).
- **Rationale**:
  - Atende exatamente ao esboço fornecido pelo usuário: cada bloco retangular tem largura proporcional à existência inteira do fogo na tela (`durationSec * pixelsPerSecond`), exibe forma de onda interna com pico claro no momento da explosão, adota a cor química escolhida e mostra ícone SVG + nome do fogo.
  - Permite alinhar explosões visualmente entre faixas diferentes mesmo quando os fogos possuem alturas e tempos de subida distintos.
  - O cálculo é 100% puro e determinístico (sem depender de renderização WebGL), viabilizando cache leve por bloco e fluidez com 100+ eventos na timeline (`SC-006`).
- **Alternatives considered**:
  - *Sintetizar áudio real offline (`OfflineAudioContext`) para cada bloco*: Rejeitado por custo alto de CPU/memória ao arrastar/zoomar 100+ blocos e por variar aleatoriamente a cada geração; o envelope analítico alinhado aos tempos físicos reais é instantâneo, nítido e 100% fiel ao instante da explosão.

## 4. Precisão de Reprodução, Modo Loop com Pausa de 3s Pós-Céu Limpo e Reset Limpo do Motor (FR-007, FR-013, SC-002)

- **Decision**:
  - Implementar `ShowPlayback` (`src/show/ShowPlayback.ts`) acoplado ao relógio monotônico do loop `requestAnimationFrame` (`dt` acumulado em alta precisão), varrendo eventos ordenados por `startTime` cujo intervalo `(prevTime, currentTime]` foi cruzado (incluindo `startTime === 0` no primeiro passo).
  - Adicionar `GpuSparkSystem.isIdle(elapsedTime)` (rastreando `maxEndTime = max(maxEndTime, elapsedTime + maxLife)` a cada `queueSpawn`, espelhando o padrão já usado em `statelessMaxEndTime` do `SceneRenderer`) e `GpuSparkSystem.reset()` (zerando os ping-pong buffers).
  - Expor `FireworkEngine.isIdle(): boolean` (verifica foguetes, faíscas CPU, faíscas GPU-TF, fumaça, clarões, ribbons e stateless todos em zero/expirados) e `FireworkEngine.reset(): void`.
  - No modo `Play Show` com `loopShow === true`: após disparar todos os eventos, entrar em `waiting-clear` até `engine.isIdle()` retornar `true`; então contar `3.0s` em `waiting-loop-delay` no céu escuro e reiniciar em `0.0s` automaticamente.
- **Rationale**:
  - Garante precisão de disparo de ~16 ms a 60 Hz (muito abaixo da meta `≤ 50 ms` de `SC-002`), inclusive para múltiplos fogos no mesmo instante exato.
  - Garante detecção exata do apagamento total da última faísca e fumaça tanto no modo GPU Transform Feedback quanto no fallback CPU (`?cpu=1`), cumprindo rigorosamente `FR-013`.
  - Garante céu limpo instantâneo ao parar `Play Preview`, sair de `Play Show`, alternar para `Modo Teste` ou carregar outro `.fw`.
- **Alternatives considered**:
  - *Agendamento por `setTimeout` por evento*: Rejeitado por drift temporal, dificuldade de pausa/scrubbing/cancelamento instantâneo e baixa precisão em abas ocupadas.
  - *Timer fixo para o fim do loop*: Rejeitado pois a clarificação especificou explicitamente aguardar todas as faíscas e fumaça se apagarem completamente e então esperar 3 segundos.

## 5. Proteção por Duplo `ESC` em Tela Cheia no Navegador (FR-009 a FR-012, Edge Cases)

- **Decision**: Implementar `DoubleEscGuard` (`src/show/DoubleEscGuard.ts`) como máquina de estados pura com janela de confirmação de `3000 ms` e deduplicação de `150 ms` entre eventos `keydown('Escape')` e `fullscreenchange` (quando `!document.fullscreenElement` ocorre sem saída programática).
- **Rationale**:
  - Em Chrome/Firefox/Linux, o primeiro `ESC` durante Fullscreen API frequentemente é consumido pelo navegador para sair do modo tela cheia nativo sem disparar `keydown` (ou disparando ambos quase simultaneamente).
  - Ao tratar a saída não programática de `fullscreenchange` como primeiro `ESC` (deduplicado com `keydown`), o aplicativo mantém `.mode-play-show` ativo (100% da HUD continua oculta, show continua tocando), exibe a mensagem discreta de confirmação por 3 segundos e só encerra o show e restaura a HUD no segundo `ESC` dentro dos 3 segundos.
  - Se o usuário não apertar `ESC` novamente em 3 segundos, a mensagem desaparece e o show segue ininterrupto sem expor a HUD.
- **Alternatives considered**:
  - *Ouvir apenas `keydown('Escape')`*: Rejeitado porque em tela cheia o navegador frequentemente suprime o primeiro `keydown('Escape')`, quebrando o requisito em navegadores reais.
  - *Keyboard Lock API (`navigator.keyboard.lock(['Escape'])`)*: Não é suportada no Firefox e tem restrições de segurança; pode ser usada apenas como melhoria opcional progressiva se disponível, mas a máquina de estados híbrida `keydown + fullscreenchange` garante funcionamento 100% consistente em Chrome e Firefox Linux.

## 6. Interação de Arraste (Sidebar → Timeline e Movimentação na Timeline) e Arquitetura de UI (FR-001 a FR-006, FR-023)

- **Decision**: Usar eventos Pointer (`pointerdown` / `pointermove` / `pointerup`) com um ghost visual flutuante customizado para arrastar fogos da barra lateral para a barra de timeline, para mover blocos horizontal/verticalmente entre faixas na timeline, para scrubbing na régua e para arrastar o marcador 2D no céu.
- **Rationale**:
  - Pointer Events funcionam de forma idêntica em Chrome e Firefox Linux, evitam as limitações visuais do HTML5 Drag-and-Drop nativo (ghost semi-transparente feio, restrições de `dataTransfer` durante `dragover` e dificuldade de detectar tecla `Alt` em tempo real para desativar snap).
  - Permite pré-visualizar em tempo real o bloco fantasma posicionado na faixa exata com snap magnético (ou livre segurando `Alt`) antes mesmo de soltar o botão do mouse!
  - Mantém cliques normais nos itens da barra lateral funcionando normalmente para selecionar o tipo ativo (útil tanto no `Modo Teste` quanto para pré-visualizar metadados na sidebar). Distingue clique vs. arraste por limiar de deslocamento (`> 6 px`).
- **Alternatives considered**:
  - *HTML5 Drag and Drop API (`draggable="true"`)*: Rejeitado pela inconsistência de `dragover` em Linux/Firefox, falta de controle fino do preview proporcional do bloco e dificuldade de combinar com tecla modificadora `Alt` em tempo real.
