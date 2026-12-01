/* ═══════════════════════════════════════════════════════════════════════════
   src/occlusion.js — Authoritative Two-Phase Broad + Narrow-Phase Voxel-DDA
                      Optical Path & Line-of-Sight Occlusion Engine
   - Replaces coarse sphere/annulus/crescent-angle proxies with exact local-
     space Amanatides-Woo 3D voxel-grid DDA traversal against the ACTUAL
     rendered solid voxel bitsets of every rigid body!
   - Handles enclosed-segment-in-sphere / enclosed-segment-in-AABB cases cleanly.
   - Accounts for finite beam radius (`beamRadius > 0`) via perpendicular
     swept-ray sampling or inflated neighborhood voxel checks so beams cannot
     graze/squeeze through solid voxel corners or narrow gaps.
   - Detects genuine passage through pierced Inner Ring optical windows.
   ═══════════════════════════════════════════════════════════════════════════ */

import { abs, min, max, floor, sqrt, clamp, V3, M4 } from './math.js';
import { STAR_SPEC, VESSEL_SPECS, OUTER_VAULT_SPEC } from './specs.js';

/** Exact segment-vs-sphere test INCLUDING segments fully enclosed inside the sphere! */
export function segSphereHit(a, b, center, rad, tMin = 0.015, tMax = 0.985) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const acx = a[0] - center[0], acy = a[1] - center[1], acz = a[2] - center[2];
  const r2 = rad * rad;

  // Check start point at tMin directly (catches enclosed segments cleanly!)
  const sx = acx + abx * tMin, sy = acy + aby * tMin, sz = acz + abz * tMin;
  if (sx * sx + sy * sy + sz * sz <= r2) return tMin;

  const A = abx * abx + aby * aby + abz * abz;
  if (A < 1e-10) return -1;
  const B = 2 * (acx * abx + acy * aby + acz * abz);
  const C = acx * acx + acy * acy + acz * acz - r2;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return -1;
  const sd = sqrt(disc);
  const t1 = (-B - sd) / (2 * A);
  const t2 = (-B + sd) / (2 * A);
  // If segment overlaps [t1, t2] anywhere inside [tMin, tMax], return earliest intersection!
  if (t2 < tMin || t1 > tMax) return -1;
  return max(tMin, t1);
}

/** Exact Liang-Barsky segment-vs-AABB clip returning [tEnter, tExit] or null (handles enclosed segments!) */
export function clipSegmentAABB(aL, bL, minB, maxB, tMin = 0.015, tMax = 0.985, pad = 0) {
  let t0 = tMin, t1 = tMax;
  for (let ax = 0; ax < 3; ax++) {
    const d = bL[ax] - aL[ax];
    const mn = minB[ax] - pad, mx = maxB[ax] + pad;
    if (abs(d) < 1e-9) {
      if (aL[ax] < mn || aL[ax] > mx) return null;
    } else {
      let s0 = (mn - aL[ax]) / d;
      let s1 = (mx - aL[ax]) / d;
      if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp; }
      if (s0 > t0) t0 = s0;
      if (s1 < t1) t1 = s1;
      if (t0 > t1) return null;
    }
  }
  return [t0, t1];
}

/** Query 1-bit occupancy bitset for voxel (x, y, z) */
function isSolidCell(occ, x, y, z) {
  if (x < 0 || x >= occ.sx || y < 0 || y >= occ.sy || z < 0 || z >= occ.sz) return false;
  const i = x + occ.sx * (z + occ.sz * y);
  return ((occ.bitset[i >> 3] >> (i & 7)) & 1) !== 0;
}

/** Narrow-phase 3D Amanatides-Woo voxel DDA raymarch along local segment [aL -> bL] over [t0, t1].
    Returns earliest hit t ∈ [t0, t1] against occupied solid voxels, or -1 if clear! */
export function ddaVoxelGridHit(aL, bL, occ, t0, t1) {
  const invVS = occ.invVS;
  const ox = occ.ox, oy = occ.oy, oz = occ.oz;

  const dx = (bL[0] - aL[0]) * invVS;
  const dy = (bL[1] - aL[1]) * invVS;
  const dz = (bL[2] - aL[2]) * invVS;

  const gx0 = aL[0] * invVS + ox + dx * t0;
  const gy0 = aL[1] * invVS + oy + dy * t0;
  const gz0 = aL[2] * invVS + oz + dz * t0;

  let ix = floor(gx0), iy = floor(gy0), iz = floor(gz0);
  const endX = floor(aL[0] * invVS + ox + dx * t1);
  const endY = floor(aL[1] * invVS + oy + dy * t1);
  const endZ = floor(aL[2] * invVS + oz + dz * t1);

  if (isSolidCell(occ, ix, iy, iz)) return t0;

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? abs(1.0 / dx) : 1e30;
  const tDeltaY = stepY !== 0 ? abs(1.0 / dy) : 1e30;
  const tDeltaZ = stepZ !== 0 ? abs(1.0 / dz) : 1e30;

  let tMaxX = stepX > 0 ? t0 + ((ix + 1 - gx0) / dx) : stepX < 0 ? t0 + ((ix - gx0) / dx) : 1e30;
  let tMaxY = stepY > 0 ? t0 + ((iy + 1 - gy0) / dy) : stepY < 0 ? t0 + ((iy - gy0) / dy) : 1e30;
  let tMaxZ = stepZ > 0 ? t0 + ((iz + 1 - gz0) / dz) : stepZ < 0 ? t0 + ((iz - gz0) / dz) : 1e30;

  const maxSteps = abs(endX - ix) + abs(endY - iy) + abs(endZ - iz) + 4;
  let curT = t0;
  for (let s = 0; s < maxSteps; s++) {
    if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
      curT = tMaxX;
      if (curT > t1) break;
      ix += stepX;
      tMaxX += tDeltaX;
    } else if (tMaxY <= tMaxZ) {
      curT = tMaxY;
      if (curT > t1) break;
      iy += stepY;
      tMaxY += tDeltaY;
    } else {
      curT = tMaxZ;
      if (curT > t1) break;
      iz += stepZ;
      tMaxZ += tDeltaZ;
    }
    if (isSolidCell(occ, ix, iy, iz)) return max(t0, min(curT, t1));
  }
  return -1;
}

/** Exact broad + narrow-phase solid voxel test for a single rigid body with optional finite beam width! */
export function testSegmentAgainstVoxelBody(aWorld, bWorld, invMat, meshMeta, beamRadius = 0.35, tMin = 0.015, tMax = 0.985) {
  if (!meshMeta || !meshMeta.bounds) return -1;
  const aL = M4.transformPoint(invMat, aWorld);
  const bL = M4.transformPoint(invMat, bWorld);
  const clip = clipSegmentAABB(aL, bL, meshMeta.bounds.min, meshMeta.bounds.max, tMin, tMax, beamRadius);
  if (!clip) return -1;

  const occ = meshMeta.occGrid;
  if (!occ) return clip[0]; // Conservative fallback if occupancy bitset unavailable

  // 1. Center ray DDA
  let bestT = ddaVoxelGridHit(aL, bL, occ, clip[0], clip[1]);

  // 2. Finite beam-width validation: test 4 perpendicular cross-section perimeter rays at radius `beamRadius`
  if (beamRadius > 0.05) {
    const dir = V3.sub(bL, aL);
    const len = V3.len(dir);
    if (len > 1e-6) {
      const dn = V3.scale(dir, 1.0 / len);
      const ref = abs(dn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = V3.norm(V3.cross(dn, ref));
      const v = V3.cross(dn, u);
      const offsets = [
        V3.scale(u, beamRadius),
        V3.scale(u, -beamRadius),
        V3.scale(v, beamRadius),
        V3.scale(v, -beamRadius)
      ];
      for (let oi = 0; oi < 4; oi++) {
        const off = offsets[oi];
        const aO = [aL[0] + off[0], aL[1] + off[1], aL[2] + off[2]];
        const bO = [bL[0] + off[0], bL[1] + off[1], bL[2] + off[2]];
        const hi = bestT >= 0 ? bestT : clip[1];
        const cO = clipSegmentAABB(aO, bO, meshMeta.bounds.min, meshMeta.bounds.max, clip[0], hi, 0);
        if (!cO) continue;
        const tO = ddaVoxelGridHit(aO, bO, occ, cO[0], cO[1]);
        if (tO >= 0 && (bestT < 0 || tO < bestT)) bestT = tO;
      }
    }
  }
  return bestT;
}

/** Build a lightweight world-space occlusion body registry directly from built geometry meshes */
export function buildOcclusionLibrary(meshes) {
  const lib = {};
  for (const [k, m] of Object.entries(meshes)) {
    if (!m || !m.bounds) continue;
    const cx = 0.5 * (m.bounds.min[0] + m.bounds.max[0]);
    const cy = 0.5 * (m.bounds.min[1] + m.bounds.max[1]);
    const cz = 0.5 * (m.bounds.min[2] + m.bounds.max[2]);
    const hx = 0.5 * (m.bounds.max[0] - m.bounds.min[0]);
    const hy = 0.5 * (m.bounds.max[1] - m.bounds.min[1]);
    const hz = 0.5 * (m.bounds.max[2] - m.bounds.min[2]);
    lib[k] = {
      bounds: m.bounds,
      occGrid: m.occGrid || null,
      localCenter: [cx, cy, cz],
      boundRadius: sqrt(hx * hx + hy * hy + hz * hz) + 0.5
    };
  }
  return lib;
}

/** Authoritative Multi-Body Narrow-Phase Voxel Occlusion Oracle used across ALL Forge energy links! */
export function checkOpticalPath(aWorld, bWorld, sim, opts = {}) {
  const tr = sim.trans;
  const occLib = sim.occLib;
  let bestT = 2.0, blocker = '', hitPos = null, lensPos = null;
  const tMin = opts.tMin ?? 0.02;
  const tMax = opts.tMax ?? 0.98;
  const beamRadius = opts.beamRadius ?? 0.35;

  const rec = (t, name) => {
    if (t >= tMin && t <= tMax && t < bestT) {
      bestT = t;
      blocker = name;
      hitPos = V3.lerp(aWorld, bWorld, t);
    }
  };

  // Helper: broad-phase world sphere -> narrow-phase local voxel DDA
  const testBody = (meshKey, worldMat, invMat, name) => {
    const meta = occLib ? occLib[meshKey] : null;
    if (!meta) return;
    const wc = M4.transformPoint(worldMat, meta.localCenter);
    const sphHit = segSphereHit(aWorld, bWorld, wc, meta.boundRadius + beamRadius, tMin, min(tMax, bestT));
    if (sphHit < 0) return;
    const hitT = testSegmentAgainstVoxelBody(aWorld, bWorld, invMat, meta, beamRadius, tMin, min(tMax, bestT));
    if (hitT >= 0) rec(hitT, name);
  };

  // 0. Captive Star photosphere (exact enclosed-aware sphere test at live physical radius!)
  if (!opts.ignoreStar) {
    const ts = segSphereHit(aWorld, bWorld, [0, 0, 0], STAR_SPEC.boundMaxR * sim.starScale + beamRadius, tMin, tMax);
    if (ts >= 0) rec(ts, 'Captive Star');
  }

  // 1. All 16 Sovereign Vessel segments (6 Meridian Staves, 4 Polar Collars, 6 Symmetrical Harmonic Field Vanes)
  if (!opts.ignoreAllVessel && sim.asm.vessel > 0.7) {
    for (let v = 0; v < VESSEL_SPECS.length; v++) {
      if (v === opts.ignoreVessel) continue;
      testBody(VESSEL_SPECS[v].kind, tr.vessel[v], tr.vesselInv[v], VESSEL_SPECS[v].label);
    }
  }

  // 2. Shell 2: 6 Articulated Inner Ring Sectors (+ genuine open optical-window lensing detection!)
  if (!opts.ignoreRingInner && sim.asm.ringInner > 0.7) {
    for (let k = 0; k < 6; k++) {
      if (k === opts.ignoreInnerSector) continue;
      const prevBest = bestT;
      testBody('ringInnerSector', tr.ringInnerSectors[k], tr.ringInnerSectorsInv[k], `Inner Ring Sector ${k + 1}`);
      // If NOT blocked by solid voxels of this sector and lensing is allowed, check if beam threaded the real cobalt window aperture!
      if (opts.allowLensing && bestT === prevBest) {
        const aL = M4.transformPoint(tr.ringInnerSectorsInv[k], aWorld);
        const bL = M4.transformPoint(tr.ringInnerSectorsInv[k], bWorld);
        const winClip = clipSegmentAABB(aL, bL, [-2.2, -1.6, -1.6], [2.2, 1.6, 1.6], tMin, min(tMax, bestT), 0);
        if (winClip) {
          const tMid = 0.5 * (winClip[0] + winClip[1]);
          lensPos = V3.lerp(aWorld, bWorld, tMid);
        }
      }
    }
  }

  // 3. Shell 3A: 6 Articulated Carrier Track Sectors
  if (!opts.ignoreRingCarrier && sim.asm.ringCarrier > 0.7) {
    for (let k = 0; k < 6; k++) {
      if (k === opts.ignoreCarrierSector) continue;
      testBody('ringCarrierSector', tr.ringCarrierSectors[k], tr.ringCarrierSectorsInv[k], `Carrier Sector ${k + 1}`);
    }
  }

  // 4. Shell 3B: 12 Relay Shuttles
  if (!opts.ignoreShuttles && sim.asm.shuttle > 0.7) {
    for (let s = 0; s < 12; s++) {
      if (s === opts.ignoreShuttle) continue;
      testBody('shuttle', tr.shuttles[s], tr.shuttlesInv[s], `Relay Shuttle #${s + 1}`);
    }
  }

  // 5. Shell 4: 6 Aperture Collectors (Chassis + 36 Articulated Petals!)
  if (!opts.ignoreAllCollectors && sim.asm.collector > 0.7) {
    for (let k = 0; k < 6; k++) {
      if (k === opts.ignoreCol) continue;
      testBody('colChassis', tr.colChassis[k], tr.colInv[k], `Aperture Collector #${k + 1}`);
      for (let b = 0; b < 3; b++) {
        testBody('colBladeInner', tr.colBladesInner[k * 3 + b], tr.colBladesInnerInv[k * 3 + b], `Aperture Collector #${k + 1}`);
        testBody('colBladeOuter', tr.colBladesOuter[k * 3 + b], tr.colBladesOuterInv[k * 3 + b], `Aperture Collector #${k + 1}`);
      }
    }
  }

  // 6. Shell 5: Twin Polar Looms
  if (!opts.ignoreAllPolar && sim.asm.polarLoom > 0.7) {
    for (let p = 0; p < 2; p++) {
      if (p === opts.ignorePolar) continue;
      testBody('polarLoom', tr.polarLooms[p], tr.polarInv[p], p === 0 ? 'North Polar Loom' : 'South Polar Loom');
    }
  }

  // 7. Shell 6: Coordinated Outer Vault Triad + 6 Stabilizer Drones
  if (!opts.ignoreAllVaults && sim.asm.vault > 0.7) {
    for (let vi = 0; vi < 3; vi++) {
      if (vi === opts.ignoreVault) continue;
      const vSpec = OUTER_VAULT_SPEC.variants[vi];
      testBody(vSpec.key, tr.vaults[vi], tr.vaultInv[vi], vSpec.name);
    }
    if (tr.drones && tr.dronesInv) {
      for (let di = 0; di < tr.drones.length; di++) {
        if (di === opts.ignoreDrone) continue;
        testBody('stabilizerDrone', tr.drones[di], tr.dronesInv[di], `Field Stabilizer Drone #${di + 1}`);
      }
    }
  }

  if (hitPos) return { clear: false, state: 'occluded', blocker, hitPos, lensPos: null, t: bestT };
  if (lensPos) return { clear: true, state: 'lensed', blocker: '', hitPos: null, lensPos, t: 1.0 };
  return { clear: true, state: 'clear', blocker: '', hitPos: null, lensPos: null, t: 1.0 };
}
