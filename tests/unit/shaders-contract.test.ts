import { describe, expect, it } from 'vitest';
import {
  FLASH_FRAGMENT_SHADER,
  FLASH_VERTEX_SHADER,
  GPU_SPARK_RENDER_FS,
  GPU_SPARK_RENDER_VS,
  MAX_DYNAMIC_LIGHTS,
  RIBBON_FRAGMENT_SHADER,
  RIBBON_VERTEX_SHADER,
  SMOKE_FRAGMENT_SHADER,
  SMOKE_VERTEX_SHADER,
  SPARK_FRAGMENT_SHADER,
  SPARK_TF_VERTEX_SHADER,
  WATER_FRAGMENT_SHADER,
} from '../../src/engine/shaders';
import {
  BEACH_OCEAN_FRAGMENT_SHADER,
  BEACH_OCEAN_VERTEX_SHADER,
  BEACH_SKY_FRAGMENT_SHADER,
  BEACH_SKY_VERTEX_SHADER,
} from '../../src/engine/scenarios/beachShaders';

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

  it('defines NightBeachScenario volumetric sky and ocean/beach GLSL contracts (Feature 009)', () => {
    expect(BEACH_SKY_VERTEX_SHADER).toContain('cameraPosition + position');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain(`#define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}`);
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('precision highp sampler3D;');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform sampler3D tNoise;');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform float uScenarioTime;');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform float uCloudSteps;');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform vec4 uLightPos[MAX_LIGHTS];');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform vec3 uLightColorFw[MAX_LIGHTS];');
    // Feature 018: cloud lighting moved to CPU-projected uniforms + 24-bit bitmask cull
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uCloudLightPosInvR2');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('activeMask');
    expect(BEACH_SKY_FRAGMENT_SHADER).not.toContain('MAX_LOCAL_FW');
    expect(BEACH_SKY_FRAGMENT_SHADER).not.toContain('fwPosInvR2');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('odFw');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('beerDirect');

    expect(BEACH_OCEAN_VERTEX_SHADER).toContain('uniform float uScenarioTime;');
    expect(BEACH_OCEAN_VERTEX_SHADER).toContain('getShoreZ');
    expect(BEACH_OCEAN_VERTEX_SHADER).toContain('getBeachTerrainY');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain(`#define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}`);
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform sampler2D uOceanFoamTex;');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform vec4 uLightPos[MAX_LIGHTS];');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform vec3 uLightColorFw[MAX_LIGHTS];');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uLightPos[i].w');
  });

  it('enforces Feature 011 US1 planar reflection & 24-light water/flash shader contracts', () => {
    expect(MAX_DYNAMIC_LIGHTS).toBe(24);
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('#define MAX_LIGHTS 24');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform int uLightCount;');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform vec4 uLightMeta[MAX_LIGHTS];');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform sampler2D uReflSharpTex;');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform sampler2D uReflBlurTex;');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform mat4 uReflViewProj;');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform vec2 uReflUvScale;');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('uniform float uHasReflTex;');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('vec3(vWorldPos.x, WATER_Y, vWorldPos.z)');
    // Depth-accurate Cox-Munk ocean reflection column for distant & offshore fireworks
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('vec3 H = normalize(L + V);');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('farAtmo');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('horizVis');
    expect(BEACH_OCEAN_FRAGMENT_SHADER).toContain('reflMistTransmit');

    expect(WATER_FRAGMENT_SHADER).toContain('#define MAX_LIGHTS 24');
    expect(WATER_FRAGMENT_SHADER).toContain('uniform int uLightCount;');
    expect(WATER_FRAGMENT_SHADER).toContain('uniform vec4 uLightMeta[MAX_LIGHTS];');
    expect(WATER_FRAGMENT_SHADER).toContain('uniform sampler2D uReflSharpTex;');
    expect(WATER_FRAGMENT_SHADER).toContain('uniform sampler2D uReflBlurTex;');
    expect(WATER_FRAGMENT_SHADER).toContain('uniform mat4 uReflViewProj;');
    expect(WATER_FRAGMENT_SHADER).toContain('uniform vec2 uReflUvScale;');
    expect(WATER_FRAGMENT_SHADER).toContain('uniform float uHasReflTex;');

    expect(FLASH_VERTEX_SHADER).toContain('varying float vWorldY;');
    expect(FLASH_FRAGMENT_SHADER).toContain('uniform float uWaterEnabled;');
    expect(FLASH_FRAGMENT_SHADER).toContain('uniform float uWaterY;');
    expect(FLASH_FRAGMENT_SHADER).toContain('uniform float uSoftScale;');
    expect(FLASH_FRAGMENT_SHADER).toContain('smoothstep(0.0, uSoftScale, vWorldY - uWaterY)');
  });

  it('enforces Feature 011 US2 two-phase volumetric cloud gating contract in BEACH_SKY_FRAGMENT_SHADER', () => {
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('#define MAX_LIGHTS 24');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform int uLightCount;');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform vec4 uLightMeta[MAX_LIGHTS];');
    // Feature 018: the two-phase cloud gate (cloudGain/falloff/altitude/horizon) now
    // lives in CloudLightProjector.project() on the CPU; the shader consumes the
    // projected result through dedicated uniforms and a slotless 24-bit bitmask.
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('#define MAX_CLOUD_LIGHTS 24');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform int uCloudLightCount;');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform vec4 uCloudLightPosInvR2[MAX_CLOUD_LIGHTS];');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uniform vec3 uCloudLightColor[MAX_CLOUD_LIGHTS];');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uint activeMask = 0u;');
    expect(BEACH_SKY_FRAGMENT_SHADER).not.toContain('MAX_LOCAL_FW');
    expect(BEACH_SKY_FRAGMENT_SHADER).not.toContain('fwPosInvR2');
    // Coastal haze block keeps evaluating all lights via uLightMeta[li].z
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uLightMeta[li].z');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('odFw');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('beerDirect');
  });

  it('enforces Feature 011 US3 directional 24-light smoke & Night-Beach-only coastal haze contracts', () => {
    expect(SMOKE_VERTEX_SHADER).toContain('varying vec3 vCamRight;');
    expect(SMOKE_VERTEX_SHADER).toContain('varying vec3 vCamUp;');
    expect(SMOKE_FRAGMENT_SHADER).toContain('#define MAX_LIGHTS 24');
    expect(SMOKE_FRAGMENT_SHADER).toContain('uniform int uLightCount;');
    expect(SMOKE_FRAGMENT_SHADER).toContain('uniform vec4 uLightMeta[MAX_LIGHTS];');
    expect(SMOKE_FRAGMENT_SHADER).toContain('uLightMeta[i].y');
    // Strict pure-black sky guard for Fundo Preto (SC-007)
    expect(SMOKE_FRAGMENT_SHADER).toContain('if (totalLight <= 0.002) discard;');

    // Local coastal marine haze via uLightMeta[li].z exists ONLY in BEACH_SKY_FRAGMENT_SHADER
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('uLightMeta[li].z');
    expect(BEACH_SKY_FRAGMENT_SHADER).toContain('coastalHaze');
    expect(SMOKE_FRAGMENT_SHADER).not.toContain('coastalHaze');
  });
});
