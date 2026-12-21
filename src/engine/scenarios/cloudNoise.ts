// Tileable 3D Perlin-Worley volumetric cloud noise (adapted from Sonora's Voxel Dreamscape sky).
// Pure TypeScript (no Three.js, no DOM), 100% deterministic.
// Two channels per voxel (RG8), periodic over the 3D cube so texture repeats seamlessly in 360°:
// - R: Perlin-Worley (gradient-noise FBM eroded by inverted cellular noise) for billowy cloud shapes.
// - G: Higher-frequency inverted cellular FBM for crisp 3D edge erosion.

export const CLOUD_NOISE_SIZE = 64;

function hash(x: number, y: number, z: number, salt: number): number {
  let h =
    Math.imul(x, 0x8da6b343) ^
    Math.imul(y, 0xd8163841) ^
    Math.imul(z, 0xcb1ab31f) ^
    Math.imul(salt, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

const GRAD_X = new Int8Array([1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0]);
const GRAD_Y = new Int8Array([1, 1, -1, -1, 0, 0, 0, 0, 1, -1, 1, -1]);
const GRAD_Z = new Int8Array([0, 0, 0, 0, 1, 1, -1, -1, 1, 1, -1, -1]);

/** Precomputed gradient index table for a power-of-2 lattice period `p`. */
function buildGradGrid(p: number, salt: number): Uint8Array {
  const grid = new Uint8Array(p * p * p);
  let idx = 0;
  for (let z = 0; z < p; z++) {
    for (let y = 0; y < p; y++) {
      for (let x = 0; x < p; x++) {
        grid[idx++] = Math.floor(hash(x, y, z, salt) * 12);
      }
    }
  }
  return grid;
}

/** Fast periodic 3D gradient noise for power-of-2 period `p` using precomputed lattice. */
function perlinFast(
  x: number,
  y: number,
  z: number,
  p: number,
  mask: number,
  grid: Uint8Array
): number {
  const sx = x * p;
  const sy = y * p;
  const sz = z * p;
  const ix = sx | 0;
  const iy = sy | 0;
  const iz = sz | 0;
  const fx = sx - ix;
  const fy = sy - iy;
  const fz = sz - iz;

  const x0 = ix & mask;
  const x1 = (ix + 1) & mask;
  const y0 = (iy & mask) * p;
  const y1 = ((iy + 1) & mask) * p;
  const z0 = (iz & mask) * p * p;
  const z1 = ((iz + 1) & mask) * p * p;

  const g000 = grid[x0 + y0 + z0]!;
  const g100 = grid[x1 + y0 + z0]!;
  const g010 = grid[x0 + y1 + z0]!;
  const g110 = grid[x1 + y1 + z0]!;
  const g001 = grid[x0 + y0 + z1]!;
  const g101 = grid[x1 + y0 + z1]!;
  const g011 = grid[x0 + y1 + z1]!;
  const g111 = grid[x1 + y1 + z1]!;

  const fx1 = fx - 1;
  const fy1 = fy - 1;
  const fz1 = fz - 1;

  const d000 = GRAD_X[g000]! * fx + GRAD_Y[g000]! * fy + GRAD_Z[g000]! * fz;
  const d100 = GRAD_X[g100]! * fx1 + GRAD_Y[g100]! * fy + GRAD_Z[g100]! * fz;
  const d010 = GRAD_X[g010]! * fx + GRAD_Y[g010]! * fy1 + GRAD_Z[g010]! * fz;
  const d110 = GRAD_X[g110]! * fx1 + GRAD_Y[g110]! * fy1 + GRAD_Z[g110]! * fz;
  const d001 = GRAD_X[g001]! * fx + GRAD_Y[g001]! * fy + GRAD_Z[g001]! * fz1;
  const d101 = GRAD_X[g101]! * fx1 + GRAD_Y[g101]! * fy + GRAD_Z[g101]! * fz1;
  const d011 = GRAD_X[g011]! * fx + GRAD_Y[g011]! * fy1 + GRAD_Z[g011]! * fz1;
  const d111 = GRAD_X[g111]! * fx1 + GRAD_Y[g111]! * fy1 + GRAD_Z[g111]! * fz1;

  const u = fade(fx);
  const v = fade(fy);
  const w = fade(fz);

  const x00 = d000 + (d100 - d000) * u;
  const x10 = d010 + (d110 - d010) * u;
  const x01 = d001 + (d101 - d001) * u;
  const x11 = d011 + (d111 - d011) * u;

  const y0v = x00 + (x10 - x00) * v;
  const y1v = x01 + (x11 - x01) * v;
  return y0v + (y1v - y0v) * w;
}

function featurePoints(c: number, salt: number): Float32Array {
  const pts = new Float32Array(c * c * c * 3);
  for (let z = 0; z < c; z++) {
    for (let y = 0; y < c; y++) {
      for (let x = 0; x < c; x++) {
        const i = (x + c * (y + c * z)) * 3;
        pts[i] = hash(x, y, z, salt);
        pts[i + 1] = hash(x, y, z, salt + 1);
        pts[i + 2] = hash(x, y, z, salt + 2);
      }
    }
  }
  return pts;
}

function worleyFast(
  x: number,
  y: number,
  z: number,
  c: number,
  mask: number,
  pts: Float32Array
): number {
  const sx = x * c;
  const sy = y * c;
  const sz = z * c;
  const ix = sx | 0;
  const iy = sy | 0;
  const iz = sz | 0;
  let best = 9;
  const c2 = c * c;

  for (let dz = -1; dz <= 1; dz++) {
    const cz = iz + dz;
    const wz = (cz & mask) * c2;
    const baseZ = cz - sz;
    for (let dy = -1; dy <= 1; dy++) {
      const cy = iy + dy;
      const wyz = wz + (cy & mask) * c;
      const baseY = cy - sy;
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const i = (wyz + (cx & mask)) * 3;
        const ex = cx - sx + pts[i]!;
        const ey = baseY + pts[i + 1]!;
        const ez = baseZ + pts[i + 2]!;
        const d = ex * ex + ey * ey + ez * ez;
        if (d < best) best = d;
      }
    }
  }
  return best >= 1 ? 1 : Math.sqrt(best);
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const remap = (v: number, lo: number, hi: number): number =>
  clamp01((v - lo) / Math.max(hi - lo, 1e-6));

/**
 * Generates RG Uint8 bytes of a `size^3` periodic 3D Perlin-Worley volume,
 * stretched to 1st..99th percentile so cloud coverage thresholds span the full [0..1] range.
 */
export function buildCloudNoise(size = CLOUD_NOISE_SIZE): Uint8Array<ArrayBuffer> {
  const n = size * size * size;
  const raw = new Float32Array(n * 2);

  const g4 = buildGradGrid(4, 3);
  const g8 = buildGradGrid(8, 5);
  const g16 = buildGradGrid(16, 7);

  const w4 = featurePoints(4, 11);
  const w8 = featurePoints(8, 23);
  const w16 = featurePoints(16, 37);
  const w32 = featurePoints(32, 53);

  const invSize = 1 / size;
  let o = 0;

  for (let k = 0; k < size; k++) {
    const z = k * invSize;
    for (let j = 0; j < size; j++) {
      const y = j * invSize;
      for (let i = 0; i < size; i++) {
        const x = i * invSize;
        const p =
          0.5 +
          0.5 *
            (perlinFast(x, y, z, 4, 3, g4) * 0.6 +
              perlinFast(x, y, z, 8, 7, g8) * 0.3 +
              perlinFast(x, y, z, 16, 15, g16) * 0.15);

        const f4 = worleyFast(x, y, z, 4, 3, w4);
        const f8 = worleyFast(x, y, z, 8, 7, w8);
        const f16 = worleyFast(x, y, z, 16, 15, w16);
        const f32 = worleyFast(x, y, z, 32, 31, w32);

        const cells = 1 - (f4 * 0.625 + f8 * 0.25 + f16 * 0.125);
        raw[o++] = remap(p, -(1 - cells) * 0.9, 1);
        raw[o++] = 1 - (f8 * 0.625 + f16 * 0.25 + f32 * 0.125);
      }
    }
  }

  const out = new Uint8Array(n * 2);
  const values = new Float32Array(n);
  for (let c = 0; c < 2; c++) {
    for (let i = 0; i < n; i++) values[i] = raw[i * 2 + c]!;
    values.sort();
    const lo = values[Math.floor(n * 0.01)]!;
    const hi = values[Math.floor(n * 0.99)]!;
    for (let i = 0; i < n; i++) {
      out[i * 2 + c] = Math.round(remap(raw[i * 2 + c]!, lo, hi) * 255);
    }
  }
  return out;
}
