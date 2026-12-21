# Contract: `.fw` Binary Format v4 (`src/show/FwFormat.ts`)

**Feature**: `008-rocket-trajectory-sky-drop` | **Date**: 2026-12-21

## Container Header & Compatibility

- **Magic**: `PYFW` (`0x50 0x59 0x46 0x57`)
- **Writer version**: `4` (`FORMAT_VERSION_V4 = 4`, `uint16` little-endian)
- **Reader supported versions**: `1`, `2`, `3`, `4`
- **Checksum & Sentinel**: Unchanged — IEEE 802.3 CRC-32 over version + payload + trailing `FWEN` (`0x46 0x57 0x45 0x4E`).

## Per-Cue Binary Record Changes (v4)

Existing cue fields remain identical in order and encoding through `customAfterglowSec`.

### Cue Bitflags (`uint8`)

| Bit | Mask | Constant | Present in Versions | Optional Payload Following Existing Fields |
|-----|------|----------|---------------------|--------------------------------------------|
| 0 | `0x01` | `CUE_FLAG_CUSTOM_ASCENT` | v2, v3, v4 | `Float64` `customAscentSec` (`0.25..29.65`, or `0` for `mine`) |
| 1 | `0x02` | `CUE_FLAG_CUSTOM_AFTERGLOW` | v2, v3, v4 | `Float64` `customAfterglowSec` (`0.35..30.0`) |
| 2 | `0x04` | `CUE_FLAG_CUSTOM_COLOR` | v3, v4 | `uint8` R, `uint8` G, `uint8` B (when `colorPalette === 'custom'`) |
| 3 | `0x08` | `CUE_FLAG_CUSTOM_LAUNCH_X` | v4 | `Float64` `launchX` (`0.04..0.96`) |
| 4 | `0x10` | `CUE_FLAG_CUSTOM_LAUNCH_ANGLE` | v4 | `Float64` `launchAngleDeg` (`-60..60`) |
| 5 | `0x20` | `CUE_FLAG_CUSTOM_SWAY` | v4 | `Float64` `swayIntensity` (`0..1`) |

### Strict Decoding Validation Rules

1. Version-scoped unknown flag check:
   - v1: no flags byte.
   - v2: `(cueFlags & ~0x03) === 0`.
   - v3: `(cueFlags & ~0x07) === 0`.
   - v4: `(cueFlags & ~0x3f) === 0`.
   - Any unknown bit throws `FwFileError('INVALID_DATA')`.
2. Range & ascent validation on v4 optional fields:
   - If any of `0x08 | 0x10 | 0x20` is set for a cue with `!hasRocketAscent(type)` (e.g., `mine`), throw `FwFileError('INVALID_DATA')` (encoder strips these fields before encoding if somehow present, or rejects invalid states).
   - `launchX`: must be finite and in `[0.04, 0.96]`.
   - `launchAngleDeg`: must be finite and in `[-60, 60]`.
   - `swayIntensity`: must be finite and in `[0, 1]`.
3. Zero-value distinction:
   - `swayIntensity = 0` sets bit `0x20` and writes `0.0` (decoded back as `0`, fixed straight mode).
   - `launchAngleDeg = 0` sets bit `0x10` and writes `0.0` (decoded back as `0`, fixed vertical launch mode).
   - Unset bits decode to `undefined` (automatic seed-driven mode).
4. Legacy v1/v2/v3 decoding:
   - `launchX`, `launchAngleDeg`, `swayIntensity` are all `undefined` (automatic seed-driven mode).
