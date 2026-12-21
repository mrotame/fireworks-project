# Contract: UI Bootstrap, Sky Stage Overlay & Trajectory Controls

**Feature**: `008-rocket-trajectory-sky-drop` | **Date**: 2026-12-21

## 1. Zero-FOUC Bootstrap Contract (`index.html`, `src/main.ts`, `vite.config.ts`)

1. `index.html` `<head>` MUST include:
   - `<meta name="color-scheme" content="dark" />`
   - Inline critical `<style>` establishing `#000000` background on `html, body, #app`, zero margin/overflow, hiding `#sandbox-return-btn`, `#launch-hint`, `[hidden]`, and constraining unstyled SVGs before external CSS paints.
   - Tiny synchronous inline `<script>` reading `pyrolab.timelineHeightPx` from `localStorage` and applying `--timeline-height` to `document.documentElement` before first layout.
   - `<link rel="stylesheet" href="/src/style.css" />` directly in `<head>`.
2. `src/main.ts` MUST NOT duplicate `import './style.css'`.
3. `vite.config.ts` pre-bundles `['three', 'postprocessing']` in `optimizeDeps.include`.

## 2. Sky Stage Marker & Trajectory Overlay Contract (`src/ui/SkyStageOverlay.ts`)

### Visibility Rules
- A cue marker is displayed in `#sky-stage-overlay` if and only if:
  - `(layerVisible && playheadIntersectsCue)` **OR** `cue.id === project.view.selectedCueId`.
- If `cue.id === project.view.selectedCueId && !layerVisible`:
  - Render marker and trajectory overlay with `.hidden-layer` dimmed class and append `· Camada oculta` to the marker label.
  - Clicking/dragging still edits the cue normally; `ShowPlayback` continues to exclude hidden layers.

### 3-Handle Trajectory Guide (for selected rocket cue where `hasRocketAscent(cue.type) === true`)
- Render an inline SVG overlay spanning the viewport with a quadratic Bézier `<path>` from base `(launchX * w, h)` via control point `(xc, yc)` to burst `(cue.x * w, cue.y * h)`.
- Render 3 interactive draggable handles:
  1. **Burst handle** (`.sky-marker.selected`) at `(cue.x * w, cue.y * h)` → drags `(x, y)` clamped to `[0.04..0.96] × [0.06..0.82]`.
  2. **Launch origin handle** (`.sky-launch-handle`) at `(launchX * w, visibleBaseY)` (aligned horizontally with `launchX`, positioned cleanly above `#timeline-dock` so it is never occluded) → drags `launchX` in `[0.04, 0.96]` and switches `launchX` to fixed manual mode.
  3. **Angle / curve handle** (`.sky-angle-handle`) at the curve midpoint `(midX, midY)` (clamped vertically above `#timeline-dock` if needed for pointer reachability) → horizontal drag solves `launchAngleDeg ∈ [-60, +60]` and switches `launchAngleDeg` to fixed manual mode.
- Visual mode indicator: handles/badges subtly differentiate `Auto` vs `Fixo` (manual).
- For `mine` (`!hasRocketAscent(cue.type)`): render ONLY the burst/position marker (no curve SVG, no launch/angle handles).

## 3. Sky Drag-and-Drop Contract (`src/ui/Sidebar.ts`, `src/ui/SkyStageOverlay.ts`, `src/main.ts`)

- During sidebar pointer drag in `builder` mode:
  1. If pointer is over `#timeline-dock` → existing `TimelineView` drop ghost & lane targeting; hide sky drop preview.
  2. Else if pointer is over open sky (not inside `#sidebar`, `#top-bar`, `#timeline-dock`, `#sidebar-toggle`, `.cue-context-menu`, or `.toast-modal`) → clear timeline drop ghost and show sky drop reticle at clamped `(nx, ny)` with label showing firework name, `%X / Alt%`, and playhead time `startTime`.
  3. Else (over sidebar/topbar/other HUD panel) → hide both ghosts; dropping cancels cleanly without creating a cue.
- On drop over open sky:
  - `nx = clamp((clientX - rect.left) / rect.width, 0.04, 0.96)`
  - `ny = clamp((clientY - rect.top) / rect.height, 0.06, 0.82)`
  - `startTime = snapTime(playheadSec, view.snapEnabled, view.zoomPxPerSec, altKey)`
  - `durationSec = estimateTotalDuration(type, ny)`
  - `allocation = store.findTrackForSkyDrop(startTime, durationSec)`
  - `store.addCue({ trackId: allocation.trackId, type, colorPalette, customColorHex, startTime, x: nx, y: ny, cueDurationSec: durationSec })`
  - If `allocation.fellBackToHiddenLayer`: show discrete info toast noting the cue was inserted in a hidden layer.
  - Newly inserted cue is automatically selected (`selectedCueId`), immediately showing its sky marker and trajectory curve.

## 4. Block Controls Contract (`src/ui/TimelineView.ts` Inspector & `src/ui/CueContextMenu.ts`)

For the selected/right-clicked rocket cue (`hasRocketAscent(cue.type) === true`):
- **Partida X (`%`)**: numeric/range control (`4%..96%`) + `Auto` reset button when fixed.
- **Ângulo (`°`)**: numeric/range control (`-60°..+60°`) + `Auto` reset button when fixed.
- **Balanço (`%`)**: range/numeric control (`0%` Reto .. `100%`) + `Auto` reset button when fixed.
- Each control displays whether it is currently `Auto` (seed-driven) or `Fixo` (manual); editing immediately locks that single parameter to fixed mode and refreshes the sky preview/overlay in real time without altering the other parameters' auto/fixed state.
- For `mine`: show compact disabled indicator ("Mina de solo — sem fase de subida") instead of active ascent trajectory/sway sliders.
