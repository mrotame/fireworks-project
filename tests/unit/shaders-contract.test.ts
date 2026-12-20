import { describe, expect, it } from 'vitest';
import {
  GPU_SPARK_RENDER_FS,
  GPU_SPARK_RENDER_VS,
  RIBBON_FRAGMENT_SHADER,
  RIBBON_VERTEX_SHADER,
  SPARK_FRAGMENT_SHADER,
  SPARK_TF_VERTEX_SHADER,
} from '../../src/engine/shaders';

describe('GLSL shader contracts (B1, B2, B3, B8)', () => {
  it('declares explicit sampler3D precision in GLSL ES 3.00 Transform Feedback shader (B1)', () => {
    expect(SPARK_TF_VERTEX_SHADER).toContain('#version 300 es');
    expect(SPARK_TF_VERTEX_SHADER).toContain('sampler3D uCurlTex');
    expect(SPARK_TF_VERTEX_SHADER).toMatch(
      /(precision\s+highp\s+sampler3D\s*;|uniform\s+highp\s+sampler3D\s+uCurlTex\s*;)/
    );
  });

  it('normalizes CurlField3D lookup by uCurlGridSize to match CPU voxel scale (B2)', () => {
    expect(SPARK_TF_VERTEX_SHADER).toContain('uniform float uCurlGridSize;');
    expect(SPARK_TF_VERTEX_SHADER).toMatch(/\/\s*(?:max\(\s*)?uCurlGridSize/);
  });

  it('applies uniform water horizon fade in GPU-TF and Ribbon shaders (B8)', () => {
    expect(GPU_SPARK_RENDER_VS).toContain('out float vWorldY;');
    expect(GPU_SPARK_RENDER_FS).toContain('uniform float uWaterEnabled;');
    expect(GPU_SPARK_RENDER_FS).toContain('uniform float uWaterY;');
    expect(GPU_SPARK_RENDER_FS).toContain('uniform float uSoftScale;');
    expect(GPU_SPARK_RENDER_FS).toContain('smoothstep(0.0, uSoftScale, vWorldY - uWaterY)');

    expect(RIBBON_VERTEX_SHADER).toContain('varying float vWorldY;');
    expect(RIBBON_FRAGMENT_SHADER).toContain('uniform float uWaterEnabled;');
    expect(RIBBON_FRAGMENT_SHADER).toContain('uniform float uWaterY;');
    expect(RIBBON_FRAGMENT_SHADER).toContain('uniform float uSoftScale;');
    expect(RIBBON_FRAGMENT_SHADER).toContain('smoothstep(0.0, uSoftScale, vWorldY - uWaterY)');
  });

  it('mirrors widened champagne-gold complementary threshold in SPARK_FRAGMENT_SHADER (B3)', () => {
    expect(SPARK_FRAGMENT_SHADER).toContain('c.b < 0.62');
    expect(GPU_SPARK_RENDER_FS).toContain('c.b < 0.62');
  });
});
