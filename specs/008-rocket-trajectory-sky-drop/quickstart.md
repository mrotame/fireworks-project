# Quickstart & Validation Guide: Feature 008

**Feature**: `008-rocket-trajectory-sky-drop` | **Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

## Prerequisites

- Node.js LTS at `~/.local/node/bin` (configured automatically by `./dev.sh` and `./mcp.sh`).
- Dependencies installed (`npm install` already present in workspace).

## Build & Automated Test Commands

```bash
# 1. Run full unit & MCP test suite (Vitest)
PATH="$HOME/.local/node/bin:$PATH" npm test

# 2. Typecheck + build frontend production bundle
PATH="$HOME/.local/node/bin:$PATH" npm run build

# 3. Typecheck + build standalone local MCP server bundle
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp
```

## End-to-End Manual Validation Scenarios

### Scenario 1 — Zero White Flash / Instant Styled First Paint (US1, SC-001)
1. Start the dev server with `./dev.sh` (or test production with `PATH="$HOME/.local/node/bin:$PATH" npm run preview` after `npm run build`).
2. Open the app in a fresh tab with DevTools Network throttling (e.g., "Fast 3G" or "Slow 4G") and "Disable cache" enabled, and reload.
3. **Expected**: From the very first painted frame (`0 ms`), the background is `#000000` and the interface appears styled — never showing a white screen or unstyled raw HTML skeleton.

### Scenario 2 — Sky Marker Visible on Timeline Selection + Hidden Layer (US2, SC-002)
1. Place a firework cue at `t = 10.0s`, leave the timeline playhead at `t = 0.0s`.
2. Click the cue block in the timeline.
3. **Expected**: The sky reticle and trajectory guide curve appear immediately (`< 100 ms`), allowing drag repositioning even though the playhead is at `0.0s`.
4. Click empty sky → marker disappears (since playhead is not over the cue).
5. Hide the cue's layer (toggle eye icon off) and click the cue block again → marker and curve appear dimmed with `Camada oculta` indicator, still editable, while Play Preview skips firing it.

### Scenario 3 — Drag & Drop Directly onto Sky with Auto-Track Allocation (US3, SC-003)
1. Position the playhead at `t = 2.0s`.
2. Drag 3 different fireworks from the sidebar directly onto 3 different points on the sky.
3. **Expected**:
   - While dragging over the sky, a drop reticle preview tracks the pointer.
   - Each drop creates a cue starting at `2.0s` whose burst point matches the exact drop coordinates.
   - Cue 1 lands in Layer 1 / Track 1; Cue 2 creates/uses Track 2 in Layer 1; Cue 3 uses/creates Track 3 in Layer 1 (never jumping into Layer 2 even if Layer 2 exists).

### Scenario 4 — Independent Launch Point, Burst Point, Launch Angle & Sway (Seed vs Fixed) (US4, US5, SC-004, SC-005)
1. Select a newly created rocket cue (`chrysanthemum`). Change its `seed` multiple times via context menu.
2. **Expected**: While in `Auto (Seed)` mode, the base launch point, launch angle, and lateral sway vary realistically and deterministically with each seed.
3. Drag the base launch handle to the far left (`~15%`), drag the midpoint curve handle to `+45°`, and set lateral sway to `0%` (`Reto`).
4. Scrub the playhead across the ascent phase (`startTime .. burstTime`) and play preview.
5. **Expected**:
   - Rocket emerges from the left base point at `+45°`, curves gracefully across the sky, has zero lateral wobble, and bursts at the exact target reticle.
   - Changing `seed` 5+ times alters only the burst spark pattern; launch point, angle (`+45°`), and sway (`0%`) remain locked at `0%` drift.
6. Click reset (`Auto`) on each parameter → each returns independently to seed-driven derivation.
7. Select a `mine` cue → ascent trajectory handles and sway controls are disabled/marked not applicable.

### Scenario 5 — `.fw` v4 Persistence & Legacy Compatibility (SC-006)
1. Save the show from Scenario 4 as a `.fw` file (`Salvar .fw`).
2. Start a new show (`Novo`) and reopen the saved `.fw` file (`Abrir .fw` or drag-and-drop).
3. **Expected**: All fixed values (including `swayIntensity = 0` and `launchAngleDeg = 0`) remain fixed, and all automatic fields remain `auto`.
4. Open an older v1/v2/v3 `.fw` file → loads cleanly with all cues defaulting to seed-driven automatic trajectory and sway.

### Scenario 6 — MCP Parity & Live Bridge Sync (US6, SC-007)
1. Refer to [contracts/mcp-tools.md](./contracts/mcp-tools.md).
2. Via MCP (`./mcp.sh` or Vitest MCP suite):
   - Call `get_pyrolab_catalog` and verify `trajectory` limits (`launchX`, `launchAngleDeg`, `swayIntensity`) are present.
   - Call `add_cues` without `layerId`/`trackId` for 3 simultaneous cues at `startTime: 2.0` (one with explicit `launchX: 0.2, launchAngleDeg: 35, swayIntensity: 0`, one automatic, one `mine` with `swayIntensity: 0.5`).
   - Verify: all 3 auto-allocate into the first visible layer without overlap; the `mine` succeeds with an explanatory warning in `warnings` and no ascent fields saved.
   - Call `update_cues` setting `launchAngleDeg: null` to restore angle to automatic seed mode while keeping `swayIntensity: 0` fixed.
   - Call `inspect_show` and verify per-cue `launchXMode`, `launchAngleMode`, `swayMode` and effective resolved values.
   - Sync to browser via live bridge and verify the sky handles and playback match identically.
