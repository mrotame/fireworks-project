import * as THREE from 'three';
import { PlanarReflectionUniforms } from '../PlanarReflectionPass';
import {
  BEACH_OCEAN_FRAGMENT_SHADER,
  BEACH_OCEAN_VERTEX_SHADER,
  BEACH_SKY_FRAGMENT_SHADER,
  BEACH_SKY_VERTEX_SHADER,
  SONORA_CLOUDS,
} from './beachShaders';
import { CLOUD_NOISE_SIZE, buildCloudNoise } from './cloudNoise';
import { CloudLightProjector } from '../systems/CloudLightProjector';

const SKY_DOME_RADIUS = 18000;
const GRID_SEGMENTS_X = 280;
const GRID_SEGMENTS_Z = 260;
const GRID_HALF_WIDTH = 10000;
const GRID_Z_MIN = -10000;
const GRID_Z_MAX = 2500;

// Deep midnight atmosphere (calibrated for PyroLab's HDR + AgX pipeline so the 3D beach,
// dark volumetric clouds, stars and ocean stay realistically dark and make fireworks pop)
const NIGHT_HORIZON = new THREE.Color(0.0014, 0.0026, 0.0072);
const NIGHT_ZENITH = new THREE.Color(0.00012, 0.00028, 0.0011);
// Positioned cleanly in the upper-right corner (~81% X, ~81% Y at 75° FOV / +21° pitch)
// so it stays completely clear of central fireworks while casting its shimmer path along the right sea
const NIGHT_MOON_DIR = new THREE.Vector3(0.846, 0.803, -0.763).normalize();
const NIGHT_MOON_COLOR = new THREE.Color(0.036, 0.044, 0.064);
const NIGHT_AMB_UP = new THREE.Color(0.0030, 0.0042, 0.0080);
const NIGHT_AMB_DOWN = new THREE.Color(0.0016, 0.0022, 0.0042);

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash2Periodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  return fract(Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123);
}

function valueNoisePeriodic(
  x: number,
  y: number,
  period: number,
  seed: number
): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2Periodic(ix, iy, period, seed);
  const b = hash2Periodic(ix + 1, iy, period, seed);
  const c = hash2Periodic(ix, iy + 1, period, seed);
  const d = hash2Periodic(ix + 1, iy + 1, period, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbmPeriodic(
  u: number,
  v: number,
  baseFreq: number,
  octaves: number,
  seed: number
): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoisePeriodic(u * freq, v * freq, freq, seed + o * 19.3);
    norm += amp;
    freq *= 2;
    amp *= 0.5;
  }
  return sum / Math.max(norm, 1e-6);
}

function worleyPeriodic(
  u: number,
  v: number,
  cells: number,
  seed: number
): { f1: number; edge: number } {
  const gx = u * cells;
  const gy = v * cells;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);

  let d1 = 999;
  let d2 = 999;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx;
      const cy = iy + dy;
      const rx = hash2Periodic(cx, cy, cells, seed + 1.1);
      const ry = hash2Periodic(cx, cy, cells, seed + 7.7);
      const px = cx + rx - gx;
      const py = cy + ry - gy;
      const d = Math.hypot(px, py);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }

  return { f1: Math.min(d1, 1.0), edge: Math.min(d2 - d1, 1.0) };
}

function normalizeChannel(buf: Float32Array, gamma = 1.0): void {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] < min) min = buf[i];
    if (buf[i] > max) max = buf[i];
  }
  const span = Math.max(max - min, 1e-5);
  for (let i = 0; i < buf.length; i++) {
    const n = Math.min(1, Math.max(0, (buf[i] - min) / span));
    buf[i] = gamma === 1.0 ? n : Math.pow(n, gamma);
  }
}

/**
 * Creates the 64^3 RG8 3D Perlin-Worley texture used by Sonora's volumetric cloud shader.
 */
function createCloudNoise3DTexture(): THREE.Data3DTexture {
  const data = buildCloudNoise(CLOUD_NOISE_SIZE);
  const tex = new THREE.Data3DTexture(
    data,
    CLOUD_NOISE_SIZE,
    CLOUD_NOISE_SIZE,
    CLOUD_NOISE_SIZE
  );
  tex.format = THREE.RGFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable 256x256 RGBA coastal foam, sand & ripple texture (full normalized contrast):
 * - R: Crisp webbed lacy sea-foam filaments (Worley F2 - F1 ridge network)
 * - G: Turbulent aerated breaker foam FBM
 * - B: Fine sand micro-grain & capillary water ripples
 * - A: Broadband organic wave-break modulation
 */
function createOceanFoamTexture(size = 256): THREE.DataTexture {
  const count = size * size;
  const chR = new Float32Array(count);
  const chG = new Float32Array(count);
  const chB = new Float32Array(count);
  const chA = new Float32Array(count);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const cA = worleyPeriodic(u, v, 7, 41.0);
      const cB = worleyPeriodic(u, v, 14, 53.0);
      const laceA = Math.exp(-cA.edge * 4.4);
      const laceB = Math.exp(-cB.edge * 3.8);
      chR[idx] = laceA * 0.68 + laceB * 0.52;
      chG[idx] = fbmPeriodic(u, v, 5, 4, 67.0);
      chB[idx] = fbmPeriodic(u, v, 16, 3, 83.0);
      chA[idx] = fbmPeriodic(u, v, 3, 4, 101.0);
    }
  }

  normalizeChannel(chR, 0.85);
  normalizeChannel(chG, 1.0);
  normalizeChannel(chB, 1.0);
  normalizeChannel(chA, 1.0);

  const data = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const i4 = i * 4;
    data[i4] = Math.round(chR[i] * 255);
    data[i4 + 1] = Math.round(chG[i] * 255);
    data[i4 + 2] = Math.round(chB[i] * 255);
    data[i4 + 3] = Math.round(chA[i] * 255);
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

/**
 * Builds an adaptive non-uniform 3D coastal mesh packing <2.5m vertex resolution
 * across the foreground beach & breaking surf zone while stretching seamlessly 10km to the horizon.
 */
function createAdaptiveCoastalGeometry(): THREE.BufferGeometry {
  const cols = GRID_SEGMENTS_X + 1;
  const rows = GRID_SEGMENTS_Z + 1;
  const positions = new Float32Array(cols * rows * 3);
  const indices = new Uint32Array(GRID_SEGMENTS_X * GRID_SEGMENTS_Z * 6);

  const mapSignedFocus = (t: number, maxExtent: number): number => {
    const s = Math.sign(t);
    const a = Math.abs(t);
    const a2 = a * a;
    return s * maxExtent * (0.032 * a + 0.14 * a2 + 0.828 * a2 * a2);
  };

  const zCenter = -75;
  const zBackSpan = GRID_Z_MAX - zCenter;
  const zSeaSpan = zCenter - GRID_Z_MIN;

  let ptr = 0;
  for (let iz = 0; iz < rows; iz++) {
    const tz = (iz / GRID_SEGMENTS_Z) * 2 - 1;
    const az = Math.abs(tz);
    const az2 = az * az;
    const z =
      tz >= 0
        ? zCenter + zBackSpan * (0.09 * az + 0.21 * az2 + 0.70 * az2 * az2)
        : zCenter - zSeaSpan * (0.032 * az + 0.14 * az2 + 0.828 * az2 * az2);

    for (let ix = 0; ix < cols; ix++) {
      const tx = (ix / GRID_SEGMENTS_X) * 2 - 1;
      const x = mapSignedFocus(tx, GRID_HALF_WIDTH);
      positions[ptr++] = x;
      positions[ptr++] = -2.0;
      positions[ptr++] = z;
    }
  }

  let idxPtr = 0;
  for (let iz = 0; iz < GRID_SEGMENTS_Z; iz++) {
    for (let ix = 0; ix < GRID_SEGMENTS_X; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = (iz + 1) * cols + ix;
      const d = c + 1;
      indices[idxPtr++] = a;
      indices[idxPtr++] = c;
      indices[idxPtr++] = b;
      indices[idxPtr++] = b;
      indices[idxPtr++] = c;
      indices[idxPtr++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -3500), 15000);
  return geo;
}

export class NightBeachScenario {
  private readonly group: THREE.Group;
  private readonly cloudNoise3D: THREE.Data3DTexture;
  private readonly oceanFoamTex: THREE.DataTexture;
  private readonly fallbackReflTex: THREE.DataTexture | null = null;

  private readonly skyGeo: THREE.SphereGeometry;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly skyMesh: THREE.Mesh;

  private readonly oceanGeo: THREE.BufferGeometry;
  private readonly oceanMat: THREE.ShaderMaterial;
  private readonly oceanMesh: THREE.Mesh;

  // Feature 018: CPU-side projection of dynamic lights onto the cloud deck,
  // refreshed once per frame by SceneRenderer.render() via syncCloudLights().
  private readonly cloudLightProjector: CloudLightProjector;
  private readonly fwLightPos: readonly Readonly<{ x: number; y: number; z: number; w: number }>[];
  private readonly fwLightColor: readonly Readonly<{ x: number; y: number; z: number }>[];
  private readonly fwLightMeta: readonly Readonly<{ x: number; y: number; z: number; w: number }>[];
  private readonly fwLightCount: { value: number };

  private scenarioTime = 0;
  private cloudSteps: number = SONORA_CLOUDS.steps;
  private slowFrameAccum = 0;
  private fastFrameAccum = 0;
  private visible = false;

  constructor(
    lightPosUniform: THREE.Vector4[],
    lightColorUniform: THREE.Vector3[],
    lightMetaUniform?: THREE.Vector4[],
    lightCountUniform?: { value: number },
    planarUniforms?: PlanarReflectionUniforms
  ) {
    this.group = new THREE.Group();
    this.group.visible = false;

    const sharedLightMeta =
      lightMetaUniform ??
      Array.from(
        { length: lightPosUniform.length },
        () => new THREE.Vector4(0, 2.0, 0, 0)
      );
    const sharedLightCount = lightCountUniform ?? { value: 0 };

    // Feature 018: keep references to the shared dynamic-light uniforms and
    // instantiate the CPU cloud-deck projector bound to dedicated sky uniforms.
    this.fwLightPos = lightPosUniform;
    this.fwLightColor = lightColorUniform;
    this.fwLightMeta = sharedLightMeta;
    this.fwLightCount = sharedLightCount;
    this.cloudLightProjector = new CloudLightProjector();

    let resolvedPlanar: PlanarReflectionUniforms;
    if (planarUniforms) {
      resolvedPlanar = planarUniforms;
    } else {
      const dummy = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
      dummy.needsUpdate = true;
      this.fallbackReflTex = dummy;
      resolvedPlanar = {
        uReflSharpTex: { value: dummy },
        uReflBlurTex: { value: dummy },
        uReflViewProj: { value: new THREE.Matrix4() },
        uReflUvScale: { value: new THREE.Vector2(1, 1) },
        uHasReflTex: { value: 0.0 },
      };
    }

    this.cloudNoise3D = createCloudNoise3DTexture();
    this.oceanFoamTex = createOceanFoamTexture(256);

    // Layer -10: 360° Sonora Night Sky (Stars, Moon & 3D Perlin-Worley Volumetric Clouds)
    this.skyGeo = new THREE.SphereGeometry(SKY_DOME_RADIUS, 48, 32);
    this.skyMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: BEACH_SKY_VERTEX_SHADER,
      fragmentShader: BEACH_SKY_FRAGMENT_SHADER,
      uniforms: {
        uHorizon: { value: NIGHT_HORIZON.clone() },
        uZenith: { value: NIGHT_ZENITH.clone() },
        uLightDir: { value: NIGHT_MOON_DIR.clone() },
        uLightColor: { value: NIGHT_MOON_COLOR.clone() },
        uAmbUp: { value: NIGHT_AMB_UP.clone() },
        tNoise: { value: this.cloudNoise3D },
        uScenarioTime: { value: 0 },
        uCloudSteps: { value: SONORA_CLOUDS.steps },
        uCoverage: { value: 0.45 },
        uGlow: { value: 0.45 },
        uSalt: { value: 1.0 },
        uLightPos: { value: lightPosUniform },
        uLightColorFw: { value: lightColorUniform },
        uLightMeta: { value: sharedLightMeta },
        uLightCount: sharedLightCount,
        // Feature 018: CPU-projected cloud-deck lights (zero allocation per frame)
        uCloudLightPosInvR2: this.cloudLightProjector.uniforms.uCloudLightPosInvR2,
        uCloudLightColor: this.cloudLightProjector.uniforms.uCloudLightColor,
        uCloudLightCount: this.cloudLightProjector.uniforms.uCloudLightCount,
      },
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      transparent: false,
    });
    this.skyMesh = new THREE.Mesh(this.skyGeo, this.skyMat);
    this.skyMesh.renderOrder = -10;
    this.skyMesh.frustumCulled = false;
    this.group.add(this.skyMesh);

    // Layer -6: Unified 3D Night Ocean, Breaking Waves, Lacy Foam & Moonlit Sandy Beach
    this.oceanGeo = createAdaptiveCoastalGeometry();
    this.oceanMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: BEACH_OCEAN_VERTEX_SHADER,
      fragmentShader: BEACH_OCEAN_FRAGMENT_SHADER,
      uniforms: {
        uHorizon: { value: NIGHT_HORIZON.clone() },
        uZenith: { value: NIGHT_ZENITH.clone() },
        uLightDir: { value: NIGHT_MOON_DIR.clone() },
        uLightColor: { value: NIGHT_MOON_COLOR.clone() },
        uAmbUp: { value: NIGHT_AMB_UP.clone() },
        uAmbDown: { value: NIGHT_AMB_DOWN.clone() },
        uScenarioTime: { value: 0 },
        uOceanFoamTex: { value: this.oceanFoamTex },
        uLightPos: { value: lightPosUniform },
        uLightColorFw: { value: lightColorUniform },
        uLightMeta: { value: sharedLightMeta },
        uLightCount: sharedLightCount,
        uReflSharpTex: resolvedPlanar.uReflSharpTex,
        uReflBlurTex: resolvedPlanar.uReflBlurTex,
        uReflViewProj: resolvedPlanar.uReflViewProj,
        uReflUvScale: resolvedPlanar.uReflUvScale,
        uHasReflTex: resolvedPlanar.uHasReflTex,
      },
      side: THREE.FrontSide,
      depthTest: true,
      depthWrite: true,
      transparent: false,
    });
    this.oceanMesh = new THREE.Mesh(this.oceanGeo, this.oceanMat);
    this.oceanMesh.renderOrder = -6;
    this.oceanMesh.frustumCulled = false;
    this.group.add(this.oceanMesh);
  }

  public getObject3D(): THREE.Group {
    return this.group;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.group.visible = visible;
  }

  public setCloudSteps(steps: number): void {
    const clamped = Math.max(
      SONORA_CLOUDS.minSteps,
      Math.min(SONORA_CLOUDS.steps, Math.round(steps))
    );
    if (this.cloudSteps !== clamped) {
      this.cloudSteps = clamped;
      this.skyMat.uniforms.uCloudSteps.value = clamped;
    }
  }

  public getCloudSteps(): number {
    return this.cloudSteps;
  }

  /**
   * Feature 018: projects the current dynamic lights onto the cloud deck for
   * this frame's camera position. Called once per frame by SceneRenderer.render()
   * while "Praia à Noite" is active. Pure/stateless (no temporal accumulation),
   * zero-allocation and deterministic — scrubbing reproduces identical output.
   * When no dynamic light is active, uCloudLightCount returns cleanly to 0.
   */
  public syncCloudLights(cameraPos: THREE.Vector3): void {
    this.cloudLightProjector.project(
      cameraPos,
      this.fwLightPos,
      this.fwLightColor,
      this.fwLightMeta,
      this.fwLightCount.value
    );
  }

  public update(dt: number, emaDtMs?: number): void {
    if (!this.visible) return;
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.scenarioTime += safeDt;
    this.skyMat.uniforms.uScenarioTime.value = this.scenarioTime;
    this.oceanMat.uniforms.uScenarioTime.value = this.scenarioTime;

    // Gentle adaptive raymarch quality scaling for modest GPUs (SC-003)
    if (emaDtMs !== undefined && Number.isFinite(emaDtMs)) {
      if (emaDtMs > 28 && this.cloudSteps > SONORA_CLOUDS.minSteps) {
        this.slowFrameAccum += safeDt;
        this.fastFrameAccum = 0;
        if (this.slowFrameAccum >= 1.2) {
          this.cloudSteps = Math.max(SONORA_CLOUDS.minSteps, this.cloudSteps - 4);
          this.skyMat.uniforms.uCloudSteps.value = this.cloudSteps;
          this.slowFrameAccum = 0;
        }
      } else if (emaDtMs < 18 && this.cloudSteps < SONORA_CLOUDS.steps) {
        this.fastFrameAccum += safeDt;
        this.slowFrameAccum = 0;
        if (this.fastFrameAccum >= 2.5) {
          this.cloudSteps = Math.min(SONORA_CLOUDS.steps, this.cloudSteps + 4);
          this.skyMat.uniforms.uCloudSteps.value = this.cloudSteps;
          this.fastFrameAccum = 0;
        }
      } else {
        this.slowFrameAccum = 0;
        this.fastFrameAccum = 0;
      }
    }
  }

  public dispose(): void {
    this.cloudNoise3D.dispose();
    this.oceanFoamTex.dispose();
    this.fallbackReflTex?.dispose();
    this.skyGeo.dispose();
    this.skyMat.dispose();
    this.oceanGeo.dispose();
    this.oceanMat.dispose();
  }
}
