# Contract: `.fw` Binary Format v3 (with v1/v2 Backward Compatibility)

**Feature**: `006-color-seed-deterministic-scrub` | **Owner**: `src/show/FwFormat.ts`

---

## 1. Container Layout (Unchanged Framing)

All multi-byte integers and IEEE-754 floats are **little-endian**.

| Offset | Size (bytes) | Field | Value / Rules |
| :---: | :---: | :--- | :--- |
| `0` | `4` | Magic | ASCII `"PYFW"` (`0x50 0x59 0x46 0x57`) |
| `4` | `2` | Version (`uint16`) | `1`, `2`, or `3` (encoder always writes `3`) |
| `6` | `2` | Reserved (`uint16`) | `0` |
| `8` | `4` | PayloadLength (`uint32`) | Exact byte length `N` of payload |
| `12` | `4` | CRC-32 (`uint32`) | IEEE 802.3 CRC-32 over bytes `[4..11]` concatenated with `[16..16+N-1]` |
| `16` | `N` | Payload | Version-specific payload |
| `16 + N` | `4` | EOF Sentinel | ASCII `"FWEN"` (`0x46 0x57 0x45 0x4E`) |

---

## 2. Payload v3 Layout

Sections 1–4 (`Show Metadata`, `Settings & Editor View State`, `Layers`, `Tracks`) are **identical to v2**.

### Section 5: Cues (`v3`)

- `cueCount`: `uint32` (`<= 2000`)
- Repeated `cueCount` times:

| Field | Type | Validation / Encoding |
| :--- | :--- | :--- |
| `id` | `string` (`uint16` byte len + UTF-8) | Non-empty, unique within project |
| `trackIndex` | `uint16` | `< trackCount` |
| `typeCode` | `uint8` | Index in `FIREWORK_TYPE_ORDER` (`0..16`) |
| `colorCode` | `uint8` | Index in `COLOR_PALETTE_ORDER` (`0..10`; `9 = 'random'`, `10 = 'custom'`) |
| `startTime` | `float64` | Finite, `[0, 3600]` |
| `x` | `float64` | Finite, `[0.04, 0.96]` |
| `y` | `float64` | Finite, `[0.06, 0.82]` |
| `seed` | `uint32` | Integer in `[1, 999999]` |
| `cueFlags` | `uint8` | Bitmask: `0x01 = CUSTOM_ASCENT`, `0x02 = CUSTOM_AFTERGLOW`, `0x04 = CUSTOM_COLOR` (bits `0x08..0x80` must be `0`) |
| `customAscentSec` *(if `cueFlags & 0x01`)* | `float64` | `0` for `mine`, `[0.25, 29.65]` for rockets |
| `customAfterglowSec` *(if `cueFlags & 0x02`)* | `float64` | `[0.35, 30.0]` |
| `customColorRgb` *(if `cueFlags & 0x04`)* | `uint8[3]` (`r`, `g`, `b`) | Required when `colorCode === 10` (`'custom'`); forbidden otherwise. Decoded as `#rrggbb` lowercase hex. |

---

## 3. Backward Compatibility Rules (`v1` & `v2`)

1. **Decoding `v1`**:
   - Accepts `colorCode` in `0..8`.
   - Wraps legacy tracks into `Camada 1` (`layer-1`, visible, expanded).
   - Assigns `seed = deriveLegacyCueSeed(cue.id, cueIndex)` deterministically so repeated opens always yield identical seeds.
2. **Decoding `v2`**:
   - Accepts `colorCode` in `0..8`.
   - Preserves layers, tracks, `timelineHeightPx`, `customAscentSec`, `customAfterglowSec`.
   - Assigns `seed = deriveLegacyCueSeed(cue.id, cueIndex)` deterministically.
3. **Encoding**:
   - `encodeFwFile(project)` always outputs `FORMAT_VERSION_V3 = 3`.
   - Rejects invalid `seed` (outside `[1, 999999]`), missing/malformed `customColorHex` when `colorPalette === 'custom'`, or unknown bit flags with `FwFileError('INVALID_DATA', ...)`.
4. **Error Codes**:
   - Preserves all existing `FwFileErrorCode` values (`INVALID_SIZE`, `INVALID_MAGIC`, `UNSUPPORTED_VERSION`, `TRUNCATED_OR_EXTRA`, `CHECKSUM_MISMATCH`, `INVALID_DATA`).
