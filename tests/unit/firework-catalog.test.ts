import { describe, expect, it } from 'vitest';
import {
  COLOR_OPTIONS,
  FIREWORK_PRESETS,
  POST_BURST_SPECS,
  estimateRocketFlightTime,
  getPyroLabCatalog,
} from '../../src/show/FireworkCatalog';
import {
  COLOR_PALETTE_ORDER,
  FIREWORK_TYPE_ORDER,
  SHOW_LIMITS,
} from '../../src/show/ShowTypes';

describe('FireworkCatalog (Three.js-free pure domain)', () => {
  it('exposes all 17 firework presets and 9 chemical color palettes in canonical order', () => {
    const catalog = getPyroLabCatalog();

    expect(catalog.fireworks).toHaveLength(17);
    expect(FIREWORK_PRESETS).toHaveLength(17);
    expect(catalog.fireworks.map((f) => f.id)).toEqual([...FIREWORK_TYPE_ORDER]);

    expect(catalog.colors).toHaveLength(11);
    expect(COLOR_OPTIONS).toHaveLength(11);
    // UI order puts 'random' right after 'authentic'; binary order appends it
    expect(catalog.colors.map((c) => c.id).sort()).toEqual([...COLOR_PALETTE_ORDER].sort());
    expect(catalog.colors[0].id).toBe('authentic');
    expect(catalog.colors[1].id).toBe('random');
    expect(catalog.limits.minSeed).toBe(1);
    expect(catalog.limits.maxSeed).toBe(999999);
  });

  it('distinguishes ground mine (no ascent) from all 16 aerial rockets', () => {
    const catalog = getPyroLabCatalog();
    const mine = catalog.fireworks.find((f) => f.id === 'mine');
    expect(mine).toBeDefined();
    expect(mine!.hasAscent).toBe(false);
    expect(mine!.ascentStyle).toBe('none');
    expect(mine!.defaultAscentSec).toEqual({ lowSky: 0, midSky: 0, highSky: 0 });
    expect(mine!.defaultAfterglowSec).toBe(POST_BURST_SPECS.mine.afterglowSec);
    expect(mine!.defaultTotalDurationSec).toBe(POST_BURST_SPECS.mine.afterglowSec);

    for (const fw of catalog.fireworks) {
      if (fw.id === 'mine') continue;
      expect(fw.hasAscent).toBe(true);
      expect(fw.defaultAscentSec.lowSky).toBeGreaterThan(0.5);
      expect(fw.defaultAscentSec.highSky).toBeGreaterThanOrEqual(
        fw.defaultAscentSec.lowSky
      );
      expect(fw.defaultTotalDurationSec).toBeCloseTo(
        fw.defaultAscentSec.midSky + fw.defaultAfterglowSec,
        2
      );
      expect(fw.recommendedRoles.length).toBeGreaterThan(0);
      expect(fw.artisticNotes.length).toBeGreaterThan(10);
    }
  });

  it('computes pure analytical flight time clamped to [0.62, 1.32]', () => {
    expect(estimateRocketFlightTime(0)).toBeGreaterThanOrEqual(0.62);
    expect(estimateRocketFlightTime(10)).toBeGreaterThan(0.62);
    expect(estimateRocketFlightTime(45)).toBeLessThanOrEqual(1.32);
    expect(estimateRocketFlightTime(1000)).toBe(1.32);
    expect(estimateRocketFlightTime(40)).toBeGreaterThan(
      estimateRocketFlightTime(15)
    );
  });

  it('mirrors SHOW_LIMITS and sky coordinate guide accurately', () => {
    const catalog = getPyroLabCatalog();
    expect(catalog.limits.maxCues).toBe(SHOW_LIMITS.MAX_CUES);
    expect(catalog.limits.minDurationSec).toBe(SHOW_LIMITS.MIN_DURATION_SEC);
    expect(catalog.limits.maxDurationSec).toBe(SHOW_LIMITS.MAX_DURATION_SEC);
    expect(catalog.limits.xRange).toEqual({
      min: SHOW_LIMITS.MIN_NORM_X,
      max: SHOW_LIMITS.MAX_NORM_X,
    });
    expect(catalog.limits.yRange).toEqual({
      min: SHOW_LIMITS.MIN_NORM_Y,
      max: SHOW_LIMITS.MAX_NORM_Y,
    });
    expect(catalog.coordinateGuide.x).toContain('0.04');
    expect(catalog.coordinateGuide.y).toContain('0.82');
    expect(catalog.compositionGuidelines.length).toBeGreaterThan(0);
    expect(catalog.limits.launchX).toMatchObject({ min: 0.04, max: 0.96 });
    expect(catalog.limits.launchAngleDeg).toMatchObject({ min: -60, max: 60 });
    expect(catalog.limits.swayIntensity).toMatchObject({ min: 0, max: 1 });
    expect(catalog.scenarios.map((s) => s.id)).toEqual(['black', 'night-beach']);
    expect(catalog.scenarios[0]).toMatchObject({
      id: 'black',
      defaultLaunchDepthCm: 660,
      hasTerrainSurface: false,
    });
    expect(catalog.scenarios[1]).toMatchObject({
      id: 'night-beach',
      defaultLaunchDepthCm: 1500,
      hasTerrainSurface: true,
    });
    expect(catalog.limits.launchDepthCm).toMatchObject({
      unit: 'cm',
      min: 250,
      max: 100000,
      defaultsByScenario: {
        black: 660,
        'night-beach': 1500,
      },
    });
    expect(catalog.limits.launchDepthCm.scaleRatio).toContain('1:10');
    expect(catalog.limits.launchDepthCm.landmarks.length).toBeGreaterThanOrEqual(5);
    expect(
      catalog.compositionGuidelines.some((g) => g.includes('launchDepthCm'))
    ).toBe(true);
    expect(catalog.limits.camera.defaultPose).toMatchObject({
      x: 0,
      y: 17,
      z: 66,
      yawDeg: 0,
    });
    expect(catalog.limits.camera.x).toEqual({ min: -180, max: 180 });
    expect(catalog.limits.camera.pitchDeg).toMatchObject({ min: -82, max: 82 });
  });
});
