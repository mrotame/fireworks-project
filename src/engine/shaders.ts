export const MAX_DYNAMIC_LIGHTS = 24;

export const SPARK_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aPrevPos;
  attribute vec4 aColorHeat; // normalized Uint8 rgb + heat (M14)
  attribute float aSize;
  attribute float aAlpha;
  attribute vec4 aFlicker; // x: freq, y: phase, z: mode (0 = none, 0.5 = glitter, 1.0 = strobe), w: isRocket (0/1)
  attribute vec2 aLifeCurve; // x: lifeRatio [0..1], y: (curveId + 0.5) / 8.0

  uniform float uInvFocal;
  uniform float uViewportHeight;
  uniform float uTime;

  varying vec2 vLocal;
  varying float vSegLenRatio;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vHeat;
  varying float vFlickerMod;
  varying vec2 vLifeCurve;
  varying float vWorldY;
  varying float vIsRocket;

  void main() {
    if (aAlpha <= 0.002 || aSize <= 0.0001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec3 viewHead = (modelViewMatrix * vec4(aPos, 1.0)).xyz;
    if (viewHead.z > -0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec3 viewTail = (modelViewMatrix * vec4(aPrevPos, 1.0)).xyz;

    // Guarantee crisp sub-pixel stability across viewing distances
    float worldPerPixel = (-viewHead.z * uInvFocal) / max(uViewportHeight, 1.0);
    float minRadius = worldPerPixel * 1.55;
    float r = max(aSize, minRadius);

    // Conserve visual energy when clamping sub-pixel particles to minRadius
    float energyScale = clamp(aSize / r, 0.35, 1.0);

    vec3 viewDir = normalize(-viewHead);
    vec3 delta = viewTail - viewHead;
    vec3 tangent = delta - dot(delta, viewDir) * viewDir;
    float segLen = length(tangent);

    float maxStreak = max(r * 32.0, 7.5);
    float L = min(segLen, maxStreak);

    vec3 axisAlong = (segLen > 0.0002) ? (tangent / segLen) : vec3(0.0, 1.0, 0.0);
    vec3 axisPerp = normalize(cross(axisAlong, viewDir));

    // Base quad: position.x in {-1, 1}, position.y in {0 (head), 1 (tail)}
    float s = mix(-r, L + r, position.y);
    float zOffset = (segLen > 0.0002) ? (delta.z * (L / segLen) * position.y) : 0.0;

    vec3 viewPos = viewHead + axisAlong * s + axisPerp * (position.x * r);
    viewPos.z += zOffset * 0.25;

    vLocal = vec2(position.x, s / r);
    vSegLenRatio = L / r;
    vColor = aColorHeat.rgb;
    vAlpha = aAlpha * energyScale;
    vHeat = aColorHeat.a;

    // Procedural scintillation / strobe modulation
    float flick = 1.0;
    if (aFlicker.z > 0.75) {
      // Sharp magnesium strobe on/off blink
      float wave = 0.5 + 0.5 * sin(uTime * aFlicker.x + aFlicker.y);
      float pulse = smoothstep(0.58, 0.94, wave);
      flick = 0.05 + 1.55 * pulse;
    } else if (aFlicker.z > 0.25) {
      // Brocade / Kamuro fine crystalline glitter
      float w1 = 0.5 + 0.5 * sin(uTime * aFlicker.x + aFlicker.y);
      float w2 = 0.5 + 0.5 * sin(uTime * aFlicker.x * 1.73 + aFlicker.y * 2.1);
      flick = 0.42 + 0.95 * pow(w1 * w2, 1.4);
    }
    vFlickerMod = flick;
    vLifeCurve = aLifeCurve;
    vWorldY = aPos.y;
    vIsRocket = aFlicker.w;

    gl_Position = projectionMatrix * vec4(viewPos, 1.0);
  }
`;

export const SPARK_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uGradientLUT;
  uniform float uWaterEnabled;
  uniform float uWaterY;
  uniform float uSoftScale;
  uniform vec3 uRocketColorAdjust;   // x: brightness, y: contrastExp, z: saturation
  uniform vec3 uFireworkColorAdjust; // x: brightness, y: contrastExp, z: saturation

  varying vec2 vLocal;
  varying float vSegLenRatio;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vHeat;
  varying float vFlickerMod;
  varying vec2 vLifeCurve;
  varying float vWorldY;
  varying float vIsRocket;

  vec3 applyColorGrade(vec3 c, vec3 adj) {
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 col = max(vec3(0.0), mix(vec3(lum), c, adj.z));
    if (abs(adj.y - 1.0) > 0.001) {
      col = pow(max(col, vec3(1e-5)), vec3(adj.y));
    }
    return col * adj.x;
  }

  vec3 pyrotechnicComplement(vec3 c) {
    // Mirrors presets.ts getComplementary() in GLSL for Peony shiftTips (row 4)
    if (c.r > 0.8 && c.g < 0.35 && c.b < 0.4) return vec3(0.18, 1.0, 0.52);
    if (c.g > 0.8 && c.r < 0.35) return vec3(1.0, 0.22, 0.45);
    if (c.b > 0.8 && c.r < 0.35) return vec3(1.0, 0.76, 0.30);
    if (c.r > 0.8 && c.g > 0.6 && c.b < 0.62) return vec3(0.20, 0.58, 1.0);
    if (c.r > 0.6 && c.b > 0.8) return vec3(0.22, 0.98, 0.85);
    return vec3(1.0, 0.78, 0.36);
  }

  void main() {
    float t = clamp(vLocal.y, 0.0, vSegLenRatio);
    float along = (vSegLenRatio > 0.001) ? (t / vSegLenRatio) : 0.0;

    // Gently taper streak radius from head toward cooling tail
    float widthAtT = mix(1.0, 0.34, along);
    float dist = length(vec2(vLocal.x, vLocal.y - t)) / widthAtT;

    if (dist >= 1.0) discard;

    // Optical light profile: razor-sharp incandescent core + rich colored halo
    float core = exp(-dist * dist * 22.0);
    float midGlow = exp(-dist * 3.8) * (1.0 - dist);
    float softEdge = pow(1.0 - dist, 2.4) * 0.24;

    float tailFalloff = mix(1.0, 0.14, pow(along, 0.72));

    // Evaluate thermal / chemical cooling curve from 2D LUT (256x8)
    vec4 lut = texture2D(uGradientLUT, vLifeCurve);
    float isShiftRow = step(0.50, vLifeCurve.y) * step(vLifeCurve.y, 0.625); // row 4 center = 4.5 / 8
    vec3 targetColor = mix(lut.rgb, pyrotechnicComplement(vColor), isShiftRow);
    vec3 shadedColor = mix(vColor, targetColor, lut.a);

    // Separate pure chemical halo color from subtle white-hot pinpoint center
    // (AgX naturally desaturates high HDR values, so keeping the halo pure preserves jewel-like reds/blues/greens!)
    vec3 pureColor = pow(max(shadedColor, vec3(0.001)), vec3(1.18));
    vec3 warmWhite = vec3(1.0, 0.97, 0.92);
    vec3 coreColor = mix(shadedColor, warmWhite, clamp((0.32 + 0.42 * vHeat) * (1.0 - along * 0.65), 0.0, 0.78));

    float hdrBoost = mix(1.05, 2.35, vHeat);
    vec3 emission = (coreColor * core * 1.45 + pureColor * (midGlow * 0.95 + softEdge)) * tailFalloff;
    float waterFade = (uWaterEnabled > 0.5) ? smoothstep(0.0, uSoftScale, vWorldY - uWaterY) : 1.0;
    vec3 finalRgb = emission * vAlpha * vFlickerMod * hdrBoost * waterFade;
    vec3 colorAdj = mix(uFireworkColorAdjust, uRocketColorAdjust, step(0.5, vIsRocket));
    finalRgb = applyColorGrade(finalRgb, colorAdj);

    gl_FragColor = vec4(finalRgb, 1.0);
  }
`;

export const SMOKE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPos;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aRotation;
  attribute float aSeed;
  attribute float aBurn;

  varying vec2 vUv;
  varying vec2 vRotUv;
  varying vec3 vWorldPos;
  varying vec3 vCamRight;
  varying vec3 vCamUp;
  varying float vAlpha;
  varying float vSeed;
  varying float vBurn;

  void main() {
    if (aAlpha <= 0.001 || aSize <= 0.01) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float c = cos(aRotation);
    float s = sin(aRotation);
    vec2 rotPos = vec2(
      position.x * c - position.y * s,
      position.x * s + position.y * c
    );

    vec3 viewCenter = (modelViewMatrix * vec4(aPos, 1.0)).xyz;
    if (viewCenter.z > -1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec3 viewPos = viewCenter + vec3(rotPos * aSize, 0.0);

    // Camera-aligned world-space axes from orthonormal viewMatrix rows
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vWorldPos = aPos + (camRight * rotPos.x + camUp * rotPos.y) * aSize;
    vCamRight = camRight;
    vCamUp = camUp;

    vUv = position.xy; // -1..1
    vRotUv = rotPos;
    vAlpha = aAlpha;
    vSeed = aSeed;
    vBurn = aBurn;

    gl_Position = projectionMatrix * vec4(viewPos, 1.0);
  }
`;

export const SMOKE_FRAGMENT_SHADER = /* glsl */ `
  #define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}

  uniform float uTime;
  uniform sampler2D uSmokeNoiseTex;
  uniform float uWaterEnabled;
  uniform float uWaterY;
  uniform float uSoftScale;
  uniform int uLightCount;
  uniform vec4 uLightPos[MAX_LIGHTS];   // xyz = pos, w = falloff factor
  uniform vec3 uLightColor[MAX_LIGHTS]; // rgb = HDR color * intensity
  uniform vec4 uLightMeta[MAX_LIGHTS];  // x = cloudGain, y = areaRadius, z = hazeGain

  varying vec2 vUv;
  varying vec2 vRotUv;
  varying vec3 vWorldPos;
  varying vec3 vCamRight;
  varying vec3 vCamUp;
  varying float vAlpha;
  varying float vSeed;
  varying float vBurn;

  void main() {
    float r = length(vUv);
    if (r >= 1.0) discard;

    // Periodic tiled smoke lookup (replaces 8 fbm ALU passes)
    vec2 uv1 = vUv * 0.45 + 0.5 + vec2(vSeed * 3.17, -uTime * 0.032);
    vec2 uv2 = vUv * 0.80 + 0.5 + vec2(-vSeed * 2.11, uTime * 0.022);
    float n1 = texture2D(uSmokeNoiseTex, uv1).r;
    float n2 = texture2D(uSmokeNoiseTex, uv2).g;

    float radialMask = smoothstep(1.0, 0.14, r);
    float density = radialMask * smoothstep(0.18, 0.88, n2);

    if (density <= 0.004) discard;

    // Approximate 3D spherical puff normal for inside-out directional relief (FR-006)
    vec3 camFwd = normalize(cross(vCamRight, vCamUp));
    float nz = sqrt(max(0.05, 1.0 - r * r));
    vec3 puffNormal = normalize(vCamRight * vRotUv.x + vCamUp * vRotUv.y + camFwd * nz);

    // Compute volumetric-style directional illumination from active flashes and live particle lobes
    vec3 lit = vec3(0.0);
    for (int i = 0; i < MAX_LIGHTS; i++) {
      if (i >= uLightCount) break;
      vec3 lCol = uLightColor[i];
      if (lCol.r + lCol.g + lCol.b <= 0.0005) continue;

      vec3 toLight = uLightPos[i].xyz - vWorldPos;
      float distSq = dot(toLight, toLight);
      float areaR = max(uLightMeta[i].y, 1.0);
      float effDistSq = max(distSq - areaR * areaR * 0.22, 0.5);
      float atten = 1.0 / (1.0 + effDistSq * uLightPos[i].w);

      vec3 lDir = toLight * inversesqrt(max(distSq, 0.01));
      float dirScatter = 0.58 + 0.42 * smoothstep(-0.65, 0.85, dot(puffNormal, lDir));
      float scatter = (0.50 + 0.62 * n1) * dirScatter;
      lit += lCol * atten * scatter;
    }

    // Smoke stays invisible against pure black sky unless illuminated by fireworks (SC-007)
    float totalLight = max(lit.r, max(lit.g, lit.b));
    if (totalLight <= 0.002) discard;

    float lum = dot(lit, vec3(0.299, 0.587, 0.114));
    vec3 smokeColor = mix(vec3(lum), lit, 0.82);

    // Chroma-preserving shoulder keeps smoke delicate and photographic below bloom threshold
    float sPeak = max(smokeColor.r, max(smokeColor.g, smokeColor.b));
    smokeColor *= 1.0 / (1.0 + sPeak * 1.25);
    smokeColor = min(smokeColor, vec3(0.50));

    float waterFade = (uWaterEnabled > 0.5) ? smoothstep(0.0, uSoftScale, vWorldPos.y - uWaterY) : 1.0;
    float finalAlpha = clamp(density * vAlpha * waterFade * clamp(totalLight * 1.08, 0.0, 1.0), 0.0, 0.36);

    // Controlled Additive Blending:
    // dstRGB' = srcRGB * 1 + dstRGB * (1 - srcAlpha)
    //         = smokeColor * finalAlpha + bg * (1 - finalAlpha * (1 - vBurn))
    gl_FragColor = vec4(smokeColor * finalAlpha, finalAlpha * (1.0 - vBurn));
  }
`;

export const FLASH_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aIntensity;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vIntensity;
  varying float vWorldY;

  void main() {
    if (aIntensity <= 0.002 || aSize <= 0.01) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec3 viewCenter = (modelViewMatrix * vec4(aPos, 1.0)).xyz;
    if (viewCenter.z > -1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec3 viewPos = viewCenter + vec3(position.xy * aSize, 0.0);
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 worldPos = aPos + (camRight * position.x + camUp * position.y) * aSize;

    vUv = position.xy;
    vColor = aColor;
    vIntensity = aIntensity;
    vWorldY = worldPos.y;

    gl_Position = projectionMatrix * vec4(viewPos, 1.0);
  }
`;

export const FLASH_FRAGMENT_SHADER = /* glsl */ `
  uniform float uWaterEnabled;
  uniform float uWaterY;
  uniform float uSoftScale;
  uniform vec3 uFireworkColorAdjust;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vIntensity;
  varying float vWorldY;

  vec3 applyColorGrade(vec3 c, vec3 adj) {
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 col = max(vec3(0.0), mix(vec3(lum), c, adj.z));
    if (abs(adj.y - 1.0) > 0.001) {
      col = pow(max(col, vec3(1e-5)), vec3(adj.y));
    }
    return col * adj.x;
  }

  void main() {
    float r = length(vUv);
    if (r >= 1.0) discard;

    // Blinding pinpoint detonation core + broad atmospheric scatter veil
    float core = exp(-r * r * 42.0) * 3.8;
    float mid = exp(-r * 6.5) * 0.65 * (1.0 - r);
    float skyVeil = pow(1.0 - r, 2.8) * 0.18;

    vec3 coreColor = vec3(1.0, 0.98, 0.94) * core;
    vec3 haloColor = mix(vColor, vec3(1.0), 0.25) * mid + vColor * skyVeil;

    float waterFade = (uWaterEnabled > 0.5) ? smoothstep(0.0, uSoftScale, vWorldY - uWaterY) : 1.0;
    vec3 finalRgb = (coreColor + haloColor) * vIntensity * waterFade;
    finalRgb = applyColorGrade(finalRgb, uFireworkColorAdjust);
    gl_FragColor = vec4(finalRgb, 1.0);
  }
`;

// =========================================================================
// Feature 011 — Separable Anisotropic Planar Reflection Blur Shaders
// =========================================================================

export const PLANAR_BLUR_VERTEX_SHADER = /* glsl */ `
  uniform vec2 uUvLimit;
  varying vec2 vUv;

  void main() {
    vUv = (position.xy * 0.5 + 0.5) * uUvLimit;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const PLANAR_BLUR_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uSourceTex;
  uniform vec2 uTexelStep;
  uniform vec2 uUvLimit;

  varying vec2 vUv;

  void main() {
    vec2 uvMin = vec2(0.001);
    vec2 uvMax = max(uUvLimit - vec2(0.001), vec2(0.002));

    vec3 sum = texture2D(uSourceTex, clamp(vUv, uvMin, uvMax)).rgb * 0.227027;
    sum += texture2D(uSourceTex, clamp(vUv + uTexelStep * 1.384615, uvMin, uvMax)).rgb * 0.316216;
    sum += texture2D(uSourceTex, clamp(vUv - uTexelStep * 1.384615, uvMin, uvMax)).rgb * 0.316216;
    sum += texture2D(uSourceTex, clamp(vUv + uTexelStep * 3.230769, uvMin, uvMax)).rgb * 0.070270;
    sum += texture2D(uSourceTex, clamp(vUv - uTexelStep * 3.230769, uvMin, uvMax)).rgb * 0.070270;

    gl_FragColor = vec4(sum, 1.0);
  }
`;

// =========================================================================
// M3 — WebGL2 Transform Feedback Ping-Pong Shaders (#version 300 es)
// =========================================================================

export const SPARK_TF_VERTEX_SHADER = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler3D;

layout(location = 0) in vec4 aPosLife;
layout(location = 1) in vec4 aVelMaxLife;
layout(location = 2) in vec4 aPhysParams;
layout(location = 3) in vec4 aColorCurve;
layout(location = 4) in vec4 aRenderParams;
layout(location = 5) in vec4 aFlicker;

out vec4 vOutPosLife;
out vec4 vOutVelMaxLife;
out vec4 vOutPhysParams;
out vec4 vOutColorCurve;
out vec4 vOutRenderParams;
out vec4 vOutFlicker;

uniform float uDt;
uniform float uTime;
uniform float uGravity;
uniform float uWindX;
uniform float uWindZ;
uniform float uAltShear;
uniform float uCurlSpatialFreq;
uniform float uCurlTimeSpeed;
uniform float uCurlStrength;
uniform float uCurlGridSize;
uniform float uCurlEncoded; // 0.0 = raw float RGBA32F, 1.0 = signed RGBA8
uniform float uCurlMaxMag;
uniform sampler3D uCurlTex;

void main() {
  vOutPhysParams = aPhysParams;
  vOutColorCurve = aColorCurve;
  vOutRenderParams = aRenderParams;
  vOutFlicker = aFlicker;

  float age = aPosLife.w + uDt;
  if (age >= aVelMaxLife.w) {
    vOutPosLife = vec4(0.0, -9999.0, 0.0, aVelMaxLife.w);
    vOutVelMaxLife = aVelMaxLife;
    return;
  }

  float lifeRatio = age / aVelMaxLife.w;
  vec3 pos = aPosLife.xyz;
  vec3 vel = aVelMaxLife.xyz;

  float speed = length(vel);
  float effQuad = aPhysParams.x * (1.0 + 0.95 * lifeRatio);
  float damp = 1.0 / (1.0 + (effQuad * speed + aPhysParams.y) * uDt);
  vel *= damp;
  vel.y -= uGravity * aPhysParams.z * uDt;

  float windScale = clamp(0.4 + uAltShear * pos.y, 0.4, 2.2);
  float turb = aPhysParams.w;
  if (turb > 0.01) {
    vec3 curlUv = (pos * uCurlSpatialFreq + vec3(uTime * uCurlTimeSpeed, 0.0, -uTime * uCurlTimeSpeed * 0.6)) / max(uCurlGridSize, 1.0);
    vec3 raw = texture(uCurlTex, curlUv).xyz;
    vec3 curl = mix(raw, (raw * 2.0 - 1.0) * uCurlMaxMag, uCurlEncoded);
    float turbScale = turb * uCurlStrength * (0.25 + 0.75 * lifeRatio) * uDt;
    vel.x += uWindX * 0.45 * windScale * uDt + curl.x * turbScale;
    vel.y += curl.y * turbScale * 0.55;
    vel.z += uWindZ * 0.45 * windScale * uDt + curl.z * turbScale;
  }

  vOutPosLife = vec4(pos + vel * uDt, age);
  vOutVelMaxLife = vec4(vel, aVelMaxLife.w);
}
`;

export const SPARK_TF_FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision lowp float;
void main() {}
`;

export const GPU_SPARK_RENDER_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 aQuadPos;       // divisor = 0
layout(location = 1) in vec4 aPosLife;       // divisor = 1
layout(location = 2) in vec4 aVelMaxLife;    // divisor = 1
layout(location = 3) in vec4 aColorCurve;    // divisor = 1
layout(location = 4) in vec4 aRenderParams;  // divisor = 1
layout(location = 5) in vec4 aFlicker;       // divisor = 1

uniform mat4 uViewMatrix;
uniform mat4 uProjMatrix;
uniform float uInvFocal;
uniform float uViewportHeight;
uniform float uTime;

out vec2 vLocal;
out float vSegLenRatio;
out vec3 vColor;
out float vAlpha;
out float vHeat;
out float vFlickerMod;
out vec2 vLifeCurve;
out float vWorldY;
out float vIsRocket;

void main() {
  float age = aPosLife.w;
  float maxLife = aVelMaxLife.w;
  if (age >= maxLife || maxLife <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float lifeRatio = clamp(age / maxLife, 0.0, 1.0);
  float shutter = aRenderParams.w * (1.0 - lifeRatio * 0.25);
  vec3 pos = aPosLife.xyz;
  vec3 prevPos = pos - aVelMaxLife.xyz * shutter; // INV-03: FPS-independent

  vec3 viewHead = (uViewMatrix * vec4(pos, 1.0)).xyz;
  if (viewHead.z > -0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 viewTail = (uViewMatrix * vec4(prevPos, 1.0)).xyz;

  float baseSize = aRenderParams.x * (0.45 + 0.55 * (1.0 - lifeRatio));
  float worldPerPixel = (-viewHead.z * uInvFocal) / max(uViewportHeight, 1.0);
  float r = max(baseSize, worldPerPixel * 1.55); // INV-04
  float energyScale = clamp(baseSize / r, 0.35, 1.0);

  vec3 viewDir = normalize(-viewHead);
  vec3 delta = viewTail - viewHead;
  vec3 tangent = delta - dot(delta, viewDir) * viewDir;
  float segLen = length(tangent);
  float L = min(segLen, max(r * 32.0, 7.5));
  vec3 axisAlong = (segLen > 0.0002) ? (tangent / segLen) : vec3(0.0, 1.0, 0.0);
  vec3 axisPerp = normalize(cross(axisAlong, viewDir));

  float s = mix(-r, L + r, aQuadPos.y);
  vec3 viewPos = viewHead + axisAlong * s + axisPerp * (aQuadPos.x * r);
  viewPos.z += (segLen > 0.0002) ? (delta.z * (L / segLen) * aQuadPos.y * 0.25) : 0.0;

  float fadeOut = (lifeRatio < 0.65)
    ? (1.0 - lifeRatio * 0.22)
    : pow(max(0.0, 1.0 - (lifeRatio - 0.65) / 0.35), 1.45) * 0.857;
  float fadeIn = min(1.0, age * 35.0);

  float flick = 1.0;
  if (aFlicker.z > 0.75) {
    float wave = 0.5 + 0.5 * sin(uTime * aFlicker.x + aFlicker.y);
    flick = 0.05 + 1.55 * smoothstep(0.58, 0.94, wave);
  } else if (aFlicker.z > 0.25) {
    float w1 = 0.5 + 0.5 * sin(uTime * aFlicker.x + aFlicker.y);
    float w2 = 0.5 + 0.5 * sin(uTime * aFlicker.x * 1.73 + aFlicker.y * 2.1);
    flick = 0.42 + 0.95 * pow(w1 * w2, 1.4);
  }

  vLocal = vec2(aQuadPos.x, s / r);
  vSegLenRatio = L / r;
  vColor = aColorCurve.rgb;
  vAlpha = aRenderParams.y * fadeOut * fadeIn * energyScale;
  vHeat = aRenderParams.z * pow(1.0 - lifeRatio, 1.4);
  vFlickerMod = flick;
  vLifeCurve = vec2(lifeRatio, aColorCurve.w);
  vWorldY = pos.y;
  vIsRocket = aFlicker.w;
  gl_Position = uProjMatrix * vec4(viewPos, 1.0);
}
`;

export const GPU_SPARK_RENDER_FS = /* glsl */ `#version 300 es
precision highp float;

uniform sampler2D uGradientLUT;
uniform float uWaterEnabled;
uniform float uWaterY;
uniform float uSoftScale;
uniform vec3 uRocketColorAdjust;
uniform vec3 uFireworkColorAdjust;

in vec2 vLocal;
in float vSegLenRatio;
in vec3 vColor;
in float vAlpha;
in float vHeat;
in float vFlickerMod;
in vec2 vLifeCurve;
in float vWorldY;
in float vIsRocket;

out vec4 fragColor;

vec3 applyColorGrade(vec3 c, vec3 adj) {
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 col = max(vec3(0.0), mix(vec3(lum), c, adj.z));
  if (abs(adj.y - 1.0) > 0.001) {
    col = pow(max(col, vec3(1e-5)), vec3(adj.y));
  }
  return col * adj.x;
}

vec3 pyrotechnicComplement(vec3 c) {
  if (c.r > 0.8 && c.g < 0.35 && c.b < 0.4) return vec3(0.18, 1.0, 0.52);
  if (c.g > 0.8 && c.r < 0.35) return vec3(1.0, 0.22, 0.45);
  if (c.b > 0.8 && c.r < 0.35) return vec3(1.0, 0.76, 0.30);
  if (c.r > 0.8 && c.g > 0.6 && c.b < 0.62) return vec3(0.20, 0.58, 1.0);
  if (c.r > 0.6 && c.b > 0.8) return vec3(0.22, 0.98, 0.85);
  return vec3(1.0, 0.78, 0.36);
}

void main() {
  float t = clamp(vLocal.y, 0.0, vSegLenRatio);
  float along = (vSegLenRatio > 0.001) ? (t / vSegLenRatio) : 0.0;
  float widthAtT = mix(1.0, 0.34, along);
  float dist = length(vec2(vLocal.x, vLocal.y - t)) / widthAtT;
  if (dist >= 1.0) discard;

  float core = exp(-dist * dist * 22.0);
  float midGlow = exp(-dist * 3.8) * (1.0 - dist);
  float softEdge = pow(1.0 - dist, 2.4) * 0.24;
  float tailFalloff = mix(1.0, 0.14, pow(along, 0.72));

  vec4 lut = texture(uGradientLUT, vLifeCurve);
  float isShiftRow = step(0.50, vLifeCurve.y) * step(vLifeCurve.y, 0.625);
  vec3 shadedColor = mix(vColor, mix(lut.rgb, pyrotechnicComplement(vColor), isShiftRow), lut.a);

  vec3 pureColor = pow(max(shadedColor, vec3(0.001)), vec3(1.18));
  vec3 coreColor = mix(shadedColor, vec3(1.0, 0.97, 0.92), clamp((0.32 + 0.42 * vHeat) * (1.0 - along * 0.65), 0.0, 0.78));
  float hdrBoost = mix(1.05, 2.35, vHeat);
  vec3 emission = (coreColor * core * 1.45 + pureColor * (midGlow * 0.95 + softEdge)) * tailFalloff;
  float waterFade = (uWaterEnabled > 0.5) ? smoothstep(0.0, uSoftScale, vWorldY - uWaterY) : 1.0;
  vec3 finalRgb = emission * vAlpha * vFlickerMod * hdrBoost * waterFade;
  vec3 colorAdj = mix(uFireworkColorAdjust, uRocketColorAdjust, step(0.5, vIsRocket));
  fragColor = vec4(applyColorGrade(finalRgb, colorAdj), 1.0);
}
`;

// =========================================================================
// M4 — Continuous Camera-Oriented Ribbon Trails
// =========================================================================

export const RIBBON_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aCurrPos;
  attribute vec3 aPrevPos;
  attribute vec3 aNextPos;
  attribute vec3 aColor;
  attribute vec2 aSideAndAge; // x: -1/+1, y: ageT [0..1]
  attribute vec2 aWidthCurve; // x: width, y: (curveId + 0.5) / 8.0

  uniform float uInvFocal;
  uniform float uViewportHeight;

  varying float vSide;
  varying float vAgeT;
  varying vec3 vColor;
  varying float vCurveY;
  varying float vWorldY;

  void main() {
    if (aWidthCurve.x <= 0.0001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec3 viewCenter = (modelViewMatrix * vec4(aCurrPos, 1.0)).xyz;
    if (viewCenter.z > -0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec3 delta = aNextPos - aPrevPos;
    float lenT = length(delta);
    vec3 T = (lenT > 0.0001) ? (delta / lenT) : vec3(0.0, 1.0, 0.0);
    vec3 viewDir = normalize(cameraPosition - aCurrPos);
    vec3 perp = cross(T, viewDir);
    float lenP = length(perp);
    perp = (lenP > 0.0001) ? (perp / lenP) : vec3(1.0, 0.0, 0.0);

    float worldPerPixel = (-viewCenter.z * uInvFocal) / max(uViewportHeight, 1.0);
    float baseW = aWidthCurve.x * mix(1.0, 0.22, aSideAndAge.y);
    float w = max(baseW, worldPerPixel * 1.55);

    vec3 worldPos = aCurrPos + perp * (aSideAndAge.x * w);
    vSide = aSideAndAge.x;
    vAgeT = aSideAndAge.y;
    vColor = aColor;
    vCurveY = aWidthCurve.y;
    vWorldY = worldPos.y;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
  }
`;

export const RIBBON_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uGradientLUT;
  uniform float uWaterEnabled;
  uniform float uWaterY;
  uniform float uSoftScale;
  uniform vec3 uFireworkColorAdjust;

  varying float vSide;
  varying float vAgeT;
  varying vec3 vColor;
  varying float vCurveY;
  varying float vWorldY;

  vec3 applyColorGrade(vec3 c, vec3 adj) {
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 col = max(vec3(0.0), mix(vec3(lum), c, adj.z));
    if (abs(adj.y - 1.0) > 0.001) {
      col = pow(max(col, vec3(1e-5)), vec3(adj.y));
    }
    return col * adj.x;
  }

  void main() {
    float crossProfile = exp(-vSide * vSide * 6.0);
    float tailFalloff = pow(max(0.0, 1.0 - vAgeT), 1.35);

    vec4 lut = texture2D(uGradientLUT, vec2(vAgeT, vCurveY));
    vec3 shaded = mix(vColor, lut.rgb, lut.a);
    vec3 pureColor = pow(max(shaded, vec3(0.001)), vec3(1.18));
    vec3 coreColor = mix(shaded, vec3(1.0, 0.96, 0.88), (1.0 - vAgeT) * 0.35 * exp(-vSide * vSide * 14.0));

    float waterFade = (uWaterEnabled > 0.5) ? smoothstep(0.0, uSoftScale, vWorldY - uWaterY) : 1.0;
    float intensity = crossProfile * tailFalloff * 0.82 * waterFade;
    if (intensity <= 0.002) discard;
    vec3 finalRgb = mix(pureColor, coreColor, 0.45) * intensity;
    gl_FragColor = vec4(applyColorGrade(finalRgb, uFireworkColorAdjust), 1.0);
  }
`;

// =========================================================================
// M5 — Stateless Analytical Micro-Sparks Vertex Shader (reuses SPARK_FS)
// =========================================================================

export const STATELESS_SPARK_VS = /* glsl */ `
  precision highp float;

  attribute vec3 aSpawnPos;
  attribute vec3 aInitVel;
  attribute vec2 aTiming; // x: spawnTime, y: maxLife
  attribute vec2 aPhys;   // x: dragK, y: gravScale
  attribute vec4 aVisual; // x: size, y: brightness, z: streakTime, w: (curveId + 0.5) / 8.0
  attribute vec3 aColor;

  uniform float uInvFocal;
  uniform float uViewportHeight;
  uniform float uTime;

  varying vec2 vLocal;
  varying float vSegLenRatio;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vHeat;
  varying float vFlickerMod;
  varying vec2 vLifeCurve;
  varying float vWorldY;
  varying float vIsRocket;

  void main() {
    float t = uTime - aTiming.x;
    if (t < 0.0 || t >= aTiming.y || aTiming.y <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float lifeRatio = clamp(t / aTiming.y, 0.0, 1.0);
    float k = max(aPhys.x, 0.01);
    float expKt = exp(-k * t);
    float g = 9.8 * aPhys.y;

    vec3 pos = aSpawnPos + aInitVel * ((1.0 - expKt) / k) + vec3(0.0, -0.5 * g * t * t, 0.0);
    vec3 vel = aInitVel * expKt + vec3(0.0, -g * t, 0.0);
    float shutter = aVisual.z * (1.0 - lifeRatio * 0.25);
    vec3 prevPos = pos - vel * shutter; // INV-03: FPS-independent!

    vec3 viewHead = (modelViewMatrix * vec4(pos, 1.0)).xyz;
    if (viewHead.z > -0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vec3 viewTail = (modelViewMatrix * vec4(prevPos, 1.0)).xyz;

    float baseSize = aVisual.x * (0.45 + 0.55 * (1.0 - lifeRatio));
    float worldPerPixel = (-viewHead.z * uInvFocal) / max(uViewportHeight, 1.0);
    float r = max(baseSize, worldPerPixel * 1.55); // INV-04
    float energyScale = clamp(baseSize / r, 0.35, 1.0);

    vec3 viewDir = normalize(-viewHead);
    vec3 delta = viewTail - viewHead;
    vec3 tangent = delta - dot(delta, viewDir) * viewDir;
    float segLen = length(tangent);
    float L = min(segLen, max(r * 32.0, 7.5));
    vec3 axisAlong = (segLen > 0.0002) ? (tangent / segLen) : vec3(0.0, 1.0, 0.0);
    vec3 axisPerp = normalize(cross(axisAlong, viewDir));

    float s = mix(-r, L + r, position.y);
    vec3 viewPos = viewHead + axisAlong * s + axisPerp * (position.x * r);

    float fadeOut = pow(max(0.0, 1.0 - lifeRatio), 1.35);
    float fadeIn = min(1.0, t * 40.0);
    // Independent per-spark phase seed (zero extra buffer bytes — B7)
    float sparkSeed = fract(sin(dot(aInitVel.xz + aSpawnPos.xy, vec2(12.9898, 78.233))) * 43758.5453);
    float flick = 0.55 + 0.85 * abs(sin(uTime * 58.0 + sparkSeed * 6.28318));

    vLocal = vec2(position.x, s / r);
    vSegLenRatio = L / r;
    vColor = aColor;
    vAlpha = aVisual.y * fadeOut * fadeIn * energyScale;
    vHeat = pow(1.0 - lifeRatio, 1.25);
    vFlickerMod = flick;
    vLifeCurve = vec2(lifeRatio, aVisual.w);
    vWorldY = pos.y;
    vIsRocket = 0.0;

    gl_Position = projectionMatrix * vec4(viewPos, 1.0);
  }
`;

// =========================================================================
// M10 — Optional Night Water Plane (Procedural Ripples + Fresnel, Zero Feedback Loop)
// =========================================================================

export const WATER_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const WATER_FRAGMENT_SHADER = /* glsl */ `
  #define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}

  uniform float uTime;
  uniform float uReflectionIntensity;
  uniform float uRippleFreq;
  uniform float uRippleAmp;
  uniform int uLightCount;
  uniform vec4 uLightPos[MAX_LIGHTS];
  uniform vec3 uLightColor[MAX_LIGHTS];
  uniform vec4 uLightMeta[MAX_LIGHTS];
  uniform sampler2D uReflSharpTex;
  uniform sampler2D uReflBlurTex;
  uniform mat4 uReflViewProj;
  uniform vec2 uReflUvScale;
  uniform float uHasReflTex;

  varying vec3 vWorldPos;

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float p1 = vWorldPos.x * uRippleFreq + vWorldPos.z * (uRippleFreq * 0.7) + uTime * 1.15;
    float p2 = vWorldPos.x * (-uRippleFreq * 0.6) + vWorldPos.z * (uRippleFreq * 1.35) - uTime * 0.85;
    vec3 N = normalize(vec3(
      (cos(p1) * 0.6 + cos(p2) * 0.4) * uRippleAmp * 18.0,
      1.0,
      (sin(p1) * 0.5 + sin(p2) * 0.5) * uRippleAmp * 18.0
    ));
    vec3 R = reflect(-V, N);

    vec3 planarRefl = vec3(0.0);
    if (uHasReflTex > 0.5) {
      vec4 reflClip = uReflViewProj * vec4(vWorldPos, 1.0);
      if (reflClip.w > 0.1) {
        vec2 baseUv = (reflClip.xy / reflClip.w) * 0.5 + 0.5;
        vec2 uv = baseUv + vec2(N.x * 0.042, -N.z * 0.088);
        float uvEdge =
          smoothstep(0.0, 0.04, uv.x) * smoothstep(1.0, 0.96, uv.x) *
          smoothstep(0.0, 0.04, uv.y) * smoothstep(1.0, 0.96, uv.y);
        if (uvEdge > 0.001) {
          vec2 uvMin = vec2(0.001);
          vec2 uvMax = max(uReflUvScale - vec2(0.001), vec2(0.002));
          vec2 sampleUv = clamp(uv * uReflUvScale, uvMin, uvMax);
          vec3 sharpCol = texture2D(uReflSharpTex, sampleUv).rgb;
          vec3 blurCol = texture2D(uReflBlurTex, sampleUv).rgb;
          planarRefl = (blurCol * 0.68 + sharpCol * 0.58) * uvEdge;
        }
      }
    }

    vec3 refl = vec3(0.0);
    for (int i = 0; i < MAX_LIGHTS; i++) {
      if (i >= uLightCount) break;
      vec3 lCol = uLightColor[i];
      if (lCol.r + lCol.g + lCol.b <= 0.0005) continue;

      vec3 toLight = uLightPos[i].xyz - vWorldPos;
      float distSq = dot(toLight, toLight);
      float areaR = max(uLightMeta[i].y, 1.0);
      float effD2 = max(distSq - areaR * areaR * 0.18, 1.0);
      vec3 L = normalize(toLight);
      float specExp = mix(18.0, 7.5, clamp(areaR / 26.0, 0.0, 1.0));
      float spec = pow(max(dot(R, L), 0.0), specExp);
      float broad = pow(max(dot(R, L), 0.0), 3.0) * 0.36;
      float atten = 1.0 / (1.0 + effD2 * (uLightPos[i].w * 0.32));
      refl += lCol * (spec * 1.45 + broad) * atten;
    }

    vec3 combined = planarRefl * 0.95 + refl * 0.58;
    float totalLight = max(combined.r, max(combined.g, combined.b));
    if (totalLight <= 0.002) discard;

    float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
    vec3 color = combined * uReflectionIntensity * (0.38 + fresnel * 0.92);
    float peak = max(color.r, max(color.g, color.b));
    color *= 1.0 / (1.0 + peak * 0.45);
    float distFade = smoothstep(220.0, 20.0, length(cameraPosition - vWorldPos));
    gl_FragColor = vec4(color * distFade, 1.0);
  }
`;
