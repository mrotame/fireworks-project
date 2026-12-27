# Research: Desempenho e Fluidez da Interface do Planejador

**Feature**: `022-ui-responsiveness-perf`  
**Date**: 2026-12-27

## Decisão 1 — Separação do palco 3D em 3 regiões de layout (`builder`)

- **Decision**: Estruturar o `#app` no modo `builder` em regiões de layout independentes usando CSS Grid (`top-bar`, `sidebar`, `stage-viewport` e `timeline-dock`). O `#fireworks-canvas` e o `#sky-stage-overlay` (além de overlays específicos do palco como `launch-depth-overlay` e `heatmap-overlay`) ficam dentro de `#stage-viewport`, que ocupa exclusivamente o espaço restante livre entre `top-bar`, `sidebar` e `timeline-dock` (sem barras pretas fixas). Nos modos `play-show` e `sandbox`, `#stage-viewport` expande para ocupar `100vw × 100vh`.
- **Rationale**: Elimina completamente a sobreposição animada entre o canvas WebGL e os 33 seletores com `backdrop-filter` da barra superior, sidebar e dock da timeline — removendo o custo contínuo de re-blurring pelo compositor em todo frame e reduzindo os pixels renderizados pela GPU durante edição.
- **Alternatives considered**:
  - *Apenas reduzir raio do `blur`:* alivia parcialmente, mas mantém o canvas animado atrás da HUD sendo recomputado a cada frame.
  - *Remover `backdrop-filter` mantendo canvas fullscreen:* muda o aspecto de vidro sem resolver o desperdício de pixels renderizados atrás dos painéis opacos.
  - *Letterbox 16:9 fixo no `#stage-viewport`:* descartado na clarificação (usuário escolheu preencher todo o espaço restante livre).
- **Ponto crítico identificado na leitura do código**: `SceneRenderer.ts` (linhas 1147, 1283–1284, 1388–1389, 1497–1498, 1525, 1560–1561, 1609–1610) e `SkyStageOverlay.ts` (linhas 156–157, 313) usam `Math.max(rect.width, window.innerWidth, 1)` e `Math.max(rect.height, window.innerHeight, 1)`. Ao mover o canvas para `#stage-viewport`, esses cálculos precisam usar `rect.width` / `rect.height` do próprio `#stage-viewport` (com fallback para `window.innerWidth/Height` apenas se `rect` for `0`), e subtrair `rect.left` / `rect.top` de `clientX` / `clientY`. Um `ResizeObserver` no `#stage-viewport` garante redimensionamento automático ao arrastar a timeline, recolher a sidebar ou redimensionar a janela.

## Decisão 2 — Notificações segmentadas no `ShowStore` (sem rebuild global)

- **Decision**: Introduzir um conjunto leve de **flags de mudança (`ShowChangeFlags`)** opcional no `ShowStore.emit(flags?)`, mantendo retrocompatibilidade total com listeners existentes (`(project, isDirty, changes) => void`). Mutações puras de `updateView()` passam flags exatas (`selection`, `playhead`, `zoom`, `snap`, `activeLayer`, `timelineHeight`), enquanto mutações autorais passam flags apropriadas (`authorial`, `structure`, `settings`, `audio`, `heatmap`) ou o default completo (`FULL_CHANGE`) para caminhos raros/estruturais (load, reset, undo/redo).
- **Rationale**: Hoje `store.subscribe` em `src/main.ts:3119` chama `timeline.render`, `layerTabs.render`, `skyOverlay.render`, `settingsModal.syncProject`, `refreshHeatmap` e `syncBuilderSkyToPlayhead(false)` em TODO `emit()`. Com `ShowChangeFlags`:
  - Mudança apenas de `selection`: atualiza classes `.selected` / `.primary-selected` nos blocos já montados, atualiza apenas o inspetor da timeline e `skyOverlay.render(project)`. **Não** chama `renderRuler`, `renderLanesAndClips`, `layerTabs.render`, `settingsModal.syncProject`, `refreshHeatmap` (a menos que escopo seja `selected`) nem `engine.seekShowToTime`.
  - Mudança apenas de `playhead`: usa caminho rápido (`timeline.setPlayheadFast`, `skyOverlay.updatePlayhead`) sem reconstruir DOM da timeline ou modal de configurações.
  - Mudança apenas de `timelineHeight`: não reconstrói clips nem régua nem céu 3D.
  - `settingsModal.syncProject`: só reconstrói o modal se ele estiver aberto **e** `changes.settings || changes.structure || changes.authorial` for verdadeiro (nunca em seleção/playhead/zoom/snap).
  - `mcpBridge.notifyManualEdit()`: só é chamado quando há mudança autoral (`changes.authorial || changes.settings || changes.structure || changes.audio`).
- **Alternatives considered**:
  - *Reescrever `ShowStore` com EventEmitter separado ou framework reativo:* desnecessário e arriscado; um parâmetro opcional `changes: ShowChangeFlags` é aditivo, zero-dependência e preserva 100% dos 553 testes unitários e contratos do MCP.

## Decisão 3 — Coalescing por quadro (`requestAnimationFrame`) para gestos contínuos

- **Decision**: Centralizar no `TimelineView` um agendador `rAF` único para `pointermove` dos gestos contínuos (`scrub`, `clipDrag`, `groupDrag`, `peakDrag`, `stretchDrag`, `audioTrimDrag`, `audioClipDrag`, `marqueeDrag`, `dockResizeDrag`). Durante o movimento, guarda-se apenas o último evento (`clientX`, `clientY`, `altKey`) e executa-se o handler no máximo 1 vez por quadro. Em `pointerup`/`pointercancel`, cancela-se o frame pendente e faz-se **flush síncrono** do último ponto antes de concluir o gesto.
- **Rationale**: Em mouses gaming (125–1000 Hz), `pointermove` dispara dezenas de vezes por quadro; sem `rAF`, cada evento chamava `onScrubPlayhead → store.updateView → render + seekShowToTime` (~98 ms cada). Coalescendo para 1 por frame + caminho rápido sem rebuild de DOM no scrub, o custo cai de ~100 ms/evento para poucos ms por frame.
- **Alternatives considered**:
  - *Throttle fixo com `setTimeout(16)`:* gera desalinhamento com vsync e jitter visual; `rAF` é nativo, zero-drift e alinha com a taxa real do monitor (60/120/144 Hz).

## Decisão 4 — Virtualização horizontal da régua e dos blocos da timeline

- **Decision**:
  - **Régua (`renderRuler`)**: calcular `[tStart, tEnd]` visíveis a partir de `scrollEl.scrollLeft`, `scrollEl.clientWidth`, `zoom` e uma margem (overscan) de `150 px` de cada lado. Criar `div.tl-tick` apenas para os passos dentro de `[tStart, tEnd]`. Re-renderizar a régua no `scroll` horizontal coalescido por `rAF` (e no zoom/resize/duração).
  - **Blocos (`renderLanesAndClips`)**: manter o mesmo layout horizontal (`canvasAreaEl` com largura total) e renderizar apenas os blocos cujo intervalo `[startPx, endPx]` intersecta `[scrollLeft - overscanPx, scrollLeft + clientWidth + overscanPx]` (garantindo sempre manter montado o bloco sob drag ativo ou foco se necessário). Como o `renderLanesAndClips` já limpa e repõe os filhos de cada `lane`, usar um `overscan` generoso (ex.: `300 px`) evita pop-in durante rolagem rápida e mantém um subconjunto pequeno de nós no DOM.
  - **Atualização incremental de seleção**: adicionar `timeline.updateSelectionFast(project)` que apenas alterna as classes `.selected` / `.primary-selected` nos nós `.tl-clip[data-cue-id]` presentes no DOM e atualiza o inspetor (`renderInspector`).
- **Rationale**: Reduz a régua de 1.411+ divs para ~40–120 divs visíveis (> 85% de redução) e evita recriar centenas de blocos fora da janela visível durante cliques, zoom ou edições. Re-render em `scroll` horizontal é coalescido por `rAF`.
- **Alternatives considered**:
  - *Virtualização em `<canvas>` 2D para a timeline:* reescrita enorme que exigiria reimplementar hit-testing, tooltips, drag handles, waveform, acessibilidade e estilos CSS — violaria simplicidade e risco zero de paridade visual.
  - *Reciclagem complexa de nós (Object Pool):* ganho marginal pequeno depois que apenas os ~20–60 blocos visíveis são renderizados por frame; pode ficar fora do escopo se o simples windowing já bater `SC-001` e `SC-002` com folga.

## Decisão 5 — Autosave leading-edge em Web Worker dedicado (com fallback)

- **Decision**: Criar `src/show/autosaveWorker.ts` (Web Worker módulo ESM carregado pelo Vite via `new Worker(new URL('./autosaveWorker.ts', import.meta.url), { type: 'module' })`) que reutiliza diretamente `encodeFwFile` (`src/show/FwFormat.ts`) e `writeSessionCache` (`src/show/SessionCacheStore.ts` — IndexedDB). O worker recebe `{ revisionAtStart, project, audioBlobs, schemaVersion, savedAt }`, executa o encode + CRC-32 + gravação no IndexedDB fora da main thread e responde `{ ok: true, revisionAtStart }` ou `{ ok: false, isQuotaError, errorMessage }`. Se `Worker` não estiver disponível (ex.: ambiente restrito/teste), recai de forma transparente para execução agendada fora do handler de clique (`setTimeout(0)`).
- **Rationale**: Preserva 100% do gatilho leading-edge após 2s de inatividade (garantindo a proteção contra F5 da feature 017) **e** remove integralmente os 27–73 ms+ de `encodeFwFile` (com áudios de 10–30 MB) e a serialização IndexedDB da thread principal da UI. Para evitar duplicação de 30 MB de `Uint8Array` entre main thread e worker a cada autosave, o worker pode manter em cache um mapa `assetId -> Uint8Array` e a main thread envia apenas os blobs novos/alterados (delta por `assetId` / `byteLength`).
- **Alternatives considered**:
  - *Remover leading-edge e usar apenas debounce trailing ~1s:* descartado na clarificação (usuário escolheu Opção A para manter proteção contra F5 imediato).
  - *Dividir `encodeFwFile` em chunks na main thread:* muito mais complexo e ainda consome tempo da thread da UI durante o clique/animação.
