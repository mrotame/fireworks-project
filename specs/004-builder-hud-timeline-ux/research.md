# Research & Technical Decisions: Ajustes de HUD, Controle de Tempo, Camadas e Responsividade

**Feature**: `004-builder-hud-timeline-ux`  
**Date**: 2026-12-20  
**Spec**: [spec.md](./spec.md)

## Overview

All technical unknowns from `spec.md` and the 5 user clarifications were researched against the existing PyroLab architecture (TypeScript 5, Vite 6, Three.js WebGL2 + HDR AgX `postprocessing`, SoA `SparkPool` + WebGL2 Transform Feedback `GpuSparkSystem` + stateless vertex-shader sparks, procedural Web Audio API, and `.fw` binary container). Every decision below preserves the project's strict invariants in `AGENTS.md` (zero GC allocations in physics loops, WebGL2 compatibility, HDR AgX pipeline, pure domain modules testable in Vitest).

---

## Decision 1: Proportional Slow-Motion Physics Across All 17 Firework Types

- **Decision**: Implement per-particle time-scaling (`timeScale = defaultAfterglowSec / effectiveAfterglowSec`) on `SparkPool` (`Float32Array`, zero-GC), combined with exact dimensional parameter scaling for WebGL2 GPU-TF shed sparks (`GpuSparkSystem`) and vertex-shader stateless sparks (`SceneRenderer.spawnStateless`), plus exact monotonic analytic rocket ballistics in `RocketSystem`.
- **Rationale**:
  - In `PhysicsSystem.updateSparks`, replacing `dt` with `localDt = dt * sp.timeScale[i]` scales age, secondary-stage trigger timers (`Crossette`, `Crackling`, `Multi-Break`, `Time Rain`), quadratic/linear aerodynamic drag, gravity, turbulence, flutter, displacement, and trail-shedding accumulation identically. Every firework silhouette (`Heart`, `Ring`, `Saturn`, `Peony`, `Willow`, `Kamuro`, `Palm`, `Falling Leaves`, etc.) traces the **exact same 3D geometry** at speed `timeScale`, achieving true cinematic slow motion (or snappier acceleration) with zero shader modifications and zero extra GPU vertex attributes.
  - For particles handed off to global-`dt` systems (`GpuSparkSystem` and `StatelessSpark`), dimensional re-parameterization (`τ = s·t` ⇒ `maxLife' = maxLife / s`, `v' = v · s`, `linDrag' = linDrag · s`, `gravScale' = gravScale · s²`, `turbulence' = turbulence · s²`, `quadDrag' = quadDrag`) yields mathematically identical trajectories to machine precision.
  - For `RocketSystem.launch`, removing the hardcoded `gRocket >= 12` floor when a custom `flightTime` is provided and setting `vApex = Math.min(4.2, (0.35 * height) / flightTime)` with `gRocket = Math.max(0.05, (2 * (height - vApex * flightTime)) / (flightTime * flightTime))` guarantees the rocket climbs monotonically (never overshooting above the sky and falling back down) and detonates at exact `(targetX, finalTargetY, targetZ)` at exact `t = flightTime` even for ultra-slow 20-second ascents.
- **Alternatives Considered**:
  - *Extending `maxLife` only without velocity/gravity scaling*: Rejected — breaks geometric silhouettes (`Heart`, `Ring`, `Peony`) and causes stars to fall off the bottom of the screen long before fading out (explicitly rejected by user in Clarification Q2=A).
  - *Modifying all 17 burst generators individually to accept speed/gravity multipliers*: Rejected — high regression risk across 7 burst files and error-prone for secondary stages; scoped `sparks.spawnTimeScale` + `BurstContext` wrappers cover all 17 types uniformly with minimal surface change.
  - *Adding a `timeScale` WebGL2 Transform Feedback varying*: Rejected — unnecessary GPU bandwidth/shader churn when dimensional scaling at spawn time is mathematically exact.

---

## Decision 2: Cue Timing Data Representation (`customAscentSec` & `customAfterglowSec`)

- **Decision**: Store optional `customAscentSec?: number` and `customAfterglowSec?: number` on `ShowCue`. When `undefined`, the cue falls back to `estimateAscentDuration(type, y)` and `getDefaultAfterglowDuration(type)`.
- **Rationale**:
  - Separates "user-customized timing" from "default height-based timing", cleanly satisfying `FR-013` (dragging a cue's sky marker Y coordinate never overwrites manually customized ascent or duration) and `FR-010` (legacy `.fw` v1 cues decode with `undefined` and retain identical default timing).
  - Directly maps to both gestures from Clarification Q4=A:
    - **Right-edge stretch** from `T_old` to `T_new`: scales both phases by `k = T_new / T_old` (`customAscentSec = clamp(ascent * k, 0.25, T_new - 0.35)`, `customAfterglowSec = T_new - customAscentSec`; for `mine`, `customAscentSec = 0`, `customAfterglowSec = T_new`).
    - **Peak handle drag** within fixed `T`: sets `customAscentSec = clamp(peakOffset, 0.25, T - 0.35)`, `customAfterglowSec = T - customAscentSec`.
  - Directly computes `particleTimeScale = defaultAfterglowSec / effectiveAfterglowSec` and `ascentSec = effectiveAscentSec` with zero rounding drift.
- **Alternatives Considered**:
  - *Storing `(totalDurationSec, peakRatio)`*: Rejected — requires recomputing floating-point splits on every render and can drift when `y` changes on uncustomized cues.
  - *Storing a single `speedMultiplier`*: Rejected — cannot independently shift the explosion peak earlier/later without also stretching total length.

---

## Decision 3: Two-Level Layer → Track Hierarchy & Non-Overlap Collision Rules

- **Decision**: Introduce `ShowLayer` (`id`, `name`, `collapsed`, `visible`) as the first-class parent of `ShowTrack` (`id`, `layerId`, `name`), removing the artificial `MAX_TRACKS = 32` cap (using `uint16` up to `65535` layers and tracks in `.fw` v2) and enforcing non-overlapping intervals per track in `ShowStore`.
- **Rationale**:
  - Matches the user's real Layer → Track model (`Camada 1` → `Faixa 1` initial state; unlimited layers like `"minas-start-show"` with 10 tracks and `"peony-start-show"` with 4 tracks; layer collapse/expand; layer eye-toggle visibility affecting both `Play Preview`, `Play Show`, and sky markers per Clarification Q5=B).
  - Keeps track-level collision rules deterministic and frustration-free per Clarification Q3=A:
    - **Moving an existing cue**: never spawns surprise tracks; clamps flush against neighbor boundaries on the target track or reverts to last valid position if dropped inside an occupied gap.
    - **Stretching a cue's right edge**: clamps `totalDurationSec` against `nextNeighbor.startTime - cue.startTime`.
    - **Dropping a new cue from sidebar or duplicating**: searches free tracks strictly inside the target track's `layerId` and auto-creates a new track inside that same layer if all tracks in the layer are occupied at that time range.
  - Deleting an empty track/layer happens immediately (enforcing `layers.length >= 1` and `tracksInLayer.length >= 1`); deleting any track or layer with `>= 1` cues triggers `ToastOverlay.confirmAction(...)` before committing removal.
- **Alternatives Considered**:
  - *Single-level tracks with sub-row stacking*: Explicitly superseded by user request for a real Layer → Track system where every element has an exclusive slot on its own track.
  - *Auto-creating tracks on every move collision*: Rejected by user in Clarification Q3=A.

---

## Decision 4: `.fw` Binary Container v2 with Full v1 Backwards Compatibility

- **Decision**: Bump `encodeFwFile` to `FORMAT_VERSION = 2` while keeping the `PYFW` magic, 16-byte header, IEEE 802.3 CRC-32, and `FWEN` sentinel intact; update `decodeFwFile` to dispatch cleanly on `version === 1` (legacy flat-track import wrapped into default `Camada 1`) and `version === 2` (full layers, layer flags, track `layerIndex`, optional cue custom timings, and `view.timelineHeightPx`).
- **Rationale**:
  - Preserves 100% compatibility with all existing `.fw` v1 files (`SC-006`) and existing v1 integrity checks (magic, size, CRC-32, sentinel, exact payload consumption).
  - Binary overhead is tiny (~16 bytes per layer + 1 flag byte + optional 16 bytes per customized cue), maintaining compact local downloads and instant parsing even for shows with hundreds of tracks and cues.
- **Alternatives Considered**:
  - *Switching to JSON inside `.fw`*: Rejected — breaks the established proprietary binary container contract from `003-show-builder`.
  - *Appending optional trailer to v1*: Rejected — explicit `version === 2` in the existing `uint16` version header field is the cleanest, most self-describing binary evolution mechanism.

---

## Decision 5: Playhead-Gated Sky Marker Visibility with Zero-Churn Updates

- **Decision**: Filter sky markers in `SkyStageOverlay` strictly by `layer.visible && playheadSec >= cue.startTime - 1e-4 && playheadSec <= cue.startTime + totalDurationSec + 1e-4`, caching the rendered visible cue-ID signature + selection state so `Play Preview` frame updates (`60fps`) only touch the DOM when a cue enters, exits, or changes selection/position.
- **Rationale**:
  - Directly satisfies `FR-011`, `FR-012`, `FR-013`, and Clarification Q1=A (dropping or clicking a cue outside the playhead never auto-moves the playhead and never shows its sky marker).
  - Eliminates visual clutter in large shows (50+ cues) and avoids per-frame DOM reconstruction overhead during `Play Preview` playback.
- **Alternatives Considered**:
  - *Rebuilding `SkyStageOverlay` DOM on every RAF tick*: Rejected — causes unnecessary layout thrash and breaks pointer-drag continuity if a marker is dragged while playback or scrubbing updates.

---

## Decision 6: HUD Tonal Surface Hierarchy & Half-Screen 16:9 Desktop Responsiveness

- **Decision**: Replace near-black translucent chrome (`rgba(9, 11, 17, 0.74)`) with an explicit 5-level stepped dark-neutral design token system anchored at `#111111` (above pure `#000000` sky) using solid/high-opacity elevated surfaces, crisp `1px` borders, WCAG AA text contrast (`>= 4.5:1`), a `6px` top-edge vertical splitter on `#timeline-dock` persisted in view state + `localStorage`, and dedicated responsive CSS rules for `<= 1180px` and `<= 960px` (verified down to `768×720`).
- **Rationale**:
  - Clearly distinguishes every HUD zone at a glance:
    - Sky canvas: `#000000`
    - Timeline track lanes: `#111111` / `#15151a` alternating
    - Sidebar & Track-label column: `#18181f`
    - Top bar, Timeline toolbar & Layer header bands: `#202029` / `#252530`
    - Interactive controls, inputs, ruler & modals: `#2a2a36` (hover `#343444`)
    - Borders: `#31313f` (structural) and `#424255` (interactive hover/focus)
  - For half-screen 16:9 desktop (`768px–960px` wide):
    - Top bar switches to a clean compact 2-row flex layout below `960px` (Row 1: title + mode/file actions; Row 2: playback/show controls) and updates `--topbar-height` cleanly so zero buttons overlap or clip.
    - Timeline toolbar wraps cleanly into 2 rows (Row 1: `+ Camada`, `Duração`, `Snap`, `Zoom`; Row 2: selected-cue inspector) without squashing inputs.
    - Sidebar compacts to `228px` and stays collapsible over the left sky edge; track-label column compacts from `208px` to `168px`.
    - Timeline vertical resize clamps dynamically to `[176px, 65vh]` and re-clamps on `window.resize`.
- **Alternatives Considered**:
  - *Keeping single-row top bar with horizontal scrollbar at `800px`*: Rejected — hides critical buttons like `Salvar .fw` or `Play Show` off-screen, failing `FR-022`/`SC-005`.
  - *Auto-hiding actions into a hamburger menu*: Rejected — adds extra clicks for core frequent actions (`Novo`, `Abrir .fw`, `Salvar .fw`, `Modo Teste`) when a tidy compact 2-row bar fits effortlessly on desktop half-screen heights (`>= 720px`).
