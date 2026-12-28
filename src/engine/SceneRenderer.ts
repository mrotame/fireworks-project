import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import { buildThermalGradientLUT } from './presets';
import {
  FLASH_FRAGMENT_SHADER,
  FLASH_VERTEX_SHADER,
  MAX_DYNAMIC_LIGHTS,
  SMOKE_FRAGMENT_SHADER,
  SMOKE_VERTEX_SHADER,
  SPARK_FRAGMENT_SHADER,
  SPARK_VERTEX_SHADER,
  STATELESS_SPARK_VS,
  WATER_FRAGMENT_SHADER,
  WATER_VERTEX_SHADER,
} from './shaders';
import { CurlField3D } from './CurlField3D';
import { GpuSparkRenderPass, GpuSparkSystem } from './GpuSparkSystem';
import {
  AdaptiveLightingTier,
  PlanarReflectionPass,
} from './PlanarReflectionPass';
import { RibbonRenderer } from './RibbonRenderer';
import { NightBeachScenario } from './scenarios/NightBeachScenario';
import {
  CameraPose,
  DEFAULT_CAMERA_POSE,
  clampCameraPose,
  getNightBeachEarthDrop,
  getNightBeachHorizonDistance,
  getNightBeachHorizonSlope,
  getNightBeachSurfaceY,
} from '../show/CameraState';
import {
  LAUNCH_DEPTH_LIMITS,
  getScenarioSurfaceY,
  sanitizeLaunchDepthCm,
  worldZToLaunchDepthCm,
} from '../show/LaunchDepth';
import { DEFAULT_SCENARIO_ID, ScenarioId } from '../show/ScenarioCatalog';
import { SHOW_LIMITS } from '../show/ShowTypes';

export interface VisualGradeValues {
  brightnessPct: number;
  contrastPct: number;
  saturationPct: number;
}

export const DEFAULT_ROCKET_VISUAL_GRADE: Readonly<VisualGradeValues> = {
  brightnessPct: 35,
  contrastPct: 60,
  saturationPct: 40,
};

export const DEFAULT_FIREWORK_VISUAL_GRADE: Readonly<VisualGradeValues> = {
  brightnessPct: 120,
  contrastPct: 40,
  saturationPct: 120,
};

function visualGradeContrastPctToExp(pct: number): number {
  const clamped = Math.max(0, Math.min(200, pct));
  return clamped <= 50
    ? 0.4 + (clamped / 50) * 0.6
    : 1.0 + ((clamped - 50) / 50) * 1.2;
}

function visualGradePctToMul(pct: number): number {
  return Math.max(0, Math.min(200, pct)) / 50;
}

function createVisualGradeVector(grade: Readonly<VisualGradeValues>): THREE.Vector3 {
  return new THREE.Vector3(
    visualGradePctToMul(grade.brightnessPct),
    visualGradeContrastPctToExp(grade.contrastPct),
    visualGradePctToMul(grade.saturationPct)
  );
}

export const MAX_SPARKS = 55000;
export const MAX_SMOKE = 480;
export const MAX_FLASHES = 36;
export const MAX_STATELESS = 16000;
export const WATER_Y = -2.0;
export const SOFT_PARTICLE_SCALE = 0.35;

export interface SparkBuffers {
  pos: Float32Array;
  prevPos: Float32Array;
  colorHeat: Uint8Array; // M14: normalized RGBA = rgb + heat
  size: Float32Array;
  alpha: Float32Array;
  flicker: Float32Array;
  lifeCurve: Float32Array;
}

export interface SmokeBuffers {
  pos: Float32Array;
  size: Float32Array;
  alpha: Float32Array;
  rotation: Float32Array;
  seed: Float32Array;
  burn: Float32Array;
}

export interface FlashBuffers {
  pos: Float32Array;
  color: Float32Array;
  size: Float32Array;
  intensity: Float32Array;
}

export type StagePickResult =
  | { valid: true; nx: number; ny: number }
  | { valid: false; reason: 'behind-camera' | 'off-stage' };

export class SceneRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly composer: EffectComposer;

  private readonly stageRefCamera: THREE.PerspectiveCamera;
  private currentScenario: ScenarioId = DEFAULT_SCENARIO_ID;
  private lightStackGain = 0.75;
  private legacyWaterEnabled = false;
  private currentCameraPose: CameraPose = { ...DEFAULT_CAMERA_POSE };
  private readonly tmpVec3A = new THREE.Vector3();
  private readonly tmpVec3B = new THREE.Vector3();

  public readonly sparkBuffers: SparkBuffers;
  public readonly smokeBuffers: SmokeBuffers;
  public readonly flashBuffers: FlashBuffers;

  public readonly ribbons: RibbonRenderer;
  public gpuSparks: GpuSparkSystem | null = null;
  private gpuSparkPass: GpuSparkRenderPass | null = null;
  private readonly effectPass: EffectPass;
  private readonly forceCpu: boolean;

  private readonly sparkGeo: THREE.InstancedBufferGeometry;
  private readonly smokeGeo: THREE.InstancedBufferGeometry;
  private readonly flashGeo: THREE.InstancedBufferGeometry;
  private readonly statelessGeo: THREE.InstancedBufferGeometry;
  private readonly waterGeo: THREE.PlaneGeometry;

  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly smokeMat: THREE.ShaderMaterial;
  private readonly flashMat: THREE.ShaderMaterial;
  private readonly statelessMat: THREE.ShaderMaterial;
  private readonly waterMat: THREE.ShaderMaterial;
  private readonly waterMesh: THREE.Mesh;
  private readonly smokeMesh: THREE.Mesh;
  private readonly flashMesh: THREE.Mesh;
  private readonly sparkMesh: THREE.Mesh;
  private readonly statelessMesh: THREE.Mesh;
  private readonly planarReflection: PlanarReflectionPass;
  private readonly gpuPlanarOpts = {
    viewportW: 0,
    viewportH: 0,
    overrideWaterEnabled: true,
    overrideWaterY: WATER_Y,
    overrideSoftScale: SOFT_PARTICLE_SCALE,
    overrideDepthTest: false,
  };
  private nightBeachScenario: NightBeachScenario | null = null;

  private readonly sparkPosAttr: THREE.InstancedBufferAttribute;
  private readonly sparkPrevPosAttr: THREE.InstancedBufferAttribute;
  private readonly sparkColorHeatAttr: THREE.InstancedBufferAttribute;
  private readonly sparkSizeAttr: THREE.InstancedBufferAttribute;
  private readonly sparkAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly sparkFlickerAttr: THREE.InstancedBufferAttribute;
  private readonly sparkLifeCurveAttr: THREE.InstancedBufferAttribute;

  private readonly smokePosAttr: THREE.InstancedBufferAttribute;
  private readonly smokeSizeAttr: THREE.InstancedBufferAttribute;
  private readonly smokeAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly smokeRotAttr: THREE.InstancedBufferAttribute;
  private readonly smokeSeedAttr: THREE.InstancedBufferAttribute;
  private readonly smokeBurnAttr: THREE.InstancedBufferAttribute;

  private readonly flashPosAttr: THREE.InstancedBufferAttribute;
  private readonly flashColorAttr: THREE.InstancedBufferAttribute;
  private readonly flashSizeAttr: THREE.InstancedBufferAttribute;
  private readonly flashIntensityAttr: THREE.InstancedBufferAttribute;

  // M5 Stateless micro-spark ring buffers (17 floats = 68 B/spark)
  private readonly stSpawnPos = new Float32Array(MAX_STATELESS * 3);
  private readonly stInitVel = new Float32Array(MAX_STATELESS * 3);
  private readonly stTiming = new Float32Array(MAX_STATELESS * 2);
  private readonly stPhys = new Float32Array(MAX_STATELESS * 2);
  private readonly stVisual = new Float32Array(MAX_STATELESS * 4);
  private readonly stColor = new Float32Array(MAX_STATELESS * 3);
  private readonly stSpawnPosAttr: THREE.InstancedBufferAttribute;
  private readonly stInitVelAttr: THREE.InstancedBufferAttribute;
  private readonly stTimingAttr: THREE.InstancedBufferAttribute;
  private readonly stPhysAttr: THREE.InstancedBufferAttribute;
  private readonly stVisualAttr: THREE.InstancedBufferAttribute;
  private readonly stColorAttr: THREE.InstancedBufferAttribute;
  private statelessCursor = 0;
  private statelessDirtyStart = -1;
  private statelessDirtyCount = 0;
  private statelessHighWater = 0;
  private statelessMaxEndTime = 0;
  private lastElapsedTime = 0;

  private readonly smokeNoiseTex: THREE.DataTexture;
  private readonly gradientLutTex: THREE.DataTexture;

  private readonly lightPosUniform: THREE.Vector4[];
  private readonly lightColorUniform: THREE.Vector3[];
  private readonly unscaledLightColor: THREE.Vector3[];
  private readonly lightMetaUniform: THREE.Vector4[];
  private readonly lightCountUniform: { value: number } = { value: 0 };
  private readonly rocketColorAdjustUniform = {
    value: createVisualGradeVector(DEFAULT_ROCKET_VISUAL_GRADE),
  };
  private readonly fireworkColorAdjustUniform = {
    value: createVisualGradeVector(DEFAULT_FIREWORK_VISUAL_GRADE),
  };

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly targetPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly surfacePlane = new THREE.Plane(
    new THREE.Vector3(0, 1, 0),
    -WATER_Y
  );
  private readonly tmpVec3C = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, options?: { forceCpu?: boolean }) {
    this.forceCpu = options?.forceCpu ?? false;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      powerPreference: 'high-performance',
      antialias: false,
      stencil: false,
      depth: true,
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // Feature 022 convergence (T036 / FR-009): measure the canvas's OWN rect
    // (inside #stage-viewport) so the first builder-mode frame matches the
    // stage region before the ResizeObserver fires; window size is only a
    // fallback when the rect is degenerate.
    const initialRect = canvas.getBoundingClientRect();
    const initialW =
      initialRect.width > 0 ? initialRect.width : window.innerWidth;
    const initialH =
      initialRect.height > 0 ? initialRect.height : window.innerHeight;
    this.renderer.setSize(initialW, initialH, false);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);

    const aspect = initialW / Math.max(initialH, 1);
    // 75° vertical FOV and 24000 far plane to cover 10km curved coastal horizons & far offshore bursts
    this.camera = new THREE.PerspectiveCamera(75, aspect, 0.8, 24000);
    this.camera.rotation.order = 'YXZ';

    this.stageRefCamera = new THREE.PerspectiveCamera(75, aspect, 0.8, 24000);
    this.stageRefCamera.rotation.order = 'YXZ';
    this.stageRefCamera.position.set(
      DEFAULT_CAMERA_POSE.x,
      DEFAULT_CAMERA_POSE.y,
      DEFAULT_CAMERA_POSE.z
    );
    this.stageRefCamera.rotation.set(
      THREE.MathUtils.degToRad(DEFAULT_CAMERA_POSE.pitchDeg),
      THREE.MathUtils.degToRad(-DEFAULT_CAMERA_POSE.yawDeg),
      0,
      'YXZ'
    );
    this.stageRefCamera.updateMatrixWorld();

    this.applyCameraPose(DEFAULT_CAMERA_POSE);

    // HDR EffectComposer -> (optional GpuSparkRenderPass) -> Mipmap Bloom -> AgX
    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 0,
    });

    const renderPass = new RenderPass(this.scene, this.camera);
    const bloomEffect = new BloomEffect({
      blendFunction: BlendFunction.ADD,
      mipmapBlur: true,
      luminanceThreshold: 0.78,
      luminanceSmoothing: 0.24,
      intensity: 0.88,
      radius: 0.68,
      levels: 6,
    });
    const toneMappingEffect = new ToneMappingEffect({
      mode: ToneMappingMode.AGX,
    });

    this.effectPass = new EffectPass(this.camera, bloomEffect, toneMappingEffect);
    this.composer.addPass(renderPass);
    this.composer.addPass(this.effectPass);

    this.smokeNoiseTex = this.createSmokeNoiseTexture(256);
    this.gradientLutTex = buildThermalGradientLUT();

    this.lightPosUniform = Array.from(
      { length: MAX_DYNAMIC_LIGHTS },
      () => new THREE.Vector4(0, 0, 0, 0.01)
    );
    this.lightColorUniform = Array.from(
      { length: MAX_DYNAMIC_LIGHTS },
      () => new THREE.Vector3(0, 0, 0)
    );
    this.unscaledLightColor = Array.from(
      { length: MAX_DYNAMIC_LIGHTS },
      () => new THREE.Vector3(0, 0, 0)
    );
    this.lightMetaUniform = Array.from(
      { length: MAX_DYNAMIC_LIGHTS },
      () => new THREE.Vector4(0, 2.0, 0, 0)
    );

    const invFocal = 2.0 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const viewportH = initialH * this.renderer.getPixelRatio();

    this.planarReflection = new PlanarReflectionPass(
      initialW * this.renderer.getPixelRatio(),
      viewportH
    );

    // ------------------------------------------------------------------
    // Layer -1: Optional Night Water Plane (M10, default OFF)
    // ------------------------------------------------------------------
    this.waterGeo = new THREE.PlaneGeometry(360, 260, 1, 1);
    this.waterGeo.rotateX(-Math.PI * 0.5);
    this.waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX_SHADER,
      fragmentShader: WATER_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uReflectionIntensity: { value: 0.34 },
        uRippleFreq: { value: 0.45 },
        uRippleAmp: { value: 0.012 },
        uLightPos: { value: this.lightPosUniform },
        uLightColor: { value: this.lightColorUniform },
        uLightMeta: { value: this.lightMetaUniform },
        uLightCount: this.lightCountUniform,
        uReflSharpTex: this.planarReflection.uniforms.uReflSharpTex,
        uReflBlurTex: this.planarReflection.uniforms.uReflBlurTex,
        uReflViewProj: this.planarReflection.uniforms.uReflViewProj,
        uReflUvScale: this.planarReflection.uniforms.uReflUvScale,
        uHasReflTex: this.planarReflection.uniforms.uHasReflTex,
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.waterMesh = new THREE.Mesh(this.waterGeo, this.waterMat);
    this.waterMesh.position.set(0, WATER_Y, -35);
    this.waterMesh.renderOrder = -1;
    this.waterMesh.visible = false;
    this.waterMesh.frustumCulled = false;
    this.scene.add(this.waterMesh);

    // ------------------------------------------------------------------
    // Layer 0: Flash-Illuminated Smoke Plumes (M2)
    // ------------------------------------------------------------------
    this.smokeBuffers = {
      pos: new Float32Array(MAX_SMOKE * 3),
      size: new Float32Array(MAX_SMOKE),
      alpha: new Float32Array(MAX_SMOKE),
      rotation: new Float32Array(MAX_SMOKE),
      seed: new Float32Array(MAX_SMOKE),
      burn: new Float32Array(MAX_SMOKE),
    };

    this.smokeGeo = this.createCenteredQuadGeometry();
    this.smokeGeo.instanceCount = 0;

    this.smokePosAttr = this.makeDynamicAttr(this.smokeBuffers.pos, 3);
    this.smokeSizeAttr = this.makeDynamicAttr(this.smokeBuffers.size, 1);
    this.smokeAlphaAttr = this.makeDynamicAttr(this.smokeBuffers.alpha, 1);
    this.smokeRotAttr = this.makeDynamicAttr(this.smokeBuffers.rotation, 1);
    this.smokeSeedAttr = this.makeDynamicAttr(this.smokeBuffers.seed, 1);
    this.smokeBurnAttr = this.makeDynamicAttr(this.smokeBuffers.burn, 1);

    this.smokeGeo.setAttribute('aPos', this.smokePosAttr);
    this.smokeGeo.setAttribute('aSize', this.smokeSizeAttr);
    this.smokeGeo.setAttribute('aAlpha', this.smokeAlphaAttr);
    this.smokeGeo.setAttribute('aRotation', this.smokeRotAttr);
    this.smokeGeo.setAttribute('aSeed', this.smokeSeedAttr);
    this.smokeGeo.setAttribute('aBurn', this.smokeBurnAttr);

    this.smokeMat = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERTEX_SHADER,
      fragmentShader: SMOKE_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uSmokeNoiseTex: { value: this.smokeNoiseTex },
        uWaterEnabled: { value: 0 },
        uWaterY: { value: WATER_Y },
        uSoftScale: { value: SOFT_PARTICLE_SCALE },
        uLightPos: { value: this.lightPosUniform },
        uLightColor: { value: this.lightColorUniform },
        uLightMeta: { value: this.lightMetaUniform },
        uLightCount: this.lightCountUniform,
      },
      transparent: true,
      premultipliedAlpha: false,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });

    this.smokeMesh = new THREE.Mesh(this.smokeGeo, this.smokeMat);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.renderOrder = 0;
    this.scene.add(this.smokeMesh);

    // ------------------------------------------------------------------
    // Layer 1: Detonation Core Flashes & Sky Veils
    // ------------------------------------------------------------------
    this.flashBuffers = {
      pos: new Float32Array(MAX_FLASHES * 3),
      color: new Float32Array(MAX_FLASHES * 3),
      size: new Float32Array(MAX_FLASHES),
      intensity: new Float32Array(MAX_FLASHES),
    };

    this.flashGeo = this.createCenteredQuadGeometry();
    this.flashGeo.instanceCount = 0;

    this.flashPosAttr = this.makeDynamicAttr(this.flashBuffers.pos, 3);
    this.flashColorAttr = this.makeDynamicAttr(this.flashBuffers.color, 3);
    this.flashSizeAttr = this.makeDynamicAttr(this.flashBuffers.size, 1);
    this.flashIntensityAttr = this.makeDynamicAttr(this.flashBuffers.intensity, 1);

    this.flashGeo.setAttribute('aPos', this.flashPosAttr);
    this.flashGeo.setAttribute('aColor', this.flashColorAttr);
    this.flashGeo.setAttribute('aSize', this.flashSizeAttr);
    this.flashGeo.setAttribute('aIntensity', this.flashIntensityAttr);

    this.flashMat = new THREE.ShaderMaterial({
      vertexShader: FLASH_VERTEX_SHADER,
      fragmentShader: FLASH_FRAGMENT_SHADER,
      uniforms: {
        uWaterEnabled: { value: 0 },
        uWaterY: { value: WATER_Y },
        uSoftScale: { value: SOFT_PARTICLE_SCALE },
        uFireworkColorAdjust: this.fireworkColorAdjustUniform,
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this.flashMesh = new THREE.Mesh(this.flashGeo, this.flashMat);
    this.flashMesh.frustumCulled = false;
    this.flashMesh.renderOrder = 1;
    this.scene.add(this.flashMesh);

    // ------------------------------------------------------------------
    // Layer 2: Continuous Camera-Oriented Ribbon Trails (M4)
    // ------------------------------------------------------------------
    this.ribbons = new RibbonRenderer(this.gradientLutTex, invFocal, viewportH);
    this.ribbons.setFireworkColorAdjust(this.fireworkColorAdjustUniform.value);
    this.scene.add(this.ribbons.mesh);

    // ------------------------------------------------------------------
    // Layer 3A: Velocity-Stretched Glowing Sparks (M1 + M14 Uint8)
    // ------------------------------------------------------------------
    this.sparkBuffers = {
      pos: new Float32Array(MAX_SPARKS * 3),
      prevPos: new Float32Array(MAX_SPARKS * 3),
      colorHeat: new Uint8Array(MAX_SPARKS * 4),
      size: new Float32Array(MAX_SPARKS),
      alpha: new Float32Array(MAX_SPARKS),
      flicker: new Float32Array(MAX_SPARKS * 4),
      lifeCurve: new Float32Array(MAX_SPARKS * 2),
    };

    this.sparkGeo = this.createStreakQuadGeometry();
    this.sparkGeo.instanceCount = 0;

    this.sparkPosAttr = this.makeDynamicAttr(this.sparkBuffers.pos, 3);
    this.sparkPrevPosAttr = this.makeDynamicAttr(this.sparkBuffers.prevPos, 3);
    this.sparkColorHeatAttr = new THREE.InstancedBufferAttribute(
      this.sparkBuffers.colorHeat,
      4,
      true // normalized = true (M14)
    );
    this.sparkColorHeatAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkSizeAttr = this.makeDynamicAttr(this.sparkBuffers.size, 1);
    this.sparkAlphaAttr = this.makeDynamicAttr(this.sparkBuffers.alpha, 1);
    this.sparkFlickerAttr = this.makeDynamicAttr(this.sparkBuffers.flicker, 4);
    this.sparkLifeCurveAttr = this.makeDynamicAttr(this.sparkBuffers.lifeCurve, 2);

    this.sparkGeo.setAttribute('aPos', this.sparkPosAttr);
    this.sparkGeo.setAttribute('aPrevPos', this.sparkPrevPosAttr);
    this.sparkGeo.setAttribute('aColorHeat', this.sparkColorHeatAttr);
    this.sparkGeo.setAttribute('aSize', this.sparkSizeAttr);
    this.sparkGeo.setAttribute('aAlpha', this.sparkAlphaAttr);
    this.sparkGeo.setAttribute('aFlicker', this.sparkFlickerAttr);
    this.sparkGeo.setAttribute('aLifeCurve', this.sparkLifeCurveAttr);

    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERTEX_SHADER,
      fragmentShader: SPARK_FRAGMENT_SHADER,
      uniforms: {
        uInvFocal: { value: invFocal },
        uViewportHeight: { value: viewportH },
        uTime: { value: 0 },
        uGradientLUT: { value: this.gradientLutTex },
        uWaterEnabled: { value: 0 },
        uWaterY: { value: WATER_Y },
        uSoftScale: { value: SOFT_PARTICLE_SCALE },
        uRocketColorAdjust: this.rocketColorAdjustUniform,
        uFireworkColorAdjust: this.fireworkColorAdjustUniform,
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this.sparkMesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 3;
    this.scene.add(this.sparkMesh);

    // ------------------------------------------------------------------
    // Layer 3B: Stateless Analytical Micro-Sparks (M5)
    // ------------------------------------------------------------------
    this.statelessGeo = this.createStreakQuadGeometry();
    this.statelessGeo.instanceCount = 0;

    this.stSpawnPosAttr = this.makeDynamicAttr(this.stSpawnPos, 3);
    this.stInitVelAttr = this.makeDynamicAttr(this.stInitVel, 3);
    this.stTimingAttr = this.makeDynamicAttr(this.stTiming, 2);
    this.stPhysAttr = this.makeDynamicAttr(this.stPhys, 2);
    this.stVisualAttr = this.makeDynamicAttr(this.stVisual, 4);
    this.stColorAttr = this.makeDynamicAttr(this.stColor, 3);

    this.statelessGeo.setAttribute('aSpawnPos', this.stSpawnPosAttr);
    this.statelessGeo.setAttribute('aInitVel', this.stInitVelAttr);
    this.statelessGeo.setAttribute('aTiming', this.stTimingAttr);
    this.statelessGeo.setAttribute('aPhys', this.stPhysAttr);
    this.statelessGeo.setAttribute('aVisual', this.stVisualAttr);
    this.statelessGeo.setAttribute('aColor', this.stColorAttr);

    this.statelessMat = new THREE.ShaderMaterial({
      vertexShader: STATELESS_SPARK_VS,
      fragmentShader: SPARK_FRAGMENT_SHADER,
      uniforms: {
        uInvFocal: { value: invFocal },
        uViewportHeight: { value: viewportH },
        uTime: { value: 0 },
        uGradientLUT: { value: this.gradientLutTex },
        uWaterEnabled: { value: 0 },
        uWaterY: { value: WATER_Y },
        uSoftScale: { value: SOFT_PARTICLE_SCALE },
        uRocketColorAdjust: this.rocketColorAdjustUniform,
        uFireworkColorAdjust: this.fireworkColorAdjustUniform,
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this.statelessMesh = new THREE.Mesh(this.statelessGeo, this.statelessMat);
    this.statelessMesh.frustumCulled = false;
    this.statelessMesh.renderOrder = 3;
    this.scene.add(this.statelessMesh);
  }

  public initGpuSparks(curlField: CurlField3D): GpuSparkSystem | null {
    if (this.forceCpu || this.gpuSparks) return this.gpuSparks;
    const sys = GpuSparkSystem.create(this.renderer, curlField, this.gradientLutTex);
    if (!sys) return null;

    this.gpuSparks = sys;
    const isNightBeach = this.currentScenario === 'night-beach';
    this.gpuSparks.setWaterEnabled(
      !isNightBeach && this.legacyWaterEnabled,
      WATER_Y,
      SOFT_PARTICLE_SCALE
    );
    this.gpuSparks.setDepthTestEnabled(isNightBeach);
    this.gpuSparks.setColorAdjust(
      this.rocketColorAdjustUniform.value,
      this.fireworkColorAdjustUniform.value
    );
    this.gpuSparkPass = new GpuSparkRenderPass(sys, this.camera);
    // Insert between RenderPass (index 0) and EffectPass (index 1)
    this.composer.addPass(this.gpuSparkPass, 1);
    return sys;
  }

  public isSurfaceWaterActive(): boolean {
    return this.currentScenario === 'night-beach' || this.legacyWaterEnabled;
  }

  public isWaterEnabled(): boolean {
    return this.isSurfaceWaterActive();
  }

  public isLegacyWaterEnabled(): boolean {
    return this.legacyWaterEnabled;
  }

  public getScenario(): ScenarioId {
    return this.currentScenario;
  }

  public setScenario(scenario: ScenarioId): void {
    if (this.currentScenario === scenario) return;
    this.currentScenario = scenario;
    if (scenario === 'night-beach') {
      if (!this.nightBeachScenario) {
        this.nightBeachScenario = new NightBeachScenario(
          this.lightPosUniform,
          this.lightColorUniform,
          this.lightMetaUniform,
          this.lightCountUniform,
          this.planarReflection.uniforms
        );
        this.scene.add(this.nightBeachScenario.getObject3D());
      }
      this.nightBeachScenario.setVisible(true);
      // Enforce coastal floor clearance on active camera immediately
      this.applyCameraPose(this.currentCameraPose);
    } else {
      this.nightBeachScenario?.setVisible(false);
    }
    this.syncWaterVisibility();
  }

  public getAdaptiveLightingTier(): AdaptiveLightingTier {
    return this.planarReflection.tier;
  }

  public setLightStackGain(gain: number): void {
    const clamped = Number.isFinite(gain) ? Math.max(0, Math.min(1, gain)) : 0.75;
    this.lightStackGain = clamped;
    const count = this.lightCountUniform.value;
    for (let i = 0; i < count; i++) {
      const base = this.unscaledLightColor[i];
      this.lightColorUniform[i].set(
        base.x * clamped,
        base.y * clamped,
        base.z * clamped
      );
    }
  }

  public getLightStackGain(): number {
    return this.lightStackGain;
  }

  public updateScenario(dt: number, emaDtMs?: number): void {
    const tier = this.planarReflection.updateAdaptiveTier(dt, emaDtMs);
    if (this.currentScenario === 'night-beach') {
      this.nightBeachScenario?.setCloudSteps(
        this.planarReflection.adaptive.getConfig().cloudSteps
      );
      this.nightBeachScenario?.update(dt);
    }
    void tier;
  }

  public applyCameraPose(pose: CameraPose): void {
    const safe = clampCameraPose(pose, this.currentScenario);
    this.currentCameraPose = safe;
    this.camera.position.set(safe.x, safe.y, safe.z);
    this.camera.rotation.set(
      THREE.MathUtils.degToRad(safe.pitchDeg),
      -THREE.MathUtils.degToRad(safe.yawDeg),
      0,
      'YXZ'
    );
    this.camera.updateMatrixWorld();
  }

  public getCameraPose(): CameraPose {
    return { ...this.currentCameraPose };
  }

  public setWaterEnabled(enabled: boolean): void {
    this.legacyWaterEnabled = enabled;
    this.syncWaterVisibility();
  }

  public setVisualColorAdjust(
    rocket: VisualGradeValues,
    firework: VisualGradeValues
  ): void {
    this.rocketColorAdjustUniform.value.set(
      visualGradePctToMul(rocket.brightnessPct),
      visualGradeContrastPctToExp(rocket.contrastPct),
      visualGradePctToMul(rocket.saturationPct)
    );
    this.fireworkColorAdjustUniform.value.set(
      visualGradePctToMul(firework.brightnessPct),
      visualGradeContrastPctToExp(firework.contrastPct),
      visualGradePctToMul(firework.saturationPct)
    );
    this.ribbons.setFireworkColorAdjust(this.fireworkColorAdjustUniform.value);
    this.gpuSparks?.setColorAdjust(
      this.rocketColorAdjustUniform.value,
      this.fireworkColorAdjustUniform.value
    );
  }

  public resetVisualColorAdjust(): void {
    this.setVisualColorAdjust(
      DEFAULT_ROCKET_VISUAL_GRADE,
      DEFAULT_FIREWORK_VISUAL_GRADE
    );
  }

  private syncWaterVisibility(): void {
    const isNightBeach = this.currentScenario === 'night-beach';
    this.waterMesh.visible = !isNightBeach && this.legacyWaterEnabled;

    // On Fundo Preto with optional water plane: flat uWaterY shader clip (depthTest OFF).
    // On Praia à Noite: the 3D curved ocean mesh writes the depth buffer, so enabling
    // hardware depthTest (with depthWrite OFF) pixel-perfectly occludes rockets, trails,
    // flashes & smoke behind breaking waves, dunes, and Earth's ocean horizon curvature!
    const useFlatWaterClip = !isNightBeach && this.legacyWaterEnabled;
    const v = useFlatWaterClip ? 1.0 : 0.0;
    this.smokeMat.uniforms.uWaterEnabled.value = v;
    this.flashMat.uniforms.uWaterEnabled.value = v;
    this.sparkMat.uniforms.uWaterEnabled.value = v;
    this.statelessMat.uniforms.uWaterEnabled.value = v;
    this.ribbons.setWaterEnabled(useFlatWaterClip, WATER_Y, SOFT_PARTICLE_SCALE);
    this.gpuSparks?.setWaterEnabled(useFlatWaterClip, WATER_Y, SOFT_PARTICLE_SCALE);

    this.smokeMat.depthTest = isNightBeach;
    this.flashMat.depthTest = isNightBeach;
    this.sparkMat.depthTest = isNightBeach;
    this.statelessMat.depthTest = isNightBeach;
    this.ribbons.setDepthTestEnabled(isNightBeach);
    this.gpuSparks?.setDepthTestEnabled(isNightBeach);
  }

  public spawnStateless(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    maxLife: number, dragK: number, gravScale: number,
    size: number, brightness: number, streakTime: number,
    curveId: number, r: number, g: number, b: number
  ): void {
    const idx = this.statelessCursor;
    this.statelessCursor = (idx + 1) % MAX_STATELESS;
    const i2 = idx * 2;
    const i3 = idx * 3;
    const i4 = idx * 4;

    this.stSpawnPos[i3] = x; this.stSpawnPos[i3 + 1] = y; this.stSpawnPos[i3 + 2] = z;
    this.stInitVel[i3] = vx; this.stInitVel[i3 + 1] = vy; this.stInitVel[i3 + 2] = vz;
    this.stTiming[i2] = this.lastElapsedTime; this.stTiming[i2 + 1] = maxLife;
    this.stPhys[i2] = dragK; this.stPhys[i2 + 1] = gravScale;
    this.stVisual[i4] = size; this.stVisual[i4 + 1] = brightness;
    this.stVisual[i4 + 2] = streakTime; this.stVisual[i4 + 3] = (curveId + 0.5) / 8.0;
    this.stColor[i3] = r; this.stColor[i3 + 1] = g; this.stColor[i3 + 2] = b;

    if (this.statelessDirtyCount === 0) {
      this.statelessDirtyStart = idx;
      this.statelessDirtyCount = 1;
    } else if (idx === (this.statelessDirtyStart + this.statelessDirtyCount) % MAX_STATELESS) {
      this.statelessDirtyCount = Math.min(MAX_STATELESS, this.statelessDirtyCount + 1);
    } else {
      // Non-contiguous wrap: flush full buffer safely
      this.statelessDirtyStart = 0;
      this.statelessDirtyCount = MAX_STATELESS;
    }
    if (this.statelessHighWater < MAX_STATELESS) {
      this.statelessHighWater = Math.max(this.statelessHighWater, idx + 1);
    }
    const endTime = this.lastElapsedTime + maxLife;
    if (endTime > this.statelessMaxEndTime) {
      this.statelessMaxEndTime = endTime;
    }
  }

  public setElapsedTime(elapsedTime: number): void {
    this.lastElapsedTime = elapsedTime;
  }

  public getStatelessHighWater(): number {
    return this.statelessHighWater;
  }

  private flushStatelessUploads(): void {
    const count = this.statelessDirtyCount;
    if (count === 0) return;

    this.statelessGeo.instanceCount = this.statelessHighWater;
    const uploadAttr = (attr: THREE.InstancedBufferAttribute, itemSize: number) => {
      attr.clearUpdateRanges();
      const first = Math.min(count, MAX_STATELESS - this.statelessDirtyStart);
      attr.addUpdateRange(this.statelessDirtyStart * itemSize, first * itemSize);
      const rem = count - first;
      if (rem > 0) attr.addUpdateRange(0, rem * itemSize);
      attr.needsUpdate = true;
    };

    uploadAttr(this.stSpawnPosAttr, 3);
    uploadAttr(this.stInitVelAttr, 3);
    uploadAttr(this.stTimingAttr, 2);
    uploadAttr(this.stPhysAttr, 2);
    uploadAttr(this.stVisualAttr, 4);
    uploadAttr(this.stColorAttr, 3);

    this.statelessDirtyCount = 0;
    this.statelessDirtyStart = -1;
  }

  private createSmokeNoiseTexture(size = 256): THREE.DataTexture {
    const data = new Uint8Array(size * size * 4);
    const hash2 = (ix: number, iy: number, period: number): number => {
      const x = ((ix % period) + period) % period;
      const y = ((iy % period) + period) % period;
      const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
      return n - Math.floor(n);
    };
    const vNoise = (x: number, y: number, period: number): number => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const a = hash2(ix, iy, period);
      const b = hash2(ix + 1, iy, period);
      const c = hash2(ix, iy + 1, period);
      const d = hash2(ix + 1, iy + 1, period);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };
    const fbmPeriodic = (u: number, v: number, baseFreq: number): number => {
      let sum = 0;
      let amp = 0.5;
      let freq = baseFreq;
      for (let o = 0; o < 4; o++) {
        sum += amp * vNoise(u * freq, v * freq, freq);
        freq *= 2;
        amp *= 0.5;
      }
      return sum;
    };

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const n1 = fbmPeriodic(u, v, 4);
        const n2 = fbmPeriodic(u + n1 * 0.15, v - n1 * 0.12, 8);
        const n3 = fbmPeriodic(u, v, 16);
        const idx = (y * size + x) * 4;
        data[idx] = Math.round(n1 * 255);
        data[idx + 1] = Math.round(n2 * 255);
        data[idx + 2] = Math.round(n3 * 255);
        data[idx + 3] = 255;
      }
    }

    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  private createCenteredQuadGeometry(): THREE.InstancedBufferGeometry {
    const geo = new THREE.InstancedBufferGeometry();
    const positions = new Float32Array([
      -1, -1, 0,
       1, -1, 0,
       1,  1, 0,
      -1,  1, 0,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    return geo;
  }

  private createStreakQuadGeometry(): THREE.InstancedBufferGeometry {
    const geo = new THREE.InstancedBufferGeometry();
    const positions = new Float32Array([
      -1, 0, 0,
       1, 0, 0,
       1, 1, 0,
      -1, 1, 0,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    return geo;
  }

  private makeDynamicAttr(
    array: Float32Array,
    itemSize: number
  ): THREE.InstancedBufferAttribute {
    const attr = new THREE.InstancedBufferAttribute(array, itemSize);
    attr.setUsage(THREE.DynamicDrawUsage);
    return attr;
  }

  public setDynamicLight(
    index: number,
    x: number,
    y: number,
    z: number,
    falloff: number,
    r: number,
    g: number,
    b: number,
    cloudGain?: number,
    areaRadius?: number,
    hazeGain?: number
  ): void {
    if (index < 0 || index >= MAX_DYNAMIC_LIGHTS) return;
    const gGain = this.lightStackGain;
    this.lightPosUniform[index].set(x, y, z, falloff);
    this.unscaledLightColor[index].set(r, g, b);
    this.lightColorUniform[index].set(r * gGain, g * gGain, b * gGain);
    const resolvedCloudGain =
      cloudGain !== undefined ? cloudGain : falloff > 0.028 ? 0.0 : 1.0;
    const resolvedAreaRadius = areaRadius !== undefined ? areaRadius : 2.0;
    const resolvedHazeGain =
      hazeGain !== undefined ? hazeGain : falloff > 0.028 ? 0.0 : 0.85;
    this.lightMetaUniform[index].set(
      resolvedCloudGain,
      resolvedAreaRadius,
      resolvedHazeGain,
      0
    );
    if (index + 1 > this.lightCountUniform.value) {
      this.lightCountUniform.value = index + 1;
    }
  }

  public clearDynamicLightsFrom(startIndex: number): void {
    const clamped =
      startIndex < 0
        ? 0
        : startIndex > MAX_DYNAMIC_LIGHTS
          ? MAX_DYNAMIC_LIGHTS
          : startIndex;
    for (let i = clamped; i < MAX_DYNAMIC_LIGHTS; i++) {
      this.lightColorUniform[i].set(0, 0, 0);
      this.lightMetaUniform[i].set(0, 2.0, 0, 0);
    }
    this.lightCountUniform.value = clamped;
  }

  public resetAllDynamicLights(): void {
    this.clearDynamicLightsFrom(0);
  }

  public resetStateless(): void {
    this.statelessHighWater = 0;
    this.statelessCursor = 0;
    this.statelessDirtyCount = 0;
    this.statelessDirtyStart = -1;
    this.statelessMaxEndTime = 0;
    this.statelessGeo.instanceCount = 0;
  }

  public commitBuffers(
    sparkCount: number,
    smokeCount: number,
    flashCount: number,
    elapsedTime: number
  ): void {
    this.lastElapsedTime = elapsedTime;

    this.sparkGeo.instanceCount = sparkCount;
    if (sparkCount > 0) {
      this.sparkPosAttr.clearUpdateRanges();
      this.sparkPosAttr.addUpdateRange(0, sparkCount * 3);
      this.sparkPosAttr.needsUpdate = true;

      this.sparkPrevPosAttr.clearUpdateRanges();
      this.sparkPrevPosAttr.addUpdateRange(0, sparkCount * 3);
      this.sparkPrevPosAttr.needsUpdate = true;

      this.sparkColorHeatAttr.clearUpdateRanges();
      this.sparkColorHeatAttr.addUpdateRange(0, sparkCount * 4);
      this.sparkColorHeatAttr.needsUpdate = true;

      this.sparkSizeAttr.clearUpdateRanges();
      this.sparkSizeAttr.addUpdateRange(0, sparkCount);
      this.sparkSizeAttr.needsUpdate = true;

      this.sparkAlphaAttr.clearUpdateRanges();
      this.sparkAlphaAttr.addUpdateRange(0, sparkCount);
      this.sparkAlphaAttr.needsUpdate = true;

      this.sparkFlickerAttr.clearUpdateRanges();
      this.sparkFlickerAttr.addUpdateRange(0, sparkCount * 4);
      this.sparkFlickerAttr.needsUpdate = true;

      this.sparkLifeCurveAttr.clearUpdateRanges();
      this.sparkLifeCurveAttr.addUpdateRange(0, sparkCount * 2);
      this.sparkLifeCurveAttr.needsUpdate = true;
    }

    this.smokeGeo.instanceCount = smokeCount;
    if (smokeCount > 0) {
      this.smokePosAttr.clearUpdateRanges();
      this.smokePosAttr.addUpdateRange(0, smokeCount * 3);
      this.smokePosAttr.needsUpdate = true;

      this.smokeSizeAttr.clearUpdateRanges();
      this.smokeSizeAttr.addUpdateRange(0, smokeCount);
      this.smokeSizeAttr.needsUpdate = true;

      this.smokeAlphaAttr.clearUpdateRanges();
      this.smokeAlphaAttr.addUpdateRange(0, smokeCount);
      this.smokeAlphaAttr.needsUpdate = true;

      this.smokeRotAttr.clearUpdateRanges();
      this.smokeRotAttr.addUpdateRange(0, smokeCount);
      this.smokeRotAttr.needsUpdate = true;

      this.smokeSeedAttr.clearUpdateRanges();
      this.smokeSeedAttr.addUpdateRange(0, smokeCount);
      this.smokeSeedAttr.needsUpdate = true;

      this.smokeBurnAttr.clearUpdateRanges();
      this.smokeBurnAttr.addUpdateRange(0, smokeCount);
      this.smokeBurnAttr.needsUpdate = true;
    }

    this.flashGeo.instanceCount = flashCount;
    if (flashCount > 0) {
      this.flashPosAttr.clearUpdateRanges();
      this.flashPosAttr.addUpdateRange(0, flashCount * 3);
      this.flashPosAttr.needsUpdate = true;

      this.flashColorAttr.clearUpdateRanges();
      this.flashColorAttr.addUpdateRange(0, flashCount * 3);
      this.flashColorAttr.needsUpdate = true;

      this.flashSizeAttr.clearUpdateRanges();
      this.flashSizeAttr.addUpdateRange(0, flashCount);
      this.flashSizeAttr.needsUpdate = true;

      this.flashIntensityAttr.clearUpdateRanges();
      this.flashIntensityAttr.addUpdateRange(0, flashCount);
      this.flashIntensityAttr.needsUpdate = true;
    }

    this.ribbons.writeGpuBuffers();
    if (this.statelessHighWater > 0 && elapsedTime > this.statelessMaxEndTime) {
      this.statelessHighWater = 0;
      this.statelessCursor = 0;
      this.statelessDirtyCount = 0;
      this.statelessDirtyStart = -1;
      this.statelessGeo.instanceCount = 0;
    } else {
      this.flushStatelessUploads();
    }

    this.sparkMat.uniforms.uTime.value = elapsedTime;
    this.statelessMat.uniforms.uTime.value = elapsedTime;
    this.smokeMat.uniforms.uTime.value = elapsedTime;
    this.waterMat.uniforms.uTime.value = elapsedTime;
  }

  private readonly renderPlanarEmissives = (
    mirrorCamera: THREE.PerspectiveCamera,
    sharpTarget: THREE.WebGLRenderTarget,
    activeW: number,
    activeH: number
  ): void => {
    const prevBg = this.scene.background;
    const prevBeachVis = this.nightBeachScenario?.getObject3D().visible ?? false;
    const prevWaterVis = this.waterMesh.visible;
    const prevSmokeVis = this.smokeMesh.visible;

    const prevFlashWater = this.flashMat.uniforms.uWaterEnabled.value as number;
    const prevSparkWater = this.sparkMat.uniforms.uWaterEnabled.value as number;
    const prevStatelessWater = this.statelessMat.uniforms.uWaterEnabled.value as number;
    const prevRibbonWater = this.ribbons.isWaterEnabled();

    const prevFlashDepth = this.flashMat.depthTest;
    const prevSparkDepth = this.sparkMat.depthTest;
    const prevStatelessDepth = this.statelessMat.depthTest;
    const prevRibbonDepth = this.ribbons.isDepthTestEnabled();

    const prevSparkInvFocal = this.sparkMat.uniforms.uInvFocal.value as number;
    const prevSparkViewportH = this.sparkMat.uniforms.uViewportHeight.value as number;
    const mirrorInvFocal =
      2.0 * Math.tan(THREE.MathUtils.degToRad(mirrorCamera.fov * 0.5));

    try {
      this.scene.background = null;
      if (this.nightBeachScenario) {
        this.nightBeachScenario.getObject3D().visible = false;
      }
      this.waterMesh.visible = false;
      this.smokeMesh.visible = false;

      // Clip submerged particles at WATER_Y and disable depthTest (sharpTarget has no depth buffer)
      this.flashMat.uniforms.uWaterEnabled.value = 1.0;
      this.sparkMat.uniforms.uWaterEnabled.value = 1.0;
      this.statelessMat.uniforms.uWaterEnabled.value = 1.0;
      this.ribbons.setWaterEnabled(true, WATER_Y, SOFT_PARTICLE_SCALE);

      this.flashMat.depthTest = false;
      this.sparkMat.depthTest = false;
      this.statelessMat.depthTest = false;
      this.ribbons.setDepthTestEnabled(false);

      // Keep crisp anti-aliased sub-pixel radius calibrated to mirrorCamera + active sub-viewport
      this.sparkMat.uniforms.uInvFocal.value = mirrorInvFocal;
      this.sparkMat.uniforms.uViewportHeight.value = activeH;
      this.statelessMat.uniforms.uInvFocal.value = mirrorInvFocal;
      this.statelessMat.uniforms.uViewportHeight.value = activeH;
      this.ribbons.setInvFocal(mirrorInvFocal);
      this.ribbons.setViewportHeight(activeH);

      // Keep emissive layers active (flashMesh, ribbons.mesh, sparkMesh, statelessMesh)
      this.flashMesh.visible = true;
      this.sparkMesh.visible = true;
      this.statelessMesh.visible = true;

      this.renderer.render(this.scene, mirrorCamera);

      if (this.gpuSparks && !this.gpuSparks.isIdle(this.lastElapsedTime)) {
        this.gpuPlanarOpts.viewportW = activeW;
        this.gpuPlanarOpts.viewportH = activeH;
        this.gpuSparks.renderToTarget(
          this.renderer,
          mirrorCamera,
          sharpTarget,
          this.gpuPlanarOpts
        );
      }
    } finally {
      this.scene.background = prevBg;
      if (this.nightBeachScenario) {
        this.nightBeachScenario.getObject3D().visible = prevBeachVis;
      }
      this.waterMesh.visible = prevWaterVis;
      this.smokeMesh.visible = prevSmokeVis;

      this.flashMat.uniforms.uWaterEnabled.value = prevFlashWater;
      this.sparkMat.uniforms.uWaterEnabled.value = prevSparkWater;
      this.statelessMat.uniforms.uWaterEnabled.value = prevStatelessWater;
      this.ribbons.setWaterEnabled(prevRibbonWater, WATER_Y, SOFT_PARTICLE_SCALE);

      this.flashMat.depthTest = prevFlashDepth;
      this.sparkMat.depthTest = prevSparkDepth;
      this.statelessMat.depthTest = prevStatelessDepth;
      this.ribbons.setDepthTestEnabled(prevRibbonDepth);

      this.sparkMat.uniforms.uInvFocal.value = prevSparkInvFocal;
      this.sparkMat.uniforms.uViewportHeight.value = prevSparkViewportH;
      this.statelessMat.uniforms.uInvFocal.value = prevSparkInvFocal;
      this.statelessMat.uniforms.uViewportHeight.value = prevSparkViewportH;
      this.ribbons.setInvFocal(prevSparkInvFocal);
      this.ribbons.setViewportHeight(prevSparkViewportH);
    }
  };

  public render(): void {
    // Feature 018: project dynamic lights onto the cloud deck ONCE per frame
    // (night-beach only; zero cost while "Fundo Preto" is active). Runs even
    // with the simulation paused so free 3D camera rotation stays coherent.
    if (this.currentScenario === 'night-beach' && this.nightBeachScenario) {
      this.nightBeachScenario.syncCloudLights(this.camera.position);
    }

    const hasEmissives =
      this.sparkGeo.instanceCount > 0 ||
      this.flashGeo.instanceCount > 0 ||
      this.statelessGeo.instanceCount > 0 ||
      this.ribbons.activeCount > 0 ||
      (this.gpuSparks !== null && !this.gpuSparks.isIdle(this.lastElapsedTime));

    if (this.isSurfaceWaterActive() && hasEmissives) {
      this.planarReflection.render(
        this.renderer,
        this.camera,
        WATER_Y,
        this.renderPlanarEmissives
      );
    } else {
      this.planarReflection.markIdle();
    }

    this.composer.render();
  }

  public resize(width: number, height: number): void {
    const safeH = Math.max(height, 1);
    const pr = Math.min(window.devicePixelRatio, 2);
    const vh = safeH * pr;
    const aspect = width / safeH;
    this.renderer.setPixelRatio(pr);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.stageRefCamera.aspect = aspect;
    this.stageRefCamera.updateProjectionMatrix();
    this.stageRefCamera.updateMatrixWorld();
    this.composer.setSize(width, safeH);
    this.planarReflection.resize(width * pr, vh);
    this.sparkMat.uniforms.uViewportHeight.value = vh;
    this.statelessMat.uniforms.uViewportHeight.value = vh;
    this.ribbons.setViewportHeight(vh);
  }

  /** Fixed canonical stage mapping (independent of active 3D viewing camera) */
  public normalizedStageToWorld(
    nx: number,
    ny: number,
    planeZ = 0
  ): THREE.Vector3 {
    this.ndc.x = nx * 2 - 1;
    this.ndc.y = -(ny * 2 - 1);

    this.raycaster.setFromCamera(this.ndc, this.stageRefCamera);
    this.targetPlane.constant = -planeZ;

    const hit = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.targetPlane, hit);
    return hit;
  }

  public getStageBottomWorldY(planeZ = 0): number {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const h = rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1);
    const bottomNy = 1.0 + 24 / h;
    return this.normalizedStageToWorld(0.5, bottomNy, planeZ).y;
  }

  /**
   * Projects a normalized horizontal stage position nx in [0, 1] onto the real 3D scenario
   * surface at z = planeZ, preserving screen-aligned width (4%..96% covers full default camera span).
   */
  public stageNormalizedXOnSurface(
    nx: number,
    planeZ: number
  ): THREE.Vector3 {
    const safeZ = Math.min(planeZ, this.stageRefCamera.position.z - 2.0);
    const ndcX = nx * 2 - 1;
    let yGuess = getScenarioSurfaceY(this.currentScenario, 0, safeZ);
    let worldX = 0;

    this.targetPlane.constant = -safeZ;
    for (let iter = 0; iter < 2; iter++) {
      this.tmpVec3A.set(worldX, yGuess, safeZ).project(this.stageRefCamera);
      this.ndc.set(ndcX, this.tmpVec3A.y);
      this.raycaster.setFromCamera(this.ndc, this.stageRefCamera);
      const hit = this.raycaster.ray.intersectPlane(
        this.targetPlane,
        this.tmpVec3B
      );
      if (hit) {
        worldX = hit.x;
        yGuess = getScenarioSurfaceY(this.currentScenario, worldX, safeZ);
      }
    }

    return new THREE.Vector3(worldX, yGuess, safeZ);
  }

  /**
   * Projects a surface point (nx at z=planeZ) into 2D client pixels using the active camera.
   * On Praia à Noite, points beyond the curved Earth horizon clamp visually onto the exact
   * curved ocean horizon rim so the 2D dashed bar aligns edge-to-edge with the beach horizon.
   */
  public projectSurfacePointToScreen(
    nx: number,
    planeZ: number
  ): {
    x: number;
    y: number;
    visible: boolean;
    stageNy: number;
    behindHorizon: boolean;
  } {
    const world = this.stageNormalizedXOnSurface(nx, planeZ);
    if (this.currentScenario === 'night-beach') {
      const dx = world.x - DEFAULT_CAMERA_POSE.x;
      const dz = world.z - DEFAULT_CAMERA_POSE.z;
      const rWorld = Math.hypot(dx, dz);
      const rHor = getNightBeachHorizonDistance(this.camera.position.y);
      if (rWorld > rHor) {
        const scale = rHor / Math.max(rWorld, 1e-4);
        const rimX = DEFAULT_CAMERA_POSE.x + dx * scale;
        const rimZ = DEFAULT_CAMERA_POSE.z + dz * scale;
        const rimY = getNightBeachSurfaceY(rimX, rimZ);
        this.tmpVec3C.set(rimX, rimY, rimZ);
        const { ny } = this.worldToNormalizedStage(this.tmpVec3C);
        const projected = this.worldToScreen(this.tmpVec3C);
        return { ...projected, stageNy: ny, behindHorizon: true };
      }
    }

    const { ny } = this.worldToNormalizedStage(world);
    const projected = this.worldToScreen(world);
    return { ...projected, stageNy: ny, behindHorizon: false };
  }

  /**
   * Projects a sky-plane point (mirrored above the horizon from the sea surface) into 2D
   * client pixels using the active camera. Used by the burst-depth dashed bar so moving it
   * UP brings the detonation closer (overhead) and moving it DOWN pushes it farther toward
   * the curved horizon (and behind Earth's curvature > 24,720 cm).
   */
  public projectBurstSkyPointToScreen(
    nx: number,
    planeZ: number
  ): {
    x: number;
    y: number;
    visible: boolean;
    behindHorizon: boolean;
  } {
    const SKY_MIRROR_SCALE = 2.0;
    const camY = this.camera.position.y;
    const baseCamH = Math.max(camY - WATER_Y, 0.5);
    const skyYAt = (x: number, z: number): number => {
      const earthDrop =
        this.currentScenario === 'night-beach' ? getNightBeachEarthDrop(x, z) : 0;
      return camY + SKY_MIRROR_SCALE * (baseCamH + earthDrop);
    };

    const surfWorld = this.stageNormalizedXOnSurface(nx, planeZ);
    if (this.currentScenario === 'night-beach') {
      const dx = surfWorld.x - DEFAULT_CAMERA_POSE.x;
      const dz = surfWorld.z - DEFAULT_CAMERA_POSE.z;
      const rWorld = Math.hypot(dx, dz);
      const rHor = getNightBeachHorizonDistance(camY);
      if (rWorld > rHor) {
        const scale = rHor / Math.max(rWorld, 1e-4);
        const rimX = DEFAULT_CAMERA_POSE.x + dx * scale;
        const rimZ = DEFAULT_CAMERA_POSE.z + dz * scale;
        this.tmpVec3C.set(rimX, skyYAt(rimX, rimZ), rimZ);
        const projected = this.worldToScreen(this.tmpVec3C);
        return { ...projected, behindHorizon: true };
      }
    }

    this.tmpVec3C.set(
      surfWorld.x,
      skyYAt(surfWorld.x, surfWorld.z),
      surfWorld.z
    );
    const projected = this.worldToScreen(this.tmpVec3C);
    return { ...projected, behindHorizon: false };
  }

  /**
   * Exact vertical-mirror counterpart of `screenToLaunchDepthCm` for the sky burst-depth bar:
   * pointing higher in the sky brings the burst plane closer (250 cm); pulling down toward
   * the horizon pushes it farther (up to 24,720 cm), and dragging at/below the horizon glides
   * smoothly behind Earth's curvature (up to 100,000 cm).
   */
  public screenToBurstSkyDepthCm(
    clientX: number,
    clientY: number,
    fallbackDepthCm: number
  ): number | null {
    const SKY_MIRROR_SCALE = 2.0;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : Math.max(window.innerWidth, 1);
    const h = rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1);
    const sx = (clientX - rect.left) / w;
    const sy = (clientY - rect.top) / h;

    this.ndc.set(sx * 2 - 1, -(sy * 2 - 1));
    this.raycaster.setFromCamera(this.ndc, this.camera);

    const dir = this.raycaster.ray.direction;
    const orig = this.raycaster.ray.origin;
    const camY = orig.y;
    const baseCamH = Math.max(camY - WATER_Y, 0.5);

    if (this.currentScenario === 'night-beach') {
      const rHor = getNightBeachHorizonDistance(camY);
      const mHorSky = -SKY_MIRROR_SCALE * getNightBeachHorizonSlope(camY);
      const horizonDirY = mHorSky / Math.sqrt(1 + mHorSky * mHorSky);
      const rHorCm = worldZToLaunchDepthCm(DEFAULT_CAMERA_POSE.z - rHor);

      // Pointer at or below the sky horizon -> push smoothly behind Earth's curvature
      if (dir.y <= horizonDirY) {
        if (dir.z < -0.05) {
          const elevBelow = Math.max(0, horizonDirY - dir.y);
          const u = Math.min(1, elevBelow / 0.14);
          return sanitizeLaunchDepthCm(
            rHorCm + (LAUNCH_DEPTH_LIMITS.MAX_CM - rHorCm) * (0.35 * u + 0.65 * u * u)
          );
        }
        return fallbackDepthCm;
      }

      // Exact bisection against the mirrored curved sky ceiling
      const evalClearance = (t: number): number => {
        const px = orig.x + dir.x * t;
        const py = orig.y + dir.y * t;
        const pz = orig.z + dir.z * t;
        const skyY = camY + SKY_MIRROR_SCALE * (baseCamH + getNightBeachEarthDrop(px, pz));
        return skyY - py;
      };

      let lo = 0.5;
      let hi = rHor * 1.15;
      if (evalClearance(hi) > 0) {
        return rHorCm;
      }
      if (evalClearance(lo) <= 0) {
        return LAUNCH_DEPTH_LIMITS.MIN_CM;
      }

      for (let iter = 0; iter < 18; iter++) {
        const mid = 0.5 * (lo + hi);
        if (evalClearance(mid) > 0) {
          lo = mid;
        } else {
          hi = mid;
        }
      }

      const hitZ = orig.z + dir.z * (0.5 * (lo + hi));
      return worldZToLaunchDepthCm(hitZ);
    }

    // Fundo Preto: flat virtual sky ceiling + smooth ramp below horizon up to MAX_CM
    if (dir.y <= 0.002) {
      if (dir.z < -0.05) {
        const elevBelow = Math.max(0, 0.002 - dir.y);
        const u = Math.min(1, elevBelow / 0.14);
        const baseFar = 25000;
        return sanitizeLaunchDepthCm(
          baseFar + (LAUNCH_DEPTH_LIMITS.MAX_CM - baseFar) * u
        );
      }
      return fallbackDepthCm;
    }

    const skyY = camY + SKY_MIRROR_SCALE * baseCamH;
    this.surfacePlane.constant = -skyY;
    const hit = this.raycaster.ray.intersectPlane(
      this.surfacePlane,
      this.tmpVec3A
    );
    if (!hit) {
      return fallbackDepthCm;
    }

    const rayDist = this.tmpVec3B.copy(hit).sub(orig).dot(dir);
    if (rayDist <= 0.5) {
      return LAUNCH_DEPTH_LIMITS.MIN_CM;
    }

    return worldZToLaunchDepthCm(hit.z);
  }

  /**
   * Maps a 2D client pointer onto the real 3D scenario surface (including Earth's curvature on
   * Praia à Noite) to obtain a launch depth in cm (1:10 scale, [250..100000]).
   * Dragging onto the sea tracks pixel-exact to the beach horizon rim (~24720 cm); dragging
   * gently above the horizon glides smoothly behind Earth's curvature up to 100000 cm (10 km).
   */
  public screenToLaunchDepthCm(
    clientX: number,
    clientY: number,
    fallbackDepthCm: number
  ): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : Math.max(window.innerWidth, 1);
    const h = rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1);
    const sx = (clientX - rect.left) / w;
    const sy = (clientY - rect.top) / h;

    this.ndc.set(sx * 2 - 1, -(sy * 2 - 1));
    this.raycaster.setFromCamera(this.ndc, this.camera);

    const dir = this.raycaster.ray.direction;
    const orig = this.raycaster.ray.origin;

    if (this.currentScenario === 'night-beach') {
      const rHor = getNightBeachHorizonDistance(orig.y);
      const mHor = getNightBeachHorizonSlope(orig.y);
      const horizonDirY = mHor / Math.sqrt(1 + mHor * mHor);
      const rHorCm = worldZToLaunchDepthCm(DEFAULT_CAMERA_POSE.z - rHor);

      // Pointer at or above the exact curved ocean horizon -> push smoothly behind Earth's curvature
      if (dir.y >= horizonDirY) {
        if (dir.z < -0.05) {
          const elevAbove = Math.max(0, dir.y - horizonDirY);
          const u = Math.min(1, elevAbove / 0.14);
          return sanitizeLaunchDepthCm(
            rHorCm + (LAUNCH_DEPTH_LIMITS.MAX_CM - rHorCm) * (0.35 * u + 0.65 * u * u)
          );
        }
        return fallbackDepthCm;
      }

      // Exact bisection against sloped sand + curved ocean surface up to the visual horizon rim
      const evalClearance = (t: number): number => {
        const px = orig.x + dir.x * t;
        const py = orig.y + dir.y * t;
        const pz = orig.z + dir.z * t;
        return py - getNightBeachSurfaceY(px, pz);
      };

      let lo = 0.5;
      let hi = rHor * 1.15;
      if (evalClearance(hi) > 0) {
        return rHorCm;
      }
      if (evalClearance(lo) <= 0) {
        return LAUNCH_DEPTH_LIMITS.MIN_CM;
      }

      for (let iter = 0; iter < 18; iter++) {
        const mid = 0.5 * (lo + hi);
        if (evalClearance(mid) > 0) {
          lo = mid;
        } else {
          hi = mid;
        }
      }

      const hitZ = orig.z + dir.z * (0.5 * (lo + hi));
      return worldZToLaunchDepthCm(hitZ);
    }

    // Fundo Preto: flat virtual plane at WATER_Y + smooth ramp above horizon up to MAX_CM
    if (dir.y >= -0.002) {
      if (dir.z < -0.05) {
        const elevAbove = Math.max(0, dir.y + 0.002);
        const u = Math.min(1, elevAbove / 0.14);
        const baseFar = 25000;
        return sanitizeLaunchDepthCm(
          baseFar + (LAUNCH_DEPTH_LIMITS.MAX_CM - baseFar) * u
        );
      }
      return fallbackDepthCm;
    }

    this.surfacePlane.constant = -WATER_Y;
    const hit = this.raycaster.ray.intersectPlane(
      this.surfacePlane,
      this.tmpVec3A
    );
    if (!hit) {
      return fallbackDepthCm;
    }

    const rayDist = this.tmpVec3B.copy(hit).sub(orig).dot(dir);
    if (rayDist <= 0.5) {
      return LAUNCH_DEPTH_LIMITS.MIN_CM;
    }

    return worldZToLaunchDepthCm(hit.z);
  }

  public worldToNormalizedStage(world: THREE.Vector3): { nx: number; ny: number } {
    this.tmpVec3A.copy(world).project(this.stageRefCamera);
    return {
      nx: (this.tmpVec3A.x + 1) * 0.5,
      ny: (1 - this.tmpVec3A.y) * 0.5,
    };
  }

  /** Projects a 3D world point to 2D client pixels using the active viewing camera */
  public worldToScreen(world: THREE.Vector3): {
    x: number;
    y: number;
    visible: boolean;
  } {
    this.tmpVec3A.copy(world).applyMatrix4(this.camera.matrixWorldInverse);
    if (this.tmpVec3A.z >= -0.25) {
      return { x: -9999, y: -9999, visible: false };
    }
    this.tmpVec3B.copy(world).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : Math.max(window.innerWidth, 1);
    const h = rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1);
    const x = rect.left + (this.tmpVec3B.x * 0.5 + 0.5) * w;
    const y = rect.top + (-this.tmpVec3B.y * 0.5 + 0.5) * h;
    const visible = this.tmpVec3B.z >= -1 && this.tmpVec3B.z <= 1;
    return { x, y, visible };
  }

  /** Projects a canonical stage normalized point (nx, ny) at z=planeZ to 2D client pixels */
  public projectStageNormalizedToScreen(
    nx: number,
    ny: number,
    planeZ = 0
  ): { x: number; y: number; visible: boolean } {
    const world = this.normalizedStageToWorld(nx, ny, planeZ);
    return this.worldToScreen(world);
  }

  /**
   * Feature 015 (T018): screen pixels per world meter at a canonical stage
   * point (nx, ny) on planeZ — used by the transient explosion-scale guide
   * circle. Projects a 1-meter step along the active camera's right vector so
   * the radius stays exact regardless of camera orbit/angle or screen edge
   * position; falls back to the viewport height ÷ vertical frustum span when
   * the projection degenerates.
   */
  public stagePixelsPerMeter(planeZ = 0, nx = 0.5, ny = 0.5): number {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const h = rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1);
    const center = this.normalizedStageToWorld(nx, ny, planeZ);
    // Camera right vector is parallel to the image plane (constant depth), so
    // the projected pixel-per-meter ratio scales linearly for any sphere radius.
    this.tmpVec3C.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    const offset = center.clone().add(this.tmpVec3C);
    const sCenter = this.worldToScreen(center);
    const sOffset = this.worldToScreen(offset);
    if (sCenter.visible && sOffset.visible) {
      const pxPerMeter = Math.hypot(
        sOffset.x - sCenter.x,
        sOffset.y - sCenter.y
      );
      if (Number.isFinite(pxPerMeter) && pxPerMeter > 1e-6) {
        return pxPerMeter;
      }
    }
    // Fallback: full viewport height vs the vertical frustum span at planeZ.
    const invFocal =
      2.0 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const zDist = Math.max(
      Math.abs(this.camera.position.z - planeZ),
      1
    );
    const worldHeightMeters = Math.max(invFocal * zDist, 1e-6);
    return h / worldHeightMeters;
  }

  /** Raycasts from active viewing camera onto the canonical z=planeZ firework stage */
  public screenToStageNormalized(
    clientX: number,
    clientY: number,
    planeZ = 0
  ): StagePickResult {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : Math.max(window.innerWidth, 1);
    const h = rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1);
    const sx = (clientX - rect.left) / w;
    const sy = (clientY - rect.top) / h;

    this.ndc.x = sx * 2 - 1;
    this.ndc.y = -(sy * 2 - 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    this.targetPlane.constant = -planeZ;

    const hit = this.raycaster.ray.intersectPlane(
      this.targetPlane,
      this.tmpVec3A
    );
    if (!hit) {
      return { valid: false, reason: 'behind-camera' };
    }

    const rayDist = this.tmpVec3B
      .copy(hit)
      .sub(this.raycaster.ray.origin)
      .dot(this.raycaster.ray.direction);
    if (rayDist < 4 || rayDist > 20000) {
      return { valid: false, reason: 'off-stage' };
    }

    const { nx, ny } = this.worldToNormalizedStage(hit);
    if (nx < -0.08 || nx > 1.08 || ny < -0.1 || ny > 1.06) {
      return { valid: false, reason: 'off-stage' };
    }

    return {
      valid: true,
      nx: THREE.MathUtils.clamp(nx, SHOW_LIMITS.MIN_NORM_X, SHOW_LIMITS.MAX_NORM_X),
      ny: THREE.MathUtils.clamp(ny, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y),
    };
  }

  /** Computes a natural 3D firework target for Modo Teste from any 360° camera angle */
  public screenToSandboxTarget(
    clientX: number,
    clientY: number,
    preferredZ = 0,
    usesSurfaceOrigin = false,
    /** Feature 015: when the burst plane is fixed, the launch ORIGIN (bottomY) is resolved
     * on this plane instead of preferredZ; the target stays on preferredZ. */
    originPlaneZ?: number
  ): { target: THREE.Vector3; bottomY: number } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : Math.max(window.innerWidth, 1);
    const h = rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1);
    const sx = (clientX - rect.left) / w;
    const sy = (clientY - rect.top) / h;

    this.ndc.x = sx * 2 - 1;
    this.ndc.y = -(sy * 2 - 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    this.targetPlane.constant = -preferredZ;

    const hit = new THREE.Vector3();
    const intersected = this.raycaster.ray.intersectPlane(this.targetPlane, hit);
    if (intersected) {
      const rayDist = this.tmpVec3B
        .copy(hit)
        .sub(this.raycaster.ray.origin)
        .dot(this.raycaster.ray.direction);
      const maxRayDist = Math.max(
        220,
        Math.abs(preferredZ - this.camera.position.z) * 2.2 + 120
      );
      const maxHalfWidth = Math.max(135, rayDist * 1.85);
      const surfaceY = usesSurfaceOrigin
        ? getScenarioSurfaceY(this.currentScenario, hit.x, hit.z)
        : WATER_Y;
      if (
        rayDist >= 10 &&
        rayDist <= maxRayDist &&
        Math.abs(hit.x) <= maxHalfWidth
      ) {
        let visibleFloorY = surfaceY;
        if (usesSurfaceOrigin && this.currentScenario === 'night-beach') {
          const horizR = Math.hypot(
            hit.x - DEFAULT_CAMERA_POSE.x,
            hit.z - DEFAULT_CAMERA_POSE.z
          );
          const rHor = getNightBeachHorizonDistance(this.camera.position.y);
          if (horizR > rHor) {
            const horLineY =
              this.camera.position.y +
              getNightBeachHorizonSlope(this.camera.position.y) * horizR;
            visibleFloorY = Math.max(surfaceY, horLineY);
          }
        }
        const minTargetY = visibleFloorY + 10;
        if (hit.y < minTargetY) {
          hit.y = minTargetY;
        }
        // Feature 015: when a separate launch plane is given (fixed burst plane), the origin
        // floor Y is resolved on THAT plane while the target stays on preferredZ.
        const hasOriginPlane =
          originPlaneZ !== undefined &&
          Number.isFinite(originPlaneZ) &&
          Math.abs(originPlaneZ - preferredZ) > 1e-6;
        let bottomY: number;
        if (usesSurfaceOrigin) {
          bottomY = hasOriginPlane
            ? getScenarioSurfaceY(this.currentScenario, hit.x, originPlaneZ!)
            : surfaceY;
        } else {
          bottomY = hasOriginPlane
            ? this.getStageBottomWorldY(originPlaneZ!)
            : this.getStageBottomWorldY(preferredZ);
        }
        return {
          target: hit,
          bottomY,
        };
      }
    }

    // Fallback for sideways/reverse 360° sandbox viewing: project cleanly along view ray
    const scenicDist = Math.max(
      66,
      Math.min(220, Math.abs(preferredZ - DEFAULT_CAMERA_POSE.z) || 66)
    );
    const target = this.raycaster.ray.origin
      .clone()
      .addScaledVector(this.raycaster.ray.direction, scenicDist);
    const floorY =
      this.currentScenario === 'night-beach'
        ? getNightBeachSurfaceY(target.x, target.z)
        : WATER_Y;
    if (target.y < floorY + 14) {
      target.y = floorY + 14;
    }
    return {
      target,
      bottomY: usesSurfaceOrigin ? floorY : Math.max(WATER_Y + 0.5, floorY),
    };
  }

  public screenToWorld(
    clientX: number,
    clientY: number,
    planeZ = 0
  ): THREE.Vector3 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(rect.width, 1);
    const ny = (clientY - rect.top) / Math.max(rect.height, 1);
    return this.normalizedStageToWorld(nx, ny, planeZ);
  }

  public normalizedToWorld(
    nx: number,
    ny: number,
    planeZ = 0
  ): THREE.Vector3 {
    return this.normalizedStageToWorld(nx, ny, planeZ);
  }

  public getBottomWorldY(planeZ = 0): number {
    return this.getStageBottomWorldY(planeZ);
  }

  public dispose(): void {
    if (this.gpuSparkPass) {
      this.composer.removePass(this.gpuSparkPass);
      this.gpuSparkPass = null;
    }
    this.gpuSparks?.dispose();
    this.gpuSparks = null;
    this.nightBeachScenario?.dispose();
    this.nightBeachScenario = null;
    this.planarReflection.dispose();
    this.ribbons.dispose();
    this.smokeNoiseTex.dispose();
    this.gradientLutTex.dispose();
    this.sparkGeo.dispose();
    this.smokeGeo.dispose();
    this.flashGeo.dispose();
    this.statelessGeo.dispose();
    this.waterGeo.dispose();
    this.sparkMat.dispose();
    this.smokeMat.dispose();
    this.flashMat.dispose();
    this.statelessMat.dispose();
    this.waterMat.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
