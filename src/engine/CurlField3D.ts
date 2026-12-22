import * as THREE from 'three';

export const CURL_GRID_SIZE = 32;
export const CURL_EPS = 0.01;
export const CURL_SPATIAL_FREQ = 0.085;
export const CURL_TIME_SPEED = 0.18;

let cachedDefaultCurl32: Float32Array | null = null;

export class CurlField3D {
  public readonly gridSize: number;
  private readonly data: Float32Array;
  private readonly mask: number;
  private readonly strideY: number;
  private readonly strideZ: number;

  constructor(gridSize = CURL_GRID_SIZE) {
    this.gridSize = gridSize;
    this.mask = (gridSize & (gridSize - 1)) === 0 ? gridSize - 1 : 0;
    this.strideY = gridSize * 3;
    this.strideZ = gridSize * gridSize * 3;
    if (gridSize === CURL_GRID_SIZE && cachedDefaultCurl32) {
      this.data = cachedDefaultCurl32;
      return;
    }
    this.data = new Float32Array(gridSize * gridSize * gridSize * 3);
    this.bake();
    if (gridSize === CURL_GRID_SIZE) {
      cachedDefaultCurl32 = this.data;
    }
  }

  private potentialX(x: number, y: number, z: number): number {
    const p = (Math.PI * 2) / this.gridSize;
    const ax = x * p;
    const ay = y * p;
    const az = z * p;
    return Math.sin(ay * 2.0 + Math.cos(az * 3.0)) + 0.5 * Math.cos(az * 4.0 - ax * 2.0);
  }

  private potentialY(x: number, y: number, z: number): number {
    const p = (Math.PI * 2) / this.gridSize;
    const ax = x * p;
    const ay = y * p;
    const az = z * p;
    return Math.sin(az * 2.0 + Math.cos(ax * 3.0)) + 0.5 * Math.cos(ax * 4.0 - ay * 2.0);
  }

  private potentialZ(x: number, y: number, z: number): number {
    const p = (Math.PI * 2) / this.gridSize;
    const ax = x * p;
    const ay = y * p;
    const az = z * p;
    return Math.sin(ax * 2.0 + Math.cos(ay * 3.0)) + 0.5 * Math.cos(ay * 4.0 - az * 2.0);
  }

  private bake(): void {
    const N = this.gridSize;
    const eps = CURL_EPS;
    const inv2Eps = 1.0 / (2.0 * eps);
    let magSum = 0;

    for (let z = 0; z < N; z++) {
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          // Exact divergence-free curl: (dPz/dy - dPy/dz, dPx/dz - dPz/dx, dPy/dx - dPx/dy)
          const dPz_dy =
            (this.potentialZ(x, y + eps, z) - this.potentialZ(x, y - eps, z)) * inv2Eps;
          const dPy_dz =
            (this.potentialY(x, y, z + eps) - this.potentialY(x, y, z - eps)) * inv2Eps;

          const dPx_dz =
            (this.potentialX(x, y, z + eps) - this.potentialX(x, y, z - eps)) * inv2Eps;
          const dPz_dx =
            (this.potentialZ(x + eps, y, z) - this.potentialZ(x - eps, y, z)) * inv2Eps;

          const dPy_dx =
            (this.potentialY(x + eps, y, z) - this.potentialY(x - eps, y, z)) * inv2Eps;
          const dPx_dy =
            (this.potentialX(x, y + eps, z) - this.potentialX(x, y - eps, z)) * inv2Eps;

          const cx = dPz_dy - dPy_dz;
          const cy = dPx_dz - dPz_dx;
          const cz = dPy_dx - dPx_dy;

          const idx = ((z * N + y) * N + x) * 3;
          this.data[idx] = cx;
          this.data[idx + 1] = cy;
          this.data[idx + 2] = cz;
          magSum += Math.sqrt(cx * cx + cy * cy + cz * cz);
        }
      }
    }

    const avgMag = magSum / (N * N * N);
    const invAvg = avgMag > 1e-6 ? 1.0 / avgMag : 1.0;
    for (let i = 0; i < this.data.length; i++) {
      this.data[i] *= invAvg;
    }
  }

  public getData(): Float32Array {
    return this.data;
  }

  /** Periodic trilinear lookup — ZERO heap allocations */
  public sample(
    wx: number,
    wy: number,
    wz: number,
    time: number,
    out: Float32Array
  ): void {
    const N = this.gridSize;
    const tShift = time * CURL_TIME_SPEED;
    const ux = wx * CURL_SPATIAL_FREQ + tShift;
    const uy = wy * CURL_SPATIAL_FREQ;
    const uz = wz * CURL_SPATIAL_FREQ - tShift * 0.6;

    const ix = Math.floor(ux);
    const iy = Math.floor(uy);
    const iz = Math.floor(uz);
    const tx = ux - ix;
    const ty = uy - iy;
    const tz = uz - iz;

    let x0: number;
    let y0: number;
    let z0: number;
    let x1: number;
    let y1: number;
    let z1: number;
    const mask = this.mask;
    if (mask > 0) {
      x0 = ix & mask;
      y0 = iy & mask;
      z0 = iz & mask;
      x1 = (x0 + 1) & mask;
      y1 = (y0 + 1) & mask;
      z1 = (z0 + 1) & mask;
    } else {
      x0 = ((ix % N) + N) % N;
      y0 = ((iy % N) + N) % N;
      z0 = ((iz % N) + N) % N;
      x1 = (x0 + 1) % N;
      y1 = (y0 + 1) % N;
      z1 = (z0 + 1) % N;
    }

    const ox = 1.0 - tx;
    const oy = 1.0 - ty;
    const oz = 1.0 - tz;

    const d = this.data;
    const sy = this.strideY;
    const sz = this.strideZ;
    const x03 = x0 * 3;
    const x13 = x1 * 3;
    const y0s = y0 * sy;
    const y1s = y1 * sy;
    const z0s = z0 * sz;
    const z1s = z1 * sz;

    const i000 = z0s + y0s + x03;
    const i100 = z0s + y0s + x13;
    const i010 = z0s + y1s + x03;
    const i110 = z0s + y1s + x13;
    const i001 = z1s + y0s + x03;
    const i101 = z1s + y0s + x13;
    const i011 = z1s + y1s + x03;
    const i111 = z1s + y1s + x13;

    const oyoz = oy * oz;
    const tyoz = ty * oz;
    const oytz = oy * tz;
    const tytz = ty * tz;

    let w = ox * oyoz;
    let rx = d[i000] * w;
    let ry = d[i000 + 1] * w;
    let rz = d[i000 + 2] * w;

    w = tx * oyoz;
    rx += d[i100] * w;
    ry += d[i100 + 1] * w;
    rz += d[i100 + 2] * w;

    w = ox * tyoz;
    rx += d[i010] * w;
    ry += d[i010 + 1] * w;
    rz += d[i010 + 2] * w;

    w = tx * tyoz;
    rx += d[i110] * w;
    ry += d[i110 + 1] * w;
    rz += d[i110 + 2] * w;

    w = ox * oytz;
    rx += d[i001] * w;
    ry += d[i001 + 1] * w;
    rz += d[i001 + 2] * w;

    w = tx * oytz;
    rx += d[i101] * w;
    ry += d[i101 + 1] * w;
    rz += d[i101 + 2] * w;

    w = ox * tytz;
    rx += d[i011] * w;
    ry += d[i011 + 1] * w;
    rz += d[i011 + 2] * w;

    w = tx * tytz;
    out[0] = rx + d[i111] * w;
    out[1] = ry + d[i111 + 1] * w;
    out[2] = rz + d[i111 + 2] * w;
  }

  public createData3DTexture(): THREE.Data3DTexture {
    const N = this.gridSize;
    const rgba = new Float32Array(N * N * N * 4);
    for (let i = 0, j = 0; i < N * N * N * 3; i += 3, j += 4) {
      rgba[j] = this.data[i];
      rgba[j + 1] = this.data[i + 1];
      rgba[j + 2] = this.data[i + 2];
      rgba[j + 3] = 1.0;
    }
    const tex = new THREE.Data3DTexture(rgba, N, N, N);
    tex.format = THREE.RGBAFormat;
    tex.type = THREE.FloatType;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.wrapR = THREE.RepeatWrapping;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    return tex;
  }
}
