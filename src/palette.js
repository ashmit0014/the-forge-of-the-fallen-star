/* ═══════════════════════════════════════════════════════════════════════════
   src/palette.js — Museum Horological Material & Stellar Spectral Library
   - Expressive forged obsidian-graphite, antique champagne-bronze, brushed
     platinum, oxidized verdigris, and carved warm alabaster chiaroscuro.
   - Four unmistakable physical stellar photosphere palettes & dramatic
     physical radii (Depletion 0.62x -> Zenith 1.00x -> Rekindling 1.22x ->
     Instability 1.38x) driving adaptive megastructure reconfiguration.
   - Deep-space cosmos palettes completely independent of local star phase.
   ═══════════════════════════════════════════════════════════════════════════ */

import { clamp, floor, hash3, hexToLin } from './math.js';
import { STAR_SPEC } from './specs.js';

export const PALETTE = [
  { phases: ['#000000', '#000000', '#000000', '#000000'], props: [0, 0, 0, 0], kind: 0 }
];

function addMat(baseHex, opts = {}) {
  PALETTE.push({
    phases: [
      opts.rekindling || baseHex,
      opts.zenith || baseHex,
      opts.instability || baseHex,
      opts.depletion || baseHex
    ],
    props: [opts.emit || 0, opts.metal || 0, opts.gloss || 0, opts.aniso || 0],
    kind: opts.kind || 0
  });
  if (PALETTE.length > 255) throw new Error('Palette exceeds 255 materials');
  return PALETTE.length - 1;
}

function addRamp(zenithList, opts = {}) {
  return zenithList.map((hex, i) => addMat(hex, {
    ...opts,
    rekindling: opts.rekindling ? opts.rekindling[i % opts.rekindling.length] : hex,
    zenith: hex,
    instability: opts.instability ? opts.instability[i % opts.instability.length] : hex,
    depletion: opts.depletion ? opts.depletion[i % opts.depletion.length] : hex
  }));
}

export const MAT = {};

// ── ROLE 1: FORGED OBSIDIAN-GRAPHITE (rich architectural dark slate; crisp chiaroscuro without crushing to #000)
MAT.basalt = addRamp(['#131822', '#1a2130', '#232d40', '#2e3b53', '#3b4b68'], {
  rekindling: ['#181922', '#21222e', '#2c2d3d', '#383a4e', '#464962'],
  instability: ['#151622', '#1e2030', '#282a40', '#343752', '#424666'],
  depletion: ['#101520', '#161e2e', '#1f293e', '#293652', '#354568'],
  metal: 0.46, gloss: 0.44
});

// ── ROLE 1B: FORGED GUNMETAL-BRONZE STEEL (warm-neutral inner truss webbing & armored frames)
MAT.iron = addRamp(['#262b36', '#333a49', '#424b5e', '#545f76'], {
  rekindling: ['#2d2d36', '#3b3b47', '#4c4c5b', '#606072'],
  instability: ['#282936', '#36374a', '#46485e', '#585b74'],
  depletion: ['#202634', '#2b3346', '#38435b', '#475573'],
  metal: 0.72, gloss: 0.60
});

// ── ROLE 2: ANTIQUE CHAMPAGNE BRONZE & TARNISHED HOROLOGICAL BRASS
MAT.electrum = addRamp(['#9c7e52', '#b69564', '#d1b07b', '#ebd098', '#fce4b6'], {
  rekindling: ['#aa8654', '#c49e66', '#deb87c', '#f4d498', '#ffe8bc'],
  instability: ['#987c56', '#b29368', '#ccaa7d', '#e5c494', '#f7dcb0'],
  depletion: ['#827666', '#988b7a', '#aea08e', '#c5b8a6', '#dbd0c0'],
  metal: 0.90, gloss: 0.80
});

// ── ROLE 2B: BRUSHED PLATINUM-TITANIUM (precision optical calipers, rails, sighting needles)
MAT.platinum = addRamp(['#828d9e', '#9aa5b6', '#b2bdcf', '#cbd5e5', '#e4ecf7'], {
  metal: 0.92, gloss: 0.88
});

// ── ROLE 2C: OXIDIZED VERDIGRIS PATINA (restrained astronomical resonator inlays)
MAT.verdigris = addRamp(['#1f464e', '#2b5e68', '#397682', '#4a909e'], {
  rekindling: ['#2e4f4f', '#3f6969', '#528383', '#679e9e'],
  instability: ['#224152', '#2f576c', '#3e6f86', '#5089a4'],
  depletion: ['#1a3646', '#24495e', '#305e78', '#3f7694'],
  metal: 0.56, gloss: 0.52
});

// ── ROLE 3: WARM MUSEUM ALABASTER MARBLE (RESERVED FOR THE 14 SOVEREIGN VESSEL SEGMENTS)
MAT.alabaster = addRamp(['#ded8ce', '#e9e3da', '#f2ede5', '#f9f5ee', '#fffdf8'], {
  rekindling: ['#e5dcd0', '#efe7dc', '#f7f0e6', '#fcf7ef', '#fffef9'],
  instability: ['#dcd8e0', '#e7e2eb', '#f0ecf4', '#f8f5fa', '#fdfbff'],
  depletion: ['#cbd3df', '#d9e0eb', '#e6ecf5', '#f1f5fb', '#fafcff'],
  metal: 0.06, gloss: 0.40, kind: 8
});

// ── ROLE 3B: SOVEREIGN VESSEL MOLTEN-GOLD ANNEALING VEINS
MAT.vesselVein = addRamp(['#dc9830', '#fac450', '#fff2b2'], {
  rekindling: ['#e69c28', '#ffca54', '#fff4bc'],
  instability: ['#d69e42', '#f4c662', '#fff2be'],
  depletion: ['#b6965e', '#d8b87c', '#f8e6b4'],
  emit: 0.94, gloss: 0.92, kind: 4
});

// ── ROLE 4: RADIANT COBALT-TEAL REFRACTING OPTICS
MAT.crystal = addRamp(['#2468a8', '#388ed4', '#66baf6', '#a4e0ff'], {
  rekindling: ['#307886', '#48a0b0', '#6cc8d6', '#a4eef6'],
  instability: ['#6c1420', '#a01e2c', '#d8383c', '#ff7a68'],
  depletion: ['#143f72', '#225da0', '#3680ce', '#5ba6ec'],
  metal: 0.74, gloss: 0.96, kind: 6
});

// ── ROLE 4B: SUPERCONDUCTING ENERGY CONDUIT
MAT.conduit = addRamp(['#4ea6e6', '#8cd4ff', '#e4f6ff'], {
  rekindling: ['#cc903c', '#f5be60', '#ffebb0'],
  instability: ['#8c1420', '#d62c2c', '#ff9878'],
  depletion: ['#265c92', '#4284c4', '#7ab6ea'],
  emit: 0.90, gloss: 0.84, kind: 2
});

// ── ROLE 4C: VAULT FORGING CRUCIBLE COILS (kind=9 — physical reserve gauge)
MAT.crucible = addRamp(['#489cd6', '#88d0fc', '#e8f8ff'], {
  rekindling: ['#c88632', '#f6ba50', '#ffeca8'],
  instability: ['#881420', '#d42c2a', '#ff9674'],
  depletion: ['#225282', '#3c7cba', '#7eb4e6'],
  emit: 0.94, gloss: 0.88, kind: 9
});

// ── THERMAL RADIATOR FINS (dark forged steel when cool; glows crimson-amber under thermal load)
MAT.radiator = addRamp(['#181e29', '#222b3a', '#2e394d'], {
  emit: 0.52, metal: 0.52, gloss: 0.38, kind: 3
});

// ── MINIATURE SCALE-ANCHOR OBSERVATORY SLITS
MAT.slit = addRamp(['#edf4fe', '#ffffff'], {
  rekindling: ['#fce4be', '#fff8e6'],
  instability: ['#ffdcd4', '#fff4f0'],
  depletion: ['#a0c4e8', '#d0e6fc'],
  emit: 0.78, kind: 5
});

// ── ROLE 5: INCANDESCENT 7-STEP CAPTIVE STAR PLASMA RAMP ──
MAT.starRamp = addRamp(
  // Zenith: crisp deep steel-sapphire downflow lanes -> diamond-white stellar photosphere
  ['#162c58', '#2a5494', '#528cd2', '#94c6f4', '#d2ebff', '#f2f9ff', '#ffffff'],
  {
    // Rekindling: deep volcanic ochre lanes -> warm molten honey-amber & white-gold furnace
    rekindling: ['#4c1004', '#922a08', '#d85a12', '#fa9628', '#ffd060', '#fff0b2', '#ffffff'],
    // Instability: pitch-charred magnetic sunspot umbrae -> deep volcanic blood-crimson & searing scarlet shear
    instability: ['#120205', '#3d050c', '#820b14', '#c8161a', '#f23c24', '#ff8e52', '#ffe8cc'],
    // Depletion: dark brooding charred iron-obsidian cooling crust -> sparse dim steel-indigo & ember rifts
    depletion: ['#090e1a', '#101a2e', '#1a2a48', '#2a4168', '#405e8c', '#6688b6', '#9ebae0'],
    emit: 0.96, kind: 1
  }
);

// ── DISTANT DEEP-SPACE COSMOS PALETTES (100% TIMELESS — NEVER TINTED BY LOCAL STAR PHASE!) ──
MAT.relicDark = addRamp(['#181e2a', '#212938', '#2c374b', '#3b4861'], {
  metal: 0.48, gloss: 0.36
});
MAT.relicBronze = addRamp(['#5d4d3a', '#75614a', '#90785b'], {
  metal: 0.78, gloss: 0.60
});
MAT.relicDust = addRamp(['#2e2c36', '#3e3b48', '#524e5d', '#696476'], {
  metal: 0.14, gloss: 0.16
});
MAT.exoBand = addRamp(['#181d2c', '#252c40', '#363d52', '#525264', '#6d6262'], {
  metal: 0.18, gloss: 0.24
});
MAT.exoRing = addRamp(['#4a4648', '#68615d', '#8a7e72', '#aba090'], {
  metal: 0.22, gloss: 0.28
});
MAT.dwarfCore = addRamp(['#cce4ff', '#eef7ff', '#ffffff'], {
  emit: 1.0, gloss: 0.55, kind: 7
});
MAT.amberDwarf = addRamp(['#9e4214', '#d86e22', '#ffad54'], {
  emit: 0.85, gloss: 0.40, kind: 7
});
MAT.cinderCore = addRamp(['#18171e', '#2c1e1e', '#5a2820'], {
  emit: 0.34, gloss: 0.24, kind: 7
});
MAT.magmaCrack = addRamp(['#5c2010', '#8f3618', '#be5626'], {
  emit: 0.62, gloss: 0.36, kind: 7
});
MAT.beaconLight = addRamp(['#78c2e8', '#c4ecff'], {
  emit: 0.86, gloss: 0.60, kind: 7
});

export const basAt  = (x, y, z) => MAT.basalt[clamp(floor(hash3(x >> 3, y >> 3, z >> 3) * 3.0) + 1, 0, 4)];
export const ironAt = (x, y, z) => MAT.iron[clamp(floor(hash3(x >> 3, y >> 3, z >> 3) * 3.0), 0, 3)];
export const elecAt = (x, y, z) => MAT.electrum[clamp(floor(hash3(x >> 3, y >> 3, z >> 3) * 3.0) + 1, 0, 4)];
export const platAt = (x, y, z) => MAT.platinum[clamp(floor(hash3(x >> 3, y >> 3, z >> 3) * 2.8) + 1, 0, 4)];
export const verdAt = (x, y, z) => MAT.verdigris[clamp(floor(hash3(x >> 3, y >> 3, z >> 3) * 2.6) + 1, 0, 3)];
export const alabAt = (x, y, z) => MAT.alabaster[clamp(floor(hash3(x >> 3, y >> 3, z >> 3) * 2.4) + 2, 0, 4)];
export const crysAt = (x, y, z) => MAT.crystal[clamp(floor(hash3(x >> 2, y >> 2, z >> 2) * 2.8) + 1, 0, 3)];
export const relAt  = (x, y, z) => MAT.relicDark[clamp(floor(hash3(x >> 3, y >> 3, z >> 3) * 3.2), 0, 3)];
export const dustAt = (x, y, z) => MAT.relicDust[clamp(floor(hash3(x >> 2, y >> 2, z >> 2) * 3.4), 0, 3)];

export const PHASE_DATA = [
  {
    name: 'Rekindling',
    subtitle: 'Swelling molten amber furnace',
    starCol: hexToLin('#ffc060'),
    coronaCol: hexToLin('#f28024'),
    keyCol: hexToLin('#fff0da'),
    keyMul: 1.64,
    skyAmb: hexToLin('#1c2232'),
    gndAmb: hexToLin('#221b16'),
    starBasePow: 1.24,
    starBaseScale: STAR_SPEC.phaseScales[0], // 1.22x (R = 40.7)
    instab: 0.08,
    exposure: 1.04,
    phaseMul: 0.88,
    shuttleSpeed: 0.34,
    colAzOmega: 0.026,
    vaultDriftMul: 0.86,
    jetScale: 0.90,
    harvestCol: hexToLin('#ffd284'),
    opticalCol: hexToLin('#a8dce8'),
    jetCol: hexToLin('#ffd288'),
    promSecCol: hexToLin('#ff9236')
  },
  {
    name: 'Zenith',
    subtitle: 'Radiant diamond-white equilibrium',
    starCol: hexToLin('#eaf4ff'),
    coronaCol: hexToLin('#72bcff'),
    keyCol: hexToLin('#fcf3e6'),
    keyMul: 1.72,
    skyAmb: hexToLin('#1a2234'),
    gndAmb: hexToLin('#151a24'),
    starBasePow: 1.38,
    starBaseScale: STAR_SPEC.phaseScales[1], // 1.00x (R = 33.4)
    instab: 0.00,
    exposure: 1.03,
    phaseMul: 1.00,
    shuttleSpeed: 0.36,
    colAzOmega: 0.030,
    vaultDriftMul: 1.00,
    jetScale: 1.00,
    harvestCol: hexToLin('#74c8ff'),
    opticalCol: hexToLin('#72ceff'),
    jetCol: hexToLin('#56b8ff'),
    promSecCol: hexToLin('#3c96f0')
  },
  {
    name: 'Instability',
    subtitle: 'Expanded volatile crimson giant',
    starCol: hexToLin('#f03e2e'),
    coronaCol: hexToLin('#b8141e'),
    keyCol: hexToLin('#f5ece6'),
    keyMul: 1.62,
    skyAmb: hexToLin('#1a131a'),
    gndAmb: hexToLin('#181012'),
    starBasePow: 1.28,
    starBaseScale: STAR_SPEC.phaseScales[2], // 1.38x (R = 46.1 -> 47.2 flare)
    instab: 1.00,
    exposure: 1.02,
    phaseMul: 1.18,
    shuttleSpeed: 0.42,
    colAzOmega: 0.035,
    vaultDriftMul: 1.18,
    jetScale: 1.16,
    harvestCol: hexToLin('#ff523e'),
    opticalCol: hexToLin('#ff8266'),
    jetCol: hexToLin('#ff4232'),
    promSecCol: hexToLin('#e61c18')
  },
  {
    name: 'Depletion',
    subtitle: 'Contracted cooling cinder core',
    starCol: hexToLin('#5078b4'),
    coronaCol: hexToLin('#244478'),
    keyCol: hexToLin('#c8d4e6'),
    keyMul: 1.44,
    skyAmb: hexToLin('#121826'),
    gndAmb: hexToLin('#0e131e'),
    starBasePow: 0.56,
    starBaseScale: STAR_SPEC.phaseScales[3], // 0.62x (R = 20.7!)
    instab: 0.04,
    exposure: 1.07,
    phaseMul: 0.48,
    shuttleSpeed: 0.22,
    colAzOmega: 0.015,
    vaultDriftMul: 0.34,
    jetScale: 0.38,
    harvestCol: hexToLin('#6894c8'),
    opticalCol: hexToLin('#5c8ac2'),
    jetCol: hexToLin('#5886be'),
    promSecCol: hexToLin('#4872aa')
  }
];
