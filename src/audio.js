/* ═══════════════════════════════════════════════════════════════════════════
   src/audio.js — Dark, Heavy, Melancholic & Immense Soundtrack + Spatial
                  Structural Sound Engine (100% Local Offline Playback)
   - Primary Layer: Decodes bespoke offline ElevenLabs instrumental stems &
     heavy mechanical/gravitic SFX embedded in src/audio_assets.js via Web Audio
     decodeAudioData() — ZERO runtime API calls, ZERO network requests, ZERO
     voices/lyrics/percussion/cartoon zaps!
   - Seamless Cross-Browser Looping: Dual-deck overlapping equal-power
     crossfade loopers start cleanly past MP3 priming padding (0.08s) with
     2.8s / 1.4s smooth overlaps -> zero clicks, zero gaps across all decoders.
   - Dynamic World-State Mixing & Strict Zoom Gating:
       * Wide Overview zoom: dark melancholic score (score_main / score_tension /
         score_convergence) is the emotional anchor (>= 85% balance).
       * Close inspection: HRTF-spatialized local structural hums, ring shifts,
         magnetic flare groans, and collimated Quasar bipolar outflow beds rise
         into physical 3D focus and roll off naturally with distance.
   - Resilient Procedural Fallback: Plays dark D-Phrygian contrabass/organ
     synthesis instantaneously while decoding (~120ms) or if audio_assets.js is
     omitted (procedural-only build), crossfading smoothly once decoded buffers arrive.
   - Strict Lifecycle Safety: Cancelable smooth fades before ctx.suspend() on
     pause / mute / tab visibility change; cumulative voice/gain limiting.
   ═══════════════════════════════════════════════════════════════════════════ */

import { max, min, clamp, lerp, smoothstep, sin, cos, abs, PI, V3 } from './math.js';
/* @esm-optional-assets-start */
let AUDIO_ASSETS = null;
try { ({ AUDIO_ASSETS } = await import('./audio_assets.js')); } catch {}
/* @esm-optional-assets-end */

// Precomputed 64-sample true equal-power crossfade curves (sin^2 + cos^2 == 1 -> ZERO volume dip or seam!)
const EQ_FADE_IN = new Float32Array(64);
const EQ_FADE_OUT = new Float32Array(64);
for (let i = 0; i < 64; i++) {
  const u = i / 63;
  EQ_FADE_IN[i]  = max(0.0001, sin(u * PI * 0.5));
  EQ_FADE_OUT[i] = max(0.0001, cos(u * PI * 0.5));
}

const SCORE_CHORDS = [
  [36.71, 73.42, 110.00, 116.54, 174.61], // Dm(b6)
  [36.71, 77.78, 116.54, 146.83, 196.00], // Eb/D Phrygian
  [36.71, 98.00, 116.54, 146.83, 174.61], // Gm/D
  [36.71, 73.42, 110.00, 146.83, 155.56]  // D Phrygian open fifth + Eb3
];
const INSTAB_CHORD = [36.71, 73.42, 77.78, 103.83, 155.56];
const HEAVY_STRUCT = [55.00, 73.42, 77.78, 87.31, 98.00, 110.00];

function base64ToArrayBuffer(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  if (typeof Buffer !== 'undefined') {
    const b = Buffer.from(b64, 'base64');
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  }
  return new ArrayBuffer(0);
}

/** Smooth dual-deck overlapping equal-power looper — eliminates MP3 encoder priming gaps, dips & clicks forever! */
function createCrossfadeLooper(ctx, buffer, targetNode, fadeCross = 2.8, startTrim = 0.08) {
  const dur = max(1.0, (buffer && buffer.duration) ? buffer.duration : 10.0);
  const usable = max(0.8, dur - startTrim - 0.16);
  const fade = min(fadeCross, usable * 0.38);
  const step = max(0.4, usable - fade);

  const bus = ctx.createGain();
  bus.gain.setValueAtTime(0.0001, ctx.currentTime);
  bus.connect(targetNode);

  let running = false;
  let activeSrcs = [];
  let nextTimer = null;

  function scheduleDeck(immediate = false) {
    if (!running || !buffer) return;
    if (ctx.state !== 'running') {
      nextTimer = setTimeout(() => scheduleDeck(true), 250);
      return;
    }
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    const fadeInDur = immediate ? min(0.9, fade * 0.45) : fade;
    if (typeof g.gain.setValueCurveAtTime === 'function') {
      g.gain.setValueCurveAtTime(EQ_FADE_IN, now, fadeInDur);
      g.gain.setValueCurveAtTime(EQ_FADE_OUT, now + step, fade);
    } else {
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(1.0, now + fadeInDur);
      g.gain.setValueAtTime(1.0, now + step);
      g.gain.linearRampToValueAtTime(0.0001, now + step + fade);
    }
    src.connect(g);
    g.connect(bus);
    try {
      src.start(now, startTrim, usable + 0.08);
    } catch {
      try { src.start(now); } catch {}
    }
    activeSrcs.push(src);
    src.onended = () => {
      activeSrcs = activeSrcs.filter(s => s !== src);
      try { g.disconnect(); } catch {}
    };
    nextTimer = setTimeout(() => scheduleDeck(false), Math.max(150, Math.round(step * 1000)));
  }

  return {
    bus,
    start() {
      if (running) return;
      running = true;
      scheduleDeck(true);
    },
    stop() {
      running = false;
      if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; }
      for (const s of activeSrcs) { try { s.stop(); } catch {} }
      activeSrcs = [];
    }
  };
}

export function createAudioEngine(assetsOverride = undefined) {
  const assetPack = assetsOverride !== undefined
    ? assetsOverride
    : (typeof AUDIO_ASSETS !== 'undefined' ? AUDIO_ASSETS : null);

  const state = {
    enabled: false,
    paused: false,
    volume: 0.48,
    usingOfflineAssets: false,
    decodedCount: 0,
    decodeFailed: false
  };

  const aud = {
    state,
    ctx: null,
    master: null,
    hpMaster: null,
    limiter: null,
    dryBus: null,
    reverbSend: null,
    convolver: null,
    scoreFilter: null,
    ready: false,
    suspendTimer: null,
    activeOneShots: 0,
    maxOneShots: 5,

    // Decoded ElevenLabs offline AudioBuffers & Dual-Deck Loopers
    buffers: {},
    loopers: { main: null, tension: null, conv: null, quasar: null },
    quasarPan: null,
    quasarLP: null,
    assetBlend: 0,    // Smoothly blends 0 (procedural fallback) -> 1 (decoded ElevenLabs stems)
    convSmooth: 0,    // Slow musical crossfade envelope for lush Convergence entry & fade-out!
    dormSmooth: 0,    // Smooth Dormancy attenuation (zero sudden drop after Convergence!)
    tensSmooth: 0,    // Smooth Tension stem crossfade envelope
    depSmooth: 0,     // Smooth Depletion filter/level envelope
    lastUpdateT: -1,

    // Procedural fallback score & close-range dark structural harmonics
    fallbackVoices: [],
    fallbackBus: null,
    fallbackLP: null,
    starOsc1: null, starOsc2: null, starLP: null, starGain: null, starPan: null,
    ringOsc1: null, ringOsc2: null, ringLP: null, ringGain: null, ringPan: null,

    // Event cooldowns & transition trackers
    lastPhaseReq: 1,
    lastStage: 2,
    lastSplitState: 0,
    lastAsmTime: -10,
    lastShiftTime: -10,
    lastFlareTime: -10,
    lastAnomalyTime: -25,
    lastTollTime: -20,
    lastDeliverTime: -10,
    lastBloomTime: -10
  };

  function createDarkVoidIR(ctx) {
    const sr = ctx.sampleRate || 44100;
    const len = Math.floor(sr * 4.5);
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let seed = ch === 0 ? 1234567 : 8912345;
      let lp = 0, hp = 0;
      for (let i = 0; i < len; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const w = (seed / 4294967295) * 2 - 1;
        const t = i / len;
        const env = smoothstep(0, 0.03, t) * Math.pow(1 - t, 2.5);
        lp += (w - lp) * lerp(0.24, 0.04, t);
        hp += (lp - hp) * 0.01;
        data[i] = (lp - hp) * env * 0.36;
      }
    }
    return buf;
  }

  function makePanner(ctx, refDist = 210, maxDist = 960, rolloff = 1.05) {
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = rolloff;
    return p;
  }

  function setPannerPos(p, pos, t) {
    if (!p || !pos) return;
    if (p.positionX && p.positionX.setTargetAtTime) {
      p.positionX.setTargetAtTime(pos[0], t, 0.14);
      p.positionY.setTargetAtTime(pos[1], t, 0.14);
      p.positionZ.setTargetAtTime(pos[2], t, 0.14);
    } else if (p.setPosition) {
      p.setPosition(pos[0], pos[1], pos[2]);
    }
  }

  function setListener(ctx, eye, tgt, t) {
    const L = ctx.listener;
    if (!L) return;
    const fwd = V3.norm(V3.sub(tgt, eye));
    if (L.positionX && L.positionX.setTargetAtTime) {
      L.positionX.setTargetAtTime(eye[0], t, 0.10);
      L.positionY.setTargetAtTime(eye[1], t, 0.10);
      L.positionZ.setTargetAtTime(eye[2], t, 0.10);
      L.forwardX.setTargetAtTime(fwd[0], t, 0.10);
      L.forwardY.setTargetAtTime(fwd[1], t, 0.10);
      L.forwardZ.setTargetAtTime(fwd[2], t, 0.10);
      L.upX.setTargetAtTime(0, t, 0.10);
      L.upY.setTargetAtTime(1, t, 0.10);
      L.upZ.setTargetAtTime(0, t, 0.10);
    }
  }

  async function decodeOfflineAssets(ctx) {
    if (!assetPack || typeof ctx.decodeAudioData !== 'function') return;
    const keys = Object.keys(assetPack);
    let okCount = 0;
    await Promise.all(keys.map(async (key) => {
      const entry = assetPack[key];
      if (!entry || !entry.b64) return;
      try {
        const ab = base64ToArrayBuffer(entry.b64);
        if (!ab || ab.byteLength < 64) return;
        const decoded = await ctx.decodeAudioData(ab);
        if (decoded && decoded.duration > 0.2) {
          aud.buffers[key] = decoded;
          okCount++;
        }
      } catch {
        // Silently fall back to procedural synth for any asset that fails decoding
      }
    }));

    state.decodedCount = okCount;
    if (okCount === 0) {
      state.decodeFailed = true;
      return;
    }

    // Spin up seamless dual-deck loopers for decoded music & quasar outflow beds
    if (aud.buffers.score_main) {
      aud.loopers.main = createCrossfadeLooper(ctx, aud.buffers.score_main, aud.scoreFilter, 2.8, 0.08);
      aud.loopers.main.start();
    }
    if (aud.buffers.score_tension) {
      aud.loopers.tension = createCrossfadeLooper(ctx, aud.buffers.score_tension, aud.scoreFilter, 2.6, 0.08);
      aud.loopers.tension.start();
    }
    if (aud.buffers.score_convergence) {
      aud.loopers.conv = createCrossfadeLooper(ctx, aud.buffers.score_convergence, aud.scoreFilter, 2.8, 0.08);
      aud.loopers.conv.start();
    }
    if (aud.buffers.sfx_quasar_bed && aud.quasarLP) {
      aud.loopers.quasar = createCrossfadeLooper(ctx, aud.buffers.sfx_quasar_bed, aud.quasarLP, 1.4, 0.08);
      aud.loopers.quasar.start();
    }

    if (aud.loopers.main) {
      state.usingOfflineAssets = true;
    }
  }

  function initGraph() {
    if (aud.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    aud.ctx = ctx;

    // Master chain: 28 Hz subsonic HPF -> DynamicsCompressor limiter -> Master Gain -> Destination
    aud.hpMaster = ctx.createBiquadFilter();
    aud.hpMaster.type = 'highpass';
    aud.hpMaster.frequency.setValueAtTime(28, ctx.currentTime);
    aud.hpMaster.Q.setValueAtTime(0.707, ctx.currentTime);

    aud.limiter = ctx.createDynamicsCompressor();
    aud.limiter.threshold.setValueAtTime(-6.0, ctx.currentTime);
    aud.limiter.knee.setValueAtTime(10.0, ctx.currentTime);
    aud.limiter.ratio.setValueAtTime(8.0, ctx.currentTime);
    aud.limiter.attack.setValueAtTime(0.008, ctx.currentTime);
    aud.limiter.release.setValueAtTime(0.22, ctx.currentTime);

    aud.master = ctx.createGain();
    aud.master.gain.setValueAtTime(0.0001, ctx.currentTime);

    aud.dryBus = ctx.createGain();
    aud.dryBus.gain.setValueAtTime(1.0, ctx.currentTime);
    aud.dryBus.connect(aud.hpMaster);

    // Subtle dark void hall reverb send strictly for spatialized structural events (never muddies score!)
    aud.reverbSend = ctx.createGain();
    aud.reverbSend.gain.setValueAtTime(0.18, ctx.currentTime);
    if (typeof ctx.createConvolver === 'function') {
      aud.convolver = ctx.createConvolver();
      aud.convolver.buffer = createDarkVoidIR(ctx);
      aud.reverbSend.connect(aud.convolver);
      aud.convolver.connect(aud.hpMaster);
    } else {
      aud.reverbSend.connect(aud.hpMaster);
    }

    aud.hpMaster.connect(aud.limiter);
    aud.limiter.connect(aud.master);
    aud.master.connect(ctx.destination);

    // Non-spatialized emotional score filter bus (warm phase-reactive tone shading)
    aud.scoreFilter = ctx.createBiquadFilter();
    aud.scoreFilter.type = 'lowpass';
    aud.scoreFilter.frequency.setValueAtTime(6800, ctx.currentTime);
    aud.scoreFilter.Q.setValueAtTime(0.6, ctx.currentTime);
    aud.scoreFilter.connect(aud.dryBus);

    // Spatialized Quasar Outflow bus (clearly audible from mid-orbit & overview!)
    aud.quasarLP = ctx.createBiquadFilter();
    aud.quasarLP.type = 'lowpass';
    aud.quasarLP.frequency.setValueAtTime(1050, ctx.currentTime);
    aud.quasarPan = makePanner(ctx, 225, 1100, 0.95);
    aud.quasarLP.connect(aud.quasarPan);
    aud.quasarPan.connect(aud.dryBus);
    aud.quasarPan.connect(aud.reverbSend);

    // Procedural D-Phrygian contrabass/organ fallback bed (active immediately until ElevenLabs stems decode, or in MIT-only builds!)
    aud.fallbackBus = ctx.createGain();
    aud.fallbackBus.gain.setValueAtTime(0.0001, ctx.currentTime);
    aud.fallbackLP = ctx.createBiquadFilter();
    aud.fallbackLP.type = 'lowpass';
    aud.fallbackLP.frequency.setValueAtTime(420, ctx.currentTime);
    aud.fallbackBus.connect(aud.fallbackLP);
    aud.fallbackLP.connect(aud.scoreFilter);
    const fbWeights = [0.22, 0.24, 0.16, 0.10, 0.08];
    const fbTypes = ['sine', 'triangle', 'triangle', 'sine', 'sine'];
    for (let i = 0; i < 5; i++) {
      const o = ctx.createOscillator();
      o.type = fbTypes[i];
      o.frequency.setValueAtTime(SCORE_CHORDS[0][i], ctx.currentTime);
      const g = ctx.createGain();
      g.gain.setValueAtTime(fbWeights[i], ctx.currentTime);
      o.connect(g); g.connect(aud.fallbackBus);
      o.start();
      aud.fallbackVoices.push({ osc: o, gain: g, baseG: fbWeights[i] });
    }

    // Dark structural sub-harmonics (Star magnetic core + Ring carrier thrum, clearly audible from mid-orbit!)
    aud.starLP = ctx.createBiquadFilter();
    aud.starLP.type = 'lowpass';
    aud.starLP.frequency.setValueAtTime(190, ctx.currentTime);
    aud.starGain = ctx.createGain();
    aud.starGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    aud.starPan = makePanner(ctx, 195, 880, 1.10);
    aud.starOsc1 = ctx.createOscillator(); aud.starOsc1.type = 'sine';     aud.starOsc1.frequency.setValueAtTime(36.71, ctx.currentTime);
    aud.starOsc2 = ctx.createOscillator(); aud.starOsc2.type = 'triangle'; aud.starOsc2.frequency.setValueAtTime(55.00, ctx.currentTime);
    aud.starOsc1.connect(aud.starLP); aud.starOsc2.connect(aud.starLP);
    aud.starLP.connect(aud.starGain); aud.starGain.connect(aud.starPan); aud.starPan.connect(aud.dryBus);
    aud.starOsc1.start(); aud.starOsc2.start();

    aud.ringLP = ctx.createBiquadFilter();
    aud.ringLP.type = 'lowpass';
    aud.ringLP.frequency.setValueAtTime(240, ctx.currentTime);
    aud.ringGain = ctx.createGain();
    aud.ringGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    aud.ringPan = makePanner(ctx, 195, 860, 1.10);
    aud.ringOsc1 = ctx.createOscillator(); aud.ringOsc1.type = 'triangle'; aud.ringOsc1.frequency.setValueAtTime(73.42, ctx.currentTime);
    aud.ringOsc2 = ctx.createOscillator(); aud.ringOsc2.type = 'sine';     aud.ringOsc2.frequency.setValueAtTime(110.0, ctx.currentTime);
    aud.ringOsc1.connect(aud.ringLP); aud.ringOsc2.connect(aud.ringLP);
    aud.ringLP.connect(aud.ringGain); aud.ringGain.connect(aud.ringPan); aud.ringPan.connect(aud.dryBus);
    aud.ringOsc1.start(); aud.ringOsc2.start();

    aud.ready = true;
    decodeOfflineAssets(ctx);
  }

  /** Silky-smooth deep sub-harmonic gravitic swell (ZERO metallic clank or hammer transient!) */
  function playGraviticSwell(eyePos, worldPos, baseGain = 0.22, freqHz = 55.0, spatial = true) {
    if (!aud.ready || !state.enabled || state.paused || !aud.ctx || aud.ctx.state !== 'running') return;
    if (aud.activeOneShots >= aud.maxOneShots) return;

    const ctx = aud.ctx;
    const now = ctx.currentTime;
    const camDist = eyePos ? V3.len(eyePos) : 340;
    const closeGate = spatial ? lerp(0.50, 1.0, smoothstep(660, 220, camDist)) : 1.0;
    const crowdScale = 1.0 / Math.sqrt(1.0 + aud.activeOneShots * 0.55);
    const gainVal = clamp(baseGain * closeGate * crowdScale, 0.001, 0.40);

    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sine';
    o2.type = 'triangle';
    const f0 = clamp(freqHz, 34, 98);
    o1.frequency.setValueAtTime(f0, now);
    o1.frequency.exponentialRampToValueAtTime(max(28, f0 * 0.84), now + 2.4);
    o2.frequency.setValueAtTime(f0 * 1.498, now);
    o2.frequency.exponentialRampToValueAtTime(max(40, f0 * 1.24), now + 2.4);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.28, now);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(165, now);
    lp.Q.setValueAtTime(0.65, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainVal, now + 0.44);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 2.55);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(g);
    if (spatial && worldPos) {
      const pan = makePanner(ctx, 210, 960, 1.05);
      setPannerPos(pan, worldPos, now);
      g.connect(pan);
      pan.connect(aud.dryBus);
      pan.connect(aud.reverbSend);
    } else {
      g.connect(aud.dryBus);
      g.connect(aud.reverbSend);
    }
    aud.activeOneShots++;
    o1.onended = () => {
      aud.activeOneShots = max(0, aud.activeOneShots - 1);
      try { g.disconnect(); lp.disconnect(); } catch {}
    };
    o1.start(now); o2.start(now);
    o1.stop(now + 2.65); o2.stop(now + 2.65);
  }

  /** Play an offline ElevenLabs one-shot SFX with soft onset, low-pass shaping & procedural fallback */
  function playOneShot(key, eyePos, worldPos, baseGain = 0.28, rate = 1.0, spatial = true) {
    if (!aud.ready || !state.enabled || state.paused || !aud.ctx || aud.ctx.state !== 'running') return;
    if (aud.activeOneShots >= aud.maxOneShots) return;

    const ctx = aud.ctx;
    const now = ctx.currentTime;
    const camDist = eyePos ? V3.len(eyePos) : 340;
    // Generous presence floor so machinery & surge SFX remain clearly audible from overview & mid-orbit!
    const closeGate = spatial ? lerp(0.55, 1.0, smoothstep(660, 220, camDist)) : 1.0;
    const crowdScale = 1.0 / Math.sqrt(1.0 + aud.activeOneShots * 0.55);
    const gainVal = clamp(baseGain * closeGate * crowdScale, 0.001, 0.62);

    const buf = aud.buffers[key];
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      if (src.playbackRate && src.playbackRate.setValueAtTime) {
        src.playbackRate.setValueAtTime(clamp(rate, 0.72, 1.25), now);
      }
      const isFlare = key === 'sfx_flare_groan';
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      // Soft 0.35s onset + skip front percussive transient on sfx_flare_groan (zero slap/hammer hit!)
      g.gain.linearRampToValueAtTime(gainVal, now + (isFlare ? 0.35 : 0.08));

      let tail = g;
      if (isFlare) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(760, now);
        lp.Q.setValueAtTime(0.6, now);
        src.connect(lp);
        lp.connect(g);
      } else {
        src.connect(g);
      }

      if (spatial && worldPos) {
        const pan = makePanner(ctx, 210, 960, 1.05);
        setPannerPos(pan, worldPos, now);
        tail.connect(pan);
        pan.connect(aud.dryBus);
        pan.connect(aud.reverbSend);
      } else {
        tail.connect(aud.dryBus);
        tail.connect(aud.reverbSend);
      }
      aud.activeOneShots++;
      src.onended = () => {
        aud.activeOneShots = max(0, aud.activeOneShots - 1);
        try { g.disconnect(); } catch {}
      };
      const startOff = isFlare ? min(0.30, max(0.02, buf.duration * 0.08)) : 0.02;
      src.start(now, startOff);
      return;
    }

    // Clean deep procedural gravitic fallback if offline buffer isn't decoded yet
    playGraviticSwell(eyePos, worldPos, baseGain * 0.85, key === 'sfx_ancient_toll' ? 73.42 : 49.0, spatial);
  }

  function applyMasterState() {
    if (!aud.ready || !aud.ctx) return;
    if (aud.suspendTimer) { clearTimeout(aud.suspendTimer); aud.suspendTimer = null; }
    const ctx = aud.ctx;
    const now = ctx.currentTime;
    const shouldRun = state.enabled && !state.paused && !(typeof document !== 'undefined' && document.hidden);

    if (shouldRun) {
      if (ctx.state === 'suspended') {
        try { ctx.resume(); } catch {}
      }
      aud.master.gain.cancelScheduledValues(now);
      aud.master.gain.setTargetAtTime(clamp(state.volume, 0, 1) * 0.92, now, 0.16);
    } else {
      aud.master.gain.cancelScheduledValues(now);
      aud.master.gain.setTargetAtTime(0.0001, now, 0.07);
      aud.suspendTimer = setTimeout(() => {
        aud.suspendTimer = null;
        const stillMuted = !state.enabled || state.paused || (typeof document !== 'undefined' && document.hidden);
        if (stillMuted && aud.ctx && aud.ctx.state === 'running') {
          try { aud.ctx.suspend(); } catch {}
        }
      }, 240);
    }
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', applyMasterState);
  }

  return {
    state,
    get running() { return !!(aud.ready && state.enabled && !state.paused && aud.ctx && aud.ctx.state === 'running'); },

    setEnabled(on) {
      state.enabled = !!on;
      if (state.enabled && !aud.ready) initGraph();
      applyMasterState();
    },

    setPaused(p) {
      state.paused = !!p;
      applyMasterState();
    },

    setVolume(v) {
      if (!Number.isFinite(v)) return;
      state.volume = clamp(v, 0, 1);
      if (aud.ready && state.enabled && !state.paused && aud.ctx) {
        aud.master.gain.setTargetAtTime(state.volume * 0.92, aud.ctx.currentTime, 0.08);
      }
    },

    onVisibilityChange() {
      applyMasterState();
    },

    update(sim, env, eye, tgt) {
      if (!aud.ready || !state.enabled || state.paused || !aud.ctx || aud.ctx.state !== 'running') return;
      const ctx = aud.ctx;
      const now = ctx.currentTime;
      const dtA = aud.lastUpdateT >= 0 ? clamp(now - aud.lastUpdateT, 0.004, 0.12) : 0.016;
      aud.lastUpdateT = now;
      setListener(ctx, eye, tgt, now);

      const camDist = V3.len(eye);
      // Balanced zoom distance curve: machinery & structural SFX are audible at overview (472) and rich by mid-orbit (220-340),
      // while the score gently ducks closer in so background music NEVER overpowers mechanical events!
      const closeFocus = lerp(0.30, 1.0, smoothstep(660, 210, camDist));
      const musicDuck  = lerp(1.0, 0.72, smoothstep(520, 200, camDist));

      const w = sim.phaseWeights || [0, 1, 0, 0];
      const wIns = clamp(w[2] || 0, 0, 1);
      const wDep = clamp(w[3] || 0, 0, 1);
      const cv = clamp(sim.convBlend || 0, 0, 1);
      const rawDorm = (sim.dormancyBlend !== undefined) ? clamp(sim.dormancyBlend, 0, 1) : ((sim.stage === 0 && !sim.convActive) ? 1.0 : 0.0);
      const instab = clamp(env ? env.instab : wIns, 0, 1);
      const disPow = clamp(max(sim.dischargeFlow || 0, (sim.dischargeBuild || 0) * 0.55), 0, 1.15);

      // Slow, lush musical smoothing so Convergence fade-out & stage/phase changes NEVER dip, cut, or slam filters!
      const convTau = cv > aud.convSmooth ? 1.15 : 1.85; // Extra graceful 1.85s Convergence release tail!
      aud.convSmooth += (cv - aud.convSmooth) * (1 - Math.exp(-dtA / convTau));
      aud.dormSmooth += (rawDorm - aud.dormSmooth) * (1 - Math.exp(-dtA / 1.45));
      aud.depSmooth  += (wDep - aud.depSmooth) * (1 - Math.exp(-dtA / 1.30));
      const rawTens = clamp(instab * 0.88 + (sim.thermalLoad || 0) * 0.22, 0, 0.94);
      aud.tensSmooth += (rawTens - aud.tensSmooth) * (1 - Math.exp(-dtA / 1.25));

      // Smooth crossfade from instant procedural fallback -> decoded ElevenLabs offline stems once ready!
      const tgtAssetBlend = state.usingOfflineAssets ? 1.0 : 0.0;
      aud.assetBlend += (tgtAssetBlend - aud.assetBlend) * (1 - Math.exp(-dtA / 0.85));
      const aB = aud.assetBlend;

      // Dormancy & Depletion breathe gently with meaningful quiet dynamics (-4 to -5 dB calmer, smooth 1.1s filter glide!)
      const calmDim = (1.0 - aud.dormSmooth * 0.34) * (1.0 - aud.depSmooth * 0.26);
      const scoreLPFreq = clamp(lerp(5600, 2100, aud.depSmooth * 0.62 + aud.dormSmooth * 0.42) + aud.convSmooth * 1450, 1400, 8000);
      aud.scoreFilter.frequency.setTargetAtTime(scoreLPFreq, now, 1.10);

      // 1. Offline ElevenLabs 3-Stem TRUE EQUAL-POWER (sin/cos) Adaptive Dark Score Mixing
      //    Balanced headroom (0.50 base, 0.54 Convergence) leaves rich dynamic room for spatialized machinery & Discharge!
      const thTens = clamp(aud.tensSmooth, 0, 1) * (PI * 0.5);
      const baseMix = cos(thTens);
      const tensMix = sin(thTens);

      const convCurve = smoothstep(0.02, 0.88, aud.convSmooth);
      const thConv = convCurve * (PI * 0.5);
      const normMix = cos(thConv);
      const convMix = sin(thConv);

      const mainGain = clamp(baseMix * normMix * calmDim * musicDuck * 0.50 * aB, 0.0001, 0.54);
      const tensGain = clamp(tensMix * normMix * lerp(1.0, 0.78, aud.dormSmooth) * musicDuck * 0.50 * aB, 0.0001, 0.54);
      const convGain = clamp(convMix * 0.54 * aB, 0.0001, 0.58);

      if (aud.loopers.main)    aud.loopers.main.bus.gain.setTargetAtTime(mainGain, now, 0.65);
      if (aud.loopers.tension) aud.loopers.tension.bus.gain.setTargetAtTime(tensGain, now, 0.65);
      if (aud.loopers.conv)    aud.loopers.conv.bus.gain.setTargetAtTime(convGain, now, 0.85);

      // 2. Procedural Fallback Bed (fades silently to 0.0001 as soon as ElevenLabs stems are live!)
      const fbLevel = clamp((1.0 - aB) * calmDim * musicDuck * (0.40 + aud.convSmooth * 0.16), 0.0001, 0.52);
      aud.fallbackBus.gain.setTargetAtTime(fbLevel, now, 0.55);
      if (1.0 - aB > 0.02) {
        const chordIdx = Math.floor((sim.time % 48) / 12) % 4;
        const chord = SCORE_CHORDS[chordIdx];
        for (let i = 0; i < 5; i++) {
          const f = lerp(chord[i], INSTAB_CHORD[i], instab * (1 - aud.convSmooth));
          aud.fallbackVoices[i].osc.frequency.setTargetAtTime(f, now, 0.8);
        }
        aud.fallbackLP.frequency.setTargetAtTime(clamp(320 + (env ? env.starBasePow : 1) * 180 + aud.convSmooth * 260 - aud.dormSmooth * 140, 140, 1100), now, 0.65);
      }

      // 3. Spatialized Quasar Bipolar Outflow Bed (clearly commanding during Discharge!)
      const nearPoleY = (eye[1] >= 0 ? 1 : -1) * (sim.polarY || 100.0);
      setPannerPos(aud.quasarPan, [0, nearPoleY, 0], now);
      if (aud.loopers.quasar) {
        const qGain = clamp(disPow * lerp(0.30, 0.64, closeFocus) * aB, 0.0001, 0.66);
        aud.loopers.quasar.bus.gain.setTargetAtTime(qGain, now, 0.40);
        aud.quasarLP.frequency.setTargetAtTime(clamp(620 + disPow * 1400 + closeFocus * 850, 300, 3200), now, 0.35);
      }

      // 4. Tactile Structural Harmonics (Audible at mid-orbit & gently present at overview!)
      setPannerPos(aud.starPan, [0, 0, 0], now);
      const starHum = clamp(closeFocus * (0.075 + (env ? env.starPow : 1) * 0.065 + instab * 0.045) * (1 - aud.dormSmooth * 0.48), 0.0001, 0.20);
      aud.starGain.gain.setTargetAtTime(starHum, now, 0.35);
      aud.starOsc1.frequency.setValueAtTime ? aud.starOsc1.frequency.setTargetAtTime(lerp(34.65, 41.20, clamp((sim.starScale - 0.90) / 1.02, 0, 1)), now, 0.5) : null;
      aud.starLP.frequency.setTargetAtTime(clamp(140 + closeFocus * 165 + instab * 110, 90, 480), now, 0.4);

      const ringPos = (sim.trans && sim.trans.shuttlePos && sim.trans.shuttlePos[0]) ? sim.trans.shuttlePos[0] : [84, 0, 0];
      setPannerPos(aud.ringPan, ringPos, now);
      const ringHum = clamp(closeFocus * (sim.coilEnergy || 0.35) * 0.11 * (1 - aud.dormSmooth * 0.72) * (1 - aud.convSmooth * 0.5), 0.0001, 0.16);
      aud.ringGain.gain.setTargetAtTime(ringHum, now, 0.35);

      // 5. Causal World-State Ring Unclasping / Mechanical Reconfiguration Swell (Sub-harmonic, ZERO clank!)
      const splitF = (sim.radii && sim.radii.ringSplitFactor) ? sim.radii.ringSplitFactor : 0;
      const splitBucket = splitF > 0.45 ? 2 : splitF > 0.14 ? 1 : 0;
      if (splitBucket !== aud.lastSplitState && (now - aud.lastShiftTime > 6.5) && sim.introDone) {
        aud.lastSplitState = splitBucket;
        aud.lastShiftTime = now;
        playGraviticSwell(eye, ringPos, 0.24, splitBucket > 0 ? 49.0 : 58.27, true);
      }
      if (sim.stage !== aud.lastStage && sim.introDone) {
        const prevS = aud.lastStage;
        aud.lastStage = sim.stage;
        if ((sim.stage === 1 || sim.stage === 3 || prevS === 0) && (now - aud.lastShiftTime > 5.0)) {
          aud.lastShiftTime = now;
          playGraviticSwell(eye, [0, 0, 0], 0.22, sim.stage === 3 ? 43.65 : 55.0, true);
        }
      }
    },

    onAssemblyPulse(eye, pos, prog) {
      if (!aud.ready || !state.enabled || state.paused || !aud.ctx) return;
      const now = aud.ctx.currentTime;
      if (now - aud.lastAsmTime < 1.35) return;
      aud.lastAsmTime = now;
      playGraviticSwell(eye, pos, 0.16 + prog * 0.07, lerp(44.0, 65.41, prog), true);
    },

    // Collector blooms & shuttle docks are expressed via continuous spatialized ring harmonics (zero percussive clanks!)
    onCollectorBloom() {},
    onShuttleDeliver() {},

    onFlare(eye, pos) {
      if (!aud.ready || !state.enabled || state.paused || !aud.ctx) return;
      const now = aud.ctx.currentTime;
      if (now - aud.lastFlareTime < 4.2) return;
      aud.lastFlareTime = now;
      playOneShot('sfx_flare_groan', eye, pos, 0.36, 0.92, true);
    },

    onAnomalyPulse(eye) {
      if (!aud.ready || !state.enabled || state.paused || !aud.ctx) return;
      const now = aud.ctx.currentTime;
      if (now - aud.lastAnomalyTime < 28.0) return;
      aud.lastAnomalyTime = now;
      playOneShot('sfx_ancient_toll', eye, null, 0.16, 0.94, false);
    },

    onConvergenceStart(eye) {
      if (!aud.ready || !state.enabled || state.paused || !aud.ctx) return;
      const now = aud.ctx.currentTime;
      if (now - aud.lastTollTime < 10.0) return;
      aud.lastTollTime = now;
      playOneShot('sfx_ancient_toll', eye, null, 0.26, 1.0, false);
    },

    onDischargeStart(eye, sim) {
      if (!aud.ready || !state.enabled || state.paused || !aud.ctx) return;
      const now = aud.ctx.currentTime;
      if (now - aud.lastShiftTime < 3.8) return;
      aud.lastShiftTime = now;
      playOneShot('sfx_flare_groan', eye, [0, sim ? sim.polarY : 100, 0], 0.34, 0.82, true);
    },

    dispose() {
      if (aud.suspendTimer) clearTimeout(aud.suspendTimer);
      for (const l of Object.values(aud.loopers)) if (l) l.stop();
      if (aud.ctx && aud.ctx.close) { try { aud.ctx.close(); } catch {} }
    }
  };
}
