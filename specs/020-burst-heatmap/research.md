# Research: Mapa de Calor de Explosões (feature 020)

## R1 — De onde vem o ponto de detonação (entrada do mapa)

**Decision**: O ponto de detonação de um cue é derivado da autoria pura, sem engine:
- Posição horizontal/vertical: `cue.x`/`cue.y` já são coordenadas normalizadas do palco (`SHOW_LIMITS.MIN/MAX_NORM_X/Y` — ShowTypes.ts:248–251). A trajetória (`resolveCueTrajectory`, RocketTrajectory.ts:146) e o balanço NÃO movem o ponto de EXPLOSÃO — afetam apenas a subida; a explosão ocorre no ponto clicado/autoral (invariante da feature 008: "detonar exatamente onde o usuário clicou"). Portanto o mapa usa `cue.x`/`cue.y` diretamente.
- Profundidade: cascata existente `resolveCueLaunchDepth` (LaunchDepth.ts:240) e `resolveCueBurstDepth` (BurstDepth.ts:131); o plano de explosão efetivo em cm é convertido para posição no eixo de profundidade da vista topo via `launchDepthCmToWorldZ` (LaunchDepth.ts:117) e normalizado contra os limites 250–100000 cm.

**Rationale**: Reaproveita 100% das resoluções determinísticas já testadas; zero duplicação de física; o mapa é função pura de `(project, scope)`.

**Alternatives considered**: (a) ler posições de partículas em voo na engine — rejeitado: dependente de frame/simulação, viola SC-002 e o requirement FR-001 ("sem depender da simulação em tempo real"); (b) integrar a Bézier de subida até o ápice — desnecessário: o alvo é exatamente `cue.x`/`cue.y`.

## R2 — Tempo de detonação para o filtro temporal (Q4)

**Decision**: `detonationSec = cue.startSec + estimateAscentDuration(cue.type, cue.y)` (FireworkTiming.ts:49). Para tipos sem subida (`mine`) a estimativa é 0 e o calor conta em `startSec` no ponto da base — coerente com o edge case da spec.

**Rationale**: `estimateAscentDuration` já é a mesma aproximação balística usada pela timeline/UI; determinística e pura.

**Alternatives considered**: tempo médio entre subida real medida na engine — rejeitado (não puro, não determinístico fora da simulação).

## R3 — Grade, suavização e normalização

**Decision**: Grade fixa `HEATMAP_GRID_W = 96 × HEATMAP_GRID_H = 54` para ambas as vistas (mesma resolução; o eixo Y da vista frontal mapeia `ny`, o eixo Y da vista topo mapeia profundidade normalizada). Acúmulo: cada cue deposita 1 na célula (com splat bilinear de raio ~2 células para suavização — decisão de implementação fina, testável por invariantes: soma conservada, simetria, monotonicidade). Normalização: `intensity = heat / maxHeat` (max = célula mais quente); escala de cores aplicada só na UI.

**Rationale**: 96×54 ≈ 5.184 células — reconstrução trivialmente < 100 ms para centenas de cues (SC-001) e resolução visual suficiente; fixa por vista evita configuração de usuário (Assumption da spec).

**Alternatives considered**: grade adaptativa ao bounding-box dos pontos — rejeitado para v1: quebraria a paridade fácil e a comparabilidade entre escopos; resolution configurável — fora do escopo.

## R4 — Escopo de visibilidade (Q3) e seleção (FR-006)

**Decision**: A função pura recebe `{ includeHiddenLayers?: boolean }`. UI: padrão `false` (somente camadas visíveis, `layer.visible`), com toggle no popover do heatmap ("Todas as camadas"). MCP: parâmetro opcional `includeHiddenLayers` (booleano estrito, default false). A seleção da timeline (`project.view.selectedCueIds`) tem PRIORIDADE sobre o escopo global quando não vazia, e ignora visibilidade de camada (cenário US2#3 — seleção é explícita do usuário).

**Rationale**: Reflete exatamente as respostas Q3/US2; um único parâmetro booleano cobre UI + MCP com validação estrita.

**Alternatives considered**: toggle apenas na UI sem paridade MCP — rejeitado: FR-009 exige "funcionalidade completa" via MCP.

## R5 — Superfície MCP: tool nova `get_heatmap`

**Decision**: Tool nova (contagem 19 → 20) com schema zod: `{ view?: 'front'|'top' (default 'front'), includeHiddenLayers?: boolean (default false), cueIds?: string[], timeRangeSec?: {start, end} }`. Retorno JSON: `{ view, grid: {width, height}, cells: [[x, y, heat], ...] (apenas heat > 0, ordenado), maxHeat, cueCount }` — esparsa para manter a resposta enxuta. `cueIds` com ids inexistentes → erro acionável listando os inválidos; janela temporal filtra pela detonação (R2); camadas de áudio excluídas sempre (FR-010). Guard de sessão idêntico às demais tools (`ShowSession`).

**Rationale**: Representação esparsa evita payload gigante no stdio; validação estrita segue o padrão McpDomainError com `hint`.

**Alternatives considered**: estender `inspect_show` — rejeitado: inspeção é diagnóstico leve; mapa é consulta de dados própria. Grade densa no retorno — rejeitada por tamanho.

## R6 — Overlay de UI e integração com main.ts

**Decision**: Novo `src/ui/HeatmapOverlay.ts`: elemento `<canvas>` posicionado sobre o stage (pointer-events: none), redesenhado somente quando (a) `store.subscribe` notifica mudança relevante (cues/camadas/seleção), (b) toggle/vista/escopo mudam — nunca no loop `animate`. Toggle na TopBar (botão discreto pt-BR "Mapa de calor") + popover com vista (Frontal/Topo) e escopo (Somente visíveis/Todas as camadas). `main.ts`: instanciar apenas em modo `builder` (`setAppMode`, main.ts:1715); esconder no recolhimento de HUD (`#app.depth-drag-active` / `#app.camera-mode-active` — mesmo mecanismo do modo Câmera 3D) e em sandbox/play-show. Sem entrada em `ShowStore`/undo: estado local do overlay (view/scope/toggle) é efêmero; a seleção usada vem de `project.view.selectedCueIds` (que já existe e é persistida no `.fw` como view state — não tocar).

**Rationale**: Zero custo por frame, zero mudança de formato, HUD recolhida intacta (FR-011), paridade web↔MCP garantida porque ambos chamam a mesma função pura de `src/show/BurstHeatmap.ts`.

**Alternatives considered**: desenhar via mesh Three.js dentro do EffectComposer — rejeitado: canvas 2D sobreposto é mais simples, não interage com HDR/bloom e não contamina o pipeline; persistir toggle/vista no `.fw` — rejeitado: spec declara estado efêmero de UI (Assumptions).

## NEEDS CLARIFICATION

Nenhum — todos os pontos foram resolvidos nesta rodada (Q1–Q5 respondidas na sessão de clarify).