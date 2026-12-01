/* ═══════════════════════════════════════════════════════════════════════════
   src/geometry.js — Sculpted Multi-Scale Voxel Architecture & 3D Cosmos
   - Decoupled from voxel resolution via physical world-unit builders using
     src/specs.js (strictly bounded VOXEL_RES <= 1.125x, uniform across main
     megastructure).
   - Redesigned across EVERY component family (front, sides, reverse, underside):
     * Sculpted 3D open-frame Harmonic Field Vanes (replaces flat tablets)
     * Articulated 6-sector splitting Inner & Carrier Rings with dog-clutches
     * Coordinated 120 deg Outer Vault Triad + deployable Thermal-Shunt Arms
     * Museum-grade horological Collectors, 3-layer Meridian Staves, Polar Looms
     * 8 distinct 3D deep-space cosmos landmarks across varied astronomical types
   - Emits compact 1-bit occupancy bitsets alongside GPU meshes for exact
     narrow-phase voxel-DDA occlusion testing in src/occlusion.js!
   ═══════════════════════════════════════════════════════════════════════════ */

import {
  sin, cos, abs, min, max, floor, round, ceil, sqrt, pow, exp, hypot, atan2, PI, TAU, DEG,
  clamp, lerp, smoothstep, hash3, valueNoise3, fbm3
} from './math.js';
import {
  VOXEL_RES, MAX_ALLOWED_VOXEL_RES,
  STAR_SPEC, INNER_RING_SPEC, CARRIER_RING_SPEC, COLLECTOR_SPEC, OUTER_VAULT_SPEC
} from './specs.js';
import {
  MAT, basAt, ironAt, elecAt, platAt, verdAt, alabAt, crysAt, relAt, dustAt
} from './palette.js';

const FACE_N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const FACE_U = [[0, 1, 0], [0, 0, 1], [0, 0, 1], [1, 0, 0], [1, 0, 0], [0, 1, 0]];
const FACE_V = [[0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]];

export function createVoxelGrid(sx, sy, sz, ox = sx >> 1, oy = sy >> 1, oz = sz >> 1, voxelSize = 1.0) {
  if (sx > 512 || sy > 256 || sz > 512) throw new Error(`Grid exceeds bit-pack bounds: ${sx}x${sy}x${sz}`);
  const data = new Uint8Array(sx * sy * sz);
  const inBounds = (x, y, z) => x >= 0 && x < sx && y >= 0 && y < sy && z >= 0 && z < sz;
  const idx = (x, y, z) => x + sx * (z + sz * y);
  const setGrid = (gx, gy, gz, m) => {
    if (inBounds(gx, gy, gz)) data[idx(gx, gy, gz)] = m;
  };
  const set = (x, y, z, m) => {
    const gx = round(x + ox), gy = round(y + oy), gz = round(z + oz);
    if (inBounds(gx, gy, gz)) data[idx(gx, gy, gz)] = m;
  };
  const invVS = 1.0 / voxelSize;
  // Physical world-unit coordinate writer (automatically scales cleanly with res = 1.0 or 1.125!)
  const setP = (px, py, pz, m) => {
    const gx = round(px * invVS + ox), gy = round(py * invVS + oy), gz = round(pz * invVS + oz);
    if (inBounds(gx, gy, gz)) data[idx(gx, gy, gz)] = m;
  };
  return { sx, sy, sz, ox, oy, oz, voxelSize, invVS, data, inBounds, idx, setGrid, set, setP };
}

function createPhysGrid(physSx, physSy, physSz, physOx, physOy, physOz, res) {
  if (res > MAX_ALLOWED_VOXEL_RES + 1e-9 || res <= 0) {
    throw new Error(`Invalid voxel resolution ${res} > ${MAX_ALLOWED_VOXEL_RES}`);
  }
  const sx = ceil(physSx * res) + 2;
  const sy = ceil(physSy * res) + 2;
  const sz = ceil(physSz * res) + 2;
  const ox = round(physOx * res) + 1;
  const oy = round(physOy * res) + 1;
  const oz = round(physOz * res) + 1;
  return createVoxelGrid(sx, sy, sz, ox, oy, oz, 1.0 / res);
}

/** Sweeps a continuous physical-radius strut at grid resolution `1 / g.voxelSize` */
function drawStrutP(g, x0, y0, z0, x1, y1, z1, physRadius, matFn) {
  const s = g.invVS;
  const gx0 = x0 * s, gy0 = y0 * s, gz0 = z0 * s;
  const gx1 = x1 * s, gy1 = y1 * s, gz1 = z1 * s;
  const rG = max(0.55, physRadius * s);
  const dx = gx1 - gx0, dy = gy1 - gy0, dz = gz1 - gz0;
  const steps = max(1, ceil(hypot(dx, dy, dz) * 1.55));
  const rLim = ceil(rG);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = gx0 + dx * t, cy = gy0 + dy * t, cz = gz0 + dz * t;
    for (let oy = -rLim; oy <= rLim; oy++) {
      for (let oz = -rLim; oz <= rLim; oz++) {
        for (let ox = -rLim; ox <= rLim; ox++) {
          if (hypot(ox, oy, oz) > rG + 0.16) continue;
          const X = round(cx + ox), Y = round(cy + oy), Z = round(cz + oz);
          g.set(X, Y, Z, matFn(X * g.voxelSize, Y * g.voxelSize, Z * g.voxelSize, t));
        }
      }
    }
  }
}

export function buildVoxelMesh(grid, asmCluster = 0, keepOccBitset = true) {
  const { sx, sy, sz, ox, oy, oz, voxelSize, data, inBounds, idx } = grid;
  const solid = (x, y, z) => inBounds(x, y, z) && data[idx(x, y, z)] !== 0;
  const cornerAO = (s1, s2, c) => (s1 && s2 ? 0 : 3 - (s1 + s2 + c));
  const shift = asmCluster === 4 ? 2 : 0;

  const verts = [], indices = [], hull = [];
  let vCount = 0, voxels = 0;
  let minX = 1e9, minY = 1e9, minZ = 1e9, maxX = -1e9, maxY = -1e9, maxZ = -1e9, maxR = 0, minR = 1e9;
  const bitset = keepOccBitset ? new Uint8Array((sx * sy * sz + 7) >> 3) : null;

  for (let y = 0; y < sy; y++) {
    const cy = shift ? (y >> shift) : 0;
    for (let z = 0; z < sz; z++) {
      const cz = shift ? (z >> shift) : 0;
      for (let x = 0; x < sx; x++) {
        const cellIdx = idx(x, y, z);
        const id = data[cellIdx];
        if (!id) continue;
        voxels++;
        if (bitset) bitset[cellIdx >> 3] |= (1 << (cellIdx & 7));

        const px = (x - ox) * voxelSize;
        const py = (y - oy) * voxelSize;
        const pz = (z - oz) * voxelSize;
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (py < minY) minY = py; if (py > maxY) maxY = py;
        if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
        const pcx = px + 0.5 * voxelSize, pcy = py + 0.5 * voxelSize, pcz = pz + 0.5 * voxelSize;
        const r = hypot(pcx, pcy, pcz);
        if (r > maxR) maxR = r;
        if (r < minR) minR = r;

        const cx = shift ? (x >> shift) : 0;
        let exposedExternal = false;

        for (let d = 0; d < 6; d++) {
          const [nx, ny, nz] = FACE_N[d];
          const bx = x + nx, by = y + ny, bz = z + nz;
          const nbSolid = solid(bx, by, bz);
          if (!nbSolid) exposedExternal = true;
          // Emit internal faces along 4x4x4 flying-module boundaries so opening assembly clusters are 100% solid watertight blocks!
          const sameCluster = !shift || ((bx >> shift) === cx && (by >> shift) === cy && (bz >> shift) === cz);
          if (nbSolid && sameCluster) continue;

          const [ux, uy, uz] = FACE_U[d];
          const [vx, vy, vz] = FACE_V[d];
          const a0 = nbSolid ? 2 : cornerAO(solid(bx - ux, by - uy, bz - uz), solid(bx - vx, by - vy, bz - vz), solid(bx - ux - vx, by - uy - vy, bz - uz - vz));
          const a1 = nbSolid ? 2 : cornerAO(solid(bx + ux, by + uy, bz + uz), solid(bx - vx, by - vy, bz - vz), solid(bx + ux - vx, by + uy - vy, bz + uz - vz));
          const a2 = nbSolid ? 2 : cornerAO(solid(bx + ux, by + uy, bz + uz), solid(bx + vx, by + vy, bz + vz), solid(bx + ux + vx, by + uy + vy, bz + uz + vz));
          const a3 = nbSolid ? 2 : cornerAO(solid(bx - ux, by - uy, bz - uz), solid(bx + vx, by + vy, bz + vz), solid(bx - ux + vx, by - uy + vy, bz - uz + vz));

          const base = x | (z << 9) | (y << 18) | (d << 26);
          const pack = id | (a0 << 8) | (a1 << 10) | (a2 << 12) | (a3 << 14);
          const v0 = vCount;
          verts.push(base, pack, base | (1 << 29), pack, base | (2 << 29), pack, base | (3 << 29), pack);
          vCount += 4;
          if (a0 + a2 > a1 + a3) indices.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
          else indices.push(v0 + 1, v0 + 2, v0 + 3, v0 + 1, v0 + 3, v0);
        }
        if (exposedExternal) {
          hull.push(pcx, pcy, pcz);
        }
      }
    }
  }
  const halfDiag = 0.8660254 * voxelSize;
  return {
    data: new Uint32Array(verts),
    idx: new Uint32Array(indices),
    origin: [ox, oy, oz],
    voxelSize,
    tris: indices.length / 3,
    verts: vCount,
    voxels,
    surfaceVoxels: hull.length / 3,
    bounds: {
      min: [minX, minY, minZ],
      max: [maxX + voxelSize, maxY + voxelSize, maxZ + voxelSize],
      minR: max(0, minR - halfDiag),
      maxR: maxR + halfDiag
    },
    hull: new Float32Array(hull),
    occGrid: bitset ? { sx, sy, sz, ox, oy, oz, voxelSize, invVS: 1.0 / voxelSize, bitset } : null
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   SHELL 0: INCANDESCENT CAPTIVE STAR (Physical R ≈ 33.4, Sculpted DKIST Relief)
   ═══════════════════════════════════════════════════════════════════════════ */
export function buildStarMesh(res = VOXEL_RES) {
  const g = createPhysGrid(74, 74, 74, 37, 37, 37, res);
  const lim = ceil(35.2 * res);
  const vs = g.voxelSize;
  for (let gy = -lim; gy <= lim; gy++) {
    const y = gy * vs;
    for (let gz = -lim; gz <= lim; gz++) {
      const z = gz * vs;
      for (let gx = -lim; gx <= lim; gx++) {
        const x = gx * vs;
        const r2 = x * x + y * y + z * z;
        if (r2 > 1235 || r2 < 860) continue;
        const r = sqrt(r2), nx = x / r, ny = y / r, nz = z / r;

        const poleMask = smoothstep(0.74, 0.98, abs(ny));
        const sw = poleMask * 0.95;
        const cs = cos(sw), sn = sin(sw * (ny >= 0 ? 1 : -1));
        const px = nx * cs - nz * sn, pz = nx * sn + nz * cs;

        const qx = px * 4.2 + 14.2, qy = ny * 4.2 + 8.6, qz = pz * 4.2 + 21.4;
        const wx = (fbm3(qx, qy, qz, 2) - 0.5) * 1.7;
        const wy = (fbm3(qx + 15.1, qy + 7.4, qz - 9.3, 2) - 0.5) * 1.7;
        const wz = (fbm3(qx - 6.8, qy + 19.2, qz + 4.9, 2) - 0.5) * 1.7;

        const nCell = fbm3(px * 4.8 + wx + 29, ny * 4.8 + wy + 13, pz * 4.8 + wz + 37, 3);
        const lane = pow(1.0 - abs(nCell * 2.0 - 1.0), 3.6);
        const fine = valueNoise3(nx * 11.5 + 40, ny * 11.5 + 40, nz * 11.5 + 40);
        const mbp = smoothstep(0.75, 0.94, fine) * lane;

        const surfR = 32.95 + (1.0 - lane) * 1.15 - lane * 0.55 + (fine - 0.5) * 0.24;
        if (r > surfR || r < surfR - 2.35) continue;

        const heat = clamp((1.0 - lane * 0.78) * 0.68 + fine * 0.24 + mbp * 0.58 + poleMask * 0.08, 0, 1);
        g.set(gx, gy, gz, MAT.starRamp[clamp(floor(heat * 6.95), 0, 6)]);
      }
    }
  }
  return buildVoxelMesh(g, 0, true);
}

/* ═══════════════════════════════════════════════════════════════════════════
   SHELL 1: 14-PIECE SOVEREIGN VESSEL (Alabaster, Champagne-Bronze, Obsidian & Gold)
   ═══════════════════════════════════════════════════════════════════════════ */

/** 1A. Sculpted 3-Layer Meridian Arc-Stave (Instanced 6x) — refined front carapace,
    obsidian structural core, pierced calibration apertures & dorsal platinum/bronze spine! */
export function buildVesselRibMesh(res = VOXEL_RES) {
  const g = createPhysGrid(20, 54, 18, 13, 27, 9, res);
  const vs = g.voxelSize;
  const R = 46.0;
  const yLim = round(21.0 * res);

  for (let gy = -yLim; gy <= yLim; gy++) {
    const y = gy * vs;
    const u = y / 21.0;
    const au = abs(u);
    const merR = sqrt(max(1, R * R - y * y));
    const archX = merR - R; // Exact spherical meridian curve
    // Graceful equatorial swell + sculpted shoulder knuckles + tapering spire tips
    const shoulder = exp(-pow((au - 0.56) * 5.0, 2)) * 1.30;
    const waist = exp(-pow(au * 2.6, 2)) * 0.90;
    const wZ = lerp(5.6, 1.4, pow(au, 1.26)) + shoulder + waist;
    const zLim = ceil(wZ * res);

    for (let gz = -zLim; gz <= zLim; gz++) {
      const z = gz * vs;
      const nz = abs(z) / max(0.5, wZ);
      if (nz > 1.0) continue;

      // Pierced astronomical calibration slots framed by bronze bezels
      const slotA = (abs(y) >= 4.0 && abs(y) <= 8.5) && (abs(z) >= 2.3 && abs(z) <= 3.4) && wZ >= 5.0;
      const slotB = (abs(y) >= 12.8 && abs(y) <= 17.0) && (abs(z) >= 1.5 && abs(z) <= 2.4) && wZ >= 3.8;
      if (slotA || slotB) continue;

      const cupX = -(z * z) / (2.0 * merR);
      const X0 = archX + cupX;
      const isSpine = abs(z) <= 0.85;
      const isCollar = (abs(y) <= 0.7 || abs(abs(y) - 10.8) <= 0.65 || abs(abs(y) - 19.2) <= 0.65) && abs(z) <= wZ * 0.86;
      const isRim = nz > 0.78 || abs(y) >= 22.4;
      const thickSteps = (nz < 0.48 && abs(y) < 21.5) ? 2 : 1;

      // Layer 0 (inner star-facing alabaster & inlaid gold waveguide) + Layer 1 (structural obsidian/bronze backing)
      for (let t = 0; t <= thickSteps; t++) {
        const px = X0 - t * vs;
        let mat;
        if (isSpine && (t === thickSteps || abs(y) <= 12.5)) mat = MAT.vesselVein[t === thickSteps ? 2 : 1];
        else if (isCollar && t <= 1) mat = (t === 0 ? MAT.electrum[4] : MAT.vesselVein[2]);
        else if (isRim && t === 0) mat = MAT.electrum[3];
        else if (t === 0 && nz > 0.56 && abs(y) < 20.5) mat = basAt(round(px), round(y), round(z)); // Sculpted obsidian structural inlay
        else mat = alabAt(round(px), round(y), round(z));
        g.setP(px, y, z, mat);
      }

      // Reverse/outer sculptural dorsal keel & platinum docking nodes (+X side)
      if (abs(z) <= 1.2 && abs(y) <= 21.0) {
        const isDorsalNode = (abs(y) < 1.2) || (abs(abs(y) - 10.8) < 1.0) || (abs(abs(y) - 18.0) < 0.9);
        const dorsalMat = (abs(z) <= 0.5 && isDorsalNode) ? MAT.vesselVein[2]
                        : (isDorsalNode ? MAT.platinum[4]
                        : (abs(z) <= 0.5 ? MAT.electrum[3] : basAt(round(X0 + 1), round(y), round(z))));
        g.setP(X0 + vs, y, z, dorsalMat);
        if (abs(z) <= 0.5 && abs(y) <= 13.5 && (round(y) % 3 === 0 || isDorsalNode)) {
          g.setP(X0 + 2 * vs, y, z, isDorsalNode ? MAT.platinum[4] : MAT.electrum[3]);
        }
      }
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/** 1B/1D. Precision Horizontal Dual-Rail Polar Focusing Collar (North & South, Instanced 2x each)
    Beveled alabaster architraves, recessed platinum busbars, chamfered field-clamp pylons,
    and finished underside heat-baffle ribs. */
function buildPolarCollarMesh(dirY, res = VOXEL_RES) {
  const g = createPhysGrid(28, 12, 54, 22, dirY > 0 ? 5 : 7, 27, res);
  const Rh = 23.5;
  const maxAng = 68 * DEG;
  const steps = round(140 * res);
  const vs = g.voxelSize;

  for (let i = 0; i <= steps; i++) {
    const t = lerp(-1, 1, i / steps);
    const a = t * maxAng;
    const at = abs(t);
    const cs = cos(a), sn = -sin(a);

    const isEndFlange = at > 0.89;
    const isPylon = (abs(at - 0.0) < 0.08) || (abs(at - 0.55) < 0.068);
    const isMerlon = !isPylon && !isEndFlange && (round(at * 18) % 2 === 0);
    const yLo = dirY > 0 ? (isEndFlange ? -1.0 : -2.0) : (isPylon ? -3.2 : (isEndFlange ? -1.0 : (isMerlon ? -2.6 : -2.0)));
    const yHi = dirY > 0 ? (isPylon ? 3.2 : (isEndFlange ? 1.0 : (isMerlon ? 2.6 : 2.0))) : (isEndFlange ? 1.0 : 2.0);
    const rMax = isPylon ? 2.4 : (isMerlon ? 1.9 : 1.4);

    for (let gy = round(yLo * res); gy <= round(yHi * res); gy++) {
      const y = gy * vs;
      for (let gr = round(-1.2 * res); gr <= round(rMax * res); gr++) {
        const dr = gr * vs;
        // Pierced recessed horizontal waveguide bays between twin alabaster rails
        const isRailSlot = abs(y) <= 0.65 && !isPylon && !isEndFlange && dr > 0.25 && (i % round(7 * res) >= 2 && i % round(7 * res) <= 4);
        if (isRailSlot) continue;
        // Crisp chamfered pylon crest & sculpted outer merlon notches
        if (abs(y) >= 2.5 && (dr < -0.4 || dr > rMax - 0.4)) continue;
        if (isMerlon && dr >= 1.5 && abs(y) <= 0.85) continue;
        const rr = Rh + dr;
        const px = rr * cs - Rh;
        const pz = rr * sn;
        const isInnerBus = (dr <= -0.6 && abs(y) <= 0.8);
        const isPylonCap = isPylon && (y * dirY >= 2.0 || dr >= rMax - 0.4);
        const isEndCap = isEndFlange && (abs(y) <= 0.5 || dr <= -0.6);
        const isOuterBezel = (abs(y) >= 1.6 || (isPylon && abs(y) >= 1.4) || (isMerlon && dr >= 1.4)) && dr >= 0.8;
        const isObsFlute = !isPylon && !isEndFlange && abs(y) <= 0.7 && dr >= -0.2 && dr <= 0.5;
        const isUnderside = (y * dirY <= -1.6) && !isEndFlange;
        let mat;
        if (isInnerBus || isEndCap) mat = MAT.vesselVein[2];
        else if (isPylonCap) mat = (y * dirY >= 2.6 ? MAT.platinum[4] : MAT.electrum[4]);
        else if (isObsFlute) mat = basAt(round(px), round(y), round(pz));
        else if (isOuterBezel) mat = (isMerlon && y * dirY >= 2.1) ? MAT.platinum[3] : MAT.electrum[3];
        else if (isUnderside && dr >= 0.2) mat = basAt(round(px), round(y), round(pz));
        else mat = alabAt(round(px), round(y), round(pz));
        g.setP(px, y, pz, mat);
      }
    }
  }
  return buildVoxelMesh(g, 4, true);
}

export const buildVesselCrownMesh = (res = VOXEL_RES) => buildPolarCollarMesh(1, res);
export const buildVesselKeelMesh  = (res = VOXEL_RES) => buildPolarCollarMesh(-1, res);

/** 1C. RE-SCULPTED CRESCENT ASTROLABE HARMONIC FIELD VANE (Instanced 6x — 100% 6-Fold Symmetrical!)
    Unified, consistent voxel craftsmanship from central fluted spine to swept wingtips:
    - ZERO chunky flat grey blocks or scattered detached louver voxels!
    - Slender fluted obsidian-bronze-gold central spine tapering smoothly to platinum finials
    - Continuous double-curved porcelain-alabaster & antique-bronze crescent gull-wing bows
    - Clean nested inner harmonic arc joined by 3 rhythmic diagonal bronze/verdigris tension struts */
export function buildVesselWingMesh(res = VOXEL_RES) {
  const g = createPhysGrid(16, 24, 34, 8, 12, 17, res);
  const vs = g.voxelSize;

  // 1. Slender Fluted Central Spine (z ∈ [-1..+1] ONLY — crisp, sculpted, zero chunky grey slab!)
  for (let gy = round(-10.0 * res); gy <= round(10.0 * res); gy++) {
    const y = gy * vs;
    const ay = abs(y) / 10.0;
    const archX = -(y * y) * 0.018;
    const isBand = abs(y) <= 0.6 || abs(abs(y) - 4.5) <= 0.6 || abs(abs(y) - 8.2) <= 0.6;
    const isFinial = abs(y) >= 8.8;
    // Centerline molten-gold waveguide (front) + sculpted obsidian core + gilded dorsal ridge
    g.setP(archX - vs, y, 0, isFinial ? MAT.platinum[4] : MAT.vesselVein[2]);
    g.setP(archX,      y, 0, isFinial ? MAT.platinum[3] : (isBand ? MAT.electrum[4] : basAt(round(archX), round(y), 0)));
    if (abs(y) <= 7.8) {
      g.setP(archX + vs, y, 0, isBand ? MAT.platinum[4] : MAT.electrum[3]);
    }
    // Fluted alabaster-and-bronze shoulder flanks strictly at z = ±1 (taper cleanly before tips!)
    if (abs(y) <= 7.2) {
      for (const sZ of [-1, 1]) {
        const z = sZ * vs;
        const flankMat = isBand ? MAT.electrum[4] : (abs(y) > 5.2 ? MAT.electrum[3] : alabAt(round(archX), round(y), round(z)));
        g.setP(archX - vs, y, z, flankMat);
        g.setP(archX,      y, z, isBand ? MAT.platinum[3] : basAt(round(archX), round(y), round(z)));
      }
    }
  }

  // 2. Continuous Swept Crescent Alabaster & Bronze Outer Wing Bows + Inner Filigree Arc
  const spanZ = 14.0;
  const arcSteps = round(90 * res);
  for (const sZ of [-1, 1]) {
    for (const sY of [-1, 1]) {
      for (let i = 0; i <= arcSteps; i++) {
        const u = i / arcSteps; // 0 at spine -> 1 at swept crescent tip
        const z = sZ * lerp(1.0, spanZ, u);
        const yOuter = sY * (lerp(7.6, 1.0, pow(u, 1.12)) + sin(u * PI) * 1.65);
        const xCup = -(z * z * 0.017 + yOuter * yOuter * 0.014);
        const isNode = abs(u - 0.34) < 0.045 || abs(u - 0.68) < 0.045;
        const isTip = u > 0.86;

        // Crisp 2-voxel beveled alabaster/bronze bow-rib (consistent thickness, zero flat slabs!)
        const mInner = isTip ? MAT.platinum[4] : isNode ? MAT.electrum[4] : alabAt(round(xCup), round(yOuter), round(z));
        const mTrim  = isTip ? MAT.platinum[3] : isNode ? MAT.platinum[4] : MAT.electrum[3];
        const mBack  = isTip ? MAT.platinum[3] : isNode ? MAT.electrum[3] : basAt(round(xCup), round(yOuter), round(z));
        g.setP(xCup - 0.5 * vs, yOuter, z, mInner);
        g.setP(xCup + 0.5 * vs, yOuter, z, mBack);
        if (u < 0.84) {
          g.setP(xCup - 0.5 * vs, yOuter + sY * vs, z, mTrim);
          if (isNode) g.setP(xCup + 1.2 * vs, yOuter, z, MAT.electrum[4]);
        }

        // Clean Continuous Nested Inner Verdigris/Bronze Crescent Arc (u ∈ 0.14..0.78)
        if (u >= 0.14 && u <= 0.78) {
          const yInner = yOuter * 0.52;
          const xIn = -(z * z * 0.017 + yInner * yInner * 0.014);
          g.setP(xIn - 0.5 * vs, yInner, z, (i % 5 === 0) ? MAT.electrum[3] : MAT.verdigris[2]);
          g.setP(xIn + 0.5 * vs, yInner, z, basAt(round(xIn), round(yInner), round(z)));
        }
      }
    }

    // 3. Slender Tapered Equatorial Gold-Waveguide Spar (z = 1.0 .. 15.0)
    for (let i = 0; i <= arcSteps; i++) {
      const u = i / arcSteps;
      const z = sZ * lerp(1.0, 15.0, u);
      const xCup = -(z * z * 0.017);
      const isTip = u > 0.85;
      const isNode = abs(u - 0.44) < 0.045 || abs(u - 0.78) < 0.045;
      g.setP(xCup - 0.5 * vs, 0, z, isTip ? MAT.platinum[4] : (u < 0.80 && i % 2 === 0) ? MAT.vesselVein[2] : MAT.electrum[4]);
      g.setP(xCup + 0.5 * vs, 0, z, isTip ? MAT.platinum[3] : isNode ? MAT.electrum[4] : basAt(round(xCup), 0, round(z)));
    }

    // 4. Three Solidly Joined Radial Filigree Struts per Wing Half (zero floating bits!)
    for (const uPos of [0.28, 0.52, 0.74]) {
      const z0 = sZ * lerp(1.0, spanZ, uPos);
      const yTop = lerp(7.6, 1.0, pow(uPos, 1.12)) + sin(uPos * PI) * 1.65;
      const x0 = -(z0 * z0 * 0.017 + yTop * yTop * 0.014);
      const xMid = -(z0 * z0 * 0.017);
      drawStrutP(g, x0,  yTop, z0, xMid,  0.5, z0, 0.58, (_x, y, _z, t) =>
        (t > 0.38 && t < 0.62) ? MAT.electrum[4] : (abs(y) > yTop * 0.7 ? MAT.electrum[3] : alabAt(0, round(y), round(z0)))
      );
      drawStrutP(g, x0, -yTop, z0, xMid, -0.5, z0, 0.58, (_x, y, _z, t) =>
        (t > 0.38 && t < 0.62) ? MAT.electrum[4] : (abs(y) > yTop * 0.7 ? MAT.electrum[3] : alabAt(0, round(y), round(z0)))
      );
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/* ═══════════════════════════════════════════════════════════════════════════
   SHELL 2: ARTICULATED 6-SECTOR SPLIT INNER LENSING & ANNEALING RING
   Centered at local (0, 0, 0) on sector midpoint (R_nom = 48.5, ±26.8 deg).
   Docks into a tight closed circle in Depletion & visibly parts as Star swells!
   ═══════════════════════════════════════════════════════════════════════════ */
export function buildRingInnerSectorMesh(res = VOXEL_RES) {
  const R0 = INNER_RING_SPEC.nomRadius; // 60.5 (locked 100% continuous in Depletion & Zenith!)
  const halfSpan = INNER_RING_SPEC.halfSpanDeg * DEG; // 28.76 deg
  const g = createPhysGrid(26, 12, 68, 18, 6, 34, res);
  const vs = g.voxelSize;
  const steps = round(122 * res);

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const a = lerp(-halfSpan, halfSpan, u);
    const cs = cos(a), sn = -sin(a);
    const isEndCoupler = (u < 0.095 || u > 0.905);

    for (const dr of [-2.2, 2.2]) {
      const rr = R0 + dr;
      const px = cs * rr - R0;
      const pz = sn * rr;
      const isOuter = dr > 0;
      for (let gy = round(-1.2 * res); gy <= round(1.2 * res); gy++) {
        const y = gy * vs;
        let mat;
        if (isEndCoupler) {
          mat = (abs(y) < 0.45) ? MAT.conduit[2] : (isOuter ? MAT.electrum[4] : MAT.platinum[4]);
        } else if (abs(y) < 0.45 && !isOuter) {
          mat = MAT.conduit[1];
        } else if (isOuter && abs(y) >= 0.8) {
          mat = MAT.electrum[3];
        } else if (!isOuter && abs(y) >= 0.8) {
          mat = MAT.platinum[2];
        } else {
          mat = basAt(round(px), round(y), round(pz));
        }
        g.setP(px, y, pz, mat);
      }
    }

    // Interlocking bronze/platinum magnetic dog-clutch claws at sector ends (±26.8 deg)
    if (isEndCoupler && (u < 0.05 || u > 0.95)) {
      for (let dr = -2.2; dr <= 2.2; dr += 1.0) {
        const rr = R0 + dr;
        g.setP(cs * rr - R0,  1.6, sn * rr, abs(dr) > 1.5 ? MAT.electrum[4] : MAT.iron[2]);
        g.setP(cs * rr - R0, -1.6, sn * rr, abs(dr) > 1.5 ? MAT.electrum[4] : MAT.iron[2]);
      }
    }
  }

  // Diagonal horological truss bracing across the sector bays
  const ties = 6;
  for (let t = 0; t < ties; t++) {
    const a0 = lerp(-halfSpan * 0.86, halfSpan * 0.86, t / ties);
    const a1 = lerp(-halfSpan * 0.86, halfSpan * 0.86, (t + 0.5) / ties);
    const y0 = (t % 2 === 0 ? 1.1 : -1.1);
    drawStrutP(g,
      cos(a0) * (R0 - 2.2) - R0, y0, -sin(a0) * (R0 - 2.2),
      cos(a1) * (R0 + 2.2) - R0, -y0, -sin(a1) * (R0 + 2.2),
      0.66, () => (t % 2 === 0 ? MAT.electrum[3] : MAT.electrum[2])
    );
  }

  // Central Cobalt Optical-Lensing Window Frame (at a = 0, centered on local [0, 0, 0], pierced radially along ±X!)
  // First carve clean open radial aperture through the inner/outer rails & struts so optical rays genuinely pass!
  for (let gx = round(-3.5 * res); gx <= round(3.5 * res); gx++) {
    const x = gx * vs;
    for (let gy = round(-1.25 * res); gy <= round(1.25 * res); gy++) {
      const y = gy * vs;
      for (let gz = round(-1.25 * res); gz <= round(1.25 * res); gz++) {
        g.setP(x, y, gz * vs, 0);
      }
    }
  }
  // Sculpted bronze/platinum/cobalt portal bezel framing the radial aperture in the Y-Z plane!
  for (let gy = round(-3.0 * res); gy <= round(3.0 * res); gy++) {
    const y = gy * vs;
    for (let gz = round(-3.0 * res); gz <= round(3.0 * res); gz++) {
      const z = gz * vs;
      if (abs(y) <= 1.25 && abs(z) <= 1.25) continue; // Genuine pierced radial optical bore!
      if (abs(y) >= 2.6 && abs(z) > 1.3) continue;
      if (abs(z) >= 2.6 && abs(y) > 2.0) continue;
      for (let gx = round(-2.2 * res); gx <= round(2.2 * res); gx++) {
        const x = gx * vs;
        if (abs(x) > 1.2 && (abs(y) >= 2.1 || abs(z) >= 2.1)) continue;
        const mat = (abs(y) >= 1.6 && abs(y) <= 2.2 && abs(z) <= 1.3) ? MAT.crystal[3]
                  : (abs(z) >= 1.6 && abs(z) <= 2.2 && abs(y) <= 1.3) ? MAT.crystal[2]
                  : (abs(y) >= 2.6 ? MAT.electrum[4]
                  : (abs(z) >= 2.6 ? MAT.platinum[3] : basAt(round(x), round(y), round(z))));
        g.setP(x, y, z, mat);
      }
    }
  }

  // Inward Molten-Gold Annealing Emitter Turret (at a = +15.5 deg on inner face of every sector!)
  {
    const aE = 15.5 * DEG, cs = cos(aE), sn = -sin(aE), tx = -sn, tz = cs;
    for (let gy = round(-2.0 * res); gy <= round(2.0 * res); gy++) {
      const y = gy * vs;
      for (let gr = round(-4.2 * res); gr <= round(1.6 * res); gr++) {
        const dr = gr * vs;
        if (abs(y) >= 1.6 && abs(dr) > 1.2) continue;
        const px = cs * (R0 + dr) - R0, pz = sn * (R0 + dr);
        const mat = (dr <= -3.5 && abs(y) <= 0.6) ? MAT.vesselVein[2]
                  : (dr <= -2.4 && abs(y) <= 1.1) ? MAT.electrum[4]
                  : (abs(y) >= 1.6 ? MAT.verdigris[2] : basAt(round(px), round(y), round(pz)));
        g.setP(px, y, pz, mat);
        if (dr >= -2.4 && dr <= -1.4 && abs(y) <= 0.5) {
          g.setP(px + tx, y, pz + tz, MAT.platinum[3]);
          g.setP(px - tx, y, pz - tz, MAT.platinum[3]);
        }
      }
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/* ═══════════════════════════════════════════════════════════════════════════
   SHELL 3A: ARTICULATED 6-SECTOR SPLIT CARRIER TRACK & TRANSFER GATE
   Centered at local (0, 0, 0) on sector midpoint (R_nom = 62.5, ±26.8 deg).
   ═══════════════════════════════════════════════════════════════════════════ */
export function buildRingCarrierSectorMesh(res = VOXEL_RES) {
  const R0 = CARRIER_RING_SPEC.nomRadius; // 75.5 (locked 100% continuous in Depletion & Zenith!)
  const halfSpan = CARRIER_RING_SPEC.halfSpanDeg * DEG; // 28.98 deg
  const g = createPhysGrid(28, 14, 82, 19, 7, 41, res);
  const vs = g.voxelSize;
  const steps = round(144 * res);

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const a = lerp(-halfSpan, halfSpan, u);
    const cs = cos(a), sn = -sin(a);
    const isCoupler = (u < 0.085 || u > 0.915);

    // Upper & lower armored box-flange rails (y = ±2.8)
    for (const sy of [-2.8, 2.8]) {
      for (let gr = round(-2.0 * res); gr <= round(2.0 * res); gr++) {
        const dr = gr * vs;
        if (abs(dr) >= 1.7 && sy < 0 && !isCoupler && (i % 10 > 7)) continue;
        const rr = R0 + dr;
        const px = cs * rr - R0, pz = sn * rr;
        const mat = isCoupler ? (dr > 1.0 ? MAT.electrum[4] : MAT.platinum[3])
                  : (dr > 1.2 ? MAT.electrum[3] : (dr < -1.2 ? MAT.platinum[2] : ironAt(round(px), round(sy), round(pz))));
        g.setP(px, sy, pz, mat);
      }
    }
    // Outer superconducting monorail shuttle guide & inner power bus
    g.setP(cs * (R0 + 2.4) - R0, 0, sn * (R0 + 2.4), isCoupler ? MAT.conduit[2] : MAT.conduit[0]);
    if (i % 3 !== 0 || isCoupler) {
      g.setP(cs * (R0 - 2.3) - R0, 0, sn * (R0 - 2.3), MAT.conduit[1]);
    }
    // Jump-bridge magnetic end-cap posts at ±26.8 deg
    if (u < 0.04 || u > 0.96) {
      for (let gy = round(-2.6 * res); gy <= round(2.6 * res); gy++) {
        g.setP(cs * (R0 + 2.2) - R0, gy * vs, sn * (R0 + 2.2), abs(gy * vs) < 0.8 ? MAT.conduit[2] : MAT.electrum[4]);
        g.setP(cs * (R0 - 2.0) - R0, gy * vs, sn * (R0 - 2.0), MAT.platinum[3]);
      }
    }
  }

  // Open Warren-truss diagonal bracing
  const bays = 8;
  for (let b = 0; b < bays; b++) {
    const a0 = lerp(-halfSpan * 0.90, halfSpan * 0.90, b / bays);
    const a1 = lerp(-halfSpan * 0.90, halfSpan * 0.90, (b + 1) / bays);
    const yA = (b % 2 === 0) ? -2.8 : 2.8, yB = -yA;
    drawStrutP(g,
      cos(a0) * R0 - R0, yA, -sin(a0) * R0,
      cos(a1) * R0 - R0, yB, -sin(a1) * R0,
      0.68, () => MAT.electrum[2]
    );
  }

  // Central Sculpted Optical Transfer Gate (at local [0, 0, 0], outward nozzle at [4.0, 0, 0])
  for (let gy = round(-3.8 * res); gy <= round(3.8 * res); gy++) {
    const y = gy * vs;
    for (let gx = round(-3.0 * res); gx <= round(3.8 * res); gx++) {
      const x = gx * vs;
      if (abs(y) <= 1.8 && abs(x) <= 1.2) continue; // Open central gate aperture
      if (abs(y) >= 3.3 && abs(x) > 1.4) continue;
      if (x >= 2.8 && abs(y) > 2.0) continue;
      for (let gz = round(-1.6 * res); gz <= round(1.6 * res); gz++) {
        const z = gz * vs;
        if (abs(z) > 0.9 && (abs(y) > 2.1 || x > 2.2)) continue;
        let mat;
        if (x >= 3.0 && abs(y) <= 0.6 && abs(z) <= 0.6) mat = MAT.conduit[2];
        else if (abs(y) >= 3.3) mat = MAT.electrum[4];
        else if (x >= 2.4 && abs(y) >= 0.9 && abs(y) <= 1.6) mat = MAT.radiator[1];
        else if (abs(z) <= 0.6 && abs(x) >= 2.4) mat = MAT.platinum[3];
        else mat = basAt(round(x), round(y), round(z));
        g.setP(x, y, z, mat);
      }
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/** 3B. Sculpted Autonomous Relay Shuttle (Instanced 12x) — sleek tapered horological pod
    with twin under-slung platinum magnetic track calipers & recessed glowing capacitor core! */
export function buildShuttleMesh(res = VOXEL_RES) {
  const g = createPhysGrid(12, 12, 18, 6, 6, 9, res);
  const vs = g.voxelSize;
  for (let gz = round(-6.2 * res); gz <= round(6.2 * res); gz++) {
    const z = gz * vs;
    const taper = 1 - pow(abs(z) / 6.6, 2) * 0.62;
    for (let gy = round(-2.3 * res); gy <= round(2.3 * res); gy++) {
      const y = gy * vs;
      for (let gx = round(-2.3 * res); gx <= round(2.3 * res); gx++) {
        const x = gx * vs;
        if (abs(x) > 2.25 * taper || abs(y) > 2.25 * taper) continue;
        if (abs(x) >= 1.8 && abs(y) >= 1.8) continue;
        let mat;
        if (x >= 1.5 && abs(y) <= 0.8 && abs(z) <= 2.2) mat = MAT.conduit[2];
        else if (x >= 0.2 && abs(y) <= 0.9 && abs(z) <= 3.4 && (round(z) % 2 === 0)) mat = MAT.conduit[1];
        else if (abs(z) >= 4.8) mat = MAT.electrum[4];
        else if (x <= -1.6) mat = MAT.platinum[3];
        else if (abs(y) >= 1.6 && abs(z) <= 2.4) mat = MAT.verdigris[2];
        else mat = basAt(round(x), round(y), round(z));
        g.setP(x, y, z, mat);
      }
    }
  }
  // Twin sculpted upper/lower magnetic guide fins & inner rail calipers
  for (const sy of [-2.8, 2.8]) {
    for (let gz = round(-2.4 * res); gz <= round(2.4 * res); gz++) {
      const z = gz * vs;
      g.setP(0, sy, z, abs(z) >= 1.8 ? MAT.electrum[4] : MAT.iron[2]);
      if (abs(z) <= 1.2) g.setP(-1.4, sy * 0.78, z, MAT.platinum[4]);
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/* ═══════════════════════════════════════════════════════════════════════════
   SHELL 4: MUSEUM-GRADE HOROLOGICAL APERTURE COLLECTORS (6x Chassis + 36x Petals)
   Hinge pivots derived directly from COLLECTOR_SPEC so seating stays exact!
   ═══════════════════════════════════════════════════════════════════════════ */
export function buildCollectorChassisMesh(res = VOXEL_RES) {
  const g = createPhysGrid(30, 30, 30, 15, 15, 15, res);
  const vs = g.voxelSize;
  const lim8 = round(8.0 * res);

  // 1. Heavy Stepped Chamfered Octagonal Astronomical Collimator Housing (x = -3..+2)
  for (let gy = -lim8; gy <= lim8; gy++) {
    const dy = gy * vs;
    for (let gz = -lim8; gz <= lim8; gz++) {
      const dz = gz * vs;
      const r = hypot(dy, dz);
      const oct = max(max(abs(dy), abs(dz)), (abs(dy) + abs(dz)) * 0.707);
      if (oct < 4.4 || oct > 7.8) continue;
      const isInnerRim = oct < 5.4;
      const isOuterRim = oct > 6.7;
      if (oct >= 4.9 && oct <= 7.0) {
        g.setP(-3.0, dy, dz, isInnerRim ? MAT.electrum[4] : (abs(abs(dy) - abs(dz)) < 0.7 ? MAT.platinum[4] : MAT.electrum[2]));
      }
      if (oct <= 7.5) {
        g.setP(-2.0, dy, dz, isInnerRim ? MAT.platinum[3] : isOuterRim ? MAT.electrum[3] : basAt(-2, round(dy), round(dz)));
        g.setP(-1.0, dy, dz, isOuterRim ? MAT.electrum[2] : (r > 6.0 ? MAT.verdigris[2] : basAt(-1, round(dy), round(dz))));
      }
      if (r > 4.9 && r < 7.1) g.setP(0.0, dy, dz, isOuterRim ? MAT.platinum[2] : ironAt(0, round(dy), round(dz)));
      if (oct > 5.3 && oct < 6.9 && (abs(dy) < 3.0 || abs(dz) < 3.0)) {
        g.setP(1.0, dy, dz, (abs(dy) <= 1.0 || abs(dz) <= 1.0) ? MAT.electrum[3] : basAt(1, round(dy), round(dz)));
      }
    }
  }

  // 1B. Six Precision-Seated Twin-Cheek Clevis Yokes matched directly to COLLECTOR_SPEC pivots!
  const [inX, inY] = COLLECTOR_SPEC.innerPivotLocal;   // [-4.8, 6.8]
  const [outX, outY] = COLLECTOR_SPEC.outerPivotLocal; // [-1.8, 9.6]
  for (let k = 0; k < 3; k++) {
    const aIn = COLLECTOR_SPEC.innerAngles[k];
    const cI = cos(aIn), sI = sin(aIn);
    for (const sZ of [-1, 1]) {
      const zL = sZ * 4.25;
      const yBase = 5.4 * cI - zL * sI, zBase = 5.4 * sI + zL * cI;
      const yTip  = (inY + 0.1) * cI - zL * sI, zTip = (inY + 0.1) * sI + zL * cI;
      const yBack = 6.2 * cI - (sZ * 4.35) * sI, zBack = 6.2 * sI + (sZ * 4.35) * cI;
      drawStrutP(g, -1.6, yBase, zBase, inX - 0.2, yTip, zTip, 0.76, (_x, _y, _z, t) => (t > 0.62 ? MAT.electrum[4] : MAT.electrum[2]));
      drawStrutP(g, -0.4, yBack, zBack, inX + 0.9, yTip, zTip, 0.70, () => MAT.basalt[2]);
    }

    const aOut = COLLECTOR_SPEC.outerAngles[k];
    const cO = cos(aOut), sO = sin(aOut);
    for (const sZ of [-1, 1]) {
      const zL = sZ * 4.28;
      const yBase = 6.5 * cO - zL * sO, zBase = 6.5 * sO + zL * cO;
      const yTip  = outY * cO - zL * sO, zTip = outY * sO + zL * cO;
      const yAft  = 7.1 * cO - (sZ * 4.38) * sO, zAft = 7.1 * sO + (sZ * 4.38) * cO;
      drawStrutP(g, -1.0, yBase, zBase, outX - 0.2, yTip, zTip, 0.76, (_x, _y, _z, t) => (t > 0.64 ? MAT.electrum[4] : MAT.electrum[3]));
      drawStrutP(g,  0.5, yAft,  zAft,  outX + 0.9, yTip, zTip, 0.70, (_x, _y, _z, t) => (t > 0.70 ? MAT.platinum[3] : MAT.basalt[2]));
    }
    const yL = 7.0 * cO - (-3.3) * sO, zL0 = 7.0 * sO + (-3.3) * cO;
    const yR = 7.0 * cO - ( 3.3) * sO, zR0 = 7.0 * sO + ( 3.3) * cO;
    drawStrutP(g, -0.2, yL, zL0, -0.2, yR, zR0, 0.76, () => MAT.iron[2]);
  }

  // 2. Deep 3-Tier Parabolic Optical Condenser Chamber (x = -3..+2)
  const lim4 = round(4.4 * res);
  for (let gy = -lim4; gy <= lim4; gy++) {
    const dy = gy * vs;
    for (let gz = -lim4; gz <= lim4; gz++) {
      const dz = gz * vs;
      const r = hypot(dy, dz);
      if (r > 4.4) continue;
      if (r >= 2.6 && r <= 3.9) g.setP(-2.0, dy, dz, r < 3.2 ? MAT.crystal[3] : MAT.electrum[3]);
      if (r <= 2.7) g.setP(-1.0, dy, dz, r <= 1.2 ? MAT.conduit[2] : (r <= 2.1 ? MAT.conduit[1] : MAT.crystal[3]));
      if (r <= 3.8) g.setP( 0.0, dy, dz, r <= 1.7 ? MAT.conduit[2] : (r <= 2.9 ? MAT.crystal[2] : MAT.verdigris[2]));
      if (r <= 3.0) g.setP( 1.0, dy, dz, basAt(1, round(dy), round(dz)));
      if (r <= 2.2) g.setP( 2.0, dy, dz, MAT.iron[2]);
    }
  }

  // 3. Six Brushed-Bronze & Platinum Gimbal Spider Struts
  for (let k = 0; k < 6; k++) {
    const a = k * (TAU / 6);
    drawStrutP(g, -2.0, cos(a) * 3.1, sin(a) * 3.1, -1.0, cos(a) * 6.8, sin(a) * 6.8, 0.72, (_x, _y, _z, t) => (t > 0.5 ? MAT.electrum[4] : MAT.platinum[3]));
  }

  // 4. Sculpted Aft Counterweight, Diagonal Trusses & Finned Radiator Nacelle (x = 0..+10.5)
  for (const [sy, sz] of [[6.2, 0], [-6.2, 0], [0, 6.2], [0, -6.2]]) {
    drawStrutP(g, 0, sy, sz, 7.8, sy * 0.34, sz * 0.34, 0.88, (x) => (x > 4.2 ? MAT.electrum[3] : ironAt(round(x), 0, 0)));
  }
  for (let gx = round(2.0 * res); gx <= round(10.2 * res); gx++) {
    const x = gx * vs;
    const w = x < 7.2 ? 2.2 : (x < 9.2 ? 1.8 : 1.1);
    for (let gy = round(-w * res); gy <= round(w * res); gy++) {
      const dy = gy * vs;
      for (let gz = round(-2.2 * res); gz <= round(2.2 * res); gz++) {
        const dz = gz * vs;
        if (abs(dy) >= 1.8 && abs(dz) >= 1.8) continue;
        if (x >= 8.2 && abs(dz) > 1.1) continue;
        let mat;
        if (x >= 9.6 && abs(dy) <= 0.6 && abs(dz) <= 0.6) mat = MAT.conduit[2];
        else if ((abs(x - 4.0) < 0.6 || abs(x - 6.0) < 0.6 || abs(x - 8.0) < 0.6) && (abs(dy) >= 1.5 || abs(dz) >= 1.5)) mat = MAT.radiator[2];
        else if (x >= 8.8 || (abs(x - 3.0) < 0.6 && abs(dy) >= 1.6 && abs(dz) < 0.6)) mat = MAT.electrum[4];
        else if (abs(x - 5.0) < 0.6 && abs(dy) < 0.6 && abs(dz) >= 1.6) mat = MAT.slit[1];
        else if (abs(x - 3.0) < 0.6 && abs(dz) >= 0.7 && abs(dy) >= 0.7) mat = MAT.verdigris[2];
        else mat = basAt(round(x), round(dy), round(dz));
        g.setP(x, dy, dz, mat);
      }
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/** 4B. Sculpted Inner Optical Prism Vane (Instanced 18x: 3 per Collector) */
export function buildCollectorBladeInnerMesh(res = VOXEL_RES) {
  const g = createPhysGrid(18, 10, 12, 14, 4, 6, res);
  const vs = g.voxelSize;
  // Machined axle hub seated flush inside inner clevis cheeks (z ∈ [-2.0, +1.5])
  for (let gz = round(-1.8 * res); gz <= round(1.2 * res); gz++) {
    const z = gz * vs;
    const isEnd = (z < -1.2 || z > 0.7);
    g.setP(-1.0, 0, z, isEnd ? MAT.electrum[4] : MAT.platinum[3]);
    if (!isEnd) {
      g.setP(-2.0, 0, z, MAT.platinum[3]);
      g.setP(-2.0, 1.0, z, MAT.iron[2]);
    }
  }
  // Multi-layered beveled sapphire prism shutter leaf (x = -3..-10.2)
  for (let gx = round(-3.0 * res); gx >= round(-10.2 * res); gx--) {
    const x = gx * vs;
    const u = (-x - 3.0) / 7.2;
    const halfZ = u < 0.62 ? 2.15 : lerp(2.15, 0.88, (u - 0.62) / 0.38);
    const Y = sin(u * PI * 0.65) * 0.75;
    for (let gz = round(-halfZ * res); gz <= round(halfZ * res); gz++) {
      const z = gz * vs;
      const az = abs(z + 0.35);
      if (az > halfZ) continue;
      const isEdge = az >= halfZ - 0.72 || x <= -9.6;
      const isCore = abs(z + 0.35) < 0.85 && x >= -9.2;
      g.setP(x, Y, z, (abs(z) < 0.55 && x >= -9.2) ? MAT.conduit[2] : (isEdge ? MAT.electrum[4] : crysAt(round(x), round(Y), round(z))));
      if (x >= -9.2) {
        g.setP(x, Y + 1.0, z, isCore ? (abs(z) < 0.55 ? MAT.platinum[3] : MAT.iron[2]) : (isEdge ? MAT.electrum[3] : basAt(round(x), round(Y + 1), round(z))));
      }
      if (x <= -3.0 && x >= -8.2 && isCore) {
        g.setP(x, Y + 2.0, z, (abs(x + 4.0) < 0.6 || abs(x + 7.0) < 0.6) ? MAT.electrum[4] : (abs(z) < 0.55 ? MAT.platinum[3] : MAT.iron[2]));
      }
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/** 4C. Sculpted Outer Armored Ablative Shutter Petal (Instanced 18x: 3 per Collector) */
export function buildCollectorBladeOuterMesh(res = VOXEL_RES) {
  const g = createPhysGrid(20, 12, 12, 16, 4, 6, res);
  const vs = g.voxelSize;
  for (let gz = round(-1.8 * res); gz <= round(1.2 * res); gz++) {
    const z = gz * vs;
    const isEnd = (z < -1.2 || z > 0.7);
    g.setP(-1.0, 0, z, isEnd ? MAT.electrum[4] : MAT.platinum[3]);
    if (!isEnd) {
      g.setP( 0.0, 0, z, MAT.electrum[4]);
      g.setP(-1.0, 1.0, z, MAT.basalt[2]);
      g.setP(-2.0, 0, z, MAT.platinum[3]);
      g.setP(-2.0, 1.0, z, MAT.basalt[2]);
      g.setP(-2.0, 2.0, z, MAT.electrum[3]);
    }
  }
  for (let gx = round(-3.0 * res); gx >= round(-12.2 * res); gx--) {
    const x = gx * vs;
    const u = (-x - 3.0) / 9.2;
    const halfZ = u < 0.58 ? 2.60 : lerp(2.60, 0.85, (u - 0.58) / 0.42);
    const Y = sin(u * PI * 0.58) * 0.85;
    for (let gz = round(-halfZ * res); gz <= round(halfZ * res); gz++) {
      const z = gz * vs;
      const az = abs(z + 0.35);
      if (az > halfZ) continue;
      const isEdge = az >= halfZ - 0.72 || x <= -11.5;
      const isCenter = abs(z + 0.35) < 0.90;

      g.setP(x, Y, z, (abs(z) < 0.55 && x >= -11.0) ? MAT.crystal[3] : (isEdge ? MAT.electrum[4] : MAT.verdigris[2]));
      if (x >= -11.2) {
        const isVent = (round(-x) % 2 === 0 && x <= -4.0 && x >= -10.2) && abs(z + 0.35) > 1.1;
        const outerMat = isVent ? MAT.radiator[2]
                       : (isEdge ? MAT.electrum[3]
                       : (abs(z) < 0.55 ? MAT.platinum[3] : basAt(round(x), round(Y + 1), round(z))));
        g.setP(x, Y + 1.0, z, outerMat);
      }
      if (x <= -3.0 && x >= -10.0 && isCenter) {
        const ridgeMat = (abs(x + 4.0) < 0.6 || abs(x + 7.0) < 0.6 || abs(x + 9.0) < 0.6) ? MAT.electrum[4]
                       : (abs(z) < 0.55 ? MAT.platinum[3] : basAt(round(x), round(Y + 2), round(z)));
        g.setP(x, Y + 2.0, z, ridgeMat);
      }
      if (x <= -4.0 && x >= -8.0 && abs(z) < 0.55) {
        g.setP(x, Y + 3.0, 0, MAT.electrum[4]);
      }
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/* ═══════════════════════════════════════════════════════════════════════════
   SHELL 5: REGAL OPEN ASTROLABE POLAR LOOM (Instanced 2x: North +Y & South -Y)
   ═══════════════════════════════════════════════════════════════════════════ */
export function buildPolarLoomMesh(res = VOXEL_RES) {
  const g = createPhysGrid(68, 28, 68, 34, 11, 34, res);
  const vs = g.voxelSize;
  const rings = [
    { R: 27.0, y0: -4.5, tilt: 0.12, phase: 0.2, rimMat: MAT.electrum[3] },
    { R: 20.0, y0:  4.5, tilt: -0.10, phase: 1.7, rimMat: MAT.platinum[3] },
    { R: 13.5, y0: 12.5, tilt:  0.00, phase: 0.0, rimMat: MAT.electrum[4] }
  ];
  for (let ri = 0; ri < rings.length; ri++) {
    const rg = rings[ri];
    const steps = round((ri === 2 ? 200 : 290) * res);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * TAU, cs = cos(a), sn = -sin(a);
      const cy = rg.y0 + sin(a + rg.phase) * rg.R * sin(rg.tilt);
      for (let gr = round(-2.0 * res); gr <= round(2.0 * res); gr++) {
        const dr = gr * vs;
        for (let gy = round(-1.2 * res); gy <= round(1.2 * res); gy++) {
          const dy = gy * vs;
          if (abs(dr) >= 1.7 && abs(dy) >= 0.9) continue;
          if (abs(dr) < 0.5 && abs(dy) < 0.5 && ri < 2) continue;
          const rr = rg.R + dr;
          const px = cs * rr, py = cy + dy, pz = sn * rr;
          let mat;
          if (dr <= -1.4 && abs(dy) < 0.5) mat = ri === 2 ? MAT.conduit[2] : MAT.conduit[1];
          else if (dr <= -0.6 && dr > -1.4 && abs(dy) < 0.5 && ri === 2) mat = MAT.crystal[3];
          else if (abs(dy) >= 0.8 && dr >= -0.2) mat = rg.rimMat;
          else if (dr >= 1.5) mat = MAT.platinum[2];
          else mat = basAt(round(px), round(py), round(pz));
          g.setP(px, py, pz, mat);
        }
      }
    }
  }

  for (let b = 0; b < 16; b++) {
    const a0 = (b / 16) * TAU, a1 = ((b + 1) / 16) * TAU;
    const y0 = -4.5 + sin(a0 + 0.2) * 27.0 * sin(0.12);
    const y1 =  4.5 + sin(a1 + 1.7) * 20.0 * sin(-0.10);
    drawStrutP(g, cos(a0) * 26.0, y0, -sin(a0) * 26.0, cos(a1) * 20.0, y1, -sin(a1) * 20.0, 0.72,
      () => (b % 2 === 0 ? MAT.electrum[2] : MAT.iron[2]));
  }

  // 4 Monumental Swept Magnetic-Pinch Buttress Pylons with Cobalt Focusing Liners & Outer Radiators
  for (let k = 0; k < 4; k++) {
    const a = k * (PI / 2) + PI / 4;
    const cs = cos(a), sn = -sin(a), tx = -sn, tz = cs;
    const nSteps = round(36 * res);
    for (let i = 0; i <= nSteps; i++) {
      const t = i / nSteps;
      const y = lerp(-6.5, 13.5, t);
      const rMid = lerp(28.5, 13.5, pow(t, 0.78)) + sin(t * PI) * 2.0;
      const hwR = lerp(2.5, 1.4, pow(t, 0.85));
      const hwT = lerp(2.4, 1.3, pow(t, 0.90));
      for (let gr = round(-hwR * res); gr <= round(hwR * res); gr++) {
        const dr = gr * vs;
        for (let gt = round(-hwT * res); gt <= round(hwT * res); gt++) {
          const dt = gt * vs;
          if (abs(dr) / hwR + abs(dt) / hwT > 1.32) continue;
          const px = cs * (rMid + dr) + tx * dt;
          const pz = sn * (rMid + dr) + tz * dt;
          let mat;
          if (dr <= -hwR * 0.45 && abs(dt) <= 1.0) mat = MAT.crystal[2];
          else if (abs(dt) >= hwT - 0.75) mat = MAT.electrum[3];
          else if (dr >= hwR - 0.75) mat = MAT.platinum[3];
          else if (t < 0.28 && abs(dr) <= 1.0 && abs(dt) <= 1.0) mat = MAT.radiator[1];
          else mat = basAt(round(px), round(y), round(pz));
          g.setP(px, y, pz, mat);
        }
      }
    }
  }
  // Suspended 4-Spoke Central Crystal Focal Ring / Axial Collimator Core (y = 10.5..14.5, open central bore R <= 1.8!)
  // Gives the Polar Loom a real physical focal optical hub so energy focuses cleanly THROUGH it (zero dead-end mid-air laser!)
  for (let k = 0; k < 4; k++) {
    const a = k * (PI / 2);
    const cs = cos(a), sn = -sin(a);
    drawStrutP(g, cs * 4.4, 12.6, sn * 4.4, cs * 12.8, 12.5, sn * 12.8, 0.72, (_x, _y, _z, t) =>
      t < 0.28 ? MAT.electrum[4] : t > 0.75 ? MAT.platinum[4] : MAT.iron[2]
    );
  }
  const hubSteps = round(56 * res);
  for (let i = 0; i < hubSteps; i++) {
    const a = (i / hubSteps) * TAU, cs = cos(a), sn = -sin(a);
    for (let gr = round(2.2 * res); gr <= round(4.6 * res); gr++) {
      const r = gr * vs;
      const px = cs * r, pz = sn * r;
      for (let gy = round(10.8 * res); gy <= round(14.2 * res); gy++) {
        const y = gy * vs;
        if (abs(y - 12.5) > 1.2 && (r < 2.8 || r > 4.0)) continue;
        let mat;
        if (r <= 2.9 && abs(y - 12.5) <= 0.8) mat = MAT.conduit[2];
        else if (r <= 3.5) mat = MAT.crystal[3];
        else if (abs(y - 12.5) >= 1.1) mat = MAT.electrum[4];
        else mat = (i % 7 === 0) ? MAT.platinum[4] : basAt(round(px), round(y), round(pz));
        g.setP(px, y, pz, mat);
      }
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/* ═══════════════════════════════════════════════════════════════════════════
   SHELL 6: COORDINATED 120-DEGREE SYMMETRIC OUTER VAULT TRIAD (variant 0,1,2)
   ALL THREE VAULTS carry inward optical receiver ports & illuminated reserve
   chambers so Energy Flow circulates around the entire 3-vault triad!
   Thermal Shunt sticks removed cleanly; twin dorsal cradles stow 6 Drones.
   ═══════════════════════════════════════════════════════════════════════════ */
export function buildVaultArcMesh(variant = 0, res = VOXEL_RES) {
  const R0 = OUTER_VAULT_SPEC.nomRadius; // 152.0
  const spanDeg = OUTER_VAULT_SPEC.arcSpanDeg; // 80 deg
  const halfSpan = (spanDeg * DEG) * 0.5;
  const g = createPhysGrid(60, 28, 212, 48, 14, 106, res);
  const vs = g.voxelSize;
  const arcSteps = round(spanDeg * 5.2 * res);

  for (let i = 0; i <= arcSteps; i++) {
    const u = i / arcSteps;
    const a = lerp(-halfSpan, halfSpan, u);
    const cs = cos(a), sn = -sin(a);
    const tipFade = smoothstep(0.0, 0.17, u) * smoothstep(1.0, 0.83, u);
    const ySpan = lerp(2.2, variant === 0 ? 6.4 : variant === 1 ? 5.8 : 5.5, tipFade);
    const rHalf = lerp(2.0, 4.2, tipFade);

    if (tipFade < 0.28) {
      for (const sgnR of [-1, 1]) {
        const rr = R0 + sgnR * lerp(2.1, 3.9, tipFade);
        const px = cs * rr - R0, pz = sn * rr;
        for (let dy = -1; dy <= 1; dy++) {
          const mat = (u < 0.04 || u > 0.96) ? MAT.conduit[2]
                    : (abs(dy) === 1 ? MAT.electrum[4] : MAT.basalt[1]);
          g.setP(px, dy, pz, mat);
        }
      }
      if (tipFade > 0.14 && i % round(10 * res) === 0) {
        for (let dr = -2; dr <= 2; dr++) {
          g.setP(cs * (R0 + dr) - R0, 0, sn * (R0 + dr), abs(dr) === 2 ? MAT.electrum[3] : MAT.iron[1]);
        }
      }
      continue;
    }

    const rIn = R0 - rHalf, rOut = R0 + rHalf;
    // Heavy sculpted box-girder upper & lower arch flanges
    for (const rC of [rIn, rOut]) {
      const isOut = rC > R0;
      for (const sY of [-1, 1]) {
        const yC = sY * ySpan;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dy = 0; dy <= 1; dy++) {
            const rr = rC + dr * vs, yy = yC - sY * dy * vs;
            const px = cs * rr - R0, pz = sn * rr;
            let mat;
            if (isOut && dr === 1 && dy === 0) mat = (i % 14 < 8) ? MAT.electrum[3] : MAT.electrum[4];
            else if (!isOut && dr === -1 && dy === 0) mat = MAT.platinum[3];
            else if (dy === 0) mat = basAt(round(px), round(yy), round(pz));
            else mat = ironAt(round(px), round(yy), round(pz));
            g.setP(px, yy, pz, mat);
          }
        }
      }
    }

    // Outer recessed obsidian spine + thermal vents & observatory slits
    if (tipFade > 0.44) {
      const px = cs * (rOut + 0.3) - R0, pz = sn * (rOut + 0.3);
      g.setP(px, 0, pz, (i % round(22 * res) === 11) ? MAT.slit[1] : (i % 6 === 0 ? MAT.electrum[2] : basAt(round(px), 0, round(pz))));
      if (i % round(22 * res) === 11) {
        g.setP(px,  1.0, pz, MAT.radiator[1]);
        g.setP(px, -1.0, pz, MAT.radiator[1]);
      }
    }
    // Inner glowing superconducting energy conduit spine
    if (i % 2 === 0) g.setP(cs * (R0 - 0.5) - R0, 0, sn * (R0 - 0.5), MAT.conduit[1]);
  }

  const trussBays = 12;
  for (let b = 0; b < trussBays; b++) {
    const u0 = lerp(0.11, 0.89, b / trussBays);
    const u1 = lerp(0.11, 0.89, (b + 1) / trussBays);
    const a0 = lerp(-halfSpan, halfSpan, u0);
    const a1 = lerp(-halfSpan, halfSpan, u1);
    const tf0 = smoothstep(0.0, 0.17, u0) * smoothstep(1.0, 0.83, u0);
    const tf1 = smoothstep(0.0, 0.17, u1) * smoothstep(1.0, 0.83, u1);
    const y0 = lerp(2.2, variant === 0 ? 6.0 : 5.5, tf0);
    const y1 = lerp(2.2, variant === 0 ? 6.0 : 5.5, tf1);
    const r0 = lerp(2.0, 4.0, tf0), r1 = lerp(2.0, 4.0, tf1);
    const alt = (b + variant) % 2 === 0 ? 1 : -1;

    // Stepped transverse architectural bulkhead frame at every bay node
    if (b > 0) {
      const cs = cos(a0), sn = -sin(a0);
      for (let gy = round(-y0 * res); gy <= round(y0 * res); gy++) {
        const y = gy * vs;
        for (const sR of [-r0, r0]) {
          const px = cs * (R0 + sR) - R0, pz = sn * (R0 + sR);
          g.setP(px, y, pz, abs(y) >= y0 - 1.0 ? MAT.electrum[3] : (sR > 0 ? basAt(round(px), round(y), round(pz)) : MAT.iron[2]));
        }
      }
      for (let gr = round(-r0 * res); gr <= round(r0 * res); gr++) {
        const dr = gr * vs;
        for (const sY of [-y0, y0]) {
          const px = cs * (R0 + dr) - R0, pz = sn * (R0 + dr);
          g.setP(px, sY, pz, abs(dr) >= r0 - 0.6 ? MAT.electrum[4] : MAT.iron[2]);
        }
      }
    }

    // Secondary diagonal structural bracing
    for (const sY of [-1, 1]) {
      drawStrutP(g,
        cos(a0) * (R0 - alt * r0) - R0, sY * y0, -sin(a0) * (R0 - alt * r0),
        cos(a1) * (R0 + alt * r1) - R0, sY * y1, -sin(a1) * (R0 + alt * r1),
        0.72, () => MAT.electrum[2]);
    }
    for (const sR of [-1, 1]) {
      drawStrutP(g,
        cos(a0) * (R0 + sR * r0) - R0, -alt * y0, -sin(a0) * (R0 + sR * r0),
        cos(a1) * (R0 + sR * r1) - R0,  alt * y1, -sin(a1) * (R0 + sR * r1),
        0.70, () => (sR > 0 ? MAT.electrum[3] : MAT.platinum[2]));
    }

    // Distinct Variant Payloads
    if (b > 1 && b < trussBays - 1) {
      const cs = cos(a0), sn = -sin(a0), tx = -sn, tz = cs;

      // ALL THREE VAULTS carry inward optical crystal receivers & reserve chambers at bays 2, 6, 10 (-24°, 0°, +24°)!
      if (b === 2 || b === 6 || b === 10) {
        const yMax = variant === 0 ? 8.6 : 6.4;
        for (let gy = round(-yMax * res); gy <= round(yMax * res); gy++) {
          const dy = gy * vs;
          for (let gr = round(-4.8 * res); gr <= round(4.6 * res); gr++) {
            const dr = gr * vs;
            if (abs(dy) >= yMax - 0.6 && abs(dr) > 2.0) continue;
            if (abs(dr) >= 4.4 && abs(dy) > 4.4) continue;
            for (let gw = round(-2.0 * res); gw <= round(2.0 * res); gw++) {
              const w = gw * vs;
              if (abs(w) >= 1.6 && (abs(dy) > 4.4 || abs(dr) > 2.8)) continue;
              const isCore = abs(dy) <= (variant === 0 ? 3.8 : 2.6) && abs(dr) <= 1.8 && abs(w) <= 1.0;
              if (isCore && (abs(dy) >= 3.2 || abs(w) >= 0.8) && abs(dr) >= 1.5) continue;
              const px = cs * (R0 + dr) + tx * w - R0, pz = sn * (R0 + dr) + tz * w;
              let mat;
              if (isCore) mat = (abs(dy) < 0.8 && abs(dr) < 0.8) ? MAT.crucible[2] : MAT.crucible[1];
              else if (dr <= -4.2 && abs(dy) <= 2.0 && abs(w) < 0.6) mat = MAT.crystal[3];
              else if (abs(dy) >= yMax - 1.1) mat = MAT.electrum[4];
              else if (abs(w) >= 1.6) mat = MAT.platinum[3];
              else mat = basAt(round(px), round(dy), round(pz));
              g.setP(px, dy, pz, mat);
            }
          }
        }
      }

      // Variant 1: Resonator Vault — Harmonic Verdigris & Bronze Tuning Forks
      if (variant === 1 && b % 3 === 1) {
        for (let gy = round(-9.8 * res); gy <= round(9.8 * res); gy++) {
          const dy = gy * vs;
          for (let gr = round(-3.8 * res); gr <= round(3.8 * res); gr++) {
            const dr = gr * vs;
            if (abs(dy) <= 3.8 && abs(dr) <= 2.0) continue;
            if (abs(dy) > 5.8 && abs(dr) > 1.0) continue;
            const px = cs * (R0 + dr) - R0, pz = sn * (R0 + dr);
            const mat = abs(dy) >= 8.6 ? MAT.electrum[4]
                      : (abs(dy) >= 6.4 ? MAT.verdigris[3]
                      : (dr <= -3.3 ? MAT.electrum[3] : basAt(round(px), round(dy), round(pz))));
            g.setP(px, dy, pz, mat);
            if (abs(dy) <= 3.0 && abs(dr) >= 2.6 && abs(dr) <= 3.4) {
              g.setP(px + tx, dy, pz + tz, MAT.iron[2]);
              g.setP(px - tx, dy, pz - tz, MAT.iron[2]);
            }
          }
        }
      }

      // Variant 2: Observatory Vault — Pierced Sighting Arches & Platinum Declination Needles
      if (variant === 2 && b % 3 === 2) {
        for (let gy = round(-10.5 * res); gy <= round(10.5 * res); gy++) {
          const dy = gy * vs;
          for (let gr = round(-3.8 * res); gr <= round(3.8 * res); gr++) {
            const dr = gr * vs;
            if (abs(dy) <= 3.8 && abs(dr) <= 2.0) continue;
            if (abs(dy) > 5.0 && abs(dr) > 1.0) continue;
            if (abs(dy) > 7.8 && abs(dr) > 0.5) continue;
            const px = cs * (R0 + dr) - R0, pz = sn * (R0 + dr);
            const mat = abs(dy) >= 8.4 ? MAT.platinum[4]
                      : (abs(abs(dy) - 6.0) < 0.6 && abs(dr) < 0.5 ? MAT.slit[1]
                      : (abs(dr) >= 3.3 ? MAT.electrum[3] : basAt(round(px), round(dy), round(pz))));
            g.setP(px, dy, pz, mat);
          }
        }
      }
    }
  }

  // Twin Recessed Dorsal Launch Cradle Brackets at z = ±32 cradling the 2 stowed Auxiliary Stabilizer Drones!
  for (const sz of [-32.0, 32.0]) {
    const aBay = Math.asin(clamp(-sz / R0, -0.5, 0.5));
    const xBase = cos(aBay) * (R0 + 3.8) - R0;
    for (const sY of [-3.4, 3.4]) {
      drawStrutP(g, xBase, sY, sz - 2.0, xBase + 3.4, sY * 0.9, sz, 0.72, () => MAT.electrum[3]);
      drawStrutP(g, xBase, sY, sz + 2.0, xBase + 3.4, sY * 0.9, sz, 0.72, () => MAT.platinum[3]);
    }
  }
  return buildVoxelMesh(g, 4, true);
}

/** 6B. Sleek Chamfered Auxiliary Field Stabilizer Drone (Instanced 6x — 2 stowed on each Vault!)
    Consistent stepped-voxel horological craftsmanship on every face (ZERO boxy rear cube!).
    Stows cleanly in its Vault launch cradle when star is compact; undocks and flies inward
    to mid-latitude ±46° containment stations as the star swells into Rekindling & Instability! */
export function buildStabilizerDroneMesh(res = VOXEL_RES) {
  const g = createPhysGrid(14, 14, 14, 7, 7, 7, res);
  const vs = g.voxelSize;
  // Tapered double-conical octagonal obsidian-bronze-verdigris gimbal hull (-X star lens, +X tapered docking spire)
  for (let gx = round(-3.2 * res); gx <= round(3.2 * res); gx++) {
    const x = gx * vs;
    const hw = x < -2.2 ? 1.8 : x < -1.0 ? 2.5 : x < 1.2 ? 2.8 : x < 2.2 ? 2.0 : 1.15;
    for (let gy = round(-hw * res); gy <= round(hw * res); gy++) {
      const y = gy * vs;
      for (let gz = round(-hw * res); gz <= round(hw * res); gz++) {
        const z = gz * vs;
        const oct = max(max(abs(y), abs(z)), (abs(y) + abs(z)) * 0.72);
        if (oct > hw + 0.05) continue;
        // Carve recessed chamfer channels on the rear shoulder so silhouette reads sculpted from every angle!
        if (x >= 1.4 && abs(y) >= 1.2 && abs(z) >= 1.2) continue;
        const isLens = x <= -2.1 && abs(y) <= 1.2 && abs(z) <= 1.2;
        const isRearCore = x >= 2.2 && abs(y) <= 0.65 && abs(z) <= 0.65;
        const isBronzeRing = abs(x + 0.8) <= 0.55 || abs(x - 1.2) <= 0.55;
        const isRidge = (abs(y) <= 0.55 || abs(z) <= 0.55) && oct >= hw - 0.85;
        let mat;
        if (isLens) mat = (abs(y) < 0.6 && abs(z) < 0.6) ? MAT.conduit[2] : MAT.crystal[3];
        else if (isRearCore) mat = MAT.platinum[4];
        else if (isBronzeRing && oct >= hw - 0.9) mat = MAT.electrum[4];
        else if (isRidge && x > -2.0 && x < 2.0) mat = MAT.platinum[3];
        else if (abs(x) <= 0.55 && oct >= hw - 1.1) mat = MAT.verdigris[3];
        else mat = basAt(round(x), round(y), round(z));
        g.setP(x, y, z, mat);
      }
    }
  }
  // 3 Swept Magnetic-Baffle Caliper Prongs angled forward toward the swollen star (-X) + subtle aft stabilizer fins!
  for (let k = 0; k < 3; k++) {
    const a = k * (TAU / 3) + PI / 6;
    const cy = cos(a), cz = sin(a);
    drawStrutP(g, 0.4, cy * 2.2, cz * 2.2, -3.8, cy * 4.8, cz * 4.8, 0.68,
      (_x, _y, _z, t) => (t > 0.72 ? MAT.platinum[4] : t > 0.34 ? MAT.electrum[4] : MAT.iron[2]));
    g.setP(-4.2, cy * 5.0, cz * 5.0, MAT.conduit[2]);
    // Sleek small aft balance fins
    drawStrutP(g, 0.8, cy * 2.1, cz * 2.1, 2.4, cy * 2.9, cz * 2.9, 0.56,
      (_x, _y, _z, t) => (t > 0.5 ? MAT.electrum[3] : MAT.basalt[2]));
  }
  return buildVoxelMesh(g, 4, true);
}

/* ═══════════════════════════════════════════════════════════════════════════
   8 VARIED 3D DEEP-SPACE COSMOS LANDMARKS (1.0x remote scale; distinct histories)
   ═══════════════════════════════════════════════════════════════════════════ */

/** COSMOS 1: Pinpoint White Dwarf & Roche-Sheared Collector Ruin (Keplerian plane) */
export function buildCosmosWhiteDwarfDiskMesh() {
  const S = 132, SY = 24, H = S >> 1, HY = SY >> 1;
  const g = createVoxelGrid(S, SY, S, H, HY, H, 1.0);
  for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) {
    if (hypot(x, y, z) <= 1.9) g.set(x, y, z, MAT.dwarfCore[hypot(x, y, z) < 1.0 ? 2 : 1]);
  }
  const R = 36, nArc = 110;
  for (let i = 0; i <= nArc; i++) {
    const u = i / nArc, a = lerp(-0.52, 0.88, u), cs = cos(a), sn = -sin(a);
    const endKeep = min(u < 0.14 ? u / 0.14 : 1.0, u > 0.86 ? (1.0 - u) / 0.14 : 1.0);
    for (const sY of [-2, 2]) for (const dr of [-2, 2]) {
      if (endKeep < 1.0 && ((sY > 0 && dr > 0 && endKeep < 0.72) || (sY < 0 && dr < 0 && endKeep < 0.42))) continue;
      const X = round(cs * (R + dr)), Z = round(sn * (R + dr));
      g.set(X, sY, Z, (dr > 0 && i % 7 < 2) ? MAT.relicBronze[2] : relAt(X, sY, Z));
    }
    if (i % 10 === 0 && endKeep > 0.5) {
      for (let dy = -2; dy <= 2; dy++) { g.set(round(cs * (R - 2)), dy, round(sn * (R - 2)), MAT.relicDark[2]); g.set(round(cs * (R + 2)), dy, round(sn * (R + 2)), MAT.relicBronze[1]); }
      for (let dr = -2; dr <= 2; dr++) { g.set(round(cs * (R + dr)), 2, round(sn * (R + dr)), MAT.relicDark[2]); g.set(round(cs * (R + dr)), -2, round(sn * (R + dr)), MAT.relicDark[1]); }
    }
  }
  const chunks = [
    { a0: 1.06, a1: 1.42, R: 37.5, y: 0.6, thick: 2 },
    { a0: 1.62, a1: 1.88, R: 39.0, y: 1.1, thick: 1 },
    { a0: 2.18, a1: 2.38, R: 35.0, y: -0.9, thick: 1 },
    { a0: -0.74, a1: -1.16, R: 35.2, y: -0.6, thick: 2 }
  ];
  for (const ch of chunks) {
    for (let i = 0; i <= 26; i++) {
      const a = lerp(ch.a0, ch.a1, i / 26), cs = cos(a), sn = -sin(a);
      for (let dy = -ch.thick; dy <= ch.thick; dy += max(1, ch.thick)) {
        for (const dr of [-1, 1]) g.set(round(cs * (ch.R + dr)), round(ch.y + dy), round(sn * (ch.R + dr)), i % 6 === 0 ? MAT.relicBronze[1] : MAT.relicDark[2]);
      }
    }
  }
  for (let i = 0; i < 240; i++) {
    const a = (i / 240) * TAU, ecc = 1.0 + 0.08 * cos(a - 0.2);
    const r = (36.5 * ecc) + (hash3(i, 7, 3) - 0.5) * ((a > -0.5 && a < 1.0) ? 2.5 : 6.0);
    const yy = round((hash3(i, 11, 5) - 0.5) * 1.6);
    if (hash3(i, 19, 2) > 0.36) g.set(round(cos(a) * r), yy, round(-sin(a) * r), i % 11 === 0 ? MAT.relicBronze[0] : dustAt(i, yy, 0));
  }
  return buildVoxelMesh(g, 0, true);
}

/** COSMOS 2: Cooling Iron-Cinder Star with Collapsed Meridional Cradle */
export function buildCosmosDeadCageMesh() {
  const S = 104, SY = 104, H = S >> 1, HY = SY >> 1;
  const g = createVoxelGrid(S, SY, S, H, HY, H, 1.0);
  for (let y = -5; y <= 5; y++) for (let z = -5; z <= 5; z++) for (let x = -5; x <= 5; x++) {
    const r = hypot(x, y, z);
    if (r > 5.4 || r < 3.0) continue;
    const n = fbm3((x + 14) * 0.28, (y + 14) * 0.28, (z + 14) * 0.28, 2);
    const rift = abs(x * 0.45 - y * 0.72 + z * 0.52 - (n - 0.5) * 3.8);
    g.set(x, y, z, rift < 0.65 && n > 0.50 ? MAT.cinderCore[2] : (rift < 1.15 ? MAT.cinderCore[0] : MAT.relicDark[0]));
  }
  const R = 33;
  for (let i = 0; i <= 110; i++) {
    const u = i / 110, lat = lerp(-1.12, 1.24, u), cL = cos(lat), sL = sin(lat);
    for (const az of [-0.17, 0.17]) {
      if (u < 0.12 && az > 0) continue;
      for (const dr of [-1, 1]) {
        const rr = R + dr;
        g.set(round(cos(az) * cL * rr), round(sL * rr), round(-sin(az) * cL * rr), (dr > 0 && i % 8 === 0) ? MAT.relicBronze[2] : relAt(i, round(sL * rr), 0));
      }
    }
    if (i % 10 === 0 && u > 0.12 && u < 0.94) {
      drawStrutP(g, cos(-0.17) * cL * R, sL * R, -sin(-0.17) * cL * R, cos(0.17) * cL * R, sL * R, -sin(0.17) * cL * R, 0.75, () => MAT.relicDark[2]);
    }
  }
  for (let i = 0; i < 92; i++) {
    const a = (i / 92) * TAU;
    if (a > 2.2 && a < 3.6) continue;
    const cx = cos(a) * 14, cz = -sin(a) * 14, yTilt = 31 + cx * 0.34;
    g.set(round(cx + 3), round(yTilt), round(cz), i % 6 === 0 ? MAT.relicBronze[2] : MAT.relicDark[2]);
    g.set(round(cx + 3), round(yTilt + 1), round(cz), MAT.relicDark[1]);
  }
  for (let i = 0; i <= 50; i++) {
    const u = i / 50, lat = lerp(0.08, 1.05, u), rFall = lerp(24.5, 29.0, u);
    const X = round(-rFall * cos(lat) + 3), Y = round(rFall * sin(lat) - 4);
    g.set(X, Y, -2, MAT.relicDark[2]);
    g.set(X, Y,  2, i % 6 === 0 ? MAT.relicBronze[2] : MAT.relicDark[1]);
  }
  return buildVoxelMesh(g, 0, true);
}

/** COSMOS 3: Shattered Ancient Dyson Lattice & Remote Pulsar Spark (failed ancient machinery — ZERO planets!) */
export function buildCosmosShatteredLatticeMesh() {
  const S = 112, SY = 96, H = S >> 1, HY = SY >> 1;
  const g = createVoxelGrid(S, SY, S, H, HY, H, 1.0);
  // Pinpoint pale-blue neutron/pulsar spark at core
  for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) {
    const r = hypot(x, y, z);
    if (r <= 2.1) g.set(x, y, z, MAT.dwarfCore[r < 1.1 ? 2 : 1]);
  }
  // Fractured 3D geodesic containment ribs (broken octahedral megastructure skeleton!)
  const R = 34;
  const arcs = [
    { a0: -0.95, a1: 0.55, tiltX: 0.35, tiltZ: 0.25 },
    { a0: 1.45,  a1: 2.85, tiltX: -0.62, tiltZ: 0.48 },
    { a0: -2.65, a1: -1.45, tiltX: 1.05, tiltZ: -0.35 }
  ];
  for (let ai = 0; ai < arcs.length; ai++) {
    const ar = arcs[ai];
    for (let i = 0; i <= 76; i++) {
      const u = i / 76, a = lerp(ar.a0, ar.a1, u);
      const x0 = cos(a) * R, z0 = -sin(a) * R;
      const y1 = z0 * sin(ar.tiltX), z1 = z0 * cos(ar.tiltX);
      const x2 = x0 * cos(ar.tiltZ) - y1 * sin(ar.tiltZ), y2 = x0 * sin(ar.tiltZ) + y1 * cos(ar.tiltZ);
      const X = round(x2), Y = round(y2), Z = round(z1);
      g.set(X, Y, Z, (i % 7 === 0) ? MAT.relicBronze[2] : MAT.relicDark[2]);
      if (u > 0.14 && u < 0.86) {
        g.set(X, Y + 2, Z, MAT.relicDark[1]);
        if (i % 9 === 0) drawStrutP(g, X, Y, Z, X * 0.86, Y * 0.86, Z * 0.86, 0.72, () => MAT.relicBronze[1]);
      }
    }
  }
  // Drifting shattered hull shards & broken girder fragments in coherent radial wake
  for (let i = 0; i < 110; i++) {
    const a = (i / 110) * TAU * 1.7 + 0.3;
    const elev = (hash3(i, 7, 13) - 0.5) * 1.4;
    const rr = 26 + hash3(i, 3, 19) * 24;
    const x = round(cos(a) * cos(elev) * rr);
    const y = round(sin(elev) * rr);
    const z = round(-sin(a) * cos(elev) * rr);
    g.set(x, y, z, i % 9 === 0 ? MAT.relicBronze[1] : dustAt(x, y, z));
    if (i % 13 === 0) g.set(x + 1, y, z, MAT.relicDark[2]);
  }
  return buildVoxelMesh(g, 0, true);
}

/** COSMOS 4: Intact Ancient Dormant Relay Obelisk (surviving UNBROKEN technology in deep space!) */
export function buildCosmosIntactBeaconMesh() {
  const g = createVoxelGrid(34, 96, 34, 17, 48, 17, 1.0);
  for (let y = -42; y <= 42; y++) {
    const ay = abs(y) / 42.0;
    const w = lerp(5.2, 1.2, pow(ay, 1.15));
    const hw = ceil(w);
    for (let z = -hw; z <= hw; z++) {
      for (let x = -hw; x <= hw; x++) {
        if (abs(x) + abs(z) > w * 1.45) continue;
        // Pierced axial resonance eye at center (y ∈ [-8..+8])
        if (abs(y) <= 7 && abs(x) <= 1 && abs(z) <= 1) {
          if (x === 0 && z === 0 && abs(y) <= 4) g.set(0, y, 0, MAT.beaconLight[abs(y) <= 2 ? 1 : 0]);
          continue;
        }
        const isCollar = abs(y) === 12 || abs(y) === 24 || abs(y) === 34;
        const isEdge = abs(x) === hw || abs(z) === hw;
        const mat = isCollar ? MAT.relicBronze[2]
                  : (abs(y) > 37 ? MAT.platinum[3]
                  : (isEdge ? MAT.relicDark[2] : relAt(x, y, z)));
        g.set(x, y, z, mat);
      }
    }
  }
  // Twin delicate intact horizontal stabilizer rings around the obelisk waist
  for (const ry of [-12, 12]) {
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * TAU;
      g.set(round(cos(a) * 12), ry, round(-sin(a) * 12), i % 8 === 0 ? MAT.relicBronze[2] : MAT.relicDark[2]);
    }
    for (let k = 0; k < 4; k++) {
      const a = k * (PI / 2);
      drawStrutP(g, cos(a) * 4, ry, -sin(a) * 4, cos(a) * 12, ry, -sin(a) * 12, 0.65, () => MAT.relicBronze[1]);
    }
  }
  return buildVoxelMesh(g, 0, true);
}

/** COSMOS 5: Fractured Ancient Orbital Harvester Ring & Trailing Broken Debris Wake */
export function buildCosmosHarvesterWreckMesh() {
  const S = 104, SY = 48, H = S >> 1, HY = SY >> 1;
  const g = createVoxelGrid(S, SY, S, H, HY, H, 1.0);
  // Sundered heavy bronze-and-obsidian half-arc of a broken ancient harvester ring
  const R = 32;
  for (let i = 0; i <= 96; i++) {
    const u = i / 96, a = lerp(-1.15, 0.95, u), cs = cos(a), sn = -sin(a);
    const intact = min(u / 0.14, (1 - u) / 0.14);
    for (const sY of [-3, 3]) {
      for (const dr of [-2, 2]) {
        if (intact < 1.0 && ((sY > 0 && dr < 0 && intact < 0.6) || (sY < 0 && dr > 0 && intact < 0.35))) continue;
        const X = round(cs * (R + dr) - 8), Z = round(sn * (R + dr));
        g.set(X, sY, Z, (dr > 0 && i % 6 === 0) ? MAT.relicBronze[2] : relAt(X, sY, Z));
      }
    }
    if (i % 10 === 0 && intact > 0.4) {
      drawStrutP(g, cs * (R - 2) - 8, -3, sn * (R - 2), cs * (R + 2) - 8, 3, sn * (R + 2), 0.72, () => MAT.relicDark[2]);
    }
  }
  // Snapped radiator fins & trailing dark metallic slag drifting along the fractured shear vector
  for (let i = 0; i < 120; i++) {
    const a = lerp(1.05, TAU - 1.25, i / 120);
    const rr = R + (hash3(i, 7, 3) - 0.5) * 9.5;
    const yy = round((hash3(i, 13, 5) - 0.5) * 5.0);
    if (hash3(i, 2, 11) > 0.36) g.set(round(cos(a) * rr - 8), yy, round(-sin(a) * rr), i % 8 === 0 ? MAT.relicBronze[1] : dustAt(i, yy, 0));
  }
  return buildVoxelMesh(g, 0, true);
}

/** COSMOS 6: Distant Remnant Binary Stellar Pair (Amber Sub-Dwarf + Dense Blue-White Companion) */
export function buildCosmosBinaryPairMesh() {
  const g = createVoxelGrid(96, 32, 48, 48, 16, 24, 1.0);
  // Primary: dim cooling amber sub-dwarf at x = -18 (R = 6.8)
  for (let y = -7; y <= 7; y++) for (let z = -7; z <= 7; z++) for (let x = -7; x <= 7; x++) {
    const r = hypot(x, y, z);
    if (r > 6.8 || r < 4.5) continue;
    const n = fbm3((x + 10) * 0.3, (y + 10) * 0.3, (z + 10) * 0.3, 2);
    g.set(x - 18, y, z, MAT.amberDwarf[clamp(floor(n * 3.0), 0, 2)]);
  }
  // Companion: tiny dense hot blue-white dwarf at x = +26 (R = 2.6)
  for (let y = -3; y <= 3; y++) for (let z = -3; z <= 3; z++) for (let x = -3; x <= 3; x++) {
    const r = hypot(x, y, z);
    if (r <= 2.6) g.set(x + 26, y, z, MAT.dwarfCore[r < 1.3 ? 2 : 1]);
  }
  // Subtle Roche accretion stream wisp between the binary pair
  for (let i = 0; i < 60; i++) {
    const t = i / 60;
    const px = lerp(-10, 22, t);
    const pz = sin(t * PI) * 5.2 + (hash3(i, 3, 7) - 0.5) * 1.8;
    const py = (hash3(i, 9, 2) - 0.5) * 1.5;
    if (hash3(i, 5, 11) > 0.38) g.set(round(px), round(py), round(pz), t > 0.65 ? MAT.exoRing[3] : MAT.relicDust[2]);
  }
  return buildVoxelMesh(g, 0, true);
}

/** COSMOS 7: Severed Crescent Vault Hulk & Co-Moving Broken Rib Wake */
export function buildCosmosVaultHulkMesh() {
  const S = 96, SY = 36, H = S >> 1, HY = SY >> 1;
  const g = createVoxelGrid(S, SY, S, H, HY, H, 1.0);
  const R = 38;
  for (let i = 0; i <= 92; i++) {
    const u = i / 92, a = lerp(-0.52, 0.52, u), cs = cos(a), sn = -sin(a);
    const edge = min(u / 0.16, (1.0 - u) / 0.16);
    for (const sY of [-5, 5]) for (const dr of [-3, 3]) {
      if (edge < 1.0 && ((sY > 0 && dr < 0 && edge < 0.65) || (sY < 0 && dr > 0 && edge < 0.38))) continue;
      const X = round(cs * (R + dr) - 24), Z = round(sn * (R + dr));
      g.set(X, sY, Z, dr > 0 && i % 6 < 2 ? MAT.relicBronze[2] : relAt(X, sY, Z));
      g.set(X, sY - Math.sign(sY), Z, MAT.relicDark[1]);
    }
    if (i % 10 === 0 && edge > 0.45) {
      drawStrutP(g, cs * (R - 3) - 24, -5, sn * (R - 3), cs * (R + 3) - 24, 5, sn * (R + 3), 0.80, () => MAT.relicDark[2]);
    }
  }
  for (const [px, py, pz, w, h] of [[16, 5, 14, 4, 2], [24, -3, 19, 3, 2], [11, -7, -15, 3, 1], [32, 2, 24, 2, 1]]) {
    for (let dx = -w; dx <= w; dx++) for (let dy = -h; dy <= h; dy++) {
      g.set(px + dx, py + dy, pz, (dx === 0 && dy === 0) ? MAT.relicBronze[1] : MAT.relicDark[2]);
    }
  }
  return buildVoxelMesh(g, 0, true);
}

/** COSMOS 8: Hollowed Carbonaceous Asteroid Quarry & Still-Clamped Ancient Extraction Frame */
export function buildCosmosAsteroidQuarryMesh() {
  const g = createVoxelGrid(68, 54, 68, 34, 27, 34, 1.0);
  // Lumpy dark carbonaceous asteroid with an excavated terraced core trench
  for (let y = -15; y <= 15; y++) for (let z = -18; z <= 18; z++) for (let x = -18; x <= 18; x++) {
    const n = fbm3((x + 40) * 0.12, (y + 40) * 0.14, (z + 40) * 0.12, 3);
    const r = hypot(x * 0.88, y * 1.12, z * 0.94);
    if (r > 13.5 + (n - 0.5) * 6.5 || r < 6.0) continue;
    // Excavated planar quarry channel cut cleanly through center
    if (abs(y) < 3.5 && abs(z) < 5.5 && x > -2) continue;
    g.set(x, y, z, dustAt(x, y, z));
  }
  // Intact weathered bronze & iron mooring frame still clamped around the quarry!
  for (let i = 0; i < 84; i++) {
    const a = (i / 84) * TAU;
    const X = round(cos(a) * 23), Z = round(-sin(a) * 23);
    g.set(X, -2, Z, i % 6 === 0 ? MAT.relicBronze[2] : MAT.relicDark[2]);
    g.set(X,  2, Z, i % 6 === 0 ? MAT.relicBronze[1] : MAT.relicDark[1]);
  }
  for (let k = 0; k < 4; k++) {
    const a = k * (PI / 2) + 0.4;
    drawStrutP(g, cos(a) * 12, 0, -sin(a) * 12, cos(a) * 23, 0, -sin(a) * 23, 0.85, () => MAT.relicBronze[2]);
  }
  return buildVoxelMesh(g, 0, true);
}

/** Ordered list of chunkable mesh-build jobs so browser startup stays responsive! */
export function getMeshBuildJobs(res = VOXEL_RES) {
  if (res > MAX_ALLOWED_VOXEL_RES + 1e-9 || res <= 0) {
    throw new Error(`Requested voxel resolution ${res} exceeds strict ceiling ${MAX_ALLOWED_VOXEL_RES}`);
  }
  return [
    ['star',                 () => buildStarMesh(res),                'Sculpting captive star photosphere'],
    ['vesselRib',            () => buildVesselRibMesh(res),           'Carving meridian staves'],
    ['vesselCrown',          () => buildVesselCrownMesh(res),         'Machining north polar collar'],
    ['vesselKeel',           () => buildVesselKeelMesh(res),          'Machining south polar collar'],
    ['vesselWing',           () => buildVesselWingMesh(res),          'Sculpting 3D harmonic field vanes'],
    ['ringInnerSector',      () => buildRingInnerSectorMesh(res),     'Forging split inner ring sectors'],
    ['ringCarrierSector',    () => buildRingCarrierSectorMesh(res),   'Forging split carrier track sectors'],
    ['shuttle',              () => buildShuttleMesh(res),             'Assembling relay shuttles'],
    ['colChassis',           () => buildCollectorChassisMesh(res),    'Machining collector collimators'],
    ['colBladeInner',        () => buildCollectorBladeInnerMesh(res), 'Cutting inner prism shutters'],
    ['colBladeOuter',        () => buildCollectorBladeOuterMesh(res), 'Forging outer armored petals'],
    ['polarLoom',            () => buildPolarLoomMesh(res),           'Constructing polar astrolabe looms'],
    ['vaultA',                 () => buildVaultArcMesh(0, res),         'Constructing crucible vault'],
    ['vaultB',                 () => buildVaultArcMesh(1, res),         'Constructing resonator vault'],
    ['vaultC',                 () => buildVaultArcMesh(2, res),         'Constructing observatory vault'],
    ['stabilizerDrone',        () => buildStabilizerDroneMesh(res),     'Stowing auxiliary stabilizer drones'],
    ['cosmosWhiteDwarfDisk',   () => buildCosmosWhiteDwarfDiskMesh(),     'Charting distant white-dwarf ruin'],
    ['cosmosDeadCage',         () => buildCosmosDeadCageMesh(),           'Charting failed predecessor cradle'],
    ['cosmosShatteredLattice', () => buildCosmosShatteredLatticeMesh(),   'Charting shattered Dyson lattice'],
    ['cosmosIntactBeacon',     () => buildCosmosIntactBeaconMesh(),       'Charting remote relay obelisk'],
    ['cosmosHarvesterWreck',   () => buildCosmosHarvesterWreckMesh(),     'Charting fractured harvester wreck'],
    ['cosmosBinaryPair',       () => buildCosmosBinaryPairMesh(),         'Charting distant binary stars'],
    ['cosmosVaultHulk',        () => buildCosmosVaultHulkMesh(),          'Charting severed vault hull'],
    ['cosmosAsteroidQuarry',   () => buildCosmosAsteroidQuarryMesh(),     'Charting abandoned quarry cradle']
  ];
}

export function buildAllMeshes(res = VOXEL_RES) {
  const t0 = performance.now();
  const meshes = {};
  let templateVoxels = 0, templateTris = 0;
  for (const [key, fn] of getMeshBuildJobs(res)) {
    const m = fn();
    meshes[key] = m;
    templateVoxels += m.voxels;
    templateTris += m.tris;
  }
  return { meshes, res, voxelSize: 1.0 / res, buildMs: performance.now() - t0, templateVoxels, templateTris };
}
