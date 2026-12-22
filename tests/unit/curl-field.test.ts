import { describe, expect, it } from 'vitest';
import {
  CURL_GRID_SIZE,
  CURL_SPATIAL_FREQ,
  CurlField3D,
} from '../../src/engine/CurlField3D';

describe('CurlField3D (M6)', () => {
  it('bakes a normalized 32^3 divergence-free vector field with zero NaN', () => {
    const field = new CurlField3D(CURL_GRID_SIZE);
    const data = field.getData();
    const N = field.gridSize;
    expect(data.length).toBe(N * N * N * 3);

    let magSum = 0;
    let nonFiniteCount = 0;
    for (let i = 0; i < data.length; i += 3) {
      const vx = data[i];
      const vy = data[i + 1];
      const vz = data[i + 2];
      if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) {
        nonFiniteCount++;
      }
      magSum += Math.sqrt(vx * vx + vy * vy + vz * vz);
    }
    expect(nonFiniteCount).toBe(0);
    expect(magSum / (N * N * N)).toBeCloseTo(1.0, 2);

    // Check discrete central-difference divergence across interior cells
    let divSum = 0;
    let count = 0;
    const at = (x: number, y: number, z: number, c: number) =>
      data[((z * N + y) * N + x) * 3 + c];

    for (let z = 1; z < N - 1; z += 2) {
      for (let y = 1; y < N - 1; y += 2) {
        for (let x = 1; x < N - 1; x += 2) {
          const dVx = (at(x + 1, y, z, 0) - at(x - 1, y, z, 0)) * 0.5;
          const dVy = (at(x, y + 1, z, 1) - at(x, y - 1, z, 1)) * 0.5;
          const dVz = (at(x, y, z + 1, 2) - at(x, y, z - 1, 2)) * 0.5;
          divSum += Math.abs(dVx + dVy + dVz);
          count++;
        }
      }
    }
    expect(divSum / count).toBeLessThan(0.05);
  });

  it('samples periodically, smoothly (trilinear), and scrolls with time', () => {
    const field = new CurlField3D();
    const outA = new Float32Array(3);
    const outB = new Float32Array(3);
    const periodWorld = field.gridSize / CURL_SPATIAL_FREQ;

    field.sample(5.2, 18.7, -3.4, 0, outA);
    field.sample(5.2 + periodWorld, 18.7, -3.4, 0, outB);
    expect(outA[0]).toBeCloseTo(outB[0], 4);
    expect(outA[1]).toBeCloseTo(outB[1], 4);
    expect(outA[2]).toBeCloseTo(outB[2], 4);

    // Temporal scroll must change the vector smoothly
    field.sample(5.2, 18.7, -3.4, 1.5, outB);
    const diff =
      Math.abs(outA[0] - outB[0]) +
      Math.abs(outA[1] - outB[1]) +
      Math.abs(outA[2] - outB[2]);
    expect(diff).toBeGreaterThan(0.05);
  });
});
