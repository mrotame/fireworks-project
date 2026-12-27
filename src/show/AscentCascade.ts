import { DEFAULT_LAYER_KIND, type ShowCue, type ShowLayer, type ShowSettings } from './ShowTypes';

/**
 * Feature 023 — pure cascade resolution of the ascent-presentation decisions.
 *
 * Two INDEPENDENT tri-state channels (visual / audio) exist at three scopes:
 * cue → layer → project. `undefined` at a scope = inherit; the effective state
 * is the first EXPLICIT boolean found in cue → layer → project order, falling
 * back to the feature-019 project setting (`=== true`) when all inherit —
 * preserving the classic behavior bit for bit (FR-003). Audio-kind layers are
 * ignored by construction (they carry no fireworks).
 */
export interface AscentPresentation {
  hideVisuals: boolean;
  muteAudio: boolean;
}

function firstExplicit(
  cueValue: boolean | undefined,
  layerValue: boolean | undefined,
  projectDecides: boolean
): boolean {
  if (cueValue !== undefined) return cueValue;
  if (layerValue !== undefined) return layerValue;
  return projectDecides;
}

export function resolveAscentPresentation(
  cue: ShowCue | undefined,
  layer: ShowLayer | undefined,
  settings: ShowSettings
): AscentPresentation {
  const audioLayer =
    layer !== undefined && (layer.kind ?? DEFAULT_LAYER_KIND) === 'audio';
  const layerHide = audioLayer ? undefined : layer?.hideAscentVisuals;
  const layerMute = audioLayer ? undefined : layer?.muteLaunchAudio;
  return {
    hideVisuals: firstExplicit(
      cue?.hideAscentVisuals,
      layerHide,
      settings.hideAscentVisuals === true
    ),
    muteAudio: firstExplicit(
      cue?.muteLaunchAudio,
      layerMute,
      settings.muteLaunchAudio === true
    ),
  };
}

/**
 * Quick-toggle semantics (FR-013): clicking the status icon inverts the LOCAL
 * cue override against the CURRENT effective state — effective true ⇒ writes
 * false; otherwise writes true. Never returns undefined: returning to "herdar"
 * stays a dedicated action in the inspector/context menu.
 */
export function invertAscentOverride(effective: boolean): boolean {
  return !effective;
}

/** Strict domain validation for MCP/store edges: only `true`, `false` or `undefined`. */
export function isValidAscentToggle(value: unknown): value is boolean | undefined {
  return value === undefined || typeof value === 'boolean';
}