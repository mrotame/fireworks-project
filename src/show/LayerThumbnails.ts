// Feature 013 / T002 — pure geometry of per-layer thumbnails (FR-001..FR-004).
// Derives render-only data from EXISTING show data (contracts/layer-thumbnails.md
// §1, research R5): no new domain fields, no persistence, no DOM, no Three.js.
// Shared with the MCP typecheck surface via src/show/ but NOT imported by the
// MCP server (bundle must stay unchanged — validated in T014).
import { resolveCueColorHex, resolveCueTiming } from './FireworkTiming';
import { ShowProject } from './ShowTypes';

/**
 * One visual mark of a layer thumbnail: a cue projected onto the GLOBAL show
 * time axis (same horizontal correspondence as the timeline — FR-002).
 * Constraints are canonical in data-model.md Entidade 2.
 */
export interface LayerThumbMark {
  /** cue.startTime clamped to [0, project.durationSec]. */
  startSec: number;
  /** resolveCueTiming(cue).totalDurationSec, edge-clamped so the mark never
   * overflows the show end (> 0 by the timing contract for in-range cues). */
  durationSec: number;
  /** Effective solid color: resolveCueColorHex (documented quirk: the
   * `random` palette resolves to #ffffff). Never resolveCueSwatchCss. */
  colorHex: string;
}

/**
 * Builds the thumbnail marks of one layer, sorted by startSec ascending
 * (stable — equal starts keep insertion order). Cues are grouped through a
 * trackId -> layerId map built once per call; cues of other layers and cues
 * pointing at unknown tracks are ignored. Pure: the project is never mutated.
 */
export function buildLayerThumbMarks(
  project: ShowProject,
  layerId: string
): LayerThumbMark[] {
  const trackToLayer = new Map<string, string>();
  for (const track of project.tracks) {
    trackToLayer.set(track.id, track.layerId);
  }

  const showDurationSec = Math.max(0, project.durationSec);
  const marks: LayerThumbMark[] = [];
  for (const cue of project.cues) {
    if (trackToLayer.get(cue.trackId) !== layerId) continue;

    // data-model.md Entidade 2: startSec clamped to the global axis.
    const startSec = Math.min(Math.max(cue.startTime, 0), showDurationSec);
    // Edge clamp at the show end keeps startSec + durationSec <= durationSec.
    const durationSec = Math.max(
      0,
      Math.min(resolveCueTiming(cue).totalDurationSec, showDurationSec - startSec)
    );
    marks.push({
      startSec,
      durationSec,
      colorHex: resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex),
    });
  }

  // Stable by spec (ES2019+): equal startSec keeps insertion order.
  marks.sort((a, b) => a.startSec - b.startSec);
  return marks;
}

/**
 * Deterministic, cheap diff key for the thumbnail DOM (data-model.md
 * Entidade 3): quantized to 2 decimals so sub-cent jitter (drag emits at 60fps)
 * collapses while any cent-level change of start/duration/color invalidates it.
 * Mark order matters — callers pass the already startSec-sorted list.
 */
export function layerThumbFingerprint(marks: LayerThumbMark[]): string {
  let out = '';
  for (const mark of marks) {
    out += `${Math.round(mark.startSec * 100)},${Math.round(
      mark.durationSec * 100
    )},${mark.colorHex};`;
  }
  return out;
}