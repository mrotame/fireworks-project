import * as THREE from 'three';
import { MAX_DYNAMIC_LIGHTS } from '../shaders';
import { SONORA_CLOUDS } from '../scenarios/beachShaders';

/**
 * Feature 018 — CPU-side projection of dynamic firework lights onto the
 * volumetric cloud deck ("Praia à Noite"), run ONCE per frame instead of
 * re-projecting up to 24 lights per pixel inside BEACH_SKY_FRAGMENT_SHADER.
 *
 * The old shader packed surviving lights into a fixed local array of
 * MAX_LOCAL_FW = 8 slots, so dense finales (bicolour/multicolour shells with
 * 2-3 sub-lobes each) could EVICT a bright nearby light in favour of a
 * distant one crossing the maxRange boundary — producing the reported
 * diagonal strips, cut-out squares and hard 1-pixel edges over the clouds.
 *
 * This projector applies exactly the same physical gates (cloudGain,
 * falloff safety, altitude, curved-horizon visibility) and the same
 * projection math, but writes every valid aerial light into its own
 * pre-allocated uniform slot (MAX_CLOUD_LIGHTS === MAX_DYNAMIC_LIGHTS),
 * making slot eviction — and therefore any spatial discontinuity between
 * pixels — mathematically impossible by construction.
 *
 * Pure/stateless with respect to prior frames (no EMA, no temporal state):
 * scrubbing the planner back and forth reproduces bit-identical output.
 */

export const MAX_CLOUD_LIGHTS = MAX_DYNAMIC_LIGHTS;

/** farWin smoothstep window on normalized squared distance (3.0^2 .. 4.2^2) */
export const CLOUD_FAR_WIN_START_SQ = 9.0;
export const CLOUD_FAR_WIN_END_SQ = 17.64;

const CLOUD_BASE_Y = SONORA_CLOUDS.base;

export interface CloudLightProjectorUniforms {
  readonly uCloudLightPosInvR2: { value: THREE.Vector4[] };
  readonly uCloudLightColor: { value: THREE.Vector3[] };
  readonly uCloudLightCount: { value: number };
}

/** Projected cloud-deck light source (mirrors uCloudLightPosInvR2 / uCloudLightColor). */
export interface CloudLightSlot {
  /** Effective 3D anchor beneath the cloud base (world meters). */
  readonly posInvR2: { x: number; y: number; z: number };
  /** 1 / (rEff * rEff) in 1/m^2. */
  readonly invR2: number;
  /** Effective HDR color already weighted by burstWeight * horizVis * farCloudFade. */
  readonly color: { x: number; y: number; z: number };
}

export interface CloudVoxelLightingInput {
  /** Voxel position p on the cloud raymarch (world meters). */
  readonly px: number;
  readonly py: number;
  readonly pz: number;
  /** Cloud density d at the voxel (calibrates the isotropic shadow fill). */
  readonly density: number;
  /** Optional directional self-shadow result from the shader light-march. */
  readonly shadowDir?: number;
  /** Optional directional phase result from the shader light-march. */
  readonly phaseDir?: number;
}

export interface CloudVoxelLightingResult {
  /** Bitmask of lights whose influence zone reaches this voxel (bit fi set). */
  activeMask: number;
  /** Highest active light index, or -1 when no light is active. */
  maxActiveIdx: number;
  fwIrradiance: { x: number; y: number; z: number };
  fwDirAccum: { x: number; y: number; z: number };
  fwWeightSum: number;
  /** clamp(length(fwDirAccum) / max(fwWeightSum, 1e-4), 0, 1). */
  dirCoherence: number;
  /** smoothstep(0.08, 0.72, dirCoherence) — directional relief weight. */
  dirFactor: number;
  /** mix(fwShadowIso, fwShadowDir, dirFactor) with light-march dispensing. */
  fwShadow: number;
  /** mix(1.0, fwPhaseDir, dirFactor). */
  fwPhase: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export class CloudLightProjector {
  public readonly uniforms: CloudLightProjectorUniforms;

  private readonly posInvR2: THREE.Vector4[];
  private readonly color: THREE.Vector3[];

  constructor() {
    this.posInvR2 = Array.from({ length: MAX_CLOUD_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 0));
    this.color = Array.from({ length: MAX_CLOUD_LIGHTS }, () => new THREE.Vector3(0, 0, 0));
    this.uniforms = {
      uCloudLightPosInvR2: { value: this.posInvR2 },
      uCloudLightColor: { value: this.color },
      uCloudLightCount: { value: 0 },
    };
  }

  /**
   * Projects active dynamic lights into uniform cloud-deck light sources for
   * the current camera position. Pure/stateless with respect to prior frames,
   * deterministic and zero-allocation (writes only pre-allocated slots).
   * Returns the number of active projected cloud lights written (0..MAX_CLOUD_LIGHTS).
   */
  public project(
    cameraPos: Readonly<{ x: number; y: number; z: number }>,
    lightPos: readonly Readonly<{ x: number; y: number; z: number; w: number }>[],
    lightColor: readonly Readonly<{ x: number; y: number; z: number }>[],
    lightMeta: readonly Readonly<{ x: number; y: number; z: number; w: number }>[],
    lightCount: number
  ): number {
    const count = clamp(Math.floor(lightCount), 0, MAX_CLOUD_LIGHTS);
    let written = 0;

    for (let li = 0; li < count; li++) {
      const lPos = lightPos[li];
      const lCol = lightColor[li];
      const lMeta = lightMeta[li];

      // Gate 1: positive luminance
      if (lCol.x + lCol.y + lCol.z <= 0.0005) continue;

      // Gate 2: explicit two-phase cloud gate (blocks rockets, mortar and Mine)
      const cloudGain = lMeta.x;
      if (cloudGain <= 0.005) continue;

      // Gate 3: falloff safety + altitude (ascending rockets keep falloff >= 0.048)
      const falloffGate = 1.0 - smoothstep(0.014, 0.028, lPos.w);
      const burstWeight =
        cloudGain * falloffGate * smoothstep(2.0, 11.0, lPos.y);
      if (burstWeight <= 0.004) continue;

      const toX = lPos.x - cameraPos.x;
      const toY = lPos.y - cameraPos.y;
      const toZ = lPos.z - cameraPos.z;
      const lightCamDist = Math.sqrt(toX * toX + toY * toY + toZ * toZ);
      const invDist = 1.0 / Math.max(lightCamDist, 1.0);
      const lightDirX = toX * invDist;
      const lightDirY = toY * invDist;
      const lightDirZ = toZ * invDist;

      // Gate 4: bursts hidden below the curved sea horizon do not light clouds
      const horizVis = smoothstep(-0.045, 0.025, lightDirY);
      if (horizVis <= 0.005) continue;

      // Project onto the cloud deck exactly as the legacy per-pixel shader loop did
      const cloudAlt = Math.max(CLOUD_BASE_Y - cameraPos.y, 120.0);
      const effElev = Math.max(lightDirY, 0.095);
      const anchorLen = Math.sqrt(
        lightDirX * lightDirX + effElev * effElev + lightDirZ * lightDirZ
      );
      const invAnchorLen = 1.0 / Math.max(anchorLen, 1e-6);
      const anchorDirX = lightDirX * invAnchorLen;
      const anchorDirY = effElev * invAnchorLen;
      const anchorDirZ = lightDirZ * invAnchorLen;

      const tCloud = Math.min(cloudAlt / Math.max(anchorDirY, 0.095), 26000.0);
      const cloudAnchorX = cameraPos.x + anchorDirX * tCloud;
      const cloudAnchorZ = cameraPos.z + anchorDirZ * tCloud;

      // Position the effective 3D light cleanly beneath the cloud base
      const belowOffset = clamp(tCloud * 0.085, 420.0, 920.0);
      const pEffY = CLOUD_BASE_Y - belowOffset;

      const distNorm = clamp(lightCamDist / 2600.0, 0.0, 1.0);
      const areaR = Math.max(lMeta.y, 1.0);
      const canopyExpand = 1.0 + clamp(areaR / 38.0, 0.0, 0.45);
      const rEff =
        clamp(tCloud * 0.24 * canopyExpand, 1150.0, 4200.0) *
        mix(1.0, 0.72, Math.sqrt(distNorm));

      // Harmonized maritime distance curve (gentle near, perceptible far)
      const nearCloudTame = mix(0.68, 1.0, smoothstep(100.0, 520.0, lightCamDist));
      const farCloudFade =
        nearCloudTame /
        (1.0 + lightCamDist / 4800.0 + (lightCamDist * lightCamDist) / 45000000.0);

      this.posInvR2[written].set(
        cloudAnchorX,
        pEffY,
        cloudAnchorZ,
        1.0 / (rEff * rEff)
      );
      const weight = burstWeight * horizVis * farCloudFade;
      this.color[written].set(lCol.x * weight, lCol.y * weight, lCol.z * weight);
      written++;
    }

    // Zero the remaining slots so stale energy never leaks into the shader
    for (let i = written; i < MAX_CLOUD_LIGHTS; i++) {
      this.posInvR2[i].set(0, 0, 0, 0);
      this.color[i].set(0, 0, 0);
    }
    this.uniforms.uCloudLightCount.value = written;
    return written;
  }

  /** Zeros every slot and the count (clean return for Loop idle / scenario switch). */
  public clear(): void {
    for (let i = 0; i < MAX_CLOUD_LIGHTS; i++) {
      this.posInvR2[i].set(0, 0, 0, 0);
      this.color[i].set(0, 0, 0);
    }
    this.uniforms.uCloudLightCount.value = 0;
  }
}

/**
 * Pure mirror of the BEACH_SKY_FRAGMENT_SHADER per-voxel firework lighting
 * evaluation (bitmask culling, irradiance accumulation, directional
 * coherence and shadow/phase mixing). Used by deterministic Vitest suites to
 * prove spatial C1 continuity and temporal shadow stability without WebGL.
 */
export function evaluateCloudVoxelLighting(
  p: Readonly<{ x: number; y: number; z: number }>,
  lights: readonly CloudLightSlot[],
  lightCount: number,
  input: CloudVoxelLightingInput
): CloudVoxelLightingResult {
  const count = clamp(Math.floor(lightCount), 0, MAX_CLOUD_LIGHTS);

  let activeMask = 0;
  let maxActiveIdx = -1;
  let irrX = 0;
  let irrY = 0;
  let irrZ = 0;
  let dirX = 0;
  let dirY = 0;
  let dirZ = 0;
  let weightSum = 0;

  for (let fi = 0; fi < count; fi++) {
    const light = lights[fi];
    const toX = light.posInvR2.x - p.x;
    const toY = light.posInvR2.y - p.y;
    const toZ = light.posInvR2.z - p.z;
    const d2 = toX * toX + toY * toY + toZ * toZ;
    const normD2 = d2 * light.invR2;

    // Bitmask culling: identical threshold to the shader's ray-segment test
    if (normD2 < CLOUD_FAR_WIN_END_SQ) {
      activeMask |= 1 << fi;
      if (fi > maxActiveIdx) maxActiveIdx = fi;
    }

    const farWin = 1.0 - smoothstep(CLOUD_FAR_WIN_START_SQ, CLOUD_FAR_WIN_END_SQ, normD2);
    if (farWin <= 0.001) continue;

    // Smooth physical 3D inverse-square falloff (zero hard circular boundary)
    const atten = farWin / (1.0 + normD2 * 1.45 + normD2 * normD2 * 0.24);
    const contribX = light.color.x * atten;
    const contribY = light.color.y * atten;
    const contribZ = light.color.z * atten;
    const lum = contribX * 0.299 + contribY * 0.587 + contribZ * 0.114;

    irrX += contribX;
    irrY += contribY;
    irrZ += contribZ;
    const invD = 1.0 / Math.sqrt(Math.max(d2, 1.0));
    dirX += toX * invD * lum;
    dirY += toY * invD * lum;
    dirZ += toZ * invD * lum;
    weightSum += lum;
  }

  const dirMag = Math.sqrt(dirX * dirX + dirY * dirY + dirZ * dirZ);
  const dirCoherence = clamp(dirMag / Math.max(weightSum, 1e-4), 0.0, 1.0);
  const dirFactor = smoothstep(0.08, 0.72, dirCoherence);

  // Calibrated isotropic fill used when directional coherence collapses
  const fwShadowIso = mix(0.68, 0.42, clamp(input.density * 3.0, 0.0, 1.0));
  const shadowDir = input.shadowDir ?? fwShadowIso;
  const phaseDir = input.phaseDir ?? 1.0;

  const fwShadow =
    dirFactor <= 0.005 ? fwShadowIso : mix(fwShadowIso, shadowDir, dirFactor);
  const fwPhase = dirFactor <= 0.005 ? 1.0 : mix(1.0, phaseDir, dirFactor);

  return {
    activeMask,
    maxActiveIdx,
    fwIrradiance: { x: irrX, y: irrY, z: irrZ },
    fwDirAccum: { x: dirX, y: dirY, z: dirZ },
    fwWeightSum: weightSum,
    dirCoherence,
    dirFactor,
    fwShadow,
    fwPhase,
  };
}