# Contract: UI, Interactive Dashed Bar, HUD Collapse & 3D Renderer

**Feature**: `010-launch-origin-depth`  
**Scope**: `src/ui/*`, `src/engine/*`, `src/audio/*`, `src/main.ts`, `src/style.css`.

## 1. Menu Clássico na `TopBar` (`src/ui/TopBar.ts`)

### Estrutura do Menu Dropdown `Arquivo ▾`
Substitui os 3 botões soltos (`Novo`, `Abrir .fw`, `Salvar .fw`) na direita da barra superior:

| Item | Ação / Callback | Atalho / Comportamento |
| :--- | :--- | :--- |
| **Novo** | `onNewShow()` | Proteção contra perda de alterações não salvas |
| **Abrir existente…** | `onOpenFile(file)` | Abre seletor `.fw` (ou file picker); confirmação se dirty |
| **Salvar** | `onSaveFile()` | Salva no handle atual se vinculado, ou abre diálogo/baixa `.fw` |
| **Salvar como…** | `onSaveFileAs()` | Sempre escolhe novo destino/nome de arquivo `.fw` |
| *(separador)* | — | — |
| **Configurações…** | `onOpenSettings()` | Abre `SettingsModal` com profundidade padrão do projeto |

- Acessibilidade: `role="menu"`, `role="menuitem"`, navegação `ArrowDown`/`ArrowUp`/`Home`/`End`/`Enter`/`Escape`, fechamento ao clicar fora e ao abrir outro popover (Cenários / MCP).

---

## 2. Modal de Configurações do Projeto (`src/ui/SettingsModal.ts`)

```ts
export interface SettingsModalCallbacks {
  onChangeProjectDepth(depthCm: number | null): void;
  onStartVisualProjectDepthDrag(): void;
  onClose?(): void;
}
```

### Elementos Obrigatórios
- Cabeçalho **Configurações do Projeto** + botão fechar (`×` / `Esc`).
- Indicador de modo atual: `Padrão automático ({effectiveCm} cm · {zona})` ou `Personalizado ({effectiveCm} cm · {zona})`.
- Legenda explicativa da escala: `Escala 1:10 (1 cm = 10 cm no cenário · 250 a 5000 cm)`.
- Campo numérico `cm` (`min="250"`, `max="5000"`, `step="10"`) com aplicação imediata ao confirmar (`change` / `Enter` / botão `Aplicar`).
- Botão principal **"Posicionar no palco (barra tracejada)"**: fecha o modal e ativa `LaunchDepthOverlay` para `{ kind: 'project' }`.
- Botão **"Usar padrão automático"**: limpa override do projeto (`onChangeProjectDepth(null)`).

---

## 3. Controle de Profundidade por Camada (`src/ui/TimelineView.ts`)

### Extensões em `TimelineViewCallbacks`
```ts
onChangeLayerLaunchDepth?(layerId: string, depthCm: number | null): void;
onStartVisualLayerDepthDrag?(layerId: string): void;
```

### UI no Cabeçalho da Camada
- Chip compacto discreto ao lado dos controles da camada:
  - Quando herdando do projeto: exibe ícone de profundidade + `Proj.` (tooltip: `Herdando profundidade do projeto (${effectiveCm} cm) — clique para configurar`).
  - Quando sobrescrita: exibe destaque sutil + `${configuredCm} cm` (tooltip: `Profundidade própria da camada: ${configuredCm} cm — clique para editar`).
- Ao clicar no chip, abre popover compacto ancorado à camada contendo:
  - Status (`Herdando do projeto · {effectiveCm} cm` ou `Personalizada · {configuredCm} cm`).
  - Input numérico em `cm` (`250..5000`, `step="10"`).
  - Botão **"Posicionar no palco (barra tracejada)"** → fecha popover e ativa `LaunchDepthOverlay` para `{ kind: 'layer', layerId }`.
  - Botão **"Herdar do projeto"** → `onChangeLayerLaunchDepth(layerId, null)`.

---

## 4. Modo Visual da Barra Tracejada (`src/ui/LaunchDepthOverlay.ts`)

```ts
export type DepthDragTarget =
  | { kind: 'project' }
  | { kind: 'layer'; layerId: string; layerName: string };

export interface LaunchDepthOverlayCallbacks {
  getProject(): ShowProject;
  projectSurfacePointToScreen(
    nx: number,
    depthCm: number
  ): { x: number; y: number; visible: boolean };
  screenToLaunchDepthCm(clientX: number, clientY: number): number | null;
  onLiveDepthChange(target: DepthDragTarget, depthCm: number | null): void;
  onModeChange(active: boolean): void;
}
```

### Comportamento Visual e de Interação
- Ao ativar `start(target)`:
  - Guarda `initialDepthCm: number | undefined` (para reverter integralmente em `Cancelar` / `Esc`).
  - Aplica `#app.depth-drag-active` recolhendo **100% da HUD** (`#top-bar`, `#sidebar`, `#sidebar-toggle`, `#timeline-dock`, `#sky-stage-overlay`, `#sandbox-return-btn`, `#launch-hint`).
  - Exibe barra flutuante compacta no topo com: rótulo do alvo, valor ao vivo em `cm` + zona (`Areia` / `Beira-mar` / `Mar próximo` / `Mar aberto` / `Alto-mar`), botão `Usar padrão` (projeto) ou `Herdar` (camada), `Cancelar (Esc)` e `Concluir (Enter)`.
  - Desenha em SVG de tela cheia a **barra tracejada (`stroke-dasharray: 14 10`)** projetada ao longo de 24 segmentos na superfície 3D real (`nx ∈ [0.04, 0.96]`), com alça central interativa (`⇅ Arraste para mais perto ou mais longe · {effectiveCm} cm`). Quando editando uma camada, exibe também uma linha tracejada muito sutil de referência na profundidade do projeto (se distinta).
  - Arrastar o ponteiro verticalmente na barra ou no canvas chama `screenToLaunchDepthCm(clientX, clientY)` (com fallback suave baseado em `deltaY` quando o raio está acima do horizonte) e atualiza a pré-visualização em tempo real; rodinha do mouse (`±20 cm`, `Shift`: `±100 cm`) e `ArrowUp`/`ArrowDown` (`±10 cm`, `Shift`: `±50 cm`) oferecem ajuste fino.
  - `Concluir` / `Enter`: mantém o valor atual e restaura a HUD.
  - `Cancelar` / `Esc`: restaura `initialDepthCm` e restaura a HUD.

---

## 5. Recolhimento Total da HUD no Modo Câmera 3D (`FR-017`)

- Quando `#app.camera-mode-active` está presente (tanto em `mode-builder` quanto em `mode-sandbox`), o CSS oculta `#top-bar`, `#sidebar`, `#sidebar-toggle`, `#timeline-dock`, `#sky-stage-overlay`, `#sandbox-return-btn`, `#sandbox-camera-btn`, `#sandbox-camera-reset-btn` e `#launch-hint`.
- Apenas `#camera-hud-pill` permanece visível (com dicas de controle, readout, `Redefinir câmera` e `Concluir (Esc)`).
- Em `src/main.ts`, `cameraController.setActive(true)` encerra/cancela `launchDepthOverlay` caso ativo, e `launchDepthOverlay.start(...)` desativa `cameraController` caso ativo.

---

## 6. Projeção 3D, Renderização e Engine (`SceneRenderer`, `FireworkEngine`, `RocketSystem`, `SkyStageOverlay`, `FireworkAudio`)

### `SceneRenderer`
```ts
public stageNormalizedXOnSurface(
  nx: number,
  planeZ: number
): THREE.Vector3;

public projectSurfacePointToScreen(
  nx: number,
  planeZ: number
): { x: number; y: number; visible: boolean };

public screenToLaunchDepthCm(
  clientX: number,
  clientY: number,
  fallbackDepthCm: number
): number | null;

public screenToStageNormalized(
  clientX: number,
  clientY: number,
  planeZ = 0
): StagePickResult; // passa a receber planeZ dinâmico da camada de destino!

public screenToSandboxTarget(
  clientX: number,
  clientY: number,
  preferredZ = 0,
  usesSurfaceOrigin = false
): { target: THREE.Vector3; bottomY: number };
```

### `FireworkEngine` & `RocketSystem`
- `CueLaunchOptions` ganha:
  - `launchDepthCm?: number` (se omitido, resolve padrão automático do cenário atual)
  - `usesClassicScreenBase?: boolean`
- `launchAtNormalizedPoint`:
  - Calcula `baseZ = launchDepthCmToWorldZ(depthCm)` e `visualScale = computeDepthVisualScale(depthCm)`.
  - Aplica jitter natural de morteiro proporcional moderado em Z (`±3.5 * clamp(visualScale, 0.8, 2.0)` em vez de `[-8, +5]` fixo em `z = 0`).
  - Calcula `startPos` via `stageNormalizedXOnSurface(resolvedTraj.launchX, targetZ)` quando `!usesClassicScreenBase` (para `night-beach` e profundidades customizadas), ou `getStageBottomWorldY(targetZ)` quando `usesClassicScreenBase` (`black` padrão).
  - Garante `minBurstY = startPos.y + Math.max(10, 10 * visualScale)` para foguetes e `mineY = startPos.y + 0.55` para `mine`.
  - Passa `visualScale` para `RocketSystem.launch` (escala de cabeça/rastro/wobble + clarão sutil de morteiro na superfície) e para `handleDetonate` (escopando `sparks.spawnSpatialScale`, `sparks.spawnOriginX/Y/Z`, `flashes`, `smoke`, `lights`, `stateless`, `ribbons` e `gpuSparks`).
- `seekShowToTime(visibleCues, targetTimeSec, forceRebuild, depthByTrackId?)` e `buildCuesSignature`:
  - Incluem o `scenario` ativo e o `effectiveCm` resolvido de cada cue na assinatura para reconstruir deterministicamente a cena sempre que a profundidade do projeto ou de uma camada mudar!

### `SkyStageOverlay`
- Passa a receber `resolveCueDepth(cue: ShowCue): ResolvedLayerLaunchDepth` e `resolveSkyDropDepth(): ResolvedLayerLaunchDepth`.
- Projeta cada marcador no `planeZ` da sua própria camada!
- Para o fogo selecionado, projeta a curva Bézier quadrática, a alça `Base X%` e a **linha-guia tracejada discreta** exatamente sobre a superfície real no `planeZ` efetivo daquela camada (desenhando apenas no Planejador; oculto no Play Show, Modo Câmera e Modo Arraste de Profundidade).

### `FireworkAudio`
- `onLaunch(pan, style, flightTimeSec?, dist3D?)`: usa `dist3D ?? 66` para calcular atraso suave, absorção de agudos (`computeAirAbsorptionHz`) e atenuação de distância real.
