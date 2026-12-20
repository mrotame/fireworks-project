# Contract: Timeline, Layer, Sky Overlay & HUD UI/UX Interactions

**Feature**: `004-builder-hud-timeline-ux`  
**Modules**: `src/show/ShowStore.ts`, `src/show/FireworkTiming.ts`, `src/ui/TimelineView.ts`, `src/ui/SkyStageOverlay.ts`, `src/ui/TopBar.ts`, `src/style.css`

---

## 1. Timeline Direct-Manipulation Gestures

### 1.1 Block Move (`pointerdown` on `.tl-clip` body)
- Selects the cue (`onSelectCue(cueId)`), does **not** move `playheadSec`.
- Horizontal drag adjusts `startTime` (with grid snap when `snapEnabled && !altKey`).
- Vertical drag moves the cue across visible tracks (including across different expanded layers).
- **Non-overlap rule (`FR-016`, Q3=A)**:
  - On the same track: if the dragged interval `[start, start + dur]` collides with another cue, clamp flush against the neighbor's start/end boundary if non-overlapping space exists, otherwise hold the last valid non-overlapping `(trackId, startTime)`.
  - Across tracks: if the target track is occupied at `[start, start + dur]`, try clamping flush near the pointer or keep the last valid `(trackId, startTime)`. Never auto-creates new tracks during a move.

### 1.2 Explosion Peak Drag (`pointerdown` on `.tl-peak-handle`)
- Present on all rocket-launched firework types (16 types); **omitted** on ground-launched `mine` (`FR-008`).
- `e.stopPropagation()` prevents triggering clip move.
- Cursor: `ew-resize`; live hover/drag highlight + readout of `ascentSec` and `afterglowSec`.
- Keeps `startTime` and `totalDurationSec` fixed.
- Updates `customAscentSec = clamp(pointerOffsetFromClipStart, 0.25, totalDurationSec - 0.35)` and `customAfterglowSec = totalDurationSec - customAscentSec`.
- Immediately redraws the clip's internal waveform with the burst spike at the new offset (`FR-005`).

### 1.3 Total Duration Stretch (`pointerdown` on `.tl-resize-right`)
- Present on all 17 firework types (`FR-006`, `FR-008`).
- `e.stopPropagation()` prevents triggering clip move.
- Cursor: `ew-resize`; subtle grip visible on hover/selection.
- Keeps `startTime` fixed.
- Clamps `nextTotal` to `[minTotal, Math.min(30.0, nextNeighborStart - cue.startTime)]` (never overlaps a right-hand neighbor on the same track).
- Scales `ascentSec` and `afterglowSec` proportionally by `k = nextTotal / currentTotal` (for `mine`: `ascentSec = 0`, `afterglowSec = nextTotal`), clamping rocket ascent `>= 0.25s` and afterglow `>= 0.35s`.
- Auto-expands `project.durationSec` when `startTime + nextTotal + 2 > project.durationSec` (`FR-009`).

### 1.4 External Drop from Sidebar & Cue Duplication (`FR-016`, Q3=A)
- Dropping onto a track checks `[startTime, startTime + dur]` on that track first.
- If occupied, scans other tracks inside the **same `layerId`**; if all tracks in that layer are occupied for that interval, creates a new track inside that same `layerId` and places the cue there.
- Dropping onto a **layer header row** targets the first free track in that layer (or creates a new track in that layer if needed).
- Duplicating a cue (`Ctrl+D` or inspector button) places the clone at `startTime + 0.5s` (or same `startTime` if user shifts) strictly inside the source cue's `layerId`, allocating a free/new track in that layer if needed.

---

## 2. Layer & Track Management Contract (`FR-014..018`)

| Action | Trigger | Guard / Confirmation | Result |
|--------|---------|----------------------|--------|
| Add Layer | `+ Camada` button in timeline toolbar | None (unlimited) | Appends `Camada N` with 1 initial track (`Faixa 1`) |
| Rename Layer | Double-click layer name or edit icon | Trimmed `1..40` chars; `Enter` commits, `Escape` cancels | Updates `layer.name` |
| Toggle Collapse | Chevron button on layer header | None | Toggles `layer.collapsed` (visual-only hide of child tracks; playback unaffected) |
| Toggle Visibility | Eye button on layer header | None | Toggles `layer.visible` (dimmed styling when off; silences playback & hides sky markers for all cues in layer) |
| Delete Layer | `×` / trash button on layer header | Disabled when `layers.length === 1`. If layer has `>= 1` cue across its tracks → `confirmAction` naming layer + track/cue count | Removes layer, its tracks, its cues, and clears `selectedCueId` if affected |
| Add Track | `+` button on layer header | None (unlimited) | Appends `Faixa M` to that specific layer (auto-expands layer if collapsed) |
| Rename Track | Double-click track name | Trimmed `1..40` chars; `Enter` commits, `Escape` cancels | Updates `track.name` |
| Delete Track | `×` button on track row | Disabled when `tracksInLayer.length === 1`. If track has `>= 1` cue → `confirmAction` naming track + cue count | Removes track, its cues, and clears `selectedCueId` if affected |

---

## 3. Timeline Dock Vertical Resize & Synchronized Scroll (`FR-019..020`)

- Top edge splitter (`#tl-resize-handle`, height `6px`, `cursor: ns-resize`, centered subtle grab pill) spans full width of `#timeline-dock`.
- Dragging vertically updates `--timeline-height` immediately on `document.documentElement` and persists `timelineHeightPx` on `pointerup` into `ShowStore` view state + `localStorage`.
- Runtime clamp: `min = 176px`, `max = Math.min(900, Math.max(220, Math.floor(window.innerHeight * 0.65)))` (strictly within `TimelineViewState.timelineHeightPx` `[176, 900]` even on tall/4K displays).
- `window.resize` re-clamps `--timeline-height` automatically so the sky stage and top bar always keep usable space.
- `#tl-track-labels` and `#tl-lanes` share exact row heights (`LAYER_ROW_HEIGHT = 32px`, `TRACK_ROW_HEIGHT = 46px`) and synchronize `scrollTop` bidirectionally; `#tl-ruler` remains sticky at top of `#tl-scroll`.

---

## 4. Sky Stage Overlay Visibility Contract (`FR-011..013`)

- Visible cue filter: `layer.visible && playheadSec >= cue.startTime - 1e-4 && playheadSec <= cue.startTime + totalDurationSec + 1e-4`.
- `skyOverlay.updatePlayhead(timeSec)` runs during both manual scrubbing and `Play Preview` playback, updating DOM only when the visible cue ID list changes.
- Clicking empty sky deselects `selectedCueId` without launching fireworks.
- Dragging any visible marker updates `(x, y)` only; preserves any `customAscentSec` / `customAfterglowSec`.

---

## 5. HUD Surface Elevation Tokens & Half-Screen Responsive Breakpoints (`FR-001..004`, `FR-022..023`)

### Tonal Hierarchy (WCAG AA Compliant)

| Surface Role | Hex / Token | Contrast Role |
|--------------|-------------|---------------|
| Sky Canvas | `#000000` (`--bg-sky`) | Pure black backdrop for HDR fireworks |
| Timeline Lanes (odd / even) | `#111111` / `#15151a` (`--surface-lanes`, `--surface-lanes-alt`) | Base HUD tone clearly separated from `#000000` sky |
| Sidebar & Track Labels | `#18181f` (`--surface-panel`) | Distinct container level for catalog & track headers |
| Top Bar, Timeline Toolbar & Layer Headers | `#202029` / `#242430` (`--surface-elevated`, `--surface-layer`) | Prominent structural chrome & layer grouping |
| Controls, Inputs, Time Ruler & Modals | `#2a2a36` hover `#343444` (`--surface-control`, `--surface-control-hover`) | Clear clickable affordances |
| Borders (structural / interactive) | `#323242` / `#46465c` (`--border-subtle`, `--border-strong`) | Crisp region delineation |
| Text (primary / secondary / muted) | `#f2f4f8` / `#b8bfd0` / `#8f97ab` | Primary ~14:1, Secondary ~7.5:1, Muted ~4.7:1 on `#18181f` |

### Responsive Desktop Breakpoints
- **`> 1180px` (Full-screen 16:9 desktop)**: Single-row `50px` top bar, `276px` sidebar, `208px` track-label column, single-row timeline toolbar + inspector.
- **`<= 1180px` (Compact desktop)**: Tightened spacing, narrower title input (`140px`), compact toolbar controls.
- **`<= 960px` (Half-screen 16:9 desktop, verified at `960×1040`, `800×900`, `768×720`)**:
  - Top bar switches to a clean 2-row flex layout (`--topbar-height` auto/84px) so all controls (`title`, `Play Preview`, `Stop`, `time`, `Play Show`, `Loop`, `Modo Teste`, `Novo`, `Abrir .fw`, `Salvar .fw`) stay fully visible with zero overlap or horizontal overflow.
  - Sidebar width compacts to `224px` (still toggleable via `Tab` or sidebar button).
  - Timeline toolbar wraps cleanly onto 2 structured rows (general tools on top, selected-cue inspector below).
  - Track-label column compacts to `168px` with legible truncated names + full tooltip + accessible layer/track action buttons.
