/* ═══════════════════════════════════════════════════════════════════════════
   src/specs.js — Centralized Physical Mechanical & Architectural Specification
   - Single source of truth shared across geometry, simulation, narrow-phase
     occlusion, rendering, picking, and verification suites.
   - Uniform physical voxel scale locked cleanly at VOXEL_RES = 1.0 (<= 1.125).
   - Depletion-baseline stellar scale (0.90x -> 1.92x = 2.13x diameter / 9.7x volume!):
     Depletion fills the locked closed Forge heart cleanly, Zenith expands within
     the locked continuous rings, and Rekindling/Instability swell past the closed
     ring radius, forcing full megastructure expansion + 6 Stabilizer Drones!
   - 94 Forge rigid bodies (4,371 pairs): 16-piece 6-fold symmetrical Sovereign
     Vessel (6 staves + 4 collars + 6 symmetrical vanes), 12 locking/splitting
     ring sectors, 12 shuttles, 42 collector bodies, 2 focal-hub polar looms,
     3 all-active outer vaults, and 6 deployable stabilizer drones (thermal
     shunt sticks removed cleanly!).
   ═══════════════════════════════════════════════════════════════════════════ */

import { DEG, PI, TAU, clamp, lerp, smoothstep } from './math.js';

export const MAX_ALLOWED_VOXEL_RES = 1.125;

// Active uniform physical voxel resolution across the entire main megastructure.
export const VOXEL_RES = 1.0;
if (VOXEL_RES > MAX_ALLOWED_VOXEL_RES + 1e-9 || VOXEL_RES <= 0) {
  throw new Error(`VOXEL_RES (${VOXEL_RES}) violates strict (0, ${MAX_ALLOWED_VOXEL_RES}] ceiling`);
}
export const VOXEL_SIZE = 1.0 / VOXEL_RES;

// Hero camera azimuth: 30 deg — dead-center in the 120 deg open window between Vault C (-30°) and Vault A (+90°)
export const HERO_AZ = PI / 6;

// ── CAPTIVE STAR PHYSICAL DIMENSIONS (DEPLETION = FULL BASELINE; EXPANDS MASSIVELY UPWARD!) ──
export const STAR_SPEC = {
  baseRadius: 33.4,          // Actual built star mesh mean radius at scale = 1.0
  reliefMin: 32.3,
  reliefMax: 34.2,
  boundMaxR: 34.6,
  // Depletion is now the full proportional baseline (~old Zenith size, R = 30.1)!
  //   Depletion  (0.90x -> R=30.1) : brooding cooling dark-crust baseline snugly fitting locked Forge
  //   Zenith     (1.12x -> R=37.4) : larger radiant diamond-white equilibrium (rings STILL locked continuous!)
  //   Rekindling (1.50x -> R=50.1) : huge molten golden furnace (unclasps rings wide + launches Stabilizer Drones!)
  //   Instability(1.92x -> R=64.1, CME surge -> 65.8!) : colossal crimson supergiant LARGER than the closed Inner Ring!
  phaseScales: [1.50, 1.12, 1.92, 0.90], // [Rekindling, Zenith, Instability, Depletion]
  flareScaleBoost: 0.030,                // Radial pulse during directional Instability CME surges
  coronaMarginBase: 4.0,                 // Hazardous corona clearance margin outside photosphere
  coronaMarginInstab: 2.5
};

export function getStarPhysicalRadius(starScale) {
  return STAR_SPEC.baseRadius * starScale;
}

export function getStarHazardRadius(starScale, instab = 0) {
  return STAR_SPEC.boundMaxR * starScale + STAR_SPEC.coronaMarginBase + instab * STAR_SPEC.coronaMarginInstab;
}

// ── ADAPTIVE CONCENTRIC SHELL ENVELOPE FORMULAS ──
// Driven smoothly & continuously by LIVE physical star radius (`sLive`):
// - Inner & Carrier Rings stay 100% LOCKED CONTINUOUS in Depletion (0.90x) & Zenith (1.12x)
// - C1-smooth soft-ramp onset unclasps rings seamlessly without any abrupt jerk as star swells past Zenith!
// - Vessel, Collectors, Polar Looms & Outer Vaults respond IMMEDIATELY from frame 1 of star growth (zero deadzone!).
// - During Convergence, star keeps its FULL radiant scale (NEVER shrinks!), while the 16-piece symmetrical Vessel
//   assembles cleanly around it and the outer rings open into a grand horizontal amphitheater!
export function computeShellRadii(sLive, convBlend = 0) {
  const s = clamp(sLive, 0.85, 2.08);
  const starEdge = STAR_SPEC.boundMaxR * s + STAR_SPEC.coronaMarginBase + 2.5; // Dep: 37.6 | Zen: 45.3 | Rek: 58.4 | Ins: 72.9 | CME: 74.9

  // Gentle immediate breathing across the entire [0.90..1.92] span so outer structure moves IMMEDIATELY as star grows!
  const growDelta = Math.max(0, s - 0.90);

  // C1-continuous ring unlocking ramp (exact 0 in Depletion & Zenith -> silky quadratic onset -> linear wide split!)
  const rawEx = Math.max(0, starEdge - 45.6);
  const ringExpand = rawEx < 6.0 ? (rawEx * rawEx) / 12.0 : (rawEx - 3.0);

  // Shell 1 (16-Piece 6-Fold Symmetrical Sovereign Vessel):
  const vesselRibR      = starEdge + 5.6;                                         // Dep: 43.2 | Zen: 50.9 | Rek: 64.0 | Ins: 78.5
  const vesselRibConvR  = starEdge + 6.0;                                         // Assembles snugly around FULL-SIZE radiant star!
  const vesselVaneR     = vesselRibR + 4.8;                                       // High-latitude ±64° clear of staves
  const vesselVaneConvR = vesselRibConvR + 13.8;                                  // 6 symmetrical swept wings strictly BETWEEN staves!
  const collarCylR      = 23.5;
  const collarYMin      = Math.sqrt(Math.max(100, (starEdge + 5.8) ** 2 - collarCylR ** 2)) + 3.8;
  const collarYNorm     = Math.max(collarYMin + 14.0, vesselRibR + 27.5);
  const collarYConv     = Math.max(33.5, collarYMin + 1.5);                       // Crowns full-size star & staves symmetrically!

  // Shell 2 (6-Sector Articulated Inner Ring):
  // Locked flush continuous circle at nomRadius = 60.5 in Depletion & Zenith -> opens wide to ~97 in Instability!
  const ringInnerClosedR = INNER_RING_SPEC.nomRadius; // 60.5
  const ringInnerNormR   = ringInnerClosedR + ringExpand * 1.44;                  // Dep/Zen: 60.5 | Rek: 74.6 | Ins: 95.5 | CME: 98.4
  const ringInnerConvR   = Math.max(ringInnerNormR, vesselVaneConvR + 18.5);      // Grand amphitheater clearing all 6 wings!
  const ringInnerR       = lerp(ringInnerNormR, ringInnerConvR, smoothstep(0.04, 0.42, convBlend));
  const ringSplitFactor  = clamp((ringInnerR - ringInnerClosedR) / 28.0, 0, 1);

  // Shell 3A & 3B (6-Sector Articulated Carrier Track + 12 Relay Shuttles):
  // Locked flush continuous circle at nomRadius = 75.5 in Depletion & Zenith -> tracks cleanly outside Inner Ring!
  const ringCarrierClosedR = CARRIER_RING_SPEC.nomRadius; // 75.5
  const ringCarrierNormR   = ringCarrierClosedR + ringExpand * 1.48;              // Dep/Zen: 75.5 | Rek: 90.0 | Ins: 111.5 | CME: 114.5
  const ringCarrierConvR   = Math.max(ringCarrierNormR, ringInnerConvR + 16.0);
  const ringCarrierR       = lerp(ringCarrierNormR, ringCarrierConvR, smoothstep(0.04, 0.42, convBlend));
  const shuttleR           = ringCarrierR + SHUTTLE_SPEC.radialOffset;            // +8.2 outside Carrier rail

  // Shell 4 (6 Aperture Collectors): reacts immediately from growDelta & stays cleanly outside Shuttles (+25 margin!)
  const collectorBaseR     = Math.max(109.0 + growDelta * 22.0, shuttleR + 25.0); // Dep: 109.0 | Zen: 113.8 | Rek: 123.2 | Ins: 144.7
  const collectorConvR     = Math.max(collectorBaseR, shuttleR + 26.5);

  // Shell 5 (Twin Focal-Hub Polar Looms): cleanly above Polar Collars & Star poles!
  const polarYNorm         = Math.max(96.0 + growDelta * 24.0, collarYNorm + 20.5);
  const polarYConv         = Math.max(collarYConv + 27.0, starEdge + 30.0);

  // Shell 6 (Coordinated 120° Symmetric Outer Vault Triad): reacts immediately & stays cleanly outside Collectors!
  const vaultNormR         = Math.max(150.0 + growDelta * 24.0, collectorBaseR + 39.5); // Dep: 150.0 | Zen: 155.3 | Rek: 164.4 | Ins: 184.2
  const vaultConvR         = Math.max(vaultNormR, collectorConvR + 40.5);
  const vaultR             = lerp(vaultNormR, vaultConvR, smoothstep(0.06, 0.46, convBlend));
  const droneOrbitR        = shuttleR + 15.5;                                     // ±46° mid-latitude stabilizer formation

  // Fixed overview framing sized for the massive Depletion (R=30) -> Instability (R=66) expansion spectacle!
  const overviewDist       = 472.0;

  return {
    s,
    starEdge,
    vesselRibR,
    vesselRibConvR,
    vesselVaneR,
    vesselVaneConvR,
    collarYNorm,
    collarYConv,
    collarCylR,
    ringInnerR,
    ringSplitFactor,
    ringCarrierR,
    shuttleR,
    collectorBaseR,
    collectorConvR,
    polarYNorm,
    polarYConv,
    vaultR,
    droneOrbitR,
    overviewDist
  };
}

// ── COMPONENT FAMILY PHYSICAL SPECIFICATIONS ──
export const INNER_RING_SPEC = {
  sectorCount: 6,
  nomRadius: 60.5,       // Locked flush continuous ring in Depletion & Zenith!
  halfSpanDeg: 28.76,    // Hairline <1-voxel bronze coupler seam when locked (visually unbroken, guaranteed 0 SAT overlap!)
  radialHalfThick: 3.4,
  halfHeight: 3.2,
  windowLocalPos: [0, 0, 0],
  annealTipLocalPos: [-4.4, 0, 0],
  annealAngDeg: 15.5,
  annealRadialOffset: -4.4,
  couplerAngleDeg: 28.76
};

export const CARRIER_RING_SPEC = {
  sectorCount: 6,
  nomRadius: 75.5,       // Locked flush continuous monorail in Depletion & Zenith!
  halfSpanDeg: 28.98,    // Hairline <1-voxel bronze coupler seam when locked (visually unbroken, guaranteed 0 SAT overlap!)
  radialHalfThick: 3.5,
  halfHeight: 4.0,
  gateCount: 6,
  gateLocalPos: [0, 0, 0],
  gateTipLocalPos: [4.4, 0, 0],
  shuttleRadialOffset: 8.2
};

export const SHUTTLE_SPEC = {
  count: 12,
  maxLoad: 0.100,
  radialOffset: 8.2,
  intakeLocalPos: [2.4, 0, 0],
  dockLocalPos: [-2.2, 0, 0]
};

export const COLLECTOR_SPEC = {
  count: 6,
  maxBuf: 0.140,
  mouthLocalPos: [-3.0, 0, 0],
  emitterLocalPos: [-4.4, 0, 0],
  innerPivotLocal: [-4.8, 6.8, 0],
  outerPivotLocal: [-1.8, 9.6, 0],
  innerAngles: [PI / 6, PI / 6 + TAU / 3, PI / 6 + 2 * TAU / 3],
  outerAngles: [PI / 2, PI / 2 + TAU / 3, PI / 2 + 2 * TAU / 3],
  innerHingeClosed: 0.30,
  innerHingeOpen: -0.68,
  outerHingeClosed: 0.32,
  outerHingeOpen: -0.82
};

export const GATE_SPEC = {
  count: 6,
  maxBuf: 0.120
};

export const POLAR_LOOM_SPEC = {
  count: 2,
  throatLocalPos: [0, -2.5, 0],
  focalHubLocalPos: [0, 12.5, 0], // New physical 4-spoke central crystal focal hub!
  nozzleLocalPos: [0, 13.6, 0],
  intakeRadius: 27.0,
  intakeLocalY: -4.5,
  nozzleRadius: 13.5,
  buttressAngles: [PI / 4, 3 * PI / 4, 5 * PI / 4, 7 * PI / 4]
};

// Coordinated 120° Symmetric Outer Vault Triad (ALL THREE VAULTS actively receive, store & relay energy!)
// Thermal Shunt sticks removed cleanly; twin sculpted dorsal launch cradles hold the 6 Stabilizer Drones.
export const OUTER_VAULT_SPEC = {
  count: 3,
  nomRadius: 152.0,
  spanDeg: 80,
  arcSpanDeg: 80.0,
  radialHalfThick: 5.0,
  halfHeight: 8.5,
  symTiltX: 28 * DEG,
  receiverAnglesDeg: [-24, 0, 24],
  // 2 Recessed Dorsal Launch Cradles tucked cleanly on the outer dorsal flank of each Vault
  droneStowLocal: [
    [10.4, 0.0, -32.0],
    [10.4, 0.0,  32.0]
  ],
  variants: [
    { key: 'vaultA', name: 'Crucible Vault',    triadAz: 0,           role: 'Primary Storage & Forging Crucibles' },
    { key: 'vaultB', name: 'Resonator Vault',   triadAz: TAU / 3,     role: 'Harmonic Stabilization & Relay Storage' },
    { key: 'vaultC', name: 'Observatory Vault', triadAz: 2 * TAU / 3, role: 'Optical Alignment & Reserve Storage' }
  ]
};

// 6 Compact Deployable Auxiliary Field Stabilizer Drones (stowed on Vaults in Depletion & Zenith;
// physically undock & fly inward to ±46° mid-latitude baffle stations as star swells into Rekindling & Instability!)
export const STABILIZER_DRONE_SPEC = {
  count: 6,
  deployStartScale: 1.20,  // Stowed cleanly in Depletion (0.90) & Zenith (1.12); launches smoothly as star swells toward Rekindling!
  deployFullScale: 1.66,   // Fully deployed in orbital containment formation around swollen giant star!
  orbitLatDeg: 46.0,       // ±46° mid-latitude cleanly clears equatorial rings, collectors, polar looms & vessel!
  slotAzDeltaDeg: [-22.0, 22.0]
};

export const VESSEL_RECV_LOCAL = {
  vesselRib:   [ 1.0,  0.0, 0.0],
  vesselCrown: [ 0.8,  0.5, 0.0],
  vesselKeel:  [ 0.8, -0.5, 0.0],
  vesselWing:  [ 1.2,  0.0, 0.0]
};

// 16-PIECE PERFECTLY SYMMETRICAL SOVEREIGN VESSEL:
// - 6 Meridian Staves at 0°, 60°, 120°, 180°, 240°, 300°
// - 4 Polar Focusing Collars (2 North, 2 South) crowning the poles symmetrically
// - 6 Sculpted Harmonic Field Vanes at 30°, 90°, 150°, 210°, 270°, 330° (ALL strictly HALFWAY BETWEEN adjacent Meridian Staves!)
//   alternating North (+26°) and South (-26°) for exact D3d / 3-fold-plus-inversion 360° symmetry!
export const VESSEL_SPECS = [
  ...Array.from({ length: 6 }, (_, i) => ({
    kind: 'vesselRib',
    label: `Meridian Stave ${i + 1}`,
    normAz: i * (TAU / 6) + 0.52,
    normLat: (i % 2 === 0 ? 1 : -1) * (5 * DEG),
    normSpeed: 0.09,
    convAz: i * (TAU / 6),
    convLat: 0
  })),
  { kind: 'vesselCrown', label: 'North Polar Collar A', normAz: 0.4,      normSpeed:  0.075, convAz: 0,  hemi:  1 },
  { kind: 'vesselCrown', label: 'North Polar Collar B', normAz: 0.4 + PI, normSpeed:  0.075, convAz: PI, hemi:  1 },
  { kind: 'vesselKeel',  label: 'South Polar Collar A', normAz: 1.1,      normSpeed: -0.075, convAz: 0,  hemi: -1 },
  { kind: 'vesselKeel',  label: 'South Polar Collar B', normAz: 1.1 + PI, normSpeed: -0.075, convAz: PI, hemi: -1 },
  // 6 Symmetrical Harmonic Field Vanes — ALL 6 strictly halfway between staves (30°, 90°, 150°, 210°, 270°, 330°)!
  { kind: 'vesselWing',  label: 'North Harmonic Vane 1', normAz:  30 * DEG, normLat:  64 * DEG, normSpeed:  0.065, convAz:  30 * DEG, convLat:  26 * DEG, wingTier:  1 },
  { kind: 'vesselWing',  label: 'South Harmonic Vane 1', normAz:  90 * DEG, normLat: -64 * DEG, normSpeed: -0.065, convAz:  90 * DEG, convLat: -26 * DEG, wingTier: -1 },
  { kind: 'vesselWing',  label: 'North Harmonic Vane 2', normAz: 150 * DEG, normLat:  64 * DEG, normSpeed:  0.065, convAz: 150 * DEG, convLat:  26 * DEG, wingTier:  1 },
  { kind: 'vesselWing',  label: 'South Harmonic Vane 2', normAz: 210 * DEG, normLat: -64 * DEG, normSpeed: -0.065, convAz: 210 * DEG, convLat: -26 * DEG, wingTier: -1 },
  { kind: 'vesselWing',  label: 'North Harmonic Vane 3', normAz: 270 * DEG, normLat:  64 * DEG, normSpeed:  0.065, convAz: 270 * DEG, convLat:  26 * DEG, wingTier:  1 },
  { kind: 'vesselWing',  label: 'South Harmonic Vane 3', normAz: 330 * DEG, normLat: -64 * DEG, normSpeed: -0.065, convAz: 330 * DEG, convLat: -26 * DEG, wingTier: -1 }
];

// ── 8 REMOTELY SCALED 3D DEEP-SPACE RELICS, FAILED MACHINERY & DYING STARS ──
// Scale kept strictly at 1.0–1.35x (matching the Forge's crisp voxel scale — NEVER giant chunky bricks!)
// positioned across authentic deep-field 3D space (1,480–2,550 units; zero Saturn-like planets!).
export const COSMOS_SPECS = [
  {
    key: 'cosmosWhiteDwarfDisk',
    title: 'White Dwarf & Sheared Ruin',
    body: 'A distant pinpoint white dwarf ringed by a tilted debris plane—one surviving collector girder shearing slowly into trailing hull plates and dust.',
    meta: 'Type: Stellar Remnant · Region: Deep Outer Rim',
    pos: [-1380, -490, -820],
    rot: [1.14, 0.28, -0.36],
    spinRate: 0.0036,
    scale: 1.20,
    nebula: { scale: 12.5, inner: [0.055, 0.115, 0.215], outer: [0.058, 0.052, 0.095], weight: 0.36 }
  },
  {
    key: 'cosmosDeadCage',
    title: 'Collapsed Star Cradle',
    body: 'A cooling iron-cinder dead star held inside a failed containment frame—twin crossed meridian ribs and a tilted polar collar slumping inward.',
    meta: 'Type: Failed Frame · Region: Far Orbit',
    pos: [-1020, 440, 1520],
    rot: [-0.46, -0.30, 0.42],
    spinRate: -0.0018,
    scale: 1.28,
    nebula: { scale: 11.8, inner: [0.048, 0.072, 0.125], outer: [0.095, 0.052, 0.036], weight: 0.32 }
  },
  {
    key: 'cosmosShatteredLattice',
    title: 'Shattered Lattice & Pulsar Spark',
    body: 'Far across the northern void, a faint spinning neutron spark glints inside the broken ribs and drifting fragments of a collapsed containment lattice.',
    meta: 'Type: Broken Lattice · Region: High Northern Field',
    pos: [-1440, 980, -1320],
    rot: [0.54, 0.42, -0.38],
    spinRate: 0.0028,
    scale: 1.32,
    nebula: { scale: 13.0, inner: [0.045, 0.088, 0.168], outer: [0.055, 0.044, 0.088], weight: 0.30 }
  },
  {
    key: 'cosmosIntactBeacon',
    title: 'Dormant Relay Obelisk',
    body: 'An unbroken deep-space spire holding quiet station far beyond the outer vaults, its dark bronze-lined needle marked by a single steady slit of light.',
    meta: 'Type: Intact Spire · Region: Distant Station',
    pos: [1080, -390, -1060],
    rot: [0.16, 0.80, -0.22],
    spinRate: 0.0014,
    scale: 1.05,
    nebula: null
  },
  {
    key: 'cosmosHarvesterWreck',
    title: 'Fractured Harvester Arc',
    body: 'The split half-arc of a broken orbital harvester drifting through the southern dark, trailing scorched fins and scattered hull fragments.',
    meta: 'Type: Orbital Wreckage · Region: Southern Inclined Plane',
    pos: [960, -780, 1490],
    rot: [0.42, 0.65, 0.48],
    spinRate: 0.0022,
    scale: 1.22,
    nebula: null
  },
  {
    key: 'cosmosBinaryPair',
    title: 'Distant Binary Stars',
    body: 'A slow-orbiting stellar pair far out in the outer halo—a dim amber sub-dwarf locked in gravitational orbit with a faint blue-white companion.',
    meta: 'Type: Binary Pair · Region: Deep Field',
    pos: [-1680, 1080, 1470],
    rot: [0.64, 0.10, 0.32],
    spinRate: 0.009,
    scale: 1.35,
    nebula: { scale: 14.5, inner: [0.092, 0.058, 0.036], outer: [0.042, 0.074, 0.132], weight: 0.30 }
  },
  {
    key: 'cosmosVaultHulk',
    title: 'Severed Vault Hull',
    body: 'A sheared outer crescent bay drifting high above the ecliptic with its darkened storage chamber torn open and four broken ribs trailing behind.',
    meta: 'Type: Drifting Hull · Region: High Ecliptic',
    pos: [1840, 680, 790],
    rot: [0.84, -0.40, -0.52],
    spinRate: 0.0030,
    scale: 1.28,
    nebula: null
  },
  {
    key: 'cosmosAsteroidQuarry',
    title: 'Hollowed Quarry Cradle',
    body: 'A dark hollowed asteroid far below the orbital plane, still encircled by a weathered bronze extraction frame turning slowly in the void.',
    meta: 'Type: Extraction Frame · Region: Lower Outer Orbit',
    pos: [-420, -1060, -1290],
    rot: [-0.34, 1.12, 0.48],
    spinRate: -0.0022,
    scale: 1.18,
    nebula: null
  }
];

// ── EXPLICIT BASELINE-TO-FINAL BODY INVENTORY MAPPING (76 -> 94 Forge Bodies = 4,371 Pairs!) ──
export const BODY_MAPPING = {
  baselineForgeCount: 76,
  baselinePairs: 2850,
  finalForgeCount: 94,
  finalPairs: 4371,
  mapping: [
    { baseline: 'star (1)', final: 'star (1)', action: 'Depletion-baseline 0.90x..1.92x diameter (9.7x volume) supergiant expansion' },
    { baseline: 'vesselRib (6)', final: 'vesselRib (6)', action: '3-layer beveled staves assembling around full-size golden star in Convergence' },
    { baseline: 'vesselCrown/Keel (4)', final: 'vesselCrown/Keel (4)', action: 'merloned polar collars crowning assembled staves in Convergence' },
    { baseline: 'vesselWing (4)', final: 'vesselWing (6)', action: 're-sculpted consistent-voxel crescent sextant vanes; 6-fold symmetrical strictly between staves' },
    { baseline: 'ringInner (1)', final: 'ringInnerSector (6)', action: '6 interlocking sectors locked continuous in Depletion/Zenith, C1-smooth split as star swells' },
    { baseline: 'ringCarrier (1)', final: 'ringCarrierSector (6)', action: '6 interlocking monorail sectors locked continuous in Depletion/Zenith, C1-smooth split as star swells' },
    { baseline: 'shuttle (12)', final: 'shuttle (12)', action: 'sculpted relay pods tracking live adaptive rail radius' },
    { baseline: 'colChassis (6) + colBladeIn (18) + colBladeOut (18)', final: 'colChassis (6) + colBladeIn (18) + colBladeOut (18)', action: 'horological aperture craft with weighty CME armor slam & staggered Ignition' },
    { baseline: 'polarLoom (2)', final: 'polarLoom (2)', action: 'upgraded with suspended 4-spoke central crystal focal hub for Quasar Discharge & Convergence' },
    { baseline: 'vaultA/B/C (3)', final: 'vaultA/B/C (3)', action: 'coordinated 120° triad, thermal-shunt sticks removed, ALL 3 vaults active in energy network' },
    { baseline: '(none)', final: 'stabilizerDrone (6)', action: '6 refined octagonal tri-caliper containment drones stowed on Vaults, undocking when star swells' }
  ]
};
