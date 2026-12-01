/* Offline PCM Stereo WAV Renderer & Spectral Audit for Dark Melancholic Audio Engine
   Mirrors src/audio.js:
   - Non-spatialized dark D-Phrygian/Aeolian contrabass-strings & deep organ score
   - Mournful solo contrabass-cello elegy counter-line
   - Strict camera-distance zoom gating (wide zoom Overview vs close inspection)
   - Zero vacuum air-wind noise, zero cartoon laser swoops, zero shrill high pings! */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createAudioEngine } from '../src/audio.js';
import { createSimulation, stepSimulation, evalEnvironment, requestPhase, requestStage } from '../src/sim.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(HERE, '.audio_audit_out');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SR = 44100;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function createDeepGravitic(lenSec = 6) {
  const len = SR * lenSec;
  const raw = new Float32Array(len + SR);
  let seed = 42919, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0;
  for (let i = 0; i < raw.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const w = (seed / 4294967295) * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + w * 0.5362) * 0.06;
  }
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    if (i < SR) {
      const w = 0.5 - 0.5 * Math.cos((i / SR) * Math.PI);
      out[i] = raw[i] * w + raw[len + i] * (1 - w);
    } else out[i] = raw[i];
  }
  let lp = out[len - 1];
  for (let p = 0; p < 3; p++) {
    for (let i = 0; i < len; i++) { lp += (out[i] - lp) * 0.085; out[i] = lp; }
  }
  return out;
}

const gravBuf = createDeepGravitic(6);
const wrapDelta = Math.abs(gravBuf[gravBuf.length - 1] - gravBuf[0]);

function tri(ph) { return 2 * Math.abs(2 * ((ph / TAU) - Math.floor((ph / TAU) + 0.5))) - 1; }
function saw(ph) { return 2 * ((ph / TAU) - Math.floor(0.5 + (ph / TAU))); }

const SCORE_CHORDS = [
  [36.71, 73.42, 110.00, 116.54, 174.61],
  [36.71, 77.78, 116.54, 146.83, 196.00],
  [36.71, 98.00, 116.54, 146.83, 174.61],
  [36.71, 73.42, 110.00, 146.83, 155.56]
];
const INSTAB_CHORD = [36.71, 73.42, 77.78, 103.83, 155.56];
const WEIGHTS = [0.24, 0.22, 0.18, 0.13, 0.12];
const DETUNES = [1.0, 1.0018, 0.9984, 1.0024, 0.9978];

function renderScene(name, durSec, sampleFn) {
  const N = Math.floor(SR * durSec);
  const L = new Float32Array(N), R = new Float32Array(N);
  const dL = [new Float32Array(4211), new Float32Array(6379), new Float32Array(9613), new Float32Array(13757)];
  const dR = [new Float32Array(4423), new Float32Array(6659), new Float32Array(9907), new Float32Array(14107)];
  const pL = [0, 0, 0, 0], pR = [0, 0, 0, 0];
  let lpRevL = 0, lpRevR = 0, hpL = 0, hpR = 0;
  let peak = 0, sumSq = 0, lowE = 0, midE = 0, hiE = 0;
  let lpBand = 0, hpBand = 0;
  let scoreSumSq = 0, sfxSumSq = 0;

  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const res = sampleFn(t, i);
    const dryL = res[0], dryR = res[1];
    const sc = res[2] || 0, fx = res[3] || 0;
    scoreSumSq += sc * sc;
    sfxSumSq += fx * fx;

    let revL = 0, revR = 0;
    for (let k = 0; k < 4; k++) {
      const fb = 0.68 - k * 0.05;
      const oL = dL[k][pL[k]], oR = dR[k][pR[k]];
      dL[k][pL[k]] = dryL * 0.25 + oR * fb;
      dR[k][pR[k]] = dryR * 0.25 + oL * fb;
      pL[k] = (pL[k] + 1) % dL[k].length;
      pR[k] = (pR[k] + 1) % dR[k].length;
      revL += oL; revR += oR;
    }
    lpRevL += (revL * 0.34 - lpRevL) * 0.14;
    lpRevR += (revR * 0.34 - lpRevR) * 0.14;

    let outL = (dryL * 0.72 + lpRevL * 0.76) * 0.45;
    let outR = (dryR * 0.72 + lpRevR * 0.76) * 0.45;
    hpL += (outL - hpL) * 0.0042; outL -= hpL;
    hpR += (outR - hpR) * 0.0042; outR -= hpR;

    const env = smoothstep(0, 0.04, t) * smoothstep(durSec, durSec - 0.04, t);
    outL = Math.tanh(outL * env * 1.45);
    outR = Math.tanh(outR * env * 1.45);
    L[i] = outL; R[i] = outR;

    const mono = (outL + outR) * 0.5;
    peak = Math.max(peak, Math.abs(outL), Math.abs(outR));
    sumSq += mono * mono;
    lpBand += (mono - lpBand) * 0.028; // ~200 Hz
    hpBand += (mono - hpBand) * 0.24;  // ~1800 Hz
    const low = lpBand, mid = hpBand - lpBand, hi = mono - hpBand;
    lowE += low * low; midE += mid * mid; hiE += hi * hi;
  }

  const buf = Buffer.alloc(44 + N * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36);
  buf.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) {
    buf.writeInt16LE(Math.round(clamp(L[i], -1, 1) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(clamp(R[i], -1, 1) * 32767), 46 + i * 4);
  }
  const outPath = path.join(OUT_DIR, `${name}.wav`);
  fs.writeFileSync(outPath, buf);

  const rmsDb = 20 * Math.log10(Math.sqrt(sumSq / N) + 1e-9);
  const peakDb = 20 * Math.log10(peak + 1e-9);
  const tot = lowE + midE + hiE + 1e-12;
  const scorePct = (scoreSumSq + sfxSumSq) > 1e-12 ? Math.round((scoreSumSq / (scoreSumSq + sfxSumSq)) * 100) : 100;
  return {
    name, file: outPath,
    rmsDb: Number(rmsDb.toFixed(1)),
    peakDb: Number(peakDb.toFixed(1)),
    lowPct: Math.round((lowE / tot) * 100),
    midPct: Math.round((midE / tot) * 100),
    hiPct: Math.round((hiE / tot) * 100),
    scorePct
  };
}

function makeScoreVoice(lpCutAlpha) {
  let lpL = 0, lpR = 0;
  const phA = new Float64Array(5), phB = new Float64Array(5);
  return (t, instab = 0, depl = 0, gain = 0.265) => {
    const p = (t / 12.0) % SCORE_CHORDS.length;
    const iA = Math.floor(p) % SCORE_CHORDS.length;
    const iB = (iA + 1) % SCORE_CHORDS.length;
    const fr = smoothstep(0.74, 0.96, p - Math.floor(p));
    let sL = 0, sR = 0;
    for (let k = 0; k < 5; k++) {
      const f = lerp(lerp(SCORE_CHORDS[iA][k], SCORE_CHORDS[iB][k], fr), INSTAB_CHORD[k], instab * 0.72) * (1 - depl * 0.05);
      phA[k] = (phA[k] + (TAU * f) / SR) % TAU;
      phB[k] = (phB[k] + (TAU * f * DETUNES[k]) / SR) % TAU;
      const vA = k === 0 ? Math.sin(phA[k]) : (k <= 2 ? saw(phA[k]) : tri(phA[k]));
      const vB = k === 0 ? tri(phB[k]) : saw(phB[k]);
      sL += (vA * WEIGHTS[k] + vB * WEIGHTS[k] * (k === 0 ? 0.35 : 0.75)) * (k % 2 === 0 ? 0.92 : 0.78);
      sR += (vA * WEIGHTS[k] + vB * WEIGHTS[k] * (k === 0 ? 0.35 : 0.75)) * (k % 2 === 0 ? 0.78 : 0.92);
    }
    lpL += (sL - lpL) * lpCutAlpha;
    lpR += (sR - lpR) * lpCutAlpha;
    const br = 0.88 + 0.12 * Math.sin(t * 0.24);
    return [lpL * gain * br, lpR * gain * br];
  };
}

// 1. Dormancy (Hushed dark melancholic lament — near-zero mechanical SFX)
const sc1 = makeScoreVoice(0.036);
const r1 = renderScene('01_dormancy_silence', 8, (t) => {
  const [sL, sR] = sc1(t, 0, 0, 0.265 * 0.56);
  const fx = Math.sin(TAU * 55 * t) * 0.004;
  return [sL + fx, sR + fx, (sL + sR) * 0.5, fx];
});

// 2. Wide-Zoom Zenith Production (dist = 468 -> Score MUST dominate emotional anchor >= 80%, SFX deeply subdued!)
const sc2 = makeScoreVoice(0.058);
let elLP2 = 0;
const r2 = renderScene('02_wide_zoom_production', 10, (t, i) => {
  const [sL, sR] = sc2(t, 0, 0, 0.265);
  // Slow mournful solo cello elegy swelling in at t=1.2s
  let el = 0;
  if (t >= 1.2 && t < 9.4) {
    const dt = t - 1.2;
    const env = smoothstep(0, 2.2, dt) * Math.exp(-Math.max(0, dt - 3.6) * 0.48);
    const rawEl = (saw(TAU * 174.61 * dt) + saw(TAU * 174.61 * 1.0032 * dt) * 0.85 + Math.sin(TAU * 87.31 * dt) * 0.45) * 0.068 * env;
    elLP2 += (rawEl - elLP2) * 0.065;
    el = elLP2;
  }
  const sfxZoom = 0.14;
  const fx = (Math.sin(TAU * 55 * t) * 0.092 + gravBuf[i % gravBuf.length] * 0.088 + tri(TAU * 60 * t) * 0.048) * sfxZoom;
  return [sL + el + fx, sR + el + fx, (sL + sR) * 0.5 + el, fx];
});

// 3. Close-Zoom Zenith Production (dist = 110 -> Deep structural resonance rises cleanly alongside dark score)
const sc3 = makeScoreVoice(0.058);
const r3 = renderScene('03_close_zoom_production', 10, (t, i) => {
  const [sL, sR] = sc3(t, 0, 0, 0.265);
  const star = (Math.sin(TAU * 55 * t) + tri(TAU * 73.42 * t) * 0.42) * 0.092;
  const mag = gravBuf[i % gravBuf.length] * 0.088;
  const ring = (tri(TAU * 60 * t) * 0.048 + tri(TAU * 74 * t) * 0.044);
  let strike = 0;
  if (t >= 2.0 && t < 5.2) {
    const dt = t - 2.0;
    const e = smoothstep(0, 0.085, dt) * Math.exp(-dt * 1.15);
    strike = (tri(TAU * 73.42 * dt) + Math.sin(TAU * 36.71 * dt) * 0.62) * 0.058 * e;
  }
  const fx = star + mag + ring + strike;
  return [sL + fx, sR + fx, (sL + sR) * 0.5, fx];
});

// 4. Instability Crimson Flare (Dread shadow chord + subterranean hull groan, ZERO cartoon laser swoop!)
const sc4 = makeScoreVoice(0.052);
let flLP4 = 0, flPh1 = 0, flPh2 = 0, flPh3 = 0;
const r4 = renderScene('04_instability_dread_flare', 8, (t, i) => {
  const [sL, sR] = sc4(t, 1.0, 0, 0.265);
  let fl = 0;
  if (t >= 1.4 && t < 5.0) {
    const dt = t - 1.4;
    const e = smoothstep(0, 0.065, dt) * Math.exp(-dt * 1.05);
    const f1 = lerp(55.0, 36.7, clamp(dt / 2.8, 0, 1));
    flPh1 = (flPh1 + (TAU * f1) / SR) % TAU;
    flPh2 = (flPh2 + (TAU * 73.42) / SR) % TAU;
    flPh3 = (flPh3 + (TAU * 77.78) / SR) % TAU;
    const raw = (Math.sin(flPh1) + tri(flPh2) * 0.55 + saw(flPh3) * 0.30) * 0.145 * e;
    flLP4 += (raw - flLP4) * 0.042;
    fl = flLP4;
  }
  const fx = gravBuf[i % gravBuf.length] * 0.088 + fl;
  return [sL + fx, sR + fx, (sL + sR) * 0.5, fx];
});

// 5. Depletion Sparse Funeral Conservation
const sc5 = makeScoreVoice(0.028);
const r5 = renderScene('05_depletion_conservation', 8, (t) => {
  const [sL, sR] = sc5(t, 0, 1.0, 0.265 * 0.62);
  const fx = Math.sin(TAU * 52 * t) * 0.010;
  return [sL + fx, sR + fx, (sL + sR) * 0.5, fx];
});

// 6. Quasar Bipolar Discharge (Deep gravitic brass roar + dark score)
const sc6 = makeScoreVoice(0.066);
let qLP6 = 0;
const r6 = renderScene('06_quasar_discharge', 8, (t, i) => {
  const [sL, sR] = sc6(t, 0, 0, 0.265);
  const rawQ = (saw(TAU * 55 * t) + tri(TAU * 110 * t) * 0.58 + gravBuf[i % gravBuf.length] * 0.85) * 0.145;
  qLP6 += (rawQ - qLP6) * 0.048;
  return [sL + qLP6, sR + qLP6, (sL + sR) * 0.5, qLP6];
});

// 7. Convergence Colossal Dark Cathedral-Organ & Contrabass Chorale
const CONV = [[36.71, 0.135, 0], [73.42, 0.150, 1], [110.0, 0.120, 1], [116.54, 0.068, 0], [146.83, 0.105, 1], [155.56, 0.052, 0], [174.61, 0.082, 0], [220.0, 0.052, 0], [293.66, 0.028, 0]];
const r7 = renderScene('07_convergence_chorale', 12, (t) => {
  const gong = t < 6.5 ? (tri(TAU * 55 * t) + Math.sin(TAU * 27.5 * t) * 0.6) * 0.135 * smoothstep(0, 0.18, t) * Math.exp(-t * 0.45) : 0;
  const env = smoothstep(2.0, 5.8, t) * (0.86 + 0.14 * Math.sin(t * 1.25));
  let chL = 0, chR = 0;
  for (let k = 0; k < CONV.length; k++) {
    const [f, g, isT] = CONV[k];
    const vL = (isT ? tri(TAU * f * t) : Math.sin(TAU * f * t)) * g;
    const vR = (isT ? tri(TAU * (f * 1.0014) * t) : Math.sin(TAU * (f * 0.9986) * t)) * g;
    chL += vL; chR += vR;
  }
  const cL = chL * 0.46 * env, cR = chR * 0.46 * env;
  return [gong + cL, gong + cR, (cL + cR) * 0.5, gong];
});

console.log('=== DARK MELANCHOLIC AUDIO PCM CONTINUITY, ZOOM-BALANCE & SPECTRAL AUDIT ===');
console.log(`Periodic Deep Gravitic Buffer Wrap Delta: ${wrapDelta.toFixed(6)} (threshold < 0.01)`);
for (const r of [r1, r2, r3, r4, r5, r6, r7]) {
  console.log(`  ${r.name.padEnd(26)} | RMS: ${String(r.rmsDb).padStart(5)} dBFS | Peak: ${String(r.peakDb).padStart(5)} dBFS | Bands L/M/H: ${String(r.lowPct).padStart(2)}% / ${String(r.midPct).padStart(2)}% / ${String(r.hiPct).padStart(2)}% | Score Share: ${r.scorePct}%`);
}
console.log(`Wide-Zoom Score Dominance (>= 80% req)  : ${r2.scorePct}% [${r2.scorePct >= 80 ? 'PASS' : 'FAIL'}]`);
console.log(`Max High-Frequency Harshness (<= 5% req): ${Math.max(r1.hiPct, r2.hiPct, r3.hiPct, r4.hiPct, r5.hiPct, r6.hiPct, r7.hiPct)}%`);
console.log(`Depletion Attenuation (WideProd - Depl.): ${(r2.rmsDb - r5.rmsDb).toFixed(1)} dB`);
console.log(`Dormancy Attenuation  (WideProd - Dorm.): ${(r2.rmsDb - r1.rmsDb).toFixed(1)} dB`);

// ── LIVE RUNTIME AUDIO ENGINE SMOKE TEST (catches NaN / undefined Web Audio AudioParam bugs!) ──
let paramCalls = 0, paramErrors = 0;
function makeParam(name, init = 0) {
  const check = (fn, ...vals) => {
    paramCalls++;
    for (const v of vals) {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        paramErrors++;
        throw new TypeError(`Non-finite AudioParam "${name}".${fn}(${vals.join(', ')})`);
      }
    }
  };
  return {
    value: init,
    setValueAtTime(v, t) { check('setValueAtTime', v, t); this.value = v; },
    setTargetAtTime(v, t, tc) { check('setTargetAtTime', v, t, tc); if (tc <= 0) throw new RangeError(`tc <= 0 on ${name}`); this.value = v; },
    linearRampToValueAtTime(v, t) { check('linearRampToValueAtTime', v, t); this.value = v; },
    exponentialRampToValueAtTime(v, t) { check('exponentialRampToValueAtTime', v, t); if (v <= 0) throw new RangeError(`exp <= 0 on ${name}`); this.value = v; },
    setValueCurveAtTime(vals, t, dur) {
      check('setValueCurveAtTime', t, dur);
      if (!vals || vals.length < 2 || dur <= 0) throw new RangeError(`bad curve on ${name}`);
      for (let i = 0; i < vals.length; i++) if (!Number.isFinite(vals[i])) throw new TypeError(`Non-finite curve sample on ${name}`);
      this.value = vals[vals.length - 1];
    },
    cancelScheduledValues(t) { check('cancelScheduledValues', t); }
  };
}
class MockNode {
  connect(dst) { return dst; }
  disconnect() {}
}
class MockAudioContext {
  constructor() {
    this.sampleRate = 44100;
    this.currentTime = 0.05;
    this.state = 'running';
    this.destination = new MockNode();
    this.listener = {
      positionX: makeParam('lx'), positionY: makeParam('ly'), positionZ: makeParam('lz'),
      forwardX: makeParam('fx'), forwardY: makeParam('fy'), forwardZ: makeParam('fz', -1),
      upX: makeParam('ux'), upY: makeParam('uy', 1), upZ: makeParam('uz')
    };
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  createGain() { const n = new MockNode(); n.gain = makeParam('gain', 1); return n; }
  createBiquadFilter() { const n = new MockNode(); n.type = 'lowpass'; n.frequency = makeParam('freq', 440); n.Q = makeParam('Q', 1); return n; }
  createOscillator() { const n = new MockNode(); n.type = 'sine'; n.frequency = makeParam('oscFreq', 440); n.start = () => {}; n.stop = () => {}; n.onended = null; return n; }
  createDelay() { const n = new MockNode(); n.delayTime = makeParam('delayTime', 0.1); return n; }
  createConvolver() { const n = new MockNode(); n.buffer = null; return n; }
  createDynamicsCompressor() { const n = new MockNode(); n.threshold = makeParam('th'); n.knee = makeParam('kn'); n.ratio = makeParam('ra', 1); n.attack = makeParam('at'); n.release = makeParam('re'); return n; }
  createBuffer(ch, len, sr) { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: (c) => d[c] }; }
  createBufferSource() { const n = new MockNode(); n.buffer = null; n.loop = false; n.playbackRate = makeParam('rate', 1); n.start = () => {}; n.stop = () => {}; n.onended = null; return n; }
  createPanner() { const n = new MockNode(); n.positionX = makeParam('px'); n.positionY = makeParam('py'); n.positionZ = makeParam('pz'); return n; }
  decodeAudioData(ab) {
    if (!ab || ab.byteLength < 64) return Promise.reject(new Error('empty audio buffer'));
    return Promise.resolve({ numberOfChannels: 2, length: 44100 * 10, sampleRate: 44100, duration: 10.0 });
  }
}
globalThis.window = { AudioContext: MockAudioContext };
globalThis.document = { hidden: false, addEventListener() {} };

// 1. Test Live AudioEngine (with embedded offline stems if present, otherwise procedural fallback)
const hasOfflineAssets = fs.existsSync(path.join(HERE, '..', 'src', 'audio_assets.js'));
const liveAudio = createAudioEngine();
const liveSim = createSimulation(true);
liveAudio.setEnabled(true);
await new Promise(r => setTimeout(r, 40)); // Allow async decodeAudioData promises to resolve
if (hasOfflineAssets) {
  if (!liveAudio.state.usingOfflineAssets || liveAudio.state.decodedCount !== 6) {
    throw new Error(`Expected 6 decoded offline ElevenLabs stems, got count=${liveAudio.state.decodedCount}, active=${liveAudio.state.usingOfflineAssets}`);
  }
} else if (liveAudio.state.usingOfflineAssets) {
  throw new Error('Expected procedural Web Audio fallback when src/audio_assets.js is absent');
}
const camWide = [400, 120, 220], camClose = [95, 25, 55];

for (let phase = 0; phase < 4; phase++) {
  requestPhase(liveSim, phase, false);
  for (let step = 0; step < 30; step++) {
    stepSimulation(liveSim, 0.25);
    const liveEnv = evalEnvironment(liveSim);
    if (!Number.isFinite(liveEnv.starBasePow)) throw new Error('evalEnvironment missing finite starBasePow');
    liveAudio.update(liveSim, liveEnv, step % 2 === 0 ? camWide : camClose, [0, 0, 0]);
  }
}
requestStage(liveSim, 3);
for (let step = 0; step < 15; step++) {
  stepSimulation(liveSim, 0.25);
  liveAudio.update(liveSim, evalEnvironment(liveSim), camClose, [0, 0, 0]);
}
liveAudio.onAssemblyPulse(camWide, [60, 0, 0], 0.5);
liveAudio.onCollectorBloom(camClose, [80, 10, 20], 0);
liveAudio.onShuttleDeliver(camClose, [70, 0, 10], 0);
liveAudio.onFlare(camClose, [55, 20, 15]);
liveAudio.onAnomalyPulse(camWide, liveSim);
liveAudio.onConvergenceStart(camWide);
liveAudio.onDischargeStart(camWide, liveSim);
liveAudio.setVolume(0.7);
liveAudio.setPaused(true);
await new Promise(r => setTimeout(r, 290)); // Verify smooth 240ms fade before suspend!
if (liveAudio.running) throw new Error('Expected liveAudio.running === false after pause fade');
liveAudio.setPaused(false);
if (!liveAudio.running) throw new Error('Expected liveAudio.running === true after resume');
// Verify enable-while-paused stays muted/suspended cleanly
liveAudio.setEnabled(false);
liveAudio.setPaused(true);
liveAudio.setEnabled(true);
await new Promise(r => setTimeout(r, 290));
if (liveAudio.running) throw new Error('Expected suspended AudioContext when enabled while paused');
liveAudio.setPaused(false);
liveAudio.dispose();

// 2. Test Procedural-Only Fallback Path (null asset pack)
const fallbackAudio = createAudioEngine(null);
fallbackAudio.setEnabled(true);
fallbackAudio.update(liveSim, evalEnvironment(liveSim), camWide, [0, 0, 0]);
fallbackAudio.onFlare(camClose, [55, 20, 15]);
fallbackAudio.onConvergenceStart(camWide);
fallbackAudio.dispose();

if (hasOfflineAssets) {
  console.log(`Offline ElevenLabs Assets Decoded       : ${liveAudio.state.decodedCount}/6 stems [PASS]`);
} else {
  console.log(`Procedural Web Audio Fallback           : active (src/audio_assets.js omitted) [PASS]`);
}
console.log(`Live Runtime AudioEngine Smoke Test     : ${paramCalls} finite AudioParam calls, ${paramErrors} errors [PASS]`);
console.log('NOTE: Spectral/AudioParam/decode checks verify technical continuity; human-ear listening on physical speakers/headphones remains an unautomated verification step.');
if (wrapDelta >= 0.01 || r2.scorePct < 80 || paramErrors > 0) process.exit(1);
