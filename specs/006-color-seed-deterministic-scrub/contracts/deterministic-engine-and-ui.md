# Contract: Deterministic Engine, Color Picker, Context Menu & Store/MCP Extensions

**Feature**: `006-color-seed-deterministic-scrub` | **Date**: 2026-12-20

---

## 1. Pure Seed & Color Helpers (`src/show/SeededRandom.ts`)

```ts
export const SEED_MIN = 1;
export const SEED_MAX = 999_999;
export const DEFAULT_CUSTOM_COLOR_HEX = '#00f5d4';

export interface SeededRng {
  next(): number;            // [0, 1)
  nextUint32(): number;      // [0, 0xffffffff]
  range(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  fork(salt: number): SeededRng;
}

export function sanitizeSeed(raw: unknown, fallback?: number): number;
export function generateRandomSeed(): number;
export function deriveLegacyCueSeed(cueId: string, index: number): number;
export function isValidHexColor(raw: unknown): raw is string;
export function normalizeCustomColorHex(raw: unknown, fallback?: string): string;
export function hexToRgb(hex: string): RGB;
export function normalizeCustomFireworkRgb(hex: string): RGB;
export function createSeededRng(seed: number): SeededRng;
export function nextMulberry32State(state: number): number;
export function mulberry32ToUnit(state: number): number;
```

---

## 2. Deterministic Engine Contract (`src/engine/FireworkEngine.ts`)

```ts
export const FIXED_SIM_DT = 1 / 60;

export interface CueLaunchOptions {
  ascentSec?: number;
  particleTimeScale?: number;
  seed?: number;
  customColorHex?: string;
  silent?: boolean;
  forcedSpectrumIndex?: number; // Test Mode anti-repeat bag
}

export interface FireworkEngineDeterministicAPI {
  /** Switches between free sandbox (GPU-TF allowed) and deterministic timeline (CPU SparkPool, lod=1.0) */
  setDeterministicMode(enabled: boolean): void;

  /** Launches a single cue with deterministic seed + optional custom color */
  launchAtNormalizedPoint(
    nx: number,
    ny: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId,
    options?: CueLaunchOptions
  ): void;

  /** Advances physics by exact dt without uploading GPU buffers (used during batch scrub replay) */
  stepSimulation(dt: number): void;

  /** Uploads current SparkPool / SmokePool / FlashPool / LightManager state to GPU */
  commitToRenderer(): void;

  /**
   * Reconstructs the exact visual frame for `targetTimeSec` over `cues` (visible cues only).
   * Uses incremental forward stepping when valid and safe, or resets and replays from active window start.
   * Always silent (no audio burst) and commits once at targetTimeSec.
   */
  seekShowToTime(
    visibleCues: readonly ShowCue[],
    targetTimeSec: number,
    forceRebuild?: boolean
  ): void;

  /**
   * Renders an isolated live preview of a single cue at its representative post-burst instant
   * without altering the caller's timeline playhead.
   */
  previewSingleCue(cue: ShowCue, previewOffsetSec?: number): void;

  /** Freezes or steps engine clock explicitly; never advances while paused */
  getElapsedTime(): number;
}
```

---

## 3. ShowStore Extensions (`src/show/ShowStore.ts`)

- `AddCueInput`: adds optional `seed?: number` (defaults to `generateRandomSeed()`) and `customColorHex?: string` (normalized & required when `colorPalette === 'custom'`).
- `UpdateCuePatch`: adds optional `seed?: number` and `customColorHex?: string`.
- `ShowStore.updateCue(cueId, patch)`:
  - Sanitizes `seed` into `[1, 999999]`.
  - When `colorPalette === 'custom'`, stores normalized `customColorHex` (falling back to existing `cue.customColorHex` or `DEFAULT_CUSTOM_COLOR_HEX`); when switching away from `'custom'`, deletes `customColorHex`.
  - When `patch.type` changes:
    - Clears `customAscentSec` if switching to or from `'mine'`.
    - Checks track overlap with the next cue on the same track; if default duration exceeds available space, automatically clamps `customAfterglowSec` (and `customAscentSec` if needed) to fit within `[MIN_CUE_DURATION_SEC, availableGap]`, or rejects cleanly (`return null`) if `availableGap < MIN_CUE_DURATION_SEC`.
- `ShowStore.duplicateCue(cueId, cueDurationSec?)`:
  - Preserves `type`, `colorPalette`, `customColorHex`, `customAscentSec`, `customAfterglowSec`, `x`, `y`.
  - Assigns a **fresh random `seed`** (`generateRandomSeed()`, distinct from original cue's seed).

---

## 4. UI Contracts (`Sidebar`, `TimelineView`, `CueContextMenu`)

### `Sidebar` (`src/ui/Sidebar.ts`)
- Renders palette swatches with:
  1. `Autêntica` (default selected)
  2. `Aleatório` (white circle `#ffffff` with centered red `?` `#e6233b`)
  3. 7 chemical presets (`gold`..`silver`)
  4. `Show Multi`
  5. **Color Picker swatch** (`custom`): clicking opens/activates custom color selection (`<input type="color">`) and updates `activeCustomColorHex`, displaying the picked hex color directly on the swatch and caption in both `sandbox` and `builder` modes.
- Callbacks extended:
  - `onSelectColor(id: ColorPaletteId, customColorHex?: string): void`
  - `onDragStart(type: FireworkTypeId, color: ColorPaletteId, customColorHex: string | undefined, clientX: number, clientY: number): void`
- Methods: `getSelectedCustomColorHex(): string`.

### `CueContextMenu` (`src/ui/CueContextMenu.ts`)
Opened via right-click (`contextmenu`) on any `.tl-clip` block in `TimelineView`:
```ts
export interface CueContextMenuCallbacks {
  onChangeType(cueId: string, nextType: FireworkTypeId): boolean;
  onChangeSeed(cueId: string, nextSeed: number): void;
  onChangeColor(cueId: string, palette: ColorPaletteId, customColorHex?: string): void;
  onDuplicate(cueId: string): void;
  onDelete(cueId: string): void;
  onClose(): void;
}
```
- **Positioning**: Anchored near `(clientX, clientY)` and clamped inside `[8px, innerWidth - menuW - 8px]` × `[8px, innerHeight - menuH - 8px]`.
- **Controls (Compact Complete — Q4=A)**:
  - Firework type dropdown (`<select>` with all 17 types).
  - Seed live slider (`<input type="range" min="1" max="999999">`), manual numeric input (`<input type="number" min="1" max="999999">`), and quick randomize button (`🎲` / SVG icon).
  - Color quick swatches (including `Autêntica`, `Aleatório` white `?` red, 7 chemical colors, `Show Multi`) + inline `<input type="color">` custom picker.
  - Footer buttons: `Duplicar` and `Excluir`.
- **Immediate Persistence**: Every control commits directly to `ShowStore` on `input`/`change` (no Apply/Save button). Closing via click outside or `Escape` fires `onClose()` so `main.ts` exits isolated cue preview (if active) and restores the unchanged playhead frame.

---

## 5. MCP Backward-Compatible Extensions (`src/mcp/ShowSession.ts` & `src/mcp/createMcpServer.ts`)

- `getPyroLabCatalog()` exposes all 11 color entries (including `random` and `custom`) and seed limits (`minSeed: 1`, `maxSeed: 999999`).
- `add_cues` and `update_cues` accept optional `seed?: number` and `customColorHex?: string` (required when `colorPalette === 'custom'`).
- Existing MCP calls omitting `seed` continue to work identically (receiving a valid auto-generated seed).
