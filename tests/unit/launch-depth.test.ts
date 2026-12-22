import { describe, expect, it } from 'vitest';
import {
  CAMERA_LIMITS,
  getNightBeachEarthDrop,
  getNightBeachHorizonDistance,
  getNightBeachSurfaceY,
} from '../../src/show/CameraState';
import {
  LAUNCH_DEPTH_LANDMARKS,
  LAUNCH_DEPTH_LIMITS,
  computeDepthVisualScale,
  describeLaunchDepthZone,
  formatLaunchDepthCm,
  getNightBeachHorizonDepthCm,
  getScenarioDefaultLaunchDepthCm,
  getScenarioSurfaceY,
  isLaunchDepthBehindHorizon,
  isValidLaunchDepthCm,
  launchDepthCmToWorldZ,
  resolveCueLaunchDepth,
  resolveLayerLaunchDepth,
  resolveProjectLaunchDepth,
  sanitizeLaunchDepthCm,
  worldZToLaunchDepthCm,
} from '../../src/show/LaunchDepth';
import { createDefaultShowProject } from '../../src/show/ShowStore';

describe('LaunchDepth (1:10 cm scale, 3-level cascade, surface lookup & visual scale)', () => {
  it('validates, clamps, and rounds launchDepthCm strictly within [250, 100000] cm', () => {
    expect(LAUNCH_DEPTH_LIMITS.MIN_CM).toBe(250);
    expect(LAUNCH_DEPTH_LIMITS.MAX_CM).toBe(100000);
    expect(LAUNCH_DEPTH_LIMITS.SCALE_WORLD_PER_CM).toBe(0.1);
    expect(LAUNCH_DEPTH_LANDMARKS.length).toBeGreaterThanOrEqual(7);

    expect(isValidLaunchDepthCm(250)).toBe(true);
    expect(isValidLaunchDepthCm(660)).toBe(true);
    expect(isValidLaunchDepthCm(1500.5)).toBe(true);
    expect(isValidLaunchDepthCm(50000)).toBe(true);
    expect(isValidLaunchDepthCm(100000)).toBe(true);
    expect(isValidLaunchDepthCm(249.9)).toBe(false);
    expect(isValidLaunchDepthCm(100000.1)).toBe(false);
    expect(isValidLaunchDepthCm(Number.NaN)).toBe(false);
    expect(isValidLaunchDepthCm(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidLaunchDepthCm('1500')).toBe(false);

    expect(sanitizeLaunchDepthCm(100)).toBe(250);
    expect(sanitizeLaunchDepthCm(250000)).toBe(100000);
    expect(sanitizeLaunchDepthCm(1500.26)).toBe(1500.3);
    expect(sanitizeLaunchDepthCm(Number.NaN)).toBe(250);
  });

  it('converts accurately between cm (1:10 scale) and worldZ with round-trip fidelity', () => {
    // Camera sits at z = +66; 1 cm = 0.1 world units (10 cm in-world) along -Z
    expect(launchDepthCmToWorldZ(250)).toBe(41);
    expect(launchDepthCmToWorldZ(660)).toBe(0);
    expect(launchDepthCmToWorldZ(920)).toBe(-26);
    expect(launchDepthCmToWorldZ(1500)).toBe(-84);
    expect(launchDepthCmToWorldZ(2500)).toBe(-184);
    expect(launchDepthCmToWorldZ(5000)).toBe(-434);
    expect(launchDepthCmToWorldZ(24720)).toBe(-2406);
    expect(launchDepthCmToWorldZ(100000)).toBe(-9934);

    for (const cm of [250, 450, 660, 920, 1500, 5000, 24720, 50000, 100000]) {
      const worldZ = launchDepthCmToWorldZ(cm);
      expect(worldZToLaunchDepthCm(worldZ)).toBeCloseTo(cm, 1);
    }

    // Extreme worldZ clamps gracefully to [250, 100000]
    expect(worldZToLaunchDepthCm(100)).toBe(250);
    expect(worldZToLaunchDepthCm(-20000)).toBe(100000);
    expect(worldZToLaunchDepthCm(Number.NaN)).toBe(660);
  });

  it('resolves the 3-level cascade (Layer -> Project -> Scenario Auto) accurately', () => {
    expect(getScenarioDefaultLaunchDepthCm('black')).toBe(660);
    expect(getScenarioDefaultLaunchDepthCm('night-beach')).toBe(1500);

    // 1. Classic black scenario automatic default -> exact legacy screen-bottom mode
    const blackProject = createDefaultShowProject();
    const blackProjDepth = resolveProjectLaunchDepth(blackProject.settings);
    expect(blackProjDepth).toEqual({
      mode: 'auto',
      configuredCm: null,
      effectiveCm: 660,
      worldZ: 0,
      worldDistanceM: 66,
      visualScale: 1,
      usesClassicScreenBase: true,
    });

    const blackLayerAuto = resolveLayerLaunchDepth(
      blackProject,
      blackProject.layers[0]
    );
    expect(blackLayerAuto.mode).toBe('inherit');
    expect(blackLayerAuto.source).toBe('scenario-default');
    expect(blackLayerAuto.effectiveCm).toBe(660);
    expect(blackLayerAuto.usesClassicScreenBase).toBe(true);

    // 2. Night-beach scenario automatic default -> offshore ocean surface at 1500 cm
    blackProject.settings.scenario = 'night-beach';
    const beachProjDepth = resolveProjectLaunchDepth(blackProject.settings);
    expect(beachProjDepth.mode).toBe('auto');
    expect(beachProjDepth.configuredCm).toBeNull();
    expect(beachProjDepth.effectiveCm).toBe(1500);
    expect(beachProjDepth.worldZ).toBe(-84);
    expect(beachProjDepth.worldDistanceM).toBe(150);
    expect(beachProjDepth.visualScale).toBeGreaterThan(1.5);
    expect(beachProjDepth.usesClassicScreenBase).toBe(false);

    // 3. Project override switches source to 'project' and disables classic screen base even on black
    blackProject.settings.scenario = 'black';
    blackProject.settings.launchDepthCm = 1200;
    const fixedBlackProj = resolveProjectLaunchDepth(blackProject.settings);
    expect(fixedBlackProj.mode).toBe('fixed');
    expect(fixedBlackProj.configuredCm).toBe(1200);
    expect(fixedBlackProj.worldZ).toBe(-54);
    expect(fixedBlackProj.usesClassicScreenBase).toBe(false);

    const inheritedLayer = resolveLayerLaunchDepth(
      blackProject,
      blackProject.layers[0]
    );
    expect(inheritedLayer.mode).toBe('inherit');
    expect(inheritedLayer.source).toBe('project');
    expect(inheritedLayer.effectiveCm).toBe(1200);
    expect(inheritedLayer.usesClassicScreenBase).toBe(false);

    // 4. Layer override wins over both project and scenario default
    blackProject.layers.push({
      id: 'layer-2',
      name: 'Camada Fundo',
      collapsed: false,
      visible: true,
      launchDepthCm: 2800,
    });
    blackProject.tracks.push({
      id: 'track-2',
      layerId: 'layer-2',
      name: 'Faixa 2',
    });

    const layer2Resolved = resolveLayerLaunchDepth(
      blackProject,
      blackProject.layers[1]
    );
    expect(layer2Resolved.mode).toBe('fixed');
    expect(layer2Resolved.source).toBe('layer');
    expect(layer2Resolved.configuredCm).toBe(2800);
    expect(layer2Resolved.effectiveCm).toBe(2800);
    expect(layer2Resolved.worldZ).toBe(-214);
    expect(layer2Resolved.usesClassicScreenBase).toBe(false);

    // Cue resolution follows track -> layer
    const cueOnL1 = resolveCueLaunchDepth(blackProject, { trackId: 'track-1' });
    const cueOnL2 = resolveCueLaunchDepth(blackProject, { trackId: 'track-2' });
    expect(cueOnL1.source).toBe('project');
    expect(cueOnL1.effectiveCm).toBe(1200);
    expect(cueOnL2.source).toBe('layer');
    expect(cueOnL2.effectiveCm).toBe(2800);
  });

  it('computes real scenario surface elevation with spherical Earth curvature on night-beach and flat WATER_Y on black', () => {
    // Near offshore ocean inside 180m foreground zone (z = -84 -> r = 150m) has zero curvature drop
    expect(getNightBeachEarthDrop(0, -84)).toBe(0);
    expect(getScenarioSurfaceY('night-beach', 0, -84)).toBeCloseTo(
      CAMERA_LIMITS.WATER_Y,
      5
    );
    // Dry sloped beach sand (z = 20) rises well above water level
    expect(getScenarioSurfaceY('night-beach', 0, 20)).toBeGreaterThan(
      CAMERA_LIMITS.WATER_Y
    );
    expect(getScenarioSurfaceY('night-beach', 15, 20)).toBeCloseTo(
      getNightBeachSurfaceY(15, 20),
      6
    );
    // Far ocean curves smoothly downward behind Earth's curvature
    const horDist = getNightBeachHorizonDistance();
    const horCm = getNightBeachHorizonDepthCm();
    expect(horDist).toBeGreaterThan(2400);
    expect(horDist).toBeLessThan(2600);
    expect(isLaunchDepthBehindHorizon(1500, 'night-beach')).toBe(false);
    expect(isLaunchDepthBehindHorizon(horCm, 'night-beach')).toBe(false);
    expect(isLaunchDepthBehindHorizon(50000, 'night-beach')).toBe(true);
    expect(isLaunchDepthBehindHorizon(50000, 'black')).toBe(false);

    const yHorizon = getScenarioSurfaceY('night-beach', 0, launchDepthCmToWorldZ(horCm));
    const yBehind5km = getScenarioSurfaceY('night-beach', 0, launchDepthCmToWorldZ(50000));
    const yBehind10km = getScenarioSurfaceY('night-beach', 0, launchDepthCmToWorldZ(100000));
    expect(yHorizon).toBeLessThan(CAMERA_LIMITS.WATER_Y - 10);
    expect(yBehind5km).toBeLessThan(yHorizon - 40);
    expect(yBehind10km).toBeLessThan(yBehind5km - 150);

    // Black scenario uses flat reference WATER_Y
    expect(getScenarioSurfaceY('black', 0, 20)).toBe(CAMERA_LIMITS.WATER_Y);
    expect(getScenarioSurfaceY('black', 0, -5000)).toBe(CAMERA_LIMITS.WATER_Y);
  });

  it('computes smooth monotonic depth visual scale anchored at exact 1.0 for 660 cm up to 100000 cm', () => {
    expect(computeDepthVisualScale(660)).toBe(1.0);
    expect(computeDepthVisualScale(250)).toBeGreaterThanOrEqual(
      LAUNCH_DEPTH_LIMITS.MIN_VISUAL_SCALE
    );
    expect(computeDepthVisualScale(250)).toBeLessThan(1.0);
    expect(computeDepthVisualScale(1500)).toBeGreaterThan(1.5);
    expect(computeDepthVisualScale(1500)).toBeLessThan(2.1);
    expect(computeDepthVisualScale(100000)).toBeGreaterThan(30);
    expect(computeDepthVisualScale(100000)).toBeLessThanOrEqual(
      LAUNCH_DEPTH_LIMITS.MAX_VISUAL_SCALE
    );

    const samples = [250, 450, 660, 920, 1500, 5000, 15000, 24720, 50000, 100000];
    for (let i = 1; i < samples.length; i++) {
      expect(computeDepthVisualScale(samples[i])).toBeGreaterThan(
        computeDepthVisualScale(samples[i - 1])
      );
    }
  });

  it('returns clear Portuguese zone labels and formatted cm strings', () => {
    expect(describeLaunchDepthZone(450, 'night-beach')).toBe('Areia');
    expect(describeLaunchDepthZone(920, 'night-beach')).toBe('Beira-mar');
    expect(describeLaunchDepthZone(1500, 'night-beach')).toBe('Mar próximo');
    expect(describeLaunchDepthZone(5000, 'night-beach')).toBe('Mar aberto');
    expect(describeLaunchDepthZone(15000, 'night-beach')).toBe('Alto-mar');
    expect(describeLaunchDepthZone(24720, 'night-beach')).toBe('Horizonte');
    expect(describeLaunchDepthZone(50000, 'night-beach')).toBe('Atrás do horizonte');

    expect(describeLaunchDepthZone(400, 'black')).toBe('Próximo');
    expect(describeLaunchDepthZone(660, 'black')).toBe('Padrão');
    expect(describeLaunchDepthZone(1500, 'black')).toBe('Médio');
    expect(describeLaunchDepthZone(15000, 'black')).toBe('Distante');
    expect(describeLaunchDepthZone(50000, 'black')).toBe('Muito distante');

    expect(formatLaunchDepthCm(1500)).toBe('1500 cm');
    expect(formatLaunchDepthCm(1500.5)).toBe('1500.5 cm');
  });
});
