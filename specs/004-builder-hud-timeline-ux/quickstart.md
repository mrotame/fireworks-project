# Quickstart & Validation Guide: Ajustes de HUD, Controle de Tempo, Camadas e Responsividade

**Feature**: `004-builder-hud-timeline-ux`  
**Spec**: [spec.md](./spec.md) | **Data Model**: [data-model.md](./data-model.md) | **Contracts**: [fw-format-v2.md](./contracts/fw-format-v2.md), [timeline-interaction-contract.md](./contracts/timeline-interaction-contract.md)

## Prerequisites & Verification Commands

All commands run from repository root with local Node.js LTS (`~/.local/node/bin`):

```bash
# 1. Run pure domain & engine unit tests (Vitest)
PATH="$HOME/.local/node/bin:$PATH" npm test

# 2. TypeScript strict check + production bundle build
PATH="$HOME/.local/node/bin:$PATH" npm run build

# 3. Start local dev server for visual & interactive validation (http://localhost:5173)
./dev.sh
```

---

## End-to-End Validation Scenarios

### Scenario 1 — HUD Tonal Hierarchy & Visual Clarity (US4 / SC-001)
1. Open `http://localhost:5173`.
2. Confirm the sky canvas remains pure black (`#000000`) while the top bar, left sidebar, timeline toolbar, layer header bar, track labels column, time ruler, and track lanes each display clearly distinct lighter tones (`#111111` upward) with crisp borders and comfortable text contrast.
3. Hover over controls, the timeline top resize handle, and block peak/stretch handles to verify clear visual feedback and appropriate resize cursors (`ns-resize`, `ew-resize`).
4. Click `Play Show` and confirm 100% of the HUD (including resize handle and overlays) disappears over pure black sky; press `ESC` twice to restore the builder.

### Scenario 2 — Real Layer → Track System, Non-Overlap, Confirmation & Resize (US2 / SC-004)
1. Confirm a brand-new show starts with **1 layer (`Camada 1`)** containing **1 track (`Faixa 1`)**.
2. Rename `Camada 1` to `minas-start-show`.
3. Drag 10 `Mine` fireworks onto `t = 2.0s` inside `minas-start-show`; verify 10 tracks exist under `minas-start-show` with 1 Mine per track (zero overlapping blocks on any track).
4. Click `+ Camada`, rename it to `peony-start-show`, add 4 tracks, and place 4 golden `Peony` fireworks on them.
5. Try dragging an existing `Peony` block horizontally onto another `Peony` block on the same track — confirm it clamps flush without overlapping and does not spawn surprise tracks.
6. Click the collapse chevron on `minas-start-show` — confirm its 10 tracks fold cleanly; run `Play Preview` and confirm the 10 Mines still fire normally.
7. Click the eye button on `minas-start-show` to hide/disable it — confirm its header dims, its sky markers disappear, and neither `Play Preview` nor `Play Show` fires those 10 Mines until re-enabled.
8. Add an empty track and delete it — confirm immediate deletion without a prompt.
9. Click delete on a populated track (and then on a populated layer) — confirm a confirmation dialog shows the name and cue count; cancel once (nothing removed), then confirm deletion.
10. Drag the top border of the timeline up and down — confirm smooth real-time height adjustment, synchronized vertical scrolling between labels and lanes, and safe min/max clamping.

### Scenario 3 — Draggable Burst Peak & Proportional Slow-Motion Stretch (US1 / SC-002)
1. Add a `Chrysanthemum` (or `Heart`) to a track at `t = 0.0s`.
2. Drag its internal vertical burst-peak handle right (slower rocket ascent, shorter particle fade) and then left (faster ascent, longer particle fade) — confirm the internal waveform redraws live and `Play Preview` detonates at the exact shifted instant.
3. Drag the right edge of the block outward to ~`14.0s` — confirm both ascent and afterglow scale proportionally, the timeline auto-expands if needed, and `Play Preview` shows an ultra-slow rocket ascent followed by graceful slow-motion particles retaining the full firework silhouette (`Heart` / `Chrysanthemum`).
4. Add a `Mine` — confirm it has no ascent peak handle, and dragging its right edge smoothly slows down/extends its ground jet particles.
5. Attempt to stretch a block past a neighbor on the same track — confirm the stretch stops cleanly at the neighbor's start edge.

### Scenario 4 — Strict Playhead-Gated Sky Markers (US3 / SC-003)
1. Place fireworks across non-overlapping intervals (e.g., `0s`, `8s`, `8.5s`, `18s`).
2. Move the playhead to `14.0s` (no blocks crossed) — confirm **0** dots appear on the sky.
3. Move the playhead to `9.0s` (crossing the `8s` and `8.5s` blocks) — confirm **exactly 2** explosion markers appear on the sky and can be dragged to reposition without altering custom cue durations.
4. Click a block at `18s` while the playhead is at `9.0s` — confirm the playhead does **not** jump and the `18s` marker stays hidden until the playhead crosses `18s`.
5. Run `Play Preview` — confirm markers dynamically appear and vanish in sync as the playhead sweeps across blocks.

### Scenario 5 — Half-Screen 16:9 Desktop Responsiveness (US5 / SC-005)
1. Resize the browser window to `960×1040`, `800×900`, and `768×720` (half-screen desktop viewports).
2. Verify zero clipped or overlapping controls in the top bar (`title`, `Play Preview`, `Stop`, timer, `Play Show`, `Loop`, `Modo Teste`, `Novo`, `Abrir .fw`, `Salvar .fw`), sidebar, timeline toolbar/inspector, and layer/track headers.
3. Toggle `Modo Teste` at `800px` width and verify clean layout and return button.

### Scenario 6 — `.fw` v2 Save/Reload & v1 Backwards Compatibility (SC-006)
1. Save a show with multiple named layers (including one collapsed and one hidden via eye toggle), multiple tracks, and customized peak/stretch timings to `.fw`.
2. Reload the app (`Novo`) and reopen the saved `.fw` — confirm 100% restoration of layers, track hierarchy, layer states, custom timings, and timeline height.
3. Open a legacy v1 `.fw` file (generated before this feature or via unit test fixture) — confirm it loads cleanly with all tracks wrapped under default `Camada 1` (visible, expanded) and default firework timings.
