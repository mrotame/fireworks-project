# Contract: Proprietary Binary Format `.fw` (v2 with v1 Compatibility)

**Feature**: `004-builder-hud-timeline-ux`  
**Module**: `src/show/FwFormat.ts`  
**Endianness**: Little-endian throughout (`DataView(..., true)`)

## Container Envelope (Unchanged from v1)

| Offset | Size | Type | Description |
|--------|------|------|-------------|
| `0` | 4 | ASCII | Magic bytes: `"PYFW"` (`0x50 0x59 0x46 0x57`) |
| `4` | 2 | `uint16` | Format version: `1` (legacy read-only) or `2` (current read/write) |
| `6` | 2 | `uint16` | Reserved flags (`0`) |
| `8` | 4 | `uint32` | Payload byte length `N` |
| `12` | 4 | `uint32` | IEEE 802.3 CRC-32 over header bytes `[4..11]` + payload bytes `[16..16+N-1]` |
| `16` | `N` | bytes | Versioned binary payload |
| `16+N` | 4 | ASCII | EOF sentinel: `"FWEN"` (`0x46 0x57 0x45 0x4E`) |

Total file size MUST equal `16 + N + 4`. Any mismatch throws `FwFileError('TRUNCATED_OR_EXTRA')`.

---

## Version 2 Payload Layout (`version === 2`)

Strings are encoded as `uint16 byteLength` followed by UTF-8 bytes (decoded with `{ fatal: true }`).

### Section 1: Show Metadata
1. `title: string` (1..120 chars after trim)
2. `createdAt: string` (non-empty ISO-8601)
3. `updatedAt: string` (non-empty ISO-8601)
4. `durationSec: float64` (`[5, 3600]`)

### Section 2: Settings & Editor View State
1. `boolFlags: uint8`
   - bit `0` (`0x01`): `settings.waterEnabled`
   - bit `1` (`0x02`): `settings.loopShow`
   - bit `2` (`0x04`): `settings.muted`
   - bit `3` (`0x08`): `view.snapEnabled`
2. `playheadSec: float64` (`[0, durationSec]`)
3. `zoomPxPerSec: float64` (`[16, 240]`)
4. `timelineHeightPx: uint16` (`[176, 900]`)
5. `selectedCueId: string` (`""` represents `null`)

### Section 3: Layers (`ShowLayer[]`)
1. `layerCount: uint16` (`>= 1`, up to `65535`)
2. Repeated `layerCount` times:
   - `id: string` (non-empty, unique)
   - `name: string` (1..40 chars)
   - `layerFlags: uint8`
     - bit `0` (`0x01`): `collapsed`
     - bit `1` (`0x02`): `visible`

### Section 4: Tracks (`ShowTrack[]`)
1. `trackCount: uint16` (`>= layerCount`, up to `65535`)
2. Repeated `trackCount` times:
   - `id: string` (non-empty, unique)
   - `layerIndex: uint16` (`< layerCount`)
   - `name: string` (1..40 chars)

Validation invariant: every layer (`0..layerCount-1`) MUST have at least 1 track referencing it.

### Section 5: Cues (`ShowCue[]`)
1. `cueCount: uint32` (`<= SHOW_LIMITS.MAX_CUES`)
2. Repeated `cueCount` times:
   - `id: string` (non-empty, unique)
   - `trackIndex: uint16` (`< trackCount`)
   - `typeCode: uint8` (index into `FIREWORK_TYPE_ORDER`, `0..16`)
   - `colorCode: uint8` (index into `COLOR_PALETTE_ORDER`, `0..8`)
   - `startTime: float64` (`[0, 3600]`)
   - `x: float64` (`[0.04, 0.96]`)
   - `y: float64` (`[0.06, 0.82]`)
   - `cueFlags: uint8`
     - bit `0` (`0x01`): `hasCustomAscent`
     - bit `1` (`0x02`): `hasCustomAfterglow`
   - If `hasCustomAscent`: `customAscentSec: float64` (`0` for `mine`, `[0.25, 29.65]` otherwise)
   - If `hasCustomAfterglow`: `customAfterglowSec: float64` (`[0.35, 30.0]`)

Reader MUST consume 100% of payload bytes (`reader.remaining() === 0`).

---

## Version 1 Legacy Decode Contract (`version === 1`)

When `decodeFwFile` reads a file with `version === 1`:
1. Parses the exact v1 payload (Metadata → Flags/View → Flat Tracks → Cues without `cueFlags`).
2. Synthesizes a single default layer:
   `{ id: 'layer-1', name: 'Camada 1', collapsed: false, visible: true }`.
3. Assigns `layerId: 'layer-1'` to every decoded track.
4. Leaves `customAscentSec` and `customAfterglowSec` as `undefined` on all cues.
5. Sets `view.timelineHeightPx = SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX` (`256`).
6. Re-saving that project emits a valid `version === 2` `.fw` file.

---

## Error Codes Contract (`FwFileError`)

| Code | Trigger |
|------|---------|
| `INVALID_SIZE` | File `< 20` bytes |
| `INVALID_MAGIC` | Bytes `0..3` != `"PYFW"` |
| `UNSUPPORTED_VERSION` | `version !== 1 && version !== 2` |
| `TRUNCATED_OR_EXTRA` | Byte length mismatch or missing `"FWEN"` sentinel |
| `CHECKSUM_MISMATCH` | Computed CRC-32 != stored CRC-32 |
| `INVALID_DATA` | Invalid UTF-8, out-of-range fields, orphan track/layer/cue refs, empty layer with 0 tracks, or trailing unread payload bytes |
