import * as THREE from 'three';

export const CURL_GRID_SIZE = 32;
export const CURL_EPS = 0.01;
export const CURL_SPATIAL_FREQ = 0.085;
export const CURL_TIME_SPEED = 0.18;

export class CurlField3D {
  public readonly gridSize: number;
  private readonly data: Float32Array;

  constructor(gridSize = CURL_GRID_SIZE) {
    this.gridSize = gridSize;
    this.data = new Float32Array(gridSize * gridSize * gridSize * 3);
    this.bake();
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
    const fx = (((wx * CURL_SPATIAL_FREQ + tShift) % N) + N) % N;
    const fy = (((wy * CURL_SPATIAL_FREQ) % N) + N) % N;
    const fz = (((wz * CURL_SPATIAL_FREQ - tShift * 0.6) % N) + N) % N;

    const x0 = Math.floor(fx) % N;
    const y0 = Math.floor(fy) % N;
    const z0 = Math.floor(fz) % N;
    const x1 = (x0 + 1) % N;
    const y1 = (y0 + 1) % N;
    const z1 = (z0 + 1) % N;

    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const tz = fz - Math.floor(fz);
    const ox = 1.0 - tx;
    const oy = 1.0 - ty;
    const oz = 1.0 - tz;

    const d = this.data;
    const i000 = ((z0 * N + y0) * N + x0) * 3;
    const i100 = ((z0 * N + y0) * N + x1) * 3;
    const i010 = ((z0 * N + y1) * N + x0) * 3;
    const i110 = ((z0 * N + y1) * N + x1) * 3;
    const i001 = ((z1 * N + y0) * N + x0) * 3;
    const i101 = ((z1 * N + y0) * N + x1) * 3;
    const i011 = ((z1 * N + y1) * N + x0) * 3;
    const i111 = ((z1 * N + y1) * N + x1) * 3;

    for (let c = 0; c < 3; c++) {
      const c00 = d[i000 + c] * ox + d[i100 + c] * tx;
      const c10 = d[i010 + c] * ox + d[i110 + c] * tx;
      const c01 = d[i001 + c] * ox + d[i101 + c] * tx;
      const c11 = d[i011 + c] * ox + d[i111 + c] * tx;
      const c0 = c00 * oy + c10 * ty;
      const c1 = c01 * oy + c11 * ty;
      out[c] = c0 * oz + c1 * tz;
    }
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
