/* ═══════════════════════════════════════════════════════════════════════════
   src/shaders.js — WebGL 2 GLSL 300 es Shaders (Definitive Architecture)
   - Physical-scale decoupled vertex decoding via `uniform float uVoxelSize`
     (100% world-unit invariant across 1.0x and 1.125x uniform voxel scale).
   - Continuous 4-phase simplex blending (`uniform vec4 uPhaseWeights`) —
     zero backward snapping during rapid mid-transition phase switches!
   - Deep volcanic blood-crimson Instability, incandescent diamond-white
     Zenith, molten honey-amber Rekindling, and brooding iron-obsidian
     Depletion photosphere dynamics with discrete per-voxel (`vCellLocal`)
     DKIST convection and live-altitude polar bounce lighting (`uPolarY`).
   - Expanded 235-unit omnidirectional star shadow cubemap + configurable
     shadow quality modes (`uShadowMode`) + rich 3D parallax cosmos.
   ═══════════════════════════════════════════════════════════════════════════ */

const GLSL_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DShadow;
`;

const GLSL_COMMON = `
const float PI = 3.14159265359;
const float TAU = 6.28318530718;

uniform vec3 uEye, uKeyDir, uKeyCol, uSkyAmb, uGndAmb, uStarCol, uCoronaCol;
uniform vec4 uPhaseWeights;
uniform float uTime, uStarDrift, uPhaseTransPulse, uStarScale, uStarPow, uPolarY;
uniform float uCoilPow, uThermal, uReserve, uPolarGlow, uDischargeBuild, uVesselCharge, uAnomalyPulse, uConv, uConvBreath, uConvAwaken, uInstab, uResView, uIgnite, uDormant, uEffectsOn, uShadowMode;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm2(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise2(p);
    p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.03 + vec2(3.1, 1.9);
    a *= 0.5;
  }
  return s;
}
float vnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i), n100 = hash31(i + vec3(1,0,0));
  float n010 = hash31(i + vec3(0,1,0)), n110 = hash31(i + vec3(1,1,0));
  float n001 = hash31(i + vec3(0,0,1)), n101 = hash31(i + vec3(1,0,1));
  float n011 = hash31(i + vec3(0,1,1)), n111 = hash31(i + vec3(1,1,1));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}
float fbm3(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise3(p);
    p = p * 2.03 + vec3(13.1, 7.7, 19.3);
    a *= 0.5;
  }
  return s;
}
`;

// Watertight 4x4x4 Solid Module Orbital Assembly (ordered helical streams with solid exposed module faces!)
const GLSL_ASSEMBLY = `
uniform float uAsm;
uniform float uAsmSeed;
uniform float uVoxelSize;

vec4 evalModuleAssembly(vec3 wp, vec3 wpMod, vec3 cell, vec3 lpCenter) {
  if (uAsm >= 0.999) return vec4(wp, 0.0);
  vec3 modId = floor(cell * 0.25);
  float h1 = hash31(modId + uAsmSeed * 17.3);
  float ang = atan(-wpMod.z, wpMod.x) / TAU + 0.5;
  float delay = clamp(fract(ang + uAsmSeed * 0.23) * 0.54 + h1 * 0.08, 0.0, 0.62);
  float prog = clamp((uAsm - delay) / 0.38, 0.0, 1.0);
  if (prog <= 0.002) return vec4(wp, -1.0);

  float ease = prog * prog * prog * (prog * (prog * 6.0 - 15.0) + 10.0);
  float rem = 1.0 - ease;

  // Solid 4x4x4 module arrives with coherent orbital spiral & subtle rigid self-alignment
  float radDist = max(length(wpMod.xz), 4.0);
  vec2 radDir = wpMod.xz / radDist;
  float spiralAng = rem * rem * 1.48;
  float cs = cos(spiralAng), sn = sin(spiralAng);
  vec3 rel = wp - wpMod;
  float spinM = rem * rem * (h1 > 0.5 ? 1.8 : -1.8);
  float cm = cos(spinM), sm = sin(spinM);
  vec3 rotRel = vec3(rel.x * cm - rel.z * sm, rel.y, rel.x * sm + rel.z * cm);

  vec2 rotModXZ = vec2(wpMod.x * cs - wpMod.z * sn, wpMod.x * sn + wpMod.z * cs);
  float radialPush = pow(rem, 1.62) * 48.0;
  float axialDrift = pow(rem, 1.52) * ((wpMod.y >= 0.0 ? 20.0 : -20.0) + (h1 - 0.5) * 9.0);
  vec3 modPos = vec3(rotModXZ.x + radDir.x * radialPush, wpMod.y + axialDrift, rotModXZ.y + radDir.y * radialPush);
  vec3 outPos = modPos + rotRel;

  float flash = smoothstep(0.64, 0.92, prog) * (1.0 - smoothstep(0.92, 1.0, prog));
  return vec4(outPos, flash);
}
`;

const GLSL_LIGHTING = `
uniform sampler2DShadow uShadowMap;
uniform samplerCube uStarShadowCube;
uniform mat4 uLightVP;
uniform float uShadowTexel;

const float STAR_SHADOW_FAR = 300.0;

float decodeDepth16(vec4 rgba) {
  return (rgba.r + rgba.g * (1.0 / 255.0)) * STAR_SHADOW_FAR;
}

float sampleStarShadow(vec3 wp, vec3 wn) {
  if (uShadowMode < 0.5) return 1.0;
  float dist = length(wp);
  if (dist > STAR_SHADOW_FAR - 5.0) return 1.0;
  vec3 dir = wp / max(dist, 1e-3);
  float bias = 1.75 + (1.0 - clamp(dot(wn, -dir), 0.0, 1.0)) * 1.55;
  if (uShadowMode < 1.5) {
    float lit1 = (dist - bias <= decodeDepth16(texture(uStarShadowCube, dir))) ? 1.0 : 0.0;
    return mix(0.24, 1.0, lit1);
  }
  vec3 up = abs(dir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 tx = normalize(cross(up, dir));
  vec3 ty = cross(dir, tx);
  float spread = 0.0082;

  float lit = 0.0;
  lit += (dist - bias <= decodeDepth16(texture(uStarShadowCube, dir))) ? 1.0 : 0.0;
  lit += (dist - bias <= decodeDepth16(texture(uStarShadowCube, dir + tx * spread))) ? 1.0 : 0.0;
  lit += (dist - bias <= decodeDepth16(texture(uStarShadowCube, dir - tx * spread))) ? 1.0 : 0.0;
  lit += (dist - bias <= decodeDepth16(texture(uStarShadowCube, dir + ty * spread))) ? 1.0 : 0.0;
  lit += (dist - bias <= decodeDepth16(texture(uStarShadowCube, dir - ty * spread))) ? 1.0 : 0.0;
  return mix(0.20, 1.0, lit * 0.20);
}

float sampleKeyShadow(vec3 wp, vec3 wn) {
  if (uShadowMode < 0.5) return 1.0;
  vec4 q = uLightVP * vec4(wp + wn * 0.36 + uKeyDir * 0.20, 1.0);
  vec3 s = q.xyz * 0.5 + 0.5;
  if (s.z > 1.0 || any(lessThan(s.xy, vec2(0.0))) || any(greaterThan(s.xy, vec2(1.0)))) return 1.0;
  float rot = TAU * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  int taps = uShadowMode < 1.5 ? 4 : 8;
  float invTaps = uShadowMode < 1.5 ? 0.25 : 0.125;
  float acc = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= taps) break;
    float r = sqrt((float(i) + 0.5) * invTaps);
    float a = rot + float(i) * 2.3999632;
    acc += texture(uShadowMap, vec3(s.xy + vec2(cos(a), sin(a)) * r * uShadowTexel * 2.8, s.z - 0.0012));
  }
  return acc * invTaps;
}

vec3 evalStarLight(vec3 wp, vec3 wn, vec3 vv, vec3 alb, float metal, float gloss, float ao, out float outStarSh) {
  float dist = length(wp);
  outStarSh = 1.0;
  if (dist > 420.0) return vec3(0.0);
  vec3 toS = -wp / max(dist, 1e-3);
  float starR = 33.4 * uStarScale;
  float surfD = max(dist - starR, 6.0);
  float att = 1.0 / (1.0 + surfD * surfD * 0.00018);
  float sinAlpha = clamp(starR / max(dist, starR + 0.1), 0.0, 0.98);
  float nds = clamp((dot(wn, toS) + sinAlpha * 0.44) / (1.0 + sinAlpha * 0.44), 0.0, 1.0);
  float starSh = nds > 0.02 ? sampleStarShadow(wp, wn) : 0.20;
  outStarSh = starSh;

  vec3 diff = alb * uStarCol * pow(nds, 1.06) * att * uStarPow * 2.38 * starSh * mix(0.46, 1.0, ao);
  vec3 spec = vec3(0.0);
  if (gloss > 0.04) {
    vec3 hv = normalize(toS + vv);
    float sp = pow(max(dot(wn, hv), 0.0), mix(20.0, 102.0, gloss));
    vec3 f0 = mix(vec3(0.95), alb * 1.56, metal * 0.90);
    spec = f0 * uStarCol * sp * att * uStarPow * gloss * 2.32 * starSh * mix(0.52, 1.0, ao);
  }
  return diff + spec;
}
`;

export const VOXEL_VS = GLSL_HEAD + GLSL_COMMON + GLSL_ASSEMBLY + `
layout(location = 0) in uvec2 aPacked;
uniform mat4 uVP, uModel;
uniform vec3 uOrigin;
uniform sampler2D uPalTex;

out vec3 vWorldPos, vLocalPos, vNormal;
out vec2 vUV;
out float vAsmFlash;
flat out vec3 vCellLocal;
flat out vec3 vAlbedo;
flat out vec4 vProps;
flat out vec4 vAO;
flat out int vKind;

const vec3 FN[6] = vec3[6](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1));
const vec3 FU[6] = vec3[6](vec3(0,1,0), vec3(0,0,1), vec3(0,0,1), vec3(1,0,0), vec3(1,0,0), vec3(0,1,0));
const vec3 FV[6] = vec3[6](vec3(0,0,1), vec3(0,1,0), vec3(1,0,0), vec3(0,0,1), vec3(0,1,0), vec3(1,0,0));

void main() {
  uint a = aPacked.x, b = aPacked.y;
  vec3 cell = vec3(float(a & 511u), float((a >> 18) & 255u), float((a >> 9) & 511u));
  int dir = int((a >> 26) & 7u);
  int corner = int((a >> 29) & 3u);
  vec2 uv = vec2((corner == 1 || corner == 2) ? 1.0 : 0.0, corner >= 2 ? 1.0 : 0.0);
  int matId = int(b & 255u);

  vec3 lpCenter = (floor(cell * 0.25) * 4.0 + 2.0 - uOrigin) * uVoxelSize;
  vec3 wpMod = (uModel * vec4(lpCenter, 1.0)).xyz;
  vec3 lp = (cell - uOrigin + max(FN[dir], 0.0) + FU[dir] * uv.x + FV[dir] * uv.y) * uVoxelSize;
  vec3 wp = (uModel * vec4(lp, 1.0)).xyz;
  vec3 wn = normalize(mat3(uModel) * FN[dir]);

  vec4 asmRes = evalModuleAssembly(wp, wpMod, cell, lpCenter);
  if (asmRes.w < -0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vWorldPos = wp; vLocalPos = lp; vCellLocal = (cell - uOrigin + 0.5) * uVoxelSize; vNormal = wn; vUV = uv; vAsmFlash = 0.0;
    vAlbedo = vec3(0.0); vProps = vec4(0.0); vAO = vec4(1.0); vKind = 0;
    return;
  }
  wp = asmRes.xyz;
  vAsmFlash = asmRes.w;

  vNormal = wn;
  vCellLocal = (cell - uOrigin + 0.5) * uVoxelSize;
  vAO = vec4(
    float((b >> 8) & 3u),
    float((b >> 10) & 3u),
    float((b >> 12) & 3u),
    float((b >> 14) & 3u)
  ) / 3.0;

  // Individual per-voxel subtle micro-tone variation so adjacent blocks separate crisply as crafted masonry/metal!
  float jitter = hash31(cell + 0.5);
  vec4 p0 = texelFetch(uPalTex, ivec2(matId, 0), 0);
  vec4 p1 = texelFetch(uPalTex, ivec2(matId, 1), 0);
  vec4 p2 = texelFetch(uPalTex, ivec2(matId, 2), 0);
  vec4 p3 = texelFetch(uPalTex, ivec2(matId, 3), 0);
  vec4 pal = p0 * uPhaseWeights.x + p1 * uPhaseWeights.y + p2 * uPhaseWeights.z + p3 * uPhaseWeights.w;

  vProps = texelFetch(uPalTex, ivec2(matId, 4), 0);
  vKind = int(texelFetch(uPalTex, ivec2(matId, 5), 0).r * 255.0 + 0.5);

  vec3 alb = pow(pal.rgb, vec3(2.2));
  alb *= 0.945 + 0.11 * jitter;
  vAlbedo = alb;
  vWorldPos = wp;
  vLocalPos = lp;
  vUV = uv;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const VOXEL_FS = GLSL_HEAD + GLSL_COMMON + GLSL_LIGHTING + `
in vec3 vWorldPos, vLocalPos, vNormal;
in vec2 vUV;
in float vAsmFlash;
flat in vec3 vCellLocal;
flat in vec3 vAlbedo;
flat in vec4 vProps;
flat in vec4 vAO;
flat in int vKind;

uniform float uBodyHeat, uBodyConduit, uBodyHighlight, uBodyRelic;
out vec4 oColor;

void main() {
  vec3 n = normalize(vNormal);
  float ao = mix(mix(vAO.x, vAO.y, vUV.x), mix(vAO.w, vAO.z, vUV.x), vUV.y);
  ao = mix(0.18, 1.0, ao);

  vec3 alb = vAlbedo;
  float metal = vProps.g, gloss = vProps.b;
  vec3 toEye = uEye - vWorldPos;
  float dist = length(toEye);
  vec3 vv = toEye / max(dist, 1e-3);

  // Crisp Individual Voxel Clarity (fwidth-antialiased micro-seam groove + sculpted chamfer catch-light!)
  vec2 edge = min(vUV, 1.0 - vUV);
  float minE = min(edge.x, edge.y);
  float fw = max(fwidth(vUV.x), fwidth(vUV.y));
  float clarityVis = clamp(1.0 - fw * 2.8, 0.0, 1.0);
  float seamGroove = mix(1.0, mix(0.74, 1.0, smoothstep(0.0, 0.052, minE)), clarityVis);
  float chamferHi  = smoothstep(0.035, 0.075, minE) * (1.0 - smoothstep(0.075, 0.155, minE)) * clarityVis;
  float bevel = chamferHi * (0.20 + metal * 0.16);
  alb *= seamGroove * (1.0 + bevel);

  // ── KIND 7: DISTANT COSMOS SELF-EMISSIVE CORES (TIMELESS, ZERO LOCAL PHASE TINT) ──
  if (vKind == 7) {
    float ndv = max(dot(n, vv), 0.0);
    float isWhiteDwarf = smoothstep(0.50, 0.78, alb.b);
    float relicAtten = uBodyRelic > 0.5
      ? mix(mix(0.86, 0.60, smoothstep(1400.0, 2900.0, dist)), 1.18, isWhiteDwarf)
      : 1.0;
    vec3 c = alb * (1.38 + pow(ndv, 0.50) * 1.45) * relicAtten * mix(1.0, 0.45, uResView);
    oColor = vec4(c, min(dist / 4500.0, 1.0));
    return;
  }

  // ── KIND 1: DISCRETE PER-VOXEL INCANDESCENT CAPTIVE STAR ──
  if (vKind == 1) {
    float ndv = max(dot(n, vv), 0.0);
    float faceShade = 0.84 + 0.18 * max(dot(n, normalize(vec3(0.45, 0.72, 0.52))), 0.0);
    float facet = mix(0.72, 1.15, ao) * faceShade * seamGroove * (1.0 + chamferHi * 0.34);
    float coreHot = mix(0.58, 1.38, pow(ndv, 0.46));
    float rim = pow(1.0 - ndv, 2.25);

    if (uEffectsOn < 0.5) {
      float lum = dot(alb, vec3(0.299, 0.587, 0.114));
      float boost = smoothstep(0.08, 0.92, lum);
      vec3 convRaw = mix(vec3(0.58, 0.16, 0.03), vec3(2.25, 1.58, 0.62), boost);
      vec3 rawBase = mix(alb * 0.50, alb * 1.50, boost);
      vec3 rawCol = mix(rawBase, convRaw, uConv * 0.90);
      vec3 c = rawCol * (0.76 + uStarPow * 0.38) * coreHot * facet;
      c *= mix(1.0, 0.44, uResView);
      oColor = vec4(c, min(dist / 2800.0, 1.0));
      return;
    }

    vec3 sn = normalize(vCellLocal);
    float cellR = length(vCellLocal);
    float cellHash = hash31(floor(vCellLocal + 64.0));

    float w0 = uPhaseWeights.x;
    float w1 = uPhaseWeights.y;
    float w2 = uPhaseWeights.z;
    float w3 = uPhaseWeights.w;
    float isDep = w3;

    float drift = uStarDrift;
    float poleZone = smoothstep(0.70, 0.98, abs(sn.y));
    float swirlA = poleZone * (1.15 + 0.35 * sin(uTime * 0.55 + w2 * 2.4)) * (sn.y >= 0.0 ? 1.0 : -1.0);
    float cs = cos(swirlA), snA = sin(swirlA);
    vec3 sp = vec3(sn.x * cs - sn.z * snA, sn.y, sn.x * snA + sn.z * cs);

    float cellScale = mix(4.2, 5.8, w2);
    vec3 q = sp * cellScale;
    vec3 warp = vec3(
      fbm3(q + vec3(drift * 0.24, -drift * 0.14, 2.3)),
      fbm3(q + vec3(7.1 - drift * 0.18, drift * 0.20, 4.9)),
      fbm3(q + vec3(3.4, 9.2 + drift * 0.18, -drift * 0.19))
    ) - 0.5;
    float fCell = fbm3(q * 1.48 + warp * mix(1.45, 2.75, w2));
    float fFine = vnoise3(sp * 11.5 + warp * 1.9 - vec3(0.0, drift * 0.36, 0.0));

    float laneMask = pow(1.0 - abs(fCell * 2.0 - 1.0), mix(3.6, 2.1, isDep));
    float mbp = smoothstep(0.70, 0.93, fFine) * smoothstep(0.32, 0.80, laneMask);

    // Rich dark magnetic sunspot umbrae & deep volcanic crimson shear arcs during Instability!
    float spotField = fbm3(sp * 2.5 + vec3(drift * 0.18, 4.2, -drift * 0.14));
    float sunspot = w2 * smoothstep(0.50, 0.72, spotField) * (1.0 - poleZone);
    float shearRing = w2 * smoothstep(0.41, 0.57, spotField) * (1.0 - sunspot);

    // Depletion dark charred iron-obsidian cooling crust with sparse ember rifts
    float crustField = fbm3(sp * 3.1 + vec3(0.0, drift * 0.05, 5.1));
    float coolCrust = isDep * smoothstep(0.26, 0.65, crustField + laneMask * 0.35);

    float elevBoost = smoothstep(32.5, 34.1, cellR) * 0.22;
    float granule = clamp(1.0 - laneMask * 0.94 + (fFine - 0.5) * 0.26 + elevBoost + (cellHash - 0.5) * 0.10 - sunspot * 0.96 - coolCrust * 0.68, 0.0, 1.0);

    float heart = 1.0 + 0.045 * sin(uTime * 1.15) + uAnomalyPulse * 0.26 * smoothstep(0.46, 0.96, abs(sn.y));
    float convBeat = mix(1.0, 0.92 + 0.16 * sin(uConvBreath), uConv);

    // 1. Rekindling: warm molten amber-gold & white-gold fusion furnace
    vec3 rekSurf = mix(vec3(0.28, 0.06, 0.01), vec3(1.58, 0.72, 0.12), smoothstep(0.16, 0.56, granule));
    rekSurf = mix(rekSurf, vec3(2.80, 2.18, 1.08), smoothstep(0.58, 0.94, granule));
    rekSurf += vec3(2.45, 1.85, 0.80) * mbp * 1.12;

    // 2. Zenith: WHITER diamond-white equilibrium with crisp deep sapphire downflow relief
    vec3 zenSurf = mix(vec3(0.11, 0.24, 0.54), vec3(0.84, 1.12, 1.52), smoothstep(0.16, 0.52, granule));
    zenSurf = mix(zenSurf, vec3(2.82, 2.90, 3.02), smoothstep(0.50, 0.88, granule));
    zenSurf += vec3(2.85, 2.80, 2.60) * mbp * 1.20;

    // 3. Instability: DEEP brooding volcanic blood-crimson plasma, pitch-charred umbrae & scarlet shear (ZERO peach washout!)
    vec3 insSurf = mix(vec3(0.16, 0.008, 0.014), vec3(1.24, 0.08, 0.06), smoothstep(0.18, 0.58, granule));
    insSurf = mix(insSurf, vec3(2.45, 0.42, 0.16), smoothstep(0.62, 0.94, granule));
    insSurf = mix(insSurf, vec3(0.018, 0.004, 0.008), sunspot * 0.95);
    float arcFlicker = 0.5 + 0.5 * sin(uTime * 4.4 + sp.x * 9.0 - sp.z * 7.0);
    insSurf += mix(vec3(2.40, 0.16, 0.08), vec3(2.80, 0.86, 0.34), arcFlicker) * shearRing * 1.65;
    insSurf += vec3(2.65, 0.62, 0.22) * mbp * 1.25;

    // 4. Depletion: dark brooding charred iron-obsidian crust + sparse dim slate & ember rifts
    vec3 depRift = mix(vec3(0.82, 0.34, 0.10), vec3(0.32, 0.58, 1.05), smoothstep(0.35, 0.80, fFine));
    vec3 depSurf = mix(vec3(0.032, 0.048, 0.095), depRift * 1.15, smoothstep(0.56, 0.92, granule + mbp * 0.65));

    vec3 surf = rekSurf * w0 + zenSurf * w1 + insSurf * w2 + depSurf * w3;

    // Swirling polar aurora eddies + Staged Polar Extraction Funnel Ignition (buildup & active Discharge!)
    surf += mix(uCoronaCol, uStarCol, 0.52) * poleZone * (0.24 + (1.0 - laneMask) * 0.44) * (1.0 - isDep * 0.72);
    float dischargeMouth = smoothstep(0.79, 0.985, abs(sn.y)) * max(uPolarGlow, uDischargeBuild * 0.85);
    surf += mix(uStarCol, vec3(2.8, 2.9, 3.0), 0.68) * dischargeMouth * 2.10;

    // Convergence Living Molten-Gold Sovereign Heart
    vec3 convSurf = mix(vec3(0.46, 0.12, 0.02), vec3(1.62, 0.86, 0.18), smoothstep(0.16, 0.58, granule));
    convSurf = mix(convSurf, vec3(2.85, 2.24, 1.18), smoothstep(0.56, 0.92, granule)) + vec3(2.35, 1.78, 0.82) * mbp * 1.1;
    surf = mix(surf, convSurf, uConv * 0.92);

    vec3 c = surf * (0.76 + uStarPow * 0.42) * coreHot * facet * heart * convBeat;
    vec3 rimCol = mix(mix(uCoronaCol, uStarCol, 0.42), vec3(1.0, 0.72, 0.24), uConv * 0.85);
    c += rimCol * rim * (1.42 + uConv * 0.85) * uStarPow * (1.0 - isDep * 0.62);
    c *= mix(1.0, 0.44, uResView);
    oColor = vec4(c, min(dist / 2800.0, 1.0));
    return;
  }

  // ── DISTANT HISTORICAL COSMOS LANDMARKS (SOMBER, TIMELESS — ZERO LOCAL STAR PHASE TINT) ──
  if (uBodyRelic > 0.5) {
    vec3 toLocalCore = normalize(-vLocalPos + vec3(0.001));
    float ndCore = max(dot(n, toLocalCore), 0.0);
    vec3 cosmicKey = normalize(vec3(0.56, 0.62, 0.54));
    float ndKey = max(dot(n, cosmicKey), 0.0);
    float rim = pow(1.0 - max(dot(n, vv), 0.0), 1.85);
    float depthDim = mix(0.94, 0.64, smoothstep(1400.0, 2900.0, dist));
    vec3 c = alb * (vec3(0.64, 0.78, 0.96) * ndCore * 0.58 + vec3(0.92, 0.90, 0.94) * ndKey * 0.88 + vec3(0.22, 0.26, 0.35) * ao);
    c += vec3(0.52, 0.68, 0.90) * rim * 0.62;
    c = mix(c * depthDim, vec3(0.012, 0.019, 0.032), 0.12);
    c *= mix(1.0, 0.42, uResView);
    oColor = vec4(c, min(dist / 4500.0, 1.0));
    return;
  }

  // ── ARCHITECTURAL & SOVEREIGN VESSEL RIGID BODIES ──
  float ndl = max(dot(n, uKeyDir), 0.0);
  float keySh = ndl > 0.0 ? sampleKeyShadow(vWorldPos, n) : 0.0;
  vec3 dirLight = uKeyCol * ndl * keySh * 0.92 * mix(0.66, 1.0, ao);

  float up = n.y * 0.5 + 0.5;
  vec3 amb = mix(uGndAmb, uSkyAmb, up) * (0.58 + 0.42 * ao);
  vec3 rimDir = normalize(vec3(-0.62, 0.44, -0.64));
  float backRim = pow(1.0 - max(dot(n, vv), 0.0), 2.1);
  amb += (uSkyAmb * 0.72 * max(dot(n, rimDir), 0.0) + vec3(0.082, 0.098, 0.135) * (0.46 + 0.54 * backRim)) * ao;

  float starSh = 1.0;
  vec3 starL = evalStarLight(vWorldPos, n, vv, alb, metal, gloss, ao, starSh);
  vec3 c = alb * (dirLight + amb) + starL;

  // Dynamic Polar Loom Nozzle Bounce Light synced strictly to live uPolarY!
  if (uPolarGlow > 0.02 || uDischargeBuild > 0.05) {
    float pStr = max(uPolarGlow, uDischargeBuild * 0.65);
    float pDist = length(vec3(vWorldPos.x, abs(vWorldPos.y) - uPolarY, vWorldPos.z));
    if (pDist < 54.0) {
      float pAtt = pow(1.0 - pDist / 54.0, 2.0) * pStr;
      c += alb * mix(uStarCol, uCoronaCol, 0.28) * pAtt * 2.35;
    }
  }

  if (gloss > 0.04) {
    vec3 hv = normalize(uKeyDir + vv);
    float sp = pow(max(dot(n, hv), 0.0), mix(18.0, 108.0, gloss));
    float fr = pow(1.0 - max(dot(n, vv), 0.0), 3.6);
    vec3 tint = mix(vec3(1.0), alb * 1.60, metal * 0.90);
    c += tint * uKeyCol * sp * keySh * gloss * 1.10;
    vec3 envRefl = mix(uGndAmb, uSkyAmb * 1.85, clamp(reflect(-vv, n).y * 0.5 + 0.5, 0.0, 1.0));
    c += tint * envRefl * gloss * (0.14 + 0.46 * fr) * ao;
    if (vKind == 6) {
      float optAlive = mix(0.22, 1.0, 1.0 - uDormant * 0.78);
      c += mix(alb * 1.85, uStarCol * 1.45, 0.48) * (0.52 + fr * 0.85 + uBodyConduit * 1.25) * uStarPow * optAlive * mix(0.45, 1.0, starSh) * ao;
    }
  }

  float resDim = (vKind == 8) ? mix(1.0, 0.78, uResView) : mix(1.0, 0.34, uResView);
  c *= resDim;

  if (vKind == 8) {
    float wrapRim = pow(1.0 - max(dot(n, vv), 0.0), 1.65);
    // During Convergence Act 3 (uConvAwaken), a slow molten-gold awakening wave sweeps smoothly from equator to wings & crowns!
    float elevNorm = clamp(abs(vWorldPos.y) / 68.0, 0.0, 1.0);
    float awakenWave = smoothstep(elevNorm * 0.65, elevNorm * 0.65 + 0.35, uConvAwaken);
    float breathe = 0.78 + 0.22 * sin(uConvBreath * 1.15 - abs(vWorldPos.y) * 0.075);
    vec3 sssTint = mix(uStarCol, vec3(1.0, 0.88, 0.56), 0.60 + uConv * 0.40);
    c += alb * sssTint * (0.34 + 0.44 * wrapRim + uConv * 0.48 + uAnomalyPulse * 0.22) * (0.74 + 0.26 * uStarPow) * mix(0.68, 1.0, ao);
    c += vec3(1.65, 1.08, 0.34) * awakenWave * breathe * (0.42 + 0.68 * wrapRim) * mix(0.58, 1.0, ao);
  }
  if (uResView > 0.01) {
    float wireRim = pow(1.0 - max(dot(n, vv), 0.0), 2.5);
    vec3 rimC = (vKind == 8) ? vec3(1.0, 0.82, 0.42) : vec3(0.20, 0.30, 0.42);
    c += rimC * wireRim * (vKind == 8 ? 0.62 : 0.30) * uResView;
  }

  if (uBodyHighlight > 0.01) {
    float selRim = pow(1.0 - max(dot(n, vv), 0.0), 2.6);
    c += vec3(0.92, 0.97, 1.0) * selRim * 1.35 * uBodyHighlight;
  }

  // Systemic Emissive Channels
  if (vKind == 2) {
    float rad = length(vWorldPos);
    float az = atan(-vWorldPos.z, vWorldPos.x);
    float liveActivity = clamp(uBodyConduit, 0.0, 1.7);
    float pulse = sin(rad * 0.14 - uTime * (1.2 + uCoilPow * 3.4)) * 0.5 + 0.5;
    float ignWave = pow(0.5 + 0.5 * sin(az * 2.0 + rad * 0.065 - uTime * 5.2), 2.2);
    float convWave = sin(uConvBreath - rad * 0.024) * 0.5 + 0.5;
    float baseK = mix(liveActivity * (0.26 + 0.84 * pow(pulse, 1.8)), liveActivity * (0.48 + 1.15 * ignWave), uIgnite);
    float k = mix(baseK, 1.32 * (0.68 + 0.32 * convWave), uConv) * (1.0 - uResView * 0.78);
    vec3 ec = mix(alb, vec3(1.0, 0.72, 0.20), uIgnite * 0.95);
    ec = mix(ec, vec3(0.32, 0.68, 0.88), uResView * 0.42 * (1.0 - uIgnite * 0.55));
    ec = mix(ec, vec3(1.0, 0.86, 0.48), uConv * 0.80);
    c += ec * ec * k * 1.68 + ec * k * 0.34;
  } else if (vKind == 3) {
    float heat = smoothstep(0.28, 1.10, uThermal * 0.66 + uBodyHeat * 0.92) * (1.0 - uResView * 0.85) * (1.0 - uDormant * 0.75);
    c += vec3(1.0, 0.32, 0.10) * pow(heat, 1.30) * 1.48;
  } else if (vKind == 4) {
    float spread = smoothstep(0.10, 0.98, uVesselCharge);
    float glow = clamp(0.24 + spread * 1.62 + uAnomalyPulse * 0.82 + uConv * 1.40 + uConvAwaken * 1.35, 0.0, 3.4);
    float breath = 0.86 + 0.14 * sin(uConvBreath + vWorldPos.y * 0.07);
    vec3 goldCol = mix(alb, vec3(1.0, 0.84, 0.34), 0.64);
    c += goldCol * glow * breath * (1.38 + uResView * 0.50);
  } else if (vKind == 5) {
    c += alb * alb * mix(0.84, 0.22, uDormant) * (1.0 - uResView * 0.65);
  } else if (vKind == 9) {
    float fill = clamp(uReserve * 1.18, 0.05, 1.18);
    float forgePulse = 0.78 + 0.22 * sin(uTime * 2.2 + vLocalPos.y * 0.5);
    float dormScale = mix(1.0, 0.24, uDormant);
    vec3 cCol = mix(alb, vec3(1.0, 0.74, 0.24), uIgnite * 0.70);
    c += cCol * cCol * fill * forgePulse * dormScale * (1.60 + uBodyConduit * 0.75);
  }

  if (vAsmFlash > 0.005) {
    c += mix(vec3(0.48, 0.88, 1.0), vec3(1.0, 0.86, 0.54), 0.45) * vAsmFlash * 1.95;
  }

  oColor = vec4(c, min(dist / 2800.0, 1.0));
}
`;

export const SHADOW_VS = GLSL_HEAD + GLSL_COMMON + GLSL_ASSEMBLY + `
layout(location = 0) in uvec2 aPacked;
uniform mat4 uLightVP, uModel;
uniform vec3 uOrigin;
const vec3 FN[6] = vec3[6](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1));
const vec3 FU[6] = vec3[6](vec3(0,1,0), vec3(0,0,1), vec3(0,0,1), vec3(1,0,0), vec3(1,0,0), vec3(0,1,0));
const vec3 FV[6] = vec3[6](vec3(0,0,1), vec3(0,1,0), vec3(1,0,0), vec3(0,0,1), vec3(0,1,0), vec3(1,0,0));
void main() {
  uint a = aPacked.x;
  vec3 cell = vec3(float(a & 511u), float((a >> 18) & 255u), float((a >> 9) & 511u));
  int dir = int((a >> 26) & 7u), corner = int((a >> 29) & 3u);
  vec3 lpCenter = (floor(cell * 0.25) * 4.0 + 2.0 - uOrigin) * uVoxelSize;
  vec3 wpMod = (uModel * vec4(lpCenter, 1.0)).xyz;
  vec3 lp = (cell - uOrigin + max(FN[dir], 0.0)
    + FU[dir] * ((corner == 1 || corner == 2) ? 1.0 : 0.0)
    + FV[dir] * (corner >= 2 ? 1.0 : 0.0)) * uVoxelSize;
  vec3 wp = (uModel * vec4(lp, 1.0)).xyz;
  vec4 asmRes = evalModuleAssembly(wp, wpMod, cell, lpCenter);
  if (asmRes.w < -0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = uLightVP * vec4(asmRes.xyz, 1.0);
}
`;
export const SHADOW_FS = GLSL_HEAD + `void main() {}`;

export const STAR_SHADOW_VS = GLSL_HEAD + GLSL_COMMON + GLSL_ASSEMBLY + `
layout(location = 0) in uvec2 aPacked;
uniform mat4 uCubeVP, uModel;
uniform vec3 uOrigin;
out vec3 vWP;
const vec3 FN[6] = vec3[6](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1));
const vec3 FU[6] = vec3[6](vec3(0,1,0), vec3(0,0,1), vec3(0,0,1), vec3(1,0,0), vec3(1,0,0), vec3(0,1,0));
const vec3 FV[6] = vec3[6](vec3(0,0,1), vec3(0,1,0), vec3(1,0,0), vec3(0,0,1), vec3(0,1,0), vec3(1,0,0));
void main() {
  uint a = aPacked.x;
  vec3 cell = vec3(float(a & 511u), float((a >> 18) & 255u), float((a >> 9) & 511u));
  int dir = int((a >> 26) & 7u), corner = int((a >> 29) & 3u);
  vec3 lpCenter = (floor(cell * 0.25) * 4.0 + 2.0 - uOrigin) * uVoxelSize;
  vec3 wpMod = (uModel * vec4(lpCenter, 1.0)).xyz;
  vec3 lp = (cell - uOrigin + max(FN[dir], 0.0)
    + FU[dir] * ((corner == 1 || corner == 2) ? 1.0 : 0.0)
    + FV[dir] * (corner >= 2 ? 1.0 : 0.0)) * uVoxelSize;
  vec3 wp = (uModel * vec4(lp, 1.0)).xyz;
  vec4 asmRes = evalModuleAssembly(wp, wpMod, cell, lpCenter);
  if (asmRes.w < -0.5) { vWP = vec3(300.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vWP = asmRes.xyz;
  gl_Position = uCubeVP * vec4(asmRes.xyz, 1.0);
}
`;
export const STAR_SHADOW_FS = GLSL_HEAD + `
in vec3 vWP;
out vec4 oColor;
void main() {
  float d = clamp(length(vWP) / 300.0, 0.0, 0.9999);
  float hi = floor(d * 255.0) / 255.0;
  float lo = fract(d * 255.0);
  oColor = vec4(hi, lo, 0.0, 1.0);
}
`;

export const PICK_VS = GLSL_HEAD + GLSL_COMMON + GLSL_ASSEMBLY + `
layout(location = 0) in uvec2 aPacked;
uniform mat4 uVP, uModel;
uniform vec3 uOrigin;
const vec3 FN[6] = vec3[6](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1));
const vec3 FU[6] = vec3[6](vec3(0,1,0), vec3(0,0,1), vec3(0,0,1), vec3(1,0,0), vec3(1,0,0), vec3(0,1,0));
const vec3 FV[6] = vec3[6](vec3(0,0,1), vec3(0,1,0), vec3(1,0,0), vec3(0,0,1), vec3(0,1,0), vec3(1,0,0));
void main() {
  uint a = aPacked.x;
  vec3 cell = vec3(float(a & 511u), float((a >> 18) & 255u), float((a >> 9) & 511u));
  int dir = int((a >> 26) & 7u), corner = int((a >> 29) & 3u);
  vec3 lpCenter = (floor(cell * 0.25) * 4.0 + 2.0 - uOrigin) * uVoxelSize;
  vec3 wpMod = (uModel * vec4(lpCenter, 1.0)).xyz;
  vec3 lp = (cell - uOrigin + max(FN[dir], 0.0)
    + FU[dir] * ((corner == 1 || corner == 2) ? 1.0 : 0.0)
    + FV[dir] * (corner >= 2 ? 1.0 : 0.0)) * uVoxelSize;
  vec3 wp = (uModel * vec4(lp, 1.0)).xyz;
  vec4 asmRes = evalModuleAssembly(wp, wpMod, cell, lpCenter);
  if (asmRes.w < -0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = uVP * vec4(asmRes.xyz, 1.0);
}
`;
export const PICK_FS = GLSL_HEAD + `
uniform vec4 uPickColor;
out vec4 oColor;
void main() { oColor = uPickColor; }
`;

export const CORONA_VS = GLSL_HEAD + `
layout(location = 0) in vec2 aQuad;
uniform mat4 uVP;
uniform vec3 uCamRight, uCamUp;
uniform float uRadius;
out vec2 vLocal;
void main() {
  vLocal = aQuad;
  vec3 wp = (uCamRight * aQuad.x + uCamUp * aQuad.y) * uRadius;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const CORONA_FS = GLSL_HEAD + GLSL_COMMON + `
in vec2 vLocal;
out vec4 oColor;
void main() {
  float r = length(vLocal);
  if (r > 1.0) discard;
  float ang = atan(vLocal.y, vLocal.x);
  float s1 = fbm2(vec2(ang * 5.0 + uTime * 0.05, r * 3.8 - uTime * 0.25));
  float s2 = fbm2(vec2(ang * 11.0 - uTime * 0.08, r * 5.2 - uTime * 0.36));
  float rays = 0.45 + 0.55 * pow(s1 * 0.65 + s2 * 0.35, 1.25);
  float innerRim = exp(-pow(max(r - 0.58, 0.0) * 6.5, 1.50));
  float outerVeil = exp(-pow(max(r - 0.52, 0.0) * 3.2, 1.80)) * 0.28;
  float edgeFade = smoothstep(1.0, 0.68, r);
  float coreMask = smoothstep(0.51, 0.61, r);
  float alpha = (innerRim * 0.78 + outerVeil) * rays * edgeFade * coreMask;
  alpha *= (0.56 + uStarPow * 0.48) * (1.0 + uConv * 0.52 + uAnomalyPulse * 0.24);
  alpha *= mix(1.0, 0.38, uResView);
  vec3 col = mix(uCoronaCol, uStarCol, innerRim * 0.64) * alpha;
  oColor = vec4(col, alpha);
}
`;

/** Physically Differentiated Voxel-Coherent Energy & Quasar Outflow Shader (Modes 0..5) */
export const RIBBON_VS = GLSL_HEAD + `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aSide;
layout(location = 2) in vec3 aUVMode;
layout(location = 3) in vec4 aCol;
uniform mat4 uVP;
out vec2 vUV;
flat out float vMode;
out vec4 vCol;
out float vDepth;
void main() {
  vUV = aUVMode.xy;
  vMode = aUVMode.z;
  vCol = aCol;
  vec4 clip = uVP * vec4(aPos + aSide * aUVMode.y, 1.0);
  vDepth = clip.w;
  gl_Position = clip;
}
`;

export const RIBBON_FS = GLSL_HEAD + GLSL_COMMON + `
in vec2 vUV;
flat in float vMode;
in vec4 vCol;
in float vDepth;
out vec4 oColor;
void main() {
  float u = vUV.x, v = vUV.y;
  float av = abs(v);
  if (av >= 0.995) discard;
  // Soft near-camera fade prevents blinding lens clipping when zooming into beams or poles
  float nearFade = smoothstep(8.0, 40.0, vDepth);
  if (nearFade < 0.004) discard;
  // C2-smooth radial falloff across ENTIRE [0..1] width -> value, 1st & 2nd derivatives hit EXACT 0.0 at |v|=1!
  float tRad   = clamp(1.0 - av, 0.0, 1.0);
  float envSoft = tRad * tRad * tRad;          // Ultra-feather outer halo envelope
  float envMid  = tRad * tRad;                 // Smooth mid-plasma envelope

  float ends = smoothstep(0.0, 0.06, u) * smoothstep(1.0, 0.94, u);
  float intensity = vCol.a * nearFade;
  // Rich physical blackbody outer chroma prevents muddy grey outer glow!
  vec3 satCol  = pow(max(vCol.rgb, vec3(0.015)), vec3(1.85));
  vec3 hotCore = mix(vCol.rgb, vec3(1.0, 0.99, 0.96), 0.84);
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  if (vMode < 0.5) {
    // MODE 0: Directional Radial CME Surge Cone (Instability — straight volcanic shock blast, ZERO curved noodles!)
    float surgeEnd = smoothstep(0.0, 0.08, u) * pow(max(0.0, 1.0 - u), 1.35);
    float gust = fbm2(vec2(u * 10.0 - uTime * 5.8, v * 2.2));
    float core = exp(-v * v * 22.0) * envMid * (0.72 + 0.55 * gust);
    float shock = exp(-v * v * 5.5) * envSoft * (0.42 + 0.58 * gust);
    float k = surgeEnd * intensity;
    col = (satCol * shock * 1.45 + vCol.rgb * core * 1.05 + hotCore * core * 0.65) * k;
    alpha = clamp((core * 0.88 + shock * 0.52) * k, 0.0, 1.0);
  } else if (vMode < 1.5) {
    // MODE 1: Sculpted Tapered Polar Plasma Funnel & Clean Axial Core (C2-smooth feather falloff!)
    float funnelEnds = smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.92, u);
    float flow = fbm2(vec2(u * 9.0 - uTime * 5.2, v * 1.8));
    float core = exp(-v * v * 44.0) * envMid * (0.82 + 0.34 * flow);
    float mantle = exp(-v * v * 9.5) * envSoft * (0.36 + 0.46 * flow);
    float k = funnelEnds * intensity;
    col = (satCol * mantle * 1.45 + vCol.rgb * core * 0.85 + hotCore * core * 0.78) * k;
    alpha = clamp((core * 0.92 + mantle * 0.50) * k, 0.0, 1.0);
  } else if (vMode < 2.5) {
    // MODE 2: Ethereal Golden Harmonic Convergence Resonance Shaft (long exponential fade past max zoom-out!)
    float auraEnds = smoothstep(0.0, 0.025, u) * exp(-u * 2.85) * smoothstep(1.0, 0.78, u);
    float breath = 0.80 + 0.20 * sin(u * 16.0 + uTime * 2.2);
    float core = exp(-v * v * 28.0) * envSoft * breath;
    float halo = exp(-v * v * 5.0) * envSoft * tRad * (0.45 + 0.25 * breath);
    float k = auraEnds * intensity;
    col = (satCol * halo * 1.25 + vCol.rgb * core * 0.92 + hotCore * core * 0.42) * k;
    alpha = clamp((core * 0.78 + halo * 0.40) * k, 0.0, 1.0);
  } else if (vMode < 3.5) {
    // MODE 3: Seamless Deep-Space Bipolar Quasar Outflow (extends past max zoom-out with smooth exponential tail!)
    float fadeOut = smoothstep(0.0, 0.008, u) * exp(-u * 2.25) * smoothstep(1.0, 0.72, u);
    float flow1 = fbm2(vec2(u * 34.0 - uTime * 7.2, v * 1.55));
    float flow2 = fbm2(vec2(u * 60.0 - uTime * 11.8, v * 2.6 + 1.7));
    float machWave = pow(0.5 + 0.5 * cos(u * 72.0 - uTime * 8.2), 8.0) * exp(-u * 4.6);
    float pinchV = v / (1.0 + machWave * 0.34);

    float core   = exp(-pinchV * pinchV * 58.0) * envMid * (0.95 + 0.32 * flow1 + 2.25 * machWave);
    float mantle = exp(-v * v * 14.0) * envSoft * (0.42 + 0.48 * flow1 * (0.60 + 0.40 * flow2) + 0.65 * machWave);
    float sheath = exp(-v * v * 4.5)  * envSoft * tRad * (0.28 + 0.34 * flow2);
    float k = fadeOut * intensity;

    col = (satCol * sheath * 1.75 + vCol.rgb * mantle * 1.32 + hotCore * core * 1.35) * k;
    alpha = clamp((core * 0.92 + mantle * 0.56 + sheath * 0.28) * k, 0.0, 1.0);
  } else if (vMode < 4.5) {
    // MODE 4: Diagnostic Energy-Flow Directional Comet-Tail Wavelets (crisp even with bloom/effects OFF!)
    float phase4 = fract(uTime * 1.25 - u * 4.2);
    float head = exp(-pow(phase4 * 12.0, 2.0));
    float tail = exp(-phase4 * 5.0) * smoothstep(0.0, 0.06, phase4);
    float packet = max(head, tail * 0.90);
    float core = exp(-v * v * 26.0) * envMid * (0.58 + packet * 1.55);
    float sheath = exp(-v * v * 6.5) * envSoft * (0.30 + packet * 0.54);
    float k = ends * intensity;
    col = (satCol * sheath * 1.20 + vCol.rgb * core * 1.15 + hotCore * core * head * 0.85) * k;
    alpha = clamp((core + sheath) * k, 0.0, 1.0);
  } else {
    // MODE 5: 3D Concentric Polar Aperture Vortex Iris (clean circular plasma crown when viewed from top/bottom!)
    float swirl = 0.72 + 0.28 * sin(u * 25.1327 - uTime * 4.6 + v * 3.0);
    float core = exp(-v * v * 16.0) * envMid * swirl;
    float halo = exp(-v * v * 4.2) * envSoft * (0.55 + 0.45 * swirl);
    float k = intensity;
    col = (satCol * halo * 1.35 + vCol.rgb * core * 1.05 + hotCore * core * 0.72) * k;
    alpha = clamp((core * 0.90 + halo * 0.45) * k, 0.0, 1.0);
  }

  if (alpha < 0.003) discard;
  oColor = vec4(col, alpha);
}
`;

export const PARTICLE_VS = GLSL_HEAD + `
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 iPosSize;
layout(location = 2) in vec4 iColAlpha;
uniform mat4 uVP;
uniform vec3 uCamRight, uCamUp;
out vec2 vQuad;
flat out vec4 vCol;
void main() {
  vQuad = aCorner;
  vCol = iColAlpha;
  vec3 wp = iPosSize.xyz + (uCamRight * aCorner.x + uCamUp * aCorner.y) * iPosSize.w;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const PARTICLE_FS = GLSL_HEAD + `
in vec2 vQuad;
flat in vec4 vCol;
out vec4 oColor;
void main() {
  // Razor-crisp glowing diamond-faceted incandescent spark / voxel mote (ZERO big white square blobs!)
  vec2 aq = abs(vQuad);
  float diamD = aq.x + aq.y;
  float radD = length(vQuad);
  if (radD > 1.0) discard;
  float tR = clamp(1.0 - radD, 0.0, 1.0);
  float core = smoothstep(0.46, 0.12, diamD);
  float halo = exp(-radD * radD * 7.8) * tR * tR;
  vec3 satCol = pow(max(vCol.rgb, vec3(0.02)), vec3(1.65));
  vec3 col = (satCol * halo * 1.35 + vCol.rgb * core * 0.72 + vec3(1.0, 0.99, 0.96) * core * 0.85) * vCol.a;
  float a = clamp((halo * 0.62 + core * 0.96) * vCol.a, 0.0, 1.0);
  if (a < 0.004) discard;
  oColor = vec4(col, a);
}
`;

export const FULLSCREEN_VS = GLSL_HEAD + `
out vec2 vUV;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, SKYZ, 1.0);
}
`;

/** SEAMLESS 3D CARTESIAN DEEP-SPACE COSMOS (parallax-locked nebulae synced to distant remnants; zero local phase tint!) */
export const COSMOS_FS = GLSL_HEAD + GLSL_COMMON + `
in vec2 vUV;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform float uCosmosDetail;
out vec4 oColor;

vec3 evalFilamentVeil(vec3 d, vec3 centerDir, vec3 axisA, vec3 axisB, float scale, vec3 innerCol, vec3 outerCol) {
  float cd = dot(d, centerDir);
  if (cd < 0.82) return vec3(0.0);
  vec3 diff = d - centerDir * cd;
  vec2 uv = vec2(dot(diff, axisA), dot(diff, axisB)) * scale;
  float r = length(uv);
  if (r > 1.55) return vec3(0.0);
  float n1 = fbm2(uv * 2.8 + vec2(3.7, 1.4));
  float n2 = fbm2(uv * 5.6 - vec2(2.1, 4.8) + n1 * 1.4);
  float cloud = exp(-r * r * 1.45) * (0.45 + 0.55 * n1);
  vec2 rotUV = mat2(0.76, -0.65, 0.65, 0.76) * uv;
  float wisp = exp(-pow(rotUV.y * 2.6 + (n1 - 0.5) * 0.9, 2.0)) * exp(-rotUV.x * rotUV.x * 0.9) * n2;
  float fade = smoothstep(1.50, 0.75, r);
  return mix(innerCol, outerCol, smoothstep(0.15, 1.05, r)) * (cloud * 0.42 + wisp * 0.48) * fade;
}

void main() {
  vec2 ndc = vUV * 2.0 - 1.0;
  vec3 d = normalize(uCamFwd + uCamRight * ndc.x + uCamUp * ndc.y);

  vec3 bg = vec3(0.0026, 0.0042, 0.0086);

  // Seamless 3D Cartesian Milky Way & dark interstellar dust lanes
  float cg = 0.838, sg = 0.545;
  vec3 gd = vec3(d.x * cg - d.y * sg, d.x * sg + d.y * cg, d.z);
  float galLat = gd.y;
  float n1 = fbm3(gd * 2.6 + vec3(2.3, 0.7, 4.1));
  float n2 = fbm3(gd * 5.8 - vec3(4.1, 1.8, 2.7));
  float band = exp(-pow((galLat + (n1 - 0.5) * 0.18) * 4.4, 2.0));
  float rift = smoothstep(0.42, 0.72, n2) * exp(-pow((galLat + (n1 - 0.5) * 0.12) * 10.5, 2.0));

  vec3 mwCol = mix(vec3(0.010, 0.016, 0.030), vec3(0.024, 0.027, 0.042), n1);
  vec3 c = bg + mwCol * band * (0.42 + 0.58 * n1) * (1.0 - rift * 0.84);

  if (uCosmosDetail > 0.5) {
    // Restrained parallax-locked astronomical dust veils synced to the truly distant 2,680–3,680 unit remnants
    vec3 dirWD = normalize(vec3(-2280.0, -780.0, -1120.0) - uEye);
    vec3 axW1 = normalize(cross(dirWD, vec3(0.0, 1.0, 0.0)));
    c += evalFilamentVeil(d, dirWD, axW1, cross(dirWD, axW1), 11.5, vec3(0.040, 0.092, 0.175), vec3(0.052, 0.044, 0.080)) * 0.30;

    vec3 dirCage = normalize(vec3(-1520.0, 620.0, 2290.0) - uEye);
    vec3 axC1 = normalize(cross(dirCage, vec3(0.0, 1.0, 0.0)));
    c += evalFilamentVeil(d, dirCage, axC1, cross(dirCage, axC1), 10.8, vec3(0.036, 0.058, 0.104), vec3(0.078, 0.042, 0.030)) * 0.26;

    vec3 dirBin = normalize(vec3(-2480.0, 1620.0, 2180.0) - uEye);
    vec3 axB1 = normalize(cross(dirBin, vec3(0.0, 1.0, 0.0)));
    c += evalFilamentVeil(d, dirBin, axB1, cross(dirBin, axB1), 13.0, vec3(0.072, 0.046, 0.028), vec3(0.030, 0.056, 0.105)) * 0.24;
  }

  // Multi-temperature astronomical starfield across full 3D sphere
  float starVis = clamp(1.0 - rift * 0.82, 0.10, 1.0);
  vec3 ad = abs(d);
  vec2 suv = ad.y > max(ad.x, ad.z) ? d.xz / ad.y
           : ad.x > ad.z            ? d.zy / ad.x + vec2(11.3, 4.7)
                                    : d.xy / ad.z + vec2(23.1, 9.2);

  int layers = uCosmosDetail > 0.5 ? 4 : 2;
  for (int ly = 0; ly < 4; ly++) {
    if (ly >= layers) break;
    float sc = ly == 0 ? 90.0 : ly == 1 ? 185.0 : ly == 2 ? 345.0 : 600.0;
    vec2 cell = floor(suv * sc);
    vec2 f = fract(suv * sc) - 0.5;
    float h = hash21(cell + float(ly) * 73.17);
    float densityBoost = ly >= 2 ? band * 0.014 : 0.0;
    float thr = (ly == 0 ? 0.9935 : ly == 1 ? 0.9880 : ly == 2 ? 0.9815 : 0.9720) - densityBoost;
    if (h > thr) {
      vec2 jitter = (vec2(hash21(cell + vec2(19.3, 7.1)), hash21(cell + vec2(47.1, 83.7))) - 0.5) * 0.78;
      float r = length(f - jitter);
      float sz = ly == 0 ? 0.082 : ly == 1 ? 0.064 : ly == 2 ? 0.048 : 0.036;
      float core = smoothstep(sz, 0.0, r);
      float glint = 0.0;
      if (ly == 0 && h > 0.9976) {
        vec2 df = abs(f - jitter);
        glint = (exp(-df.x * 48.0) * exp(-df.y * 8.5) + exp(-df.y * 48.0) * exp(-df.x * 8.5)) * 0.55;
      }
      float temp = fract(h * 113.7);
      vec3 stCol = temp < 0.34 ? vec3(0.72, 0.86, 1.0)
                 : temp < 0.68 ? vec3(0.97, 0.97, 1.0)
                 : temp < 0.88 ? vec3(1.0, 0.88, 0.72)
                               : vec3(1.0, 0.78, 0.74);
      float tw = 0.88 + 0.12 * sin(uTime * (0.45 + fract(h * 29.0) * 1.0) + h * 90.0);
      float mag = ly == 0 ? 1.55 : ly == 1 ? 0.76 : ly == 2 ? 0.40 : 0.22;
      c += stCol * (core + glint) * mag * tw * starVis;
    }
  }

  vec3 toStar = normalize(-uEye);
  float ca = max(dot(d, toStar), 0.0);
  c += uCoronaCol * (pow(ca, 90.0) * 0.048 + pow(ca, 210.0) * 0.115) * uStarPow * mix(1.0, 0.36, uResView);

  oColor = vec4(c, 1.0);
}
`;

export const BLOOM_DOWN_FS = GLSL_HEAD + `
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uPx;
uniform float uFirst;
out vec4 oColor;
vec3 s(vec2 d) { return min(texture(uTex, vUV + d * uPx).rgb, vec3(10.0)); }
void main() {
  vec3 a = s(vec2(-1,-1)), b = s(vec2(1,-1)), c = s(vec2(-1,1)), d = s(vec2(1,1)), e = s(vec2(0));
  vec3 k = s(vec2(-2,0)), l = s(vec2(2,0)), m = s(vec2(0,-2)), n = s(vec2(0,2));
  vec3 r = (a + b + c + d) * 0.15 + e * 0.20 + (k + l + m + n) * 0.05;
  if (uFirst > 0.5) {
    float lum = max(r.r, max(r.g, r.b));
    r *= smoothstep(1.42, 3.05, lum) * 0.78;
    r /= 1.0 + lum * 0.16;
  }
  oColor = vec4(r, 1.0);
}
`;

export const BLOOM_UP_FS = GLSL_HEAD + `
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uPx;
uniform float uGain;
out vec4 oColor;
void main() {
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      float w = float((2 - abs(x)) * (2 - abs(y))) / 16.0;
      c += texture(uTex, vUV + vec2(x, y) * uPx).rgb * w;
    }
  }
  oColor = vec4(c * uGain, 1.0);
}
`;

export const POST_FS = GLSL_HEAD + `
in vec2 vUV;
uniform sampler2D uScene, uBloom;
uniform float uExposure, uBloomAmt, uTime;
uniform vec2 uRes;
out vec4 oColor;

const mat3 AGX_INSET = mat3(
  0.84247906, 0.04232824, 0.04237565,
  0.07843360, 0.87846864, 0.07843360,
  0.07922375, 0.07916613, 0.87914297
);
const mat3 AGX_OUTSET = mat3(
  1.19687900, -0.05289685, -0.05297163,
 -0.09802088,  1.15190313, -0.09804345,
 -0.09902974, -0.09896118,  1.15107367
);

vec3 agxCurve(vec3 x) {
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 toneMapAgX(vec3 col) {
  col = max(col, vec3(0.0));
  col = AGX_INSET * col;
  const float minEv = -12.47393;
  const float maxEv = 4.026069;
  col = clamp(log2(max(col, vec3(1e-6))), minEv, maxEv);
  col = (col - minEv) / (maxEv - minEv);
  col = agxCurve(col);
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = pow(max(col, vec3(0.0)), vec3(1.14));
  col = luma + 1.16 * (col - luma);
  col = AGX_OUTSET * col;
  return clamp(col, 0.0, 1.0);
}

void main() {
  vec3 c = texture(uScene, vUV).rgb;
  c += texture(uBloom, vUV).rgb * uBloomAmt;
  c *= uExposure;
  c = toneMapAgX(c);

  vec2 vig = vUV - 0.5;
  c *= 1.0 - dot(vig, vig) * 0.18;

  c += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 37.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 215.0;
  oColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;
