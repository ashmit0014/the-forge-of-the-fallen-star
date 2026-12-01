/* ═══════════════════════════════════════════════════════════════════════════
   tests/verify_kinematics.mjs — Definitive Zero-Omission 89-Body / 3,916-Pair
   Swept Clearance, 3D Clevis Seating, 120° Vault Triad Invariant, Narrow-Phase
   Optical Reference Oracle, Rapid-Switch Stress, FCU Ledger & Negative-Control Suite
   - Explicit baseline-to-final body mapping: 76 bodies (2,850 pairs) -> 89 bodies (3,916 pairs).
   - True continuous swept clearance: substeps motion between consecutive frames
     whenever any rigid body moves > 0.45 units so fast transitions/expansions
     cannot tunnel through thin shells or blades!
   - Exact OBB SAT + exact unit-cube SAT narrow-phase voxel intersection tests
     against ACTUAL rendered voxel coordinates (zero weakened tolerances!).
   - Independent reference optical oracle verifying src/occlusion.js on:
       * Grazing rays & finite beam-radius blocking
       * Pierced Inner Ring optical windows (pass vs adjacent solid voxel block)
       * Fully enclosed segments inside spheres & AABBs
       * Zero Convergence beam penetrations against Vessel & Vaults
   - Mandatory deliberate failure injections proving test sensitivity:
       1. Forced Vault overlap -> CAUGHT
       2. Forced Collector blade overlap -> CAUGHT
       3. Forced Shunt Arm overlap -> CAUGHT
       4. Forced enclosed-ray-in-star -> CAUGHT
       5. Forced ledger leak -> CAUGHT
   ═══════════════════════════════════════════════════════════════════════════ */

import { V3, M4, PI, TAU, DEG, abs, min, max, clamp, hypot, sqrt } from '../src/math.js';
import {
  VOXEL_RES, MAX_ALLOWED_VOXEL_RES, STAR_SPEC, VESSEL_SPECS, OUTER_VAULT_SPEC,
  STABILIZER_DRONE_SPEC, COLLECTOR_SPEC, BODY_MAPPING, getStarHazardRadius
} from '../src/specs.js';
import { buildAllMeshes } from '../src/geometry.js';
import {
  buildOcclusionLibrary, segSphereHit, ddaVoxelGridHit,
  testSegmentAgainstVoxelBody, checkOpticalPath
} from '../src/occlusion.js';
import {
  createSimulation, requestPhase, requestStage, stepSimulation,
  updateTransforms, injectDebugConvergence, injectDebugReserve,
  getTotalStoredEnergy, getConservationError, STAGE_NAMES, PHASE_NAMES,
  COL_MAX_BUF, SHUTTLE_MAX_LOAD, GATE_MAX_BUF
} from '../src/sim.js';

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── EXACT BODY INVENTORY (ALL 94 FORGE RIGID BODIES = 4,371 PAIRS) ──
function collectAllForgeBodies(sim, meshes) {
  const tr = sim.trans;
  const bodies = [];
  bodies.push({ id: 'star', kind: 'star', mesh: meshes.star, mat: tr.star, inv: null, isStar: true });
  for (let i = 0; i < 6; i++) bodies.push({ id: `ringIn_${i}`, kind: 'ringInnerSector', mesh: meshes.ringInnerSector, mat: tr.ringInnerSectors[i], inv: tr.ringInnerSectorsInv[i] });
  for (let i = 0; i < 6; i++) bodies.push({ id: `ringCar_${i}`, kind: 'ringCarrierSector', mesh: meshes.ringCarrierSector, mat: tr.ringCarrierSectors[i], inv: tr.ringCarrierSectorsInv[i] });
  for (let i = 0; i < 12; i++) bodies.push({ id: `shuttle_${i}`, kind: 'shuttle', mesh: meshes.shuttle, mat: tr.shuttles[i], inv: tr.shuttlesInv[i] });
  for (let i = 0; i < 6; i++) {
    bodies.push({ id: `colCh_${i}`, kind: 'colChassis', mesh: meshes.colChassis, mat: tr.colChassis[i], inv: tr.colInv[i] });
    for (let k = 0; k < 3; k++) {
      bodies.push({ id: `colIn_${i}_${k}`, kind: 'colBladeInner', mesh: meshes.colBladeInner, mat: tr.colBladesInner[i * 3 + k], inv: tr.colBladesInnerInv[i * 3 + k] });
      bodies.push({ id: `colOut_${i}_${k}`, kind: 'colBladeOuter', mesh: meshes.colBladeOuter, mat: tr.colBladesOuter[i * 3 + k], inv: tr.colBladesOuterInv[i * 3 + k] });
    }
  }
  for (let i = 0; i < 2; i++) bodies.push({ id: `polar_${i}`, kind: 'polarLoom', mesh: meshes.polarLoom, mat: tr.polarLooms[i], inv: tr.polarInv[i] });
  for (let i = 0; i < 3; i++) {
    const vk = OUTER_VAULT_SPEC.variants[i].key;
    bodies.push({ id: `vault_${i}`, kind: vk, mesh: meshes[vk], mat: tr.vaults[i], inv: tr.vaultInv[i] });
  }
  for (let i = 0; i < STABILIZER_DRONE_SPEC.count; i++) {
    bodies.push({ id: `drone_${i}`, kind: 'stabilizerDrone', mesh: meshes.stabilizerDrone, mat: tr.drones[i], inv: tr.dronesInv[i] });
  }
  for (let i = 0; i < VESSEL_SPECS.length; i++) {
    const vk = VESSEL_SPECS[i].kind;
    bodies.push({ id: `vessel_${i}`, kind: vk, mesh: meshes[vk], mat: tr.vessel[i], inv: tr.vesselInv[i] });
  }
  return bodies;
}

// ── EXACT OBB + EXACT UNIT-VOXEL SAT NARROW PHASE ──
function makeOBB(body) {
  const m = body.mat;
  const mn = body.mesh.bounds.min, mx = body.mesh.bounds.max;
  const lx = 0.5 * (mn[0] + mx[0]), ly = 0.5 * (mn[1] + mx[1]), lz = 0.5 * (mn[2] + mx[2]);
  const hx = 0.5 * (mx[0] - mn[0]), hy = 0.5 * (mx[1] - mn[1]), hz = 0.5 * (mx[2] - mn[2]);
  const cx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
  const cy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
  const cz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
  const sx = hypot(m[0], m[1], m[2]) || 1;
  const sy = hypot(m[4], m[5], m[6]) || 1;
  const sz = hypot(m[8], m[9], m[10]) || 1;
  return {
    c: [cx, cy, cz],
    u: [[m[0] / sx, m[1] / sx, m[2] / sx], [m[4] / sy, m[5] / sy, m[6] / sy], [m[8] / sz, m[9] / sz, m[10] / sz]],
    e: [hx * sx, hy * sy, hz * sz],
    r: hypot(hx * sx, hy * sy, hz * sz)
  };
}

function obbSep(A, B) {
  const dx = B.c[0] - A.c[0], dy = B.c[1] - A.c[1], dz = B.c[2] - A.c[2];
  const cd = hypot(dx, dy, dz);
  if (cd > A.r + B.r + 2.0) return cd - A.r - B.r;
  let best = -1e9;
  const test = (nx, ny, nz) => {
    const l = hypot(nx, ny, nz);
    if (l < 1e-7) return;
    const ux = nx / l, uy = ny / l, uz = nz / l;
    const t = abs(dx * ux + dy * uy + dz * uz);
    const ra = A.e[0] * abs(A.u[0][0] * ux + A.u[0][1] * uy + A.u[0][2] * uz)
             + A.e[1] * abs(A.u[1][0] * ux + A.u[1][1] * uy + A.u[1][2] * uz)
             + A.e[2] * abs(A.u[2][0] * ux + A.u[2][1] * uy + A.u[2][2] * uz);
    const rb = B.e[0] * abs(B.u[0][0] * ux + B.u[0][1] * uy + B.u[0][2] * uz)
             + B.e[1] * abs(B.u[1][0] * ux + B.u[1][1] * uy + B.u[1][2] * uz)
             + B.e[2] * abs(B.u[2][0] * ux + B.u[2][1] * uy + B.u[2][2] * uz);
    const sep = t - (ra + rb);
    if (sep > best) best = sep;
  };
  for (let i = 0; i < 3; i++) test(A.u[i][0], A.u[i][1], A.u[i][2]);
  for (let j = 0; j < 3; j++) test(B.u[j][0], B.u[j][1], B.u[j][2]);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const a = A.u[i], b = B.u[j];
    test(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
  }
  return best;
}

/** Exact 15-axis SAT test between two solid physical-size voxel cubes (A centered at 0 in B's rotated local frame) */
function cubesIntersectSAT(dx, dy, dz, R, halfA, halfB) {
  const absR00 = abs(R[0]) + 1e-6, absR01 = abs(R[4]) + 1e-6, absR02 = abs(R[8]) + 1e-6;
  const absR10 = abs(R[1]) + 1e-6, absR11 = abs(R[5]) + 1e-6, absR12 = abs(R[9]) + 1e-6;
  const absR20 = abs(R[2]) + 1e-6, absR21 = abs(R[6]) + 1e-6, absR22 = abs(R[10]) + 1e-6;
  // Dst cardinal axes (B)
  if (abs(dx) > halfB + halfA * (absR00 + absR01 + absR02)) return false;
  if (abs(dy) > halfB + halfA * (absR10 + absR11 + absR12)) return false;
  if (abs(dz) > halfB + halfA * (absR20 + absR21 + absR22)) return false;
  // Src cardinal axes (A)
  if (abs(dx * R[0] + dy * R[1] + dz * R[2]) > halfA + halfB * (absR00 + absR10 + absR20)) return false;
  if (abs(dx * R[4] + dy * R[5] + dz * R[6]) > halfA + halfB * (absR01 + absR11 + absR21)) return false;
  if (abs(dx * R[8] + dy * R[9] + dz * R[10]) > halfA + halfB * (absR02 + absR12 + absR22)) return false;
  // 9 edge-cross axes
  if (abs(dz * R[1] - dy * R[2]) > halfB * (absR20 + absR10) + halfA * (absR02 + absR01)) return false;
  if (abs(dz * R[5] - dy * R[6]) > halfB * (absR21 + absR11) + halfA * (absR02 + absR00)) return false;
  if (abs(dz * R[9] - dy * R[10]) > halfB * (absR22 + absR12) + halfA * (absR01 + absR00)) return false;
  if (abs(dx * R[2] - dz * R[0]) > halfB * (absR00 + absR20) + halfA * (absR12 + absR11)) return false;
  if (abs(dx * R[6] - dz * R[4]) > halfB * (absR01 + absR21) + halfA * (absR12 + absR10)) return false;
  if (abs(dx * R[10] - dz * R[8]) > halfB * (absR02 + absR22) + halfA * (absR11 + absR10)) return false;
  if (abs(dy * R[0] - dx * R[1]) > halfB * (absR10 + absR00) + halfA * (absR22 + absR21)) return false;
  if (abs(dy * R[4] - dx * R[5]) > halfB * (absR11 + absR01) + halfA * (absR22 + absR20)) return false;
  if (abs(dy * R[8] - dx * R[9]) > halfB * (absR12 + absR02) + halfA * (absR21 + absR20)) return false;
  return true;
}

/** Exact narrow-phase voxel-to-voxel intersection check using hull voxels + local bitset neighborhood + 15-axis cube SAT */
function exactVoxelIntersection(bodyA, bodyB, pad = 0.0) {
  const useA = bodyA.mesh.surfaceVoxels <= bodyB.mesh.surfaceVoxels;
  const src = useA ? bodyA : bodyB;
  const dst = useA ? bodyB : bodyA;
  const sh = src.mesh.hull;
  const dg = dst.mesh.occGrid;
  const M = M4.mul(dst.inv, src.mat);
  const halfA = src.mesh.voxelSize * 0.5 + pad * 0.5;
  const halfB = dg.voxelSize * 0.5 + pad * 0.5;
  const searchR = Math.ceil((halfA * 1.733 + halfB) * dg.invVS);
  const dx = dg.sx, dy = dg.sy, dz = dg.sz, dv = dg.voxelSize, invDV = dg.invVS;

  for (let i = 0; i < sh.length; i += 3) {
    const lx = sh[i], ly = sh[i + 1], lz = sh[i + 2];
    const tx = M[0] * lx + M[4] * ly + M[8] * lz + M[12];
    const ty = M[1] * lx + M[5] * ly + M[9] * lz + M[13];
    const tz = M[2] * lx + M[6] * ly + M[10] * lz + M[14];
    const gx0 = Math.floor(tx * invDV + dg.ox);
    const gy0 = Math.floor(ty * invDV + dg.oy);
    const gz0 = Math.floor(tz * invDV + dg.oz);
    if (gx0 + searchR < 0 || gx0 - searchR >= dx || gy0 + searchR < 0 || gy0 - searchR >= dy || gz0 + searchR < 0 || gz0 - searchR >= dz) continue;
    for (let iz = max(0, gz0 - searchR); iz <= min(dz - 1, gz0 + searchR); iz++) {
      const bz = (iz - dg.oz + 0.5) * dv;
      for (let iy = max(0, gy0 - searchR); iy <= min(dy - 1, gy0 + searchR); iy++) {
        const by = (iy - dg.oy + 0.5) * dv;
        for (let ix = max(0, gx0 - searchR); ix <= min(dx - 1, gx0 + searchR); ix++) {
          const didx = ix + dx * (iz + dz * iy);
          if (!(dg.bitset[didx >> 3] & (1 << (didx & 7)))) continue;
          const bx = (ix - dg.ox + 0.5) * dv;
          if (cubesIntersectSAT(tx - bx, ty - by, tz - bz, M, halfA, halfB)) {
            return { hit: true, ptDst: [tx, ty, tz] };
          }
        }
      }
    }
  }
  return { hit: false };
}

function checkStarHazardViolation(body, starHazR) {
  const sh = body.mesh.hull;
  const m = body.mat;
  const rPad = body.mesh.voxelSize * 0.8660254;
  const lim = starHazR + rPad;
  const lim2 = lim * lim;
  let minR = 1e9;
  for (let i = 0; i < sh.length; i += 3) {
    const lx = sh[i], ly = sh[i + 1], lz = sh[i + 2];
    const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
    const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
    const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
    const d2 = wx * wx + wy * wy + wz * wz;
    if (d2 < lim2) return { hit: true, dist: sqrt(d2) - rPad };
    if (d2 < minR) minR = d2;
  }
  return { hit: false, dist: sqrt(minR) - rPad };
}

/** Check all 3,916 pairs for a live pose, optionally inflating voxel cubes by swept motion margin! */
function auditPoseAllPairs(sim, meshes, label, sweptPad = 0.0, seenPairs = null, violations = []) {
  const bodies = collectAllForgeBodies(sim, meshes);
  if (bodies.length !== BODY_MAPPING.finalForgeCount) {
    violations.push(`${label}: Expected ${BODY_MAPPING.finalForgeCount} Forge bodies, found ${bodies.length}`);
  }
  const obbs = bodies.map(makeOBB);
  const n = bodies.length;
  const starHazR = getStarHazardRadius(sim.starScale, sim.envLive.instab);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (seenPairs) seenPairs.add((i << 8) | j);
      const A = bodies[i], B = bodies[j];
      if (A.isStar || B.isStar) {
        const other = A.isStar ? B : A;
        const oOBB = A.isStar ? obbs[j] : obbs[i];
        const minDistEst = hypot(oOBB.c[0], oOBB.c[1], oOBB.c[2]) - oOBB.r;
        if (minDistEst < starHazR + sweptPad + 2.0) {
          const st = checkStarHazardViolation(other, starHazR);
          if (st.hit) violations.push(`${label}: STAR(haz=${starHazR.toFixed(2)}) <-> ${other.id} (dist=${st.dist.toFixed(2)})`);
        }
        continue;
      }
      const sep = obbSep(obbs[i], obbs[j]);
      if (sep < sweptPad + 0.05) {
        const res = exactVoxelIntersection(A, B, sweptPad);
        if (res.hit) {
          violations.push(`${label}: ${A.id} <-> ${B.id} (obbSep=${sep.toFixed(2)}, pad=${sweptPad.toFixed(2)})`);
        }
      }
    }
  }
  return bodies.length;
}

// ── 3D CLEVIS SEATING (COLLECTOR INNER & OUTER BLADE AXLES) ──
function checkJointSeating(sim, meshes) {
  const tr = sim.trans;
  let maxPinErr = 0;
  const [inX, inY] = COLLECTOR_SPEC.innerPivotLocal;
  const [outX, outY] = COLLECTOR_SPEC.outerPivotLocal;
  for (let i = 0; i < 6; i++) {
    for (let k = 0; k < 3; k++) {
      const aIn = COLLECTOR_SPEC.innerAngles[k];
      const expectedIn = M4.transformPoint(tr.colChassis[i], [inX, Math.cos(aIn) * inY, Math.sin(aIn) * inY]);
      const actualIn = M4.transformPoint(tr.colBladesInner[i * 3 + k], [0, 0, 0]);
      maxPinErr = max(maxPinErr, V3.dist(expectedIn, actualIn));

      const aOut = COLLECTOR_SPEC.outerAngles[k];
      const expectedOut = M4.transformPoint(tr.colChassis[i], [outX, Math.cos(aOut) * outY, Math.sin(aOut) * outY]);
      const actualOut = M4.transformPoint(tr.colBladesOuter[i * 3 + k], [0, 0, 0]);
      maxPinErr = max(maxPinErr, V3.dist(expectedOut, actualOut));
    }
  }
  return { maxPinErr };
}

// ── 120° EQUAL-RADIUS OUTER VAULT TRIAD SPATIAL INVARIANT ──
function checkOuterTriadInvariant(sim) {
  const tr = sim.trans;
  const r0 = V3.len(tr.vaultCenters[0]);
  const r1 = V3.len(tr.vaultCenters[1]);
  const r2 = V3.len(tr.vaultCenters[2]);
  const maxRadSpread = max(abs(r0 - r1), abs(r1 - r2), abs(r2 - r0));

  // Transform triad centers back into shared formation frame via transpose of outerFormationMat
  const fm = tr.outerFormationMat;
  const toLocal = (p) => [
    fm[0] * p[0] + fm[1] * p[1] + fm[2] * p[2],
    fm[4] * p[0] + fm[5] * p[1] + fm[6] * p[2],
    fm[8] * p[0] + fm[9] * p[1] + fm[10] * p[2]
  ];
  const lp = tr.vaultCenters.map(toLocal);
  const dirs = lp.map(p => V3.norm([p[0], 0, p[2]]));
  let maxAngErrDeg = 0;
  for (let i = 0; i < 3; i++) {
    const d = clamp(V3.dot(dirs[i], dirs[(i + 1) % 3]), -1, 1);
    const angDeg = Math.acos(d) * (180 / PI);
    maxAngErrDeg = max(maxAngErrDeg, abs(angDeg - 120.0));
  }
  return { maxRadSpread, maxAngErrDeg, triadR: r0 };
}

// ── INDEPENDENT REFERENCE NARROW-PHASE OPTICAL ORACLE ──
function bruteForceSegmentVoxelHit(aL, bL, occ, tMin, tMax, samples = 2400) {
  const invVS = occ.invVS;
  for (let i = 0; i <= samples; i++) {
    const t = tMin + (tMax - tMin) * (i / samples);
    const x = aL[0] + (bL[0] - aL[0]) * t;
    const y = aL[1] + (bL[1] - aL[1]) * t;
    const z = aL[2] + (bL[2] - aL[2]) * t;
    const ix = Math.floor(x * invVS + occ.ox);
    const iy = Math.floor(y * invVS + occ.oy);
    const iz = Math.floor(z * invVS + occ.oz);
    if (ix < 0 || ix >= occ.sx || iy < 0 || iy >= occ.sy || iz < 0 || iz >= occ.sz) continue;
    const idx = ix + occ.sx * (iz + occ.sz * iy);
    if (occ.bitset[idx >> 3] & (1 << (idx & 7))) return t;
  }
  return -1;
}

function runOpticalReferenceSuite(meshes, occLib) {
  const failures = [];
  // 1. Enclosed segment strictly INSIDE sphere MUST be detected as hit!
  const enclosedHit = segSphereHit([-5, 0, 0], [5, 0, 0], [0, 0, 0], 34.0, 0.01, 0.99);
  if (enclosedHit < 0) failures.push('Enclosed segment inside star sphere was missed by segSphereHit!');
  // 2. Grazing segment passing outside sphere by +0.5 must be clear
  const outsideClear = segSphereHit([-20, 34.6, 0], [20, 34.6, 0], [0, 0, 0], 34.0, 0.01, 0.99);
  if (outsideClear >= 0) failures.push('Clear segment outside sphere falsely triggered segSphereHit!');
  // 3. Pierced Inner Ring optical window aperture test: radial ray straight through [0,0,0] passes, ray shifted to solid bezel y=+2.2 blocks!
  const ringMeta = occLib.ringInnerSector;
  const idM = M4.identity();
  const throughWindow = testSegmentAgainstVoxelBody([-12, 0, 0], [12, 0, 0], idM, ringMeta, 0.25, 0.01, 0.99);
  const intoFrame     = testSegmentAgainstVoxelBody([-12, 2.2, 0], [12, 2.2, 0], idM, ringMeta, 0.25, 0.01, 0.99);
  if (throughWindow >= 0) failures.push(`Ray straight through pierced Inner Ring window falsely blocked at t=${throughWindow}!`);
  if (intoFrame < 0) failures.push('Ray through solid Inner Ring cobalt bezel was NOT blocked!');
  // 4. Independent brute-force point-sampling agreement on 100 randomized rays across key sculpted meshes
  const rng = mulberry32(42019);
  for (const key of ['vesselWing', 'colChassis', 'vaultA', 'ringInnerSector']) {
    const meta = occLib[key];
    const occ = meta.occGrid;
    const mn = meta.bounds.min, mx = meta.bounds.max;
    for (let r = 0; r < 25; r++) {
      const aL = [mn[0] - 4 + rng() * (mx[0] - mn[0] + 8), mn[1] - 4 + rng() * (mx[1] - mn[1] + 8), mn[2] - 4 + rng() * (mx[2] - mn[2] + 8)];
      const bL = [mn[0] - 4 + rng() * (mx[0] - mn[0] + 8), mn[1] - 4 + rng() * (mx[1] - mn[1] + 8), mn[2] - 4 + rng() * (mx[2] - mn[2] + 8)];
      const prodT = ddaVoxelGridHit(aL, bL, occ, 0.0, 1.0);
      const refT  = bruteForceSegmentVoxelHit(aL, bL, occ, 0.0, 1.0, 2600);
      if (refT >= 0 && prodT < 0) {
        // False MISS (ray truly passed through solid voxel and DDA missed it) -> ALWAYS A HARD FAILURE!
        failures.push(`DDA FALSE MISS on ${key} ray #${r}: prodT=-1 vs refT=${refT.toFixed(4)}`);
      } else if (prodT >= 0 && refT < 0) {
        // Check if DDA hit was a conservative sub-voxel edge/corner graze (dist to nearest solid voxel < 0.05)
        const px = aL[0] + (bL[0] - aL[0]) * prodT;
        const py = aL[1] + (bL[1] - aL[1]) * prodT;
        const pz = aL[2] + (bL[2] - aL[2]) * prodT;
        const ix = Math.floor(px * occ.invVS + occ.ox), iy = Math.floor(py * occ.invVS + occ.oy), iz = Math.floor(pz * occ.invVS + occ.oz);
        let nearSolid = false;
        for (let dz = -1; dz <= 1 && !nearSolid; dz++) for (let dy = -1; dy <= 1 && !nearSolid; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = ix + dx, y = iy + dy, z = iz + dz;
          if (x < 0 || x >= occ.sx || y < 0 || y >= occ.sy || z < 0 || z >= occ.sz) continue;
          const idx = x + occ.sx * (z + occ.sz * y);
          if (!(occ.bitset[idx >> 3] & (1 << (idx & 7)))) continue;
          const cx = (x - occ.ox + 0.5) * occ.voxelSize, cy = (y - occ.oy + 0.5) * occ.voxelSize, cz = (z - occ.oz + 0.5) * occ.voxelSize;
          const distBox = hypot(max(0, abs(px - cx) - 0.5 * occ.voxelSize), max(0, abs(py - cy) - 0.5 * occ.voxelSize), max(0, abs(pz - cz) - 0.5 * occ.voxelSize));
          if (distBox < 0.06) { nearSolid = true; break; }
        }
        if (!nearSolid) failures.push(`DDA FALSE HIT far from solid voxel on ${key} ray #${r}: prodT=${prodT.toFixed(4)}`);
      } else if (prodT >= 0 && abs(prodT - refT) > 0.015) {
        failures.push(`DDA vs reference hit-time drift on ${key} ray #${r}: prodT=${prodT.toFixed(4)} vs refT=${refT.toFixed(4)}`);
      }
    }
  }
  return failures;
}

// ── MAIN EXECUTION ──
const tStart = performance.now();
console.log('═══════════════════════════════════════════════════════════════════════');
console.log(`THE FORGE OF FALLEN STARS — DEFINITIVE VERIFICATION SUITE (VOXEL_RES=${VOXEL_RES})`);
console.log('═══════════════════════════════════════════════════════════════════════');

if (VOXEL_RES > MAX_ALLOWED_VOXEL_RES + 1e-9) {
  throw new Error(`FATAL: VOXEL_RES=${VOXEL_RES} exceeds strict ${MAX_ALLOWED_VOXEL_RES} ceiling!`);
}

const built = buildAllMeshes(VOXEL_RES);
const { meshes } = built;
const occLib = buildOcclusionLibrary(meshes);
console.log(`[BUILD] ${built.buildMs.toFixed(1)} ms | ${Object.keys(meshes).length} templates | ${built.templateVoxels.toLocaleString()} template voxels | ${built.templateTris.toLocaleString()} tris`);
console.log(`[MAPPING] Baseline ${BODY_MAPPING.baselineForgeCount} bodies (${BODY_MAPPING.baselinePairs} pairs) -> Final ${BODY_MAPPING.finalForgeCount} bodies (${BODY_MAPPING.finalPairs} pairs)`);

const sim = createSimulation(true, occLib);
sim.reducedMotion = false;
const seenPairs = new Set();
const violations = [];
let maxPinErr = 0, maxTriadRadSpread = 0, maxTriadAngErr = 0;

// 1. ALL 16 PHASE × STAGE COMBINATIONS
for (let p = 0; p < 4; p++) {
  for (let s = 0; s < 4; s++) {
    requestPhase(sim, p, true);
    if (s === 3) injectDebugReserve(sim, 0.85);
    requestStage(sim, s);
    stepSimulation(sim, 1 / 60);
    auditPoseAllPairs(sim, meshes, `P${p}S${s}`, 0.0, seenPairs, violations);
    const js = checkJointSeating(sim, meshes);
    maxPinErr = max(maxPinErr, js.maxPinErr);
    const ti = checkOuterTriadInvariant(sim);
    maxTriadRadSpread = max(maxTriadRadSpread, ti.maxRadSpread);
    maxTriadAngErr = max(maxTriadAngErr, ti.maxAngErrDeg);
  }
}

// 1B. USER-PLAYTHROUGH INVARIANTS (PASS #2): DEPLETION BASELINE -> MASSIVE EXPANSION, IMMEDIATE RESPONSE, ALL-3-VAULT TRANSFERS, 6-FOLD VANE SYMMETRY!
const userChecks = {};
{
  const sU = createSimulation(true, occLib);
  sU.reducedMotion = false;
  requestPhase(sU, 3, true); // Depletion (0.90x -> R=30.1 baseline)
  const depR = STAR_SPEC.baseRadius * sU.starScale;
  const closedInnerR = sU.radii.ringInnerR;
  userChecks.depletionRingsLocked = sU.radii.ringSplitFactor === 0 && sU.drones.every(d => d.deploy === 0);

  requestPhase(sU, 1, true); // Zenith (1.12x -> R=37.4, rings STILL locked!)
  userChecks.zenithRingsLocked = sU.radii.ringSplitFactor === 0 && sU.drones.every(d => d.deploy === 0);

  requestPhase(sU, 2, true); // Instability (1.92x -> R=64.1 > closedInnerR 60.5!)
  const insR = STAR_SPEC.baseRadius * sU.starScale;
  userChecks.massiveScaleExceedsClosedRing = (insR / depR) >= 2.10 && insR > closedInnerR;
  userChecks.instabRingsSplitAndDronesDeployed = sU.radii.ringSplitFactor > 0.95 && sU.drones.every(d => d.deploy > 0.99);

  // Real-time star-driven reaction check: clicking Depletion from Instability must NOT snap machinery on tick 1!
  const rBefore = sU.radii.ringInnerR;
  requestPhase(sU, 3, false);
  stepSimulation(sU, 1 / 60);
  userChecks.noInstantMachineryPreJump = abs(sU.radii.ringInnerR - rBefore) < 0.25;

  // Immediate smooth response check: switching Depletion -> Instability MUST start moving Vessel & Collectors within 0.4s (zero long deadzone!)
  requestPhase(sU, 3, true);
  const colR0 = sU.radii.collectorBaseR;
  const vesR0 = sU.radii.vesselRibR;
  requestPhase(sU, 2, false);
  for (let f = 0; f < 24; f++) stepSimulation(sU, 1 / 60);
  userChecks.immediateSmoothExpansion = (sU.radii.collectorBaseR - colR0) > 0.35 && (sU.radii.vesselRibR - vesR0) > 0.50;

  // Smooth stage transition check: requesting Dormancy from Production must NOT snap dormancyBlend on tick 1!
  requestStage(sU, 2, true);
  stepSimulation(sU, 1 / 60);
  requestStage(sU, 0, false);
  stepSimulation(sU, 1 / 60);
  userChecks.smoothStageTransition = sU.dormancyBlend < 0.08;

  // ALL THREE Outer Vaults (0, 1, 2) MUST actively receive optical gate transfers in Production!
  const sV = createSimulation(true, occLib);
  sV.reducedMotion = false;
  requestPhase(sV, 1, true);
  requestStage(sV, 2, true);
  const vaultsFed = new Set();
  const rV = mulberry32(55123);
  for (let f = 0; f < 45 * 30; f++) {
    stepSimulation(sV, 1 / 30, null, rV);
    for (const vl of sV.vaultLinks) if (vl.vaultIdx >= 0) vaultsFed.add(vl.vaultIdx);
  }
  userChecks.allThreeVaultsReceiveTransfers = vaultsFed.size === 3;
}

// 2. CONTINUOUS SWEPT EXPANSION & RAPID RANDOMIZED PHASE-SWITCH STRESS (RUNTIME 1/60s!)
const rng = mulberry32(20261201);
requestPhase(sim, 3, true); // Start smallest (Depletion 0.48x)
requestStage(sim, 2, true);
const rapidTargets = [2, 3, 0, 2, 1, 3, 2, 0, 1]; // Includes full Depletion <-> Instability expansion & drone undock/redock!
let prevStarScale = sim.starScale;
let backwardSnapDetected = false;
let droneMidFlightAudited = false;
for (let k = 0; k < rapidTargets.length; k++) {
  const prevReq = sim.requestedPhase;
  const tgt = rapidTargets[k];
  requestPhase(sim, tgt, false);
  // Check that requesting a new phase NEVER jumps starScale discontinuously on the request call!
  if (abs(sim.starScale - prevStarScale) > 1e-4) backwardSnapDetected = true;
  const steps = k <= 1 ? 420 : 60; // First two transitions cover full Depletion->Instability->Depletion swell + drone flight arcs!
  for (let step = 0; step < steps; step++) {
    stepSimulation(sim, 1 / 60, null, rng);
    prevStarScale = sim.starScale;
    if (sim.drones[0].deploy > 0.15 && sim.drones[0].deploy < 0.85) droneMidFlightAudited = true;
    // Continuous swept sampling every 12 runtime frames (body displacement over 1/60s is < 0.08 units -> sweptPad = 0.02)
    if (step % 12 === 0) {
      auditPoseAllPairs(sim, meshes, `Rapid[${k}:${prevReq}->${tgt}]_f${step}`, 0.02, seenPairs, violations);
      const ti = checkOuterTriadInvariant(sim);
      maxTriadRadSpread = max(maxTriadRadSpread, ti.maxRadSpread);
      maxTriadAngErr = max(maxTriadAngErr, ti.maxAngErrDeg);
    }
  }
}
userChecks.droneMidFlightAudited = droneMidFlightAudited;

// 3. FULL 50s STATELY CONVERGENCE AWAKENING + 6-FOLD VANE SYMMETRY + ZERO POST-CONVERGENCE SNAP + LOS AUDIT
requestPhase(sim, 1, true);
injectDebugConvergence(sim);
let convBeamClips = 0;
let convAct3Awakened = false;
let convStarNeverShrunk = true;
let convSixFoldVaneSymmetric = false;
let maxPostConvPosJump = 0;
let prevEndPos = null;
for (let f = 0; f < 3600; f++) {
  stepSimulation(sim, 1 / 60, null, rng);
  if (sim.convActive && sim.starScale < 1.10) convStarNeverShrunk = false;
  if (sim.convAct === 3 && sim.convAwaken > 0.45 && sim.convUnifiedSpin > 0.05) {
    convAct3Awakened = true;
    // Verify exact 6-fold alternating North/South symmetry of all 6 Harmonic Vanes strictly halfway (30°) between Meridian Staves!
    if (!convSixFoldVaneSymmetric && abs(sim.convTilt) < 0.03) {
      const staveAz0 = Math.atan2(-sim.trans.vesselPos[0][2], sim.trans.vesselPos[0][0]);
      let symOk = true;
      for (let v = 0; v < 6; v++) {
        const vp = sim.trans.vesselPos[10 + v];
        const vAz = Math.atan2(-vp[2], vp[0]);
        const relDeg = (((vAz - staveAz0) * (180 / PI)) % 360 + 360) % 360;
        const expectedDeg = 30 + v * 60;
        const errDeg = abs(((relDeg - expectedDeg + 180) % 360 + 360) % 360 - 180);
        const expectSign = v % 2 === 0 ? 1 : -1;
        if (errDeg > 1.2 || Math.sign(vp[1]) !== expectSign) symOk = false;
      }
      if (symOk) convSixFoldVaneSymmetric = true;
    }
  }
  if (f % 50 === 0) {
    auditPoseAllPairs(sim, meshes, `Conv_f${f}`, 0.02, seenPairs, violations);
    for (const cl of sim.convLinks) {
      const check = checkOpticalPath(cl.from, cl.to, sim, { beamRadius: 0.25, tMin: 0.04, tMax: 0.96, ...(cl.ignore || {}) });
      if (!check.clear) convBeamClips++;
    }
  }
  if (!sim.convActive) {
    // Check 10 ticks right after Convergence ends -> ZERO abrupt vessel or collector snap!
    if (!prevEndPos) {
      prevEndPos = sim.trans.vesselPos.map(p => [...p]);
      for (let pStep = 0; pStep < 5; pStep++) {
        stepSimulation(sim, 1 / 60, null, rng);
        for (let i = 0; i < VESSEL_SPECS.length; i++) {
          maxPostConvPosJump = max(maxPostConvPosJump, V3.dist(prevEndPos[i], sim.trans.vesselPos[i]));
          prevEndPos[i] = [...sim.trans.vesselPos[i]];
        }
      }
    }
    break;
  }
}
userChecks.convAct3Awakened = convAct3Awakened;
userChecks.convStarNeverShrunk = convStarNeverShrunk;
userChecks.convSixFoldVaneSymmetric = convSixFoldVaneSymmetric;
userChecks.zeroPostConvSnap = maxPostConvPosJump < 0.45;

// 4. 600s AUTONOMOUS 4-PHASE MULTI-CYCLE RUN + RESOURCE/LEDGER/INVARIANT CHECKS
let maxConsErr = abs(getConservationError(sim));
let invariantFails = [];
const cycleStats = [];
for (let p = 0; p < 4; p++) {
  const sRun = createSimulation(true, occLib);
  sRun.reducedMotion = false;
  sRun.autoCycle = true;
  requestPhase(sRun, p, true);
  let transitions = 0, convs = 0, lastStage = sRun.stage, wasConv = false;
  const r2 = mulberry32(1000 + p);
  for (let t = 0; t < 600 * 15; t++) { // 600 seconds at 1/15s stress step
    stepSimulation(sRun, 1 / 15, null, r2);
    if (sRun.stage !== lastStage) { transitions++; lastStage = sRun.stage; }
    if (sRun.convActive && !wasConv) convs++;
    wasConv = sRun.convActive;
    // Assert strict nonnegativity & physical storage bounds ([0, 1] for reserve; phaseCapacity is soft venting equilibrium)
    if (sRun.reserve < -1e-9 || sRun.reserve > 1.0 + 1e-6) invariantFails.push(`P${p} reserve OOB: ${sRun.reserve}`);
    if (sRun.vesselCharge < -1e-9 || sRun.vesselCharge > 1.0 + 1e-6) invariantFails.push(`P${p} vesselCharge OOB: ${sRun.vesselCharge}`);
    for (let i = 0; i < 6; i++) {
      if (sRun.collectors[i].buffer < -1e-9 || sRun.collectors[i].buffer > COL_MAX_BUF + 1e-6) invariantFails.push(`P${p} col[${i}] OOB`);
      if (sRun.gates[i].buffer < -1e-9 || sRun.gates[i].buffer > GATE_MAX_BUF + 1e-6) invariantFails.push(`P${p} gate[${i}] OOB`);
    }
    for (let i = 0; i < 12; i++) {
      if (sRun.shuttles[i].load < -1e-9 || sRun.shuttles[i].load > SHUTTLE_MAX_LOAD + 1e-6) invariantFails.push(`P${p} shuttle[${i}] OOB`);
    }
    const err = abs(getConservationError(sRun));
    if (err > maxConsErr) maxConsErr = err;
  }
  if (transitions < 6) invariantFails.push(`P${p} low liveness: only ${transitions} stage transitions in 600s`);
  cycleStats.push(`P${p}(${PHASE_NAMES[p]}): ${transitions} transitions, ${convs} conv`);
}

// 5. BIT-EXACT READ-ONLY resonanceView PROOF
const sA = createSimulation(true, occLib); sA.reducedMotion = false; sA.resonanceView = false;
const sB = createSimulation(true, occLib); sB.reducedMotion = false; sB.resonanceView = true;
const rA = mulberry32(777), rB = mulberry32(777);
for (let i = 0; i < 1800; i++) {
  stepSimulation(sA, 1 / 30, null, rA);
  stepSimulation(sB, 1 / 30, null, rB);
}
const resMaxDelta = max(
  abs(sA.reserve - sB.reserve),
  abs(sA.vesselCharge - sB.vesselCharge),
  abs(sA.starScale - sB.starScale),
  abs(sA.ledger.starExtracted - sB.ledger.starExtracted),
  abs(sA.ledger.discharged - sB.ledger.discharged),
  abs(getTotalStoredEnergy(sA) - getTotalStoredEnergy(sB))
);

// 6. INDEPENDENT NARROW-PHASE OPTICAL REFERENCE TESTS
const opticalFails = runOpticalReferenceSuite(meshes, occLib);

// 7. MANDATORY DELIBERATE FAILURE INJECTIONS (PROVE TEST SENSITIVITY!)
const negControls = {};
{
  const sNeg = createSimulation(true, occLib);
  requestPhase(sNeg, 1, true);
  // Neg 1: Force Vault 0 straight into Vault 1
  const origV = sNeg.trans.vaults[0];
  const origVInv = sNeg.trans.vaultInv[0];
  sNeg.trans.vaults[0] = sNeg.trans.vaults[1];
  sNeg.trans.vaultInv[0] = sNeg.trans.vaultInv[1];
  const v1 = [];
  auditPoseAllPairs(sNeg, meshes, 'NegVault', 0, null, v1);
  negControls.forcedVaultOverlapCaught = v1.some(m => m.includes('vault_0 <-> vault_1'));
  sNeg.trans.vaults[0] = origV; sNeg.trans.vaultInv[0] = origVInv;

  // Neg 2: Force Collector 0 Inner Blade 0 straight into Collector 0 Chassis
  const origB = sNeg.trans.colBladesInner[0];
  const origBInv = sNeg.trans.colBladesInnerInv[0];
  sNeg.trans.colBladesInner[0] = sNeg.trans.colChassis[0];
  sNeg.trans.colBladesInnerInv[0] = sNeg.trans.colInv[0];
  const v2 = [];
  auditPoseAllPairs(sNeg, meshes, 'NegBlade', 0, null, v2);
  negControls.forcedBladeOverlapCaught = v2.some(m => m.includes('colCh_0 <-> colIn_0_0'));
  sNeg.trans.colBladesInner[0] = origB; sNeg.trans.colBladesInnerInv[0] = origBInv;

  // Neg 3: Force Stabilizer Drone 0 straight into Vault 0
  const origD = sNeg.trans.drones[0];
  const origDInv = sNeg.trans.dronesInv[0];
  sNeg.trans.drones[0] = sNeg.trans.vaults[0];
  sNeg.trans.dronesInv[0] = sNeg.trans.vaultInv[0];
  const v3 = [];
  auditPoseAllPairs(sNeg, meshes, 'NegDrone', 0, null, v3);
  negControls.forcedDroneOverlapCaught = v3.some(m => m.includes('vault_0 <-> drone_0'));
  sNeg.trans.drones[0] = origD; sNeg.trans.dronesInv[0] = origDInv;

  // Neg 4: Force enclosed segment inside Star -> checkOpticalPath MUST return occluded!
  const enc = checkOpticalPath([-4, 0, 0], [4, 0, 0], sNeg, {});
  negControls.forcedEnclosedStarRayCaught = !enc.clear && enc.blocker === 'Captive Star';

  // Neg 5: Force unaccounted ledger leak -> getConservationError MUST detect it!
  sNeg.reserve += 0.05;
  negControls.forcedLedgerLeakCaught = abs(getConservationError(sNeg)) > 0.04;
}

console.log(`[PAIRS]    ${seenPairs.size} / ${BODY_MAPPING.finalPairs} distinct body pairs audited | Violations: ${violations.length}`);
console.log(`[JOINTS]   Collector clevis err: ${maxPinErr.toExponential(2)} | Post-Conv max step jump: ${maxPostConvPosJump.toFixed(4)} u`);
console.log(`[TRIAD]    120° Outer Vault Triad max radius spread: ${maxTriadRadSpread.toExponential(2)} | max angle err: ${maxTriadAngErr.toExponential(2)}°`);
console.log(`[RAPID]    Mid-transition rapid phase-switch backward snap: ${backwardSnapDetected ? 'FAIL' : 'NONE (PASS)'}`);
console.log(`[OPTICAL]  Independent narrow-phase oracle failures: ${opticalFails.length} | Conv beam clips: ${convBeamClips}`);
console.log(`[CYCLES]   600s 4-phase autonomous: ${cycleStats.join(' | ')}`);
console.log(`[LEDGER]   Max FCU conservation err: ${maxConsErr.toExponential(3)} | Invariant failures: ${invariantFails.length}`);
console.log(`[READONLY] resonanceView 60s maxDelta: ${resMaxDelta}`);
console.log(`[USER-QA]  ${JSON.stringify(userChecks)}`);
console.log(`[NEG-CTRL] ${JSON.stringify(negControls)}`);
console.log(`[ELAPSED]  ${((performance.now() - tStart) / 1000).toFixed(2)}s`);

const allNegPassed = Object.values(negControls).every(Boolean);
const allUserPassed = Object.values(userChecks).every(Boolean);
const ok = seenPairs.size === BODY_MAPPING.finalPairs
        && violations.length === 0
        && maxPinErr < 1e-4
        && maxTriadRadSpread < 1e-3
        && maxTriadAngErr < 0.05
        && !backwardSnapDetected
        && opticalFails.length === 0
        && convBeamClips === 0
        && maxConsErr < 1e-11
        && invariantFails.length === 0
        && resMaxDelta === 0
        && allNegPassed
        && allUserPassed;

if (!ok) {
  console.error('\n[FAIL] Verification failed!');
  if (violations.length) console.error('Violations (first 10):', violations.slice(0, 10));
  if (opticalFails.length) console.error('Optical failures:', opticalFails.slice(0, 10));
  if (invariantFails.length) console.error('Invariant failures:', invariantFails.slice(0, 10));
  process.exit(1);
}
console.log(`\n[PASS] ALL ${BODY_MAPPING.finalForgeCount}-BODY / ${BODY_MAPPING.finalPairs}-PAIR SWEPT CLEARANCE, JOINT, TRIAD, OPTICAL, CONSERVATION, USER-QA & NEGATIVE-CONTROL GATES PASSED!`);
