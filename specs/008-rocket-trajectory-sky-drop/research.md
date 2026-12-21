# Phase 0 Research: Carregamento Instantâneo, Posicionamento no Céu e Controle de Trajetória dos Fogos

**Feature**: `008-rocket-trajectory-sky-drop` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

## 1. Eliminação de Tela Branca / FOUC na Abertura (US1)

- **Decision**: Mover o carregamento da folha principal `/src/style.css` diretamente para `<link rel="stylesheet" href="/src/style.css" />` no `<head>` de `index.html` (removendo `import './style.css'` de `src/main.ts`), adicionar um bloco inline `<style>` crítico mínimo em `<head>` (com `color-scheme: dark`, fundo `#000000`, reset de margens/SVGs e ocultação imediata de elementos inativos no modo planejador como `#sandbox-return-btn` e `#launch-hint`), restaurar `--timeline-height` via micro-script síncrono inline em `<head>` para evitar salto de altura, e declarar `optimizeDeps: { include: ['three', 'postprocessing'] }` em `vite.config.ts`.
- **Rationale**: Atualmente `index.html` não declara nenhum `<link rel="stylesheet">` nem `<style>` inline; o CSS só é injetado depois que `src/main.ts` baixa, analisa e executa todo o grafo de módulos ES (incluindo `three` e `postprocessing`). Em desenvolvimento local e em conexões mais lentas, o navegador pinta o HTML estático sem CSS sobre fundo branco por 1–3 segundos. O Vite processa `<link rel="stylesheet" href="/src/style.css" />` nativamente tanto em `vite dev` (servindo CSS imediatamente como render-blocking antes do primeiro frame) quanto em `vite build` (gerando e referenciando o CSS minificado com hash no `<head>`). O `<style>` inline garante `0 ms` de tela branca mesmo antes da resposta do stylesheet externo.
- **Alternatives considered**:
  - *Manter `import './style.css'` em `main.ts` e só esconder `#app` com `opacity: 0`*: eliminaria o texto cru mas ainda atrasaria o primeiro frame estilizado por 1–3s até o JS inteiro carregar, violando FR-002.
  - *Inlinar todos os 3.000+ linhas de CSS no `index.html`*: quebraria HMR limpo em dev e inflaria o documento HTML desnecessariamente quando `<link rel="stylesheet" href="/src/style.css">` + critical CSS de ~25 linhas já entrega 0 ms de FOUC com cache HTTP normal.

## 2. Geometria e Física de Trajetória Curva Independente + Balanço Lateral (US4, US5)

- **Decision**: Adotar uma **curva quadrática de Bézier acoplada ao progresso vertical balístico $u(t) = \frac{y(t) - y_0}{y_1 - y_0} \in [0, 1]$**, mantendo a parábola vertical balística existente $y(t) = y_0 + v_{y0} t - \frac{1}{2} g t^2$ inalterada e definindo a trajetória horizontal base como:
  $$x_{\text{base}}(t) = (1 - u)^2 x_0 + 2 u (1 - u) x_c + u^2 x_1, \quad x_c = x_0 + 0.5 \, H \, \tan(\theta)$$
  onde $H = y_1 - y_0$, $x_0$ é projetado a partir de `launchX` na base (`normalizedToWorld(launchX, 1.0, targetZ).x`), $x_1$ é `targetX`, e $\theta \in [-60^\circ, +60^\circ]$ é o ângulo de disparo em relação à vertical (`0°` = disparo reto para cima). Sobre essa curva aplica-se a oscilação lateral multiplicada por $\sin(\pi \cdot \text{progress})$ com amplitude `wobbleAmp = swayIntensity * MAX_SWAY_AMP_WORLD` (`MAX_SWAY_AMP_WORLD = 1.15`, logo `swayIntensity = 0` gera oscilação matematicamente zero).
- **Rationale**:
  1. Como o ponto de controle $P_1 = (x_c, \frac{y_0 + y_1}{2})$ está exatamente na altura média, a coordenada vertical da Bézier é linear em $u$, de modo que $\frac{dx}{dy}\big|_{u=0} = \frac{2(x_c - x_0)}{H} = \tan(\theta)$ com exatidão matemática — independente da duração de subida ou gravidade.
  2. O foguete sempre sai exatamente de $(x_0, y_0)$ no ângulo $\theta$ e detona exatamente em $(x_1, y_1)$ no instante `flightTime`, sem nunca escapar da tela em ângulos extremos (em $\pm 60^\circ$, o deslocamento médio do arco é $0.25 H \tan(60^\circ) \approx 0.433 H$, esteticamente expressivo e contido).
  3. A mesma curva quadrática $\langle P_0, P_1, P_2 \rangle$ é desenhada diretamente em SVG no `SkyStageOverlay` (`<path d="M x0 y0 Q xc yc x1 y1" />`), garantindo correspondência pixel-a-pixel entre a guia 2D do planejador e o rastro 3D do foguete!
  4. Arrastar a 3ª alça posicionada exatamente no ponto médio da curva $M = (0.25 x_0 + 0.5 x_c + 0.25 x_1, 0.5(y_0 + y_1))$ resolve diretamente $x_c = 2 x_{\text{mid}} - 0.5(x_0 + x_1)$ e $\theta = \text{clamp}(\text{atan2}(x_c - x_0, 0.5 H), -60^\circ, +60^\circ)$.
  5. Preserva integralmente os invariantes de `FireworkEngine.ts`: zero alocações no loop, determinismo por frame fixo (`FIXED_SIM_DT = 1/60`) e reconstrução instantânea em `seekShowToTime`.
- **Alternatives considered**:
  - *Aceleração horizontal constante no tempo $x(t) = x_0 + v_{x0} t + \frac{1}{2} a_x t^2$ com $v_{x0} = v_{y0} \tan(\theta)$*: como $v_{y0}$ depende da gravidade e da duração customizada (câmera lenta), o arco muda de forma quando o usuário estica o tempo de subida e pode extrapolar a largura da tela em $\pm 60^\circ$.
  - *Curva cúbica de Bézier com dois pontos de controle*: exigiria um 4º controle de ângulo de chegada que não foi pedido pelo usuário e complicaria UI e MCP.

## 3. Independência de Parâmetros Seed vs Manual e Módulo Puro Compartilhado (`src/show/RocketTrajectory.ts`)

- **Decision**: Criar um módulo puro `src/show/RocketTrajectory.ts` (sem DOM nem Three.js, compartilhado por UI, Engine, Diagnósticos e MCP) contendo `resolveCueTrajectory(cue)` e utilitários de amostragem/conversão da curva. Cada parâmetro autônomo (`launchX`, `launchAngleDeg`, `swayIntensity`) é opcional (`number | undefined`) em `ShowCue`:
  - `undefined` → modo automático (derivado deterministicamente de `cue.seed` por streams isolados `mixSeed32(seed ^ DOMAIN_SALT)`).
  - `number` finito → modo fixo manual (ignora completamente `cue.seed` para aquele parâmetro, inclusive `0` em ângulo ou balanço).
  - Faixas automáticas realistas (decisão Q3=A):
    - `autoLaunchX`: `clamp(cue.x + rand(-0.06, 0.06), 0.04, 0.96)`
    - `autoLaunchAngleDeg`: ângulo aproximado da linha `autoLaunchX → (cue.x, cue.y)` somado a jitter suave `rand(-8, +8)` e limitado a `[-18, +18]` graus
    - `autoSwayIntensity`: `rand(0.14, 0.38)` (correspondente a `0.16..0.44` unidades de mundo, fiel ao realismo atual do PyroLab)
  - Faixas manuais completas:
    - `launchX ∈ [0.04, 0.96]`
    - `launchAngleDeg ∈ [-60, +60]`
    - `swayIntensity ∈ [0, 1]` (exibido na UI como `0%..100%`)
- **Rationale**: Separar streams de RNG via `mixSeed32(seed ^ SALT)` por propriedade garante que fixar `launchX` não altere o sorteio automático de `launchAngleDeg`, `swayIntensity` ou o padrão de explosão. Centralizar em `src/show/RocketTrajectory.ts` garante paridade absoluta entre a curva desenhada no céu, os valores mostrados no inspetor/menu, a simulação 3D e o MCP.
- **Alternatives considered**:
  - *Guardar flags booleanas separadas (`launchXFixed: boolean`) além dos números*: redundante com campos opcionais `undefined` vs `number`, e mais propenso a estados dessincronizados. Com `number | undefined` no modelo e bitflags explícitos no `.fw` v4, o estado é impossível de corromper.

## 4. Visibilidade do Marcador Selecionado e Alças no Palco do Céu (US2, US4)

- **Decision**:
  1. Estender `isCueMarkerVisible(cue, layerVisible, playheadSec, isSelected = false)` em `src/show/FireworkTiming.ts` para retornar `true` sempre que `isSelected === true`, independentemente de `playheadSec` e de `layerVisible`.
  2. Em `SkyStageOverlay`, quando o bloco selecionado pertence a uma camada oculta (`!layerVisible`), aplicar classe `.hidden-layer` (opacidade/estilo esmaecido) e exibir `· Camada oculta` no rótulo do marcador (decisão Q4=A), sem alterar o filtro de camadas visíveis em `ShowPlayback` / `getVisibleShowCues`.
  3. Para o bloco selecionado com `hasRocketAscent(cue.type)`, renderizar uma camada SVG de guia de trajetória com a curva quadrática da base até a explosão e 3 alças arrastáveis:
     - **Alça de explosão** em `(cue.x * w, cue.y * h)` (existente)
     - **Alça de partida na base** em `(launchX * w, visibleBaseY)` posicionada logo acima da borda superior do `#timeline-dock` para permanecer sempre visível e clicável no modo planejador
     - **Alça de ângulo/curvatura** sobre o ponto médio da curva quadrática entre a base real `(launchX * w, h)` e `(cue.x * w, cue.y * h)`, exibindo o ângulo em graus (`+24°` / `Auto`)
  4. Disponibilizar controles numéricos/deslizantes de **Partida X**, **Ângulo (°)** e **Balanço (%)** — cada um com botão compacto de reset para `Auto (Seed)` — no **menu contextual (`CueContextMenu`)** e no **inspetor da timeline (`TimelineView`)** (com desabilitação/aviso "Sem subida" para `mine`).
- **Rationale**: Mantém o palco do céu limpo (mostrando a curva completa apenas para o fogo selecionado), evita que a alça de base fique encoberta atrás da timeline inferior e oferece tanto manipulação direta visual no céu quanto precisão numérica/reset no inspetor e menu contextual.
- **Alternatives considered**:
  - *Desenhar curvas para todos os fogos simultaneamente*: causaria poluição visual severa em salvas ou finales.
  - *Posicionar a alça de partida em `y = h - 10`*: ficaria escondida atrás da `#timeline-dock` (`height: 256px+`), impedindo o usuário de arrastá-la.

## 5. Arrastar e Soltar Fogos Diretamente no Céu (US3)

- **Decision**: Reaproveitar o sistema unificado de ponteiro de arraste já existente em `Sidebar.ts` (`onDragStart`, `onDragMove`, `onDragEnd`, `onDragCancel`), ampliando o roteamento em `src/main.ts` para reconhecer dois alvos de soltura no modo `builder`:
  1. Se o ponteiro está sobre `#timeline-dock` → comportamento atual de `TimelineView` (preview ghost na faixa/instante sob o ponteiro).
  2. Caso contrário, se o ponteiro está sobre a área livre do céu (fora de `#sidebar`, `#top-bar`, `#timeline-dock` e modais/menus) → ativar feedback visual dedicado em `SkyStageOverlay` (mira de alvo na posição do ponteiro + rótulo com nome, coordenadas e instante atual do cursor).
  3. Ao soltar sobre o céu: calcular `(nx, ny)` clampados a `[0.04..0.96] × [0.06..0.82]`, obter `startTime = snapTime(playheadSec, view.snapEnabled, view.zoomPxPerSec, altKey)`, chamar `store.findTrackForSkyDrop(startTime, durationSec)` (que percorre de cima para baixo apenas as faixas da **primeira camada visível** e cria nova faixa nela caso todas estejam ocupadas — decisão Q2=B; com fallback para `layers[0]` + toast discreto se todas estiverem ocultas), inserir o fogo via `store.addCue(...)` (que já seleciona o novo bloco e expande `durationSec` se necessário) e sincronizar a prévia do céu imediatamente.
- **Rationale**: Usa o mesmo gesto natural da biblioteca sem conflitar com o soltar na timeline nem com `FileDropOverlay` (que escuta drag nativo de arquivos `.fw`).
- **Alternatives considered**:
  - *Usar HTML5 Drag and Drop API nativa*: exigiria reescrever o drag de ponteiro já existente em `Sidebar.ts` e perde controle fino de ghost/hit-test no céu e suporte a `Alt` para bypass de snap.

## 6. Persistência `.fw` v4 e Paridade Total no MCP (US6)

- **Decision**:
  1. **Formato binário `.fw` v4 (`src/show/FwFormat.ts`)**: incrementar a versão gravada para `FORMAT_VERSION_V4 = 4`, mantendo leitura integral retrocompatível de v1, v2 e v3. Adicionar 3 bitflags de cue: `CUE_FLAG_CUSTOM_LAUNCH_X = 0x08`, `CUE_FLAG_CUSTOM_LAUNCH_ANGLE = 0x10`, `CUE_FLAG_CUSTOM_SWAY = 0x20`, seguidos opcionalmente pelos respectivos `Float64` apenas quando o bit correspondente estiver ativo. Assim `0` (balanço zero / ângulo `0°`) distingue-se inequivocamente de `undefined` (automático pela seed).
  2. **MCP (`src/mcp/createMcpServer.ts`, `src/mcp/ShowSession.ts`, `src/show/FireworkCatalog.ts`, `src/show/ShowDiagnostics.ts`)**:
     - `get_pyrolab_catalog`: expor limites de `launchX`, `launchAngleDeg` (`-60..60`), `swayIntensity` (`0..1`) e faixas automáticas da seed.
     - `add_cues`: aceitar `launchX`, `launchAngleDeg`, `swayIntensity` opcionais por item; suportar alocação automática sem especificar `layerId`/`trackId` usando a mesma semântica da primeira camada visível (`findTrackForSkyDrop`); para `mine`, ignorar `launchX`/`launchAngleDeg`/`swayIntensity` e retornar array `warnings` explicativo na resposta (decisão Q5=A).
     - `update_cues`: aceitar `launchX`, `launchAngleDeg`, `swayIntensity` como `number | null` (onde `number` fixa o valor manual e `null` restaura o campo individualmente para automático pela seed), retornando `warnings` se aplicado a `mine`.
     - `inspect_show`: incluir por cue os valores efetivos resolvidos (`launchX`, `launchAngleDeg`, `swayIntensity`) e os indicadores explícitos de modo (`launchXMode`, `launchAngleMode`, `swayMode`: `'auto' | 'fixed'`, além dos campos manuais quando fixos).
     - `LiveBridgeServer` + `McpBridgeClient`: já transportam `ShowProject` via serialização `.fw` (ou snapshot completo); com `.fw` v4 e `ShowStore.loadProject`, toda mutação MCP sincroniza automaticamente ao vivo no navegador.
- **Rationale**: Zero quebras em clientes MCP existentes (todos os novos campos são opcionais), zero quebras em arquivos `.fw` v1/v2/v3 e máxima ergonomia para a IA controlar ou resetar cada parâmetro isoladamente.
- **Alternatives considered**:
  - *Reutilizar versão 3 com novas flags*: arquivos gravados com flags novas seriam rejeitados por leitores estritos de v3 que validam `CUE_FLAGS_KNOWN_MASK = 0x07`. Incrementar para v4 mantendo leitura v1/v2/v3 segue exatamente o padrão já usado na migração v2 → v3.
