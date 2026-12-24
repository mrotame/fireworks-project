# Contract: Interações de UI — Profundidade de Explosão e Alça de Escala (feature 015)

Normativo para `src/ui/SettingsModal.ts`, `src/ui/TimelineView.ts`, `src/ui/LaunchDepthOverlay.ts`, `src/ui/SkyStageOverlay.ts`, `src/style.css` e o wiring em `src/main.ts`. Complementa as convenções de UI do repo (drag-feedback compartilhado definido por `src/ui/Sidebar.ts`; recolhimento de HUD por classe em `#app`). Textos em pt-BR; estilo minimalista/discreto.

## 1. Configurações do projeto (`SettingsModal.ts`)

- Nova seção **"Profundidade de explosão"** espelhando a seção existente "Profundidade de disparo padrão" (verificada: `settings-depth-cm`, botões Aplicar/"Usar padrão", landmarks — `SettingsModal.ts` L69–L140):
  - Input numérico em `cm` (mesma faixa 250–100.000, step 10, escala 1:10 explicada na ajuda).
  - Botão **"Usar padrão"** ⇒ `burstDepthCm = null` (auto) — desabilitado quando já está em auto.
  - Landmarks de referência reutilizados (`LAUNCH_DEPTH_LANDMARKS`).
  - Botão **"Arrastar no palco"** ⇒ inicia a sessão de arraste com alvo `{ kind: 'project', plane: 'burst' }` (seção 3).
- Status pill mostra modo efetivo + zona (`describeLaunchDepthZone`) como o de partida.

## 2. Camada ativa (`TimelineView.ts`)

- Na barra da camada ativa (verificada: chip `.tl-layer-depth-btn` + `openLayerDepthPopover`, L1654–L1700/L335+), novo **chip de explosão** (ex.: `.tl-layer-burst-depth-btn`) exibindo `Ncm` (override próprio, classe `is-fixed`) ou `Exp.Jogo`/`Proj.` (herdando) — label final a fixar na implementação, mantendo o padrão do chip de partida.
- **Popover de explosão da camada** espelhando `.layer-depth-popover`: input `cm`, badge "Própria/Herdando", zona, botões **"Herdar do projeto"** (⇒ `burstDepthCm = null`) e **"Arrastar no palco"** (alvo `{ kind: 'layer', plane: 'burst' }`).
- Camadas de áudio (`kind === 'audio'`): chip/popover **não renderizam** (mesmo gate do chip de partida, L1673–L1681).
- Inspetor de cue em foco: leitura do fator de escala (`Explosão: 150%`) + botão de restauro para 100% (FR-008 "restauro em 1 clique nos controles do fogo").

## 3. Modo visual de arraste (`LaunchDepthOverlay.ts` generalizado)

- `DepthDragTarget` estendido com plano: `{ kind: 'project' | 'layer', plane: 'launch' | 'burst' }` (R7). Comportamento no plano `'burst'`:
  - Guia tracejada projetada no **plano do ar** (worldZ da explosão efetiva) via projeção de stage (`projectStageToScreen`/`screenToStageNormalized`), não na superfície.
  - Cartão flutuante compacto: alvo em edição ("Profundidade de explosão — Projeto/Camada X"), distância ao vivo em `cm` (format `formatLaunchDepthCm`), zona, `Cancelar`/`Esc` e `Concluir`/`Enter`.
  - Recolhimento total da HUD via a mesma classe `#app.depth-drag-active`; exclusividade mútua com o Modo Câmera 3D já vale.
  - Sessão de undo única por arraste + descarte net-zero (espelho exato do padrão `depthSession*` em `main.ts` L1082+, incluindo Cancelar sem entrada no histórico).
- O modo `'launch'` existente não muda comportamento (regressão vedada pelos testes manuais/quickstart).

## 4. Alça de escala no alvo selecionado (`SkyStageOverlay.ts`)

- `DragHandleKind` estendido com `'scale'` (L53). Renderização apenas no `.sky-marker.selected` e apenas em `builder` (nunca em play-show/sandbox — FR-012):
  - Ícone **seta diagonal dupla `↗↙`** (SVG inline nítido), região **superior direita** do marcador, cursor `nesw-resize`, área clicável ~24–28 px, cor herdada de `--marker-color` com acabamento escuro translúcido + realce no hover (FR-007).
  - `pointerdown` (botão esquerdo) inicia o arraste de escala (`draggingKind = 'scale'`, classe `.dragging-marker`); captura via `captureGestureEdit` no commit.
- **Durante o arraste** (estado transitório — §4 do data-model):
  - Círculo-guia centrado no fogo: raio em tela = `estimateBurstExtentM(type) * BURST_GUIDE_RATIO * escalaAtual` projetado no plano de explosão; estilização discreta (tracejado/fino, cor do marcador).
  - Pill com percentual ao vivo (`Explosão: 137%`).
  - Mapeamento radial: distância cursor→centro do fogo; escala = clamp(linear(dist), 25, 400) — mais longe ⇒ maior (FR-008/semântica das Assunções). Clamp nas bordas sem travar a UI (Edge Case).
  - O store NÃO é tocado durante o move.
- **No `pointerup`**: commit único `store.updateCue(cueId, { explosionScalePct })` dentro da captura de gesto; net-zero ⇒ descarte da captura (padrão existente).
- **Duplo clique** no ícone ⇒ `explosionScalePct = 100` (commit com undo).
- Múltipla seleção: a alça age somente no fogo manipulado/primário (Edge Case).
- Câmera 3D ativa / modo de arraste de profundidade: alça e círculo ocultos/suprimidos (mesma disciplina de `setCameraModeActive`, L218–L229).

## 5. Projeção e guias (FR-011)

- Marcadores, alvo, guia de trajetória e preview de drop passam a projetar no **plano de explosão efetivo** da camada do cue (`resolveCueBurstDepth(...).worldZ`) — hoje projetam no `worldZ` de launch depth (`SkyStageOverlay.ts` L132/L540). O ponto de **partida** (alça `launchX`, stem, guia tracejado da superfície) permanece no plano de partida; a curva-guia da trajetória passa a conectar origem (plano de partida) → alvo (plano de explosão) em 3D.
- Drop da biblioteca no céu: `resolveSkyDropDepth` resolve o plano de **explosão** da camada de destino (FR-011/Edge Case final).
- Acompanhamento em tempo real de câmera 3D e de mudanças de profundidade já vale pelo loop de `refreshLayout` existente.

## 6. Modo Teste e Play Show

- Modo Teste: nenhum ícone/círculo/guia; disparos livres usam a profundidade de explosão efetiva do projeto com escala 100% (FR-015).
- Play Show: verificação explícita de que nenhum elemento desta feature renderiza (FR-012) — o overlay de stage já é suprimido no modo apresentação; a alça nova herda a supressão.

## 7. Testes normativos

- Domínio puro: `tests/unit/burst-depth.test.ts` (cascata, sanitização, escala).
- UI/DOM sem harness no repo: validação via **gate de browser** (dev server + sessão nomeada, asserções de DOM programáticas como ground truth + screenshots com caminhos reportados) — convenção da skill `pyrolab-spec-workflow`/`references/browser-visual-gate.md`.