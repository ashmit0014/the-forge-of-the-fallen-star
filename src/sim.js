/* ═══════════════════════════════════════════════════════════════════════════
   src/sim.js — Authoritative Adaptive Megastructure Kinematics, Conserved
                FCU Energy Ledger, Smart Collectors, Staged Discharge &
                History-Dependent 360° Convergence
   - Single-Snapshot Coherent Update Order:
       1. Clocks, continuous 4-weight interruptible transitions, anticipatory
          clearance scheduling (shells clear BEFORE star swells!)
       2. Rigid-body kinematics across all 89 Forge bodies + 8 Cosmos landmarks
       3. updateTransforms(sim) -> authoritative world matrices, inverses & ports
       4. Narrow-phase voxel-DDA optical validation (src/occlusion.js) & FCU
          energy transfers committed strictly against this tick's exact poses!
   - Zero backward-snap on rapid phase switches (live 4-phase simplex weights).
   - Strict FCU conservation (<1e-12) including explicit debug injection accounting.
   ═══════════════════════════════════════════════════════════════════════════ */

import {
  sin, cos, abs, min, max, sqrt, pow, hypot, exp, atan2, PI, TAU, DEG,
  clamp, lerp, smoothstep, smootherstep, damp, cylPos, V3, Q, M4
} from './math.js';
import {
  HERO_AZ, STAR_SPEC, INNER_RING_SPEC, CARRIER_RING_SPEC, SHUTTLE_SPEC,
  COLLECTOR_SPEC, GATE_SPEC, POLAR_LOOM_SPEC, OUTER_VAULT_SPEC, STABILIZER_DRONE_SPEC,
  VESSEL_RECV_LOCAL, VESSEL_SPECS, COSMOS_SPECS,
  getStarPhysicalRadius, getStarHazardRadius, computeShellRadii
} from './specs.js';
import { PHASE_DATA } from './palette.js';
import { checkOpticalPath } from './occlusion.js';

export { HERO_AZ, VESSEL_SPECS, OUTER_VAULT_SPEC, STABILIZER_DRONE_SPEC, COSMOS_SPECS };
export const VAULT_SPECS = OUTER_VAULT_SPEC.variants;
export const STAGE_NAMES = ['Dormancy', 'Ignition', 'Production', 'Discharge'];
export const PHASE_NAMES = PHASE_DATA.map(p => p.name);
export const INTRO_DURATION = 6.8;

export const COL_MAX_BUF = COLLECTOR_SPEC.maxBuf;
export const SHUTTLE_MAX_LOAD = SHUTTLE_SPEC.maxLoad;
export const GATE_MAX_BUF = GATE_SPEC.maxBuf;

export function phaseCapacityFor(p) {
  return p === 3 ? 0.48 : p === 2 ? 0.78 : p === 0 ? 0.86 : 1.0;
}

export function getTotalStoredEnergy(sim) {
  let s = sim.reserve + sim.vesselCharge;
  for (let i = 0; i < 6; i++) s += sim.collectors[i].buffer + sim.gates[i].buffer;
  for (let i = 0; i < 12; i++) s += sim.shuttles[i].load;
  return s;
}

export function getConservationError(sim) {
  const L = sim.ledger;
  const totalIn = L.starExtracted + L.vesselStarLeak + L.debugInjected;
  const totalOut = L.discharged + L.stabilizeVented + L.vesselDecayed + L.vesselReleased;
  const dStored = getTotalStoredEnergy(sim) - sim.initialStoredEnergy;
  return (totalIn - totalOut) - dStored;
}

function clonePhaseEnv(p) {
  return {
    starCol: [...p.starCol],
    coronaCol: [...p.coronaCol],
    keyCol: [...p.keyCol],
    keyMul: p.keyMul,
    skyAmb: [...p.skyAmb],
    gndAmb: [...p.gndAmb],
    starBasePow: p.starBasePow,
    starBaseScale: p.starBaseScale,
    instab: p.instab,
    exposure: p.exposure,
    phaseMul: p.phaseMul,
    shuttleSpeed: p.shuttleSpeed,
    colAzOmega: p.colAzOmega,
    vaultDriftMul: p.vaultDriftMul,
    jetScale: p.jetScale,
    harvestCol: [...p.harvestCol],
    opticalCol: [...p.opticalCol],
    jetCol: [...p.jetCol],
    promSecCol: [...p.promSecCol]
  };
}

function blendEnvFromWeights(w) {
  const out = {
    starCol: [0, 0, 0], coronaCol: [0, 0, 0], keyCol: [0, 0, 0],
    skyAmb: [0, 0, 0], gndAmb: [0, 0, 0],
    harvestCol: [0, 0, 0], opticalCol: [0, 0, 0], jetCol: [0, 0, 0], promSecCol: [0, 0, 0],
    keyMul: 0, starBasePow: 0, starBaseScale: 0, instab: 0, exposure: 0,
    phaseMul: 0, shuttleSpeed: 0, colAzOmega: 0, vaultDriftMul: 0, jetScale: 0
  };
  const vecKeys = ['starCol', 'coronaCol', 'keyCol', 'skyAmb', 'gndAmb', 'harvestCol', 'opticalCol', 'jetCol', 'promSecCol'];
  const sclKeys = ['keyMul', 'starBasePow', 'starBaseScale', 'instab', 'exposure', 'phaseMul', 'shuttleSpeed', 'colAzOmega', 'vaultDriftMul', 'jetScale'];
  for (let p = 0; p < 4; p++) {
    const wp = w[p];
    if (wp <= 0) continue;
    const pd = PHASE_DATA[p];
    for (const k of vecKeys) {
      out[k][0] += pd[k][0] * wp;
      out[k][1] += pd[k][1] * wp;
      out[k][2] += pd[k][2] * wp;
    }
    for (const k of sclKeys) out[k] += pd[k] * wp;
  }
  return out;
}

export function createSimulation(reducedMotion = false, occLib = null) {
  const sim = {
    time: 0,
    paused: false,
    reducedMotion,
    occLib,

    introT: reducedMotion ? INTRO_DURATION : 0,
    introDone: reducedMotion,
    introSkipSpeed: 1,
    lastAsmPing: -1,

    // Continuous 4-phase simplex transition state (ZERO backward snap on rapid phase clicks!)
    phase: 1,
    nextPhase: 1,
    requestedPhase: 1,
    phaseBlend: 1,
    phaseWeights: [0, 1, 0, 0],
    phaseStartWeights: [0, 1, 0, 0],
    phaseTransitionDur: 3.4,
    phaseTransitionPulse: 0,
    envLive: clonePhaseEnv(PHASE_DATA[1]),

    stage: 2,
    requestedStage: 2,
    stageWeights: [0, 0, 1, 0],
    stageStartWeights: [0, 0, 1, 0],
    stageBlend: 1.0,
    stageTransitionDur: 3.2,
    dormancyBlend: 0.0,
    igniteBlend: 0.0,
    prodBlend: 1.0,
    dischargeBlend: 0.0,
    ignitionSweep: 0.0,
    postAbortStage: 0,
    dischargeQueued: false,
    stageClock: 14.0,
    stageTransitionLabel: '',
    stageTransitionAlpha: 0,
    autoCycle: true,
    orbitSlow: !reducedMotion,
    resonanceView: false,
    resonanceBlend: 0,

    // Captive Star physical expansion & REAL-TIME star-driven clearance envelope (ZERO instant pre-jump!)
    starSpin: 0,
    starDrift: 0,
    starScale: STAR_SPEC.phaseScales[1],
    starScaleVel: 0,
    starClearanceScale: STAR_SPEC.phaseScales[1],
    starOutput: 1.24,
    starPulsePhase: 0,
    anomalyPulse: 0,
    anomalyCooldown: 5.5,
    radii: computeShellRadii(STAR_SPEC.phaseScales[1], 0),

    // Split 6-sector articulated rings
    ringInner: { spin: 0.2, spinOmega: 0.36, prec: 1.25, precOmega: 0.16, inc: 34 * DEG, slip: 0, sectorCant: 0 },
    ringCarrier: { spin: 1.2, spinOmega: -0.22, prec: 1.25 + PI, precOmega: -0.11, inc: 22 * DEG },
    shuttles: Array.from({ length: 12 }, (_, i) => ({
      localAng: i * (TAU / 12),
      omega: 0.28,
      load: i % 2 === 0 ? 0.026 : 0.008,
      transferGlow: 0,
      lastColIdx: -1
    })),
    gates: Array.from({ length: 6 }, (_, i) => ({
      idx: i,
      localAng: i * (TAU / 6),
      buffer: 0.006,
      blocked: false,
      blockerName: '',
      hitPos: null,
      relayPulse: 0
    })),

    // 6 Smart Coordinated Non-Hunting Aperture Collectors
    collectors: Array.from({ length: 6 }, (_, i) => ({
      az: i * (TAU / 6),
      baseAz: i * (TAU / 6),
      seekAzOffset: 0,
      targetSeekAz: 0,
      azOmega: 0.030,
      lat: (i % 2 === 0 ? 1 : -1) * (24 * DEG),
      baseLat: (i % 2 === 0 ? 1 : -1) * (24 * DEG),
      seekLatOffset: 0,
      targetSeekLat: 0,
      seekHoldTimer: 0.5 + i * 0.2,
      radius: 101.5,
      recoil: 0,
      outerOpen: 0.94,
      outerVel: 0,
      innerOpen: 0.90,
      innerVel: 0,
      louverOpen: 0.92,
      ignitionPulse: 0,
      flareProtect: 0,
      redistributionBoost: 1.0,
      buffer: 0.012,
      extractFlux: 0.62,
      linkState: 'clear',
      blockerName: '',
      hitPos: null,
      lensPos: null,
      pointingErrDeg: 0
    })),

    polarAng: [0.0, 0.8],
    polarY: 93.5,

    // Coordinated 120-degree Symmetric Outer Vault Triad + 3 Deployable Thermal-Shunt Arms
    // Starts at prec = PI/2 -> Vaults at 90° / 210° / 330° so Hero 30° camera has a wide unobstructed proscenium!
    outerFormation: {
      prec: PI * 0.5,
      precOmega: 0.014,
      nutation: 8 * DEG,
      roll: 6 * DEG,
      nutPhase: 0.4,
      symTiltX: OUTER_VAULT_SPEC.symTiltX
    },
    vaultActivity: [0.4, 0.4, 0.4], // Live transfer glow across ALL THREE Outer Vaults!

    // 6 Compact Deployable Auxiliary Field Stabilizer Drones (stowed in Vault cradles when star is compact;
    // physically undock & fly inward to ±46° mid-latitude stabilizer formation when star swells large!)
    drones: Array.from({ length: STABILIZER_DRONE_SPEC.count }, (_, i) => ({
      idx: i,
      parentVault: Math.floor(i / 2),
      bayIdx: i % 2,
      hemi: i % 2 === 0 ? 1 : -1,
      deploy: 0.0,
      pulse: 0.0
    })),

    // 16-Piece 6-Fold Symmetrical Sovereign Vessel & Stately 50s Convergence Awakening
    vesselSpin: 0.0,
    vesselConvDelta: new Float32Array(VESSEL_SPECS.length),
    vesselConvLocked: false,
    vesselCharge: 0.26,
    convActive: false,
    convAborting: false,
    convAbortStageApplied: false,
    convClock: 0,
    convBlend: 0,
    convAct: 0,
    convActNoted: 0,
    convBreath: 0,
    convAwaken: 0,         // 0..1 smooth Act 3 living awakening envelope (molten gold wave + living motion!)
    convUnifiedSpin: 0,    // Stately slow unified rotation of the assembled 16-piece Vessel
    convTilt: 0,           // Subtle living harmonic precession tilt during Act 3 Communion!
    convCount: 0,
    convVariant: 'serene', // 'serene' | 'tempered' | 'radiant'
    history: {
      flaresEndured: 0,
      dischargesCompleted: 0,
      calmTime: 0,
      instabTime: 0
    },

    // Staged Quasar Bipolar Discharge state
    dischargeBuild: 0.0,
    dischargeFlow: 0.0,
    dischargeAftermath: 0.0,

    coilEnergy: 0.60,
    reserve: 0.44,
    phaseCapacity: 1.0,
    stabilizeVent: 0.0,
    divertedFlow: 0.0,
    thermalLoad: 0.22,
    initialStoredEnergy: 0,

    ledger: {
      starExtracted: 0,
      collectorToShuttle: 0,
      shuttleToGate: 0,
      gateToVault: 0,
      discharged: 0,
      stabilizeVented: 0,
      vesselStarLeak: 0,
      vesselDecayed: 0,
      vesselReleased: 0,
      debugInjected: 0
    },

    // Authoritative Single-Snapshot Active & Blocked Energy Links
    harvestLinks: [],
    shuttleLinks: [],
    gateDocks: [],
    vaultLinks: [],
    polarFeeds: [],
    annealLinks: [],
    convLinks: [],
    blockedRelays: [],

    flareTimer: 3.8,
    flarePower: 0,
    flareColIdx: -1,
    cmeDir: [1, 0, 0],
    cmeProgress: 0,
    flareOrigin: [34, 0, 0],
    flareTarget: [110, 36, 0],

    inspectedId: null,
    inspectedInst: -1,

    asm: {
      star: 1,
      ringInner: reducedMotion ? 1 : 0,
      ringCarrier: reducedMotion ? 1 : 0,
      shuttle: reducedMotion ? 1 : 0,
      collector: reducedMotion ? 1 : 0,
      vault: reducedMotion ? 1 : 0,
      polarLoom: reducedMotion ? 1 : 0,
      vessel: reducedMotion ? 1 : 0
    },

    trans: {
      star: M4.identity(),
      ringInnerFrame: M4.identity(),
      ringInnerSectors: Array.from({ length: 6 }, () => M4.identity()),
      ringInnerSectorsInv: Array.from({ length: 6 }, () => M4.identity()),
      lensingWindows: Array.from({ length: 6 }, () => [58.8, 0, 0]),
      annealTips: Array.from({ length: 6 }, () => [54.4, 0, 0]),
      ringCarrierFrame: M4.identity(),
      ringCarrierSectors: Array.from({ length: 6 }, () => M4.identity()),
      ringCarrierSectorsInv: Array.from({ length: 6 }, () => M4.identity()),
      gatePos: Array.from({ length: 6 }, () => [73.8, 0, 0]),
      gateTip: Array.from({ length: 6 }, () => [78.2, 0, 0]),
      shuttles: Array.from({ length: 12 }, () => M4.identity()),
      shuttlesInv: Array.from({ length: 12 }, () => M4.identity()),
      shuttlePos: Array.from({ length: 12 }, () => [80.3, 0, 0]),
      shuttleIntake: Array.from({ length: 12 }, () => [82.7, 0, 0]),
      colChassis: Array.from({ length: 6 }, () => M4.identity()),
      colInv: Array.from({ length: 6 }, () => M4.identity()),
      colPos: Array.from({ length: 6 }, () => [101.5, 0, 0]),
      colMouth: Array.from({ length: 6 }, () => [98.5, 0, 0]),
      colEmitter: Array.from({ length: 6 }, () => [97.1, 0, 0]),
      colAimDir: Array.from({ length: 6 }, () => [-1, 0, 0]),
      colBladesInner: Array.from({ length: 18 }, () => M4.identity()),
      colBladesInnerInv: Array.from({ length: 18 }, () => M4.identity()),
      colBladesOuter: Array.from({ length: 18 }, () => M4.identity()),
      colBladesOuterInv: Array.from({ length: 18 }, () => M4.identity()),
      polarLooms: [M4.identity(), M4.identity()],
      polarInv: [M4.identity(), M4.identity()],
      outerFormationMat: M4.identity(),
      vaults: [M4.identity(), M4.identity(), M4.identity()],
      vaultInv: [M4.identity(), M4.identity(), M4.identity()],
      vaultCenters: [[152, 0, 0], [-76, 0, -131], [-76, 0, 131]],
      drones: Array.from({ length: STABILIZER_DRONE_SPEC.count }, () => M4.identity()),
      dronesInv: Array.from({ length: STABILIZER_DRONE_SPEC.count }, () => M4.identity()),
      dronePos: Array.from({ length: STABILIZER_DRONE_SPEC.count }, () => [162, 0, 0]),
      droneLens: Array.from({ length: STABILIZER_DRONE_SPEC.count }, () => [158, 0, 0]),
      // 9 Receiver & Crucible ports (3 per Vault across ALL THREE Outer Vaults!)
      vaultReceivers: Array.from({ length: 9 }, () => [146, 0, 0]),
      vaultCrucibles: Array.from({ length: 9 }, () => [152, 0, 0]),
      vaultCrucibleEmitters: Array.from({ length: 9 }, () => [145, 0, 0]),
      vessel: Array.from({ length: VESSEL_SPECS.length }, () => M4.identity()),
      vesselInv: Array.from({ length: VESSEL_SPECS.length }, () => M4.identity()),
      vesselPos: Array.from({ length: VESSEL_SPECS.length }, () => [0, 50, 0]),
      vesselRecv: Array.from({ length: VESSEL_SPECS.length }, () => [0, 50, 0]),
      vesselAimDir: Array.from({ length: VESSEL_SPECS.length }, () => [0, -1, 0]),
      vesselUpDir: Array.from({ length: VESSEL_SPECS.length }, () => [0, 1, 0]),
      cosmos: Array.from({ length: COSMOS_SPECS.length }, () => M4.identity())
    }
  };
  sim.initialStoredEnergy = getTotalStoredEnergy(sim);
  updateTransforms(sim);
  return sim;
}

export function attachOcclusionLibrary(sim, occLib) {
  sim.occLib = occLib;
}

export function evalEnvironment(sim) {
  const e = sim.envLive;
  const cv = sim.convBlend;
  const convStar = sim.convVariant === 'radiant' ? [1.0, 0.92, 0.68] : [1.0, 0.87, 0.54];
  const convCorona = sim.convVariant === 'tempered' ? [0.96, 0.72, 0.44] : [1.0, 0.74, 0.30];
  const starCol = V3.lerp(e.starCol, convStar, cv * 0.78);
  const coronaCol = V3.lerp(e.coronaCol, convCorona, cv * 0.78);
  const keyCol = V3.scale(e.keyCol, e.keyMul);
  const instab = e.instab * (1 - cv);
  const wS = sim.stageWeights || [0, 0, 1, 0];
  const stagePowMul = lerp(wS[0] * 0.72 + wS[1] * 1.08 + wS[2] * 1.0 + wS[3] * 1.04, 1.0, cv);
  const starPow = clamp(e.starBasePow * stagePowMul * (0.88 + sim.coilEnergy * 0.16 + sim.dischargeFlow * 0.26) * (1 + cv * 0.34), 0.34, 1.92);

  return {
    starCol,
    coronaCol,
    keyCol,
    skyAmb: e.skyAmb,
    gndAmb: e.gndAmb,
    instab,
    starPow,
    starBasePow: e.starBasePow,
    starBaseScale: e.starBaseScale,
    exposure: e.exposure * (1 + cv * 0.04),
    bloom: clamp(0.13 + sim.dischargeFlow * 0.12 + cv * 0.14, 0.10, 0.34),
    phaseMul: e.phaseMul,
    shuttleSpeed: e.shuttleSpeed,
    colAzOmega: e.colAzOmega,
    vaultDriftMul: e.vaultDriftMul,
    jetScale: e.jetScale,
    harvestCol: e.harvestCol,
    opticalCol: e.opticalCol,
    jetCol: e.jetCol,
    promSecCol: e.promSecCol
  };
}

/** Interruptible continuous phase retargeting from EXACT live interpolated weights & radii! */
export function requestPhase(sim, idx, instant = false) {
  idx = clamp(idx | 0, 0, 3);
  sim.requestedPhase = idx;
  sim.nextPhase = idx;

  if (instant || sim.reducedMotion) {
    sim.phase = idx;
    sim.phaseBlend = 1;
    sim.phaseWeights = [0, 0, 0, 0];
    sim.phaseWeights[idx] = 1;
    sim.phaseStartWeights = [...sim.phaseWeights];
    sim.envLive = clonePhaseEnv(PHASE_DATA[idx]);
    sim.phaseCapacity = phaseCapacityFor(idx);
    // In instant mode (e.g., reduced motion / deterministic test setup), snap star, shells & drones together safely!
    sim.starClearanceScale = STAR_SPEC.phaseScales[idx];
    sim.starScale = STAR_SPEC.phaseScales[idx];
    sim.starScaleVel = 0;
    sim.flarePower = 0;
    sim.cmeProgress = 0;
    sim.radii = computeShellRadii(sim.starClearanceScale, sim.convBlend);
    sim.polarY = sim.radii.polarYNorm;
    for (let i = 0; i < 6; i++) sim.collectors[i].radius = sim.radii.collectorBaseR;
    const snapDroneDep = smoothstep(STABILIZER_DRONE_SPEC.deployStartScale, STABILIZER_DRONE_SPEC.deployFullScale, sim.starScale) * (1 - sim.convBlend);
    for (let i = 0; i < STABILIZER_DRONE_SPEC.count; i++) sim.drones[i].deploy = snapDroneDep;
    updateTransforms(sim);
    return;
  }

  // If already completely settled on idx, nothing to restart
  if (sim.phaseWeights[idx] > 0.999 && sim.phaseBlend >= 0.999) return;

  // Snapshot live current weights so retargeting NEVER snaps back to a stale old phase!
  sim.phaseStartWeights = [...sim.phaseWeights];
  // Set dominant current phase label cleanly
  let bestP = 0;
  for (let p = 1; p < 4; p++) if (sim.phaseWeights[p] > sim.phaseWeights[bestP]) bestP = p;
  sim.phase = bestP;
  sim.phaseBlend = 0;
}

function setActiveStage(sim, target, instant = false) {
  target = clamp(target | 0, 0, 3);
  if (instant || sim.reducedMotion) {
    sim.stage = target;
    sim.stageWeights = [0, 0, 0, 0];
    sim.stageWeights[target] = 1;
    sim.stageStartWeights = [...sim.stageWeights];
    sim.stageBlend = 1.0;
    sim.stageClock = 0;
    return;
  }
  if (sim.stage === target && sim.stageBlend >= 0.999) return;
  sim.stageStartWeights = [...sim.stageWeights];
  sim.stage = target;
  sim.stageBlend = 0.0;
  sim.stageClock = 0;
}

export function requestStage(sim, target, instant = false) {
  target = clamp(target | 0, 0, 3);
  sim.requestedStage = target;
  if (sim.convActive && !sim.convAborting) {
    sim.convAborting = true;
    sim.convAbortStageApplied = false;
    sim.convAct = 4;
    sim.postAbortStage = target;
    sim.stageTransitionLabel = `Releasing alignment for ${STAGE_NAMES[target]}`;
    sim.stageTransitionAlpha = 1.0;
    return;
  }
  if (target === 3) {
    if (sim.reserve >= 0.14) {
      sim.dischargeQueued = false;
      setActiveStage(sim, 3, instant);
    } else {
      sim.dischargeQueued = true;
      setActiveStage(sim, 2, instant);
      sim.stageTransitionLabel = 'Charging reserve for Discharge';
      sim.stageTransitionAlpha = 1.0;
    }
  } else {
    sim.dischargeQueued = false;
    setActiveStage(sim, target, instant);
  }
}

export function replayIntro(sim, reducedMotion = false) {
  sim.convActive = false;
  sim.convAborting = false;
  sim.convClock = 0;
  sim.convBlend = 0;
  sim.convAct = 0;
  sim.convActNoted = 0;
  sim.convAwaken = 0;
  sim.convUnifiedSpin = 0;
  sim.convTilt = 0;
  if (sim.vesselConvDelta) sim.vesselConvDelta.fill(0);
  sim.vesselConvLocked = false;
  sim.introT = reducedMotion ? INTRO_DURATION : 0;
  sim.introDone = reducedMotion;
  sim.introSkipSpeed = 1;
  sim.lastAsmPing = -1;
  sim.dischargeQueued = false;
  sim.requestedStage = 2;
  setActiveStage(sim, 2, true);
  sim.stageClock = 3.0;
}

export function skipIntro(sim) {
  if (!sim.introDone) sim.introSkipSpeed = 5.5;
}

/** Accounted debug reserve injection (logs to ledger.debugInjected so FCU conservation stays exact!) */
export function injectDebugReserve(sim, targetReserve = 0.88) {
  const tgt = clamp(targetReserve, 0, sim.phaseCapacity);
  const delta = tgt - sim.reserve;
  if (delta > 0) {
    sim.reserve += delta;
    sim.ledger.debugInjected += delta;
  } else if (delta < 0) {
    sim.reserve += delta;
    sim.ledger.stabilizeVented += -delta;
  }
}

/** Properly accounted debug helper (logs injected charge to sim.ledger.debugInjected so conservation stays exact!) */
export function injectDebugConvergence(sim) {
  sim.introT = INTRO_DURATION;
  sim.introDone = true;
  requestPhase(sim, 1, true);
  const delta = max(0, 0.996 - sim.vesselCharge);
  sim.vesselCharge += delta;
  sim.ledger.debugInjected += delta;
  stepSimulation(sim, 0.05);
}

function invertRigidM4(m) {
  const r00 = m[0], r01 = m[4], r02 = m[8],  tx = m[12];
  const r10 = m[1], r11 = m[5], r12 = m[9],  ty = m[13];
  const r20 = m[2], r21 = m[6], r22 = m[10], tz = m[14];
  const out = new Float32Array(16);
  out[0] = r00; out[4] = r10; out[8]  = r20; out[12] = -(r00 * tx + r10 * ty + r20 * tz);
  out[1] = r01; out[5] = r11; out[9]  = r21; out[13] = -(r01 * tx + r11 * ty + r21 * tz);
  out[2] = r02; out[6] = r12; out[10] = r22; out[14] = -(r02 * tx + r12 * ty + r22 * tz);
  out[3] = 0;   out[7] = 0;   out[11] = 0;   out[15] = 1;
  return out;
}

function chooseConvVariant(sim) {
  if (sim.history.flaresEndured >= 2 || sim.history.instabTime > 12) return 'tempered';
  if (sim.history.dischargesCompleted >= 1) return 'radiant';
  return 'serene';
}

/* ═══════════════════════════════════════════════════════════════════════════
   MAIN SIMULATION STEP — COHERENT AUTHORITATIVE SNAPSHOT ORDER
   ═══════════════════════════════════════════════════════════════════════════ */
export function stepSimulation(sim, dt, hooks = null, rng = Math.random) {
  if (sim.paused) {
    updateTransforms(sim);
    return;
  }
  sim.time += dt;
  sim.stageTransitionAlpha = max(0, sim.stageTransitionAlpha - dt * 0.28);

  // ── 1. OPENING ASSEMBLY PROGRESSION ──
  if (!sim.introDone) {
    sim.introT = min(INTRO_DURATION, sim.introT + dt * sim.introSkipSpeed);
    const pingIdx = Math.floor(sim.introT * 2.0);
    if (pingIdx > sim.lastAsmPing && sim.introSkipSpeed < 2.0 && hooks && hooks.onAssemblyPulse) {
      sim.lastAsmPing = pingIdx;
      const a = pingIdx * 1.15;
      const rr = lerp(56, 138, clamp(sim.introT / INTRO_DURATION, 0, 1));
      hooks.onAssemblyPulse(cylPos(rr, a, sin(pingIdx) * 26), sim.introT / INTRO_DURATION);
    }
    if (sim.introT >= INTRO_DURATION) {
      sim.introDone = true;
      sim.introSkipSpeed = 1;
    }
  }
  const it = sim.introT;
  sim.asm.star        = 1.0;
  sim.asm.ringInner   = smoothstep(0.45, 2.35, it);
  sim.asm.ringCarrier = smoothstep(1.15, 3.10, it);
  sim.asm.shuttle     = smoothstep(2.05, 3.65, it);
  sim.asm.collector   = smoothstep(2.20, 4.35, it);
  sim.asm.vault       = smoothstep(2.75, 5.35, it);
  sim.asm.polarLoom   = smoothstep(3.60, 5.80, it);
  sim.asm.vessel      = smoothstep(4.55, 6.55, it);

  // ── 2. CONTINUOUS 4-PHASE SIMPLEX BLENDING (RESPONSIVE IMMEDIATE ONSET, ZERO BACKWARD SNAP!) ──
  if (sim.phaseBlend < 1) {
    sim.phaseBlend = min(1, sim.phaseBlend + dt / sim.phaseTransitionDur);
    // Responsive onset (pow 0.78) + smoothstep tail: immediate organic reaction on click, velvety long settle!
    const s = smoothstep(0, 1, pow(sim.phaseBlend, 0.78));
    let sum = 0;
    for (let p = 0; p < 4; p++) {
      const tgt = p === sim.requestedPhase ? 1 : 0;
      sim.phaseWeights[p] = lerp(sim.phaseStartWeights[p], tgt, s);
      sum += sim.phaseWeights[p];
    }
    if (sum > 1e-6) for (let p = 0; p < 4; p++) sim.phaseWeights[p] /= sum;
    if (sim.phaseBlend >= 1) {
      sim.phase = sim.requestedPhase;
      sim.phaseWeights = [0, 0, 0, 0];
      sim.phaseWeights[sim.requestedPhase] = 1;
    }
  }

  const [wRek, wZen, wIns, wDep] = sim.phaseWeights;
  const calmWeight = wRek + wZen;
  sim.envLive = blendEnvFromWeights(sim.phaseWeights);
  const tgtTransPulse = sim.phaseBlend < 1 ? sin(sim.phaseBlend * PI) : 0;
  sim.phaseTransitionPulse = damp(sim.phaseTransitionPulse, tgtTransPulse, 2.5, dt);

  const blendedCap = wRek * phaseCapacityFor(0) + wZen * phaseCapacityFor(1) + wIns * phaseCapacityFor(2) + wDep * phaseCapacityFor(3);
  sim.phaseCapacity = damp(sim.phaseCapacity, blendedCap, 1.5, dt);
  const env = evalEnvironment(sim);
  sim.resonanceBlend = damp(sim.resonanceBlend, sim.resonanceView ? 1 : 0, 5.5, dt);

  // Track recent operational history for history-dependent Convergence variation
  if (sim.introDone && !sim.convActive) {
    if (wIns > 0.5) sim.history.instabTime += dt;
    else if (calmWeight > 0.6) {
      sim.history.calmTime += dt;
      sim.history.instabTime = max(0, sim.history.instabTime - dt * 0.15);
    }
  }

  // ── 3. CONTINUOUS STAGE WEIGHTS, AUTONOMOUS CYCLE & 4-ACT CONVERGENCE AWAKENING ──
  if (sim.stageBlend < 1.0) {
    sim.stageBlend = min(1.0, sim.stageBlend + dt / sim.stageTransitionDur);
    const ss = smootherstep(0, 1, sim.stageBlend);
    let sSum = 0;
    for (let s = 0; s < 4; s++) {
      const tgt = s === sim.stage ? 1 : 0;
      sim.stageWeights[s] = lerp(sim.stageStartWeights[s], tgt, ss);
      sSum += sim.stageWeights[s];
    }
    if (sSum > 1e-6) for (let s = 0; s < 4; s++) sim.stageWeights[s] /= sSum;
    if (sim.stageBlend >= 1.0) {
      sim.stageWeights = [0, 0, 0, 0];
      sim.stageWeights[sim.stage] = 1;
    }
  }

  if (!sim.convActive && sim.introDone) {
    sim.stageClock += dt;
    if (sim.dischargeQueued && sim.reserve >= 0.14) {
      sim.dischargeQueued = false;
      setActiveStage(sim, 3);
      sim.stageTransitionLabel = 'Reserve charged · commencing Discharge';
      sim.stageTransitionAlpha = 1.0;
    }
    if (sim.autoCycle && !sim.dischargeQueued) {
      // Contemplative, monumental autonomous cycle pacing (24s Dormancy -> 18s Ignition -> 52s Production -> 24s Discharge)
      const cap = sim.phaseCapacity;
      const avgInnerOpen = sim.collectors.reduce((s, c) => s + c.innerOpen, 0) / 6;
      if (sim.stage === 0 && sim.stageClock > 24.0 && sim.thermalLoad < 0.34) {
        sim.requestedStage = 1; setActiveStage(sim, 1);
      } else if (sim.stage === 1 && sim.stageClock > 18.0 && avgInnerOpen > 0.65 && sim.coilEnergy > 0.42) {
        sim.requestedStage = 2; setActiveStage(sim, 2);
      } else if (sim.stage === 2 && (sim.reserve >= cap * 0.90 || (sim.stageClock > 52.0 && sim.reserve >= 0.16))) {
        sim.requestedStage = 3; setActiveStage(sim, 3);
      } else if (sim.stage === 3 && (sim.reserve <= 0.032 || sim.stageClock > 24.0)) {
        sim.history.dischargesCompleted++;
        sim.dischargeAftermath = 1.0;
        sim.requestedStage = 0; setActiveStage(sim, 0);
        sim.stageTransitionLabel = 'Discharge complete · cooling down';
        sim.stageTransitionAlpha = 1.0;
      }
    }
  }

  // Unhurried, Stately 50s Convergence Transfiguration & Seamless Post-Convergence Handoff!
  if (sim.convActive) {
    if (wIns > 0.58 && !sim.convAborting && sim.convAct < 4) {
      sim.convAborting = true;
      sim.convAbortStageApplied = false;
      sim.convAct = 4;
      sim.postAbortStage = 0;
      sim.stageTransitionLabel = 'Magnetic shear disrupting alignment';
      sim.stageTransitionAlpha = 1.0;
    }

    if (sim.convAborting) {
      if (!sim.convAbortStageApplied) {
        sim.convAbortStageApplied = true;
        const nextSt = sim.postAbortStage || 0;
        if (nextSt === 3 && sim.reserve < 0.14) {
          sim.dischargeQueued = true;
          sim.requestedStage = 3;
          setActiveStage(sim, 2);
        } else {
          sim.requestedStage = nextSt;
          setActiveStage(sim, nextSt);
        }
      }
      sim.convBlend = max(0, sim.convBlend - dt / 8.0);
      sim.convAwaken = damp(sim.convAwaken, 0, 1.8, dt);
      sim.convTilt = damp(sim.convTilt, 0, 1.5, dt);
      const rel = min(max(0, sim.vesselCharge - 0.22), dt * 0.11);
      sim.vesselCharge -= rel;
      sim.ledger.vesselReleased += rel;
      sim.divertedFlow = damp(sim.divertedFlow, 0, 1.6, dt);
      if (sim.convBlend <= 0.001) {
        sim.convActive = false;
        sim.convAborting = false;
        sim.convAbortStageApplied = false;
        sim.convClock = 0;
        sim.convBlend = 0;
        sim.convAct = 0;
        sim.convActNoted = 0;
        sim.convAwaken = 0;
        sim.convTilt = 0;
        sim.convUnifiedSpin = 0;
        sim.vesselConvLocked = false;
        sim.postAbortStage = 0;
        if (hooks && hooks.onConvergenceEnd) hooks.onConvergenceEnd(sim);
      }
    } else {
      sim.convClock += dt;
      const act1Dur = sim.convVariant === 'tempered' ? 12.0 : 10.5; // Act 1: Unhurried stillness & opening
      const act2End = act1Dur + 13.5;                               // Act 2: Slow gravitational assembly of 16-piece Vessel
      const act3End = act2End + 14.5;                               // Act 3: Living Awakening (reforging the fallen star)
      const act4End = act3End + 15.0;                               // Act 4: Graceful 15s uncoupling & reserve surge into vaults!
      sim.divertedFlow = damp(sim.divertedFlow, 0.90 * (1 - smoothstep(act3End - 2.0, act4End - 1.0, sim.convClock)), 1.4, dt);

      if (sim.convClock < act1Dur) {
        sim.convAct = 1;
        if (sim.convActNoted < 1) {
          sim.convActNoted = 1;
          sim.stageTransitionLabel = 'Rings halting for core alignment';
          sim.stageTransitionAlpha = 1.0;
        }
        sim.convBlend = smootherstep(0.0, act1Dur, sim.convClock) * 0.30;
        sim.convAwaken = 0;
        sim.convTilt = damp(sim.convTilt, 0, 2.0, dt);
      } else if (sim.convClock < act2End) {
        sim.convAct = 2;
        if (sim.convActNoted < 2) {
          sim.convActNoted = 2;
          sim.stageTransitionLabel = 'Sixteen segments locking around the star';
          sim.stageTransitionAlpha = 1.0;
        }
        sim.convBlend = lerp(0.30, 1.0, smootherstep(act1Dur, act2End, sim.convClock));
        sim.convAwaken = smootherstep(act2End - 3.5, act2End, sim.convClock) * 0.25;
        sim.convTilt = damp(sim.convTilt, 0, 2.0, dt);
      } else if (sim.convClock < act3End) {
        sim.convAct = 3;
        if (sim.convActNoted < 3) {
          sim.convActNoted = 3;
          sim.stageTransitionLabel = 'Reforging the fallen star · core stabilized';
          sim.stageTransitionAlpha = 1.0;
        }
        sim.convBlend = 1.0;
        const a3 = (sim.convClock - act2End) / (act3End - act2End);
        const awakenEnv = sin(clamp(a3, 0, 1) * PI);
        sim.convAwaken = lerp(0.25, 1.0, smoothstep(0.0, 0.24, a3)) * (1.0 - smoothstep(0.76, 1.0, a3) * 0.75);
        // Slow, stately unified living rotation & subtle harmonic precession of the assembled 16-piece Vessel!
        sim.convUnifiedSpin += dt * 0.11 * smoothstep(0.0, 0.25, a3) * (1.0 - smoothstep(0.78, 1.0, a3));
        sim.convTilt = damp(sim.convTilt, sin(a3 * TAU) * (6.5 * DEG) * awakenEnv, 1.6, dt);
        // Reforging cools instability stress & balances the star into serene Zenith
        sim.history.instabTime = max(0, sim.history.instabTime - dt * 2.5);
      } else if (sim.convClock < act4End) {
        if (sim.convAct !== 4) {
          // Pre-transition smoothly into Ignition AT THE START of 15s Act 4 -> warm rekindled sweep, ZERO snap!
          sim.convAct = 4;
          sim.convActNoted = 4;
          sim.requestedStage = 1;
          setActiveStage(sim, 1);
          sim.stageTransitionLabel = 'Star rekindled · reserve surging into vaults';
          sim.stageTransitionAlpha = 1.0;
        }
        const rT = smootherstep(act3End, act4End, sim.convClock);
        sim.convBlend = 1.0 - rT;
        sim.convAwaken = damp(sim.convAwaken, 0, 2.0, dt);
        sim.convTilt = damp(sim.convTilt, 0, 2.2, dt);
        // Real conserved mechanical payoff: 55% of Vessel charge surges back into Vault Reserve!
        const targetCharge = lerp(1.0, 0.22, rT);
        const rel = max(0, sim.vesselCharge - targetCharge);
        if (rel > 0) {
          sim.vesselCharge -= rel;
          const toRes = min(max(0, 1.0 - sim.reserve), rel * 0.55);
          sim.reserve += toRes;
          sim.ledger.vesselReleased += (rel - toRes);
          for (let vi = 0; vi < 3; vi++) sim.vaultActivity[vi] = max(sim.vaultActivity[vi], 0.72 * (1 - rT));
        }
      } else {
        const rem = max(0, sim.vesselCharge - 0.22);
        if (rem > 0) {
          sim.vesselCharge -= rem;
          const toRes = min(max(0, 1.0 - sim.reserve), rem * 0.55);
          sim.reserve += toRes;
          sim.ledger.vesselReleased += (rem - toRes);
        }
        sim.convActive = false;
        sim.convAborting = false;
        sim.convClock = 0;
        sim.convBlend = 0;
        sim.convAct = 0;
        sim.convActNoted = 0;
        sim.convAwaken = 0;
        sim.convTilt = 0;
        sim.convUnifiedSpin = 0;
        sim.vesselConvLocked = false;
        sim.history.flaresEndured = 0;
        sim.history.instabTime = 0;
        if (sim.stage !== 1) {
          sim.requestedStage = 1;
          setActiveStage(sim, 1);
        }
        if (hooks && hooks.onConvergenceEnd) hooks.onConvergenceEnd(sim);
      }
    }
  } else {
    sim.convAwaken = 0;
    sim.convTilt = 0;
  }
  const cv = sim.convBlend;
  sim.convBreath += dt * 0.92;

  const [wDorm, wIgn, wProd, wDis] = sim.stageWeights;
  sim.dormancyBlend = wDorm * (1 - cv);
  sim.igniteBlend = wIgn * (1 - cv);
  sim.prodBlend = wProd * (1 - cv);
  sim.dischargeBlend = wDis * (1 - cv);
  sim.ignitionSweep = (sim.ignitionSweep + dt * (1.25 + env.phaseMul * 0.85) * (0.3 + wIgn * 0.7)) % 6.0;

  // ── 4. ANTICIPATORY CLEARANCE SCHEDULER & DRAMATIC STAR EXPANSION ──
  // Inner shells expand FIRST so the photosphere NEVER arrives before space is cleared!
  sim.starPulsePhase += dt * (sim.convActive ? 1.35 : 1.0);
  sim.anomalyPulse = max(0, sim.anomalyPulse - dt * 0.48);
  if (!sim.convActive && sim.introDone) {
    sim.anomalyCooldown -= dt;
    if (sim.anomalyCooldown <= 0) {
      sim.anomalyCooldown = 9.0 + wIns * 3.5;
      sim.anomalyPulse = 1.0;
      if (hooks && hooks.onAnomalyPulse) hooks.onAnomalyPulse(sim);
    }
  }

  // Instability Directional Coronal Mass Ejection (CME) Surges (Weighty radial blasts — ZERO cheap wobble or curved noodles!)
  sim.flarePower *= exp(-dt * (env.instab < 0.20 ? 3.2 : 1.05));
  if (sim.flarePower > 0.01) sim.cmeProgress = min(1.0, sim.cmeProgress + dt * 0.72);
  else sim.cmeProgress = 0;
  if (env.instab > 0.45 && cv < 0.1 && sim.introDone) {
    sim.flareTimer -= dt;
    if (sim.flareTimer <= 0) {
      sim.flareTimer = 4.6 + rng() * 2.6;
      const ci = Math.floor(rng() * 6);
      sim.flareColIdx = ci;
      sim.flarePower = 1.0;
      sim.cmeProgress = 0.0;
      sim.history.flaresEndured++;
      const cPos = sim.trans.colPos[ci];
      const dir = V3.norm(cPos);
      sim.cmeDir = dir;
      sim.flareOrigin = V3.scale(dir, getStarPhysicalRadius(sim.starScale));
      sim.flareTarget = [...sim.trans.colMouth[ci]];
      sim.collectors[ci].flareProtect = 1.0;
      if (hooks && hooks.onFlare) hooks.onFlare(sim.flareTarget, ci);
    }
  }

  const liveDriftRate = 0.14 + wZen * 0.06 + wIns * 0.65 - wDep * 0.09;
  sim.starDrift += dt * liveDriftRate;
  sim.starSpin += dt * (0.036 + env.instab * 0.045) * (1 - cv * 0.52);

  // REAL-TIME STAR-DRIVEN EXPANSION & CONTRACTION — FULL-SIZE STAR IN CONVERGENCE (NEVER SHRINKS!)
  const starGoal = env.starBaseScale * (1 + sim.flarePower * STAR_SPEC.flareScaleBoost + cv * 0.035 * (0.5 + 0.5 * sin(sim.convBreath)));

  // Smooth organic stellar breathing — responsive right away with weighty critically-damped inertia
  const starAcc = (starGoal - sim.starScale) * 6.5 - sim.starScaleVel * 5.0;
  sim.starScaleVel += starAcc * dt;
  sim.starScale = clamp(sim.starScale + sim.starScaleVel * dt, 0.85, 2.04);

  // Real-time clearance envelope follows live starScale smoothly (+ subtle forward swell pad while expanding!)
  const swellLead = max(0, sim.starScaleVel) * 0.42;
  const liveDesiredClearance = sim.starScale + swellLead;
  sim.starClearanceScale = damp(sim.starClearanceScale, liveDesiredClearance, swellLead > 0.002 ? 7.0 : 5.0, dt);
  sim.starClearanceScale = max(sim.starClearanceScale, sim.starScale);
  sim.starOutput = damp(sim.starOutput, env.starPow * (1 - sim.flarePower * 0.10), 2.4, dt);

  sim.radii = computeShellRadii(sim.starClearanceScale, cv);
  const radii = sim.radii;

  // ── 5. RIGID-BODY KINEMATICS (ZERO WOBBLE, ZERO FAST CONVERGENCE WHIP, C2-SMOOTH POST-CONV RELEASE!) ──
  const wake = smoothstep(3.0, 5.0, it);
  const convSlow = 1.0 - smootherstep(0.0, 0.72, cv);

  // 5A. Precessing & Locking/Splitting Inner + Carrier Rings (100% continuous in Depletion & Zenith!)
  const stageMul = wDorm * 0.08 + wIgn * 0.85 + wProd * 1.0 + wDis * 1.25;
  const phaseMul = env.phaseMul;
  const ringMul = stageMul * phaseMul * wake * convSlow;

  let wSpinIn = 0.30 * ringMul;
  let wPrecIn = 0.14 * ringMul;
  sim.ringInner.spinOmega = damp(sim.ringInner.spinOmega, wSpinIn, 1.25, dt);
  sim.ringInner.precOmega = damp(sim.ringInner.precOmega, wPrecIn, 1.25, dt);
  sim.ringInner.spin += sim.ringInner.spinOmega * dt;
  sim.ringInner.prec += sim.ringInner.precOmega * dt;

  // Steady, weighty inclination per stage (smooth C2 glide into & out of equatorial alignment!)
  const baseIncIn = (wDorm * 8 + wIgn * 22 + wProd * 30 + wDis * 38) * DEG;
  const convFlat = smootherstep(0.04, 0.52, cv);
  sim.ringInner.inc = damp(sim.ringInner.inc, lerp(baseIncIn, 0, convFlat), 1.45, dt);
  // Steady armored broadside baffle cant ONLY when parted in Instability (ZERO jitter!)
  const tgtCant = env.instab * (1 - cv) * smoothstep(0.14, 0.45, radii.ringSplitFactor) * (15 * DEG);
  sim.ringInner.sectorCant = damp(sim.ringInner.sectorCant, tgtCant, 1.6, dt);

  let wSpinCar = -0.18 * ringMul;
  let wPrecCar = -0.09 * ringMul;
  sim.ringCarrier.spinOmega = damp(sim.ringCarrier.spinOmega, wSpinCar, 1.25, dt);
  sim.ringCarrier.precOmega = damp(sim.ringCarrier.precOmega, wPrecCar, 1.25, dt);
  sim.ringCarrier.spin += sim.ringCarrier.spinOmega * dt;
  sim.ringCarrier.prec += sim.ringCarrier.precOmega * dt;
  const baseIncCar = (wDorm * 6 + wIgn * 16 + wProd * 20 + wDis * 27) * DEG;
  sim.ringCarrier.inc = damp(sim.ringCarrier.inc, lerp(baseIncCar, 0, convFlat), 1.45, dt);

  if (sim.convActive && cv > 0.18 && !sim.convAborting && sim.convAct < 4) {
    const lockK = (1 - exp(-0.52 * dt)) * smootherstep(0.18, 0.88, cv); // Monumental, unhurried lock (zero abrupt grab!)
    const step60 = TAU / 6;
    const totIn = sim.ringInner.prec + sim.ringInner.spin;
    const tgtIn = Math.round((totIn - PI / 6) / step60) * step60 + PI / 6;
    sim.ringInner.spin += (tgtIn - totIn) * lockK;

    const totCar = sim.ringCarrier.prec + sim.ringCarrier.spin;
    const tgtCar = Math.round((totCar - PI / 6) / step60) * step60 + PI / 6;
    sim.ringCarrier.spin += (tgtCar - totCar) * lockK;
  }

  // 5B. Shuttles gliding smoothly on live adaptive Carrier Track
  const tgtShSpeed = lerp(env.shuttleSpeed, 0.030, wDorm) * wake * convSlow;
  for (let i = 0; i < 12; i++) {
    const sh = sim.shuttles[i];
    sh.omega = damp(sh.omega, tgtShSpeed, 1.25, dt);
    sh.localAng += sh.omega * dt;
    sh.transferGlow = max(0, sh.transferGlow - dt * 1.8);
  }

  // 5C. Aperture Collectors (weighty CME armor slam recoil, ZERO abrupt post-Convergence snap!)
  const shieldedCount = sim.collectors.filter(c => c.flareProtect > 0.12).length;
  const redistFactor = shieldedCount > 0 ? clamp(1.0 + shieldedCount * 0.16, 1.0, 1.42) : 1.0;

  for (let i = 0; i < 6; i++) {
    const col = sim.collectors[i];
    col.flareProtect = max(0, col.flareProtect - dt * 0.22);
    col.redistributionBoost = damp(col.redistributionBoost, col.flareProtect > 0.12 ? 0.0 : redistFactor, 2.4, dt);

    const seekMask = 1.0 - smootherstep(0.04, 0.56, cv);
    if (sim.convActive && !sim.convAborting && sim.convAct < 4) {
      // Park Collectors slowly at 0°, 60°, 120°, 180°, 240°, 300° — framing the 30° Hero sightline WIDE OPEN!
      const convAz = i * (TAU / 6);
      let dAz = ((convAz - col.az + PI) % TAU + TAU) % TAU - PI;
      col.az += dAz * (1 - exp(-0.56 * dt)) * smootherstep(0.08, 0.78, cv);
      col.baseAz = col.az;
      col.targetSeekAz = 0;
      col.targetSeekLat = 0;
      col.seekAzOffset = damp(col.seekAzOffset, 0, 1.2, dt);
      col.seekLatOffset = damp(col.seekLatOffset, 0, 1.2, dt);
      col.azOmega = damp(col.azOmega, 0, 1.1, dt);
    } else {
      const tgtAzOm = lerp(env.colAzOmega, 0.004, wDorm) * wake * convSlow;
      col.azOmega = damp(col.azOmega, tgtAzOm, 1.1, dt);
      col.baseAz += col.azOmega * dt;
      col.seekAzOffset = damp(col.seekAzOffset, col.targetSeekAz * seekMask, 0.65, dt);
      col.seekLatOffset = damp(col.seekLatOffset, col.targetSeekLat * seekMask, 0.65, dt);
      col.az = col.baseAz + col.seekAzOffset;
    }

    const convColLat = (i % 2 === 0 ? 1 : -1) * (16 * DEG);
    const normLat = clamp(col.baseLat + col.seekLatOffset + sin(sim.time * 0.18 + i * 1.1) * (2.2 * DEG), -34 * DEG, 34 * DEG);
    const tgtLat = lerp(normLat, convColLat, smootherstep(0.10, 0.86, cv));
    col.lat = damp(col.lat, tgtLat, 1.15, dt);

    // Weighty hydraulic recoil slam when hit by an Instability CME surge (up to +5.8 units, smoothly damped!)
    const tgtRecoil = min(5.8, col.flareProtect > 0.04 ? 5.8 * smoothstep(0.04, 0.30, col.flareProtect) : 0);
    col.recoil = damp(col.recoil, tgtRecoil, col.flareProtect > 0.12 ? 6.5 : 1.4, dt);
    const stageRadAdj = wDorm * 3.2 + wDis * 3.0;
    const tgtR = lerp(radii.collectorBaseR + stageRadAdj, radii.collectorConvR, smootherstep(0.08, 0.86, cv)) + col.recoil;
    col.radius = max(damp(col.radius, tgtR, 2.6, dt), radii.shuttleR + 23.0);

    // Distinct smooth-blended petal postures per stage (silky slow uncoupling during Act 4!)
    const startT = i * 0.72; // Slow stately clockwise Ignition bloom wave across all 6 collectors!
    const ignWave = smoothstep(0.0, 1.0, cos((sim.ignitionSweep - i) * (PI / 3)) * 0.5 + 0.5);
    const ignOuter = lerp(0.06, 1.14, smoothstep(startT, startT + 2.2, sim.stageClock)) * (0.88 + 0.12 * ignWave);
    const ignInner = lerp(0.04, 0.98, smoothstep(startT + 0.8, startT + 3.2, sim.stageClock)) * (0.88 + 0.12 * ignWave);
    col.ignitionPulse = wIgn * (1 - cv) * clamp(smoothstep(startT, startT + 1.2, sim.stageClock) * (0.50 + 0.55 * ignWave), 0, 1.20);

    const isLensed = col.linkState === 'lensed';
    const isOcc = col.linkState === 'occluded';
    const prodOuter = clamp(0.95 + 0.03 * sin(sim.time * 0.65 + i) + (col.redistributionBoost - 1.0) * 0.25, 0.65, 1.18);
    const prodInner = clamp((isLensed ? 1.04 : isOcc ? 0.56 : 0.90) + 0.03 * sin(sim.time * 0.85 + i * 1.7), 0.45, 1.12);

    let wantOuter = wDorm * 0.02 + wIgn * ignOuter + wProd * prodOuter + wDis * 1.18;
    let wantInner = wDorm * 0.02 + wIgn * ignInner + wProd * prodInner + wDis * 1.08;
    if (col.flareProtect > 0.06) { wantOuter = 0.02; wantInner = 0.02; }
    if (cv > 0.04) {
      const cf = smootherstep(0.04, 0.86, cv);
      wantOuter = lerp(wantOuter, 1.24, cf);
      wantInner = lerp(wantInner, 1.16, cf);
    }
    wantOuter = lerp(0.02, wantOuter, wake);
    wantInner = lerp(0.02, wantInner, wake);

    const prevOuter = col.outerOpen;
    const sub = max(1, Math.ceil(dt / 0.033));
    const h = dt / sub;
    const isConvGlide = sim.convActive || cv > 0.02;
    const kOut = col.flareProtect > 0.1 ? 26.0 : isConvGlide ? 3.4 : 7.5;
    const dOut = col.flareProtect > 0.1 ? 9.8  : isConvGlide ? 4.0 : 5.2;
    const kIn  = col.flareProtect > 0.1 ? 22.0 : isConvGlide ? 3.0 : 6.2;
    const dIn  = col.flareProtect > 0.1 ? 8.8  : isConvGlide ? 3.8 : 4.8;
    for (let s = 0; s < sub; s++) {
      col.outerVel += ((wantOuter - col.outerOpen) * kOut - col.outerVel * dOut) * h;
      col.outerOpen = clamp(col.outerOpen + col.outerVel * h, 0.02, 1.26);
      col.innerVel += ((wantInner - col.innerOpen) * kIn - col.innerVel * dIn) * h;
      col.innerOpen = clamp(col.innerOpen + col.innerVel * h, 0.02, 1.20);
    }
    col.louverOpen = (col.outerOpen + col.innerOpen) * 0.5;
    if (prevOuter < 0.70 && col.outerOpen >= 0.70 && cv < 0.1 && sim.introDone && hooks && hooks.onCollectorBloom) {
      hooks.onCollectorBloom(sim.trans.colPos[i], i);
    }
  }

  // 5D. Twin Focal-Hub Polar Looms (visibly descend toward poles & counter-spin faster during Discharge!)
  const pSpeed = (wDorm * 0.022 + wIgn * 0.22 + wProd * (0.14 + sim.coilEnergy * 0.16) + wDis * (0.48 + sim.dischargeBuild * 0.42 + sim.dischargeFlow * 0.92)) * wake * convSlow + cv * 0.02;
  sim.polarAng[0] += pSpeed * dt;
  sim.polarAng[1] -= pSpeed * dt;
  const disDip = (wDis * 4.5 + sim.dischargeFlow * 3.0) * (1 - cv);
  const crownSync = smootherstep(0.38, 0.90, cv);
  const liveCollarY = lerp(radii.collarYNorm, radii.collarYConv, crownSync) + sin(smoothstep(0.06, 0.48, cv) * PI) * 3.0 + cv * 0.8;
  const minSafePolarY = max(liveCollarY + 20.5, radii.starEdge + 22.0);
  const tgtPolarY = max(lerp(radii.polarYNorm - disDip, radii.polarYConv, crownSync), minSafePolarY);
  sim.polarY = max(damp(sim.polarY, tgtPolarY, 2.6, dt), minSafePolarY);

  // 5E. Coordinated 120-degree Symmetric Outer Vault Triad (C2-blended by cv — ZERO Act-4 discontinuity cliff!)
  const of = sim.outerFormation;
  const vConvT = smootherstep(0.06, 0.88, cv);
  const vaultMul = env.vaultDriftMul * lerp(1.0, 0.22, wDorm) * wake * convSlow;
  if (sim.convActive && !sim.convAborting && sim.convAct < 4) {
    let dPrec = ((PI / 2 - of.prec + PI) % TAU + TAU) % TAU - PI;
    of.prec += dPrec * (1 - exp(-0.52 * dt)) * vConvT;
    of.precOmega = damp(of.precOmega, 0, 1.1, dt);
  } else {
    of.precOmega = damp(of.precOmega, 0.013 * vaultMul, 1.0, dt);
    of.prec += of.precOmega * dt;
  }
  of.nutPhase += dt * 0.055 * vaultMul;
  const normNut = (14 * DEG + env.instab * 6 * DEG) * sin(of.nutPhase);
  const normRoll = (11 * DEG + env.instab * 5 * DEG) * cos(of.nutPhase * 0.82);
  const normSymTilt = OUTER_VAULT_SPEC.symTiltX + env.instab * (12 * DEG) - wDorm * (6 * DEG);
  of.nutation = damp(of.nutation, lerp(normNut, 0, vConvT), 0.95, dt);
  of.roll = damp(of.roll, lerp(normRoll, 0, vConvT), 0.95, dt);
  of.symTiltX = damp(of.symTiltX, lerp(normSymTilt, 30 * DEG, vConvT), 0.95, dt);
  for (let vi = 0; vi < 3; vi++) sim.vaultActivity[vi] = damp(sim.vaultActivity[vi], 0.15, 1.4, dt);

  // 5E-2. 6 Compact Auxiliary Field Stabilizer Drones (stowed on Vault cradles in Depletion & Zenith;
  //       physically undock & fly inward in REAL TIME as live starScale swells past 1.20x!)
  const rawDroneDeploy = smoothstep(STABILIZER_DRONE_SPEC.deployStartScale, STABILIZER_DRONE_SPEC.deployFullScale, sim.starScale)
    * (1.0 - smoothstep(0.02, 0.34, cv))
    * (1.0 - wDorm * 0.45)
    * wake;
  for (let d = 0; d < STABILIZER_DRONE_SPEC.count; d++) {
    const dr = sim.drones[d];
    const lam = rawDroneDeploy > dr.deploy ? (1.35 + (d % 2) * 0.20) : 1.15;
    dr.deploy = damp(dr.deploy, rawDroneDeploy, lam, dt);
    if (dr.deploy < 0.002 && rawDroneDeploy < 0.002) dr.deploy = 0;
    dr.pulse = dr.deploy * (0.68 + 0.32 * sin(sim.time * 2.8 + d * 1.05)) * (1.0 - wDorm * 0.7);
  }

  // 5F. Sovereign Vessel spin coasts smoothly to exact 0 BEFORE azT starts (cv=0.24) -> ZERO Convergence branch-cut snap!
  const vSpeed = (1.0 - smootherstep(0.0, 0.23, cv)) * wake;
  sim.vesselSpin += dt * vSpeed;
  if (cv >= 0.232 && !sim.vesselConvLocked) {
    sim.vesselConvLocked = true;
    for (let i = 0; i < VESSEL_SPECS.length; i++) {
      const sp = VESSEL_SPECS[i];
      const normAz = sp.normAz + sim.vesselSpin * sp.normSpeed;
      sim.vesselConvDelta[i] = ((sp.convAz - normAz + PI) % TAU + TAU) % TAU - PI;
    }
  } else if (cv < 0.22 && sim.vesselConvLocked) {
    sim.vesselConvLocked = false;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. AUTHORITATIVE TRANSFORM SYNC (BEFORE OPTICAL LOS & ENERGY TRANSFERS!)
  // ═══════════════════════════════════════════════════════════════════════════
  updateTransforms(sim);

  // ── 7. AUTHORITATIVE NARROW-PHASE OPTICAL VALIDATION & CONSERVED FCU TRANSFERS ──
  const tr = sim.trans;
  const starR = getStarPhysicalRadius(sim.starScale);
  sim.harvestLinks.length = 0;
  sim.shuttleLinks.length = 0;
  sim.gateDocks.length = 0;
  sim.vaultLinks.length = 0;
  sim.polarFeeds.length = 0;
  sim.annealLinks.length = 0;
  sim.convLinks.length = 0;
  sim.blockedRelays.length = 0;

  // 7A. Star -> Aperture Collector Harvest (with Smart Non-Hunting Corridor Steering!)
  const canExtract = !sim.convActive && sim.introDone && (sim.stage === 2 || (sim.stage === 1 && sim.stageClock > 0.65));
  const phaseEff = wRek * 0.88 + wZen * 1.06 + wIns * 0.92 + wDep * 0.56;
  let totalExtractFlux = 0;

  for (let i = 0; i < 6; i++) {
    const col = sim.collectors[i];
    const colDir = V3.norm(tr.colPos[i]);
    const starFoot = V3.scale(colDir, starR + 0.15);
    const colMouth = tr.colMouth[i];
    const pathRes = checkOpticalPath(starFoot, colMouth, sim, {
      ignoreStar: true,
      ignoreCol: i,
      allowLensing: true,
      beamRadius: 0.40,
      tMin: 0.025,
      tMax: 0.975
    });
    const isOccluded = pathRes.state === 'occluded';
    const isLensed = pathRes.state === 'lensed';

    // Smart Coordinated Collector Steering (staggered with hysteresis -> ZERO hunting!)
    col.seekHoldTimer -= dt;
    if (canExtract && col.seekHoldTimer <= 0 && col.flareProtect < 0.05) {
      col.seekHoldTimer = 1.35 + (i % 3) * 0.25;
      if (isOccluded) {
        // Test gentle latitude/azimuth offsets around nominal slot to find unobstructed/lensed corridor
        const candidates = [
          [col.targetSeekAz, clamp(col.targetSeekLat + 7 * DEG, -10 * DEG, 10 * DEG)],
          [col.targetSeekAz, clamp(col.targetSeekLat - 7 * DEG, -10 * DEG, 10 * DEG)],
          [clamp(col.targetSeekAz + 6 * DEG, -12 * DEG, 12 * DEG), col.targetSeekLat],
          [clamp(col.targetSeekAz - 6 * DEG, -12 * DEG, 12 * DEG), col.targetSeekLat]
        ];
        for (const [cAzOff, cLatOff] of candidates) {
          const testAz = col.baseAz + cAzOff;
          const testLat = clamp(col.baseLat + cLatOff, -34 * DEG, 34 * DEG);
          const cL = cos(testLat), sL = sin(testLat);
          const tPos = [cos(testAz) * cL * col.radius, sL * col.radius, -sin(testAz) * cL * col.radius];
          const tDir = V3.norm(tPos);
          const tFoot = V3.scale(tDir, starR + 0.15);
          const tMouth = V3.scale(tDir, col.radius - 3.0);
          const probe = checkOpticalPath(tFoot, tMouth, sim, { ignoreStar: true, ignoreCol: i, allowLensing: true, beamRadius: 0.40, tMin: 0.025, tMax: 0.975 });
          if (probe.clear) {
            col.targetSeekAz = cAzOff;
            col.targetSeekLat = cLatOff;
            break;
          }
        }
      } else if (abs(col.targetSeekAz) > 0.01 || abs(col.targetSeekLat) > 0.01) {
        // Gently relax back toward nominal balanced formation when clear
        col.targetSeekAz *= 0.85;
        col.targetSeekLat *= 0.85;
      }
    }

    const irisFactor = smoothstep(0.42, 0.84, col.innerOpen) * smoothstep(1.18, 0.98, col.innerOpen);
    const lensBoost = isLensed ? 1.38 : 1.0;

    let actualRate = 0;
    if (canExtract && !isOccluded && irisFactor > 0.05 && col.flareProtect < 0.08) {
      const stageFrac = sim.stage === 1 ? 0.45 : 1.0;
      const wantFlux = irisFactor * phaseEff * stageFrac * lensBoost * col.redistributionBoost;
      // Scaled cleanly to contemplative ~118s cycle cadence
      const dE = min(COL_MAX_BUF - col.buffer, wantFlux * 0.0125 * dt);
      col.buffer += dE;
      sim.ledger.starExtracted += dE;
      actualRate = dt > 1e-6 ? clamp(dE / (0.0125 * dt), 0, 1.45) : wantFlux;
    }

    col.extractFlux = (!canExtract || isOccluded || irisFactor <= 0.05 || col.flareProtect >= 0.08) ? 0 : damp(col.extractFlux, actualRate, 4.5, dt);
    col.linkState = (!canExtract || irisFactor < 0.05 || col.flareProtect >= 0.08) ? 'idle' : pathRes.state;
    col.blockerName = pathRes.blocker;
    col.hitPos = pathRes.hitPos;
    col.lensPos = pathRes.lensPos;
    totalExtractFlux += col.extractFlux;

    if (canExtract && irisFactor > 0.05 && col.flareProtect < 0.08) {
      sim.harvestLinks.push({
        colIdx: i,
        state: pathRes.state,
        blocker: pathRes.blocker,
        from: starFoot,
        to: isOccluded ? pathRes.hitPos : colMouth,
        lensPos: pathRes.lensPos,
        flux: isOccluded ? irisFactor * phaseEff * 0.72 : col.extractFlux
      });
    }
  }
  const meanFlux = totalExtractFlux / 6;
  const meanInnerOpen = sim.collectors.reduce((s, c) => s + c.innerOpen, 0) / 6;
  const ignitionCharge = wIgn * clamp(0.46 + smoothstep(0.05, 0.78, meanInnerOpen) * 0.68, 0.46, 1.15);
  const activeCoil = clamp(max(meanFlux * 0.88 + sim.dischargeFlow * 0.48, ignitionCharge) + wProd * 0.16, 0.0, 1.15);
  const tgtCoil = lerp(activeCoil, 0.0, sim.dormancyBlend) * (1 - cv * 0.30);
  sim.coilEnergy = damp(sim.coilEnergy, tgtCoil, 2.2, dt);

  // 7B. Collector -> Shuttle LOS-Validated Transfers & Shuttle -> Gate Docking
  for (let i = 0; i < 12; i++) {
    const sh = sim.shuttles[i];
    if (!sim.convActive && sim.introDone && sh.load < SHUTTLE_MAX_LOAD - 1e-5) {
      const sIntake = tr.shuttleIntake[i];
      let bestK = -1, bestD = 48.0;
      let blockedSample = null;
      for (let k = 0; k < 6; k++) {
        if (sim.collectors[k].buffer < 0.0004) continue;
        const cEmit = tr.colEmitter[k];
        const d = V3.dist(sIntake, cEmit);
        if (d >= bestD) continue;
        const occ = checkOpticalPath(cEmit, sIntake, sim, {
          ignoreCol: k,
          ignoreShuttle: i,
          beamRadius: 0.30,
          tMin: 0.04,
          tMax: 0.96
        });
        if (occ.clear) {
          bestD = d; bestK = k;
        } else if (!blockedSample && d < 36.0) {
          blockedSample = { from: cEmit, to: occ.hitPos, blocker: occ.blocker, kind: 'shuttle' };
        }
      }
      if (bestK >= 0) {
        const cEmit = tr.colEmitter[bestK];
        const prox = smoothstep(48.0, 12.0, bestD);
        const take = min(SHUTTLE_MAX_LOAD - sh.load, sim.collectors[bestK].buffer, prox * 0.075 * dt);
        if (take > 1e-6) {
          sim.collectors[bestK].buffer -= take;
          sh.load += take;
          sim.ledger.collectorToShuttle += take;
          sh.transferGlow = max(sh.transferGlow, prox);
          sh.lastColIdx = bestK;
          sim.shuttleLinks.push({
            from: cEmit,
            to: sIntake,
            flux: clamp(prox * (0.45 + sim.collectors[bestK].buffer / COL_MAX_BUF * 0.75), 0.15, 1.0),
            colIdx: bestK,
            shuttleIdx: i
          });
        }
      } else if (blockedSample) {
        sim.blockedRelays.push(blockedSample);
      }
    }

    if (!sim.convActive && sim.introDone && sh.load > 0.0002) {
      const angMod = ((sh.localAng % TAU) + TAU) % TAU;
      const gIdx = Math.round(angMod / (TAU / 6)) % 6;
      const gAng = gIdx * (TAU / 6);
      const dAng = abs(((angMod - gAng + PI) % TAU + TAU) % TAU - PI);
      if (dAng < 0.20) {
        const gate = sim.gates[gIdx];
        const unload = min(sh.load, GATE_MAX_BUF - gate.buffer, 0.058 * dt);
        if (unload > 1e-6) {
          const prevLoad = sh.load;
          sh.load -= unload;
          gate.buffer += unload;
          sim.ledger.shuttleToGate += unload;
          sim.gateDocks.push({
            from: tr.shuttlePos[i],
            to: tr.gatePos[gIdx],
            flux: clamp(unload / (0.04 * dt), 0.2, 1.0),
            gateIdx: gIdx
          });
          if (prevLoad > 0.006 && sh.load <= 0.004 && hooks && hooks.onShuttleDeliver) {
            hooks.onShuttleDeliver(tr.gatePos[gIdx], gIdx);
          }
        }
      }
    }
  }

  // 7C. Transfer Gate -> ALL THREE Outer Vaults LOS-Validated Optical Relay (9 Receivers across vaults[0..2]!)
  for (let g = 0; g < 6; g++) {
    const gate = sim.gates[g];
    gate.relayPulse = max(0, gate.relayPulse - dt * 2.4);
    gate.blocked = false;
    gate.blockerName = '';
    gate.hitPos = null;
    if (sim.convActive || !sim.introDone || sim.stage === 3 || sim.dormancyBlend > 0.55 || gate.buffer < 0.0005) continue;

    const gTip = tr.gateTip[g];
    let bestR = -1, bestV = -1, bestD = 155.0;
    let firstBlocked = null;
    for (let vi = 0; vi < 3; vi++) {
      for (let r = 0; r < 3; r++) {
        const idx = vi * 3 + r;
        const rPos = tr.vaultReceivers[idx];
        const d = V3.dist(gTip, rPos);
        if (d >= bestD) continue;
        const occ = checkOpticalPath(gTip, rPos, sim, {
          ignoreCarrierSector: g,
          ignoreVault: vi,
          beamRadius: 0.30,
          tMin: 0.04,
          tMax: 0.96
        });
        if (occ.clear) {
          bestD = d; bestR = idx; bestV = vi;
        } else if (!firstBlocked) {
          firstBlocked = { from: gTip, to: occ.hitPos, blocker: occ.blocker, kind: 'gate' };
        }
      }
    }
    if (bestR >= 0) {
      const rPos = tr.vaultReceivers[bestR];
      const send = min(gate.buffer, 0.080 * dt);
      if (send > 1e-6) {
        gate.buffer -= send;
        const headroom = max(0, 1.0 - sim.reserve);
        const stored = min(send, headroom);
        const overflow = send - stored;
        sim.reserve += stored;
        sim.ledger.gateToVault += send;
        sim.ledger.stabilizeVented += overflow;
        gate.relayPulse = 1.0;
        if (bestV >= 0) sim.vaultActivity[bestV] = 1.0;
        sim.vaultLinks.push({
          from: gTip,
          to: rPos,
          flux: clamp(send / (0.045 * dt), 0.25, 1.0),
          gateIdx: g,
          recIdx: bestR,
          vaultIdx: bestV
        });
      }
    } else if (firstBlocked) {
      gate.blocked = true;
      gate.blockerName = firstBlocked.blocker;
      gate.hitPos = firstBlocked.to;
      sim.blockedRelays.push(firstBlocked);
    }
  }

  // Excess Reserve Venting
  if (sim.reserve > sim.phaseCapacity + 0.004 && sim.stage !== 3 && !sim.convActive) {
    const excess = sim.reserve - sim.phaseCapacity;
    const ventRate = clamp(excess * 0.45, 0.04, 0.18);
    const vented = min(excess, ventRate * dt);
    sim.reserve -= vented;
    sim.ledger.stabilizeVented += vented;
    sim.stabilizeVent = damp(sim.stabilizeVent, clamp(excess * 2.5, 0.25, 1.0), 3.0, dt);
  } else {
    sim.stabilizeVent = damp(sim.stabilizeVent, 0, 2.8, dt);
  }

  // 7D. Staged Quasar Bipolar Discharge (Buildup -> Collimated Release -> Thermal Aftermath!)
  const prevDis = sim.dischargeFlow;
  sim.dischargeAftermath = max(0, sim.dischargeAftermath - dt * 0.32);
  if (!sim.convActive && sim.stage === 3 && sim.reserve > 0.008) {
    // Stage 1: Polar funnel buildup & magnetic pinch alignment (0..2.0s)
    const buildRamp = smoothstep(0.0, 2.0, sim.stageClock);
    sim.dischargeBuild = damp(sim.dischargeBuild, buildRamp, 3.6, dt);
    // Stage 2: Collimated quasar outflow proportional to energy budget once aligned!
    const releaseMask = smoothstep(0.65, 2.0, sim.stageClock);
    const tgtFlow = clamp(sqrt(sim.reserve) * 1.15 * releaseMask, 0.0, 1.05);
    sim.dischargeFlow = damp(sim.dischargeFlow, tgtFlow, 3.0, dt);
    // Scaled burn rate cleanly matched to contemplated 24s Discharge stage!
    const burned = min(sim.reserve, (sim.dischargeFlow * 0.046 + sim.dischargeBuild * 0.004) * dt);
    sim.reserve -= burned;
    sim.ledger.discharged += burned;
    if (prevDis < 0.22 && sim.dischargeFlow >= 0.22 && hooks && hooks.onDischargeStart) {
      hooks.onDischargeStart(sim);
    }
  } else {
    if (prevDis > 0.18) sim.dischargeAftermath = max(sim.dischargeAftermath, prevDis);
    sim.dischargeBuild = damp(sim.dischargeBuild, 0, 3.0, dt);
    sim.dischargeFlow = damp(sim.dischargeFlow, 0, 2.8, dt);
  }

  // 7E. ALL THREE Outer Vaults -> Polar Loom Intakes LOS-Validated Feeds
  const polarPower = max(sim.dischargeFlow, sim.dischargeBuild * 0.55, sim.stabilizeVent * 0.55);
  if (polarPower > 0.05 && !sim.convActive && sim.asm.polarLoom > 0.8 && sim.asm.vault > 0.8) {
    for (let vi = 0; vi < 3; vi++) {
      const cPos = tr.vaultCrucibleEmitters[vi * 3 + 1]; // Central crucible emitter on Vault A, B & C!
      const sgn = cPos[1] >= 0 ? 1 : -1;
      const pIdx = sgn > 0 ? 0 : 1;
      const pDir = V3.norm([cPos[0], 0, cPos[2]]);
      const pIntake = [pDir[0] * POLAR_LOOM_SPEC.intakeRadius, sgn * (sim.polarY - 4.5), pDir[2] * POLAR_LOOM_SPEC.intakeRadius];
      const occ = checkOpticalPath(cPos, pIntake, sim, {
        ignoreVault: vi,
        ignorePolar: pIdx,
        beamRadius: 0.30,
        tMin: 0.03,
        tMax: 0.97
      });
      if (occ.clear) {
        sim.vaultActivity[vi] = max(sim.vaultActivity[vi], polarPower);
        sim.polarFeeds.push({ from: cPos, to: pIntake, flux: polarPower, vaultIdx: vi, isVent: sim.dischargeFlow < 0.05 && sim.dischargeBuild < 0.1 });
      } else {
        sim.blockedRelays.push({ from: cPos, to: occ.hitPos, blocker: occ.blocker, kind: 'polar' });
      }
    }
  }

  // 7F. Inward Alabaster Vessel Annealing (Strictly LOS-Verified across ALL 16 Sovereign Vessel segments!)
  if (!sim.convActive && sim.introDone) {
    const annealFade = smoothstep(0.32, 0.72, calmWeight);
    const decayFade = smoothstep(0.68, 0.92, wIns + wDep);
    if (annealFade > 0.01 && sim.vesselCharge < 1.0) {
      const activePairs = [];
      for (let tIdx = 0; tIdx < 6; tIdx++) {
        const tip = tr.annealTips[tIdx];
        // Pre-filter and sort by distance so we test nearest receivers first and break immediately (~4-5x faster!)
        const nearList = [];
        for (let v = 0; v < VESSEL_SPECS.length; v++) {
          const recv = tr.vesselRecv[v];
          const d = V3.dist(tip, recv);
          if (d < 78.0) nearList.push({ v, d, recv });
        }
        nearList.sort((a, b) => a.d - b.d);
        let bestV = -1, bestD = 78.0, bestRecv = null;
        for (let k = 0; k < nearList.length; k++) {
          const cand = nearList[k];
          const occ = checkOpticalPath(tip, cand.recv, sim, {
            ignoreInnerSector: tIdx,
            ignoreVessel: cand.v,
            ignoreShuttles: true,
            ignoreAllCollectors: true,
            ignoreAllPolar: true,
            ignoreAllVaults: true,
            beamRadius: 0.28,
            tMin: 0.03,
            tMax: 0.97
          });
          if (occ.clear) {
            bestD = cand.d; bestV = cand.v; bestRecv = cand.recv;
            break;
          }
        }
        if (bestV >= 0) {
          activePairs.push({ from: tip, to: bestRecv, str: smoothstep(78.0, 16.0, bestD), d: bestD, vIdx: bestV });
        }
      }
      activePairs.sort((a, b) => a.d - b.d);

      if (activePairs.length > 0) {
        const pairFactor = clamp(activePairs.length / 3.0, 0.45, 1.15);
        const calmRate = (wRek * 0.0072 + wZen * 0.0094) / max(0.01, calmWeight);
        const baseDivert = calmRate * annealFade * (sim.stage === 0 ? 0.42 : 1.0) * pairFactor;
        const want = min(1.0 - sim.vesselCharge, baseDivert * dt);
        if (want > 0) {
          const fromRes = min(sim.reserve * 0.20, want * 0.40);
          const fromStar = want - fromRes;
          sim.reserve -= fromRes;
          sim.ledger.vesselStarLeak += fromStar;
          sim.vesselCharge += want;
          sim.divertedFlow = damp(sim.divertedFlow, clamp(baseDivert * 68, 0.20, 1.0), 2.5, dt);
          for (let p = 0; p < min(6, activePairs.length); p++) {
            sim.annealLinks.push({
              from: activePairs[p].from,
              to: activePairs[p].to,
              flux: max(0.28, activePairs[p].str) * sim.divertedFlow * annealFade,
              vIdx: activePairs[p].vIdx
            });
          }
        }
      } else {
        sim.divertedFlow = damp(sim.divertedFlow, 0, 3.0, dt);
      }
    } else if (decayFade > 0.01) {
      const nonCalmSum = max(0.01, wIns + wDep);
      const decFloor = lerp(0.20, 0.16, wIns / nonCalmSum);
      const decRate = (wIns * 0.022 + wDep * 0.004) / nonCalmSum;
      const dec = min(max(0, sim.vesselCharge - decFloor), dt * decRate * decayFade);
      sim.vesselCharge -= dec;
      sim.ledger.vesselDecayed += dec;
      sim.divertedFlow = damp(sim.divertedFlow, 0, 2.5, dt);
    } else {
      sim.divertedFlow = damp(sim.divertedFlow, 0, 2.5, dt);
    }

    if (sim.vesselCharge >= 0.995 && calmWeight > 0.72) {
      sim.convActive = true;
      sim.convAborting = false;
      sim.postAbortStage = 1;
      sim.convClock = 0;
      sim.convAct = 1;
      sim.convActNoted = 0;
      sim.convCount++;
      sim.convVariant = chooseConvVariant(sim);
      sim.dischargeQueued = false;
      sim.vesselConvLocked = false;
      if (hooks && hooks.onConvergenceStart) hooks.onConvergenceStart(sim);
    }
  }

  // 7G. Narrow-Phase LOS-Validated Internal Sovereign Heart-Binding Veins (skips outer bodies -> zero lag spike!)
  if (cv > 0.25) {
    const pushConvLink = (from, to, kind, opts) => {
      const res = checkOpticalPath(from, to, sim, {
        beamRadius: 0.25,
        tMin: 0.04,
        tMax: 0.96,
        ignoreShuttles: true,
        ignoreAllCollectors: true,
        ignoreAllPolar: true,
        ignoreAllVaults: true,
        ...opts
      });
      if (res.clear) sim.convLinks.push({ from, to, kind, ignore: opts });
    };
    // Short internal golden heart-binding veins linking the full-size golden star to the 6 assembled Meridian Staves
    for (let i = 0; i < 6; i++) {
      const vp = tr.vesselRecv[i];
      const sFoot = V3.scale(V3.norm(vp), starR + 0.15);
      pushConvLink(sFoot, vp, 'heart', { ignoreStar: true, ignoreVessel: i });
    }
  }

  const tgtHeat = clamp(sim.dischargeFlow * 1.0 + sim.dischargeAftermath * 0.55 + sim.stabilizeVent * 0.48 + meanFlux * 0.34 + sim.flarePower * 0.34 + env.instab * 0.18, 0, 1.15) * (1 - cv);
  sim.thermalLoad = damp(sim.thermalLoad, tgtHeat, tgtHeat > sim.thermalLoad ? 1.9 : 0.36, dt);
}

/* ═══════════════════════════════════════════════════════════════════════════
   AUTHORITATIVE WORLD-SPACE TRANSFORM EVALUATION (ALL 89 FORGE + 8 COSMOS)
   ═══════════════════════════════════════════════════════════════════════════ */
export function updateTransforms(sim) {
  const tr = sim.trans;
  const cv = sim.convBlend;
  const radii = sim.radii || computeShellRadii(sim.starClearanceScale, cv);

  // 0. Captive Star
  tr.star = M4.mul(M4.ry(sim.starSpin), M4.scale(sim.starScale));

  // 1. Shell 2: 6 Articulated Split Inner Ring Sectors
  tr.ringInnerFrame = M4.mul(M4.mul(M4.ry(sim.ringInner.prec), M4.rx(sim.ringInner.inc)), M4.ry(sim.ringInner.spin));
  for (let k = 0; k < 6; k++) {
    const aSec = k * (TAU / 6);
    const cantSign = (k % 2 === 0 ? 1 : -1);
    const mLocal = M4.mul(M4.mul(M4.ry(aSec), M4.translate(radii.ringInnerR, 0, 0)), M4.rz(sim.ringInner.sectorCant * cantSign));
    const mSec = M4.mul(tr.ringInnerFrame, mLocal);
    tr.ringInnerSectors[k] = mSec;
    tr.ringInnerSectorsInv[k] = invertRigidM4(mSec);
    tr.lensingWindows[k] = M4.transformPoint(mSec, INNER_RING_SPEC.windowLocalPos);
    // Annealing emitter sits at +15.5 deg on inner face of sector
    const aE = 15.5 * DEG, R0 = INNER_RING_SPEC.nomRadius;
    tr.annealTips[k] = M4.transformPoint(mSec, [cos(aE) * (R0 - 4.4) - R0, 0, -sin(aE) * (R0 - 4.4)]);
  }

  // 2. Shell 3A: 6 Articulated Split Carrier Track Sectors
  tr.ringCarrierFrame = M4.mul(M4.mul(M4.ry(sim.ringCarrier.prec), M4.rx(sim.ringCarrier.inc)), M4.ry(sim.ringCarrier.spin));
  for (let k = 0; k < 6; k++) {
    const aSec = k * (TAU / 6);
    const mSec = M4.mul(tr.ringCarrierFrame, M4.mul(M4.ry(aSec), M4.translate(radii.ringCarrierR, 0, 0)));
    tr.ringCarrierSectors[k] = mSec;
    tr.ringCarrierSectorsInv[k] = invertRigidM4(mSec);
    tr.gatePos[k] = M4.transformPoint(mSec, CARRIER_RING_SPEC.gateLocalPos);
    tr.gateTip[k] = M4.transformPoint(mSec, CARRIER_RING_SPEC.gateTipLocalPos);
  }

  // 3. Shell 3B: 12 Adaptive Relay Shuttles locked precisely to live `radii.shuttleR`!
  for (let i = 0; i < 12; i++) {
    const sh = sim.shuttles[i];
    const mSh = M4.mul(tr.ringCarrierFrame, M4.mul(M4.ry(sh.localAng), M4.translate(radii.shuttleR, 0, 0)));
    tr.shuttles[i] = mSh;
    tr.shuttlesInv[i] = invertRigidM4(mSh);
    tr.shuttlePos[i] = M4.transformPoint(mSh, [0, 0, 0]);
    tr.shuttleIntake[i] = M4.transformPoint(mSh, SHUTTLE_SPEC.intakeLocalPos);
  }

  // 4. Shell 4: 6 Articulated 6-Petal Aperture Collectors
  const [inX, inY] = COLLECTOR_SPEC.innerPivotLocal;
  const [outX, outY] = COLLECTOR_SPEC.outerPivotLocal;
  for (let i = 0; i < 6; i++) {
    const col = sim.collectors[i];
    const cLat = cos(col.lat), sLat = sin(col.lat);
    const pos = [cos(col.az) * cLat * col.radius, sLat * col.radius, -sin(col.az) * cLat * col.radius];
    const toStar = V3.norm(V3.scale(pos, -1));
    const qAim = Q.aimNegX(toStar, [0, 1, 0]);
    const mCol = M4.fromQuatPos(qAim, pos, 1.0);
    tr.colChassis[i] = mCol;
    tr.colInv[i] = invertRigidM4(mCol);
    tr.colPos[i] = pos;
    tr.colMouth[i] = M4.transformPoint(mCol, COLLECTOR_SPEC.mouthLocalPos);
    tr.colEmitter[i] = M4.transformPoint(mCol, COLLECTOR_SPEC.emitterLocalPos);
    const aimDir = V3.norm(M4.transformDir(mCol, [-1, 0, 0]));
    tr.colAimDir[i] = aimDir;
    col.pointingErrDeg = Math.acos(clamp(V3.dot(aimDir, toStar), -1, 1)) * (180 / PI);

    const hIn  = lerp(COLLECTOR_SPEC.innerHingeClosed, COLLECTOR_SPEC.innerHingeOpen, clamp(col.innerOpen, 0, 1.22));
    const hOut = lerp(COLLECTOR_SPEC.outerHingeClosed, COLLECTOR_SPEC.outerHingeOpen, clamp(col.outerOpen, 0, 1.28));
    for (let k = 0; k < 3; k++) {
      const mIn = M4.mul(mCol, M4.mul(M4.mul(M4.rx(COLLECTOR_SPEC.innerAngles[k]), M4.translate(inX, inY, 0)), M4.rz(hIn)));
      tr.colBladesInner[i * 3 + k] = mIn;
      tr.colBladesInnerInv[i * 3 + k] = invertRigidM4(mIn);

      const mOut = M4.mul(mCol, M4.mul(M4.mul(M4.rx(COLLECTOR_SPEC.outerAngles[k]), M4.translate(outX, outY, 0)), M4.rz(hOut)));
      tr.colBladesOuter[i * 3 + k] = mOut;
      tr.colBladesOuterInv[i * 3 + k] = invertRigidM4(mOut);
    }
  }

  // 5. Shell 5: Twin Open Astrolabe Polar Looms
  const bob = sin(sim.time * 0.85) * 0.50 * (1 - cv);
  tr.polarLooms[0] = M4.mul(M4.translate(0, sim.polarY + bob, 0), M4.ry(sim.polarAng[0]));
  tr.polarLooms[1] = M4.mul(M4.mul(M4.translate(0, -(sim.polarY - bob), 0), M4.rx(PI)), M4.ry(sim.polarAng[1]));
  tr.polarInv[0] = invertRigidM4(tr.polarLooms[0]);
  tr.polarInv[1] = invertRigidM4(tr.polarLooms[1]);

  // 6. Shell 6: Coordinated 120-Degree Symmetric Outer Vault Triad (ALL THREE VAULTS have active receivers & crucibles; Thermal Shunts removed!)
  const of = sim.outerFormation;
  tr.outerFormationMat = M4.mul(M4.ry(of.prec), M4.mul(M4.rx(of.nutation), M4.rz(of.roll)));
  for (let i = 0; i < 3; i++) {
    const triadAz = OUTER_VAULT_SPEC.variants[i].triadAz;
    const mVault = M4.mul(tr.outerFormationMat, M4.mul(M4.mul(M4.ry(triadAz), M4.rx(of.symTiltX)), M4.translate(radii.vaultR, 0, 0)));
    tr.vaults[i] = mVault;
    tr.vaultInv[i] = invertRigidM4(mVault);
    tr.vaultCenters[i] = M4.transformPoint(mVault, [0, 0, 0]);
  }
  const Rnom = OUTER_VAULT_SPEC.nomRadius;
  for (let vi = 0; vi < 3; vi++) {
    for (let r = 0; r < 3; r++) {
      const idx = vi * 3 + r;
      const a = OUTER_VAULT_SPEC.receiverAnglesDeg[r] * DEG;
      const cs = cos(a), sn = -sin(a);
      tr.vaultReceivers[idx]       = M4.transformPoint(tr.vaults[vi], [cs * (Rnom - 5.2) - Rnom, 0, sn * (Rnom - 5.2)]);
      tr.vaultCrucibles[idx]       = M4.transformPoint(tr.vaults[vi], [cs * Rnom - Rnom,         0, sn * Rnom]);
      tr.vaultCrucibleEmitters[idx]= M4.transformPoint(tr.vaults[vi], [cs * (Rnom - 6.0) - Rnom, 0, sn * (Rnom - 6.0)]);
    }
  }

  // 6B. Shell 6C: 6 Compact Auxiliary Field Stabilizer Drones (stowed on Vault dorsal cradles -> two-stage collision-safe Bezier launch -> ±46° orbital baffle formation!)
  for (let d = 0; d < STABILIZER_DRONE_SPEC.count; d++) {
    const dr = sim.drones[d];
    const mV = tr.vaults[dr.parentVault];
    const stowLoc = OUTER_VAULT_SPEC.droneStowLocal[dr.bayIdx];
    const mStow = M4.mul(mV, M4.mul(M4.translate(stowLoc[0], stowLoc[1], stowLoc[2]), M4.ry(PI)));

    let mDrone;
    if (dr.deploy <= 0.001) {
      mDrone = mStow;
    } else {
      const u = smootherstep(0, 1, dr.deploy);
      const p0 = [mStow[12], mStow[13], mStow[14]];
      // Vault outward normal (local +X in world space)
      const vOut = V3.norm([mV[0], mV[1], mV[2]]);
      const p1 = [
        p0[0] + vOut[0] * 16.0,
        p0[1] + vOut[1] * 16.0 + dr.hemi * 24.0,
        p0[2] + vOut[2] * 16.0
      ];
      const vCtr = tr.vaultCenters[dr.parentVault];
      const vAz = atan2(-vCtr[2], vCtr[0]);
      const orbAz = vAz + STABILIZER_DRONE_SPEC.slotAzDeltaDeg[dr.bayIdx] * DEG;
      const midR = radii.vaultR - 6.0;
      const midLat = dr.hemi * (52 * DEG);
      const p2 = [cos(orbAz) * cos(midLat) * midR, sin(midLat) * midR, -sin(orbAz) * cos(midLat) * midR];

      const orbLat = dr.hemi * (STABILIZER_DRONE_SPEC.orbitLatDeg * DEG) + sin(sim.time * 0.65 + d * 1.3) * (2.2 * DEG) * u;
      const rOrb = radii.droneOrbitR;
      const p3 = [cos(orbAz) * cos(orbLat) * rOrb, sin(orbLat) * rOrb, -sin(orbAz) * cos(orbLat) * rOrb];

      const om = 1 - u;
      const b0 = om * om * om, b1 = 3 * om * om * u, b2 = 3 * om * u * u, b3 = u * u * u;
      const pos = [
        b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
        b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1],
        b0 * p0[2] + b1 * p1[2] + b2 * p2[2] + b3 * p3[2]
      ];

      const qStow = Q.fromBasis([mStow[0], mStow[1], mStow[2]], [mStow[4], mStow[5], mStow[6]], [mStow[8], mStow[9], mStow[10]]);
      const toStar = V3.norm(V3.scale(pos, -1));
      const qAim = Q.aimNegX(toStar, [0, 1, 0]);
      const qCur = Q.slerp(qStow, qAim, smootherstep(0.12, 0.86, u));
      mDrone = M4.fromQuatPos(qCur, pos, 1.0);
    }
    tr.drones[d] = mDrone;
    tr.dronesInv[d] = invertRigidM4(mDrone);
    tr.dronePos[d] = [mDrone[12], mDrone[13], mDrone[14]];
    tr.droneLens[d] = M4.transformPoint(mDrone, [-3.0, 0, 0]);
  }

  // 7. Shell 1: Adaptive 16-Piece 6-Fold Symmetrical Sovereign Vessel -> Assembles cleanly around the FULL-SIZE Golden Star!
  //    Strict collision-safe staging: Rings flatten & open FIRST (cv=0.04..0.42), THEN 6 Staves, 4 Collars &
  //    6 perfectly alternating Harmonic Vanes (30°/90°/150°/210°/270°/330° strictly between Staves!) lock into
  //    ONE living crowned winged Vessel with slow unified rotation & Act-3 harmonic precession tilt (ZERO abrupt Act-4 return!).
  const em         = smootherstep(0.24, 0.88, cv);
  const wingMoveT  = smootherstep(0.32, 0.86, cv);
  const crownMove  = smootherstep(0.38, 0.90, cv);
  const crownHover = sin(smoothstep(0.06, 0.48, cv) * PI) * 3.0;
  const breathR    = cv * sin(sim.convBreath) * 0.80;
  const hasTilt    = abs(sim.convTilt) > 1e-4;
  const mVesselTilt = hasTilt ? M4.rx(sim.convTilt) : null;

  for (let i = 0; i < VESSEL_SPECS.length; i++) {
    const sp = VESSEL_SPECS[i];
    const normAz = sp.normAz + sim.vesselSpin * sp.normSpeed;
    const isPoleHalo = sp.kind === 'vesselCrown' || sp.kind === 'vesselKeel';
    const isWing = sp.kind === 'vesselWing';

    // Unwrapped locked delta (never modulo-wraps mid-Convergence!) -> C2-smooth, ZERO teleport/glitch!
    const azT = isWing ? wingMoveT : isPoleHalo ? crownMove : em;
    const lockedDelta = sim.vesselConvDelta ? sim.vesselConvDelta[i] : (((sp.convAz - normAz + PI) % TAU + TAU) % TAU - PI);
    const az = normAz + (lockedDelta + sim.convUnifiedSpin) * azT;

    let pos, qOrient;
    if (isPoleHalo) {
      const yCol = sp.hemi * (lerp(radii.collarYNorm, radii.collarYConv, crownMove) + crownHover + breathR * 0.45);
      const rc = radii.collarCylR;
      pos = [cos(az) * rc, yCol, -sin(az) * rc];
      const horizIn = [-cos(az), 0, sin(az)];
      const qHalo = Q.aimNegX(horizIn, [0, 1, 0]);
      const gentleDrift = sin(sim.time * 0.42 + i * 1.7) * (3.5 * DEG) * (1.0 - crownMove);
      qOrient = Q.mul(qHalo, Q.fromAxisAngle([0, 0, 1], gentleDrift));
    } else {
      const latT = isWing ? wingMoveT : em;
      const lat = lerp(sp.normLat, sp.convLat, latT);
      const rNorm = isWing ? radii.vesselVaneR : radii.vesselRibR;
      const rConv = isWing ? radii.vesselVaneConvR : radii.vesselRibConvR;
      const sphR = lerp(rNorm, rConv, latT) + breathR;
      const cL = cos(lat), sL = sin(lat);
      pos = [cos(az) * cL * sphR, sL * sphR, -sin(az) * cL * sphR];
      const toStar = V3.norm(V3.scale(pos, -1));
      const upRef = abs(toStar[1]) > 0.94 ? [cos(az + PI), 0, -sin(az + PI)] : [0, 1, 0];
      qOrient = Q.aimNegX(toStar, upRef);
      // During Convergence, all 6 Harmonic Vanes unfurl symmetrically between adjacent Meridian Staves!
      if (isWing && wingMoveT > 0.01) {
        const wingSweep = wingMoveT * (20 * DEG) * sp.wingTier;
        qOrient = Q.mul(qOrient, Q.fromAxisAngle([0, 0, 1], wingSweep));
      }
      // During Instability, Harmonic Vanes brace steadily as magnetic flux baffles (ZERO jitter!)
      if (isWing && sim.envLive.instab > 0.15 && cv < 0.2) {
        const bafflePitch = sim.envLive.instab * (1 - cv) * (14 * DEG) * sp.wingTier;
        qOrient = Q.mul(qOrient, Q.fromAxisAngle([0, 0, 1], bafflePitch));
      }
    }

    let mRelic = M4.fromQuatPos(qOrient, pos, 1.0);
    if (mVesselTilt) {
      mRelic = M4.mul(mVesselTilt, mRelic);
      pos = [mRelic[12], mRelic[13], mRelic[14]];
    }
    tr.vessel[i] = mRelic;
    tr.vesselInv[i] = invertRigidM4(mRelic);
    tr.vesselPos[i] = pos;
    tr.vesselRecv[i] = M4.transformPoint(mRelic, VESSEL_RECV_LOCAL[sp.kind]);
    tr.vesselAimDir[i] = V3.norm(M4.transformDir(mRelic, [-1, 0, 0]));
    tr.vesselUpDir[i] = V3.norm(M4.transformDir(mRelic, [0, 1, 0]));
  }

  // 8. 8 Varied 3D Deep-Space Cosmos Landmarks (independent timeless orbits!)
  for (let i = 0; i < COSMOS_SPECS.length; i++) {
    const cs = COSMOS_SPECS[i];
    const spin = cs.rot[1] + sim.time * cs.spinRate;
    tr.cosmos[i] = M4.mul(
      M4.translate(cs.pos[0], cs.pos[1], cs.pos[2]),
      M4.mul(M4.mul(M4.rx(cs.rot[0]), M4.rz(cs.rot[2])), M4.mul(M4.ry(spin), M4.scale(cs.scale)))
    );
  }
}
