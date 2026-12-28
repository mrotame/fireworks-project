/**
 * Pure horizontal-windowing helper for the timeline (feature 022 / US3).
 * Computes the visible pixel/second window from scroll position, container
 * width and zoom, with an overscan margin so ruler ticks and clips can be
 * virtualized without pop-in during fast scrolling. No DOM access — 100%
 * testable in Vitest per repo convention (src/show/* stays pure).
 */

export interface TimelineViewportWindow {
  /** Current horizontal scroll offset in px (scrollEl.scrollLeft). */
  scrollLeftPx: number;
  /** Visible container width in px (scrollEl.clientWidth). */
  clientWidthPx: number;
  /** Extra margin rendered before/after the window (150 ruler, 300 clips). */
  overscanPx: number;
  /** Window start in content px, clamped to >= 0. */
  visibleStartPx: number;
  /** Window end in content px. */
  visibleEndPx: number;
  /** Window start in seconds (visibleStartPx / zoom). */
  visibleStartSec: number;
  /** Window end in seconds (visibleEndPx / zoom). */
  visibleEndSec: number;
}

/** Default overscan margins (px) — ruler 150, clips 300 (research decision 4). */
export const RULER_OVERSCAN_PX = 150;
export const CLIP_OVERSCAN_PX = 300;

/**
 * Minimum horizontal scroll delta (px) before rebuilding virtualized ruler and
 * clip DOM. Half the ruler overscan guarantees continuous 1px/frame auto-scroll
 * never triggers full DOM rebuilds every frame while preventing visible pop-in.
 */
export const RECONCILE_SCROLL_THRESHOLD_PX = Math.floor(RULER_OVERSCAN_PX / 2);

/**
 * True when horizontal scrolling moved far enough from the last reconciled
 * offset (or returned to origin) to justify rebuilding the virtualized window.
 */
export function shouldReconcileTimelineWindow(
  currentScrollLeftPx: number,
  lastReconcileScrollLeftPx: number,
  thresholdPx: number = RECONCILE_SCROLL_THRESHOLD_PX
): boolean {
  if (!Number.isFinite(currentScrollLeftPx) || !Number.isFinite(lastReconcileScrollLeftPx)) {
    return false;
  }
  const current = Math.max(0, currentScrollLeftPx);
  const last = Math.max(0, lastReconcileScrollLeftPx);
  if (current === last) return false;
  if (current === 0 && last > 0) return true;
  const safeThreshold =
    Number.isFinite(thresholdPx) && thresholdPx > 0
      ? thresholdPx
      : RECONCILE_SCROLL_THRESHOLD_PX;
  return Math.abs(current - last) >= safeThreshold;
}

export interface TimelineWindowInput {
  scrollLeftPx: number;
  clientWidthPx: number;
  zoomPxPerSec: number;
  overscanPx?: number;
}

/** Compute the visible window from raw viewport inputs (pure). */
export function computeTimelineViewportWindow(
  input: TimelineWindowInput
): TimelineViewportWindow {
  const scrollLeftPx = Math.max(0, Number.isFinite(input.scrollLeftPx) ? input.scrollLeftPx : 0);
  const clientWidthPx = Math.max(1, Number.isFinite(input.clientWidthPx) ? input.clientWidthPx : 1);
  const zoom =
    Number.isFinite(input.zoomPxPerSec) && input.zoomPxPerSec > 0
      ? input.zoomPxPerSec
      : 1;
  const overscanPx = Math.max(
    0,
    Number.isFinite(input.overscanPx ?? 0) ? (input.overscanPx as number) : 0
  );
  const visibleStartPx = Math.max(0, scrollLeftPx - overscanPx);
  const visibleEndPx = scrollLeftPx + clientWidthPx + overscanPx;
  return {
    scrollLeftPx,
    clientWidthPx,
    overscanPx,
    visibleStartPx,
    visibleEndPx,
    visibleStartSec: visibleStartPx / zoom,
    visibleEndSec: visibleEndPx / zoom,
  };
}

/**
 * True when a content-space interval [startPx, endPx] intersects the visible
 * window (inclusive edges — a tick/clip touching the overscan boundary stays
 * mounted to avoid flicker).
 */
export function intervalIntersectsWindow(
  startPx: number,
  endPx: number,
  window: TimelineViewportWindow
): boolean {
  return endPx >= window.visibleStartPx && startPx <= window.visibleEndPx;
}

/** Convenience predicate for a cue/clip in SECONDS (timeline content space). */
export function clipIntersectsWindow(
  startSec: number,
  durationSec: number,
  zoomPxPerSec: number,
  window: TimelineViewportWindow
): boolean {
  return intervalIntersectsWindow(
    startSec * zoomPxPerSec,
    (startSec + durationSec) * zoomPxPerSec,
    window
  );
}