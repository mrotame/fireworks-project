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
import {
  FLASH_FRAGMENT_SHADER,
  FLASH_VERTEX_SHADER,
  MAX_DYNAMIC_LIGHTS,
  SMOKE_FRAGMENT_SHADER,
  SMOKE_VERTEX_SHADER,
  SPARK_FRAGMENT_SHADER,
  SPARK_VERTEX_SHADER,
} from './shaders';

export const MAX_SPARKS = 55000;
export const MAX_SMOKE = 480;
export const MAX_FLASHES = 36;

export interface SparkBuffers {
  pos: Float32Array;
  prevPos: Float32Array;
  color: Float32Array;
  size: Float32Array;
  alpha: Float32Array;
  heat: Float32Array;
  flicker: Float32Array;
}

export interface SmokeBuffers {
  pos: Float32Array;
  size: Float32Array;
  alpha: Float32Array;
  rotation: Float32Array;
  seed: Float32Array;
}

export interface FlashBuffers {
  pos: Float32Array;
  color: Float32Array;
  size: Float32Array;
  intensity: Float32Array;
}

export class SceneRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly composer: EffectComposer;

  public readonly sparkBuffers: SparkBuffers;
  public readonly smokeBuffers: SmokeBuffers;
  public readonly flashBuffers: FlashBuffers;

  private readonly sparkGeo: THREE.InstancedBufferGeometry;
  private readonly smokeGeo: THREE.InstancedBufferGeometry;
  private readonly flashGeo: THREE.InstancedBufferGeometry;

  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly smokeMat: THREE.ShaderMaterial;
  private readonly flashMat: THREE.ShaderMaterial;

  private readonly sparkPosAttr: THREE.InstancedBufferAttribute;
  private readonly sparkPrevPosAttr: THREE.InstancedBufferAttribute;
  private readonly sparkColorAttr: THREE.InstancedBufferAttribute;
  private readonly sparkSizeAttr: THREE.InstancedBufferAttribute;
  private readonly sparkAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly sparkHeatAttr: THREE.InstancedBufferAttribute;
  private readonly sparkFlickerAttr: THREE.InstancedBufferAttribute;

  private readonly smokePosAttr: THREE.InstancedBufferAttribute;
  private readonly smokeSizeAttr: THREE.InstancedBufferAttribute;
  private readonly smokeAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly smokeRotAttr: THREE.InstancedBufferAttribute;
  private readonly smokeSeedAttr: THREE.InstancedBufferAttribute;

  private readonly flashPosAttr: THREE.InstancedBufferAttribute;
  private readonly flashColorAttr: THREE.InstancedBufferAttribute;
  private readonly flashSizeAttr: THREE.InstancedBufferAttribute;
  private readonly flashIntensityAttr: THREE.InstancedBufferAttribute;

  private readonly lightPosUniform: THREE.Vector4[];
  private readonly lightColorUniform: THREE.Vector3[];

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly targetPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      powerPreference: 'high-performance',
      antialias: false,
      stencil: false,
      depth: false,
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);

    this.camera = new THREE.PerspectiveCamera(
      48,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.5,
      400
    );
    this.camera.position.set(0, 17, 66);
    this.camera.lookAt(0, 22, 0);
    this.camera.updateMatrixWorld();

    // HDR EffectComposer -> Mipmap Bloom -> AgX Filmic Tone Mapping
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

    const effectPass = new EffectPass(this.camera, bloomEffect, toneMappingEffect);
    this.composer.addPass(renderPass);
    this.composer.addPass(effectPass);

    // ------------------------------------------------------------------
    // Layer 1: Dynamic Flash-Illuminated Smoke Plumes
    // ------------------------------------------------------------------
    this.lightPosUniform = Array.from(
      { length: MAX_DYNAMIC_LIGHTS },
      () => new THREE.Vector4(0, 0, 0, 0.01)
    );
    this.lightColorUniform = Array.from(
      { length: MAX_DYNAMIC_LIGHTS },
      () => new THREE.Vector3(0, 0, 0)
    );

    this.smokeBuffers = {
      pos: new Float32Array(MAX_SMOKE * 3),
      size: new Float32Array(MAX_SMOKE),
      alpha: new Float32Array(MAX_SMOKE),
      rotation: new Float32Array(MAX_SMOKE),
      seed: new Float32Array(MAX_SMOKE),
    };

    this.smokeGeo = this.createCenteredQuadGeometry();
    this.smokeGeo.instanceCount = 0;

    this.smokePosAttr = this.makeDynamicAttr(this.smokeBuffers.pos, 3);
    this.smokeSizeAttr = this.makeDynamicAttr(this.smokeBuffers.size, 1);
    this.smokeAlphaAttr = this.makeDynamicAttr(this.smokeBuffers.alpha, 1);
    this.smokeRotAttr = this.makeDynamicAttr(this.smokeBuffers.rotation, 1);
    this.smokeSeedAttr = this.makeDynamicAttr(this.smokeBuffers.seed, 1);

    this.smokeGeo.setAttribute('aPos', this.smokePosAttr);
    this.smokeGeo.setAttribute('aSize', this.smokeSizeAttr);
    this.smokeGeo.setAttribute('aAlpha', this.smokeAlphaAttr);
    this.smokeGeo.setAttribute('aRotation', this.smokeRotAttr);
    this.smokeGeo.setAttribute('aSeed', this.smokeSeedAttr);

    this.smokeMat = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERTEX_SHADER,
      fragmentShader: SMOKE_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uLightPos: { value: this.lightPosUniform },
        uLightColor: { value: this.lightColorUniform },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });

    const smokeMesh = new THREE.Mesh(this.smokeGeo, this.smokeMat);
    smokeMesh.frustumCulled = false;
    smokeMesh.renderOrder = 0;
    this.scene.add(smokeMesh);

    // ------------------------------------------------------------------
    // Layer 2: Detonation Core Flashes & Sky Veils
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
    // Layer 3: Velocity-Stretched Glowing Sparks & Stars
    // ------------------------------------------------------------------
    this.sparkBuffers = {
      pos: new Float32Array(MAX_SPARKS * 3),
      prevPos: new Float32Array(MAX_SPARKS * 3),
      color: new Float32Array(MAX_SPARKS * 3),
      size: new Float32Array(MAX_SPARKS),
      alpha: new Float32Array(MAX_SPARKS),
      heat: new Float32Array(MAX_SPARKS),
      flicker: new Float32Array(MAX_SPARKS * 3),
    };

    this.sparkGeo = this.createStreakQuadGeometry();
    this.sparkGeo.instanceCount = 0;

    this.sparkPosAttr = this.makeDynamicAttr(this.sparkBuffers.pos, 3);
    this.sparkPrevPosAttr = this.makeDynamicAttr(this.sparkBuffers.prevPos, 3);
    this.sparkColorAttr = this.makeDynamicAttr(this.sparkBuffers.color, 3);
    this.sparkSizeAttr = this.makeDynamicAttr(this.sparkBuffers.size, 1);
    this.sparkAlphaAttr = this.makeDynamicAttr(this.sparkBuffers.alpha, 1);
    this.sparkHeatAttr = this.makeDynamicAttr(this.sparkBuffers.heat, 1);
    this.sparkFlickerAttr = this.makeDynamicAttr(this.sparkBuffers.flicker, 3);

    this.sparkGeo.setAttribute('aPos', this.sparkPosAttr);
    this.sparkGeo.setAttribute('aPrevPos', this.sparkPrevPosAttr);
    this.sparkGeo.setAttribute('aColor', this.sparkColorAttr);
    this.sparkGeo.setAttribute('aSize', this.sparkSizeAttr);
    this.sparkGeo.setAttribute('aAlpha', this.sparkAlphaAttr);
    this.sparkGeo.setAttribute('aHeat', this.sparkHeatAttr);
    this.sparkGeo.setAttribute('aFlicker', this.sparkFlickerAttr);

    const invFocal = 2.0 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERTEX_SHADER,
      fragmentShader: SPARK_FRAGMENT_SHADER,
      uniforms: {
        uInvFocal: { value: invFocal },
        uViewportHeight: {
          value: window.innerHeight * this.renderer.getPixelRatio(),
        },
        uTime: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const sparkMesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);
    sparkMesh.frustumCulled = false;
    sparkMesh.renderOrder = 2;
    this.scene.add(sparkMesh);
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
    // x in {-1, +1} (width), y in {0 (head), 1 (tail)}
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

  public commitBuffers(
    sparkCount: number,
    smokeCount: number,
    flashCount: number,
    elapsedTime: number
  ): void {
    this.sparkGeo.instanceCount = sparkCount;
    if (sparkCount > 0) {
      this.sparkPosAttr.clearUpdateRanges();
      this.sparkPosAttr.addUpdateRange(0, sparkCount * 3);
      this.sparkPosAttr.needsUpdate = true;

      this.sparkPrevPosAttr.clearUpdateRanges();
      this.sparkPrevPosAttr.addUpdateRange(0, sparkCount * 3);
      this.sparkPrevPosAttr.needsUpdate = true;

      this.sparkColorAttr.clearUpdateRanges();
      this.sparkColorAttr.addUpdateRange(0, sparkCount * 3);
      this.sparkColorAttr.needsUpdate = true;

      this.sparkSizeAttr.clearUpdateRanges();
      this.sparkSizeAttr.addUpdateRange(0, sparkCount);
      this.sparkSizeAttr.needsUpdate = true;

      this.sparkAlphaAttr.clearUpdateRanges();
      this.sparkAlphaAttr.addUpdateRange(0, sparkCount);
      this.sparkAlphaAttr.needsUpdate = true;

      this.sparkHeatAttr.clearUpdateRanges();
      this.sparkHeatAttr.addUpdateRange(0, sparkCount);
      this.sparkHeatAttr.needsUpdate = true;

      this.sparkFlickerAttr.clearUpdateRanges();
      this.sparkFlickerAttr.addUpdateRange(0, sparkCount * 3);
      this.sparkFlickerAttr.needsUpdate = true;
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

    this.sparkMat.uniforms.uTime.value = elapsedTime;
    this.smokeMat.uniforms.uTime.value = elapsedTime;
  }

  public render(): void {
    this.composer.render();
  }

  public resize(width: number, height: number): void {
    const safeH = Math.max(height, 1);
    const pr = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(pr);
    this.camera.aspect = width / safeH;
    this.camera.updateProjectionMatrix();
    this.composer.setSize(width, safeH);
    this.sparkMat.uniforms.uViewportHeight.value = safeH * pr;
  }

  public screenToWorld(
    clientX: number,
    clientY: number,
    planeZ = 0
  ): THREE.Vector3 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;

    this.raycaster.setFromCamera(this.ndc, this.camera);
    this.targetPlane.constant = -planeZ;

    const hit = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.targetPlane, hit);
    return hit;
  }

  public getBottomWorldY(planeZ = 0): number {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const bottomCenter = this.screenToWorld(
      rect.left + rect.width * 0.5,
      rect.bottom + 24,
      planeZ
    );
    return bottomCenter.y;
  }

  public dispose(): void {
    this.sparkGeo.dispose();
    this.smokeGeo.dispose();
    this.flashGeo.dispose();
    this.sparkMat.dispose();
    this.smokeMat.dispose();
    this.flashMat.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
