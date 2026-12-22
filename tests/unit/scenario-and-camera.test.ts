import { describe, expect, it } from 'vitest';
import { buildCloudNoise } from '../../src/engine/scenarios/cloudNoise';
import { LightManager } from '../../src/engine/systems/LightManager';
import { SceneRenderer } from '../../src/engine/SceneRenderer';
import {
  CAMERA_LIMITS,
  DEFAULT_CAMERA_POSE,
  areCameraPosesEqual,
  clampCameraPose,
  getNightBeachShoreZ,
  getNightBeachSurfaceY,
  isDefaultCameraPose,
  resolveCameraView,
  validateCameraPoseValues,
  wrapYawDeg,
} from '../../src/show/CameraState';
import {
  DEFAULT_SCENARIO_ID,
  SCENARIO_CATALOG,
  SCENARIO_ORDER,
  getScenarioDefinition,
  isValidScenarioId,
} from '../../src/show/ScenarioCatalog';
import { ShowStore } from '../../src/show/ShowStore';

describe('ScenarioCatalog (Feature 009)', () => {
  it('exposes canonical extensible scenario definitions with Fundo Preto default', () => {
    expect(DEFAULT_SCENARIO_ID).toBe('black');
    expect(SCENARIO_ORDER).toEqual(['black', 'night-beach']);
    expect(SCENARIO_CATALOG).toHaveLength(2);

    expect(isValidScenarioId('black')).toBe(true);
    expect(isValidScenarioId('night-beach')).toBe(true);
    expect(isValidScenarioId('mars')).toBe(false);

    const black = getScenarioDefinition('black');
    expect(black.name).toBe('Fundo Preto');
    expect(black.includesWaterSurface).toBe(false);
    expect(black.hasAmbientAnimation).toBe(false);

    const beach = getScenarioDefinition('night-beach');
    expect(beach.name).toBe('Praia à Noite');
    expect(beach.includesWaterSurface).toBe(true);
    expect(beach.hasAmbientAnimation).toBe(true);
  });
});

describe('CameraState & Coastal Floor Clearance (Feature 009)', () => {
  it('wraps yaw smoothly across 360 degrees into (-180, 180]', () => {
    expect(wrapYawDeg(0)).toBe(0);
    expect(wrapYawDeg(180)).toBe(180);
    expect(wrapYawDeg(-180)).toBe(180);
    expect(wrapYawDeg(270)).toBe(-90);
    expect(wrapYawDeg(-270)).toBe(90);
    expect(wrapYawDeg(540)).toBe(180);
  });

  it('computes organic shoreline contour and gently sloping coastal surface elevation', () => {
    expect(getNightBeachShoreZ(0)).toBeCloseTo(-26.0, 5);
    // Seaward of shoreline sits at WATER_Y (-2.0)
    expect(getNightBeachSurfaceY(0, -80)).toBe(CAMERA_LIMITS.WATER_Y);
    expect(getNightBeachSurfaceY(0, -26)).toBe(CAMERA_LIMITS.WATER_Y);
    // Landward beach slopes gently upward above sea level
    const midShore = getNightBeachSurfaceY(0, 40);
    const farBackDune = getNightBeachSurfaceY(0, 175);
    expect(midShore).toBeGreaterThan(CAMERA_LIMITS.WATER_Y);
    expect(farBackDune).toBeGreaterThan(midShore);
  });

  it('clamps 3D camera bounds and enforces coastal floor clearance on night-beach', () => {
    const overBounds = clampCameraPose(
      { x: 500, y: 250, z: -400, yawDeg: 270, pitchDeg: -120 },
      'black'
    );
    expect(overBounds).toEqual({
      x: CAMERA_LIMITS.MAX_X,
      y: CAMERA_LIMITS.MAX_Y,
      z: CAMERA_LIMITS.MIN_Z,
      yawDeg: -90,
      pitchDeg: CAMERA_LIMITS.MIN_PITCH_DEG,
    });
    expect(validateCameraPoseValues(overBounds)).toBe(true);

    // On night-beach far up the rear dunes (z=175), surfaceY > 3 -> camera y must stay >= surfaceY + 1.8
    const lowDune = clampCameraPose({ x: 0, y: 0.5, z: 175 }, 'night-beach');
    const surfaceAtDune = getNightBeachSurfaceY(0, 175);
    expect(lowDune.y).toBeGreaterThanOrEqual(
      surfaceAtDune + CAMERA_LIMITS.SURFACE_CLEARANCE - 0.01
    );

    // Over the ocean (z=-60), floor clearance respects MIN_Y (0.2 > -2.0 + 1.8)
    const lowOcean = clampCameraPose({ x: 0, y: -5, z: -60 }, 'night-beach');
    expect(lowOcean.y).toBe(CAMERA_LIMITS.MIN_Y);
  });

  it('resolves default vs custom camera modes accurately', () => {
    const def = resolveCameraView(undefined, 'night-beach');
    expect(def.mode).toBe('default');
    expect(isDefaultCameraPose(def.pose)).toBe(true);
    expect(areCameraPosesEqual(def.pose, { ...DEFAULT_CAMERA_POSE })).toBe(true);

    const custom = resolveCameraView(
      { x: 24, y: 12, z: 45, yawDeg: -32, pitchDeg: 8 },
      'night-beach'
    );
    expect(custom.mode).toBe('custom');
    expect(custom.pose.x).toBe(24);
    expect(custom.pose.yawDeg).toBe(-32);
  });
});

describe('ShowStore scenario & 3D camera settings lifecycle', () => {
  it('switches scenarios preserving waterEnabled and cues while lifting camera above sand if needed', () => {
    const store = new ShowStore();
    store.updateSettings({ waterEnabled: true });
    // Put a very low custom camera far back on z=170 while in Fundo Preto
    store.updateSettings({
      camera: { x: 0, y: 0.5, z: 170, yawDeg: 180, pitchDeg: -10 },
    });
    expect(store.getProject().settings.camera?.y).toBe(0.5);

    // Switch to night-beach -> preserves waterEnabled=true AND lifts camera.y above rear beach surface
    store.updateSettings({ scenario: 'night-beach' });
    const s = store.getProject().settings;
    expect(s.scenario).toBe('night-beach');
    expect(s.waterEnabled).toBe(true);
    expect(s.camera).toBeDefined();
    expect(s.camera!.y).toBeGreaterThanOrEqual(
      getNightBeachSurfaceY(0, 170) + CAMERA_LIMITS.SURFACE_CLEARANCE - 0.01
    );

    // Reset camera via null -> clears custom camera without changing scenario
    store.updateSettings({ camera: null });
    expect(store.getProject().settings.camera).toBeUndefined();
    expect(store.getProject().settings.scenario).toBe('night-beach');

    // Resetting new show restores Fundo Preto & default camera
    store.resetNew();
    expect(store.getProject().settings.scenario).toBe('black');
    expect(store.getProject().settings.camera).toBeUndefined();
    expect(store.isDirty()).toBe(false);
  });

  it('suppresses LightManager rocket emission while rocket is below waterline/horizon and keeps falloff strictly above cloud burst gate', () => {
    const lm = new LightManager();
    const calls: Array<{ idx: number; y: number; falloff: number; r: number }> = [];
    const mockRenderer = {
      setDynamicLight: (
        idx: number,
        _x: number,
        y: number,
        _z: number,
        falloff: number,
        r: number
      ) => {
        calls.push({ idx, y, falloff, r });
      },
      clearDynamicLightsFrom: () => {},
    } as unknown as SceneRenderer;

    // Newly spawned rocket below waterline (prevY = -8.5) must emit zero light
    lm.upload(mockRenderer, [
      { prevX: 0, prevY: -8.5, prevZ: 0, trailColor: { r: 1, g: 0.76, b: 0.36 } },
    ]);
    expect(calls).toHaveLength(0);

    // Distant rocket hidden behind Earth's horizon curvature (launchFloorY = -45, prevY = -60) must emit zero light
    lm.upload(mockRenderer, [
      {
        prevX: 0,
        prevY: -60,
        prevZ: -4934,
        launchFloorY: -45,
        visualScale: 22.5,
        trailColor: { r: 1, g: 0.76, b: 0.36 },
      },
    ]);
    expect(calls).toHaveLength(0);

    // Once rocket rises into visible sky (even at huge distance visualScale=22.5), falloff MUST stay > 0.028 so clouds never light up!
    lm.upload(mockRenderer, [
      {
        prevX: 0,
        prevY: 120,
        prevZ: -4934,
        launchFloorY: -45,
        visualScale: 22.5,
        trailColor: { r: 1, g: 0.76, b: 0.36 },
      },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0].r).toBeGreaterThan(0.5);
    expect(calls[0].falloff).toBeGreaterThan(0.04);
  });

  it('generates deterministic 3D Perlin-Worley RG8 cloud noise spanning full [0..255] contrast', () => {
    const a = buildCloudNoise(16);
    const b = buildCloudNoise(16);
    expect(a.length).toBe(16 * 16 * 16 * 2);
    expect(b).toEqual(a);

    let minR = 255;
    let maxR = 0;
    let minG = 255;
    let maxG = 0;
    for (let i = 0; i < a.length; i += 2) {
      if (a[i] < minR) minR = a[i];
      if (a[i] > maxR) maxR = a[i];
      if (a[i + 1] < minG) minG = a[i + 1];
      if (a[i + 1] > maxG) maxG = a[i + 1];
    }
    expect(minR).toBe(0);
    expect(maxR).toBe(255);
    expect(minG).toBe(0);
    expect(maxG).toBe(255);
  });
});
