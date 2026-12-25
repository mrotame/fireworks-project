import { MAX_DYNAMIC_LIGHTS } from '../shaders';

/**
 * Shared night sky gradient & aerial perspective (adapted from Sonora's Voxel Dreamscape skyGlsl.ts).
 * Used identically by the sky dome, volumetric cloud aerial perspective, ocean reflections, and horizon fog
 * so the 3D ocean melts seamlessly into the midnight indigo sky with zero seam.
 */
const SONORA_NIGHT_SKY_GLSL = /* glsl */ `
  uniform vec3 uHorizon;
  uniform vec3 uZenith;
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;

  vec3 skyBase(vec3 d, float moonGlareScale) {
    float e = d.y;
    float up = pow(smoothstep(0.0, 0.62, e), 0.75);
    vec3 col = mix(uHorizon, uZenith, up);
    col *= mix(1.0, 0.78, smoothstep(0.0, -0.35, e));
    // Soft restrained moonlit forward-scattering glow around the moon direction
    float toward = max(dot(d, uLightDir), 0.0);
    col += uLightColor * moonGlareScale * (pow(toward, 12.0) * 0.08 + pow(toward, 96.0) * 0.28) * smoothstep(-0.18, 0.06, e);
    return col;
  }

  // Shared subtle coastal marine mist hugging strictly the lowest ~4 degrees above the waterline
  vec3 coastalSeaMist(vec3 d, float elev) {
    float band = exp(-max(elev, 0.0) * 44.0) * smoothstep(-0.008, 0.003, elev);
    vec2 dXZ = normalize(d.xz + vec2(1e-5));
    vec2 mXZ = normalize(uLightDir.xz + vec2(1e-5));
    float mistMoon = mix(0.24, 1.0, pow(smoothstep(-0.15, 0.96, dot(dXZ, mXZ)), 1.8));
    return vec3(0.0024, 0.0038, 0.0074) * band * mistMoon;
  }

  // Shared 6.8-second rotating coastal lighthouse pulse (synced between sky beacon & ocean reflection)
  float lighthousePulse(float t) {
    return pow(0.5 + 0.5 * sin(t * 0.92), 18.0);
  }

  const float LH_AZ = -0.475;
  const float SHIP1_AZ = -0.22;
  const float SHIP2_AZ = 0.04;
  const float SHIP3_AZ = 0.16;
`;

export const SONORA_CLOUDS = {
  base: 2200.0,
  top: 3200.0,
  shapeScale: 1 / 6200,
  detailScale: 1 / 1200,
  weatherScale: 1 / 42000,
  wind: 24.0,
  maxDistance: 72000.0,
  steps: 36,
  minSteps: 22,
  lightSteps: 5,
} as const;

export const BEACH_SKY_VERTEX_SHADER = /* glsl */ `
  out vec3 vRayDir;

  void main() {
    // Center the 360° sky dome on cameraPosition so free 3D camera flight never reaches the dome wall
    vec3 worldPos = cameraPosition + position;
    vRayDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

export const BEACH_SKY_FRAGMENT_SHADER = /* glsl */ `
  precision highp sampler3D;

  #define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}
  #define MAX_LOCAL_FW 8
  #define MAX_CLOUD_STEPS ${SONORA_CLOUDS.steps}
  #define LIGHT_STEPS ${SONORA_CLOUDS.lightSteps}

  ${SONORA_NIGHT_SKY_GLSL}

  uniform sampler3D tNoise;
  uniform vec3 uAmbUp;
  uniform float uScenarioTime;
  uniform float uCloudSteps;
  uniform float uCoverage;
  uniform float uGlow;
  uniform float uSalt;
  uniform int uLightCount;
  uniform vec4 uLightPos[MAX_LIGHTS];
  uniform vec3 uLightColorFw[MAX_LIGHTS];
  uniform vec4 uLightMeta[MAX_LIGHTS];

  in vec3 vRayDir;
  out vec4 fragColor;

  const float BASE = ${SONORA_CLOUDS.base.toFixed(1)};
  const float TOP = ${SONORA_CLOUDS.top.toFixed(1)};
  const float PI = 3.14159265;

  float ign(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  float hash3(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195) + uSalt * 0.013);
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  // Two-lobe Henyey-Greenstein phase function (silver lining toward the moon)
  float hg(float c, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
  }

  // Exact Sonora 3D volumetric cloud density: weather map, cumulus height profile,
  // 3D Perlin-Worley shape and inverted Worley 3D edge erosion.
  float density(vec3 p, bool cheap) {
    vec3 q = p + vec3(uScenarioTime * ${SONORA_CLOUDS.wind.toFixed(1)} + uSalt * 731.0, 0.0, uSalt * 413.0);
    float h = clamp((p.y - BASE) / (TOP - BASE), 0.0, 1.0);
    float weather = texture(tNoise, vec3(q.xz * ${SONORA_CLOUDS.weatherScale}, 0.37)).r;
    float cov = clamp(uCoverage + (weather - 0.5) * 0.7, 0.05, 0.95);
    float profile = smoothstep(0.0, 0.1, h) * smoothstep(1.0, mix(0.35, 0.7, cov), h);
    float shape = texture(tNoise, q * ${SONORA_CLOUDS.shapeScale}).r;
    float base = clamp((shape * profile - (1.0 - cov)) / cov, 0.0, 1.0);
    if (cheap || base <= 0.0) return base;
    float detail = texture(tNoise, q * ${SONORA_CLOUDS.detailScale} + vec3(0.0, uScenarioTime * 0.004, 0.0)).g;
    float erode = mix(detail, 1.0 - detail, clamp(h * 3.0, 0.0, 1.0)) * 0.48;
    return clamp((base - erode) / (1.0 - erode), 0.0, 1.0);
  }

  float hash1(float n) {
    return fract(sin(n * 127.1 + 311.7) * 43758.5453123);
  }

  // Organic distant coastal headland & island ridge height above the 10km sea horizon
  float evalCoastlineElevation(float az) {
    float h = 0.0;

    // 1. Left distant bay headland / coastal hills (az in [-1.42, -0.44], rocky cape at -0.475)
    if (az > -1.42 && az < -0.44) {
      float u = (az + 1.42) / 0.98;
      float env = smoothstep(0.0, 0.24, u) * smoothstep(1.0, 0.86, u);
      float ridge =
        0.0155 +
        0.0058 * sin(az * 7.2 + 0.8) +
        0.0032 * cos(az * 15.6 - 1.2) +
        0.0014 * sin(az * 34.0 + 2.1);
      // Slight rocky promontory shoulder near the lighthouse tip
      float cape = exp(-pow((az - LH_AZ) / 0.045, 2.0)) * 0.0095;
      h = max(h, max(ridge * env, cape));
    }

    // 2. Low distant offshore island (az in [+0.28, +0.58], left of moon reflection column)
    if (az > 0.28 && az < 0.58) {
      float u = (az - 0.28) / 0.30;
      float env = smoothstep(0.0, 0.28, u) * smoothstep(1.0, 0.72, u);
      float ridge =
        0.0085 +
        0.0024 * sin(az * 19.0 - 0.5) +
        0.0011 * cos(az * 41.0 + 1.4);
      h = max(h, ridge * env);
    }

    // 3. Subtle distant rear landmass when orbiting 180° behind the beach
    float absAz = abs(az);
    if (absAz > 2.25) {
      float u = smoothstep(2.25, 2.75, absAz);
      float ridge = 0.012 + 0.0035 * sin(az * 9.0) + 0.0018 * cos(az * 21.0);
      h = max(h, ridge * u);
    }

    return h;
  }

  // Draws one distant anchored ship silhouette + crisp navigation/deck lights along the horizon
  void applyAnchoredShip(
    float az,
    float elev,
    float shipAz,
    float halfW,
    float hullH,
    float deckH,
    int deckLights,
    bool hasRedNav,
    vec3 mistCol,
    inout vec3 col
  ) {
    float dAz = az - shipAz;
    if (abs(dAz) > halfW * 2.4 || elev < -0.003 || elev > deckH * 2.8) return;

    // Gentle real-time sea swell bobbing
    float bob = sin(uScenarioTime * 0.75 + shipAz * 19.0) * 0.00016;
    float e = elev - bob;

    // Anti-aliased hull + superstructure silhouette
    float hullMask =
      smoothstep(halfW, halfW * 0.78, abs(dAz)) *
      smoothstep(-0.001, 0.0004, e) *
      smoothstep(hullH + 0.0005, hullH - 0.0002, e);

    float cabinW = halfW * 0.52;
    float cabinMask =
      smoothstep(cabinW, cabinW * 0.72, abs(dAz + halfW * 0.08)) *
      smoothstep(hullH - 0.0003, hullH + 0.0002, e) *
      smoothstep(deckH + 0.0005, deckH - 0.0002, e);

    float sil = clamp(max(hullMask, cabinMask), 0.0, 1.0);
    vec3 shipSilCol = vec3(0.0004, 0.0006, 0.0012) + mistCol * 0.25;
    col = mix(col, shipSilCol, sil * 0.94);

    // Subtle warm deck/cabin lights (strictly below bloom threshold)
    vec3 warmDeck = vec3(0.56, 0.36, 0.16);
    for (int i = 0; i < 4; i++) {
      if (i >= deckLights) break;
      float frac = deckLights <= 1 ? 0.0 : (float(i) / float(max(deckLights - 1, 1))) * 2.0 - 1.0;
      float lx = frac * halfW * 0.55;
      float ly = hullH + 0.0007 + 0.0003 * mod(float(i), 2.0);
      float d = length(vec2(dAz - lx, e - ly));
      float tw = 0.85 + 0.15 * sin(uScenarioTime * 1.4 + shipAz * 23.0 + float(i) * 3.1);
      float dotL = smoothstep(0.0014, 0.00025, d) * tw;
      col += warmDeck * dotL * 0.42;
    }

    // Masthead white anchor light
    float mastY = deckH + 0.0013;
    float dMast = length(vec2(dAz + halfW * 0.06, e - mastY));
    float mastTw = 0.86 + 0.14 * sin(uScenarioTime * 1.1 + shipAz * 31.0);
    col += vec3(0.62, 0.64, 0.68) * smoothstep(0.00145, 0.00025, dMast) * mastTw * 0.46;

    // Optional faint red port navigation light on larger ship
    if (hasRedNav) {
      float dRed = length(vec2(dAz + halfW * 0.72, e - (hullH + 0.0006)));
      col += vec3(0.52, 0.09, 0.06) * smoothstep(0.00135, 0.00025, dRed) * 0.48;
    }
  }

  // Composites coastal sea mist, distant headlands/island, coastal town lights, lighthouse & anchored ships
  vec3 applyHorizonCoastalScene(vec3 dir, vec3 baseCol) {
    // Anchor horizon dynamically to exact curved-ocean tangent rim (matches NIGHT_BEACH_CURVATURE_RADIUS = 160000m)
    float camH = max(cameraPosition.y + 2.0, 0.5);
    float rHor = min(sqrt(320000.0 * camH + 32400.0), 10000.0);
    float rHorCurve = max(rHor - 180.0, 0.0);
    float mHor = -(camH + (rHorCurve * rHorCurve) / 320000.0) / max(rHor, 1.0);
    float horizonDirY = mHor / sqrt(1.0 + mHor * mHor);
    float elev = dir.y - horizonDirY;
    if (elev < -0.008 || elev > 0.085) return baseCol;

    vec3 col = baseCol;
    vec3 mistCol = coastalSeaMist(dir, elev);
    col += mistCol;

    if (elev > 0.036) return col;

    float az = atan(dir.x, -dir.z);
    float landH = evalCoastlineElevation(az);

    // 1. Distant headland & island silhouettes (dark matte coastal ridge blended slightly into sea mist)
    if (landH > 0.0003) {
      float landMask =
        smoothstep(landH + 0.0009, landH - 0.0004, elev) *
        smoothstep(-0.002, 0.0005, elev);
      vec3 landCol = vec3(0.00045, 0.00075, 0.00145) + mistCol * 0.34;
      col = mix(col, landCol, landMask);

      // Tiny distant shoreline town lights nestled along the left bay headland & sparse dots on right island
      bool inLeftTown = (az > -1.16 && az < -0.50);
      bool inRightIsland = (az > 0.33 && az < 0.52);
      if ((inLeftTown || inRightIsland) && elev > 0.0002 && elev < min(landH, 0.0068)) {
        float cellSpan = inLeftTown ? 0.0115 : 0.026;
        float cid = floor(az / cellSpan);
        float h0 = hash1(cid * 1.37);
        float densityThresh = inLeftTown ? 0.44 : 0.58;
        if (h0 > densityThresh) {
          float h1 = hash1(cid * 2.91 + 7.3);
          float h2 = hash1(cid * 4.13 + 19.1);
          float h3 = hash1(cid * 6.77 + 41.9);
          float lightAz = (cid + 0.22 + h1 * 0.56) * cellSpan;
          float maxY = min(landH * 0.65, inLeftTown ? 0.0044 : 0.0026);
          float lightElev = 0.0008 + h2 * max(maxY - 0.0008, 0.0004);
          float d = length(vec2(az - lightAz, elev - lightElev));
          float shimmer = 0.78 + 0.22 * sin(uScenarioTime * (1.2 + h3 * 1.8) + cid * 5.7);
          float dotL = smoothstep(0.00145, 0.00025, d) * shimmer;
          vec3 townTint = mix(vec3(0.62, 0.34, 0.12), vec3(0.58, 0.48, 0.32), h3);
          float bright = mix(0.22, 0.48, fract(h0 * 7.1)) * (inLeftTown ? 1.0 : 0.75);
          col += townTint * dotL * bright;
        }
      }
    }

    // 2. Slow-sweeping coastal lighthouse perched on the rocky tip of the left headland
    float dLh = length(vec2(az - LH_AZ, elev - 0.0138));
    if (dLh < 0.028) {
      float lhP = lighthousePulse(uScenarioTime);
      float core = smoothstep(0.00175, 0.0003, dLh);
      float halo = exp(-dLh * 135.0) * (0.018 + 0.14 * lhP);
      vec3 lhTint = vec3(0.95, 0.88, 0.70);
      col += lhTint * (core * (0.08 + 0.56 * lhP) + halo);
    }

    // 3. Three distant anchored boats/ships across the open central-sea horizon
    applyAnchoredShip(az, elev, SHIP1_AZ, 0.010, 0.0021, 0.0038, 2, false, mistCol, col);
    applyAnchoredShip(az, elev, SHIP2_AZ, 0.016, 0.0027, 0.0047, 4, true, mistCol, col);
    applyAnchoredShip(az, elev, SHIP3_AZ, 0.0075, 0.0017, 0.0031, 1, false, mistCol, col);

    return col;
  }

  void main() {
    vec3 dir = normalize(vRayDir);
    // Reduce atmospheric glow immediately around the moon by 30% without darkening distant sky
    vec3 skyBaseCol = skyBase(dir, 0.70);
    vec3 sky = skyBaseCol;

    // Fine night stars peeking through cloud openings (varied cool/warm natural color temperature)
    vec3 starCoord = dir * 240.0;
    vec3 cell = floor(starCoord);
    float hStar = hash3(cell);
    float starDisc = smoothstep(0.40, 0.08, length(fract(starCoord) - 0.5));
    float starMag = mix(0.35, 1.0, pow(fract(hStar * 91.7), 2.0));
    float star = step(0.986, hStar) * starDisc * starMag * smoothstep(0.03, 0.24, dir.y) * (0.68 + 0.32 * sin(hStar * 80.0 + uScenarioTime * 0.7));
    vec3 starTint = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.88, 0.70), smoothstep(0.55, 0.95, fract(hStar * 137.3)));
    sky += starTint * star * 0.38;

    // Crisp procedural nocturnal moon along uLightDir (naturally occluded by volumetric clouds)
    float moonCos = dot(dir, uLightDir);
    if (moonCos > 0.9985) {
      float disc = smoothstep(0.99892, 0.99930, moonCos);
      vec3 upRef = abs(uLightDir.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
      vec3 rightM = normalize(cross(upRef, uLightDir));
      vec3 upM = cross(uLightDir, rightM);
      vec2 mUv = vec2(dot(dir, rightM), dot(dir, upM)) * 28.0;
      float maria = 0.80 + 0.20 * sin(mUv.x * 2.6 + cos(mUv.y * 2.1)) * cos(mUv.y * 3.0 - mUv.x * 1.5);
      sky += vec3(0.92, 0.95, 1.0) * disc * maria * 0.58;
    }

    vec3 finalCol = sky;

    // Sonora 3D volumetric cloud raymarch (camera stays below BASE=2200m)
    if (dir.y >= 0.002) {
      float t0 = max((BASE - cameraPosition.y) / dir.y, 0.0);
      float t1 = min((TOP - cameraPosition.y) / dir.y, ${SONORA_CLOUDS.maxDistance.toFixed(1)});
      if (t1 > t0) {
        float stepsF = clamp(uCloudSteps, ${SONORA_CLOUDS.minSteps.toFixed(1)}, float(MAX_CLOUD_STEPS));
        float stepLen = (t1 - t0) / stepsF;
        float jitter = ign(gl_FragCoord.xy);
        float cosA = dot(dir, uLightDir);
        float phase = mix(hg(cosA, 0.62), hg(cosA, -0.2), 0.3) * 4.0 * PI;
        // Dampen direct lunar scatter by 30% strictly in the region close to the moon (unchanged elsewhere)
        float nearMoonDamp = mix(1.0, 0.70, smoothstep(0.65, 0.985, cosA));

        float T = 1.0;
        vec3 S = vec3(0.0);
        float depthSum = 0.0;
        float weightSum = 0.0;

        // Precompute nearby aerial firework 3D cloud-deck light sources ONCE per pixel.
        // Each burst projects an effective 3D light anchor beneath the cloud base along its
        // sky region (merging co-located primary flash + secondary ember lights per shell)
        // and culls bursts whose 3D influence zone never reaches this ray's cloud segment.
        vec4 fwPosInvR2[MAX_LOCAL_FW];
        vec3 fwCol[MAX_LOCAL_FW];
        int fwCount = 0;

        for (int li = 0; li < MAX_LIGHTS; li++) {
          if (li >= uLightCount) break;
          vec3 lCol = uLightColorFw[li];
          if (lCol.r + lCol.g + lCol.b <= 0.0005) continue;

          // Explicit two-phase cloud gate via uLightMeta[li].x (1.0=aerial flash, ~0.34=sustained canopy,
          // 0.0=mortar/ascending rocket/Mine) paired with falloff safety gate (FR-005)
          float cloudGain = uLightMeta[li].x;
          if (cloudGain <= 0.005) continue;
          float falloffGate = 1.0 - smoothstep(0.014, 0.028, uLightPos[li].w);
          float burstWeight = cloudGain * falloffGate * smoothstep(2.0, 11.0, uLightPos[li].y);
          if (burstWeight <= 0.004) continue;

          vec3 toLightCam = uLightPos[li].xyz - cameraPosition;
          float lightCamDist = length(toLightCam);
          vec3 lightDir = toLightCam / max(lightCamDist, 1.0);

          // Bursts hidden below the curved sea horizon do not light overhead clouds
          float horizVis = smoothstep(-0.045, 0.025, lightDir.y);
          if (horizVis <= 0.005) continue;

          float cloudAlt = max(BASE - cameraPosition.y, 120.0);
          float effElev = max(lightDir.y, 0.095);
          vec3 anchorDir = normalize(vec3(lightDir.x, effElev, lightDir.z));
          float tCloud = min(cloudAlt / max(anchorDir.y, 0.095), 26000.0);
          vec3 cloudAnchor = cameraPosition + anchorDir * tCloud;

          // Position effective 3D light cleanly beneath cloud base so clouds are sculpted from below
          float belowOffset = clamp(tCloud * 0.085, 420.0, 920.0);
          vec3 pEff = vec3(cloudAnchor.x, BASE - belowOffset, cloudAnchor.z);

          float distNorm = clamp(lightCamDist / 2600.0, 0.0, 1.0);
          float areaR = max(uLightMeta[li].y, 1.0);
          float canopyExpand = 1.0 + clamp(areaR / 38.0, 0.0, 0.45);
          float rEff = clamp(tCloud * 0.24 * canopyExpand, 1150.0, 4200.0) * mix(1.0, 0.72, sqrt(distNorm));

          // Exact 3D ray-segment cull against this pixel's cloud traversal [t0, t1]
          vec3 camToPeff = pEff - cameraPosition;
          float tProj = clamp(dot(camToPeff, dir), t0, t1);
          vec3 rayDiff = pEff - (cameraPosition + dir * tProj);
          float maxRange = rEff * 4.2;
          if (dot(rayDiff, rayDiff) > maxRange * maxRange) continue;

          // Harmonized maritime distance curve: gentler up close (prevents near-burst cloud blow-out)
          // while staying clearly perceptible for far offshore bursts (2km..8km)
          float nearCloudTame = mix(0.68, 1.0, smoothstep(100.0, 520.0, lightCamDist));
          float farCloudFade = nearCloudTame / (1.0 + (lightCamDist / 4800.0) + (lightCamDist * lightCamDist) / 45000000.0);
          vec3 effCol = lCol * (burstWeight * horizVis * farCloudFade);
          float invR2 = 1.0 / (rEff * rEff);

          // Merge co-located primary flash + secondary ember lights from the same firework shell
          bool merged = false;
          int nearestSlot = -1;
          float nearestD2 = 1e30;
          for (int m = 0; m < MAX_LOCAL_FW; m++) {
            if (m >= fwCount) break;
            vec3 deltaP = pEff - fwPosInvR2[m].xyz;
            float d2m = dot(deltaP, deltaP);
            if (d2m < nearestD2) {
              nearestD2 = d2m;
              nearestSlot = m;
            }
            if (d2m < 176400.0) {
              fwCol[m] += effCol;
              merged = true;
              break;
            }
          }
          if (!merged && fwCount < MAX_LOCAL_FW) {
            for (int m = 0; m < MAX_LOCAL_FW; m++) {
              if (m == fwCount) {
                fwPosInvR2[m] = vec4(pEff, invR2);
                fwCol[m] = effCol;
                break;
              }
            }
            fwCount++;
          } else if (!merged && nearestSlot >= 0) {
            // Slots exhausted (dense finales with >8 aerial lights): instead of dropping this
            // light abruptly — which makes clouds pop in/out between identical neighbouring
            // shells — fold its energy into the nearest slot with a smooth Gaussian weight.
            // Zero extra registers/pass cost; far slots contribute ~0, so the fade is seamless.
            float sigma2 = max(rEff * rEff, 1.0);
            fwCol[nearestSlot] += effCol * exp(-nearestD2 / (2.0 * sigma2));
          }
        }

        for (int i = 0; i < MAX_CLOUD_STEPS; i++) {
          if (float(i) >= stepsF || T < 0.02) break;
          float t = t0 + (float(i) + jitter) * stepLen;
          vec3 p = cameraPosition + dir * t;
          float d = density(p, false);

          if (d > 0.004) {
            // Multi-step light march toward the moon for sculpted 3D self-shadowing (scaled to 2.2-3.2km cloud deck)
            float od = 0.0;
            float ls = 85.0;
            vec3 lp = p;
            for (int j = 0; j < LIGHT_STEPS; j++) {
              lp += uLightDir * ls;
              od += density(lp, true) * ls;
              ls *= 1.7;
            }

            float h = clamp((p.y - BASE) / (TOP - BASE), 0.0, 1.0);
            float beer = exp(-od * 0.0045);
            float powder = 1.0 - exp(-d * 6.5);
            vec3 direct = uLightColor * beer * mix(1.0, powder, 0.65) * phase * nearMoonDamp * (0.85 + 0.25 * uGlow);
            vec3 ambient = (uAmbUp * mix(0.28, 0.95, h) + uHorizon * 0.14) * 0.72;
            // Darken ONLY the clouds' ambient/lunar scatter so they stay moody & subtle against fireworks
            vec3 scatter = (direct * 1.15 + ambient) * 0.52;

            // Volumetric 3D firework cloud illumination with directional self-shadowing
            // & cloud-to-cloud occlusion so nearby clouds organically sculpt & block the burst light
            if (fwCount > 0) {
              vec3 fwIrradiance = vec3(0.0);
              vec3 fwDirAccum = vec3(0.0);
              float fwWeightSum = 0.0;

              for (int fi = 0; fi < MAX_LOCAL_FW; fi++) {
                if (fi >= fwCount) break;
                vec3 toFw = fwPosInvR2[fi].xyz - p;
                float d2 = dot(toFw, toFw);
                float normD2 = d2 * fwPosInvR2[fi].w;
                float farWin = 1.0 - smoothstep(9.0, 17.64, normD2);
                if (farWin <= 0.001) continue;
                // Smooth physical 3D inverse-square falloff (zero hard circular boundary)
                float atten = farWin / (1.0 + normD2 * 1.45 + normD2 * normD2 * 0.24);
                vec3 contrib = fwCol[fi] * atten;
                float lum = contrib.r * 0.299 + contrib.g * 0.587 + contrib.b * 0.114;
                fwIrradiance += contrib;
                fwDirAccum += (toFw * inversesqrt(max(d2, 1.0))) * lum;
                fwWeightSum += lum;
              }

              if (fwWeightSum > 0.002) {
                vec3 fwDir = fwDirAccum / max(length(fwDirAccum), 1e-4);

                // 4-step 3D volumetric light-march from voxel p toward the explosion:
                // step 0 (55m, full detail) sculpts fine cauliflower billow relief;
                // steps 1-3 (170m, 430m, 860m) cast internal & cloud-to-cloud shadows.
                float odFw = 0.0;
                vec3 flp = p;
                flp += fwDir * 55.0;
                if (flp.y >= BASE) {
                  odFw += density(flp, false) * 55.0;
                  flp += fwDir * 170.0;
                  if (flp.y >= BASE) {
                    odFw += density(flp, true) * 170.0;
                    flp += fwDir * 430.0;
                    if (flp.y >= BASE) {
                      odFw += density(flp, true) * 430.0;
                      flp += fwDir * 860.0;
                      if (flp.y >= BASE) {
                        odFw += density(flp, true) * 860.0;
                      }
                    }
                  }
                }

                // Dual-octave Beer-Lambert multi-scattering: bright facing undersides & rims,
                // dark self-shadowed cloud cores & cloud-cast shadow pockets
                float beerDirect = exp(-odFw * 0.0072);
                float beerMulti = exp(-odFw * 0.0019) * 0.22;
                float fwShadow = max(beerDirect, beerMulti);

                // Edge-preserving density response keeps thin wispy fringes luminous
                float fwEdge = mix(0.88, 1.18, 1.0 - exp(-d * 5.0));
                // Two-lobe Henyey-Greenstein phase: back-scatter off facing clouds + forward silver-lining on overhangs
                float cosFw = dot(dir, fwDir);
                float fwPhase = mix(mix(hg(cosFw, 0.42), hg(cosFw, -0.30), 0.55) * 4.0 * PI, 1.0, 0.55);
                // Natural upward-flux bias favoring cloud undersides over upper crowns
                float underside = mix(1.20, 0.42, h);

                vec3 fwLit = fwIrradiance * (fwShadow * fwEdge * fwPhase * underside * 0.11);
                // Chroma-preserving soft shoulder retains pure chemical firework colors & keeps
                // firework stars strictly brighter than background lit clouds (FR-005, FR-010)
                float fwPeak = max(fwLit.r, max(fwLit.g, fwLit.b));
                fwLit /= (1.0 + fwPeak * 1.15);
                scatter = min(scatter + fwLit, vec3(0.30));
              }
            }

            float sigma = d * 0.0095;
            float sT = exp(-sigma * stepLen);
            S += T * scatter * (1.0 - sT);
            depthSum += T * (1.0 - sT) * t;
            weightSum += T * (1.0 - sT);
            T *= sT;
          }
        }

        // Aerial perspective & seamless dissolution gently closer down toward the coastal mist
        float dist = weightSum > 0.0 ? depthSum / weightSum : t0;
        float air = exp(-dist / 38000.0);
        float horizonFade = smoothstep(0.002, 0.034, dir.y);
        float alpha = (1.0 - T) * horizonFade;
        S = mix(skyBaseCol * (1.0 - T), S, air) * horizonFade;

        finalCol = sky * (1.0 - alpha) + S;
      }
    }

    // Subtle local coastal atmospheric haze (Mie scatter around open canopies — Night Beach only, FR-006)
    if (dir.y > -0.02 && uLightCount > 0) {
      vec3 coastalHaze = vec3(0.0);
      float humidAlt = exp(-max(dir.y, 0.0) * 2.15) * smoothstep(-0.02, 0.04, dir.y);
      for (int li = 0; li < MAX_LIGHTS; li++) {
        if (li >= uLightCount) break;
        float hGain = uLightMeta[li].z;
        if (hGain <= 0.005) continue;
        vec3 lCol = uLightColorFw[li];
        if (lCol.r + lCol.g + lCol.b <= 0.0005) continue;

        vec3 toL = uLightPos[li].xyz - cameraPosition;
        float lDist = length(toL);
        if (lDist < 4.0) continue;
        vec3 lDir = toL / lDist;

        float hVis = smoothstep(-0.035, 0.02, lDir.y);
        if (hVis <= 0.005) continue;

        float cosTheta = clamp(dot(dir, lDir), -1.0, 1.0);
        float ang2 = max(0.0, 2.0 * (1.0 - cosTheta));

        float areaR = max(uLightMeta[li].y, 2.0);
        float angSpan = clamp((areaR * 1.65 + 7.5) / max(lDist, 25.0), 0.035, 0.34);
        float normA2 = ang2 / (angSpan * angSpan);

        float mieCore = exp(-normA2 * 0.85);
        float mieWide = 0.28 / (1.0 + normA2 * 0.42);
        float nearHazeTame = mix(0.65, 1.0, smoothstep(100.0, 500.0, lDist));
        float distAtten = nearHazeTame / (1.0 + (lDist / 4500.0) + (lDist * lDist) / 38000000.0);

        coastalHaze += lCol * (hGain * hVis * distAtten * (mieCore + mieWide) * 0.026);
      }
      float hPeak = max(coastalHaze.r, max(coastalHaze.g, coastalHaze.b));
      coastalHaze = coastalHaze * (0.095 / (0.095 + hPeak)) * (0.55 + 0.45 * humidAlt);
      finalCol += min(coastalHaze, vec3(0.095));
    }

    // Layer coastal mist, distant islands/headlands, coastal lights, lighthouse & anchored ships along horizon
    finalCol = applyHorizonCoastalScene(dir, finalCol);
    fragColor = vec4(finalCol, 1.0);
  }
`;

export const BEACH_OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uScenarioTime;

  out vec3 vWorldPos;
  out vec3 vNormal;
  out float vLandDist;

  const float WATER_Y = -2.0;

  // Must match getNightBeachShoreZ() in src/show/CameraState.ts
  float getShoreZ(float x) {
    return -29.0 + sin(x * 0.018) * 2.2 + cos(x * 0.007) * 3.0;
  }

  // Must match getNightBeachSurfaceY() in src/show/CameraState.ts
  float getBeachTerrainY(float x, float z, float landDist) {
    if (landDist <= 0.0) return WATER_Y;
    float slope = min(landDist * 0.032, 3.8);
    float duneT = clamp((landDist - 60.0) / 140.0, 0.0, 1.0);
    float dunes = duneT * duneT * (
      1.6 +
      0.9 * sin(x * 0.022 + z * 0.014) +
      0.55 * cos(x * 0.041 - z * 0.019)
    );
    return WATER_Y + slope + dunes;
  }

  float evalOceanWaveHeight(float x, float seaDist, float time) {
    if (seaDist <= 0.0) return 0.0;

    float shoreRamp = smoothstep(0.0, 10.0, seaDist);
    float farDamp = 1.0 - 0.78 * smoothstep(400.0, 3800.0, seaDist);
    float surfZone = smoothstep(8.0, 30.0, seaDist) * (1.0 - smoothstep(160.0, 240.0, seaDist));

    float xw =
      sin(x * 0.028) * 3.8 +
      cos(x * 0.012 - 0.7) * 5.2 +
      sin(x * 0.068 + 0.4) * 1.4;

    float p1 = (seaDist + xw * 0.55) * 0.145 + time * 1.15;
    float c1 = pow(0.5 + 0.5 * sin(p1), 2.5);

    float p2 = (seaDist - xw * 0.42) * 0.245 + time * 1.48 + 1.85;
    float c2 = pow(0.5 + 0.5 * sin(p2), 2.8);

    float p3 = (seaDist + x * 0.06) * 0.095 + time * 0.72;
    float w3 = sin(p3) * 0.28;

    float hSurf = (c1 * 1.15 + c2 * 0.68) * (0.35 + 0.65 * surfZone);
    return (hSurf + w3 * (1.0 - 0.5 * surfZone)) * shoreRamp * farDamp;
  }

  // Spherical Earth curvature vertical drop matching getNightBeachEarthDrop() in CameraState.ts
  float getEarthDrop(float x, float z) {
    float r = length(vec2(x, z - 66.0));
    float rCurve = max(r - 180.0, 0.0);
    return (rCurve * rCurve) / 320000.0;
  }

  float evalSurfaceY(float x, float z) {
    float drop = getEarthDrop(x, z);
    float landDist = z - getShoreZ(x);
    if (landDist > 0.0) {
      return getBeachTerrainY(x, z, landDist) - drop;
    }
    return WATER_Y + evalOceanWaveHeight(x, -landDist, uScenarioTime) - drop;
  }

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float x = wp.x;
    float z = wp.z;

    float shoreZ = getShoreZ(x);
    float landDist = z - shoreZ;
    float drop = getEarthDrop(x, z);
    float y = ((landDist > 0.0)
      ? getBeachTerrainY(x, z, landDist)
      : WATER_Y + evalOceanWaveHeight(x, -landDist, uScenarioTime)) - drop;

    float eps = 0.85;
    float hL = evalSurfaceY(x - eps, z);
    float hR = evalSurfaceY(x + eps, z);
    float hD = evalSurfaceY(x, z - eps);
    float hU = evalSurfaceY(x, z + eps);
    vec3 N = normalize(vec3(hL - hR, 2.0 * eps, hD - hU));

    wp.y = y;
    vWorldPos = wp.xyz;
    vNormal = N;
    vLandDist = landDist;

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const BEACH_OCEAN_FRAGMENT_SHADER = /* glsl */ `
  #define MAX_LIGHTS ${MAX_DYNAMIC_LIGHTS}

  ${SONORA_NIGHT_SKY_GLSL}

  uniform vec3 uAmbUp;
  uniform vec3 uAmbDown;
  uniform float uScenarioTime;
  uniform sampler2D uOceanFoamTex;
  uniform int uLightCount;
  uniform vec4 uLightPos[MAX_LIGHTS];
  uniform vec3 uLightColorFw[MAX_LIGHTS];
  uniform vec4 uLightMeta[MAX_LIGHTS];
  uniform sampler2D uReflSharpTex;
  uniform sampler2D uReflBlurTex;
  uniform mat4 uReflViewProj;
  uniform vec2 uReflUvScale;
  uniform float uHasReflTex;

  in vec3 vWorldPos;
  in vec3 vNormal;
  in float vLandDist;
  out vec4 fragColor;

  const float WATER_Y = -2.0;

  void main() {
    vec3 toFrag = vWorldPos - cameraPosition;
    float fragDist = length(toFrag);
    vec3 viewDir = toFrag / max(fragDist, 1e-3);
    vec3 V = -viewDir;
    vec2 xz = vWorldPos.xz;

    vec4 texBroad = texture(uOceanFoamTex, xz * 0.0085 + vec2(0.0, uScenarioTime * 0.010));
    vec4 texMed   = texture(uOceanFoamTex, xz * 0.032 + vec2((texBroad.a - 0.5) * 0.16, uScenarioTime * 0.032));
    vec4 texFine  = texture(uOceanFoamTex, xz * 0.115 - vec2(uScenarioTime * 0.010, -uScenarioTime * 0.042));
    vec4 texSand  = texture(uOceanFoamTex, xz * 0.085);

    // Rhythmic swash wave tongue advancing & receding smoothly over the wet sandy beach
    float swashPhase = uScenarioTime * 0.88 + xz.x * 0.022 + (texBroad.a - 0.5) * 3.4;
    float swashCycle = 0.5 + 0.5 * sin(swashPhase);
    float swashReach = -1.5 + swashCycle * 9.5;
    float shoreDelta = vLandDist - swashReach;
    float isSand = smoothstep(-0.6, 0.85, shoreDelta);

    // Multi-scale water ripples with distance anti-aliasing so distant ocean stays silky out to 10km
    float fineDistFade = 1.0 - smoothstep(140.0, 580.0, fragDist);
    float rippleDistFade = 1.0 - 0.74 * smoothstep(280.0, 2200.0, fragDist);
    vec2 sonoraSlope = vec2(
      cos(xz.x * 0.28 + uScenarioTime * 1.25) + 0.55 * fineDistFade * cos(xz.x * 0.65 - xz.y * 0.35 + uScenarioTime * 1.9),
      cos(xz.y * 0.26 + uScenarioTime * 1.05) + 0.55 * fineDistFade * cos(xz.y * 0.62 + xz.x * 0.42 + uScenarioTime * 1.55)
    ) * (0.045 * rippleDistFade);
    // Broad long-wavelength open-ocean swells kept subtly visible across multi-kilometer distances
    vec2 farSwellSlope = vec2(
      (texBroad.b - 0.5) * 0.16,
      (texBroad.g - 0.5) * 0.22
    ) * (1.0 - 0.45 * smoothstep(2500.0, 9000.0, fragDist));

    vec3 ripplePerturb = vec3(
      (texMed.b - 0.5) * 0.18 * rippleDistFade + (texFine.b - 0.5) * 0.11 * fineDistFade + sonoraSlope.x + farSwellSlope.x,
      0.0,
      (texMed.g - 0.5) * 0.22 * rippleDistFade + (texFine.b - 0.5) * 0.13 * fineDistFade + sonoraSlope.y + farSwellSlope.y
    );
    vec3 sandPerturb = vec3(
      (texSand.b - 0.5) * 0.08,
      0.0,
      (texSand.a - 0.5) * 0.08
    );
    vec3 N = normalize(vNormal + mix(ripplePerturb, sandPerturb, isSand));

    // Moonlit hemisphere lighting from Sonora atmosphere (uAmbUp/uAmbDown + direct uLightColor)
    vec3 moonHemisphere = mix(uAmbDown, uAmbUp, N.y * 0.5 + 0.5);
    float moonNdl = max(dot(N, uLightDir), 0.0);
    vec3 moonDirect = uLightColor * moonNdl;

    // ------------------------------------------------------------------
    // 1. Dark Nocturnal Sandy Shore + Glossy Wet Swash Band
    // ------------------------------------------------------------------
    float wetBand = smoothstep(20.0, 0.0, max(shoreDelta, 0.0));
    float sandGrain = 0.82 + 0.36 * texSand.b;
    float sandContours = 0.90 + 0.18 * texBroad.g;
    vec3 drySandAlbedo = vec3(0.44, 0.38, 0.29) * sandGrain * sandContours;
    vec3 wetSandAlbedo = vec3(0.07, 0.06, 0.05) * sandGrain;
    vec3 sandAlbedo = mix(drySandAlbedo, wetSandAlbedo, wetBand * 0.86);
    vec3 sandBase = sandAlbedo * (moonHemisphere * 1.15 + moonDirect * 0.32 + vec3(0.013, 0.011, 0.0085));

    float backFade = 1.0 - 0.75 * smoothstep(240.0, 1400.0, vLandDist);
    sandBase *= backFade;

    // ------------------------------------------------------------------
    // 2. Per-Pixel Breaking Surf Lines & Lacy Retreating Sea Foam
    // ------------------------------------------------------------------
    float seaDist = max(-vLandDist, 0.0);
    float xw =
      sin(xz.x * 0.028) * 3.8 +
      cos(xz.x * 0.012 - 0.7) * 5.2 +
      sin(xz.x * 0.068 + 0.4) * 1.4;

    float p1 = (seaDist + xw * 0.55) * 0.145 + uScenarioTime * 1.15;
    float s1 = 0.5 + 0.5 * sin(p1);
    float p2 = (seaDist - xw * 0.42) * 0.245 + uScenarioTime * 1.48 + 1.85;
    float s2 = 0.5 + 0.5 * sin(p2);

    float breakerZone1 = smoothstep(16.0, 42.0, seaDist) * (1.0 - smoothstep(155.0, 225.0, seaDist));
    float breakerZone2 = smoothstep(6.0, 24.0, seaDist) * (1.0 - smoothstep(95.0, 145.0, seaDist));

    float lateralBreak1 = smoothstep(0.18, 0.76, texBroad.a * 0.65 + texMed.g * 0.45);
    float lateralBreak2 = smoothstep(0.22, 0.78, (1.0 - texBroad.a) * 0.55 + texMed.g * 0.55);

    float crest1 = smoothstep(0.68, 0.94, s1) * breakerZone1 * (0.35 + 0.78 * lateralBreak1);
    float crest2 = smoothstep(0.72, 0.96, s2) * breakerZone2 * (0.30 + 0.75 * lateralBreak2);
    float crestFoam = clamp(max(crest1, crest2 * 0.92) * (0.72 + 0.45 * texFine.g), 0.0, 1.0);

    float swashLip =
      smoothstep(-3.4, -0.35, shoreDelta) *
      smoothstep(0.85, -0.15, shoreDelta) *
      (0.65 + 0.55 * texMed.g);

    float shallowZone = smoothstep(62.0, 4.0, seaDist) * (1.0 - isSand);
    float laceNet = smoothstep(0.32, 0.76, texMed.r * 0.68 + texFine.r * 0.58);
    float laceClump = smoothstep(0.18, 0.78, texBroad.g * 0.60 + texMed.g * 0.50);
    float wakeBands =
      (smoothstep(0.38, 0.80, s1) * breakerZone1 + smoothstep(0.42, 0.82, s2) * breakerZone2) *
      laceNet * 0.68;
    float shallowLace = shallowZone * laceNet * (0.42 + 0.68 * laceClump) * 0.95;

    float foam = clamp(max(max(swashLip, shallowLace), max(crestFoam, wakeBands)), 0.0, 1.0);
    foam *= (1.0 - smoothstep(210.0, 320.0, seaDist));
    foam *= (1.0 - isSand * 0.94);

    // ------------------------------------------------------------------
    // 3. Realistic Midnight Ocean (brighter near moon, fading to near-darkness away from moon)
    // ------------------------------------------------------------------
    vec3 Rsky = reflect(viewDir, N);
    Rsky.y = abs(Rsky.y);
    float fresnel = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, N), 0.0, 1.0), 5.0);

    // Azimuthal moonlight falloff: 1.0 near the moon (unchanged), tapering down to ~0.14 far from the moon
    vec2 viewXZ = normalize(viewDir.xz + vec2(1e-5));
    vec2 moonXZ = normalize(uLightDir.xz + vec2(1e-5));
    float moonAzim = pow(smoothstep(-0.10, 0.98, dot(viewXZ, moonXZ)), 2.2);
    float oceanMoonFalloff = mix(0.14, 1.0, moonAzim);

    // Subtle deep-water body & front-slope shading modulated by lunar proximity
    float waveFrontFace = clamp(N.z * 0.75 + 0.55, 0.30, 1.15);
    vec3 deepWaterCol = vec3(0.0014, 0.0024, 0.0044) * waveFrontFace * oceanMoonFalloff;
    vec3 shallowWaterCol = vec3(0.0024, 0.0036, 0.0058) * waveFrontFace * oceanMoonFalloff;
    vec3 waterBase = mix(deepWaterCol, shallowWaterCol, shallowZone * 0.70);

    // Physical nocturnal horizon-to-zenith reflection driven strictly by continuous wave normal Rsky.y
    float reflElev = pow(smoothstep(0.0, 0.42, Rsky.y), 0.72);
    vec3 oceanSkyHorizon = vec3(0.0058, 0.0086, 0.0155);
    vec3 oceanSkyZenith = vec3(0.0008, 0.0014, 0.0032);
    vec3 skyRefl = (mix(oceanSkyHorizon, oceanSkyZenith, reflElev) + skyBase(Rsky, 1.0) * 0.45) * oceanMoonFalloff;

    // Pure continuous wave-normal moonlight reflection (no artificial grid dots!)
    vec3 moonReflDir = normalize(vec3(uLightDir.x, 0.24, uLightDir.z));
    float rDotM = max(dot(Rsky, moonReflDir), 0.0);
    vec3 moonTint = uLightColor * vec3(1.18, 1.12, 1.04);
    vec3 moonSpec = moonTint * (
      pow(rDotM, 240.0) * 5.0 +
      pow(rDotM, 48.0) * 0.44 +
      pow(rDotM, 9.0) * 0.08
    ) * (1.0 - foam * 0.82);

    vec3 waterLit = mix(waterBase, skyRefl, clamp(fresnel * 0.82 + 0.10, 0.0, 0.90))
                  + min(moonSpec, vec3(0.62));

    // Subtle wave-rippled ocean reflections of distant shoreline lights, lighthouse & anchored ships
    float az = atan(viewDir.x, -viewDir.z);
    float distReflMask = smoothstep(260.0, 1800.0, seaDist) * (1.0 - foam * 0.85) * (1.0 - isSand);
    if (distReflMask > 0.005) {
      float waveRipple = smoothstep(-0.04, 0.16, N.z + 0.055) * (0.45 + 0.55 * fresnel);
      float azWarp = az + N.x * 0.036;
      vec3 horRefl = vec3(0.0);

      // Left bay distant village warm amber shimmer along the dark left sea
      float leftTownBand = smoothstep(-1.16, -1.04, azWarp) * smoothstep(-0.48, -0.56, azWarp);
      float townStreak = 0.55 + 0.45 * sin(azWarp * 195.0 + 1.1) * cos(azWarp * 83.0 - 0.6);
      horRefl += vec3(0.095, 0.052, 0.018) * leftTownBand * townStreak * 0.36;

      // Rotating lighthouse water reflection (exact sync with sky beacon)
      float lhP = lighthousePulse(uScenarioTime);
      float lhCol = exp(-pow((azWarp - LH_AZ) / 0.015, 2.0));
      horRefl += vec3(0.24, 0.21, 0.15) * lhCol * (0.04 + 0.68 * lhP);

      // Thin delicate shimmering trails beneath each anchored ship
      float s1 = exp(-pow((azWarp - SHIP1_AZ) / 0.009, 2.0)) * 0.34;
      float s2 = exp(-pow((azWarp - SHIP2_AZ) / 0.014, 2.0)) * 0.48;
      float s3 = exp(-pow((azWarp - SHIP3_AZ) / 0.007, 2.0)) * 0.24;
      horRefl += vec3(0.11, 0.085, 0.052) * (s1 + s2 + s3);

      waterLit += horRefl * waveRipple * distReflMask;
    }

    // Much darker, natural midnight sea-foam (dimmer away from moon; still lights up under fireworks)
    float foamShading = 0.68 + 0.38 * waveFrontFace;
    float foamMoonFalloff = mix(0.38, 1.0, moonAzim);
    vec3 foamBase = (vec3(0.011, 0.013, 0.017) + moonDirect * 0.18) * foamMoonFalloff * (0.76 + 0.36 * texFine.g) * foamShading;
    vec3 oceanSurface = mix(waterLit, foamBase, foam);

    vec3 wetSkySheen = (skyRefl + moonSpec * 0.28) * fresnel * wetBand * 0.62;
    vec3 baseCol = mix(oceanSurface, sandBase + wetSkySheen, isSand);

    // ------------------------------------------------------------------
    // 4. Hybrid Planar Particle Reflection + Depth-Accurate Cox-Munk Ocean Column (FR-003, FR-004, FR-010)
    // ------------------------------------------------------------------
    // Camera-aligned horizontal basis so 360° free-camera reflections stretch along real depth (firework -> viewer)
    vec2 viewHoriz = normalize(vec2(viewDir.x, viewDir.z) + vec2(1e-5, 0.0));
    vec2 viewRight = vec2(-viewHoriz.y, viewHoriz.x);
    float waveSlopeFwd = dot(N.xz, viewHoriz) / max(N.y, 0.25);
    float waveSlopeRight = dot(N.xz, viewRight) / max(N.y, 0.25);

    vec2 nReflXZ = viewHoriz * (waveSlopeFwd * 1.45) + viewRight * (waveSlopeRight * 0.55);
    vec3 Nrefl = normalize(vec3(nReflXZ.x, 1.0, nReflXZ.y));
    vec3 R = reflect(viewDir, Nrefl);

    vec3 planarRefl = vec3(0.0);
    if (uHasReflTex > 0.5) {
      // Anchor projection on mirror plane y = WATER_Y to compensate getEarthDrop offshore
      // and gentle sand slope on the wet swash band before applying wave-normal warp
      vec3 planarBase = vec3(vWorldPos.x, WATER_Y, vWorldPos.z);
      vec4 reflClip = uReflViewProj * vec4(planarBase, 1.0);
      if (reflClip.w > 0.1) {
        vec2 baseUv = (reflClip.xy / reflClip.w) * 0.5 + 0.5;
        // Hybrid ocean zone factor: 0.0 in breaking surf/nearshore -> 1.0 in calmer open sea
        float openSeaT = smoothstep(75.0, 420.0, seaDist);
        float leverX = mix(0.052, 0.022, openSeaT);
        float leverY = mix(0.125, 0.052, openSeaT);

        // Wave-normal UV perturbation (wet sand uses smoother micro-grain perturbation)
        vec2 surfWarp = vec2(waveSlopeRight * leverX, waveSlopeFwd * leverY);
        vec2 sandWarp = vec2(waveSlopeRight * 0.018, waveSlopeFwd * 0.025);
        vec2 uv = baseUv + mix(surfWarp, sandWarp, isSand);

        float uvEdge =
          smoothstep(0.0, 0.04, uv.x) * smoothstep(1.0, 0.96, uv.x) *
          smoothstep(0.0, 0.04, uv.y) * smoothstep(1.0, 0.96, uv.y);

        vec2 uvMin = vec2(0.001);
        vec2 uvMax = max(uReflUvScale - vec2(0.001), vec2(0.002));

        if (uvEdge > 0.001) {
          vec2 sampleUv = clamp(uv * uReflUvScale, uvMin, uvMax);
          vec3 sharpCol = texture(uReflSharpTex, sampleUv).rgb;
          vec3 blurCol = texture(uReflBlurTex, sampleUv).rgb;

          // Secondary vertical wave-face shimmer tap in rough surf zone (echoes reference photo streaks)
          vec2 streakUv = clamp(
            (uv + vec2(0.0, waveSlopeFwd * 0.048 * (1.0 - openSeaT * 0.55))) * uReflUvScale,
            uvMin,
            uvMax
          );
          vec3 blurCol2 = texture(uReflBlurTex, streakUv).rgb;
          vec3 surfBlur = mix(blurCol, 0.5 * (blurCol + blurCol2), 1.0 - openSeaT * 0.55);

          // Wave-crest glint vs dark wave trough modulation in nearshore surf,
          // transitioning smoothly into continuous reflection in open sea
          float waveCatch = mix(0.44, 1.32, smoothstep(-0.15, 0.24, -waveSlopeFwd + 0.06));
          float zoneMod = mix(waveCatch, mix(0.84, 1.14, waveCatch * 0.75), openSeaT);

          vec3 oceanPlanar =
            (surfBlur * mix(0.92, 0.36, openSeaT) + sharpCol * mix(0.32, 0.86, openSeaT)) * zoneMod;
          vec3 wetSandPlanar = blurCol * 0.50;

          planarRefl = mix(oceanPlanar, wetSandPlanar, isSand) * uvEdge;
        }

        // Far-sea reflected-ray glitter tap: projects real wave-tilted ray R_wave upward into mirrorCamera
        // so distant offshore bursts high above the horizon cast real multi-colored glints across distant swells!
        if (isSand < 0.5 && seaDist > 55.0) {
          vec2 nGlintXZ = viewHoriz * (waveSlopeFwd * 2.15) + viewRight * (waveSlopeRight * 0.85);
          vec3 Nglint = normalize(vec3(nGlintXZ.x, 1.0, nGlintXZ.y));
          vec3 Rglint = reflect(viewDir, Nglint);
          if (Rglint.y > 0.005) {
            float glintReach = clamp(fragDist * 0.45, 20.0, 900.0);
            vec4 glintClip = uReflViewProj * vec4(planarBase + Rglint * glintReach, 1.0);
            if (glintClip.w > 0.1) {
              vec2 gUv = (glintClip.xy / glintClip.w) * 0.5 + 0.5;
              float gEdge =
                smoothstep(0.0, 0.04, gUv.x) * smoothstep(1.0, 0.96, gUv.x) *
                smoothstep(0.0, 0.04, gUv.y) * smoothstep(1.0, 0.96, gUv.y);
              if (gEdge > 0.001) {
                vec3 glintBlur = texture(uReflBlurTex, clamp(gUv * uReflUvScale, uvMin, uvMax)).rgb;
                float crestMask = smoothstep(-0.08, 0.18, -waveSlopeFwd + 0.04);
                float farGlintWeight = smoothstep(55.0, 260.0, seaDist) * (0.42 + 0.68 * crestMask) * 0.88;
                planarRefl = max(planarRefl, glintBlur * farGlintWeight * gEdge);
              }
            }
          }
        }
      }
    }

    vec3 fwReflect = vec3(0.0);
    vec3 fwColumn = vec3(0.0);
    vec3 fwDiffuse = vec3(0.0);

    float glossMask = mix(1.0 - foam * 0.72, wetBand * 0.58, isSand);
    // Keep nocturnal dry sand dark and focus colored bounce subtly on wet swash & breaking foam
    float diffuseAlbedo = mix(foam * 0.34 + 0.012, 0.048 + wetBand * 0.085, isSand);

    // Anisotropic ocean wave slope roughness (Cox-Munk / GGX): crisp, wave-broken nocturnal sheen like moonlight
    float openSeaRough = smoothstep(70.0, 520.0, seaDist);
    float sigmaLongBase = mix(0.28, 0.175, openSeaRough);
    float sigmaLatBase = mix(0.056, 0.030, openSeaRough);
    // High-contrast wave-crest breakup so troughs stay dark and wave fronts catch sparkling glints
    float rawBreakup = mix(
      smoothstep(-0.14, 0.22, -waveSlopeFwd + 0.045),
      smoothstep(-0.08, 0.13, -waveSlopeFwd + 0.020),
      openSeaRough
    );
    float swellBreakup = 0.05 + 0.95 * pow(rawBreakup, 1.50);
    // Crisp capillary wave-facet sparkle (echoes moonlight water texture instead of uniform hazy glow)
    float fineSparkle = pow(clamp(texMed.b * 0.52 + texFine.b * 0.48, 0.0, 1.0), 1.65);
    float capillaryGlint = 0.28 + 1.45 * fineSparkle;

    for (int i = 0; i < MAX_LIGHTS; i++) {
      if (i >= uLightCount) break;
      vec3 lCol = uLightColorFw[i];
      if (lCol.r + lCol.g + lCol.b <= 0.0005) continue;

      // Anchor above-sea gate near WATER_Y (-2.0) so low Mine jets & surface bursts light water strongly
      float aboveSea = smoothstep(-2.25, 0.45, uLightPos[i].y);
      if (aboveSea <= 0.005) continue;

      // Suppress reflections from distant launches still hidden below the curved sea horizon (matches sky clouds!)
      vec3 toLightCam = uLightPos[i].xyz - cameraPosition;
      float lightCamDist = length(toLightCam);
      float lightElevCam = toLightCam.y / max(lightCamDist, 1.0);
      float horizVis = smoothstep(-0.045, 0.02, lightElevCam);
      if (horizVis <= 0.005) continue;

      vec3 toLight = uLightPos[i].xyz - vWorldPos;
      float d2 = dot(toLight, toLight);
      float d = sqrt(max(d2, 0.001));
      vec3 L = toLight / d;

      float areaR = max(uLightMeta[i].y, 1.0);
      float effD2 = max(d2 - areaR * areaR * 0.20, 1.0);

      // 1. Local near-field specular + localized diffuse (keeps beach sand dark outside nearby/low bursts)
      float attenRefl = 1.0 / (1.0 + effD2 * (uLightPos[i].w * 0.32));
      float attenDiff = 1.0 / (1.0 + effD2 * (uLightPos[i].w * 0.55));

      float specExp = mix(26.0, 10.0, clamp(areaR / 28.0, 0.0, 1.0));
      float RdotL = max(dot(R, L), 0.0);
      float specTight = pow(RdotL, specExp) * 1.10;
      float specBroad = pow(RdotL, 4.2) * 0.34;
      fwReflect += lCol * aboveSea * horizVis * (specTight + specBroad) * attenRefl;

      float NdotL = max(dot(N, L), 0.06);
      fwDiffuse += lCol * aboveSea * horizVis * attenDiff * NdotL;

      // 2. Depth-accurate anisotropic GGX ocean glitter column (physical half-vector H = normalize(L + V)).
      // Heavy-tailed GGX reflects BOTH steep overhead bursts (1500cm) on nearshore waves AND tight distant
      // columns (1.5km..3.5km) toward the horizon, while vanishing naturally BEHIND each firework.
      vec3 H = normalize(L + V);
      if (H.y > 0.06) {
        float hFwd = dot(H.xz, viewHoriz) / H.y;
        float hRight = dot(H.xz, viewRight) / H.y;

        float dSlopeFwd = hFwd - waveSlopeFwd * mix(1.05, 1.45, openSeaRough);
        float dSlopeRight = hRight - waveSlopeRight * 0.90;

        // Lateral column width narrows naturally for far bursts and widens with open canopies
        float angRad = clamp(areaR / max(d, 12.0), 0.010, 0.24);
        float sigX = sqrt(sigmaLatBase * sigmaLatBase + angRad * angRad * 0.36);
        float sigZ = sigmaLongBase + angRad * 0.24;

        float nx = dSlopeRight / sigX;
        float nz = dSlopeFwd / sigZ;
        float q = nx * nx + nz * nz;

        float ggxCore = 1.0 / pow(1.0 + q * 0.58, 2.2);
        float ggxSheen = (0.14 / pow(1.0 + q * 0.18, 1.6)) * (1.0 - 0.55 * openSeaRough);

        // Natural maritime atmospheric falloff: clear progressive depth drop from 150m -> 500m -> 1.5km -> 3.5km+
        float farAtmo = 1.0 / (1.0 + (lightCamDist / 3200.0) + (lightCamDist * lightCamDist) / 20000000.0);
        float isRocketSmall = smoothstep(0.032, 0.052, uLightPos[i].w);
        float rocketGate = 1.0 - 0.88 * isRocketSmall;

        // Physical near-to-far irradiance balance (no inverted boost crushing near bursts)
        float columnBoost = mix(1.14, 0.86, smoothstep(140.0, 1400.0, lightCamDist));
        // Progressive offshore shoreline taper: 1500cm reaches breaking surf; 1.5km & 3.5km recede naturally toward the horizon
        float shoreRecede = mix(190.0, 410.0, smoothstep(1200.0, 3600.0, lightCamDist));
        float farShoreTaper = mix(1.0, smoothstep(22.0, shoreRecede, seaDist), smoothstep(450.0, 2200.0, lightCamDist));
        float farSandMask = mix(1.0, (1.0 - smoothstep(160.0, 620.0, lightCamDist)) * 0.34, isSand);

        fwColumn += lCol * aboveSea * horizVis * farAtmo * rocketGate * farShoreTaper * farSandMask *
                    (ggxCore * 0.94 + ggxSheen) * columnBoost * swellBreakup * capillaryGlint;
      }
    }

    // Balanced reflection composition: crisp multi-color planar detail up close & mid-sea,
    // sparkling wave-broken GGX shimmer column toward the horizon (calibrated to moonlight scale)
    float planarDistGain = mix(0.72, 0.86, smoothstep(140.0, 900.0, fragDist));
    vec3 combinedRefl =
      ((planarRefl * planarDistGain + fwReflect * 0.28) * (0.24 + fresnel * 0.88) +
       fwColumn * 0.82 * (0.16 + fresnel * 1.02)) * glossMask;
    // Max-channel (chroma-preserving) HDR shoulder prevents whiteout in 20+ firework finales (FR-010)
    float reflPeak = max(combinedRefl.r, max(combinedRefl.g, combinedRefl.b));
    vec3 reflTerm = combinedRefl * (0.52 / (1.0 + reflPeak * 0.68));

    vec3 rawDiff = fwDiffuse * diffuseAlbedo;
    float diffPeak = max(rawDiff.r, max(rawDiff.g, rawDiff.b));
    vec3 diffTerm = rawDiff * (0.18 / (1.0 + diffPeak * 1.40));

    vec3 litCol = baseCol + diffTerm;

    // ------------------------------------------------------------------
    // 5. Seamless Curved-Horizon Distance Fog (melts ocean base into horizon sky while letting
    //    distant firework reflections shimmer subtly through coastal mist)
    // ------------------------------------------------------------------
    float camH = max(cameraPosition.y + 2.0, 0.5);
    float rHor = min(sqrt(320000.0 * camH + 32400.0), 10000.0);
    float f = pow(smoothstep(rHor * 0.68, rHor * 1.15, fragDist), 1.55);
    vec3 horizonSkyCol = skyBase(viewDir, 0.70) + coastalSeaMist(viewDir, 0.002);
    float reflMistTransmit = 1.0 - f * 0.45;
    vec3 finalCol = mix(litCol, horizonSkyCol, f) + reflTerm * reflMistTransmit;

    fragColor = vec4(finalCol, 1.0);
  }
`;
