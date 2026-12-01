/* ═══════════════════════════════════════════════════════════════════════════
   src/main.js — Definitive WebGL 2 Renderer, Authoritative Energy/Flow VFX,
                 Fixed-Step Clock, Pause-on-Demand, In-Place Context Recovery,
                 Scissor-Clipped GPU Picking & Accessible Observatory UI
   ═══════════════════════════════════════════════════════════════════════════ */

import {
  sin, cos, abs, min, max, floor, sqrt, pow, PI, TAU, DEG,
  clamp, lerp, smoothstep, damp, cylPos, V3, M4
} from './math.js';
import {
  VOXEL_RES, VOXEL_SIZE, HERO_AZ, OUTER_VAULT_SPEC, STABILIZER_DRONE_SPEC, VESSEL_SPECS, COSMOS_SPECS,
  POLAR_LOOM_SPEC, getStarPhysicalRadius
} from './specs.js';
import { PALETTE, PHASE_DATA } from './palette.js';
import { getMeshBuildJobs } from './geometry.js';
import { buildOcclusionLibrary, segSphereHit, testSegmentAgainstVoxelBody } from './occlusion.js';
import {
  STAGE_NAMES, PHASE_NAMES, INTRO_DURATION,
  COL_MAX_BUF, SHUTTLE_MAX_LOAD, GATE_MAX_BUF,
  createSimulation, attachOcclusionLibrary, evalEnvironment, requestPhase, requestStage,
  replayIntro, skipIntro, stepSimulation, injectDebugConvergence, injectDebugReserve,
  getTotalStoredEnergy, getConservationError
} from './sim.js';
import {
  VOXEL_VS, VOXEL_FS, SHADOW_VS, SHADOW_FS, STAR_SHADOW_VS, STAR_SHADOW_FS,
  PICK_VS, PICK_FS, CORONA_VS, CORONA_FS, RIBBON_VS, RIBBON_FS,
  PARTICLE_VS, PARTICLE_FS, FULLSCREEN_VS, COSMOS_FS,
  BLOOM_DOWN_FS, BLOOM_UP_FS, POST_FS
} from './shaders.js';
import { createAudioEngine } from './audio.js';

const $ = (id) => document.getElementById(id);

const VIEWS = [
  { id: 'overview',  name: 'Full Structure',    yaw: HERO_AZ,        pitch: 0.24,  dist: 472, tgt: [0, 0, 0],   track: null },
  { id: 'star',      name: 'Captive Star',      yaw: HERO_AZ,        pitch: 0.44,  dist: 175, tgt: [0, 0, 0],   track: 'star' },
  { id: 'collector', name: 'Aperture Collector',yaw: 0.0,            pitch: 0.22,  dist: 56,  tgt: [0, 0, 0],   track: 'collector' },
  { id: 'vane',      name: 'Harmonic Vane',     yaw: 0.0,            pitch: 0.20,  dist: 42,  tgt: [0, 0, 0],   track: 'vane' },
  { id: 'rings',     name: 'Articulated Rings', yaw: 1.05,           pitch: 0.44,  dist: 224, tgt: [0, 0, 0],   track: null },
  { id: 'pole',      name: 'North Polar Loom',  yaw: 0.95,           pitch: 0.48,  dist: 170, tgt: [0, 86, 0],  track: 'pole' },
  { id: 'vessel',    name: 'Sovereign Vessel',  yaw: HERO_AZ,        pitch: 0.16,  dist: 245, tgt: [0, 2, 0],   track: 'vessel' },
  { id: 'vaults',    name: 'Outer Vaults',      yaw: HERO_AZ + 2.15, pitch: 0.24,  dist: 305, tgt: [0, 0, 0],   track: 'vaultA' },
  { id: 'rear',      name: 'Far Hemisphere',    yaw: HERO_AZ + PI,   pitch: -0.22, dist: 455, tgt: [0, -2, 0],  track: null }
];

const INSPECT_ORDER = [
  { id: 'star', inst: 0, label: 'Captive Star' },
  { id: 'vessel', inst: 0, label: 'Sovereign Vessel' },
  { id: 'vessel', inst: 10, label: 'Harmonic Field Vane' },
  { id: 'collector', inst: 0, label: 'Aperture Collector #1' },
  { id: 'ringInner', inst: 0, label: 'Inner Ring Sector #1' },
  { id: 'ringCarrier', inst: 0, label: 'Carrier Ring & Gates' },
  { id: 'shuttle', inst: 0, label: 'Relay Shuttle #1' },
  { id: 'polarLoom', inst: 0, label: 'North Polar Loom' },
  { id: 'vault', inst: 0, label: 'Crucible Vault' },
  { id: 'vault', inst: 1, label: 'Resonator Vault' },
  { id: 'vault', inst: 2, label: 'Observatory Vault' },
  { id: 'drone', inst: 0, label: 'Stabilizer Drone #1' },
  ...COSMOS_SPECS.map((c, idx) => ({ id: 'cosmos', inst: idx, label: c.title }))
];

const PICK_IDS = {
  1: 'star',
  2: 'vessel',
  3: 'ringInner',
  4: 'ringCarrier',
  5: 'shuttle',
  6: 'collector',
  7: 'polarLoom',
  8: 'vault',
  10: 'cosmos',
  11: 'drone'
};

const SYSTEM_REDUCED_MOTION = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(s) || 'Shader compile error');
  }
  return s;
}

function createProgram(gl, vsSrc, fsSrc) {
  const p = gl.createProgram();
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(p) || 'Program link error');
  }
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { prog: p, u };
}

function buildPaletteTexture(gl) {
  const tex = gl.createTexture();
  const data = new Uint8Array(256 * 6 * 4);
  for (let i = 0; i < PALETTE.length; i++) {
    const m = PALETTE[i];
    for (let p = 0; p < 4; p++) {
      const hex = m.phases[p];
      const n = parseInt(hex.slice(1), 16);
      const off = (p * 256 + i) * 4;
      data[off] = (n >> 16) & 255;
      data[off + 1] = (n >> 8) & 255;
      data[off + 2] = n & 255;
      data[off + 3] = 255;
    }
    const pOff = (4 * 256 + i) * 4;
    data[pOff] = Math.round(clamp(m.props[0], 0, 1) * 255);
    data[pOff + 1] = Math.round(clamp(m.props[1], 0, 1) * 255);
    data[pOff + 2] = Math.round(clamp(m.props[2], 0, 1) * 255);
    data[pOff + 3] = Math.round(clamp(m.props[3], 0, 1) * 255);
    const kOff = (5 * 256 + i) * 4;
    data[kOff] = m.kind & 255;
    data[kOff + 3] = 255;
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 6, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function uploadVoxelMesh(gl, mesh, key = '') {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribIPointer(0, 2, gl.UNSIGNED_INT, 8, 0);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  const b = mesh.bounds;
  const boundCenter = b ? [0.5 * (b.min[0] + b.max[0]), 0.5 * (b.min[1] + b.max[1]), 0.5 * (b.min[2] + b.max[2])] : [0, 0, 0];
  const boundRadius = b ? Math.hypot(0.5 * (b.max[0] - b.min[0]), 0.5 * (b.max[1] - b.min[1]), 0.5 * (b.max[2] - b.min[2])) + 2.0 : 80.0;
  return {
    key,
    vao, vbo, ibo,
    count: mesh.idx.length,
    origin: mesh.origin,
    voxelSize: mesh.voxelSize || 1.0,
    voxels: mesh.voxels,
    tris: mesh.tris,
    boundCenter,
    boundRadius
  };
}

function createRibbonBuilder(maxVerts = 56000) {
  const data = new Float32Array(maxVerts * 13);
  let count = 0;
  function clear() { count = 0; }

  function pushQuadStrip(pts, widthStart, widthEnd, r, g, b, intensity, mode, eye, taperEnds = true) {
    const segs = pts.length - 1;
    if (segs < 1 || count + segs * 6 > maxVerts) return;
    let prevPos = null, prevSide = null;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const p = pts[i];
      const pPrev = pts[max(0, i - 1)], pNext = pts[min(segs, i + 1)];
      const tang = [pNext[0] - pPrev[0], pNext[1] - pPrev[1], pNext[2] - pPrev[2]];
      const toEye = [eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]];
      let side = V3.cross(tang, toEye);
      const sl = V3.len(side);
      const wBase = lerp(widthStart, widthEnd, u);
      const w = taperEnds ? wBase * (0.45 + 0.55 * sin(u * PI)) : wBase;
      if (sl < 1e-4) {
        const ref = abs(tang[1]) < 0.85 * max(1e-4, V3.len(tang)) ? [0, 1, 0] : [1, 0, 0];
        const fb = V3.cross(tang, ref);
        const fbl = V3.len(fb);
        side = fbl > 1e-5 ? V3.scale(fb, w / fbl) : [w, 0, 0];
      } else side = V3.scale(side, w / sl);

      if (prevPos) {
        const uPrev = (i - 1) / segs;
        const pushV = (pos, sd, uu, vv) => {
          const o = count * 13;
          data[o] = pos[0]; data[o + 1] = pos[1]; data[o + 2] = pos[2];
          data[o + 3] = sd[0]; data[o + 4] = sd[1]; data[o + 5] = sd[2];
          data[o + 6] = uu; data[o + 7] = vv; data[o + 8] = mode;
          data[o + 9] = r; data[o + 10] = g; data[o + 11] = b; data[o + 12] = intensity;
          count++;
        };
        pushV(prevPos, prevSide, uPrev, -1);
        pushV(prevPos, prevSide, uPrev,  1);
        pushV(p,       side,     u,     -1);
        pushV(prevPos, prevSide, uPrev,  1);
        pushV(p,       side,     u,      1);
        pushV(p,       side,     u,     -1);
      }
      prevPos = p; prevSide = side;
    }
  }

  function addLine(p0, p1, w0, w1, r, g, b, intensity, mode, segs, eye, taperEnds = false) {
    const pts = [];
    for (let i = 0; i <= segs; i++) pts.push(V3.lerp(p0, p1, i / segs));
    pushQuadStrip(pts, w0, w1, r, g, b, intensity, mode, eye, taperEnds);
  }

  /** Twist-free vertical axial column using ONE constant horizontal billboard normal (ZERO top/bottom bowtie twist!) */
  function addAxialColumn(p0, p1, w0, w1, r, g, b, intensity, mode, segs, eye) {
    if (segs < 1 || count + segs * 6 > maxVerts || intensity <= 0.002) return;
    const hLen = Math.hypot(eye[0], eye[2]);
    // Perpendicular to horizontal view direction in XZ plane (steady from horizon all the way to poles!)
    const sx = hLen > 1e-3 ? (-eye[2] / hLen) : 1.0;
    const sz = hLen > 1e-3 ? (eye[0] / hLen) : 0.0;
    const pushV = (pos, w, uu, vv) => {
      const o = count * 13;
      data[o] = pos[0]; data[o + 1] = pos[1]; data[o + 2] = pos[2];
      data[o + 3] = sx * w; data[o + 4] = 0; data[o + 5] = sz * w;
      data[o + 6] = uu; data[o + 7] = vv; data[o + 8] = mode;
      data[o + 9] = r; data[o + 10] = g; data[o + 11] = b; data[o + 12] = intensity;
      count++;
    };
    let prevPos = p0, prevW = w0, prevU = 0;
    for (let i = 1; i <= segs; i++) {
      const u = i / segs;
      const p = V3.lerp(p0, p1, u);
      const w = lerp(w0, w1, u);
      pushV(prevPos, prevW, prevU, -1);
      pushV(prevPos, prevW, prevU,  1);
      pushV(p,       w,     u,     -1);
      pushV(prevPos, prevW, prevU,  1);
      pushV(p,       w,     u,      1);
      pushV(p,       w,     u,     -1);
      prevPos = p; prevW = w; prevU = u;
    }
  }

  /** Flat XZ-plane circular polar plasma iris ring (renders crisp vortex aperture when viewing from top/bottom!) */
  function addHorizontalRing(center, radius, width, r, g, b, intensity, mode, segs = 36) {
    if (segs < 6 || count + segs * 6 > maxVerts || intensity <= 0.002) return;
    const pushV = (px, py, pz, rx, rz, uu, vv) => {
      const o = count * 13;
      data[o] = px; data[o + 1] = py; data[o + 2] = pz;
      data[o + 3] = rx; data[o + 4] = 0; data[o + 5] = rz;
      data[o + 6] = uu; data[o + 7] = vv; data[o + 8] = mode;
      data[o + 9] = r; data[o + 10] = g; data[o + 11] = b; data[o + 12] = intensity;
      count++;
    };
    let prevX = center[0] + radius, prevZ = center[2], prevRx = width, prevRz = 0, prevU = 0;
    for (let i = 1; i <= segs; i++) {
      const u = i / segs;
      const a = u * TAU;
      const ca = cos(a), sa = -sin(a);
      const px = center[0] + ca * radius, pz = center[2] + sa * radius;
      const rx = ca * width, rz = sa * width;
      pushV(prevX, center[1], prevZ, prevRx, prevRz, prevU, -1);
      pushV(prevX, center[1], prevZ, prevRx, prevRz, prevU,  1);
      pushV(px,    center[1], pz,    rx,     rz,     u,     -1);
      pushV(prevX, center[1], prevZ, prevRx, prevRz, prevU,  1);
      pushV(px,    center[1], pz,    rx,     rz,     u,      1);
      pushV(px,    center[1], pz,    rx,     rz,     u,     -1);
      prevX = px; prevZ = pz; prevRx = rx; prevRz = rz; prevU = u;
    }
  }

  function addPolyline(pts, w0, w1, r, g, b, intensity, mode, eye, taperEnds = false) {
    pushQuadStrip(pts, w0, w1, r, g, b, intensity, mode, eye, taperEnds);
  }

  function addArc(p0, p1, p2, p3, width, r, g, b, intensity, mode, segs, eye) {
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, om = 1 - u;
      const b0 = om * om * om, b1 = 3 * om * om * u, b2 = 3 * om * u * u, b3 = u * u * u;
      pts.push([
        b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
        b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1],
        b0 * p0[2] + b1 * p1[2] + b2 * p2[2] + b3 * p3[2]
      ]);
    }
    pushQuadStrip(pts, width, width, r, g, b, intensity, mode, eye, true);
  }

  return { data, get count() { return count; }, clear, addLine, addAxialColumn, addHorizontalRing, addPolyline, addArc };
}

function createParticleBuilder(maxCount = 3400) {
  const data = new Float32Array(maxCount * 8);
  let count = 0;
  function clear() { count = 0; }
  function add(x, y, z, size, r, g, b, a) {
    if (count >= maxCount) return;
    const o = count * 8;
    data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = size;
    data[o + 4] = r; data[o + 5] = g; data[o + 6] = b; data[o + 7] = a;
    count++;
  }
  return { data, get count() { return count; }, clear, add };
}

/** Clean, visitor-friendly structure telemetry (zero raw coordinate units or sci-fi jargon) */
function getInspectionData(id, inst, sim) {
  let activePhase = 0;
  for (let p = 1; p < 4; p++) if (sim.phaseWeights[p] > sim.phaseWeights[activePhase]) activePhase = p;
  const phase = PHASE_NAMES[activePhase];
  const starR = getStarPhysicalRadius(sim.starScale);
  const resPct = Math.round(clamp(sim.reserve, 0, 1) * 100);
  const splitPct = Math.round(sim.radii.ringSplitFactor * 100);
  const tr = sim.trans;

  if (id === 'star') {
    const desc = sim.convActive
      ? 'Held steady in golden equilibrium while the sixteen-piece Sovereign Vessel locks around it, reforging the dying core and restoring the forge’s reserve.'
      : activePhase === 2
        ? 'Swollen beyond the closed inner-ring boundary with dark sunspots and straight radial flares that force the surrounding structure outward.'
        : activePhase === 3
          ? 'Cooled down to a dim, compact ember—the decaying state that the surrounding forge works to prevent through repeated cycles and Convergence.'
          : activePhase === 0
            ? 'Warming and expanding into an amber core, parting the inner rings and drawing perimeter drones inward to steady the shell.'
            : 'Holding bright blue-white balance inside the closed inner rings while calm inner-ring currents steadily charge the Sovereign Vessel.';
    const scaleLabel = sim.starScale < 1.02 ? 'Contracted' : sim.starScale < 1.32 ? 'Balanced' : sim.starScale < 1.65 ? 'Expanded' : 'Overextended';
    return {
      category: 'Central Core',
      title: 'Captive Star',
      body: desc,
      stats: [
        { k: 'Current phase', v: phase },
        { k: 'Star scale', v: `${scaleLabel} (${sim.starScale.toFixed(2)}×)` },
        { k: 'Heat level', v: `${Math.round(sim.thermalLoad * 100)}%` }
      ],
      focus: { tgt: [0, 0, 0], dist: max(145, starR * 3.8) }
    };
  }
  if (id === 'vessel') {
    const idx = (inst >= 0 && inst < VESSEL_SPECS.length) ? inst : 0;
    const spec = VESSEL_SPECS[idx];
    const isVane = spec && spec.kind === 'vesselWing';
    const vp = tr.vesselPos[idx] || [0, 0, 0];
    if (isVane) {
      return {
        category: 'Core Stabilizers',
        title: spec ? spec.label : 'Harmonic Vane',
        body: sim.convActive
          ? 'One of six mirrored blades unfurled between the vertical staves, balancing the golden harmonic field as the Vessel reforges the star.'
          : 'One of six symmetrical curved blades suspended above and below the equator. They lean inward in calm phases and brace outward against solar flares.',
        stats: [
          { k: 'Layout', v: '6 mirrored blades' },
          { k: 'Posture', v: sim.convActive ? 'Unfurled' : activePhase === 2 ? 'Wide flare' : 'Balanced tilt' },
          { k: 'Role', v: 'Inner stabilizer' }
        ],
        focus: { tgt: [...vp], dist: 44 }
      };
    }
    return {
      category: 'Inner Assembly',
      title: spec && idx > 0 ? spec.label : 'Sovereign Vessel',
      body: sim.convActive
        ? 'All sixteen pale-stone segments have locked into a single resonant crucible around the star—channeling golden polar resonance to rekindle the core and surge reserve back into the vaults.'
        : 'Sixteen carved pale-stone segments orbiting close to the star. Calm inner-ring currents charge them toward Convergence, when all sixteen lock together to reforge and stabilize the star.',
      stats: [
        { k: 'Segments', v: sim.convActive ? '16 locked in unison' : '16 orbiting' },
        { k: 'Clear relays', v: sim.annealLinks.length ? `${sim.annealLinks.length} active` : 'Waiting for calm' },
        { k: 'Purpose', v: 'Star stabilization' }
      ],
      focus: { tgt: [...vp], dist: 78 }
    };
  }
  if (id === 'collector') {
    const idx = (inst >= 0 && inst < 6) ? inst : 0;
    const c = sim.collectors[idx];
    const bufPct = Math.round((c.buffer / COL_MAX_BUF) * 100);
    const stateDesc = c.flareProtect > 0.12
      ? 'Outer armor shutters have clamped shut to shield the frame from an incoming flare while neighboring units absorb the extra load.'
      : c.linkState === 'occluded'
        ? `Sightline temporarily crossed by ${c.blockerName}; harvesting pauses until the path clears.`
        : c.innerOpen < 0.25
          ? 'All six articulated shutters are folded shut during Dormancy.'
          : 'Armored collector frame mounted around the inner track, opening its shutters to draw light from the star and pass it outward to shuttles.';
    return {
      category: 'Energy Harvesters',
      title: `Collector #${idx + 1}`,
      body: stateDesc,
      stats: [
        { k: 'Shutters', v: c.flareProtect > 0.12 ? 'Shielded' : c.innerOpen < 0.25 ? 'Folded closed' : 'Open' },
        { k: 'Sightline', v: c.linkState === 'lensed' ? 'Focused window' : c.linkState === 'occluded' ? 'Temporarily blocked' : c.linkState === 'clear' ? 'Clear path' : 'Standby' },
        { k: 'Buffer charge', v: `${bufPct}%` }
      ],
      focus: { tgt: [...tr.colPos[idx]], dist: 58 }
    };
  }
  if (id === 'ringInner') {
    const idx = (inst >= 0 && inst < 6) ? inst : 0;
    const lensedCount = sim.collectors.filter(c => c.linkState === 'lensed').length;
    const stateWord = splitPct < 5 ? 'clasped tight into an unbroken circle' : 'smoothly parted open to give the expanding star room';
    return {
      category: 'Concentric Shell',
      title: `Inner Ring #${idx + 1}`,
      body: `Six segmented ring arcs housing optical windows and inward golden emitters. Currently ${stateWord}.`,
      stats: [
        { k: 'Ring state', v: splitPct < 5 ? 'Closed circle' : `Parted (${splitPct}%)` },
        { k: 'Tilt angle', v: `${Math.round(sim.ringInner.inc / DEG)}°` },
        { k: 'Aligned windows', v: `${lensedCount} of 6` }
      ],
      focus: { tgt: [0, 0, 0], dist: max(185, sim.radii.ringInnerR * 2.8) }
    };
  }
  if (id === 'ringCarrier' || id === 'shuttle') {
    if (id === 'shuttle' && inst >= 0 && inst < 12) {
      const sh = sim.shuttles[inst];
      const cargoPct = Math.round((sh.load / SHUTTLE_MAX_LOAD) * 100);
      return {
        category: 'Autonomous Couriers',
        title: `Relay Shuttle #${inst + 1}`,
        body: 'One of twelve small cargo craft gliding along the middle track, loading stored light from passing collectors and delivering it to outer transfer gates.',
        stats: [
          { k: 'Fleet', v: '12 couriers' },
          { k: 'Cargo load', v: `${cargoPct}%` },
          { k: 'Route', v: 'Mid-orbit rail' }
        ],
        focus: { tgt: [...tr.shuttlePos[inst]], dist: 46 }
      };
    }
    const avgLoad = Math.round((sim.shuttles.reduce((s, x) => s + x.load, 0) / (12 * SHUTTLE_MAX_LOAD)) * 100);
    return {
      category: 'Mid-Orbit Track',
      title: 'Carrier & Gates',
      body: 'The broad middle ring linking inner collectors to the outer bastions. Twelve shuttles ride its rail while six transfer gates relay energy along clear sightlines.',
      stats: [
        { k: 'Active relays', v: `${sim.vaultLinks.length} clear paths` },
        { k: 'Shuttle load', v: `${avgLoad}% average` },
        { k: 'Ring state', v: splitPct < 5 ? 'Closed track' : 'Parted track' }
      ],
      focus: { tgt: [0, 0, 0], dist: max(220, sim.radii.ringCarrierR * 2.8) }
    };
  }
  if (id === 'polarLoom') {
    const pIdx = inst === 1 ? 1 : 0;
    const poleName = pIdx === 1 ? 'South Polar Loom' : 'North Polar Loom';
    const act = sim.convActive
      ? 'Channeling soft golden harmonic resonance inward through its crystal focal ring to help reforge the aligned star.'
      : sim.dischargeFlow > 0.08
        ? 'Venting excess stored vault energy outward as a sharp blue-white plasma beam.'
        : sim.dischargeBuild > 0.08
          ? 'Spinning up and aligning its focal crown ahead of outward Discharge.'
          : sim.stabilizeVent > 0.08
            ? 'Releasing excess reserve safely above the pole.'
            : 'Turning steadily in quiet standby directly over the pole.';
    return {
      category: 'North & South Crowns',
      title: poleName,
      body: `Twin tiered crowns suspended directly over the star’s poles, each centered on a four-spoke crystal ring. ${act}`,
      stats: [
        { k: 'Position', v: pIdx === 1 ? 'South pole' : 'North pole' },
        { k: 'Output state', v: sim.convActive ? 'Golden resonance' : sim.dischargeFlow > 0.08 ? 'Blue-white beam' : sim.dischargeBuild > 0.08 ? 'Charging' : 'Standby' },
        { k: 'Vault feeds', v: `${sim.polarFeeds.length} active` }
      ],
      focus: { tgt: [0, (pIdx === 1 ? -1 : 1) * sim.polarY, 0], dist: 122 }
    };
  }
  if (id === 'vault') {
    const vi = (inst >= 0 && inst < 3) ? inst : 0;
    const sp = OUTER_VAULT_SPEC.variants[vi];
    const bodies = [
      'One of three massive curved bastions circling the far edge of the structure, storing long-term stellar energy and carrying two perimeter drone cradles.',
      'One of three massive curved bastions circling the far edge of the structure, gathering relayed light into illuminated chambers and steadying the outer shell.',
      'One of three massive curved bastions circling the far edge of the structure, lined with tall sighting arches, intake receivers, and twin drone cradles.'
    ];
    const activeLinks = sim.vaultLinks.filter(l => l.vaultIdx === vi).length;
    return {
      category: 'Deep Reserve',
      title: sp.name,
      body: bodies[vi],
      stats: [
        { k: 'Shared reserve', v: `${resPct}% stored` },
        { k: 'Active feeds', v: `${activeLinks} linked` },
        { k: 'Formation', v: '3 outer bastions' }
      ],
      focus: { tgt: [...tr.vaultCenters[vi]], dist: 168 }
    };
  }
  if (id === 'drone') {
    const di = clamp((inst | 0), 0, STABILIZER_DRONE_SPEC.count - 1);
    const dr = sim.drones[di];
    const depPct = Math.round(dr.deploy * 100);
    const parentName = OUTER_VAULT_SPEC.variants[dr.parentVault].name;
    const statusText = depPct < 8
      ? `Docked cleanly on the ${parentName} while the star stays compact.`
      : depPct > 85
        ? 'Deployed in mid-orbit to help steady the outer shell around the expanded star.'
        : 'Flying smoothly between its outer cradle and mid-orbit station.';
    return {
      category: 'Perimeter Escorts',
      title: `Stabilizer Drone #${di + 1}`,
      body: `One of six agile support craft stowed on the Outer Vaults that undock automatically as the star swells. ${statusText}`,
      stats: [
        { k: 'Home bastion', v: parentName },
        { k: 'Status', v: depPct < 8 ? 'Docked' : depPct > 85 ? 'Deployed' : 'In transit' },
        { k: 'Hemisphere', v: dr.hemi > 0 ? 'North orbit' : 'South orbit' }
      ],
      focus: { tgt: [...tr.dronePos[di]], dist: 42 }
    };
  }
  if (id === 'cosmos') {
    const ci = clamp(inst | 0, 0, COSMOS_SPECS.length - 1);
    const c = COSMOS_SPECS[ci];
    const parts = c.meta.split('·').map(s => s.trim());
    return {
      category: 'Distant Space',
      title: c.title,
      body: c.body,
      stats: parts.map((p) => {
        const kv = p.split(':');
        return kv.length >= 2
          ? { k: kv[0].trim(), v: kv.slice(1).join(':').trim() }
          : { k: 'Region', v: p };
      }),
      focus: { tgt: [...c.pos], dist: 210 }
    };
  }
  return { category: 'Observatory', title: 'The Forge of the Fallen Star', body: 'Click any structure or press [ and ] to inspect it.', stats: [], focus: null };
}

async function boot() {
  const canvas = $('viewport');
  const loader = $('loader'), loaderBar = $('loaderBar'), loaderText = $('loaderText'), retryBtn = $('retryBtn');
  const recoveryNotice = $('recoveryNotice');

  function showError(msg) {
    loader.classList.remove('hide');
    loaderText.textContent = msg;
    retryBtn.style.display = 'inline-flex';
  }

  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) {
    showError('WebGL 2 is required to view The Forge of the Fallen Star.');
    return;
  }

  // ── 1. CHUNKED RESPONSIVE GEOMETRY GENERATION (NO MAIN-THREAD FREEZE!) ──
  const buildT0 = performance.now();
  const jobs = getMeshBuildJobs(VOXEL_RES);
  const builtMeshes = {};
  let templateVoxels = 0, templateTris = 0;

  for (let ji = 0; ji < jobs.length; ) {
    const sliceStart = performance.now();
    while (ji < jobs.length) {
      const [key, fn, label] = jobs[ji];
      loaderText.textContent = label.toUpperCase();
      const m = fn();
      builtMeshes[key] = m;
      templateVoxels += m.voxels;
      templateTris += m.tris;
      ji++;
      if (performance.now() - sliceStart >= 22) break;
    }
    loaderBar.style.width = `${Math.round(10 + (ji / jobs.length) * 65)}%`;
    await new Promise(r => requestAnimationFrame(r));
  }
  const buildMs = performance.now() - buildT0;
  const occLib = buildOcclusionLibrary(builtMeshes);

  loaderBar.style.width = '82%';
  loaderText.textContent = 'INITIALIZING WEBGL 2 PIPELINE';
  await new Promise(r => requestAnimationFrame(r));

  // ── 2. GPU STATE & IN-PLACE CONTEXT-LOSS RECOVERY MANAGER ──
  let reducedMotion = SYSTEM_REDUCED_MOTION;
  const quality = {
    resMode: 'auto',      // 'auto' | 'native' | 'high' | 'balanced' | 'perf'
    shadowMode: 2,        // 2 = High, 1 = Medium, 0 = Off
    bloomOn: true,
    effectsOn: true,
    cosmosDetail: 1       // 1 = Full, 0 = Simple
  };
  let adaptiveScale = 1.0;
  let contextLost = false;
  let needsRender = true;
  let shadowsDirty = true;
  let frameCounter = 0;
  let gpu = null;

  function detectRenderCapabilities(glCtx) {
    const maxTex = glCtx.getParameter(glCtx.MAX_TEXTURE_SIZE) || 2048;
    const hasCBHalf = !!glCtx.getExtension('EXT_color_buffer_half_float');
    const hasCBFloat = !!glCtx.getExtension('EXT_color_buffer_float');
    const hasHalfLinear = !!glCtx.getExtension('OES_texture_half_float_linear');
    const hasFloatLinear = !!glCtx.getExtension('OES_texture_float_linear');
    // Note: WebGL 2 core guarantees HALF_FLOAT linear filtering; check renderability & filtering explicitly!
    const candidates = [];
    if (hasCBHalf || hasCBFloat) {
      candidates.push({ intFmt: glCtx.RGBA16F, type: glCtx.HALF_FLOAT, filter: (hasHalfLinear || true) ? glCtx.LINEAR : glCtx.NEAREST, label: 'RGBA16F' });
    }
    if (hasCBFloat && hasFloatLinear) {
      candidates.push({ intFmt: glCtx.RGBA32F, type: glCtx.FLOAT, filter: glCtx.LINEAR, label: 'RGBA32F' });
    }
    candidates.push({ intFmt: glCtx.RGBA8, type: glCtx.UNSIGNED_BYTE, filter: glCtx.LINEAR, label: 'RGBA8' });
    return { maxTex, candidates };
  }

  function makeTex(glCtx, w, h, intFmt, fmt, type, filter) {
    const t = glCtx.createTexture();
    glCtx.bindTexture(glCtx.TEXTURE_2D, t);
    glCtx.texImage2D(glCtx.TEXTURE_2D, 0, intFmt, w, h, 0, fmt, type, null);
    glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, filter);
    glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, filter);
    glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
    glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);
    return t;
  }

  function initGpuResources() {
    const caps = detectRenderCapabilities(gl);
    const meshes = {};
    for (const k of Object.keys(builtMeshes)) meshes[k] = uploadVoxelMesh(gl, builtMeshes[k], k);

    const progs = {
      voxel:      createProgram(gl, VOXEL_VS, VOXEL_FS),
      shadow:     createProgram(gl, SHADOW_VS, SHADOW_FS),
      starShadow: createProgram(gl, STAR_SHADOW_VS, STAR_SHADOW_FS),
      pick:       createProgram(gl, PICK_VS, PICK_FS),
      corona:     createProgram(gl, CORONA_VS, CORONA_FS),
      ribbon:     createProgram(gl, RIBBON_VS, RIBBON_FS),
      part:       createProgram(gl, PARTICLE_VS, PARTICLE_FS),
      cosmos:     createProgram(gl, FULLSCREEN_VS.replace('SKYZ', '0.9999'), COSMOS_FS),
      bloomDown:  createProgram(gl, FULLSCREEN_VS.replace('SKYZ', '0.0'), BLOOM_DOWN_FS),
      bloomUp:    createProgram(gl, FULLSCREEN_VS.replace('SKYZ', '0.0'), BLOOM_UP_FS),
      post:       createProgram(gl, FULLSCREEN_VS.replace('SKYZ', '0.0'), POST_FS)
    };

    const palTex = buildPaletteTexture(gl);
    const emptyVao = gl.createVertexArray();

    const coronaVao = gl.createVertexArray();
    gl.bindVertexArray(coronaVao);
    const cVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, 1,1, -1,-1, 1,1, -1,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const ribbons = createRibbonBuilder(56000);
    const ribbonVao = gl.createVertexArray();
    gl.bindVertexArray(ribbonVao);
    const ribbonVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVbo);
    gl.bufferData(gl.ARRAY_BUFFER, ribbons.data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 52, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 52, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 52, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 52, 36);
    gl.bindVertexArray(null);

    const particles = createParticleBuilder(3400);
    const partVao = gl.createVertexArray();
    gl.bindVertexArray(partVao);
    const pQuadVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pQuadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, 1,1, -1,-1, 1,1, -1,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const pInstVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pInstVbo);
    gl.bufferData(gl.ARRAY_BUFFER, particles.data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    const state = {
      caps, meshes, progs, palTex, emptyVao, coronaVao, ribbons, ribbonVao, ribbonVbo, particles, partVao, pInstVbo,
      shadowRes: 0, shadowTex: null, shadowFbo: null,
      starCubeRes: 0, starCubeTex: null, starCubeDepth: null, starCubeFbo: null,
      sceneFbo: null, sceneCol: null, sceneDepth: null,
      pickFbo: null, pickTex: null, pickDepth: null,
      bloomMips: [], sceneW: 0, sceneH: 0, pickW: 0, pickH: 0, colorFormatLabel: 'RGBA8'
    };

    const starCubeProj = M4.perspective(PI * 0.5, 1.0, 18.0, 300.0);
    state.STAR_CUBE_VIEWS = [
      M4.mul(starCubeProj, M4.lookAt([0, 0, 0], [ 1,  0,  0], [0, -1,  0])),
      M4.mul(starCubeProj, M4.lookAt([0, 0, 0], [-1,  0,  0], [0, -1,  0])),
      M4.mul(starCubeProj, M4.lookAt([0, 0, 0], [ 0,  1,  0], [0,  0,  1])),
      M4.mul(starCubeProj, M4.lookAt([0, 0, 0], [ 0, -1,  0], [0,  0, -1])),
      M4.mul(starCubeProj, M4.lookAt([0, 0, 0], [ 0,  0,  1], [0, -1,  0])),
      M4.mul(starCubeProj, M4.lookAt([0, 0, 0], [ 0,  0, -1], [0, -1,  0]))
    ];

    buildShadowTargets(state);
    return state;
  }

  function buildShadowTargets(st) {
    if (!st) return;
    const wantKey = quality.shadowMode === 2 ? min(1536, st.caps.maxTex) : min(1024, st.caps.maxTex);
    const wantCube = quality.shadowMode === 2 ? min(512, st.caps.maxTex) : min(256, st.caps.maxTex);
    if (st.shadowRes === wantKey && st.starCubeRes === wantCube && st.shadowFbo && st.starCubeFbo) return;

    if (st.shadowFbo) gl.deleteFramebuffer(st.shadowFbo);
    if (st.shadowTex) gl.deleteTexture(st.shadowTex);
    if (st.starCubeFbo) gl.deleteFramebuffer(st.starCubeFbo);
    if (st.starCubeTex) gl.deleteTexture(st.starCubeTex);
    if (st.starCubeDepth) gl.deleteRenderbuffer(st.starCubeDepth);

    st.shadowRes = wantKey;
    st.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, st.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, wantKey, wantKey);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    st.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, st.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);

    st.starCubeRes = wantCube;
    st.starCubeTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, st.starCubeTex);
    for (let f = 0; f < 6; f++) {
      gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA8, wantCube, wantCube, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    st.starCubeDepth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, st.starCubeDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, wantCube, wantCube);
    st.starCubeFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.starCubeFbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, st.starCubeDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    shadowsDirty = true;
  }

  function destroyRenderTargets(st) {
    if (!st) return;
    if (st.sceneFbo) gl.deleteFramebuffer(st.sceneFbo);
    if (st.sceneCol) gl.deleteTexture(st.sceneCol);
    if (st.sceneDepth) gl.deleteRenderbuffer(st.sceneDepth);
    if (st.pickFbo) gl.deleteFramebuffer(st.pickFbo);
    if (st.pickTex) gl.deleteTexture(st.pickTex);
    if (st.pickDepth) gl.deleteRenderbuffer(st.pickDepth);
    for (const m of st.bloomMips) { gl.deleteFramebuffer(m.fbo); gl.deleteTexture(m.tex); }
    st.bloomMips = [];
    st.sceneFbo = st.sceneCol = st.sceneDepth = st.pickFbo = st.pickTex = st.pickDepth = null;
  }

  function effectiveScale() {
    const devDpr = min(window.devicePixelRatio || 1, 2.0);
    if (quality.resMode === 'native') return devDpr;
    if (quality.resMode === 'high') return min(devDpr, 1.5);
    if (quality.resMode === 'balanced') return min(devDpr, 1.25) * 0.85;
    if (quality.resMode === 'perf') return min(devDpr, 1.0) * 0.72;
    return devDpr * adaptiveScale;
  }

  function resizeTargets(force = false) {
    if (!gpu || contextLost) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = max(2, rect.width || window.innerWidth);
    const cssH = max(2, rect.height || window.innerHeight);
    const dpr = effectiveScale();
    const maxDim = min(gpu.caps.maxTex, 4096);
    const w = clamp(floor(cssW * dpr), 2, maxDim);
    const h = clamp(floor(cssH * dpr), 2, maxDim);
    if (!force && w === gpu.sceneW && h === gpu.sceneH && gpu.sceneFbo) return;

    destroyRenderTargets(gpu);
    gpu.sceneW = w; gpu.sceneH = h;
    canvas.width = w; canvas.height = h;

    // Validate FBO completeness across HDR float -> RGBA8 fallback chain!
    let chosen = gpu.caps.candidates[gpu.caps.candidates.length - 1];
    for (const cand of gpu.caps.candidates) {
      const fbo = gl.createFramebuffer();
      const col = makeTex(gl, w, h, cand.intFmt, gl.RGBA, cand.type, cand.filter);
      const dep = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, dep);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, dep);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status === gl.FRAMEBUFFER_COMPLETE) {
        gpu.sceneFbo = fbo; gpu.sceneCol = col; gpu.sceneDepth = dep;
        chosen = cand;
        gpu.colorFormatLabel = cand.label;
        break;
      }
      gl.deleteFramebuffer(fbo); gl.deleteTexture(col); gl.deleteRenderbuffer(dep);
    }

    // Picking uses exact CPU broad-phase + narrow-phase voxel-DDA (src/occlusion.js) — ZERO pickFbo VRAM & ZERO readPixels GPU stall!
    gpu.pickW = clamp(floor(cssW), 2, 1280);
    gpu.pickH = clamp(floor(cssH), 2, 900);

    let bw = w >> 1, bh = h >> 1;
    for (let i = 0; i < 4; i++) {
      bw = max(2, bw); bh = max(2, bh);
      const tex = makeTex(gl, bw, bh, chosen.intFmt, gl.RGBA, chosen.type, chosen.filter);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gpu.bloomMips.push({ fbo, tex, w: bw, h: bh });
      bw >>= 1; bh >>= 1;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    needsRender = true;
  }

  try {
    gpu = initGpuResources();
    resizeTargets(true);
  } catch (err) {
    showError('Graphics setup failed: ' + err.message);
    return;
  }

  const sim = createSimulation(reducedMotion, occLib);
  const audio = createAudioEngine();

  const cam = {
    yaw: VIEWS[0].yaw, pitch: VIEWS[0].pitch, dist: VIEWS[0].dist, tgt: [...VIEWS[0].tgt],
    tYaw: VIEWS[0].yaw, tPitch: VIEWS[0].pitch, tDist: VIEWS[0].dist, tTgt: [...VIEWS[0].tgt],
    activeView: 'overview',
    trackMode: null,
    userControlling: false,
    eye: [0, 80, 340],
    vp: M4.identity(),
    right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1]
  };

  function markDirty(withShadows = false) {
    needsRender = true;
    if (withShadows) shadowsDirty = true;
  }

  let openPanel = null; // 'about' | 'options' | 'inspect' | null
  let viewDrawerOpen = false;
  let lastOverlayTrigger = null;

  function syncOverlayPanels() {
    const inspectOpen = openPanel === 'inspect' && !!sim.inspectedId;
    const optionsOpen = openPanel === 'options';
    $('aboutCard').classList.toggle('open', openPanel === 'about');
    $('optionsCard').classList.toggle('open', optionsOpen);
    $('inspectCard').classList.toggle('open', inspectOpen);
    $('btnAbout').classList.toggle('panel-open', openPanel === 'about');
    $('btnAbout').setAttribute('aria-expanded', String(openPanel === 'about'));
    $('btnMore').classList.toggle('open', optionsOpen);
    $('btnMore').setAttribute('aria-expanded', String(optionsOpen));
    $('drawerView').classList.toggle('open', viewDrawerOpen);
    $('btnView').classList.toggle('open', viewDrawerOpen);
    $('btnView').setAttribute('aria-expanded', String(viewDrawerOpen));
    document.body.classList.toggle('mobile-card-open', !!(openPanel === 'about' || inspectOpen));
    document.body.classList.toggle('mobile-drawer-open', !!(viewDrawerOpen || optionsOpen));
    requestAnimationFrame(syncScrollCues);
  }

  function syncScrollCues() {
    for (const id of ['optBody', 'drawerView']) {
      const el = $(id);
      if (!el) continue;
      const more = el.scrollHeight > el.clientHeight + 4 && (el.scrollTop + el.clientHeight) < (el.scrollHeight - 4);
      el.classList.toggle('has-more', more);
    }
  }
  for (const id of ['optBody', 'drawerView']) {
    const el = $(id);
    if (el) el.addEventListener('scroll', syncScrollCues, { passive: true });
  }

  function closeOverlays(restoreFocus = false) {
    const trig = lastOverlayTrigger;
    viewDrawerOpen = false;
    if (openPanel === 'inspect') {
      sim.inspectedId = null;
      sim.inspectedInst = -1;
      for (const btn of $('structList').children) btn.classList.remove('active');
    }
    openPanel = null;
    lastOverlayTrigger = null;
    syncOverlayPanels();
    markDirty();
    if (restoreFocus && trig && typeof trig.focus === 'function') trig.focus();
  }

  function wrapTargetYawNear(targetYaw, refYaw) {
    return refYaw + (((targetYaw - refYaw + PI) % TAU + TAU) % TAU - PI);
  }

  function selectView(id) {
    const v = VIEWS.find(x => x.id === id) || VIEWS[0];
    cam.activeView = v.id;
    cam.trackMode = v.track;
    cam.userControlling = false;
    cam.tDist = v.id === 'overview' ? sim.radii.overviewDist : v.dist;
    if (!v.track || v.track === 'pole') {
      cam.tYaw = wrapTargetYawNear(v.yaw, cam.yaw);
      cam.tPitch = v.pitch;
      cam.tTgt = [...v.tgt];
    }
    if (v.id === 'overview' || v.id === 'rear') {
      sim.inspectedId = null;
      sim.inspectedInst = -1;
      if (openPanel === 'inspect') openPanel = null;
      for (const btn of $('structList').children) btn.classList.remove('active');
    }
    $('btnViewLabel').textContent = v.name;
    for (const btn of $('viewList').children) btn.classList.toggle('active', btn.dataset.id === v.id);
    viewDrawerOpen = false;
    syncOverlayPanels();
    markDirty();
  }

  let inspectCycleIdx = -1;
  let lastInspectMetaSig = '';
  function selectSystem(id, instIdx = -1, alsoFocus = false) {
    sim.inspectedId = id;
    sim.inspectedInst = instIdx;
    for (const btn of $('structList').children) {
      btn.classList.toggle('active', btn.dataset.sid === id && Number(btn.dataset.inst) === instIdx);
    }
    if (!id) {
      if (openPanel === 'inspect') openPanel = null;
      syncOverlayPanels();
      markDirty();
      return;
    }
    for (const btn of $('viewList').children) btn.classList.remove('active');
    const found = INSPECT_ORDER.findIndex(x => x.id === id && (instIdx < 0 || x.inst === instIdx));
    if (found >= 0) inspectCycleIdx = found;
    viewDrawerOpen = false;
    openPanel = 'inspect';
    updateInspectCard();
    const d = getInspectionData(id, instIdx, sim);
    if (d && d.title) $('btnViewLabel').textContent = d.title;
    syncOverlayPanels();
    if (alsoFocus) focusInspected();
    markDirty();
  }

  function focusInspected() {
    if (!sim.inspectedId) return;
    const d = getInspectionData(sim.inspectedId, sim.inspectedInst, sim);
    if (!d.focus) return;
    cam.trackMode = null;
    cam.activeView = 'custom';
    cam.userControlling = false;
    cam.tTgt = [...d.focus.tgt];
    cam.tDist = d.focus.dist;
    const radial = [d.focus.tgt[0], 0, d.focus.tgt[2]];
    if (V3.len(radial) > 10) {
      cam.tYaw = wrapTargetYawNear(Math.atan2(-radial[2], radial[0]) + 0.48, cam.yaw);
      cam.tPitch = 0.22;
    }
    markDirty();
  }

  function cycleInspect(dir) {
    if (inspectCycleIdx < 0) inspectCycleIdx = dir > 0 ? 0 : INSPECT_ORDER.length - 1;
    else inspectCycleIdx = (inspectCycleIdx + dir + INSPECT_ORDER.length) % INSPECT_ORDER.length;
    const item = INSPECT_ORDER[inspectCycleIdx];
    selectSystem(item.id, item.inst);
  }

  function updateInspectCard() {
    if (!sim.inspectedId) return;
    const d = getInspectionData(sim.inspectedId, sim.inspectedInst, sim);
    if ($('icCategory').textContent !== d.category) $('icCategory').textContent = d.category;
    if ($('icTitle').textContent !== d.title) $('icTitle').textContent = d.title;
    if ($('icBody').textContent !== d.body) $('icBody').textContent = d.body;

    const sig = d.stats.map(s => `${s.k}:${s.v}`).join('|');
    if (sig !== lastInspectMetaSig) {
      lastInspectMetaSig = sig;
      const metaEl = $('icMeta');
      metaEl.innerHTML = '';
      for (const s of d.stats) {
        const row = document.createElement('div');
        row.className = 'ic-row';
        const kEl = document.createElement('span');
        kEl.textContent = s.k;
        const vEl = document.createElement('strong');
        vEl.textContent = s.v;
        row.appendChild(kEl);
        row.appendChild(vEl);
        metaEl.appendChild(row);
      }
    }
  }

  // ── 3. ACCESSIBLE UI WIRING (UNIFIED EXPLORE, MODIFIER-SAFE KEYS, SEMANTIC CONTROLS) ──
  const phaseGroup = $('phaseGroup');
  const stageGroup = $('stageGroup');
  const viewList = $('viewList');
  const structList = $('structList');

  function setSwitchUI(btnId, active) {
    const btn = $(btnId);
    if (!btn) return;
    btn.classList.toggle('on', !!active);
    btn.setAttribute('aria-checked', String(!!active));
  }

  PHASE_NAMES.forEach((name, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'd-btn';
    b.innerHTML = `<span class="lbl">${name}</span>`;
    b.title = PHASE_DATA[idx].subtitle;
    b.dataset.idx = idx;
    b.setAttribute('aria-pressed', String(idx === 1));
    b.addEventListener('click', () => {
      if (b.disabled) return;
      requestPhase(sim, idx, reducedMotion);
      markDirty(true);
      updateHUD();
    });
    phaseGroup.appendChild(b);
  });

  STAGE_NAMES.forEach((name, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'd-btn';
    b.innerHTML = `<span class="lbl">${name}</span>`;
    b.dataset.idx = idx;
    b.setAttribute('aria-pressed', String(idx === 2));
    b.addEventListener('click', () => {
      if (b.disabled) return;
      requestStage(sim, idx);
      markDirty(true);
      updateHUD();
    });
    stageGroup.appendChild(b);
  });

  // Unified Explore Drawer: 2 Overview Angles + 10 Distinct Structures (zero duplication!)
  [
    { id: 'overview', name: 'Full Structure' },
    { id: 'rear',     name: 'Far Hemisphere' }
  ].forEach(v => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dr-item';
    b.innerHTML = `<span class="lbl">${v.name}</span>`;
    b.dataset.id = v.id;
    if (v.id === 'overview') b.classList.add('active');
    b.addEventListener('click', () => selectView(v.id));
    viewList.appendChild(b);
  });

  [
    ['star', 0, 'Captive Star'],
    ['vessel', 0, 'Sovereign Vessel'],
    ['vessel', 10, 'Harmonic Vanes'],
    ['ringInner', 0, 'Inner Rings'],
    ['collector', 0, 'Collectors'],
    ['ringCarrier', 0, 'Carrier & Gates'],
    ['shuttle', 0, 'Relay Shuttles'],
    ['polarLoom', 0, 'Polar Looms'],
    ['vault', 0, 'Outer Vaults'],
    ['drone', 0, 'Stabilizer Drones']
  ].forEach(([sid, inst, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dr-item';
    b.dataset.sid = sid;
    b.dataset.inst = String(inst);
    b.innerHTML = `<span class="lbl">${label}</span>`;
    b.addEventListener('click', () => selectSystem(sid, inst, true));
    structList.appendChild(b);
  });

  $('btnView').addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = !viewDrawerOpen;
    viewDrawerOpen = willOpen;
    if (willOpen) openPanel = null;
    lastOverlayTrigger = willOpen ? $('btnView') : null;
    syncOverlayPanels();
  });

  $('btnMore').addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = openPanel !== 'options';
    viewDrawerOpen = false;
    openPanel = willOpen ? 'options' : null;
    lastOverlayTrigger = willOpen ? $('btnMore') : null;
    syncOverlayPanels();
  });

  $('btnAbout').addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = openPanel !== 'about';
    viewDrawerOpen = false;
    openPanel = willOpen ? 'about' : null;
    lastOverlayTrigger = willOpen ? $('btnAbout') : null;
    syncOverlayPanels();
  });

  $('aboutClose').addEventListener('click', () => closeOverlays(true));
  $('optClose').addEventListener('click', () => closeOverlays(true));

  function toggleFlowView() {
    sim.resonanceView = !sim.resonanceView;
    $('btnResonance').classList.toggle('is-on', sim.resonanceView);
    $('btnResonance').setAttribute('aria-pressed', String(sim.resonanceView));
    $('flowLegend').classList.toggle('show', sim.resonanceView);
    markDirty();
  }
  $('btnResonance').addEventListener('click', (e) => { e.stopPropagation(); toggleFlowView(); });

  $('btnSound').addEventListener('click', () => {
    const next = !audio.state.enabled;
    audio.setEnabled(next);
    $('btnSound').classList.toggle('is-on', next);
    $('btnSound').setAttribute('aria-pressed', String(next));
    $('icoSoundOff').style.display = next ? 'none' : 'block';
    $('icoSoundOn').style.display = next ? 'block' : 'none';
  });

  const volRange = $('volRange');
  const syncVolSlider = (val) => {
    const pct = Math.round(clamp(val, 0, 1) * 100);
    volRange.style.setProperty('--fill', `${pct}%`);
    volRange.setAttribute('aria-valuetext', `${pct}%`);
    if ($('volPct')) $('volPct').textContent = `${pct}%`;
  };
  syncVolSlider(parseFloat(volRange.value));
  volRange.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    syncVolSlider(v);
    audio.setVolume(v);
  });

  $('btnOverview').addEventListener('click', () => selectView('overview'));

  function togglePause() {
    sim.paused = !sim.paused;
    audio.setPaused(sim.paused);
    if (sim.paused) {
      cam.tYaw = cam.yaw;
      cam.tPitch = cam.pitch;
      cam.tDist = cam.dist;
      cam.tTgt = [...cam.tgt];
    }
    $('btnPause').classList.toggle('is-on-gold', sim.paused);
    $('btnPause').setAttribute('aria-pressed', String(sim.paused));
    $('btnPauseLabel').textContent = sim.paused ? 'Resume' : 'Pause';
    $('icoPause').style.display = sim.paused ? 'none' : 'block';
    $('icoPlay').style.display = sim.paused ? 'block' : 'none';
    markDirty();
  }
  $('btnPause').addEventListener('click', togglePause);

  $('btnAutoCycle').addEventListener('click', () => {
    sim.autoCycle = !sim.autoCycle;
    setSwitchUI('btnAutoCycle', sim.autoCycle);
  });
  $('btnOrbit').addEventListener('click', () => {
    sim.orbitSlow = !sim.orbitSlow;
    setSwitchUI('btnOrbit', sim.orbitSlow);
  });

  function syncReducedMotionUI() {
    sim.reducedMotion = reducedMotion;
    if (reducedMotion) sim.orbitSlow = false;
    document.body.classList.toggle('reduced-motion', reducedMotion);
    setSwitchUI('btnReducedMotion', reducedMotion);
    setSwitchUI('btnOrbit', sim.orbitSlow);
  }
  $('btnReducedMotion').addEventListener('click', () => {
    reducedMotion = !reducedMotion;
    syncReducedMotionUI();
    markDirty();
  });

  // Independent Quality Controls (Inline Segmented Controls & Switches)
  for (const b of $('segRes').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      quality.resMode = b.dataset.res;
      for (const o of $('segRes').querySelectorAll('button')) {
        const on = o === b;
        o.classList.toggle('on', on);
        o.setAttribute('aria-pressed', String(on));
      }
      resizeTargets(true);
      markDirty();
    });
  }
  for (const b of $('segShadow').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      quality.shadowMode = parseInt(b.dataset.shadow, 10);
      for (const o of $('segShadow').querySelectorAll('button')) {
        const on = o === b;
        o.classList.toggle('on', on);
        o.setAttribute('aria-pressed', String(on));
      }
      buildShadowTargets(gpu);
      markDirty(true);
    });
  }
  $('btnBloom').addEventListener('click', () => {
    quality.bloomOn = !quality.bloomOn;
    setSwitchUI('btnBloom', quality.bloomOn);
    markDirty();
  });
  $('btnEffects').addEventListener('click', () => {
    quality.effectsOn = !quality.effectsOn;
    setSwitchUI('btnEffects', quality.effectsOn);
    markDirty();
  });
  $('btnCosmos').addEventListener('click', () => {
    quality.cosmosDetail = quality.cosmosDetail ? 0 : 1;
    setSwitchUI('btnCosmos', !!quality.cosmosDetail);
    markDirty();
  });

  $('btnReplay').addEventListener('click', () => {
    closeOverlays(false);
    replayIntro(sim, reducedMotion);
    selectView('overview');
    updateHUD();
    markDirty(true);
  });
  $('skipIntro').addEventListener('click', () => { skipIntro(sim); updateHUD(); markDirty(); });
  $('icPrev').addEventListener('click', () => cycleInspect(-1));
  $('icNext').addEventListener('click', () => cycleInspect(1));
  $('icFocus').addEventListener('click', focusInspected);
  $('icClose').addEventListener('click', () => closeOverlays(true));

  let uiHidden = false;
  function setUIHidden(h) {
    uiHidden = !!h;
    document.body.classList.toggle('ui-hidden', uiHidden);
    if (uiHidden) closeOverlays(false);
  }
  $('btnHideUI').addEventListener('click', () => setUIHidden(true));
  $('restoreUI').addEventListener('click', () => setUIHidden(false));
  retryBtn.addEventListener('click', () => location.reload());

  // Modifier-safe accessible keyboard shortcuts (NEVER hijack Cmd/Ctrl/Alt browser shortcuts!)
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const el = (e.target && typeof e.target.closest === 'function') ? e.target : null;
    const tag = el ? el.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const onInteractive = !!(el && el.closest('button, [role="button"], .drawer, .side-card'));

    if (e.key === 'Escape') {
      if (uiHidden) { setUIHidden(false); return; }
      if (viewDrawerOpen || openPanel) { closeOverlays(true); return; }
      if (sim.resonanceView) toggleFlowView();
      return;
    }
    if (e.key === ' ' && onInteractive) return;
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') && onInteractive && el.closest('.drawer, .side-card')) return;

    if (e.key === 'h' || e.key === 'H') setUIHidden(!uiHidden);
    else if (e.key === 'r' || e.key === 'R') toggleFlowView();
    else if (e.key === ' ') { e.preventDefault(); togglePause(); }
    else if (e.key === '0') selectView('overview');
    else if (e.key === '[') cycleInspect(-1);
    else if (e.key === ']') cycleInspect(1);
    else if (e.key === 'ArrowLeft')  { cam.trackMode = null; cam.userControlling = true; cam.tYaw -= 0.14; markDirty(); }
    else if (e.key === 'ArrowRight') { cam.trackMode = null; cam.userControlling = true; cam.tYaw += 0.14; markDirty(); }
    else if (e.key === 'ArrowUp')    { cam.trackMode = null; cam.userControlling = true; cam.tPitch = clamp(cam.tPitch + 0.10, -1.35, 1.35); markDirty(); }
    else if (e.key === 'ArrowDown')  { cam.trackMode = null; cam.userControlling = true; cam.tPitch = clamp(cam.tPitch - 0.10, -1.35, 1.35); markDirty(); }
    else if (e.key === '+' || e.key === '=') { cam.tDist = clamp(cam.tDist * 0.88, 38, 960); markDirty(); }
    else if (e.key === '-')                  { cam.tDist = clamp(cam.tDist * 1.14, 38, 960); markDirty(); }
  });

  // Pointer & Multi-Touch Camera Controller
  const ptrs = new Map();
  let downPos = null, dragged = false, lastPinch = 0, lastCenter = null;

  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: e.button, shift: e.shiftKey });
    if (ptrs.size === 1) { downPos = { x: e.clientX, y: e.clientY }; dragged = false; }
    else {
      dragged = true;
      const arr = [...ptrs.values()];
      lastPinch = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
      lastCenter = { x: (arr[0].x + arr[1].x) * 0.5, y: (arr[0].y + arr[1].y) * 0.5 };
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const prev = ptrs.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    prev.x = e.clientX; prev.y = e.clientY;
    if (downPos && Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) dragged = true;

    if (ptrs.size === 1 && dragged) {
      cam.trackMode = null;
      cam.userControlling = true;
      if (prev.btn === 2 || prev.shift) {
        const panScale = cam.dist * 0.0014;
        cam.tTgt = V3.add(cam.tTgt, V3.add(V3.scale(cam.right, -dx * panScale), V3.scale(cam.up, dy * panScale)));
        const l = V3.len(cam.tTgt);
        if (l > 220) cam.tTgt = V3.scale(cam.tTgt, 220 / l);
      } else {
        cam.tYaw -= dx * 0.0056;
        cam.tPitch = clamp(cam.tPitch + dy * 0.0056, -1.42, 1.42);
      }
      markDirty();
    } else if (ptrs.size === 2) {
      cam.trackMode = null;
      cam.userControlling = true;
      const arr = [...ptrs.values()];
      const d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
      const ctr = { x: (arr[0].x + arr[1].x) * 0.5, y: (arr[0].y + arr[1].y) * 0.5 };
      if (lastPinch > 0 && d > 0) cam.tDist = clamp(cam.tDist * (lastPinch / d), 38, 960);
      if (lastCenter) {
        const panScale = cam.dist * 0.0015;
        cam.tTgt = V3.add(cam.tTgt, V3.add(V3.scale(cam.right, -(ctr.x - lastCenter.x) * panScale), V3.scale(cam.up, (ctr.y - lastCenter.y) * panScale)));
      }
      lastPinch = d; lastCenter = ctr;
      markDirty();
    }
  });

  function endPointer(e, isCancel) {
    const wasSingleClick = !isCancel && ptrs.size === 1 && !dragged && downPos;
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) { lastPinch = 0; lastCenter = null; }
    if (wasSingleClick) {
      const hit = pickSurfaceAt(e.clientX, e.clientY);
      if (hit) selectSystem(hit.id, hit.inst);
      else if (viewDrawerOpen || openPanel) closeOverlays(false);
    }
  }
  canvas.addEventListener('pointerup', (e) => endPointer(e, false));
  canvas.addEventListener('pointercancel', (e) => endPointer(e, true));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.tDist = clamp(cam.tDist * Math.exp(e.deltaY * 0.00095), 38, 960);
    markDirty();
  }, { passive: false });

  window.addEventListener('resize', () => { resizeTargets(); syncScrollCues(); markDirty(); });
  document.addEventListener('visibilitychange', () => {
    if (audio.onVisibilityChange) audio.onVisibilityChange(document.hidden);
    if (!document.hidden) { lastNow = performance.now(); markDirty(true); }
  });

  // In-Place WebGL Context-Loss & Recovery (Preserves sim, camera, selection, audio & UI — ZERO reload!)
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    recoveryNotice.classList.add('show');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      gpu = initGpuResources();
      resizeTargets(true);
      contextLost = false;
      shadowsDirty = true;
      needsRender = true;
      recoveryNotice.classList.remove('show');
    } catch (err) {
      showError('Failed to restore WebGL 2 context: ' + err.message);
    }
  });

  function collectDrawList() {
    const tr = sim.trans;
    const gm = gpu.meshes;
    const list = [];
    const hlInst = (id, i) => (sim.inspectedId === id && (sim.inspectedInst < 0 || sim.inspectedInst === i)) ? 1 : 0;

    list.push({ mesh: gm.star, m: tr.star, asm: sim.asm.star, seed: 0.1, heat: 0, cond: 0, hl: hlInst('star', 0), relic: 0, pickId: 1, inst: 0, castShadow: false });
    for (let i = 0; i < VESSEL_SPECS.length; i++) {
      list.push({ mesh: gm[VESSEL_SPECS[i].kind], m: tr.vessel[i], asm: sim.asm.vessel, seed: 1.1 + i * 0.17, heat: 0, cond: 0, hl: hlInst('vessel', i), relic: 0, pickId: 2, inst: i, castShadow: true });
    }
    const activeFrac = clamp(1.0 - sim.dormancyBlend, 0, 1);
    const ignFrac = sim.igniteBlend;
    const baseIgnPulse = ignFrac * (0.72 + 0.34 * sin(sim.time * 4.8));
    for (let k = 0; k < 6; k++) {
      const secWave = ignFrac * smoothstep(0.0, 1.0, cos((sim.ignitionSweep - k) * (PI / 3)) * 0.5 + 0.5) * 1.15;
      const rCond = activeFrac * (sim.coilEnergy + secWave);
      list.push({ mesh: gm.ringInnerSector, m: tr.ringInnerSectors[k], asm: sim.asm.ringInner, seed: 2.1 + k * 0.19, heat: activeFrac * sim.thermalLoad * 0.4, cond: rCond, hl: hlInst('ringInner', k), relic: 0, pickId: 3, inst: k, castShadow: true });
      list.push({ mesh: gm.ringCarrierSector, m: tr.ringCarrierSectors[k], asm: sim.asm.ringCarrier, seed: 3.1 + k * 0.19, heat: activeFrac * sim.thermalLoad * 0.5, cond: activeFrac * (sim.coilEnergy + secWave * 0.85), hl: hlInst('ringCarrier', k), relic: 0, pickId: 4, inst: k, castShadow: true });
    }
    for (let i = 0; i < 12; i++) {
      const loadFrac = sim.shuttles[i].load / SHUTTLE_MAX_LOAD;
      list.push({ mesh: gm.shuttle, m: tr.shuttles[i], asm: sim.asm.shuttle, seed: 4.1 + i * 0.13, heat: 0, cond: activeFrac * (loadFrac * 1.15 + sim.shuttles[i].transferGlow * 0.4 + baseIgnPulse * 0.38), hl: hlInst('shuttle', i) || hlInst('ringCarrier', 0), relic: 0, pickId: 5, inst: i, castShadow: true });
    }
    for (let i = 0; i < 6; i++) {
      const col = sim.collectors[i];
      const cHeat = activeFrac * (col.extractFlux * 0.50 + col.flareProtect * 0.95);
      const cCond = activeFrac * clamp(col.extractFlux * 0.90 + (col.buffer / COL_MAX_BUF) * 0.55 + col.ignitionPulse * 1.35, 0, 1.65);
      const cHl = hlInst('collector', i);
      list.push({ mesh: gm.colChassis, m: tr.colChassis[i], asm: sim.asm.collector, seed: 5.2 + i * 0.29, heat: cHeat, cond: cCond, hl: cHl, relic: 0, pickId: 6, inst: i, castShadow: true });
      for (let b = 0; b < 3; b++) {
        list.push({ mesh: gm.colBladeInner, m: tr.colBladesInner[i * 3 + b], asm: sim.asm.collector, seed: 5.2 + i * 0.29 + b * 0.04, heat: cHeat * 0.7, cond: cCond, hl: cHl, relic: 0, pickId: 6, inst: i, castShadow: true });
        list.push({ mesh: gm.colBladeOuter, m: tr.colBladesOuter[i * 3 + b], asm: sim.asm.collector, seed: 5.2 + i * 0.29 + (b + 3) * 0.04, heat: cHeat * 1.15, cond: activeFrac * col.extractFlux * 0.4, hl: cHl, relic: 0, pickId: 6, inst: i, castShadow: true });
      }
    }
    for (let p = 0; p < 2; p++) {
      list.push({ mesh: gm.polarLoom, m: tr.polarLooms[p], asm: sim.asm.polarLoom, seed: 6.4 + p * 0.5, heat: activeFrac * (sim.dischargeFlow * 0.95 + sim.dischargeAftermath * 0.70 + sim.stabilizeVent * 0.5), cond: activeFrac * (sim.dischargeFlow * 1.32 + sim.dischargeBuild * 0.90 + sim.coilEnergy * 0.35 + baseIgnPulse * 0.75), hl: hlInst('polarLoom', p), relic: 0, pickId: 7, inst: p, castShadow: true });
    }
    const vMeshes = [gm.vaultA, gm.vaultB, gm.vaultC];
    for (let i = 0; i < 3; i++) {
      const vaultCond = activeFrac * clamp(sim.reserve * 0.85 + (sim.vaultActivity ? sim.vaultActivity[i] : 0.3) * 0.65 + baseIgnPulse * 0.45, 0, 1.55);
      list.push({ mesh: vMeshes[i], m: tr.vaults[i], asm: sim.asm.vault, seed: 7.5 + i * 0.61, heat: activeFrac * sim.thermalLoad * 0.65, cond: vaultCond, hl: hlInst('vault', i), relic: 0, pickId: 8, inst: i, castShadow: true });
    }
    for (let d = 0; d < STABILIZER_DRONE_SPEC.count; d++) {
      const dr = sim.drones[d];
      list.push({ mesh: gm.stabilizerDrone, m: tr.drones[d], asm: sim.asm.vault, seed: 8.5 + d * 0.23, heat: activeFrac * dr.deploy * sim.thermalLoad * 0.55, cond: activeFrac * (0.25 + dr.pulse * 1.15 + baseIgnPulse * 0.40), hl: hlInst('drone', d), relic: 0, pickId: 11, inst: d, castShadow: true });
    }
    const cosLimit = quality.cosmosDetail ? COSMOS_SPECS.length : 4;
    for (let c = 0; c < cosLimit; c++) {
      const cs = COSMOS_SPECS[c];
      list.push({ mesh: gm[cs.key], m: tr.cosmos[c], asm: 1.0, seed: 9.1 + c * 0.1, heat: 0, cond: 0, hl: hlInst('cosmos', c), relic: 1, pickId: 10, inst: c, castShadow: false });
    }
    return list;
  }

  function invertUniformM4(m) {
    const s2 = m[0] * m[0] + m[1] * m[1] + m[2] * m[2];
    const invS2 = s2 > 1e-10 ? (1.0 / s2) : 1.0;
    const r00 = m[0] * invS2, r01 = m[1] * invS2, r02 = m[2] * invS2;
    const r10 = m[4] * invS2, r11 = m[5] * invS2, r12 = m[6] * invS2;
    const r20 = m[8] * invS2, r21 = m[9] * invS2, r22 = m[10] * invS2;
    const tx = m[12], ty = m[13], tz = m[14];
    return new Float32Array([
      r00, r10, r20, 0,
      r01, r11, r21, 0,
      r02, r12, r22, 0,
      -(r00 * tx + r01 * ty + r02 * tz),
      -(r10 * tx + r11 * ty + r12 * tz),
      -(r20 * tx + r21 * ty + r22 * tz),
      1
    ]);
  }

  /** Zero-Stall Exact Broad-Phase + Narrow-Phase Voxel-DDA Picker (< 0.5 ms, ZERO GPU readPixels flush!) */
  function pickSurfaceAt(clientX, clientY) {
    if (!gpu || contextLost) return null;
    const rect = canvas.getBoundingClientRect();
    const u = (clientX - rect.left) / max(1, rect.width);
    const v = 1.0 - (clientY - rect.top) / max(1, rect.height);
    const aspect = max(1, rect.width) / max(1, rect.height);
    const fov = (aspect < 1.0 ? 50 : 41) * DEG;
    const tanHalf = Math.tan(fov * 0.5);
    const ndcX = u * 2.0 - 1.0, ndcY = v * 2.0 - 1.0;
    const rayDir = V3.norm(V3.add(
      V3.add(cam.fwd, V3.scale(cam.right, ndcX * tanHalf * aspect)),
      V3.scale(cam.up, ndcY * tanHalf)
    ));
    const RAY_LEN = 7500.0;
    const aWorld = cam.eye;
    const bWorld = V3.add(aWorld, V3.scale(rayDir, RAY_LEN));
    const list = collectDrawList();

    const traceWithRadius = (beamRad) => {
      let bestT = 2.0, hit = null;
      for (const item of list) {
        if (item.asm <= 0.01) continue;
        const meta = occLib[item.mesh.key];
        if (!meta) continue;
        const m = item.m;
        const wc = M4.transformPoint(m, meta.localCenter);
        const scale = Math.hypot(m[0], m[1], m[2]) || 1.0;
        const wr = meta.boundRadius * scale;
        // Scale forgiveness gently with distance for slim struts & distant cosmos landmarks
        const distEst = max(1, V3.dist(aWorld, wc));
        const rEff = beamRad > 0 ? beamRad * clamp(distEst / 280.0, 0.45, 5.5) : 0;
        const sphT = segSphereHit(aWorld, bWorld, wc, wr + rEff, 0.0001, min(1.0, bestT));
        if (sphT < 0) continue;
        const inv = invertUniformM4(m);
        const localRad = rEff / scale;
        const t = testSegmentAgainstVoxelBody(aWorld, bWorld, inv, meta, localRad, 0.0001, min(1.0, bestT));
        if (t >= 0 && t < bestT) {
          bestT = t;
          hit = { id: PICK_IDS[item.pickId], inst: item.inst };
        }
      }
      return hit;
    };

    // Pass 1: exact voxel center ray; Pass 2: slim angular forgiveness cone for thin struts/distant landmarks
    return traceWithRadius(0.0) || traceWithRadius(1.4);
  }

  /** AUTHORITATIVE SINGLE-NETWORK ENERGY VFX & DIAGNOSTIC ENERGY FLOW (REBUILT CLEANLY — ZERO RECTANGLE JETS OR CURVED NOODLES!) */
  function buildEnergyEffects(env) {
    const ribbons = gpu.ribbons;
    const particles = gpu.particles;
    ribbons.clear();
    particles.clear();

    const tr = sim.trans;
    const cv = sim.convBlend;
    const rv = sim.resonanceBlend;
    const deco = quality.effectsOn;
    const showDiag = rv > 0.02;
    if (!deco && !showDiag) return;

    const starR = getStarPhysicalRadius(sim.starScale);
    const harvestCol = rv > 0.05 ? V3.lerp(env.harvestCol, [0.42, 0.90, 1.0], rv * 0.88) : env.harvestCol;
    const opticalCol = rv > 0.05 ? V3.lerp(env.opticalCol, [0.42, 0.90, 1.0], rv * 0.88) : env.opticalCol;
    const blockCol   = [1.0, 0.34, 0.22];
    const annealCol  = [1.0, 0.78, 0.24];

    // ── A. IGNITION WARM CALIBRATION GLOW (Clean port ember normally; full vectors strictly in Energy Flow!) ──
    if (sim.igniteBlend > 0.04 && !sim.convActive && sim.introDone) {
      for (let i = 0; i < 6; i++) {
        const ip = sim.collectors[i].ignitionPulse;
        if (ip < 0.04) continue;
        const isOcc = sim.collectors[i].linkState === 'occluded' && sim.collectors[i].hitPos;
        const m = tr.colMouth[i];
        if (showDiag) {
          const sFoot = V3.scale(V3.norm(tr.colPos[i]), starR + 0.2);
          const hitTarget = isOcc ? sim.collectors[i].hitPos : sFoot;
          const rc = isOcc ? blockCol : [1.0, 0.76, 0.26];
          ribbons.addLine(m, hitTarget, 1.05 * ip, 0.72 * ip, rc[0], rc[1], rc[2], ip * 1.15, 4, 8, cam.eye, false);
        } else if (deco && !isOcc) {
          particles.add(m[0], m[1], m[2], 2.8 * ip, 1.0, 0.78, 0.28, ip * 0.82);
        }
      }
    }

    // ── B. AUTHORITATIVE HARVEST PATHS (Zero distracting wire lasers in Normal View; bold vectors in Energy Flow (R)!) ──
    for (const lnk of sim.harvestLinks) {
      if (lnk.flux < 0.02) continue;
      const isOccluded = lnk.state === 'occluded';
      const isLensed = lnk.state === 'lensed';
      if (isOccluded) {
        if (!showDiag) continue;
        const bw = 0.92 + rv * 0.48;
        ribbons.addLine(lnk.from, lnk.to, bw, bw * 0.68, blockCol[0], blockCol[1], blockCol[2], clamp(lnk.flux * 0.85 + rv * 0.65, 0, 1.35), 4, 8, cam.eye, false);
        particles.add(lnk.to[0], lnk.to[1], lnk.to[2], 1.8 * rv, blockCol[0], blockCol[1], blockCol[2], 0.92 * rv);
      } else if (showDiag) {
        const w = (isLensed ? 1.32 : 1.04) + rv * 0.32;
        const col = isLensed ? [0.72, 0.96, 1.0] : harvestCol;
        const inten = clamp(lnk.flux * (0.98 + rv * 0.44), 0.30, 1.42);
        ribbons.addLine(lnk.from, lnk.to, w * 1.05, w * 0.72, col[0], col[1], col[2], inten, 4, 10, cam.eye, false);
        if (isLensed && lnk.lensPos) particles.add(lnk.lensPos[0], lnk.lensPos[1], lnk.lensPos[2], 1.7, 0.72, 0.97, 1.0, 0.85);
      } else if (deco) {
        const col = isLensed ? [0.72, 0.96, 1.0] : harvestCol;
        particles.add(lnk.to[0], lnk.to[1], lnk.to[2], (isLensed ? 2.4 : 1.8) * clamp(lnk.flux, 0.3, 1.2), col[0], col[1], col[2], clamp(lnk.flux * 0.56, 0.16, 0.64));
        if (isLensed && lnk.lensPos) {
          particles.add(lnk.lensPos[0], lnk.lensPos[1], lnk.lensPos[2], 2.0, 0.74, 0.98, 1.0, 0.72);
        }
      }
    }

    // ── C. DEPLOYED AUXILIARY STABILIZER DRONES ──
    if (!sim.convActive && sim.introDone && (deco || showDiag)) {
      for (let d = 0; d < STABILIZER_DRONE_SPEC.count; d++) {
        const dr = sim.drones[d];
        if (dr.deploy < 0.70 || sim.dormancyBlend > 0.82) continue;
        const dVis = smoothstep(0.70, 0.96, dr.deploy) * (1.0 - sim.dormancyBlend * 0.85);
        const from = tr.droneLens[d];
        const dir = V3.norm(tr.dronePos[d]);
        if (showDiag) {
          const to = V3.scale(dir, starR + 3.2);
          ribbons.addLine(from, to, 0.85, 1.15, 0.42, 0.92, 1.0, dVis * 0.92, 4, 8, cam.eye, false);
        } else if (deco) {
          const pulse = 0.8 + 0.2 * sin(sim.time * 4.2 + d * 1.1);
          const plumeTip = V3.sub(from, V3.scale(dir, 9.0));
          ribbons.addLine(from, plumeTip, 1.5, 0.25, 0.38, 0.82, 1.0, dVis * 0.62 * pulse, 2, 6, cam.eye, false);
          particles.add(from[0], from[1], from[2], 2.0 * dVis, 0.52, 0.90, 1.0, dVis * 0.82 * pulse);
        }
      }
    }

    // ── D. COLLECTOR -> SHUTTLE, MONORAIL TRACK & GATE -> ALL THREE OUTER VAULTS ──
    for (const sl of sim.shuttleLinks) {
      if (showDiag) {
        const w = 0.85 + rv * 0.36;
        ribbons.addLine(sl.from, sl.to, w, w * 0.85, opticalCol[0], opticalCol[1], opticalCol[2], sl.flux * (0.95 + rv * 0.40), 4, 6, cam.eye, false);
      } else if (deco) {
        particles.add(sl.to[0], sl.to[1], sl.to[2], 1.7 * sl.flux, opticalCol[0], opticalCol[1], opticalCol[2], sl.flux * 0.58);
      }
    }

    if (showDiag && !sim.convActive && sim.asm.shuttle > 0.8) {
      const shR = sim.radii.shuttleR;
      const railSegs = 60;
      const railPts = [];
      for (let s = 0; s <= railSegs; s++) {
        const a = (s / railSegs) * TAU;
        railPts.push(M4.transformPoint(tr.ringCarrierFrame, [cos(a) * shR, 0, -sin(a) * shR]));
      }
      ribbons.addPolyline(railPts, 1.15, 1.15, 0.34, 0.84, 1.0, rv * 0.62, 4, cam.eye, false);

      for (let i = 0; i < 12; i++) {
        const sh = sim.shuttles[i];
        const lf = sh.load / SHUTTLE_MAX_LOAD;
        if (lf < 0.03) continue;
        const angMod = ((sh.localAng % TAU) + TAU) % TAU;
        const gateStep = TAU / 6;
        const nextGateAng = Math.ceil(angMod / gateStep) * gateStep;
        const span = max(0.08, nextGateAng - angMod);
        const segs = max(4, Math.ceil(span * 14));
        const pts = [];
        for (let s = 0; s <= segs; s++) {
          const a = sh.localAng + span * (s / segs);
          pts.push(M4.transformPoint(tr.ringCarrierFrame, [cos(a) * shR, 0, -sin(a) * shR]));
        }
        ribbons.addPolyline(pts, 1.85, 1.85, 0.48, 0.96, 1.0, rv * clamp(lf * 1.45, 0.56, 1.45), 4, cam.eye, false);
      }
    }

    for (const vl of sim.vaultLinks) {
      if (showDiag) {
        const w = 0.92 + rv * 0.42;
        ribbons.addLine(vl.from, vl.to, w, w * 1.05, opticalCol[0], opticalCol[1], opticalCol[2], vl.flux * (0.98 + rv * 0.42), 4, 8, cam.eye, false);
      } else if (deco) {
        particles.add(vl.from[0], vl.from[1], vl.from[2], 1.8 * vl.flux, opticalCol[0], opticalCol[1], opticalCol[2], vl.flux * 0.54);
        particles.add(vl.to[0], vl.to[1], vl.to[2], 2.2 * vl.flux, opticalCol[0], opticalCol[1], opticalCol[2], vl.flux * 0.62);
      }
    }

    if (showDiag && sim.blockedRelays.length > 0) {
      for (const br of sim.blockedRelays) {
        if (!br.to) continue;
        ribbons.addLine(br.from, br.to, 1.08, 0.88, blockCol[0], blockCol[1], blockCol[2], rv * 0.96, 4, 6, cam.eye, false);
        particles.add(br.to[0], br.to[1], br.to[2], 1.6 * rv, blockCol[0], blockCol[1], blockCol[2], rv * 0.88);
      }
    }

    // ── E. SHOWSTOPPER QUASAR BIPOLAR DISCHARGE (REBUILT: Tapered Funnel -> Crystal Focal Hub -> Seamless Gaussian Jet + 120 Crisp Voxel Sparks!) ──
    for (const pf of sim.polarFeeds) {
      if (showDiag) {
        const col = pf.isVent ? [0.76, 0.88, 1.0] : harvestCol;
        const pMul = clamp(env.jetScale, 0.44, 1.15);
        const w = (0.88 + rv * 0.36) * pMul;
        ribbons.addLine(pf.from, pf.to, w, w * 1.05, col[0], col[1], col[2], pf.flux * (0.88 + rv * 0.38), 4, 8, cam.eye, false);
      } else if (deco && !pf.isVent) {
        particles.add(pf.to[0], pf.to[1], pf.to[2], 2.2 * pf.flux, harvestCol[0], harvestCol[1], harvestCol[2], pf.flux * 0.56);
      }
    }

    const activeDis = max(sim.dischargeFlow, sim.dischargeBuild * 0.68);
    // Spherical camera elevation (0 at equator, 1 dead overhead at North/South pole)
    const camElev = abs(cam.eye[1]) / max(1, V3.len(cam.eye));
    const poleSideFade = smoothstep(0.965, 0.66, camElev);
    const poleTopFade  = smoothstep(0.50, 0.86, camElev);

    if (activeDis > 0.04 && sim.asm.polarLoom > 0.8 && !sim.convActive && (deco || showDiag)) {
      const dPow = sim.dischargeFlow * env.jetScale;
      const bPow = sim.dischargeBuild * env.jetScale;
      const jetCol = env.jetCol;
      const coreScale = clamp(max(dPow, bPow * 0.62), 0.42, 1.32);

      for (const sgn of [1, -1]) {
        const pIdx      = sgn > 0 ? 0 : 1;
        const loomM     = tr.polarLooms[pIdx];
        const pHub      = M4.transformPoint(loomM, POLAR_LOOM_SPEC.focalHubLocalPos);
        const yStarPole = sgn * (starR - 0.5);
        const extractStr = max(dPow, bPow * 0.94);

        // Stage 1: Twist-free tapered hourglass plasma funnel from star pole INTO Polar Loom crystal hub!
        if (poleSideFade > 0.01) {
          ribbons.addAxialColumn([0, yStarPole, 0], pHub, 13.0 * coreScale, 3.8 * coreScale, jetCol[0], jetCol[1], jetCol[2], extractStr * 0.88 * poleSideFade, showDiag ? 4 : 1, 18, cam.eye);
          ribbons.addAxialColumn([0, yStarPole, 0], pHub, 3.6 * coreScale, 1.35 * coreScale, 1.0, 0.98, 0.94, extractStr * 1.32 * poleSideFade, 1, 16, cam.eye);
        }
        // Top/Bottom 3D Concentric Polar Aperture Vortex Iris (replaces flat ribbon cleanly when viewing down the pole!)
        if (poleTopFade > 0.01 && (deco || showDiag)) {
          const irisStr = extractStr * poleTopFade;
          const pulse = 0.86 + 0.14 * sin(sim.time * 5.4);
          ribbons.addHorizontalRing(pHub, 7.4 * coreScale, 4.2 * coreScale, jetCol[0], jetCol[1], jetCol[2], irisStr * 0.92 * pulse, 5, 40);
          ribbons.addHorizontalRing(pHub, 3.4 * coreScale, 2.4 * coreScale, 1.0, 0.99, 0.96, irisStr * 1.18 * pulse, 5, 32);
          ribbons.addHorizontalRing([0, pHub[1] + sgn * 8.0, 0], 11.5 * coreScale, 6.0 * coreScale, jetCol[0], jetCol[1], jetCol[2], irisStr * 0.44, 5, 40);
        }
        if (deco) {
          // Crisp luminous crystal focus flare anchored right inside the 4-spoke central crystal hub!
          const hubBoost = 1.0 + poleTopFade * 0.65;
          particles.add(pHub[0], pHub[1], pHub[2], 4.2 * coreScale * hubBoost, 1.0, 0.98, 0.95, clamp(extractStr, 0.3, 1.0) * 0.95);
          particles.add(pHub[0], pHub[1], pHub[2], 7.8 * coreScale * hubBoost, jetCol[0], jetCol[1], jetCol[2], clamp(extractStr, 0.25, 0.9) * 0.62);
          // Compact glowing vortex sparks drawn upward along the funnel into the focal hub
          for (let f = 0; f < 16; f++) {
            const fp = ((sim.time * (0.95 + (f % 3) * 0.18) + f / 16) % 1.0);
            const fa = f * 2.39996 + sim.time * 2.8 * sgn;
            const fr = lerp(starR * 0.24, 1.2, pow(fp, 0.72));
            const fy = lerp(yStarPole, pHub[1], fp);
            particles.add(cos(fa) * fr, fy, -sin(fa) * fr, lerp(1.5, 0.8, fp) * coreScale, jetCol[0], jetCol[1], jetCol[2], extractStr * sin(fp * PI) * 0.88);
          }
        }

        // Stage 2: Deep-Space Bipolar Quasar Outflow Jet (twist-free axial column extending past max zoom-out 960!)
        if (dPow > 0.04) {
          const jetLen = 2100.0 * (0.68 + 0.32 * clamp(dPow, 0, 1.15));
          const yFar   = pHub[1] + sgn * jetLen;
          if (poleSideFade > 0.01) {
            const sf = dPow * poleSideFade;
            // Layer 1: Richly saturated ionized synchrotron outer glow (fades smoothly past max zoom-out!)
            ribbons.addAxialColumn(pHub, [0, yFar, 0], 14.0 * coreScale, 118.0 * coreScale, jetCol[0], jetCol[1], jetCol[2], sf * 0.42, showDiag ? 4 : 3, 42, cam.eye);
            // Layer 2: Supersonic plasma mantle with crisp Mach-diamond shock compressions
            ribbons.addAxialColumn(pHub, [0, yFar, 0], 6.4 * coreScale, 42.0 * coreScale, jetCol[0], jetCol[1], jetCol[2], sf * 1.02, showDiag ? 4 : 3, 42, cam.eye);
            // Layer 3: Razor-hot collimated axial core
            ribbons.addAxialColumn(pHub, [0, yFar, 0], 1.9 * coreScale, 6.2 * coreScale, 1.0, 0.99, 0.96, sf * 1.40, 3, 38, cam.eye);
          }

          if (deco) {
            // 68 tiny crisp faceted voxel sparks per pole streaming helically up the outflow into deep space!
            for (let e = 0; e < 68; e++) {
              const spd = 0.46 + (e % 5) * 0.12;
              const ep = ((sim.time * spd + e * 0.0147) % 1.0);
              const ea = e * 2.39996 + sim.time * (1.8 + (e % 3) * 0.6) * sgn;
              const spread = (e % 7 === 0) ? 0.34 : (0.58 + (e % 4) * 0.30);
              const er = (1.6 + pow(ep, 0.88) * 26.0 * spread) * coreScale;
              const ey = pHub[1] + sgn * (3.0 + pow(ep, 1.32) * jetLen * 0.62);
              const esz = lerp(1.18, 0.45, ep) * coreScale;
              const hot = e % 3 === 0 ? 0.55 : 0.85;
              particles.add(cos(ea) * er, ey, -sin(ea) * er, esz, lerp(1.0, jetCol[0], ep * hot), lerp(0.98, jetCol[1], ep * hot), lerp(0.95, jetCol[2], ep * hot), dPow * Math.exp(-ep * 2.1) * 0.92);
            }
          }
        }
        // Stage 3: Soft Thermal Aftermath Wake
        if (sim.dischargeAftermath > 0.05 && dPow < 0.35 && deco && poleSideFade > 0.01) {
          const af = sim.dischargeAftermath * (1.0 - dPow * 2.2) * poleSideFade;
          if (af > 0.04) {
            const yWake = pHub[1] + sgn * 480.0;
            ribbons.addAxialColumn(pHub, [0, yWake, 0], 4.8, 28.0, jetCol[0], jetCol[1], jetCol[2], af * 0.40, 2, 20, cam.eye);
          }
        }
      }
    } else if (sim.stabilizeVent > 0.08 && sim.dormancyBlend < 0.5 && sim.asm.polarLoom > 0.8 && !sim.convActive && (deco || showDiag)) {
      const vPow = sim.stabilizeVent * (1.0 - sim.dormancyBlend) * clamp(env.jetScale, 0.38, 1.1);
      const vCol = env.opticalCol;
      for (const sgn of [1, -1]) {
        const loomM = tr.polarLooms[sgn > 0 ? 0 : 1];
        for (const aLocal of POLAR_LOOM_SPEC.buttressAngles) {
          const p0 = M4.transformPoint(loomM, [cos(aLocal) * 13.5, 12.5, -sin(aLocal) * 13.5]);
          if (showDiag) {
            const p1 = M4.transformPoint(loomM, [cos(aLocal) * 21.5, 30.0 + 16.0 * vPow, -sin(aLocal) * 21.5]);
            ribbons.addLine(p0, p1, 0.92 * vPow, 0.32 * vPow, vCol[0], vCol[1], vCol[2], vPow * 0.56, 4, 6, cam.eye, false);
          } else {
            particles.add(p0[0], p0[1], p0[2], 2.2 * vPow, vCol[0], vCol[1], vCol[2], vPow * 0.65);
          }
        }
      }
    }

    // ── F. INSTABILITY DIRECTIONAL RADIAL CME BLAST (Straight Radial Surge Cone + 45 Crisp Voxel Embers — ZERO Curved Noodles!) ──
    if (deco && sim.flarePower > 0.04) {
      const dir = sim.cmeDir || [1, 0, 0];
      const prog = clamp(sim.cmeProgress, 0, 1);
      const reach = lerp(18.0, 62.0, prog);
      const pStart = V3.scale(dir, starR - 0.5);
      const pEnd   = V3.scale(dir, starR + reach);
      const fp     = sim.flarePower;
      // Straight radial volcanic plasma blast cone + hot shock core (ZERO wavy curves!)
      ribbons.addLine(pStart, pEnd, 4.4 * fp, 16.0 * fp, 1.0, 0.24, 0.08, fp * 1.15, 0, 14, cam.eye, false);
      ribbons.addLine(pStart, pEnd, 1.6 * fp, 4.4 * fp, 1.0, 0.78, 0.42, fp * 1.25, 0, 12, cam.eye, false);

      // Build orthonormal tangent basis around straight radial CME vector for ballistic voxel-ember spray
      const refUp = abs(dir[1]) < 0.88 ? [0, 1, 0] : [1, 0, 0];
      const uAx = V3.norm(V3.cross(refUp, dir));
      const vAx = V3.cross(dir, uAx);
      for (let e = 0; e < 45; e++) {
        const h1 = ((e * 0.6180339) % 1.0);
        const h2 = ((e * 0.3819660 + 0.17) % 1.0);
        const eT = clamp(prog * (0.55 + h1 * 0.85), 0.02, 1.0);
        const distR = starR + 1.5 + eT * reach * 1.15;
        const coneAng = e * 2.39996 + prog * 1.2;
        const coneRad = (1.5 + eT * 13.5) * (0.25 + h2 * 0.75);
        const ex = dir[0] * distR + (uAx[0] * cos(coneAng) + vAx[0] * sin(coneAng)) * coneRad;
        const ey = dir[1] * distR + (uAx[1] * cos(coneAng) + vAx[1] * sin(coneAng)) * coneRad;
        const ez = dir[2] * distR + (uAx[2] * cos(coneAng) + vAx[2] * sin(coneAng)) * coneRad;
        const sz = lerp(2.1, 0.75, eT) * (0.7 + h1 * 0.5);
        particles.add(ex, ey, ez, sz, 1.0, lerp(0.82, 0.22, eT), lerp(0.45, 0.08, eT), fp * (1.0 - eT * 0.65) * 0.94);
      }
      if (sim.flareTarget) {
        particles.add(sim.flareTarget[0], sim.flareTarget[1], sim.flareTarget[2], 3.2 * fp, 1.0, 0.52, 0.22, fp * 0.86);
      }
    }

    // ── G. INWARD SOVEREIGN VESSEL ANNEALING ──
    for (const al of sim.annealLinks) {
      if (al.flux < 0.02) continue;
      if (showDiag) {
        const vis = clamp(al.flux * (1.05 + rv * 0.72), 0.38, 1.60);
        ribbons.addLine(al.from, al.to, 0.90 + rv * 0.36, 0.72 + rv * 0.28, annealCol[0], annealCol[1], annealCol[2], vis, 4, 8, cam.eye, false);
      } else if (deco) {
        particles.add(al.to[0], al.to[1], al.to[2], 2.0 * clamp(al.flux, 0.3, 1.2), annealCol[0], annealCol[1], annealCol[2], clamp(al.flux * 0.58, 0.16, 0.68));
      }
    }

    // ── H. CONVERGENCE LIVING AWAKENING (ZERO Shockwave Rings, ZERO Dead-End Polar Laser! Rising Golden Voxel Motes + Continuous Fading Polar Aura!) ──
    if (cv > 0.24 && (deco || showDiag)) {
      const cStr = smoothstep(0.24, 0.90, cv);
      const awk  = max(sim.convAwaken, cStr * 0.35);
      const breath = 0.84 + 0.16 * sin(sim.convBreath);
      const goldC = [1.0, 0.80, 0.30];
      const warmW = [1.0, 0.95, 0.76];

      // Subtle short internal golden binding veins inside the assembled Vessel chest (full vectors in Energy Flow)
      for (const cl of sim.convLinks) {
        if (showDiag) {
          ribbons.addLine(cl.from, cl.to, 0.95, 0.75, goldC[0], goldC[1], goldC[2], cStr * 0.90 * breath, 4, 6, cam.eye, false);
        } else if (deco) {
          particles.add(cl.to[0], cl.to[1], cl.to[2], 1.9 * cStr, goldC[0], goldC[1], goldC[2], cStr * 0.55 * breath);
        }
      }

      if (deco) {
        // Soft continuous golden axial resonance shaft extending cleanly past max zoom-out (twist-free!)
        for (const sgn of [1, -1]) {
          const pIdx  = sgn > 0 ? 0 : 1;
          const pHub  = M4.transformPoint(tr.polarLooms[pIdx], POLAR_LOOM_SPEC.focalHubLocalPos);
          const pStar = [0, sgn * (starR - 0.5), 0];
          const pFar  = [0, pHub[1] + sgn * 1550.0, 0];
          if (poleSideFade > 0.01) {
            ribbons.addAxialColumn(pStar, pFar, 12.0 * cStr, 86.0 * cStr, goldC[0], goldC[1], goldC[2], awk * 0.28 * breath * poleSideFade, 2, 34, cam.eye);
            ribbons.addAxialColumn(pStar, pFar, 2.8 * cStr, 20.0 * cStr, warmW[0], warmW[1], warmW[2], awk * 0.34 * breath * poleSideFade, 2, 28, cam.eye);
          }
          if (poleTopFade > 0.01) {
            ribbons.addHorizontalRing(pHub, 7.6 * cStr, 4.0 * cStr, goldC[0], goldC[1], goldC[2], awk * 0.62 * breath * poleTopFade, 5, 36);
            ribbons.addHorizontalRing(pHub, 3.6 * cStr, 2.2 * cStr, warmW[0], warmW[1], warmW[2], awk * 0.78 * breath * poleTopFade, 5, 30);
          }
          particles.add(pHub[0], pHub[1], pHub[2], 3.4 * awk * (1 + poleTopFade * 0.5), warmW[0], warmW[1], warmW[2], awk * 0.78 * breath);
        }

        // 96 slow-rising crystalline golden voxel motes ascending through the full-size golden star & 16-piece Vessel!
        for (let m = 0; m < 96; m++) {
          const sgn = m % 2 === 0 ? 1 : -1;
          const mp = ((sim.time * (0.11 + (m % 5) * 0.025) + m / 96) % 1.0);
          const ma = m * 2.39996 + sim.time * 0.22 * sgn;
          const baseR = starR + 3.0 + (m % 7) * 3.8;
          const mr = lerp(baseR, 14.0 + (m % 4) * 8.0, pow(mp, 0.72));
          const my = sgn * lerp(6.0, sim.polarY + 95.0, mp);
          const msz = lerp(1.55, 0.65, mp) * (0.75 + 0.35 * awk);
          const maAlpha = sin(mp * PI) * awk * 0.84;
          particles.add(cos(ma) * mr, my, -sin(ma) * mr, msz, 1.0, lerp(0.94, 0.76, mp), lerp(0.72, 0.28, mp), maAlpha);
        }
      }
    }
  }

  // ── 4. THROTTLED, MEANINGFUL ARIA-LIVE HUD UPDATES + CONVERGENCE APPROACHING GAUGE ──
  let lastStateText = '', lastReserveText = '', lastNoteText = '', lastCaLabel = '', lastCaPct = '', lastHudTime = -1;
  let lastStatusMode = '', lastConvUiLock = null, swapTimer = null;
  function updateHUD() {
    let activePhase = 0;
    for (let p = 1; p < 4; p++) if (sim.phaseWeights[p] > sim.phaseWeights[activePhase]) activePhase = p;
    const phaseName = PHASE_NAMES[activePhase];
    const reqName = PHASE_NAMES[sim.requestedPhase];
    const phaseText = (sim.phaseBlend < 0.96 && activePhase !== sim.requestedPhase)
      ? `${phaseName} → ${reqName}`
      : phaseName;
    const resPct = Math.round(clamp(sim.reserve, 0, 1) * 100);
    const phaseAccents = ['#f2a25c', '#6ecbff', '#ff6b57', '#9cb2cc'];
    const liveAccent = sim.convActive ? '#ebc57c' : phaseAccents[activePhase];
    document.documentElement.style.setProperty('--star-accent', liveAccent);
    document.documentElement.style.setProperty('--stage-accent', sim.stage === 3 ? '#6ecbff' : '#f4f7fc');

    let nextText = '';
    let nextReserve = `Reserve ${resPct}%`;
    const statusMode = sim.convActive ? 'conv' : (!sim.introDone ? 'intro' : 'live');
    if (sim.convActive) {
      const actText = sim.convAborting ? 'Releasing'
        : sim.convAct === 1 ? 'Stillness'
        : sim.convAct === 2 ? 'Vessel Assembly'
        : sim.convAct === 3 ? 'Awakening' : 'Uncoupling';
      nextText = `Convergence · ${actText}`;
      nextReserve = sim.convAct === 4 || sim.convAborting ? `Reserve ${resPct}%` : 'Core Lock';
    } else if (!sim.introDone) {
      const pctStep = min(100, Math.round((sim.introT / INTRO_DURATION) * 100));
      nextText = 'Orbital Assembly';
      nextReserve = `${pctStep}%`;
    } else if (sim.dischargeQueued) {
      nextText = `${phaseText} · Charging Discharge`;
    } else if (sim.stabilizeVent > 0.15) {
      nextText = `${phaseText} · ${STAGE_NAMES[sim.stage]} (Venting)`;
    } else {
      nextText = `${phaseText} · ${STAGE_NAMES[sim.stage]}`;
    }

    // Smooth gentle dissolve when crossing major status modes (Orbital Assembly -> Live -> Convergence)
    if (lastStatusMode && statusMode !== lastStatusMode && !reducedMotion) {
      const row = $('statusRow');
      if (row) {
        row.classList.remove('status-swap');
        void row.offsetWidth;
        row.classList.add('status-swap');
        if (swapTimer) clearTimeout(swapTimer);
        swapTimer = setTimeout(() => row.classList.remove('status-swap'), 420);
      }
    }
    lastStatusMode = statusMode;

    if (nextText !== lastStateText) {
      $('stateText').textContent = nextText;
      lastStateText = nextText;
    }
    if (nextReserve !== lastReserveText) {
      $('statusReserve').textContent = nextReserve;
      lastReserveText = nextReserve;
    }

    const noteEl = $('stateNote');
    if (sim.stageTransitionAlpha > 0.05 && sim.stageTransitionLabel) {
      if (sim.stageTransitionLabel !== lastNoteText) {
        noteEl.textContent = sim.stageTransitionLabel;
        lastNoteText = sim.stageTransitionLabel;
      }
      noteEl.style.opacity = String(clamp(sim.stageTransitionAlpha, 0, 1));
    } else {
      noteEl.style.opacity = '0';
      if (lastNoteText) { noteEl.textContent = ''; lastNoteText = ''; }
    }

    // Live Convergence Approaching Hairline Indicator (appears smoothly as vessel charge climbs past 55%)
    const caEl = $('convApproach');
    const chargePct = Math.round(clamp(sim.vesselCharge, 0, 1) * 100);
    const showCa = sim.convActive || (sim.introDone && sim.vesselCharge >= 0.55);
    caEl.classList.toggle('visible', showCa);
    caEl.classList.toggle('imminent', !sim.convActive && sim.vesselCharge >= 0.80);
    if (showCa) {
      const lbl = sim.convActive
        ? (sim.convAct === 4 || sim.convAborting ? 'Alignment releasing' : 'Reforging fallen star')
        : (sim.vesselCharge >= 0.80 ? 'Convergence approaching' : 'Alignment building');
      const pctNum = sim.convActive && sim.convAct < 4 && !sim.convAborting ? 100 : chargePct;
      const pctStr = `${pctNum}%`;
      if (lbl !== lastCaLabel) { $('caLabel').textContent = lbl; lastCaLabel = lbl; }
      if (pctStr !== lastCaPct) { $('caPct').textContent = pctStr; lastCaPct = pctStr; }
      $('caFill').style.width = `${pctNum}%`;
    }

    // Real Convergence Lock: disables clicks, hover, and keyboard focus cleanly during active Convergence
    const convUiLock = sim.convActive && (sim.convAct < 4 || sim.convBlend > 0.14);
    const lockChanged = convUiLock !== lastConvUiLock;
    if (lockChanged) {
      lastConvUiLock = convUiLock;
      document.body.classList.toggle('conv-locked', convUiLock);
    }

    for (const b of phaseGroup.querySelectorAll('button')) {
      const isAct = Number(b.dataset.idx) === sim.requestedPhase;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-pressed', String(isAct));
      if (lockChanged) {
        b.disabled = convUiLock;
        if (convUiLock) {
          b.setAttribute('aria-disabled', 'true');
          b.tabIndex = -1;
          if (document.activeElement === b) b.blur();
        } else {
          b.removeAttribute('aria-disabled');
          b.removeAttribute('tabindex');
        }
      }
    }
    for (const b of stageGroup.querySelectorAll('button')) {
      const idx = Number(b.dataset.idx);
      const isAct = idx === sim.stage;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-pressed', String(isAct));
      b.classList.toggle('queued', !convUiLock && sim.dischargeQueued && idx === 3);
      if (lockChanged) {
        b.disabled = convUiLock;
        if (convUiLock) {
          b.setAttribute('aria-disabled', 'true');
          b.tabIndex = -1;
          if (document.activeElement === b) b.blur();
        } else {
          b.removeAttribute('aria-disabled');
          b.removeAttribute('tabindex');
        }
      }
    }
    $('skipIntro').classList.toggle('show', !sim.introDone);
    if (sim.inspectedId && openPanel === 'inspect') updateInspectCard();
  }

  // ── 5. DECOUPLED WALL-CLOCK TELEMETRY + FIXED-STEP DETERMINISTIC SIM LOOP ──
  const FIXED_DT = 1 / 60;
  let simAccum = 0;
  let wallFpsAvg = 60;
  let lastQualAdj = 0;
  let lastNow = performance.now();
  const wallHistory = [];
  let drawCount = 0;

  const simHooks = {
    onAssemblyPulse: (pos, prog) => audio.onAssemblyPulse(cam.eye, pos, prog),
    onCollectorBloom: (pos, idx) => audio.onCollectorBloom(cam.eye, pos, idx),
    onShuttleDeliver: (pos, idx) => audio.onShuttleDeliver(cam.eye, pos, idx),
    onFlare: (pos) => audio.onFlare(cam.eye, pos),
    onAnomalyPulse: (s) => audio.onAnomalyPulse(cam.eye, s),
    onConvergenceStart: () => audio.onConvergenceStart(cam.eye),
    onDischargeStart: (s) => { if (audio.onDischargeStart) audio.onDischargeStart(cam.eye, s); }
  };

  function frame(now) {
    requestAnimationFrame(frame);
    if (contextLost || !gpu) return;

    // 1. TRUE UNCLAMPED WALL-CLOCK FRAME DELTA FOR REAL PERFORMANCE REPORTING
    const wallDt = max(0.0005, (now - lastNow) * 0.001);
    lastNow = now;
    if (!document.hidden) {
      const instFps = 1.0 / wallDt;
      wallFpsAvg = lerp(wallFpsAvg, clamp(instFps, 1, 300), 0.06);
      wallHistory.push(wallDt * 1000);
      if (wallHistory.length > 180) wallHistory.shift();
    }

    // 2. ADAPTIVE RESOLUTION GOVERNOR (STABLE HYSTERESIS, ZERO SIM IMPACT)
    if (quality.resMode === 'auto' && !sim.paused && !document.hidden && (now - lastQualAdj > 3200)) {
      if (wallFpsAvg < 38 && adaptiveScale > 0.72) {
        adaptiveScale = max(0.72, adaptiveScale - 0.10);
        resizeTargets(true);
        lastQualAdj = now;
      } else if (wallFpsAvg > 54 && adaptiveScale < 1.0) {
        adaptiveScale = min(1.0, adaptiveScale + 0.08);
        resizeTargets(true);
        lastQualAdj = now;
      }
    }

    // 3. FIXED-STEP DETERMINISTIC SIMULATION WITH BOUNDED CATCH-UP & BACKGROUND-TAB POLICY
    const camDt = min(wallDt, 0.05);
    if (!sim.paused) {
      // Explicit background-tab/stall cap: if returning after >0.5s stall, cap catch-up to 0.066s (4 fixed steps) so zero giant jump!
      const stepBudget = wallDt > 0.5 ? 0.066 : min(wallDt, 0.12);
      simAccum += stepBudget;
      let steps = 0;
      while (simAccum >= FIXED_DT && steps < 4) {
        stepSimulation(sim, FIXED_DT, simHooks);
        simAccum -= FIXED_DT;
        steps++;
      }
      if (steps > 0) {
        needsRender = true;
        shadowsDirty = true;
      }
    }

    // Smooth camera convergence check (allows pause-on-demand to go completely idle once camera settles!)
    const env = evalEnvironment(sim);
    if (!sim.paused) {
      if (cam.activeView === 'overview' && !cam.userControlling) {
        cam.tDist = damp(cam.tDist, sim.radii.overviewDist, 1.4, camDt);
      }
      if (cam.trackMode === 'collector') {
        const cp = sim.trans.colPos[0];
        const a = Math.atan2(-cp[2], cp[0]);
        cam.tTgt = [...cp];
        cam.tYaw = wrapTargetYawNear(a + 2.28, cam.yaw);
        cam.tPitch = 0.22;
      } else if (cam.trackMode === 'vane') {
        const vp = sim.trans.vesselPos[10];
        const a = Math.atan2(-vp[2], vp[0]);
        cam.tTgt = [...vp];
        cam.tYaw = wrapTargetYawNear(a + 0.58, cam.yaw);
        cam.tPitch = 0.20;
      } else if (cam.trackMode === 'pole') {
        cam.tTgt = [0, sim.polarY - 18, 0];
      } else if (cam.trackMode === 'star') {
        cam.tTgt = [0, 0, 0];
        cam.tDist = damp(cam.tDist, max(105, getStarPhysicalRadius(sim.starScale) * 3.8), 2.0, camDt);
        cam.tYaw = wrapTargetYawNear(sim.ringInner.prec - PI * 0.45, cam.yaw);
        cam.tPitch = 0.50;
      } else if (cam.trackMode === 'vessel') {
        cam.tTgt = [0, 2, 0];
        cam.tYaw = wrapTargetYawNear(HERO_AZ + (reducedMotion ? 0 : sin(sim.time * 0.06) * 0.10), cam.yaw);
        cam.tPitch = 0.16;
      } else if (cam.trackMode === 'vaultA') {
        const cPos = sim.trans.vaultCrucibles[1];
        const a = Math.atan2(-cPos[2], cPos[0]);
        cam.tTgt = V3.scale(cPos, 0.58);
        cam.tYaw = wrapTargetYawNear(a + 0.55, cam.yaw);
        cam.tPitch = 0.24;
      } else if (sim.convActive && !cam.userControlling && cam.activeView === 'overview' && !reducedMotion) {
        let dY = ((HERO_AZ - cam.tYaw + PI) % TAU + TAU) % TAU - PI;
        cam.tYaw += dY * (1 - Math.exp(-0.9 * camDt));
        cam.tPitch = damp(cam.tPitch, 0.17, 1.2, camDt);
      } else if (sim.orbitSlow && !cam.userControlling && !reducedMotion) {
        cam.tYaw += camDt * 0.016;
      }
    }

    const aspect = gpu.sceneW / max(1, gpu.sceneH);
    const portraitPad = (cam.activeView === 'overview' || cam.activeView === 'rear') && aspect < 0.78
      ? lerp(1.0, 1.56, clamp((0.78 - aspect) / 0.34, 0, 1))
      : 1.0;
    const goalDist = cam.tDist * portraitPad;
    // Unwrapped continuous yaw delta so fast desktop drags never cross +/-pi and reverse direction!
    const dYaw = cam.tYaw - cam.yaw;
    const camMoving = abs(dYaw) > 3e-4 || abs(cam.pitch - cam.tPitch) > 3e-4 || abs(cam.dist - goalDist) > 0.08 || V3.dist(cam.tgt, cam.tTgt) > 0.08;
    if (camMoving) {
      const kCam = reducedMotion ? 16.0 : (cam.userControlling ? 14.0 : 3.2);
      const stepT = 1 - Math.exp(-kCam * camDt);
      cam.yaw += dYaw * stepT;
      cam.pitch = damp(cam.pitch, cam.tPitch, kCam, camDt);
      cam.dist = damp(cam.dist, goalDist, kCam, camDt);
      cam.tgt = V3.lerp(cam.tgt, cam.tTgt, stepT);
      // Snap microscopic residuals cleanly so pause-on-demand hits exact 0 idle GPU draws!
      if (abs(dYaw) <= 3e-4) cam.yaw = cam.tYaw;
      if (abs(cam.pitch - cam.tPitch) <= 3e-4) cam.pitch = cam.tPitch;
      if (abs(cam.dist - goalDist) <= 0.08) cam.dist = goalDist;
      if (V3.dist(cam.tgt, cam.tTgt) <= 0.08) cam.tgt = [...cam.tTgt];
      needsRender = true;
    }

    // 4. PAUSE-ON-DEMAND SHORT-CIRCUIT (0 IDLE GPU DRAWS WHEN PAUSED & CLEAN!)
    if (!needsRender) return;
    needsRender = false;
    drawCount++;
    frameCounter++;
    resizeTargets();

    const cP = cos(cam.pitch), sP = sin(cam.pitch);
    cam.eye = [
      cam.tgt[0] + cos(cam.yaw) * cP * cam.dist,
      cam.tgt[1] + sP * cam.dist,
      cam.tgt[2] - sin(cam.yaw) * cP * cam.dist
    ];
    cam.fwd = V3.norm(V3.sub(cam.tgt, cam.eye));
    cam.right = V3.norm(V3.cross(cam.fwd, [0, 1, 0]));
    cam.up = V3.cross(cam.right, cam.fwd);

    const fov = (aspect < 1.0 ? 50 : 41) * DEG;
    const proj = M4.perspective(fov, aspect, 1.5, 8500);
    const view = M4.lookAt(cam.eye, cam.tgt, [0, 1, 0]);
    cam.vp = M4.mul(proj, view);

    audio.update(sim, env, cam.eye, cam.tgt);

    const drawList = collectDrawList();
    const keyDir = V3.norm([0.62, 0.54, 0.56]);
    const lightEye = V3.scale(keyDir, 380);
    const lightVP = M4.mul(M4.ortho(-260, 260, -260, 260, 20, 760), M4.lookAt(lightEye, [0, 0, 0], [0, 1, 0]));

    // ── PASS 1: CACHED SHADOW MAPS (SKIPPED WHEN OFF OR PAUSED WITH CLEAN CACHE!) ──
    const runShadowsNow = quality.shadowMode > 0 && shadowsDirty && (quality.shadowMode === 2 || (frameCounter & 1) === 0 || sim.paused);
    if (runShadowsNow) {
      shadowsDirty = false;
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.BLEND);

      // 1A. Central Star Omnidirectional Shadow Cubemap
      gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.starCubeFbo);
      gl.viewport(0, 0, gpu.starCubeRes, gpu.starCubeRes);
      gl.useProgram(gpu.progs.starShadow.prog);
      for (let f = 0; f < 6; f++) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, gpu.starCubeTex, 0);
        gl.clearColor(1, 1, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(gpu.progs.starShadow.u.uCubeVP, false, gpu.STAR_CUBE_VIEWS[f]);
        for (const item of drawList) {
          if (!item.castShadow || item.asm <= 0.01) continue;
          gl.bindVertexArray(item.mesh.vao);
          gl.uniformMatrix4fv(gpu.progs.starShadow.u.uModel, false, item.m);
          gl.uniform3fv(gpu.progs.starShadow.u.uOrigin, item.mesh.origin);
          gl.uniform1f(gpu.progs.starShadow.u.uVoxelSize, item.mesh.voxelSize);
          gl.uniform1f(gpu.progs.starShadow.u.uAsm, item.asm);
          gl.uniform1f(gpu.progs.starShadow.u.uAsmSeed, item.seed);
          gl.drawElements(gl.TRIANGLES, item.mesh.count, gl.UNSIGNED_INT, 0);
        }
      }

      // 1B. Directional Cosmic Key Shadow Map
      gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.shadowFbo);
      gl.viewport(0, 0, gpu.shadowRes, gpu.shadowRes);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(gpu.progs.shadow.prog);
      gl.uniformMatrix4fv(gpu.progs.shadow.u.uLightVP, false, lightVP);
      for (const item of drawList) {
        if (!item.castShadow || item.asm <= 0.01) continue;
        gl.bindVertexArray(item.mesh.vao);
        gl.uniformMatrix4fv(gpu.progs.shadow.u.uModel, false, item.m);
        gl.uniform3fv(gpu.progs.shadow.u.uOrigin, item.mesh.origin);
        gl.uniform1f(gpu.progs.shadow.u.uVoxelSize, item.mesh.voxelSize);
        gl.uniform1f(gpu.progs.shadow.u.uAsm, item.asm);
        gl.uniform1f(gpu.progs.shadow.u.uAsmSeed, item.seed);
        gl.drawElements(gl.TRIANGLES, item.mesh.count, gl.UNSIGNED_INT, 0);
      }
    }

    // ── PASS 2: HDR SCENE ──
    gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.sceneFbo);
    gl.viewport(0, 0, gpu.sceneW, gpu.sceneH);
    gl.clearColor(0.0026, 0.0042, 0.0086, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(gpu.progs.cosmos.prog);
    gl.bindVertexArray(gpu.emptyVao);
    const tanH = Math.tan(fov * 0.5);
    gl.uniform3fv(gpu.progs.cosmos.u.uCamRight, V3.scale(cam.right, tanH * aspect));
    gl.uniform3fv(gpu.progs.cosmos.u.uCamUp, V3.scale(cam.up, tanH));
    gl.uniform3fv(gpu.progs.cosmos.u.uCamFwd, cam.fwd);
    gl.uniform3fv(gpu.progs.cosmos.u.uEye, cam.eye);
    gl.uniform3fv(gpu.progs.cosmos.u.uCoronaCol, env.coronaCol);
    gl.uniform1f(gpu.progs.cosmos.u.uTime, sim.time);
    gl.uniform1f(gpu.progs.cosmos.u.uStarPow, env.starPow);
    gl.uniform1f(gpu.progs.cosmos.u.uResView, sim.resonanceBlend);
    gl.uniform1f(gpu.progs.cosmos.u.uCosmosDetail, quality.cosmosDetail);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    const pv = gpu.progs.voxel;
    gl.useProgram(pv.prog);
    gl.uniformMatrix4fv(pv.u.uVP, false, cam.vp);
    gl.uniformMatrix4fv(pv.u.uLightVP, false, lightVP);
    gl.uniform1f(pv.u.uShadowTexel, 1 / max(1, gpu.shadowRes));
    gl.uniform1f(pv.u.uShadowMode, quality.shadowMode);
    gl.uniform3fv(pv.u.uEye, cam.eye);
    gl.uniform3fv(pv.u.uKeyDir, keyDir);
    gl.uniform3fv(pv.u.uKeyCol, env.keyCol);
    gl.uniform3fv(pv.u.uSkyAmb, env.skyAmb);
    gl.uniform3fv(pv.u.uGndAmb, env.gndAmb);
    gl.uniform3fv(pv.u.uStarCol, env.starCol);
    gl.uniform3fv(pv.u.uCoronaCol, env.coronaCol);
    gl.uniform4fv(pv.u.uPhaseWeights, sim.phaseWeights);
    gl.uniform1f(pv.u.uTime, sim.time);
    gl.uniform1f(pv.u.uStarDrift, sim.starDrift);
    gl.uniform1f(pv.u.uPhaseTransPulse, sim.phaseTransitionPulse);
    gl.uniform1f(pv.u.uStarScale, sim.starScale);
    gl.uniform1f(pv.u.uStarPow, env.starPow);
    gl.uniform1f(pv.u.uPolarY, sim.polarY);
    gl.uniform1f(pv.u.uCoilPow, sim.coilEnergy);
    gl.uniform1f(pv.u.uThermal, sim.thermalLoad);
    gl.uniform1f(pv.u.uReserve, sim.reserve);
    gl.uniform1f(pv.u.uPolarGlow, max(sim.dischargeFlow, sim.stabilizeVent * 0.45) * (1 - sim.convBlend));
    gl.uniform1f(pv.u.uDischargeBuild, sim.dischargeBuild * (1 - sim.convBlend));
    gl.uniform1f(pv.u.uVesselCharge, sim.vesselCharge);
    gl.uniform1f(pv.u.uAnomalyPulse, sim.anomalyPulse);
    gl.uniform1f(pv.u.uConv, sim.convBlend);
    gl.uniform1f(pv.u.uConvBreath, sim.convBreath);
    gl.uniform1f(pv.u.uConvAwaken, sim.convAwaken);
    gl.uniform1f(pv.u.uInstab, env.instab);
    gl.uniform1f(pv.u.uResView, sim.resonanceBlend);
    gl.uniform1f(pv.u.uIgnite, sim.igniteBlend);
    gl.uniform1f(pv.u.uDormant, sim.dormancyBlend);
    gl.uniform1f(pv.u.uEffectsOn, quality.effectsOn ? 1.0 : 0.0);

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, gpu.palTex); gl.uniform1i(pv.u.uPalTex, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, gpu.shadowTex); gl.uniform1i(pv.u.uShadowMap, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_CUBE_MAP, gpu.starCubeTex); gl.uniform1i(pv.u.uStarShadowCube, 2);

    for (const item of drawList) {
      if (item.asm <= 0.01) continue;
      gl.bindVertexArray(item.mesh.vao);
      gl.uniformMatrix4fv(pv.u.uModel, false, item.m);
      gl.uniform3fv(pv.u.uOrigin, item.mesh.origin);
      gl.uniform1f(pv.u.uVoxelSize, item.mesh.voxelSize);
      gl.uniform1f(pv.u.uAsm, item.asm);
      gl.uniform1f(pv.u.uAsmSeed, item.seed);
      gl.uniform1f(pv.u.uBodyHeat, item.heat);
      gl.uniform1f(pv.u.uBodyConduit, item.cond);
      gl.uniform1f(pv.u.uBodyHighlight, item.hl);
      gl.uniform1f(pv.u.uBodyRelic, item.relic);
      gl.drawElements(gl.TRIANGLES, item.mesh.count, gl.UNSIGNED_INT, 0);
    }

    // ── PASS 2B: CORONA (DECORATIVE) + ENERGY / DIAGNOSTIC FLOW RIBBONS (WORKS EVEN WITH EFFECTS OFF!) ──
    if (quality.effectsOn || sim.resonanceBlend > 0.02) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);

      if (quality.effectsOn) {
        const pc = gpu.progs.corona;
        gl.useProgram(pc.prog);
        gl.bindVertexArray(gpu.coronaVao);
        gl.uniformMatrix4fv(pc.u.uVP, false, cam.vp);
        gl.uniform3fv(pc.u.uCamRight, cam.right);
        gl.uniform3fv(pc.u.uCamUp, cam.up);
        gl.uniform1f(pc.u.uRadius, 56.0 * sim.starScale);
        gl.uniform3fv(pc.u.uStarCol, env.starCol);
        gl.uniform3fv(pc.u.uCoronaCol, env.coronaCol);
        gl.uniform1f(pc.u.uTime, sim.time);
        gl.uniform1f(pc.u.uStarPow, env.starPow);
        gl.uniform1f(pc.u.uConv, sim.convBlend);
        gl.uniform1f(pc.u.uAnomalyPulse, sim.anomalyPulse);
        gl.uniform1f(pc.u.uResView, sim.resonanceBlend);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      buildEnergyEffects(env);

      if (gpu.ribbons.count > 0) {
        const pr = gpu.progs.ribbon;
        gl.useProgram(pr.prog);
        gl.bindVertexArray(gpu.ribbonVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gpu.ribbonVbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, gpu.ribbons.data.subarray(0, gpu.ribbons.count * 13));
        gl.uniformMatrix4fv(pr.u.uVP, false, cam.vp);
        gl.uniform1f(pr.u.uTime, sim.time);
        gl.drawArrays(gl.TRIANGLES, 0, gpu.ribbons.count);
      }

      if (gpu.particles.count > 0) {
        const pp = gpu.progs.part;
        gl.useProgram(pp.prog);
        gl.bindVertexArray(gpu.partVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gpu.pInstVbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, gpu.particles.data.subarray(0, gpu.particles.count * 8));
        gl.uniformMatrix4fv(pp.u.uVP, false, cam.vp);
        gl.uniform3fv(pp.u.uCamRight, cam.right);
        gl.uniform3fv(pp.u.uCamUp, cam.up);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, gpu.particles.count);
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }

    // ── PASS 3: DUAL-FILTER BLOOM (truly independent from Corona & plasma toggle!) ──
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(gpu.emptyVao);
    const useBloom = quality.bloomOn;
    if (useBloom) {
      let srcTex = gpu.sceneCol, srcW = gpu.sceneW, srcH = gpu.sceneH;
      const bd = gpu.progs.bloomDown;
      gl.useProgram(bd.prog);
      for (let i = 0; i < gpu.bloomMips.length; i++) {
        const m = gpu.bloomMips[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo);
        gl.viewport(0, 0, m.w, m.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.uniform1i(bd.u.uTex, 0);
        gl.uniform2f(bd.u.uPx, 1 / srcW, 1 / srcH);
        gl.uniform1f(bd.u.uFirst, i === 0 ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        srcTex = m.tex; srcW = m.w; srcH = m.h;
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      const bu = gpu.progs.bloomUp;
      gl.useProgram(bu.prog);
      for (let i = gpu.bloomMips.length - 1; i > 0; i--) {
        const src = gpu.bloomMips[i], dst = gpu.bloomMips[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(bu.u.uTex, 0);
        gl.uniform2f(bu.u.uPx, 1 / src.w, 1 / src.h);
        gl.uniform1f(bu.u.uGain, 0.72);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);
    }

    // ── PASS 4: AgX FILMIC TONE MAPPING ──
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gpu.sceneW, gpu.sceneH);
    const pt = gpu.progs.post;
    gl.useProgram(pt.prog);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, gpu.sceneCol); gl.uniform1i(pt.u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, gpu.bloomMips[0].tex); gl.uniform1i(pt.u.uBloom, 1);
    gl.uniform1f(pt.u.uExposure, env.exposure);
    gl.uniform1f(pt.u.uBloomAmt, useBloom ? env.bloom : 0.0);
    gl.uniform1f(pt.u.uTime, sim.time);
    gl.uniform2f(pt.u.uRes, gpu.sceneW, gpu.sceneH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const hudInterval = sim.introDone ? 160 : 55;
    if (now - lastHudTime > hudInterval) {
      updateHUD();
      lastHudTime = now;
    }
  }

  // Telemetry & Opt-In Isolated Debug Harness (?debug=1 only — ZERO public global leak!)
  const initList = collectDrawList();
  let forgeCells = 0, cosmosCells = 0, sceneTris = 0;
  for (const it of initList) {
    if (it.relic) cosmosCells += it.mesh.voxels;
    else forgeCells += it.mesh.voxels;
    sceneTris += it.mesh.tris;
  }

  const isDebugMode = typeof location !== 'undefined' && /(?:^|[?&])debug=1(?:&|$)/.test(location.search);
  if (isDebugMode) {
    window.__forgeDebug = {
      sim, cam, audio, quality,
      getDrawCount: () => drawCount,
      telemetry: {
        voxelRes: VOXEL_RES,
        voxelSize: VOXEL_SIZE,
        buildMs: Number(buildMs.toFixed(1)),
        templateVoxels,
        templateTris,
        forgeInstancedVoxels: forgeCells,
        cosmosInstancedVoxels: cosmosCells,
        totalInstancedVoxels: forgeCells + cosmosCells,
        totalRenderedTris: sceneTris,
        colorFormat: gpu.colorFormatLabel
      },
      getWallStats: () => ({ avgFps: +wallFpsAvg.toFixed(1), samples: wallHistory.length }),
      getTotalStoredEnergy: () => getTotalStoredEnergy(sim),
      getConservationError: () => getConservationError(sim),
      selectView, selectSystem, setUIHidden, toggleFlowView, togglePause, markDirty,
      requestPhase: (idx, instant = false) => { requestPhase(sim, idx, instant); markDirty(true); updateHUD(); },
      requestStage: (idx) => { requestStage(sim, idx); markDirty(true); updateHUD(); },
      setEffects: (on) => {
        quality.effectsOn = !!on;
        setSwitchUI('btnEffects', quality.effectsOn);
        markDirty();
      },
      setQuality: (q) => {
        Object.assign(quality, q);
        buildShadowTargets(gpu);
        resizeTargets(true);
        markDirty(true);
      },
      triggerConvergence: () => {
        injectDebugConvergence(sim);
        markDirty(true);
        updateHUD();
      },
      injectDebugReserve: (val) => {
        injectDebugReserve(sim, val);
        markDirty(true);
        updateHUD();
      },
      updateHUD
    };
  }

  setSwitchUI('btnAutoCycle', sim.autoCycle);
  setSwitchUI('btnBloom', quality.bloomOn);
  setSwitchUI('btnEffects', quality.effectsOn);
  setSwitchUI('btnCosmos', !!quality.cosmosDetail);
  syncReducedMotionUI();
  updateHUD();

  loaderBar.style.width = '100%';
  loader.classList.add('hide');
  // Start opening assembly cleanly AFTER loader overlay clears!
  lastNow = performance.now();
  requestAnimationFrame(frame);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
