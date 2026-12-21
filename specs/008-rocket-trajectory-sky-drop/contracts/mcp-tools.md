# Contract: PyroLab MCP Tools & Resources (`src/mcp/`, `src/show/`)

**Feature**: `008-rocket-trajectory-sky-drop` | **Date**: 2026-12-21

All changes are strictly additive and backward-compatible with existing MCP clients.

## 1. `get_pyrolab_catalog` & `pyrolab://catalog`

Add `trajectory` section inside `limits` (and top-level guidance note):

```json
{
  "limits": {
    "launchX": { "min": 0.04, "max": 0.96, "autoSpread": 0.06 },
    "launchAngleDeg": { "min": -60, "max": 60, "zeroMeaning": "vertical upward", "autoMaxAbsDeg": 18 },
    "swayIntensity": { "min": 0, "max": 1, "zeroMeaning": "completely straight (0%)", "autoRange": [0.14, 0.38] }
  }
}
```

## 2. `add_cues`

### New Optional Fields per Cue Item (`cues[]`)

| Field | Type | Validation | Behavior |
|-------|------|------------|----------|
| `launchX` | `number` (optional) | Finite in `[0.04, 0.96]` | Fixes base launch X (ignores seed). Omitted = automatic from seed. |
| `launchAngleDeg` | `number` (optional) | Finite in `[-60, 60]` | Fixes departure angle in degrees from vertical (`0` = straight up). Omitted = automatic from seed. |
| `swayIntensity` | `number` (optional) | Finite in `[0, 1]` | Fixes lateral sway (`0` = straight, `1` = max sway). Omitted = automatic from seed. |

### Auto-Track Allocation Parity (FR-022, Q2=B)

- When `layerId`, `layerName`, and `trackId` are all omitted:
  - Target layer defaults to the **first visible layer** (falling back to `layers[0]` if all layers are hidden, with a warning if hidden).
  - Scans tracks inside that target layer top-to-bottom for the first non-overlapping slot at `[startTime, startTime + durationSec]`.
  - Automatically creates a new track inside that same layer if all its tracks collide (never jumping across layers).
- When `layerId` or `layerName` IS specified (and `trackId` is omitted): continues scanning top-to-bottom within that specified layer and creating a new track inside it if full.

### Non-Ascent (`mine`) Warning Rule (FR-021, Q5=A)

- If a cue item has `!hasRocketAscent(type)` (e.g., `mine`) AND includes any of `launchX`, `launchAngleDeg`, or `swayIntensity`:
  - The cue IS created normally (operation does NOT fail or abort the batch).
  - Those ascent-only fields are ignored (stored as `undefined`).
  - Response includes `warnings: string[]` with an actionable message identifying the cue index/id and ignored fields.

### Response Additions

Each entry in `added[]` includes resolved trajectory fields & modes (`launchX`, `launchAngleDeg`, `swayIntensity`, `launchXMode`, `launchAngleMode`, `swayMode`), plus optional `warnings?: string[]` when any non-fatal warnings were produced.

## 3. `update_cues`

### New Optional Patch Fields (`patch`)

| Field | Type | Validation | Behavior |
|-------|------|------------|----------|
| `launchX` | `number \| null` (optional) | `number` in `[0.04, 0.96]` or `null` | `number` sets fixed launch X; `null` restores automatic seed mode. |
| `launchAngleDeg` | `number \| null` (optional) | `number` in `[-60, 60]` or `null` | `number` sets fixed departure angle; `null` restores automatic seed mode. |
| `swayIntensity` | `number \| null` (optional) | `number` in `[0, 1]` or `null` | `number` sets fixed lateral sway (including `0`); `null` restores automatic seed mode. |

### Non-Ascent (`mine`) Warning Rule (FR-021, Q5=A)

- If a matched cue has `!hasRocketAscent(effectiveType)` and the patch supplies non-null `launchX`, `launchAngleDeg`, or `swayIntensity`, those fields are ignored for that cue, all other patch fields apply normally, and an explanatory entry is added to `warnings[]` in the response.

## 4. `inspect_show` & `pyrolab://show/current`

Each cue in `cues[]` (`InspectedCueDetail`) exposes:

```ts
{
  // existing fields: id, layerId, trackId, type, colorPalette, customColorHex?, seed, startTime, ascentSec, burstTime, afterglowSec, endTime, totalDurationSec, x, y, customAscentSec?, customAfterglowSec?
  launchX: number;                 // effective resolved value (or cue.x for mine)
  launchAngleDeg: number;          // effective resolved value (0 for mine)
  swayIntensity: number;           // effective resolved value (0 for mine)
  launchXMode: 'auto' | 'fixed';   // 'fixed' if cue.launchX !== undefined else 'auto'
  launchAngleMode: 'auto' | 'fixed';
  swayMode: 'auto' | 'fixed';
}
```

## 5. Live Bridge Synchronization (FR-023)

- `LiveBridgeServer` and `McpBridgeClient` serialize/deserialize full `ShowProject` snapshots via `.fw` v4 (`encodeFwFile` / `decodeFwFile`) or JSON project snapshot, preserving `launchX`, `launchAngleDeg`, and `swayIntensity` across browser ↔ MCP round-trips and quick Undo.
