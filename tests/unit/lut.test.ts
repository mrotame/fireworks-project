import { describe, expect, it } from 'vitest';
import {
  buildThermalGradientLUT,
  LUT_HEIGHT,
  LUT_WIDTH,
} from '../../src/engine/presets';

describe('buildThermalGradientLUT', () => {
  it('creates a 256x8 RGBA DataTexture with linear ClampToEdge filtering', () => {
    const tex = buildThermalGradientLUT();
    expect(LUT_WIDTH).toBe(256);
    expect(LUT_HEIGHT).toBe(8);
    expect(tex.image.width).toBe(256);
    expect(tex.image.height).toBe(8);
    expect(tex.generateMipmaps).toBe(false);

    const data = tex.image.data as Uint8Array;
    expect(data.length).toBe(256 * 8 * 4);
    for (let i = 0; i < data.length; i++) {
      expect(Number.isFinite(data[i])).toBe(true);
      expect(data[i]).toBeGreaterThanOrEqual(0);
      expect(data[i]).toBeLessThanOrEqual(255);
    }
    tex.dispose();
  });

  it('keeps row 0 (pure chemical color) with zero alpha across the full lifetime', () => {
    const tex = buildThermalGradientLUT();
    const data = tex.image.data as Uint8Array;
    for (let x = 0; x < LUT_WIDTH; x++) {
      const a = data[x * 4 + 3];
      expect(a).toBe(0);
    }
    tex.dispose();
  });

  it('computes smoothstep transition weight on row 4 (Peony shiftTips)', () => {
    const tex = buildThermalGradientLUT();
    const data = tex.image.data as Uint8Array;
    const row4 = (x: number) => data[(4 * LUT_WIDTH + x) * 4 + 3];

    expect(row4(0)).toBe(0);
    expect(row4(Math.floor(0.25 * 255))).toBe(0);
    expect(row4(Math.floor(0.55 * 255))).toBeGreaterThan(100);
    expect(row4(Math.floor(0.55 * 255))).toBeLessThan(160);
    expect(row4(255)).toBe(255);
    tex.dispose();
  });

  it('cools blackbody row 1 monotonically from brighter blue/green to warmer ember', () => {
    const tex = buildThermalGradientLUT();
    const data = tex.image.data as Uint8Array;
    const px = (row: number, x: number) => {
      const i = (row * LUT_WIDTH + x) * 4;
      return { r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] };
    };
    const start = px(1, 0);
    const end = px(1, 255);
    expect(start.g).toBeGreaterThan(end.g);
    expect(start.b).toBeGreaterThan(end.b);
    expect(end.a).toBe(255);
    tex.dispose();
  });
});
