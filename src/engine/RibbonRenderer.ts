import * as THREE from 'three';
import { RIBBON_FRAGMENT_SHADER, RIBBON_VERTEX_SHADER } from './shaders';

export const MAX_RIBBONS = 1200;
export const RIBBON_NODES = 14;
export const SAMPLE_INTERVAL = 0.025;

export class RibbonRenderer {
  public readonly mesh: THREE.Mesh;
  public activeCount = 0;

  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.ShaderMaterial;

  private readonly nodePos = new Float32Array(MAX_RIBBONS * RIBBON_NODES * 3);
  private readonly head = new Uint8Array(MAX_RIBBONS);
  private readonly sampleAccum = new Float32Array(MAX_RIBBONS);
  private readonly active = new Uint8Array(MAX_RIBBONS);
  private readonly colR = new Float32Array(MAX_RIBBONS);
  private readonly colG = new Float32Array(MAX_RIBBONS);
  private readonly colB = new Float32Array(MAX_RIBBONS);
  private readonly width = new Float32Array(MAX_RIBBONS);
  private readonly curveId = new Uint8Array(MAX_RIBBONS);

  private readonly freeList = new Int16Array(MAX_RIBBONS);
  private freeTop = MAX_RIBBONS;

  // Per-vertex dynamic attributes: MAX_RIBBONS * RIBBON_NODES * 2 vertices
  private readonly currPosArr: Float32Array;
  private readonly prevPosArr: Float32Array;
  private readonly nextPosArr: Float32Array;
  private readonly colorArr: Float32Array;
  private readonly sideAgeArr: Float32Array;
  private readonly widthCurveArr: Float32Array;

  private readonly currPosAttr: THREE.BufferAttribute;
  private readonly prevPosAttr: THREE.BufferAttribute;
  private readonly nextPosAttr: THREE.BufferAttribute;
  private readonly colorAttr: THREE.BufferAttribute;
  private readonly sideAgeAttr: THREE.BufferAttribute;
  private readonly widthCurveAttr: THREE.BufferAttribute;

  constructor(lutTex: THREE.DataTexture, invFocal: number, viewportHeight: number) {
    for (let i = 0; i < MAX_RIBBONS; i++) {
      this.freeList[i] = MAX_RIBBONS - 1 - i;
    }

    const totalVerts = MAX_RIBBONS * RIBBON_NODES * 2;
    this.currPosArr = new Float32Array(totalVerts * 3);
    this.prevPosArr = new Float32Array(totalVerts * 3);
    this.nextPosArr = new Float32Array(totalVerts * 3);
    this.colorArr = new Float32Array(totalVerts * 3);
    this.sideAgeArr = new Float32Array(totalVerts * 2);
    this.widthCurveArr = new Float32Array(totalVerts * 2);

    // Pre-fill constant side/age layout
    for (let r = 0; r < MAX_RIBBONS; r++) {
      for (let n = 0; n < RIBBON_NODES; n++) {
        const ageT = n / (RIBBON_NODES - 1);
        const v0 = (r * RIBBON_NODES + n) * 2;
        this.sideAgeArr[v0 * 2] = -1;
        this.sideAgeArr[v0 * 2 + 1] = ageT;
        this.sideAgeArr[(v0 + 1) * 2] = 1;
        this.sideAgeArr[(v0 + 1) * 2 + 1] = ageT;
      }
    }

    const indices = new Uint32Array(MAX_RIBBONS * (RIBBON_NODES - 1) * 6);
    let idxPtr = 0;
    for (let r = 0; r < MAX_RIBBONS; r++) {
      const baseV = r * RIBBON_NODES * 2;
      for (let n = 0; n < RIBBON_NODES - 1; n++) {
        const a = baseV + n * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices[idxPtr++] = a;
        indices[idxPtr++] = b;
        indices[idxPtr++] = c;
        indices[idxPtr++] = b;
        indices[idxPtr++] = d;
        indices[idxPtr++] = c;
      }
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.currPosArr, 3)); // bounding stub
    this.currPosAttr = new THREE.BufferAttribute(this.currPosArr, 3).setUsage(THREE.DynamicDrawUsage);
    this.prevPosAttr = new THREE.BufferAttribute(this.prevPosArr, 3).setUsage(THREE.DynamicDrawUsage);
    this.nextPosAttr = new THREE.BufferAttribute(this.nextPosArr, 3).setUsage(THREE.DynamicDrawUsage);
    this.colorAttr = new THREE.BufferAttribute(this.colorArr, 3).setUsage(THREE.DynamicDrawUsage);
    this.sideAgeAttr = new THREE.BufferAttribute(this.sideAgeArr, 2);
    this.widthCurveAttr = new THREE.BufferAttribute(this.widthCurveArr, 2).setUsage(THREE.DynamicDrawUsage);

    this.geo.setAttribute('aCurrPos', this.currPosAttr);
    this.geo.setAttribute('aPrevPos', this.prevPosAttr);
    this.geo.setAttribute('aNextPos', this.nextPosAttr);
    this.geo.setAttribute('aColor', this.colorAttr);
    this.geo.setAttribute('aSideAndAge', this.sideAgeAttr);
    this.geo.setAttribute('aWidthCurve', this.widthCurveAttr);
    this.geo.setIndex(new THREE.BufferAttribute(indices, 1));

    this.mat = new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERTEX_SHADER,
      fragmentShader: RIBBON_FRAGMENT_SHADER,
      uniforms: {
        uGradientLUT: { value: lutTex },
        uInvFocal: { value: invFocal },
        uViewportHeight: { value: viewportHeight },
        uWaterEnabled: { value: 0 },
        uWaterY: { value: -2.0 },
        uSoftScale: { value: 0.35 },
        uFireworkColorAdjust: { value: new THREE.Vector3(1, 1, 1) },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  public setViewportHeight(h: number): void {
    this.mat.uniforms.uViewportHeight.value = h;
  }

  public setInvFocal(invFocal: number): void {
    this.mat.uniforms.uInvFocal.value = invFocal;
  }

  public setWaterEnabled(enabled: boolean, waterY: number, softScale: number): void {
    this.mat.uniforms.uWaterEnabled.value = enabled ? 1.0 : 0.0;
    this.mat.uniforms.uWaterY.value = waterY;
    this.mat.uniforms.uSoftScale.value = softScale;
  }

  public isWaterEnabled(): boolean {
    return (this.mat.uniforms.uWaterEnabled.value as number) > 0.5;
  }

  public setDepthTestEnabled(enabled: boolean): void {
    this.mat.depthTest = enabled;
  }

  public setFireworkColorAdjust(adjust: THREE.Vector3): void {
    (this.mat.uniforms.uFireworkColorAdjust.value as THREE.Vector3).copy(adjust);
  }

  public isDepthTestEnabled(): boolean {
    return this.mat.depthTest;
  }

  public allocate(
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    width: number,
    curveId: number
  ): number {
    if (this.freeTop === 0) return -1;
    const id = this.freeList[--this.freeTop];
    const base = id * RIBBON_NODES * 3;
    // CRITICAL: fill ALL 14 nodes with initial position (x, y, z)
    // to prevent streak artifacts crossing the sky on recycle!
    for (let n = 0; n < RIBBON_NODES; n++) {
      const o = base + n * 3;
      this.nodePos[o] = x;
      this.nodePos[o + 1] = y;
      this.nodePos[o + 2] = z;
    }
    this.head[id] = 0;
    this.sampleAccum[id] = 0;
    this.active[id] = 1;
    this.colR[id] = r;
    this.colG[id] = g;
    this.colB[id] = b;
    this.width[id] = width;
    this.curveId[id] = curveId;
    this.activeCount++;
    return id;
  }

  public pushSample(id: number, x: number, y: number, z: number, dt: number): void {
    if (id < 0 || !this.active[id]) return;
    const base = id * RIBBON_NODES * 3;
    const h = this.head[id];
    const ho = base + h * 3;
    this.nodePos[ho] = x;
    this.nodePos[ho + 1] = y;
    this.nodePos[ho + 2] = z;

    this.sampleAccum[id] += dt;
    if (this.sampleAccum[id] >= SAMPLE_INTERVAL) {
      this.sampleAccum[id] -= SAMPLE_INTERVAL;
      const nextHead = (h + 1) % RIBBON_NODES;
      this.head[id] = nextHead;
      const no = base + nextHead * 3;
      this.nodePos[no] = x;
      this.nodePos[no + 1] = y;
      this.nodePos[no + 2] = z;
    }
  }

  public release(id: number): void {
    if (id < 0 || id >= MAX_RIBBONS || !this.active[id]) return;
    this.active[id] = 0;
    this.width[id] = 0;
    this.activeCount--;
    this.freeList[this.freeTop++] = id;
  }

  public writeGpuBuffers(): void {
    if (this.activeCount === 0 && this.freeTop === MAX_RIBBONS) {
      this.geo.setDrawRange(0, 0);
      return;
    }

    let maxActiveRibbon = -1;
    const np = this.nodePos;
    const cp = this.currPosArr;
    const pp = this.prevPosArr;
    const xp = this.nextPosArr;
    const ca = this.colorArr;
    const wc = this.widthCurveArr;

    for (let r = 0; r < MAX_RIBBONS; r++) {
      const baseV = r * RIBBON_NODES * 2;
      if (!this.active[r]) {
        // Zero width collapses unused ribbon verts safely
        for (let n = 0; n < RIBBON_NODES; n++) {
          const wIdx = (baseV + n * 2) * 2;
          wc[wIdx] = 0;
          wc[wIdx + 2] = 0;
        }
        continue;
      }

      if (r > maxActiveRibbon) maxActiveRibbon = r;
      const baseN = r * RIBBON_NODES * 3;
      const h = this.head[r];
      const cr = this.colR[r];
      const cg = this.colG[r];
      const cb = this.colB[r];
      const rw = this.width[r];
      const curveY = (this.curveId[r] + 0.5) / 8.0;

      for (let n = 0; n < RIBBON_NODES; n++) {
        const curSlot = (h - n + RIBBON_NODES) % RIBBON_NODES;
        const prvSlot = (h - Math.max(0, n - 1) + RIBBON_NODES) % RIBBON_NODES;
        const nxtSlot = (h - Math.min(RIBBON_NODES - 1, n + 1) + RIBBON_NODES) % RIBBON_NODES;

        const cO = baseN + curSlot * 3;
        const pO = baseN + prvSlot * 3;
        const xO = baseN + nxtSlot * 3;

        const cx = np[cO]; const cy = np[cO + 1]; const cz = np[cO + 2];
        const px = np[pO]; const py = np[pO + 1]; const pz = np[pO + 2];
        const xx = np[xO]; const xy = np[xO + 1]; const xz = np[xO + 2];

        for (let s = 0; s < 2; s++) {
          const v = baseV + n * 2 + s;
          const v3 = v * 3;
          const v2 = v * 2;
          cp[v3] = cx; cp[v3 + 1] = cy; cp[v3 + 2] = cz;
          pp[v3] = px; pp[v3 + 1] = py; pp[v3 + 2] = pz;
          xp[v3] = xx; xp[v3 + 1] = xy; xp[v3 + 2] = xz;
          ca[v3] = cr; ca[v3 + 1] = cg; ca[v3 + 2] = cb;
          wc[v2] = rw; wc[v2 + 1] = curveY;
        }
      }
    }

    const usedRibbons = maxActiveRibbon + 1;
    if (usedRibbons <= 0) {
      this.geo.setDrawRange(0, 0);
      return;
    }

    const vertCount = usedRibbons * RIBBON_NODES * 2;
    this.geo.setDrawRange(0, usedRibbons * (RIBBON_NODES - 1) * 6);

    this.currPosAttr.clearUpdateRanges();
    this.currPosAttr.addUpdateRange(0, vertCount * 3);
    this.currPosAttr.needsUpdate = true;

    this.prevPosAttr.clearUpdateRanges();
    this.prevPosAttr.addUpdateRange(0, vertCount * 3);
    this.prevPosAttr.needsUpdate = true;

    this.nextPosAttr.clearUpdateRanges();
    this.nextPosAttr.addUpdateRange(0, vertCount * 3);
    this.nextPosAttr.needsUpdate = true;

    this.colorAttr.clearUpdateRanges();
    this.colorAttr.addUpdateRange(0, vertCount * 3);
    this.colorAttr.needsUpdate = true;

    this.widthCurveAttr.clearUpdateRanges();
    this.widthCurveAttr.addUpdateRange(0, vertCount * 2);
    this.widthCurveAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
