# Data Model: Ajustes de HUD, Controle de Tempo, Camadas e Responsividade

**Feature**: `004-builder-hud-timeline-ux`  
**Date**: 2026-12-20  
**Spec**: [spec.md](./spec.md)

## Entity Relationship Diagram

```mermaid
erDiagram
    ShowProject ||--|{ ShowLayer : "contains (1..N)"
    ShowLayer ||--|{ ShowTrack : "owns (1..N)"
    ShowTrack ||--o{ ShowCue : "schedules non-overlapping (0..N)"
    ShowProject ||--|| ShowSettings : "configures"
    ShowProject ||--|| TimelineViewState : "tracks editor state"

    ShowProject {
        string title
        string createdAt
        string updatedAt
        number durationSec
    }

    ShowLayer {
        string id
        string name
        boolean collapsed
        boolean visible
    }

    ShowTrack {
        string id
        string layerId
        string name
    }

    ShowCue {
        string id
        string trackId
        FireworkTypeId type
        ColorPaletteId colorPalette
        number startTime
        number x
        number y
        number customAscentSec "optional"
        number customAfterglowSec "optional"
    }

    ShowSettings {
        boolean waterEnabled
        boolean loopShow
        boolean muted
    }

    TimelineViewState {
        number playheadSec
        number zoomPxPerSec
        boolean snapEnabled
        string selectedCueId "nullable"
        number timelineHeightPx
    }
```

---

## Core Entities & Validation Rules

### 1. `ShowLayer` (NEW)
Represents an isolated logical layer in the timeline (e.g., `"minas-start-show"`, `"peony-start-show"`).

| Field | Type | Constraints / Defaults | Notes |
|-------|------|------------------------|-------|
| `id` | `string` | Non-empty, unique within `project.layers` | e.g., `layer-1` |
| `name` | `string` | Trimmed, length `1..40`; default `"Camada N"` | Editable inline in timeline |
| `collapsed` | `boolean` | Default `false` | Visual-only collapse of child tracks in timeline; does NOT silence playback |
| `visible` | `boolean` | Default `true` | Eye toggle (`FR-015`): when `false`, cues in this layer do NOT fire in `Play Preview` or `Play Show` and their sky markers stay hidden |

**Invariants**:
- `project.layers.length >= 1` (`SHOW_LIMITS.MIN_LAYERS = 1`). No restrictive UI maximum (`.fw` v2 binary supports up to `65535`).
- Deleting the last remaining layer is forbidden.
- Deleting a layer removes all of its `ShowTrack` entries and all `ShowCue` entries belonging to those tracks, and clears `view.selectedCueId` if it referenced a deleted cue.
- Deleting a layer with `>= 1` cue across its tracks requires explicit user confirmation before mutation.

---

### 2. `ShowTrack` (UPDATED)
Represents a single exclusive-occupancy horizontal track owned by one `ShowLayer`.

| Field | Type | Constraints / Defaults | Notes |
|-------|------|------------------------|-------|
| `id` | `string` | Non-empty, unique within `project.tracks` | e.g., `track-1` |
| `layerId` | `string` | Must reference an existing `ShowLayer.id` | Establishes parent layer membership |
| `name` | `string` | Trimmed, length `1..40`; default `"Faixa N"` (scoped per layer) | Editable inline in timeline |

**Invariants**:
- Every `ShowLayer` MUST own at least `1` `ShowTrack` (`SHOW_LIMITS.MIN_TRACKS_PER_LAYER = 1`).
- No restrictive UI maximum per layer or per project (`.fw` v2 binary supports up to `65535` tracks total).
- **Exclusive Time Occupancy (`FR-016`)**: For any two distinct cues `a`, `b` on the same `trackId`, their active intervals `[a.startTime, a.endTime)` and `[b.startTime, b.endTime)` MUST NOT overlap (`a.startTime >= b.endTime - EPS` or `b.startTime >= a.endTime - EPS`, where `EPS = 0.005s`).
- Deleting the sole remaining track of a layer is forbidden.
- Deleting a track with `>= 1` cue requires explicit user confirmation before mutation.

---

### 3. `ShowCue` (UPDATED)
Represents a scheduled firework event inside a specific `ShowTrack`.

| Field | Type | Constraints / Defaults | Notes |
|-------|------|------------------------|-------|
| `id` | `string` | Non-empty, unique within `project.cues` | |
| `trackId` | `string` | Must reference an existing `ShowTrack.id` | Determines owning track and transitively owning `ShowLayer` |
| `type` | `FireworkTypeId` | One of the 17 canonical firework types | |
| `colorPalette` | `ColorPaletteId` | One of the 9 canonical chemical palettes | |
| `startTime` | `number` | Finite, `[0, SHOW_LIMITS.MAX_DURATION_SEC]` | Left edge of timeline block (launch instant) |
| `x` | `number` | Finite, `[0.04, 0.96]` | Normalized sky X target |
| `y` | `number` | Finite, `[0.06, 0.82]` | Normalized sky Y target |
| `customAscentSec` | `number \| undefined` | Optional. If defined: `0` for `mine`; `[0.25, 29.65]` for rocket types | Overrides ballistic default ascent duration; preserved when dragging `y` (`FR-013`) |
| `customAfterglowSec` | `number \| undefined` | Optional. If defined: `[0.35, 30.0]` | Overrides default post-burst particle duration; drives proportional slow-motion `timeScale = defaultAfterglow / effectiveAfterglow` |

**Derived Timing Values (`resolveCueTiming(cue)`)**:
- `hasAscent = (cue.type !== 'mine')`
- `ascentSec = hasAscent ? (cue.customAscentSec ?? estimateAscentDuration(cue.type, cue.y)) : 0`
- `defaultAfterglowSec = getDefaultAfterglowDuration(cue.type)`
- `afterglowSec = cue.customAfterglowSec ?? defaultAfterglowSec`
- `totalDurationSec = round2(ascentSec + afterglowSec)` (bounded within `[0.60, 30.0]` when customized)
- `particleTimeScale = defaultAfterglowSec / afterglowSec` (e.g., `1.0` default, `< 1.0` slow-motion, `> 1.0` fast-motion)
- `endTime = cue.startTime + totalDurationSec`

**Timing Mutation Rules**:
1. **Peak Drag (`updateCuePeak(cueId, nextAscentSec)`)**:
   - No-op for `mine` (`hasAscent === false`).
   - Keeps `total = effectiveAscent + effectiveAfterglow` constant.
   - Clamps `ascent = clamp(nextAscentSec, 0.25, total - 0.35)`.
   - Writes `customAscentSec = round2(ascent)` and `customAfterglowSec = round2(total - ascent)`.
2. **Right-Edge Stretch (`resizeCueDuration(cueId, nextTotalSec)`)**:
   - Computes neighbor cap: `maxBeforeNeighbor = nextCueOnSameTrack ? nextCueOnSameTrack.startTime - cue.startTime : Infinity`.
   - Computes minimum total: `minTotal = Math.max(0.60, Math.round(defaultTotal * 0.35 * 100) / 100)`.
   - Clamps `targetTotal = clamp(nextTotalSec, minTotal, Math.min(30.0, maxBeforeNeighbor))`.
   - If `hasAscent`: scales proportionally `k = targetTotal / currentTotal`, `nextAscent = clamp(currentAscent * k, 0.25, targetTotal - 0.35)`, `nextAfterglow = targetTotal - nextAscent`.
   - If `!hasAscent` (`mine`): `nextAscent = 0`, `nextAfterglow = targetTotal`.
   - Auto-expands `project.durationSec` if `cue.startTime + targetTotal + 2 > project.durationSec`.

---

### 4. `TimelineViewState` (UPDATED)
Editor viewport and interaction state persisted in `.fw` v2.

| Field | Type | Constraints / Defaults | Notes |
|-------|------|------------------------|-------|
| `playheadSec` | `number` | `[0, project.durationSec]`; default `0` | Governs playhead-gated sky marker visibility (`FR-011`) |
| `zoomPxPerSec` | `number` | `[16, 240]`; default `64` | Horizontal timeline scale |
| `snapEnabled` | `boolean` | Default `true` | Grid snapping toggle (`Alt` bypasses temporarily) |
| `selectedCueId` | `string \| null` | `null` or valid `ShowCue.id` | Selected block for inspector |
| `timelineHeightPx` | `number` | `[176, 900]` (further clamped to `65%` viewport height at runtime); default `256` | User-resized timeline dock height (`FR-020`) |

---

### 5. Default New Project Factory (`createDefaultShowProject`)
Per `FR-014`, a brand-new show initializes with:
- `layers`: `[{ id: 'layer-1', name: 'Camada 1', collapsed: false, visible: true }]`
- `tracks`: `[{ id: 'track-1', layerId: 'layer-1', name: 'Faixa 1' }]`
- `cues`: `[]`
- `durationSec`: `30`
- `view`: `{ playheadSec: 0, zoomPxPerSec: 64, snapEnabled: true, selectedCueId: null, timelineHeightPx: 256 }`

---

## State Transitions & Derived Visibility

### Sky Marker Visibility Predicate (`isCueMarkerVisible`)
A cue's explosion marker is rendered on `SkyStageOverlay` **if and only if**:
1. `layer.visible === true` (where `layer` owns `cue.trackId`), **AND**
2. `playheadSec >= cue.startTime - 1e-4 && playheadSec <= cue.startTime + resolveCueTiming(cue).totalDurationSec + 1e-4`.

Selecting a cue outside the playhead range or dropping a cue away from the playhead does NOT alter `playheadSec` and does NOT render its marker.

### Playback Cue Eligibility (`ShowPlayback.prepareSortedCues`)
A cue is scheduled in `Play Preview` and `Play Show` **if and only if** its owning `ShowLayer.visible === true`. Layer `collapsed` state has zero effect on playback.
