import { describe, expect, it } from 'vitest';
import {
  TRAJECTORY_CONSTANTS,
  computeQuadraticControlX,
  computeQuadraticMidpointX,
  evaluateQuadraticBezierX,
  resolveCueTrajectory,
  solveLaunchAngleFromMidpointX,
  swayIntensityToWorldAmp,
} from '../../src/show/RocketTrajectory';
import { SHOW_LIMITS, ShowCue } from '../../src/show/ShowTypes';

function makeCue(overrides: Partial<ShowCue> = {}): ShowCue {
  return {
    id: 'cue-1',
    trackId: 'track-1',
    type: 'chrysanthemum',
    colorPalette: 'gold',
    seed: 12345,
    startTime: 0,
    x: 0.5,
    y: 0.25,
    ...overrides,
  };
}

describe('RocketTrajectory (US4 & US5)', () => {
  it('derives realistic deterministic launchX, launchAngleDeg, and swayIntensity from seed in auto mode', () => {
    const a = resolveCueTrajectory(makeCue({ seed: 4242 }));
    const b = resolveCueTrajectory(makeCue({ seed: 4242 }));
    const c = resolveCueTrajectory(makeCue({ seed: 99991 }));

    expect(a).toEqual(b);
    expect(a.hasAscent).toBe(true);
    expect(a.launchXMode).toBe('auto');
    expect(a.launchAngleMode).toBe('auto');
    expect(a.swayMode).toBe('auto');

    // Realistic automatic bands (Q3=A)
    for (const seed of [1, 77, 1024, 55555, 999999]) {
      const r = resolveCueTrajectory(makeCue({ x: 0.5, y: 0.25, seed }));
      expect(Math.abs(r.launchX - 0.5)).toBeLessThanOrEqual(
        TRAJECTORY_CONSTANTS.AUTO_LAUNCH_X_SPREAD + 1e-6
      );
      expect(Math.abs(r.launchAngleDeg)).toBeLessThanOrEqual(
        TRAJECTORY_CONSTANTS.AUTO_LAUNCH_ANGLE_MAX_DEG + 1e-6
      );
      expect(r.swayIntensity).toBeGreaterThanOrEqual(TRAJECTORY_CONSTANTS.AUTO_SWAY_MIN);
      expect(r.swayIntensity).toBeLessThanOrEqual(TRAJECTORY_CONSTANTS.AUTO_SWAY_MAX);
    }

    // Different seeds vary at least one trajectory parameter
    expect(
      a.launchX !== c.launchX ||
        a.launchAngleDeg !== c.launchAngleDeg ||
        a.swayIntensity !== c.swayIntensity
    ).toBe(true);
  });

  it('locks fixed manual parameters independently and ignores seed changes completely (SC-004, SC-005)', () => {
    const seeds = [1, 42, 31415, 77777, 123456, 444444, 654321, 808080, 919191, 999999];
    const fixedCue = makeCue({
      launchX: 0.18,
      launchAngleDeg: 45,
      swayIntensity: 0,
    });

    for (const seed of seeds) {
      const r = resolveCueTrajectory({ ...fixedCue, seed });
      expect(r.launchX).toBe(0.18);
      expect(r.launchAngleDeg).toBe(45);
      expect(r.swayIntensity).toBe(0);
      expect(r.launchXMode).toBe('fixed');
      expect(r.launchAngleMode).toBe('fixed');
      expect(r.swayMode).toBe('fixed');
      expect(swayIntensityToWorldAmp(r.swayIntensity)).toBe(0);
    }

    // Fixing only launchX leaves launchAngleDeg and swayIntensity in auto mode
    const partial = resolveCueTrajectory(makeCue({ launchX: 0.82 }));
    expect(partial.launchX).toBe(0.82);
    expect(partial.launchXMode).toBe('fixed');
    expect(partial.launchAngleMode).toBe('auto');
    expect(partial.swayMode).toBe('auto');
  });

  it('produces exact quadratic Bezier initial tangent dx/dy = tan(theta), exact burst arrival, and inverse midpoint round-trip', () => {
    const x0 = 200;
    const x1 = 640;
    const H = 500;

    for (const angleDeg of [-60, -35, -12, 0, 15, 42, 60]) {
      const xc = computeQuadraticControlX(x0, H, angleDeg);
      // Exact start & burst arrival
      expect(evaluateQuadraticBezierX(x0, xc, x1, 0)).toBeCloseTo(x0, 8);
      expect(evaluateQuadraticBezierX(x0, xc, x1, 1)).toBeCloseTo(x1, 8);

      // Exact initial tangent dx/dy at u -> 0+
      const eps = 1e-5;
      const dx = evaluateQuadraticBezierX(x0, xc, x1, eps) - x0;
      const dy = eps * H;
      const expectedSlope = Math.tan((angleDeg * Math.PI) / 180);
      expect(dx / dy).toBeCloseTo(expectedSlope, 3);

      // Inverse handle drag from midpoint X recovers angleDeg
      const midX = computeQuadraticMidpointX(x0, xc, x1);
      const solved = solveLaunchAngleFromMidpointX(x0, x1, H, midX);
      expect(solved).toBeCloseTo(angleDeg, 1);
    }
  });

  it('scales sway amplitude from exact zero (straight) to MAX_SWAY_AMP_WORLD at 100%', () => {
    expect(swayIntensityToWorldAmp(0)).toBe(0);
    expect(swayIntensityToWorldAmp(-0.5)).toBe(0);
    expect(swayIntensityToWorldAmp(1)).toBeCloseTo(
      TRAJECTORY_CONSTANTS.MAX_SWAY_AMP_WORLD,
      6
    );
    expect(swayIntensityToWorldAmp(0.5)).toBeCloseTo(
      TRAJECTORY_CONSTANTS.MAX_SWAY_AMP_WORLD * 0.5,
      6
    );
  });

  it('returns non-ascent neutral values for mine regardless of provided overrides', () => {
    const r = resolveCueTrajectory(
      makeCue({
        type: 'mine',
        x: 0.35,
        launchX: 0.9,
        launchAngleDeg: 50,
        swayIntensity: 1,
      })
    );
    expect(r.hasAscent).toBe(false);
    expect(r.launchX).toBe(0.35);
    expect(r.launchAngleDeg).toBe(0);
    expect(r.swayIntensity).toBe(0);
    expect(r.launchXMode).toBe('auto');
    expect(r.launchAngleMode).toBe('auto');
    expect(r.swayMode).toBe('auto');
    expect(SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG).toBe(-60);
    expect(SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG).toBe(60);
  });
});
