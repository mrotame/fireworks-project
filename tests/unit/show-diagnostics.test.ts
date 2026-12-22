import { describe, expect, it } from 'vitest';
import { diagnoseShow, inspectShow } from '../../src/show/ShowDiagnostics';
import { ShowStore } from '../../src/show/ShowStore';

describe('ShowDiagnostics (7 categories & inspectShow)', () => {
  it('flags empty_show on a blank show', () => {
    const store = new ShowStore();
    const report = diagnoseShow(store.getProject());
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.category === 'empty_show')).toBe(true);
  });

  it('detects long_gap, hidden_layer_cues, and trailing_silence', () => {
    const store = new ShowStore();
    store.setDuration(50);
    const l1 = store.getProject().layers[0];
    const t1 = store.getTracksInLayer(l1.id)[0];

    // Cue 1 at 0s (peony ends ~3.1s), Cue 2 at 15s (long gap > 4.5s), then trailing silence until 50s (> 8s)
    store.addCue({
      trackId: t1.id,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 0.5,
      x: 0.3,
      y: 0.28,
    });
    store.addCue({
      trackId: t1.id,
      type: 'peony',
      colorPalette: 'copper',
      startTime: 15.0,
      x: 0.7,
      y: 0.28,
    });

    const hiddenLayer = store.addLayer('Oculta')!;
    store.toggleLayerVisible(hiddenLayer.layer.id);
    store.addCue({
      trackId: hiddenLayer.track.id,
      type: 'heart',
      colorPalette: 'strontium',
      startTime: 8.0,
      x: 0.5,
      y: 0.25,
    });

    const report = diagnoseShow(store.getProject());
    expect(report.ok).toBe(false);
    const categories = new Set(report.issues.map((i) => i.category));
    expect(categories.has('long_gap')).toBe(true);
    expect(categories.has('hidden_layer_cues')).toBe(true);
    expect(categories.has('trailing_silence')).toBe(true);
    expect(report.metrics.visibleCues).toBe(2);
    expect(report.metrics.hiddenCues).toBe(1);
    expect(report.metrics.longestGapSec).toBeGreaterThan(10);
  });

  it('detects spatial_overcrowding, launch_overload, and spatial_imbalance', () => {
    const store = new ShowStore();
    store.setDuration(15);
    const l1 = store.getProject().layers[0];

    // 17 cues all at x=0.20, y=0.25 within 0.2s -> triggers overcrowding, launch_overload, and left imbalance
    for (let i = 0; i < 17; i++) {
      const trackId = store.findTrackInLayerForDrop({ layerId: l1.id }, 1.0 + i * 0.01, 3.0);
      store.addCue({
        trackId,
        type: 'peony',
        colorPalette: 'gold',
        startTime: 1.0 + i * 0.01,
        x: 0.2,
        y: 0.25,
      });
    }

    const report = diagnoseShow(store.getProject());
    const categories = new Set(report.issues.map((i) => i.category));
    expect(categories.has('spatial_overcrowding')).toBe(true);
    expect(categories.has('launch_overload')).toBe(true);
    expect(categories.has('spatial_imbalance')).toBe(true);
  });

  it('reports ok=true on a well-balanced continuous show and returns compact inspectShow buckets', () => {
    const store = new ShowStore();
    store.setTitle('Show Equilibrado');
    store.setDuration(14);
    const l1 = store.getProject().layers[0];

    const positions = [
      { t: 0.5, x: 0.2, y: 0.3 },
      { t: 2.5, x: 0.5, y: 0.24 },
      { t: 4.5, x: 0.8, y: 0.3 },
      { t: 6.5, x: 0.3, y: 0.26 },
      { t: 8.5, x: 0.7, y: 0.26 },
      { t: 10.0, x: 0.5, y: 0.2 },
    ];
    for (const p of positions) {
      const trackId = store.findTrackInLayerForDrop({ layerId: l1.id }, p.t, 4.0);
      store.addCue({
        trackId,
        type: 'chrysanthemum',
        colorPalette: 'gold',
        startTime: p.t,
        x: p.x,
        y: p.y,
      });
    }

    const report = diagnoseShow(store.getProject());
    expect(report.ok).toBe(true);
    expect(report.issues).toHaveLength(0);

    const summary = inspectShow(store.getProject(), {
      bucketSec: 2,
      includeCues: true,
    });
    expect(summary.title).toBe('Show Equilibrado');
    expect(summary.totalCues).toBe(6);
    expect(summary.layers).toHaveLength(1);
    expect(summary.timelineBuckets.length).toBeGreaterThan(0);
    expect(summary.cues).toHaveLength(6);
    expect(summary.cues![0].burstTime).toBeGreaterThan(summary.cues![0].startTime);
    expect(summary.cues![0].launchXMode).toBe('auto');
    expect(summary.cues![0].launchAngleMode).toBe('auto');
    expect(summary.cues![0].swayMode).toBe('auto');

    // Verify fixed overrides reflect explicitly in inspectShow
    store.updateCue(summary.cues![0].id, {
      launchX: 0.15,
      launchAngleDeg: -30,
      swayIntensity: 0,
    });
    const updatedSummary = inspectShow(store.getProject(), { includeCues: true });
    const first = updatedSummary.cues!.find((c) => c.id === summary.cues![0].id)!;
    expect(first.launchX).toBe(0.15);
    expect(first.launchXMode).toBe('fixed');
    expect(first.launchAngleDeg).toBe(-30);
    expect(first.launchAngleMode).toBe('fixed');
    expect(first.swayIntensity).toBe(0);
    expect(first.swayMode).toBe('fixed');

    // Verify scenario & cameraView exposure in inspectShow
    expect(updatedSummary.settings.scenario).toBe('black');
    expect(updatedSummary.cameraView.mode).toBe('default');
    store.updateSettings({
      scenario: 'night-beach',
      camera: { x: 12, y: 24, z: 52, yawDeg: -15, pitchDeg: -4 },
    });
    const beachSummary = inspectShow(store.getProject());
    expect(beachSummary.settings.scenario).toBe('night-beach');
    expect(beachSummary.cameraView.mode).toBe('custom');
    expect(beachSummary.cameraView.pose).toMatchObject({
      x: 12,
      y: 24,
      z: 52,
      yawDeg: -15,
      pitchDeg: -4,
    });

    // Verify resolved launchDepth on project root and each layer (Feature 010)
    expect(beachSummary.launchDepth).toMatchObject({
      mode: 'auto',
      configuredCm: null,
      effectiveCm: 1500,
      worldZ: -84,
      usesClassicScreenBase: false,
    });
    expect(beachSummary.layers[0].launchDepth).toMatchObject({
      mode: 'inherit',
      source: 'scenario-default',
      effectiveCm: 1500,
    });

    store.updateSettings({ launchDepthCm: 2200 });
    const l2 = store.addLayer('Camada Alto-Mar', { launchDepthCm: 3800 })!;
    const depthSummary = inspectShow(store.getProject());
    expect(depthSummary.launchDepth).toMatchObject({
      mode: 'fixed',
      configuredCm: 2200,
      effectiveCm: 2200,
      worldZ: -154,
    });
    expect(depthSummary.layers[0].launchDepth).toMatchObject({
      mode: 'inherit',
      source: 'project',
      effectiveCm: 2200,
    });
    const inspectedL2 = depthSummary.layers.find((l) => l.id === l2.layer.id)!;
    expect(inspectedL2.launchDepth).toMatchObject({
      mode: 'fixed',
      source: 'layer',
      configuredCm: 3800,
      effectiveCm: 3800,
      worldZ: -314,
    });
  });
});
