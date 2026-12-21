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
import { RibbonRenderer } from './RibbonRenderer';
import { NightBeachScenario } from './scenarios/NightBeachScenario';
import {
  CameraPose,
  DEFAULT_CAMERA_POSE,
  clampCameraPose,
  getNightBeachSurfaceY,
} from '../show/CameraState';
import { DEFAULT_SCENARIO_ID, ScenarioId } from '../show/ScenarioCatalog';
import { SHOW_LIMITS } from '../show/ShowTypes';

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

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly targetPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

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
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);

    const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    // 75° vertical FOV (+25% over 60°) and 16000 far plane for true wide-angle 10km coastal horizons
    this.camera = new THREE.PerspectiveCamera(75, aspect, 0.8, 16000);
    this.camera.rotation.order = 'YXZ';

    this.stageRefCamera = new THREE.PerspectiveCamera(75, aspect, 0.8, 16000);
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

    const invFocal = 2.0 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const viewportH = window.innerHeight * this.renderer.getPixelRatio();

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
        uReflectionIntensity: { value: 0.28 },
        uRippleFreq: { value: 0.45 },
        uRippleAmp: { value: 0.012 },
        uLightPos: { value: this.lightPosUniform },
        uLightColor: { value: this.lightColorUniform },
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

    const smokeMesh = new THREE.Mesh(this.smokeGeo, this.smokeMat);
    smokeMesh.frustumCulled = false;
    smokeMesh.renderOrder = 0;
    this.scene.add(smokeMesh);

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
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const flashMesh = new THREE.Mesh(this.flashGeo, this.flashMat);
    flashMesh.frustumCulled = false;
    flashMesh.renderOrder = 1;
    this.scene.add(flashMesh);

    // ------------------------------------------------------------------
    // Layer 2: Continuous Camera-Oriented Ribbon Trails (M4)
    // ------------------------------------------------------------------
    this.ribbons = new RibbonRenderer(this.gradientLutTex, invFocal, viewportH);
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
      flicker: new Float32Array(MAX_SPARKS * 3),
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
    this.sparkFlickerAttr = this.makeDynamicAttr(this.sparkBuffers.flicker, 3);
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
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const sparkMesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);
    sparkMesh.frustumCulled = false;
    sparkMesh.renderOrder = 3;
    this.scene.add(sparkMesh);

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
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const statelessMesh = new THREE.Mesh(this.statelessGeo, this.statelessMat);
    statelessMesh.frustumCulled = false;
    statelessMesh.renderOrder = 3;
    this.scene.add(statelessMesh);
  }

  public initGpuSparks(curlField: CurlField3D): GpuSparkSystem | null {
    if (this.forceCpu || this.gpuSparks) return this.gpuSparks;
    const sys = GpuSparkSystem.create(this.renderer, curlField, this.gradientLutTex);
    if (!sys) return null;

    this.gpuSparks = sys;
    this.gpuSparks.setWaterEnabled(
      this.isSurfaceWaterActive(),
      WATER_Y,
      SOFT_PARTICLE_SCALE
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
          this.lightColorUniform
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

  public updateScenario(dt: number, emaDtMs?: number): void {
    if (this.currentScenario === 'night-beach') {
      this.nightBeachScenario?.update(dt, emaDtMs);
    }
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

  private syncWaterVisibility(): void {
    this.waterMesh.visible =
      this.currentScenario === 'black' && this.legacyWaterEnabled;
    const surfaceActive = this.isSurfaceWaterActive();
    const v = surfaceActive ? 1.0 : 0.0;
    this.smokeMat.uniforms.uWaterEnabled.value = v;
    this.sparkMat.uniforms.uWaterEnabled.value = v;
    this.statelessMat.uniforms.uWaterEnabled.value = v;
    this.ribbons.setWaterEnabled(surfaceActive, WATER_Y, SOFT_PARTICLE_SCALE);
    this.gpuSparks?.setWaterEnabled(surfaceActive, WATER_Y, SOFT_PARTICLE_SCALE);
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
    b: number
  ): void {
    if (index < 0 || index >= MAX_DYNAMIC_LIGHTS) return;
    this.lightPosUniform[index].set(x, y, z, falloff);
    this.lightColorUniform[index].set(r, g, b);
  }

  public clearDynamicLightsFrom(startIndex: number): void {
    for (let i = startIndex; i < MAX_DYNAMIC_LIGHTS; i++) {
      this.lightColorUniform[i].set(0, 0, 0);
    }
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
      this.sparkFlickerAttr.addUpdateRange(0, sparkCount * 3);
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

  public render(): void {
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
    const h = Math.max(rect.height, window.innerHeight, 1);
    const bottomNy = 1.0 + 24 / h;
    return this.normalizedStageToWorld(0.5, bottomNy, planeZ).y;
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
    const w = Math.max(rect.width, window.innerWidth, 1);
    const h = Math.max(rect.height, window.innerHeight, 1);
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

  /** Raycasts from active viewing camera onto the canonical z=planeZ firework stage */
  public screenToStageNormalized(
    clientX: number,
    clientY: number,
    planeZ = 0
  ): StagePickResult {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = Math.max(rect.width, window.innerWidth, 1);
    const h = Math.max(rect.height, window.innerHeight, 1);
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
    if (rayDist < 4 || rayDist > 420) {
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
    preferredZ = 0
  ): { target: THREE.Vector3; bottomY: number } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = Math.max(rect.width, window.innerWidth, 1);
    const h = Math.max(rect.height, window.innerHeight, 1);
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
      if (
        rayDist >= 14 &&
        rayDist <= 190 &&
        hit.y >= WATER_Y + 3 &&
        Math.abs(hit.x) <= 135
      ) {
        return {
          target: hit,
          bottomY: this.getStageBottomWorldY(preferredZ),
        };
      }
    }

    // Fallback for sideways/reverse 360° sandbox viewing: project cleanly along view ray
    const scenicDist = 66;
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
      bottomY: Math.max(WATER_Y + 0.5, floorY),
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
