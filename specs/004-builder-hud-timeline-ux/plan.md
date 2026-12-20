# Implementation Plan: Ajustes de HUD, Controle de Tempo, Camadas e Responsividade do Planejador

**Branch**: `004-builder-hud-timeline-ux` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)  
**Input**: Feature specification from `/specs/004-builder-hud-timeline-ux/spec.md` (with 5 clarifications resolved in Session 2026-12-20).

## Summary

This feature delivers five coordinated upgrades to the PyroLab Show Builder while preserving all existing rendering, audio, and `Play Show` invariants:
1. **HUD Visual Hierarchy & Lighter Stepped Tones (`US4`)**: Replace near-black translucent chrome with a 5-step dark-neutral surface elevation palette starting from `#111111` (above pure `#000000` sky), crisp borders, WCAG AA text contrast, and clear direct-manipulation handles.
2. **Direct-Manipulation Timing & Proportional Slow-Motion Physics (`US1`)**: Add draggable burst-peak handles and right-edge total-duration stretch handles on timeline firework blocks, backed by exact monotonic analytic rocket ballistics (`RocketSystem`) and exact per-particle proportional slow-motion time-scaling across CPU `SparkPool`, WebGL2 Transform Feedback `GpuSparkSystem`, and vertex-shader stateless sparks (`PhysicsSystem` / `FireworkEngine`).
3. **Strict Playhead-Gated Sky Markers (`US3`)**: Render explosion target markers on `SkyStageOverlay` exclusively when the vertical playhead intersects the cue's active interval and its parent layer is visible, using zero-churn diffing during `Play Preview`.
4. **Real Layer → Track Hierarchy, Exclusive Track Occupancy & Resizable Timeline (`US2`)**: Evolve the timeline from flat tracks to unlimited `ShowLayer` groups (starting with 1 layer + 1 track), each owning unlimited exclusive-occupancy `ShowTrack` rows with rename, collapse/expand, eye-toggle visibility (silencing `Play Preview`, `Play Show`, and sky markers), confirmation prompts for deleting populated tracks/layers, synchronized vertical/horizontal scroll, a draggable top-edge height splitter, and `.fw` v2 binary persistence (with 100% backwards-compatible v1 decoding).
5. **Half-Screen 16:9 Desktop Responsiveness (`US5`)**: Responsive CSS breakpoints (`<= 1180px` and `<= 960px`, verified down to `768×720`) adapting top bar, sidebar, timeline toolbar/inspector, and layer/track column without clipping or overlap.

## Technical Context

**Language/Version**: TypeScript 5.7 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + ES2022 target  
**Primary Dependencies**: Three.js (`WebGLRenderer` / WebGL2), `postprocessing` v6 (HDR `HalfFloatType` + `BloomEffect` + `ToneMappingEffect(AGX)`), Web Audio API procedural synthesis, Vite 6  
**Storage**: Local binary files in proprietary `.fw` format (v2 read/write + v1 backwards-compatible read, `PYFW` magic + CRC-32 + `FWEN` sentinel) + optional `localStorage` persistence for timeline dock height  
**Testing**: Vitest (`tests/unit/*.test.ts`) for pure domain & physics logic + `tsc && vite build` strict validation + interactive desktop browser verification  
**Target Platform**: Modern Linux/Windows/macOS desktop browsers (Chrome, Firefox) with WebGL2 (and `?cpu=1` fallback); full-screen and 16:9 half-screen desktop windows (`>= 768×720`; mobile out of scope)  
**Project Type**: Single-project client-side 3D WebGL2 web application (zero backend, zero external media assets)  
**Performance Goals**: 60fps real-time 3D rendering and `Play Preview` playback, zero GC allocations in `PhysicsSystem` / `FireworkEngine` hot loops, zero-churn DOM updates in `SkyStageOverlay` during playback, responsive vertical resize & scroll with dozens of layers/tracks  
**Constraints**: Preserve `THREE.NoToneMapping` + HDR AgX composer pipeline, WebGL2 compatibility (no WebGPU), zero allocations inside `updateSparks` / `writeGpuBuffers`, 100% HUD hiding in `Play Show`, full v1 `.fw` backwards compatibility  
**Scale/Scope**: Unlimited layers & tracks in UI (up to `65535` each in `.fw` v2 binary), up to `2000` cues per show, custom cue durations `0.6s..30.0s`, all 17 firework types & 9 color palettes

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- `.specify/memory/constitution.md` currently contains the unratified default placeholder template (no custom project principles ratified yet).
- **Project Governance Fallback (`AGENTS.md` Architectural Invariants)**:
  1. **WebGL2 compatibility**: PASS — Zero WebGPU usage; proportional slow-motion works identically in WebGL2 Transform Feedback (`GpuSparkSystem`) and `?cpu=1` fallback (`SparkPool`) with zero shader changes.
  2. **HDR + AgX Tone Mapping Pipeline**: PASS — `SceneRenderer` tone mapping and `BloomEffect → ToneMappingEffect(AGX)` untouched; sky canvas remains pure `#000000`.
  3. **Zero-GC Flat SoA Physics Loops**: PASS — `SparkPool.timeScale` is a pre-allocated `Float32Array(capacity)` copied in O(1) swap-remove; zero temporary objects allocated in `PhysicsSystem.updateSparks` or `FireworkEngine.writeGpuBuffers`.
  4. **Pure Domain Layer Testability (`src/show/*`)**: PASS — Layer/track CRUD, non-overlap collision checks, cue timing resolution, `.fw` v2/v1 codec, and playback layer-visibility filtering all remain 100% DOM-free and unit-tested in Vitest.
  5. **Strict TypeScript Build Gate**: PASS — All changes validated via `npm test` and `npm run build` (`tsc && vite build`).

*Post-Design Re-Check (after Phase 1)*: All 5 invariants remain satisfied with zero violations.

## Project Structure

### Documentation (this feature)

```text
specs/004-builder-hud-timeline-ux/
├── plan.md                                       # This file (/speckit-plan output)
├── research.md                                   # Phase 0 technical & physics decisions
├── data-model.md                                 # Phase 1 entities, invariants & timing math
├── quickstart.md                                 # Phase 1 end-to-end validation scenarios
├── contracts/
│   ├── fw-format-v2.md                           # Binary .fw v2 schema + v1 compatibility contract
│   └── timeline-interaction-contract.md          # Direct manipulation, layer/track & HUD contracts
├── checklists/
│   └── requirements.md                           # Spec quality checklist (16/16 passing)
└── tasks.md                                      # Phase 2 output (/speckit-tasks — not created yet)
```

### Source Code (repository root)

```text
src/
├── main.ts                         # Orchestration: layer/track callbacks, confirmation dialogs, dock resize, playhead->sky sync, custom timing launch
├── types.ts                        # Re-exports updated ShowLayer / timing types
├── style.css                       # 5-step lighter HUD palette (#111111+), layer/track styles, peak/stretch/resize handles, <=1180px & <=960px half-screen responsive rules
├── audio/
│   └── FireworkAudio.ts            # Adapts ascent whistle/hiss duration in onLaunch to short (0.25s) and long custom flightTimeSec without starving audio pan slots
├── engine/
│   ├── FireworkEngine.ts           # Accepts optional cue timing override; scoped spawnTimeScale for all 17 bursts & stateless/light/smoke scaling
│   ├── pools/
│   │   └── SparkPool.ts            # Adds zero-GC `timeScale: Float32Array` + `spawnTimeScale` scoped setter
│   └── systems/
│       ├── RocketSystem.ts         # Exact monotonic analytic parabola for arbitrary custom flightTime (0.25s..29.65s) + particleTimeScale handoff
│       └── PhysicsSystem.ts        # `localDt = dt * sp.timeScale[i]` + dimensional scaling for GPU-TF shed sparks & secondary stage inheritance
├── show/
│   ├── ShowTypes.ts                # Adds ShowLayer, updates ShowTrack (layerId), ShowCue (customAscentSec/customAfterglowSec), TimelineViewState (timelineHeightPx), removes restrictive MAX_TRACKS=32 cap
│   ├── FireworkTiming.ts           # Adds resolveCueTiming(), getDefaultAfterglowDuration(), custom-timing waveform generation & timing clamp bounds
│   ├── ShowStore.ts                # 1 initial layer + 1 track, full Layer & Track CRUD, exclusive track collision engine (move/stretch clamp vs. drop/dup layer allocation), peak & duration resize mutations
│   ├── FwFormat.ts                 # .fw v2 binary encoder/decoder + seamless v1 legacy decoder (auto-wraps tracks into Camada 1)
│   └── ShowPlayback.ts             # Filters out cues belonging to layers with `visible === false`
└── ui/
    ├── TimelineView.ts             # Layer headers (collapse, eye toggle, inline rename, + track, delete), track rows, top resize splitter, clip peak-drag handle & right-edge stretch handle, inspector timing readout, synchronized scroll
    ├── SkyStageOverlay.ts          # Strict playhead + layer-visible filtering with zero-churn diffing during Play Preview
    ├── TopBar.ts                   # Half-screen responsive structure & crisp tonal button hierarchy
    └── Sidebar.ts                  # Compact half-screen adaptation & upgraded readable card/palette surfaces

tests/
└── unit/
    ├── firework-timing.test.ts     # Updated & expanded for custom ascent/afterglow resolution, clamping, Mine rules & scaled waveforms
    ├── show-store.test.ts          # Updated & expanded for Layer→Track model, 1 initial layer/track, non-overlap collision rules, peak/stretch mutations & force-delete cleanup
    ├── fw-format.test.ts           # Updated & expanded for .fw v2 round-trip (layers, visibility, collapse, custom timings, timelineHeightPx) + v1 legacy binary fixture compatibility
    ├── show-playback.test.ts       # Updated & expanded for hidden-layer silencing & collapsed-layer active playback
    └── slow-motion-physics.test.ts # NEW: verifies RocketSystem monotonic apex arrival for 0.25s..20s & SparkPool/PhysicsSystem proportional timeScale accuracy
```

**Structure Decision**: Single-project structure extending the existing `src/show/`, `src/engine/`, `src/ui/`, and `tests/unit/` modules cleanly without adding new runtime dependencies or fragmenting architecture.

## Complexity Tracking

No constitution or architectural invariant violations require justification.
