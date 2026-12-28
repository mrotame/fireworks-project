import { describe, expect, it } from 'vitest';
import {
  CLIP_OVERSCAN_PX,
  RECONCILE_SCROLL_THRESHOLD_PX,
  RULER_OVERSCAN_PX,
  clipIntersectsWindow,
  computeTimelineViewportWindow,
  intervalIntersectsWindow,
  shouldReconcileTimelineWindow,
} from '../../src/show/TimelineWindow';

describe('TimelineWindow (feature 022 / US3)', () => {
  it('computes the visible window with overscan on both sides', () => {
    const w = computeTimelineViewportWindow({
      scrollLeftPx: 1000,
      clientWidthPx: 800,
      zoomPxPerSec: 64,
      overscanPx: RULER_OVERSCAN_PX,
    });
    expect(w.visibleStartPx).toBe(850); // 1000 - 150
    expect(w.visibleEndPx).toBe(1950); // 1000 + 800 + 150
    expect(w.visibleStartSec).toBeCloseTo(850 / 64);
    expect(w.visibleEndSec).toBeCloseTo(1950 / 64);
  });

  it('clamps the start to 0 at scroll = 0 (overscan does not go negative)', () => {
    const w = computeTimelineViewportWindow({
      scrollLeftPx: 0,
      clientWidthPx: 600,
      zoomPxPerSec: 64,
      overscanPx: CLIP_OVERSCAN_PX,
    });
    expect(w.visibleStartPx).toBe(0);
    expect(w.visibleEndPx).toBe(900);
  });

  it('negative or non-finite scroll inputs fall back to safe zeros', () => {
    const w = computeTimelineViewportWindow({
      scrollLeftPx: -500,
      clientWidthPx: Number.NaN,
      zoomPxPerSec: 0,
      overscanPx: 100,
    });
    expect(w.scrollLeftPx).toBe(0);
    expect(w.clientWidthPx).toBe(1);
    expect(w.visibleStartPx).toBe(0);
    expect(Number.isFinite(w.visibleEndSec)).toBe(true);
  });

  it('minimum and maximum zoom keep the window in seconds consistent', () => {
    for (const zoom of [16, 240]) {
      const w = computeTimelineViewportWindow({
        scrollLeftPx: 500,
        clientWidthPx: 700,
        zoomPxPerSec: zoom,
        overscanPx: 150,
      });
      expect(w.visibleStartSec).toBeCloseTo(w.visibleStartPx / zoom);
      expect(w.visibleEndSec).toBeCloseTo(w.visibleEndPx / zoom);
    }
  });

  it('small container width still yields a valid window', () => {
    const w = computeTimelineViewportWindow({
      scrollLeftPx: 2000,
      clientWidthPx: 120,
      zoomPxPerSec: 64,
      overscanPx: 300,
    });
    expect(w.visibleStartPx).toBe(1700);
    expect(w.visibleEndPx).toBe(2420);
    expect(w.visibleEndSec).toBeGreaterThan(w.visibleStartSec);
  });

  it('intervalIntersectsWindow uses inclusive edges', () => {
    const w = computeTimelineViewportWindow({
      scrollLeftPx: 100,
      clientWidthPx: 100,
      zoomPxPerSec: 1,
      overscanPx: 50,
    });
    // Window: [50, 250]
    expect(intervalIntersectsWindow(50, 60, w)).toBe(true); // touches start
    expect(intervalIntersectsWindow(240, 250, w)).toBe(true); // touches end
    expect(intervalIntersectsWindow(251, 300, w)).toBe(false); // after
    expect(intervalIntersectsWindow(0, 49, w)).toBe(false); // before
    expect(intervalIntersectsWindow(120, 130, w)).toBe(true); // inside
  });

  it('clipIntersectsWindow converts seconds to content px with zoom', () => {
    const w = computeTimelineViewportWindow({
      scrollLeftPx: 640, // 10s at zoom 64
      clientWidthPx: 640, // 10s visible
      zoomPxPerSec: 64,
      overscanPx: CLIP_OVERSCAN_PX,
    });
    // Window seconds: [ (640-300)/64 , (640+640+300)/64 ] = [5.3125, 24.84]
    expect(clipIntersectsWindow(10, 3, 64, w)).toBe(true); // fully visible
    expect(clipIntersectsWindow(20, 6, 64, w)).toBe(true); // straddles end
    expect(clipIntersectsWindow(30, 2, 64, w)).toBe(false); // beyond window
    expect(clipIntersectsWindow(1, 2, 64, w)).toBe(false); // before window
  });

  it('virtualization keeps the DOM node count proportional to the window', () => {
    // 700s show at max zoom: full ruler would have ~700*240/step ticks;
    // visible window covers only clientWidth+2*overscan px.
    const zoom = 240;
    const w = computeTimelineViewportWindow({
      scrollLeftPx: 10000,
      clientWidthPx: 1200,
      zoomPxPerSec: zoom,
      overscanPx: RULER_OVERSCAN_PX,
    });
    const windowSec = w.visibleEndSec - w.visibleStartSec;
    const fullSec = 700;
    // Window covers a small fraction of the total duration => >= 75% reduction.
    expect(windowSec / fullSec).toBeLessThanOrEqual(0.25);
  });

  describe('shouldReconcileTimelineWindow', () => {
    it('ignores sub-threshold horizontal scroll deltas (1px auto-scroll frames)', () => {
      expect(RECONCILE_SCROLL_THRESHOLD_PX).toBe(Math.floor(RULER_OVERSCAN_PX / 2));
      expect(shouldReconcileTimelineWindow(100, 100)).toBe(false);
      expect(shouldReconcileTimelineWindow(101, 100)).toBe(false);
      expect(shouldReconcileTimelineWindow(100 + RECONCILE_SCROLL_THRESHOLD_PX - 1, 100)).toBe(
        false
      );
    });

    it('reconciles once accumulated scroll distance reaches the threshold', () => {
      expect(shouldReconcileTimelineWindow(100 + RECONCILE_SCROLL_THRESHOLD_PX, 100)).toBe(
        true
      );
      expect(shouldReconcileTimelineWindow(100 - RECONCILE_SCROLL_THRESHOLD_PX, 100)).toBe(
        true
      );
    });

    it('always reconciles when scrolling back to origin (0px)', () => {
      expect(shouldReconcileTimelineWindow(0, 12)).toBe(true);
      expect(shouldReconcileTimelineWindow(0, 0)).toBe(false);
    });

    it('guards against negative and non-finite scroll inputs', () => {
      expect(shouldReconcileTimelineWindow(Number.NaN, 100)).toBe(false);
      expect(shouldReconcileTimelineWindow(100, Number.POSITIVE_INFINITY)).toBe(false);
      expect(shouldReconcileTimelineWindow(-5, 20)).toBe(true);
      expect(shouldReconcileTimelineWindow(-5, 0)).toBe(false);
    });

    it('rebuilds far fewer times than frames during continuous playback auto-scroll', () => {
      let lastReconcile = 0;
      let rebuildCount = 0;
      // Simulate 300 frames moving 2px per frame (600px total)
      for (let frame = 1; frame <= 300; frame++) {
        const scrollLeft = frame * 2;
        if (shouldReconcileTimelineWindow(scrollLeft, lastReconcile)) {
          lastReconcile = scrollLeft;
          rebuildCount++;
        }
      }
      // 600px / 75px threshold = ~8 rebuilds instead of 300
      expect(rebuildCount).toBeLessThanOrEqual(10);
      expect(rebuildCount).toBeGreaterThan(0);
    });
  });
});