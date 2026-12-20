export const MAX_DYNAMIC_LIGHTS = 10;

export const SPARK_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aPrevPos;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aHeat;
  attribute vec3 aFlicker; // x: freq, y: phase, z: mode (0 = none, 0.5 = glitter, 1.0 = strobe)

  uniform float uInvFocal;
  uniform float uViewportHeight;
  uniform float uTime;

  varying vec2 vLocal;
  varying float vSegLenRatio;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vHeat;
  varying float vFlickerMod;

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
    vColor = aColor;
    vAlpha = aAlpha * energyScale;
    vHeat = aHeat;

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

    gl_Position = projectionMatrix * vec4(viewPos, 1.0);
  }
`;

export const SPARK_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vLocal;
  varying float vSegLenRatio;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vHeat;
  varying float vFlickerMod;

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

    // Separate pure chemical halo color from subtle white-hot pinpoint center
    // (AgX naturally desaturates high HDR values, so keeping the halo pure preserves jewel-like reds/blues/greens!)
    vec3 pureColor = pow(max(vColor, vec3(0.001)), vec3(1.18));
    vec3 warmWhite = vec3(1.0, 0.97, 0.92);
    vec3 coreColor = mix(vColor, warmWhite, clamp((0.32 + 0.42 * vHeat) * (1.0 - along * 0.65), 0.0, 0.78));

    float hdrBoost = mix(1.05, 2.35, vHeat);
    vec3 emission = (coreColor * core * 1.45 + pureColor * (midGlow * 0.95 + softEdge)) * tailFalloff;
    vec3 finalRgb = emission * vAlpha * vFlickerMod * hdrBoost;

    gl_FragColor = vec4(finalRgb, 1.0);
  }
`;

export const SMOKE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPos;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aRotation;
  attribute float aSeed;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vAlpha;
  varying float vSeed;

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

    // Approximate 3D world offset for smooth per-pixel light falloff across large smoke puffs
    vWorldPos = aPos + vec3(rotPos * aSize, 0.0);
    vUv = position.xy; // -1..1
    vAlpha = aAlpha;
    vSeed = aSeed;

    gl_Position = projectionMatrix * vec4(viewPos, 1.0);
  }
`;

export const SMOKE_FRAGMENT_SHADER = /* glsl */ `
  #define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}

  uniform float uTime;
  uniform vec4 uLightPos[MAX_LIGHTS];   // xyz = pos, w = falloff factor
  uniform vec3 uLightColor[MAX_LIGHTS]; // rgb = HDR color * intensity

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vAlpha;
  varying float vSeed;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += amp * noise(p);
      p = rot * p * 2.04 + vec2(1.7, 9.2);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    float r = length(vUv);
    if (r >= 1.0) discard;

    // Wispy billowing gunpowder smoke density
    vec2 p = vUv * 2.3 + vec2(vSeed * 13.7, vSeed * 7.3 - uTime * 0.09);
    float n1 = fbm(p);
    float n2 = fbm(p * 1.45 + vec2(n1 * 1.1, -n1 * 0.8));

    float radialMask = smoothstep(1.0, 0.14, r);
    float density = radialMask * smoothstep(0.18, 0.88, n2);

    if (density <= 0.004) discard;

    // Compute volumetric-style illumination from active flashes and burning bursts
    vec3 lit = vec3(0.0);
    for (int i = 0; i < MAX_LIGHTS; i++) {
      vec3 lCol = uLightColor[i];
      if (lCol.r + lCol.g + lCol.b <= 0.0005) continue;

      vec3 toLight = uLightPos[i].xyz - vWorldPos;
      float distSq = dot(toLight, toLight);
      float atten = 1.0 / (1.0 + distSq * uLightPos[i].w);

      // Subtle sculpted billow shading using cloud thickness variation
      float scatter = 0.55 + 0.65 * n1;
      lit += lCol * atten * scatter;
    }

    // Smoke stays invisible against pure black sky unless illuminated by fireworks
    float totalLight = max(lit.r, max(lit.g, lit.b));
    if (totalLight <= 0.002) discard;

    // Desaturate smoke scattering slightly like real particulate mist
    float lum = dot(lit, vec3(0.299, 0.587, 0.114));
    vec3 smokeColor = mix(vec3(lum), lit, 0.72);

    // Keep smoke delicate and photographic below bloom threshold
    smokeColor = smokeColor / (1.0 + smokeColor * 1.35);
    smokeColor = min(smokeColor, vec3(0.52));

    float finalAlpha = clamp(density * vAlpha * clamp(totalLight * 1.05, 0.0, 1.0), 0.0, 0.34);
    gl_FragColor = vec4(smokeColor, finalAlpha);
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
    vUv = position.xy;
    vColor = aColor;
    vIntensity = aIntensity;

    gl_Position = projectionMatrix * vec4(viewPos, 1.0);
  }
`;

export const FLASH_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vIntensity;

  void main() {
    float r = length(vUv);
    if (r >= 1.0) discard;

    // Blinding pinpoint detonation core + broad atmospheric scatter veil
    float core = exp(-r * r * 42.0) * 3.8;
    float mid = exp(-r * 6.5) * 0.65 * (1.0 - r);
    float skyVeil = pow(1.0 - r, 2.8) * 0.18;

    vec3 coreColor = vec3(1.0, 0.98, 0.94) * core;
    vec3 haloColor = mix(vColor, vec3(1.0), 0.25) * mid + vColor * skyVeil;

    vec3 finalRgb = (coreColor + haloColor) * vIntensity;
    gl_FragColor = vec4(finalRgb, 1.0);
  }
`;
