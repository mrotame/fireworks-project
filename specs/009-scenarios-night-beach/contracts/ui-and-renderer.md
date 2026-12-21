# Contract: UI Controls, 3D Camera Controller & Renderer Pipeline

**Feature**: `009-scenarios-night-beach`  
**Scope**: Frontend UI components (`src/ui/*`) and 3D WebGL2 engine (`src/engine/*`).

---

## 1. Top Navbar Scenario Dropdown & Camera 3D Controls (`src/ui/TopBar.ts`)

### Callbacks added to `TopBarCallbacks`
```ts
onSelectScenario(scenario: ScenarioId): void;
onToggleCameraMode(active: boolean): void;
onResetCamera(): void;
```

### UI Elements & Interaction Contract
1. **Scenario Dropdown (`#tb-scenario-btn` + `#scenario-menu`)**:
   - Positioned cleanly in the top navbar right alongside transport/tools without crowding responsive half-screen (`16:9` half-width) layout.
   - Displays a subtle landscape/sky icon + active scenario name (`Fundo Preto` / `Praia à Noite`) + chevron (`aria-haspopup="listbox"`, `aria-expanded`).
   - Clicking opens the smoked-glass dropdown menu listing every entry from `SCENARIO_CATALOG` (title + short description + active checkmark).
   - Opening the scenario dropdown closes `#mcp-popover` (and vice versa) (`FR-018`).
   - Full keyboard support: `ArrowDown` / `ArrowUp` move highlight, `Enter` / `Space` selects, `Escape` / outside click closes without triggering editor shortcuts.
2. **Camera 3D Tool Trigger (`#tb-camera-btn`) & Reset (`#tb-camera-reset-btn`)**:
   - `#tb-camera-btn` (`aria-pressed`): toggles 3D Camera navigation mode ON/OFF (`Câmera 3D`).
   - `#tb-camera-reset-btn`: visible/enabled whenever `cameraMode === 'custom'` (or inside the floating camera HUD pill when camera mode is active) — 1-click reset to `DEFAULT_CAMERA_POSE` (`FR-013`).
   - Synchronized via `topBar.syncScenarioAndCamera(scenario, isCameraToolActive, isCustomCamera)`.

---

## 2. Sandbox Discrete Camera Toggle & Floating Camera HUD (`index.html` + `src/ui/CameraController3D.ts`)

- **Modo Teste (`sandbox`)**:
  - Next to `#sandbox-return-btn` (`← Voltar ao Planejador`), render a discrete matching pill button `#sandbox-camera-btn` (`Câmera 3D`) + conditional 1-click `#sandbox-camera-reset-btn` (`Reset`) — hidden in `builder` and `play-show` modes (`FR-009`, `FR-013`).
- **Floating Camera Mode HUD Pill (`#camera-hud-pill`, visible ONLY when Camera 3D mode is active and NOT in `play-show`)**:
  - Subtle smoked-glass bar near top-center below navbar showing:
    - Active indicator (`Modo Câmera 3D`)
    - Concise gesture legend (`Arrastar: girar · Dir./Shift: mover · Roda: zoom · WASD/QE: voar`)
    - 1-click **Redefinir câmera** button
    - 1-click **Concluir (Esc)** button to exit Camera 3D mode
- **Input Isolation Contract (`FR-014`)**:
  - While Camera 3D mode is active:
    - `SkyStageOverlay` receives `.camera-mode-active` (`visibility: hidden; pointer-events: none`) so markers/handles disappear cleanly for unobstructed framing.
    - Sandbox click-to-launch (`canvas` pointerdown) is bypassed by Camera 3D drag handlers.
    - Keyboard firework shortcuts (`1–0, Q–U`) are suspended while `WASD` + `Q/E` + Arrow keys continuously move the camera along its local right/forward/world-up axes (`update(dt)` inside the main RAF loop).
    - `Escape` exits Camera 3D mode cleanly.
  - While Camera 3D mode is inactive:
    - All drag/wheel/WASD camera listeners are inert; normal marker editing, sky dropping, sandbox firing, and firework shortcuts operate untouched.
- **Persistence Throttle**:
  - Camera transforms update `SceneRenderer.applyCameraPose(pose)` immediately every frame (60fps smooth).
  - Committing to `ShowStore.updateSettings({ camera })` fires on pointerup / wheel settle / keyup (or 180ms debounce) to avoid excessive DOM rebuilds during continuous movement while keeping `.fw` save & MCP bridge always up to date.

---

## 3. Sidebar "Reflexo / Horizonte" Override Contract (`src/ui/Sidebar.ts`)

```ts
public setScenarioWaterOverride(includedByScenario: boolean): void;
```

- When `includedByScenario === true` (`Praia à Noite`):
  - `#water-toggle` switches to an informational disabled state (`disabled = true`, `classList.add('scenario-included')`, label `"Oceano 3D (no cenário)"`, tooltip `"O cenário Praia à Noite já inclui oceano 3D e reflexos. Volte para Fundo Preto para controlar Reflexo / Horizonte manualmente."`).
  - Does NOT alter `settings.waterEnabled`.
- When `includedByScenario === false` (`Fundo Preto`):
  - `#water-toggle` re-enables and displays the preserved `settings.waterEnabled` state immediately.

---

## 4. `SceneRenderer` & `NightBeachScenario` Contract (`src/engine/`)

### `SceneRenderer` New Public API
```ts
public setScenario(scenario: ScenarioId): void;
public getScenario(): ScenarioId;
public applyCameraPose(pose: CameraPose): void;
public getCameraPose(): CameraPose;
public updateScenario(dt: number, emaDtMs?: number): void;

/** Fixed canonical stage mapping (independent of active viewing camera) */
public normalizedStageToWorld(nx: number, ny: number, planeZ?: number): THREE.Vector3;
public getStageBottomWorldY(planeZ?: number): number;
public worldToNormalizedStage(world: THREE.Vector3): { nx: number; ny: number };

/** Active viewing camera projections for SkyStageOverlay & sandbox */
public worldToScreen(world: THREE.Vector3): { x: number; y: number; visible: boolean };
public screenToStageNormalized(
  clientX: number,
  clientY: number,
  planeZ?: number
): { valid: true; nx: number; ny: number } | { valid: false; reason: 'behind-camera' | 'off-stage' };
public screenToSandboxTarget(clientX: number, clientY: number, preferredZ: number): {
  target: THREE.Vector3;
  bottomY: number;
};
```

### Rendering & Invariant Guarantees
- `WebGLRenderer({ depth: true, stencil: false, alpha: false, antialias: false })` with `renderer.toneMapping = THREE.NoToneMapping` and `EffectComposer({ frameBufferType: THREE.HalfFloatType })`.
- Strict `renderOrder`:
  - `-10`: `NightBeachScenario` sky dome (`depthTest: false, depthWrite: false`) — active ONLY when `scenario === 'night-beach'`
  - `-6`: `NightBeachScenario` 3D ocean/waves/beach mesh (`depthTest: true, depthWrite: true`) — active ONLY when `scenario === 'night-beach'`
  - `-1`: legacy `waterMesh` (`depthTest: false, depthWrite: false`) — active ONLY when `scenario === 'black' && waterEnabled`
  - `0..3`: `smokeMesh`, `flashMesh`, `ribbons`, `sparkMesh`, `statelessMesh` (`depthTest: false, depthWrite: false`) + `gpuSparkPass` unchanged!
- `isSurfaceWaterActive()` returns `scenario === 'night-beach' || waterEnabled` (controls `uWaterEnabled` particle clipping at `WATER_Y = -2.0` and `mine` elevation).
- `NightBeachScenario` shares the exact `lightPosUniform` / `lightColorUniform` arrays (`MAX_DYNAMIC_LIGHTS = 10`) already updated by `LightManager.upload()`.
- `uScenarioTime` advances monotonically every RAF frame regardless of `FireworkEngine` pause/scrub freeze, without affecting `FireworkEngine.isIdle()`.

---

## 5. `SkyStageOverlay` 3D Projection Contract (`src/ui/SkyStageOverlay.ts`)

- Accepts projection callbacks (`projectWorldToScreen`, `screenToStageNormalized`, `normalizedStageToWorld`) from `SceneRenderer`.
- Renders markers, launch handle (`launchX`), angle handle (`launchAngleDeg`), and quadratic Bézier SVG guide by sampling 3D points along the canonical stage plane (`z = 0`) and projecting through the active `camera`.
- Automatically hides individual markers that fall behind the viewing camera (`visible === false`), and hides the whole overlay while Camera 3D mode is active.
- During sidebar sky-drop over open sky:
  - Calls `screenToStageNormalized(clientX, clientY)`.
  - If `valid === true`, shows the normal drop reticle at `(clientX, clientY)` with computed stage `(nx, ny)`.
  - If `valid === false`, displays a subtle off-stage drop reticle (`"Fora do palco de fogos — redefina ou gire a câmera para o mar"`) and on pointerup rejects placement cleanly with a toast offering a 1-click **"Redefinir câmera"** action (`FR-014`).
