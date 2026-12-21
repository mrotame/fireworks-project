# Quickstart & Validation Guide: Seletor de Cenários, Câmera 3D Livre e Cenário "Praia à Noite"

**Feature**: `009-scenarios-night-beach`  
**Branch**: `009-scenarios-night-beach`  
**References**: [spec.md](./spec.md) · [data-model.md](./data-model.md) · [contracts/](./contracts/)

---

## 1. Prerequisites & Commands

> Note: On this Linux environment, Node.js LTS lives under `~/.local/node/bin`.

```bash
# Run all unit & MCP tests (Vitest)
PATH="$HOME/.local/node/bin:$PATH" npm test

# Typecheck & build frontend bundle (mandatory validation)
PATH="$HOME/.local/node/bin:$PATH" npm run build

# Typecheck & build local MCP server (dist-mcp/index.mjs + public/mcp/pyrolab-mcp.mjs)
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp

# Launch local dev server (http://localhost:5173)
./dev.sh
```

---

## 2. Automated Verification Scenarios

Run `PATH="$HOME/.local/node/bin:$PATH" npm test` and verify all new and existing suites pass:

1. **Scenario Catalog & Camera Domain (`src/show/__tests__/ScenarioAndCamera.test.ts`)**:
   - Validates `SCENARIO_CATALOG` (`'black'`, `'night-beach'`), `isValidScenarioId`, `DEFAULT_CAMERA_POSE`, yaw wrapping `(-180, 180]`, pitch clamping `[-82, 82]`, coastal floor height `getNightBeachSurfaceY(x, z)`, and camera floor clearance enforcement (`y >= surfaceY + 1.8`).
   - Validates `ShowStore.updateSettings({ scenario, camera })`: preserves `waterEnabled`, lifts camera above sand when entering `'night-beach'`, clears custom camera on `camera: null`, marks dirty only on real changes, resets on `resetNew()`.
2. **Binary `.fw` v5 Serialization & Legacy Compatibility (`src/show/__tests__/FwFormat.test.ts`)**:
   - Round-trips `.fw` v5 with `scenario: 'night-beach'` and custom `CameraPose` (`x, y, z, yawDeg, pitchDeg`).
   - Round-trips `.fw` v5 with default camera (`FLAG_CUSTOM_CAMERA` unset).
   - Decodes legacy v1, v2, v3, and v4 binary buffers defaulting cleanly to `scenario: 'black'` and `camera: undefined`.
   - Rejects corrupted `scenarioCode`, unknown flag bits, or out-of-range camera floats with `FwFileError('INVALID_DATA')`.
3. **MCP Parity & Live Bridge (`src/mcp/__tests__/...`)**:
   - `get_pyrolab_catalog` returns `scenarios` and `limits.camera`.
   - `create_show` and `update_show_settings` accept `scenario` and `camera` (partial merge, full pose, `null` reset) and reject invalid values with actionable `McpDomainError`.
   - `inspect_show` returns `settings.scenario` and `cameraView` (`mode: 'default' | 'custom'`).
   - `save_fw_show` / `open_fw_show` persist and restore `scenario` + `camera` cleanly.

---

## 3. End-to-End Manual Validation Checklist

Open `http://localhost:5173/?debug=1` in Chrome or Firefox (offline or DevTools Network Offline checked) and validate:

1. **Zero-FOUC & Default State (US1, SC-001, SC-006)**:
   - Reload page: instant dark background, zero white flash.
   - Top navbar displays scenario dropdown showing **Fundo Preto** and **Câmera 3D** button.
   - Legacy **Reflexo / Horizonte** toggle in sidebar works identically on **Fundo Preto**.
2. **Scenario Switching & Reference Visual Fidelity (US1, US2, SC-002, SC-004)**:
   - Add 3–4 fireworks to the timeline (e.g., `peony`, `willow`, `kamuro`, `mine`), position playhead at a mid-burst timestamp.
   - Switch dropdown to **Praia à Noite** (≤2 clicks, visual switch <300ms): verify show cues, layers, tracks, and playhead stay intact.
   - Compare side-by-side with [night-beach-reference.jpg](./references/night-beach-reference.jpg): verify dark layered volumetric clouds slowly drifting, crisp dark ocean horizon, 3–4 rolling wave lines with organic broken white crests and lacy foreground foam, and damp nocturnal sandy beach with glistening wet swash.
   - Verify sidebar **Reflexo / Horizonte** switches to informational `"Oceano 3D (no cenário)"` state without double water planes; switching back to **Fundo Preto** restores prior **Reflexo / Horizonte** state immediately.
3. **Dynamic Lighting & Scrubbing Freeze (US4, FR-007, FR-017)**:
   - Play preview or trigger bursts of red (`strontium`), blue (`copper`), and gold (`gold`) fireworks: verify volumetric clouds illuminate in each firework's color, ocean waves display rippling vertical color reflection columns, breaking foam and wet sand pick up soft colored glow, and clouds fade cleanly back to dark night sky afterward.
   - Pause mid-explosion and drag timeline playhead: verify clouds/ocean reflect the frozen explosion accurately while ambient waves and clouds continue gentle motion.
4. **3D Camera Tool — Full 360° & 3-Axis Movement (US3, SC-005, FR-013, FR-014)**:
   - Click **Câmera 3D** in top navbar: verify floating HUD pill appears, sky markers hide cleanly, and `Q–U` keys do not switch fireworks.
   - Left-drag to rotate 360° horizontally and pitch up/down; right-drag (or `Shift`+drag) to pan; scroll wheel to move forward/back; hold `WASD` + `Q/E` to fly along the coastline, over breaking waves, and high above the shore.
   - Verify 360° continuity (no void gaps or hard edges behind the beach), camera never dips below sand or ocean surface, and **Redefinir câmera** restores exact reference framing in 1 click.
   - Rotate camera ~35° sideways, exit **Câmera 3D** (`Esc` or button): verify sky markers reappear projected onto the 3D stage; drag a marker and drop a firework from sidebar onto the sky (lands visually under cursor).
   - Rotate camera 180° away from the ocean, exit **Câmera 3D**, try dragging a firework onto the sky: verify off-stage indicator and discrete toast with 1-click **Redefinir câmera** action (no stray off-stage cue created).
5. **Modo Teste, Play Show Loop & Performance (US5, SC-003, SC-005)**:
   - Switch to **Modo Teste**: verify **Praia à Noite** and custom camera stay active, discrete **Câmera 3D** button works next to `← Voltar ao Planejador`, and clicking fires fireworks freely over the beach.
   - Return to Planejador, enable **Loop**, launch **Play Show**: verify 100% HUD hidden (no dropdown, no camera pill), camera framing preserved, double-ESC guard intact, and show loops cleanly after fireworks fade + 3s dark-sky interval despite continuous wave/cloud motion.
   - Trigger a 10+ simultaneous firework finale at 1080p with `?debug=1`: verify smooth frame time (`<= 33ms` / ≥30 fps, target `~16.7ms` / 60 fps).
6. **Save/Open `.fw` v5 & Legacy Compatibility (US6, SC-007)**:
   - Save `.fw` with **Praia à Noite** + custom camera, click **Novo** (resets to **Fundo Preto** + default camera), re-open saved `.fw` (restores **Praia à Noite** + exact camera pose).
   - Open an existing pre-feature `.fw` file (v1–v4): verify clean load in **Fundo Preto** with default camera.
