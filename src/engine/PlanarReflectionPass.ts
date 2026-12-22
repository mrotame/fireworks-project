import * as THREE from 'three';
import {
  PLANAR_BLUR_FRAGMENT_SHADER,
  PLANAR_BLUR_VERTEX_SHADER,
} from './shaders';

export type AdaptiveLightingTier = 0 | 1 | 2;

export interface AdaptiveTierConfig {
  readonly uvScale: number;
  readonly cloudSteps: number;
}

export const ADAPTIVE_TIER_CONFIG: Record<AdaptiveLightingTier, AdaptiveTierConfig> = {
  2: { uvScale: 1.0, cloudSteps: 36 },
  1: { uvScale: 0.7, cloudSteps: 28 },
  0: { uvScale: 0.5, cloudSteps: 22 },
};

const MAX_SHARP_WIDTH = 960;
const MAX_SHARP_HEIGHT = 540;
const MIN_SHARP_WIDTH = 256;
const MIN_SHARP_HEIGHT = 144;

const _tmpForward = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();
const _tmpColZ = new THREE.Vector3();

/**
 * Pure, zero-GC calculation aligning `mirrorCamera` across the horizontal mirror plane `y = waterY`.
 * Ensures aerial fireworks remain inside the mirror frustum even when `mainCamera` tilts downward
 * (e.g. `pitchDeg = -25°`) leaving the sky off-screen above the top of the main viewport (FR-013).
 */
export function syncMirrorCamera(
  mainCamera: THREE.PerspectiveCamera,
  mirrorCamera: THREE.PerspectiveCamera,
  waterY: number
): void {
  mainCamera.updateMatrixWorld();
  mainCamera.getWorldDirection(_tmpForward);

  const horizLen = Math.hypot(_tmpForward.x, _tmpForward.z);
  let hx = 0;
  let hz = -1;
  if (horizLen > 1e-4) {
    hx = _tmpForward.x / horizLen;
    hz = _tmpForward.z / horizLen;
  } else {
    // Fallback if looking almost straight up or down: recover horizontal direction from camera Z axis
    const e = mainCamera.matrixWorld.elements;
    _tmpColZ.set(-e[8], 0, -e[10]);
    const len = _tmpColZ.length();
    if (len > 1e-4) {
      hx = _tmpColZ.x / len;
      hz = _tmpColZ.z / len;
    }
  }

  const mainPitchRad = Math.atan2(_tmpForward.y, Math.max(horizLen, 1e-6));
  // Reflected ocean rays always look upward toward the sky; clamp mirror pitch to [+16°, +78°]
  // so default upward camera (+21°) captures the full reflected sky dome while downward tilt (-25°..-78°)
  // aims straight at the off-screen overhead fireworks without gimbal singularity.
  const minPitchRad = THREE.MathUtils.degToRad(16);
  const maxPitchRad = THREE.MathUtils.degToRad(78);
  const mirrorPitchRad = THREE.MathUtils.clamp(
    -mainPitchRad,
    minPitchRad,
    maxPitchRad
  );

  const cosP = Math.cos(mirrorPitchRad);
  const sinP = Math.sin(mirrorPitchRad);

  mirrorCamera.position.set(
    mainCamera.position.x,
    2 * waterY - mainCamera.position.y,
    mainCamera.position.z
  );
  mirrorCamera.up.set(0, 1, 0);
  _tmpTarget.set(
    mirrorCamera.position.x + hx * cosP,
    mirrorCamera.position.y + sinP,
    mirrorCamera.position.z + hz * cosP
  );
  mirrorCamera.lookAt(_tmpTarget);

  mirrorCamera.fov = Math.min(mainCamera.fov + 16, 116);
  mirrorCamera.aspect = mainCamera.aspect;
  mirrorCamera.near = mainCamera.near;
  mirrorCamera.far = mainCamera.far;
  mirrorCamera.updateProjectionMatrix();
  mirrorCamera.updateMatrixWorld();
}

/**
 * Pure hysteresis controller for `AdaptiveLightingTier` (`2 -> 1 -> 0` and back).
 * Reduces only FBO active sub-viewport (`uvScale`) and cloud raymarch steps under heavy load
 * — NEVER disables planar particle reflection or sustained lighting (FR-012 / Q4=A).
 */
export class AdaptiveLightingController {
  public tier: AdaptiveLightingTier = 2;
  private slowAccumSec = 0;
  private fastAccumSec = 0;

  public update(dt: number, emaDtMs?: number): AdaptiveLightingTier {
    if (emaDtMs === undefined || !Number.isFinite(emaDtMs) || dt <= 0) {
      return this.tier;
    }
    const safeDt = Math.min(dt, 0.1);
    const downThreshold = this.tier === 2 ? 26.0 : 33.0;

    if (emaDtMs > downThreshold && this.tier > 0) {
      this.slowAccumSec += safeDt;
      this.fastAccumSec = 0;
      if (this.slowAccumSec >= 1.0) {
        this.tier = (this.tier - 1) as AdaptiveLightingTier;
        this.slowAccumSec = 0;
      }
    } else if (emaDtMs < 18.0 && this.tier < 2) {
      this.fastAccumSec += safeDt;
      this.slowAccumSec = 0;
      if (this.fastAccumSec >= 2.5) {
        this.tier = (this.tier + 1) as AdaptiveLightingTier;
        this.fastAccumSec = 0;
      }
    } else {
      this.slowAccumSec = 0;
      this.fastAccumSec = 0;
    }

    return this.tier;
  }

  public getConfig(): AdaptiveTierConfig {
    return ADAPTIVE_TIER_CONFIG[this.tier];
  }

  public reset(): void {
    this.tier = 2;
    this.slowAccumSec = 0;
    this.fastAccumSec = 0;
  }
}

export interface PlanarReflectionUniforms {
  uReflSharpTex: { value: THREE.Texture };
  uReflBlurTex: { value: THREE.Texture };
  uReflViewProj: { value: THREE.Matrix4 };
  uReflUvScale: { value: THREE.Vector2 };
  uHasReflTex: { value: number };
}

export interface PlanarEmissiveRenderCallback {
  (
    mirrorCamera: THREE.PerspectiveCamera,
    sharpTarget: THREE.WebGLRenderTarget,
    activeW: number,
    activeH: number
  ): void;
}

function computeTargetDimensions(viewportWidth: number, viewportHeight: number): {
  sharpW: number;
  sharpH: number;
  blurW: number;
  blurH: number;
} {
  // Ensure sharp dimensions are exact multiples of 2 so blur is exactly half-res
  const rawSharpW = Math.round(viewportWidth * 0.5);
  const rawSharpH = Math.round(viewportHeight * 0.5);
  const clampedSharpW = THREE.MathUtils.clamp(rawSharpW, MIN_SHARP_WIDTH, MAX_SHARP_WIDTH);
  const clampedSharpH = THREE.MathUtils.clamp(rawSharpH, MIN_SHARP_HEIGHT, MAX_SHARP_HEIGHT);
  const blurW = Math.max(128, Math.floor(clampedSharpW * 0.5));
  const blurH = Math.max(72, Math.floor(clampedSharpH * 0.5));
  return {
    sharpW: blurW * 2,
    sharpH: blurH * 2,
    blurW,
    blurH,
  };
}

/**
 * Dedicated HDR HalfFloat planar reflection pass rendering ONLY emissive firework layers
 * through a mirrored 3D camera + 2-pass separable anisotropic blur (zero per-frame allocations).
 */
export class PlanarReflectionPass {
  public readonly mirrorCamera: THREE.PerspectiveCamera;
  public readonly reflViewProj = new THREE.Matrix4();
  public readonly sharpTarget: THREE.WebGLRenderTarget;
  public readonly blurTempTarget: THREE.WebGLRenderTarget;
  public readonly blurTarget: THREE.WebGLRenderTarget;
  public readonly uvScale = new THREE.Vector2(1, 1);
  public hasActiveContent = false;

  public readonly adaptive = new AdaptiveLightingController();
  public readonly uniforms: PlanarReflectionUniforms;

  private readonly blurScene: THREE.Scene;
  private readonly blurCamera: THREE.OrthographicCamera;
  private readonly blurGeo: THREE.PlaneGeometry;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly blurMesh: THREE.Mesh;
  private readonly texelStepUniform = new THREE.Vector2(0, 0);

  private readonly clearColorBackup = new THREE.Color();
  private sharpW: number;
  private sharpH: number;
  private blurW: number;
  private blurH: number;
  private activeSharpW: number;
  private activeSharpH: number;
  private activeBlurW: number;
  private activeBlurH: number;

  constructor(viewportWidth: number, viewportHeight: number) {
    const aspect = viewportWidth / Math.max(viewportHeight, 1);
    this.mirrorCamera = new THREE.PerspectiveCamera(91, aspect, 0.8, 24000);

    const dims = computeTargetDimensions(viewportWidth, viewportHeight);
    this.sharpW = dims.sharpW;
    this.sharpH = dims.sharpH;
    this.blurW = dims.blurW;
    this.blurH = dims.blurH;
    this.activeSharpW = dims.sharpW;
    this.activeSharpH = dims.sharpH;
    this.activeBlurW = dims.blurW;
    this.activeBlurH = dims.blurH;

    const rtOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      depthBuffer: false,
      stencilBuffer: false,
    };

    this.sharpTarget = new THREE.WebGLRenderTarget(this.sharpW, this.sharpH, rtOpts);
    this.blurTempTarget = new THREE.WebGLRenderTarget(this.blurW, this.blurH, rtOpts);
    this.blurTarget = new THREE.WebGLRenderTarget(this.blurW, this.blurH, rtOpts);

    this.blurScene = new THREE.Scene();
    this.blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.blurGeo = new THREE.PlaneGeometry(2, 2);
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: PLANAR_BLUR_VERTEX_SHADER,
      fragmentShader: PLANAR_BLUR_FRAGMENT_SHADER,
      uniforms: {
        uSourceTex: { value: this.sharpTarget.texture },
        uTexelStep: { value: this.texelStepUniform },
        uUvLimit: { value: this.uvScale },
      },
      depthTest: false,
      depthWrite: false,
      transparent: false,
    });
    this.blurMesh = new THREE.Mesh(this.blurGeo, this.blurMat);
    this.blurMesh.frustumCulled = false;
    this.blurScene.add(this.blurMesh);

    this.uniforms = {
      uReflSharpTex: { value: this.sharpTarget.texture },
      uReflBlurTex: { value: this.blurTarget.texture },
      uReflViewProj: { value: this.reflViewProj },
      uReflUvScale: { value: this.uvScale },
      uHasReflTex: { value: 0.0 },
    };

    this.syncActiveViewportFromTier();
  }

  public get tier(): AdaptiveLightingTier {
    return this.adaptive.tier;
  }

  public updateAdaptiveTier(dt: number, emaDtMs?: number): AdaptiveLightingTier {
    const prev = this.adaptive.tier;
    const next = this.adaptive.update(dt, emaDtMs);
    if (next !== prev) {
      this.syncActiveViewportFromTier();
    }
    return next;
  }

  private syncActiveViewportFromTier(): void {
    const s = this.adaptive.getConfig().uvScale;
    // Keep active sharp dimensions strictly 2x active blur dimensions so UV scales match bit-for-bit
    this.activeBlurW = Math.max(64, Math.min(this.blurW, Math.round(this.blurW * s)));
    this.activeBlurH = Math.max(36, Math.min(this.blurH, Math.round(this.blurH * s)));
    this.activeSharpW = this.activeBlurW * 2;
    this.activeSharpH = this.activeBlurH * 2;
    this.uvScale.set(
      this.activeSharpW / this.sharpW,
      this.activeSharpH / this.sharpH
    );
  }

  public markIdle(): void {
    this.hasActiveContent = false;
    this.uniforms.uHasReflTex.value = 0.0;
  }

  public render(
    renderer: THREE.WebGLRenderer,
    mainCamera: THREE.PerspectiveCamera,
    waterY: number,
    renderEmissives: PlanarEmissiveRenderCallback
  ): void {
    syncMirrorCamera(mainCamera, this.mirrorCamera, waterY);
    this.reflViewProj.multiplyMatrices(
      this.mirrorCamera.projectionMatrix,
      this.mirrorCamera.matrixWorldInverse
    );

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.getClearColor(this.clearColorBackup);
    const prevClearAlpha = renderer.getClearAlpha();

    try {
      renderer.autoClear = false;
      renderer.setClearColor(0x000000, 0);

      // Pass 0: Render emissive firework layers into sharpTarget active sub-viewport
      this.sharpTarget.scissorTest = false;
      this.sharpTarget.viewport.set(0, 0, this.sharpW, this.sharpH);
      renderer.setRenderTarget(this.sharpTarget);
      renderer.clear(true, false, false);

      this.sharpTarget.viewport.set(0, 0, this.activeSharpW, this.activeSharpH);
      this.sharpTarget.scissor.set(0, 0, this.activeSharpW, this.activeSharpH);
      this.sharpTarget.scissorTest = true;
      renderEmissives(
        this.mirrorCamera,
        this.sharpTarget,
        this.activeSharpW,
        this.activeSharpH
      );
      this.sharpTarget.scissorTest = false;

      // Pass 1: Horizontal separable blur (sharpTarget -> blurTempTarget)
      this.blurTempTarget.viewport.set(0, 0, this.activeBlurW, this.activeBlurH);
      this.blurTempTarget.scissor.set(0, 0, this.activeBlurW, this.activeBlurH);
      this.blurTempTarget.scissorTest = true;
      this.blurMat.uniforms.uSourceTex.value = this.sharpTarget.texture;
      this.texelStepUniform.set(1.55 / this.sharpW, 0.0);
      renderer.setRenderTarget(this.blurTempTarget);
      renderer.render(this.blurScene, this.blurCamera);
      this.blurTempTarget.scissorTest = false;

      // Pass 2: Anisotropic vertical blur (blurTempTarget -> blurTarget) for ocean wave stretching
      this.blurTarget.viewport.set(0, 0, this.activeBlurW, this.activeBlurH);
      this.blurTarget.scissor.set(0, 0, this.activeBlurW, this.activeBlurH);
      this.blurTarget.scissorTest = true;
      this.blurMat.uniforms.uSourceTex.value = this.blurTempTarget.texture;
      this.texelStepUniform.set(0.0, 3.1 / this.blurH);
      renderer.setRenderTarget(this.blurTarget);
      renderer.render(this.blurScene, this.blurCamera);
      this.blurTarget.scissorTest = false;

      this.hasActiveContent = true;
      this.uniforms.uHasReflTex.value = 1.0;
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(this.clearColorBackup, prevClearAlpha);
      renderer.autoClear = prevAutoClear;
    }
  }

  public resize(viewportWidth: number, viewportHeight: number): void {
    const dims = computeTargetDimensions(viewportWidth, viewportHeight);
    if (dims.sharpW === this.sharpW && dims.sharpH === this.sharpH) {
      return;
    }
    this.sharpW = dims.sharpW;
    this.sharpH = dims.sharpH;
    this.blurW = dims.blurW;
    this.blurH = dims.blurH;
    this.sharpTarget.setSize(this.sharpW, this.sharpH);
    this.blurTempTarget.setSize(this.blurW, this.blurH);
    this.blurTarget.setSize(this.blurW, this.blurH);
    this.syncActiveViewportFromTier();
  }

  public dispose(): void {
    this.sharpTarget.dispose();
    this.blurTempTarget.dispose();
    this.blurTarget.dispose();
    this.blurGeo.dispose();
    this.blurMat.dispose();
  }
}
