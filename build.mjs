/* ═══════════════════════════════════════════════════════════════════════════
   build.mjs — 100% Reproducible Zero-Dependency Single-File Standalone Bundler
   Compiles src/style.css + modular src/*.js into self-contained index.html
   Requires Node.js 18+ (zero external npm packages, zero runtime network calls).
   ═══════════════════════════════════════════════════════════════════════════ */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
const MODULES = [
  'math.js',
  'specs.js',
  'palette.js',
  'geometry.js',
  'occlusion.js',
  'sim.js',
  'shaders.js',
  'audio_assets.js',
  'audio.js',
  'main.js'
];

export function stripEsmSyntax(code) {
  return code
    .replace(/\/\*\s*@esm-optional-assets-start\s*\*\/[\s\S]*?\/\*\s*@esm-optional-assets-end\s*\*\//g, '')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"]\.\/[^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, '')
    .replace(/^export\s+(const|let|var|function|async\s+function|class)\b/gm, '$1');
}

export function minifyCss(css) {
  let out = '';
  let i = 0;
  const n = css.length;
  let inStr = '';
  while (i < n) {
    const ch = css[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < n) { out += css[++i]; }
      else if (ch === inStr) inStr = '';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; out += ch; i++; continue; }
    if (ch === '/' && css[i + 1] === '*') {
      i += 2;
      while (i < n && !(css[i] === '*' && css[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (/\s/.test(ch)) {
      while (i < n && /\s/.test(css[i])) i++;
      out += ' ';
      continue;
    }
    out += ch;
    i++;
  }
  return out
    .replace(/\s*([{}:;,>~])\s*/g, (m, p1, off, str) => {
      // Preserve descendant selector spaces before ":" (e.g. "body :focus-visible")
      if (p1 === ':' && /\s/.test(m[0]) && off > 0 && /[A-Za-z0-9_.*)\]]/.test(str[off - 1])) {
        return ' :';
      }
      return p1;
    })
    .replace(/;}/g, '}')
    .trim();
}

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
  'new', 'else', 'do', 'yield', 'await'
]);
const SAFE_JOIN_AFTER = new Set(['{', ',', ';', '(', '[', '=', ':', '?']);

export function minifyJs(code) {
  const n = code.length;
  const out = [];
  let i = 0;
  let lastTok = '';   // 'word' | 'num' | 'close' | 'punct' | 'inc'
  let lastWord = '';
  let lastChar = '';
  const tplBraceStack = []; // tracks nested { } inside ${ ... }

  const isIdStart = c => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$';
  const isIdPart  = c => isIdStart(c) || (c >= '0' && c <= '9');

  const emit = (s, tok, word = '') => {
    out.push(s);
    lastTok = tok;
    lastWord = word;
    lastChar = s[s.length - 1];
  };

  while (i < n) {
    const ch = code[i];

    // Template literal continuation after closing '}' of ${...}
    if (ch === '}' && tplBraceStack.length > 0 && tplBraceStack[tplBraceStack.length - 1] === 0) {
      tplBraceStack.pop();
      let chunk = '}';
      i++;
      while (i < n) {
        const c = code[i];
        chunk += c;
        if (c === '\\' && i + 1 < n) { chunk += code[++i]; i++; continue; }
        if (c === '$' && code[i + 1] === '{') { chunk += code[++i]; tplBraceStack.push(0); i++; break; }
        if (c === '`') { i++; break; }
        i++;
      }
      emit(chunk, chunk.endsWith('`') ? 'close' : 'punct');
      continue;
    }

    // Strings
    if (ch === "'" || ch === '"') {
      const q = ch;
      let s = q;
      i++;
      while (i < n) {
        const c = code[i];
        s += c;
        if (c === '\\' && i + 1 < n) { s += code[++i]; i++; continue; }
        if (c === q) { i++; break; }
        i++;
      }
      emit(s, 'close');
      continue;
    }

    // Template literal start
    if (ch === '`') {
      let s = '`';
      i++;
      while (i < n) {
        const c = code[i];
        s += c;
        if (c === '\\' && i + 1 < n) { s += code[++i]; i++; continue; }
        if (c === '$' && code[i + 1] === '{') { s += code[++i]; tplBraceStack.push(0); i++; break; }
        if (c === '`') { i++; break; }
        i++;
      }
      emit(s, s.endsWith('`') ? 'close' : 'punct');
      continue;
    }

    // Whitespace & comments coalesced in one pass
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' ||
        (ch === '/' && (code[i + 1] === '/' || code[i + 1] === '*'))) {
      let sawNL = false;
      while (i < n) {
        const c = code[i];
        if (c === '\n') { sawNL = true; i++; }
        else if (c === ' ' || c === '\t' || c === '\r') { i++; }
        else if (c === '/' && code[i + 1] === '/') {
          i += 2;
          while (i < n && code[i] !== '\n') i++;
        } else if (c === '/' && code[i + 1] === '*') {
          i += 2;
          while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
            if (code[i] === '\n') sawNL = true;
            i++;
          }
          i += 2;
        } else break;
      }
      if (i >= n || !lastChar) continue;
      const next = code[i];
      if (sawNL) {
        const prevSafe = SAFE_JOIN_AFTER.has(lastChar) || (lastTok === 'punct' && (lastWord === '&&' || lastWord === '||' || lastWord === '=>'));
        if (!prevSafe && next !== '}' && next !== ')' && next !== ']' && next !== ',' && next !== ';') {
          out.push('\n');
          lastChar = '\n';
          continue;
        }
      }
      if ((isIdPart(lastChar) && isIdPart(next)) ||
          (lastChar === '+' && next === '+') ||
          (lastChar === '-' && next === '-') ||
          (lastChar === '/' && (next === '/' || next === '*')) ||
          (lastChar === '<' && next === '!')) {
        out.push(' ');
        lastChar = ' ';
      }
      continue;
    }

    // Regex literal vs division operator
    if (ch === '/') {
      const canBeRegex = lastTok === '' || lastTok === 'punct' ||
        (lastTok === 'word' && REGEX_PREV_KEYWORDS.has(lastWord));
      if (canBeRegex) {
        let s = '/';
        i++;
        let inClass = false;
        while (i < n) {
          const c = code[i];
          s += c;
          if (c === '\\' && i + 1 < n) { s += code[++i]; i++; continue; }
          if (c === '[') inClass = true;
          else if (c === ']') inClass = false;
          else if (c === '/' && !inClass) { i++; break; }
          i++;
        }
        while (i < n && ((code[i] >= 'a' && code[i] <= 'z') || (code[i] >= 'A' && code[i] <= 'Z'))) {
          s += code[i++];
        }
        emit(s, 'close');
        continue;
      }
    }

    // Identifiers & keywords
    if (isIdStart(ch)) {
      let j = i + 1;
      while (j < n && isIdPart(code[j])) j++;
      const w = code.slice(i, j);
      i = j;
      emit(w, 'word', w);
      continue;
    }

    // Numbers
    if ((ch >= '0' && ch <= '9') || (ch === '.' && code[i + 1] >= '0' && code[i + 1] <= '9')) {
      let j = i;
      if (code[j] === '0' && (code[j + 1] === 'x' || code[j + 1] === 'X' || code[j + 1] === 'b' || code[j + 1] === 'o')) {
        j += 2;
        while (j < n && /[0-9a-fA-F_]/.test(code[j])) j++;
      } else {
        while (j < n && /[0-9._]/.test(code[j])) j++;
        if (code[j] === 'e' || code[j] === 'E') {
          j++;
          if (code[j] === '+' || code[j] === '-') j++;
          while (j < n && /[0-9_]/.test(code[j])) j++;
        }
      }
      if (code[j] === 'n') j++;
      emit(code.slice(i, j), 'num');
      i = j;
      continue;
    }

    // Track brace nesting inside ${...}
    if (ch === '{' && tplBraceStack.length > 0) tplBraceStack[tplBraceStack.length - 1]++;
    else if (ch === '}' && tplBraceStack.length > 0) tplBraceStack[tplBraceStack.length - 1]--;

    // Multi-char operators relevant to regex/ASI checks
    const two = code.slice(i, i + 2);
    if (two === '++' || two === '--') { emit(two, 'inc', two); i += 2; continue; }
    if (two === '&&' || two === '||' || two === '=>') { emit(two, 'punct', two); i += 2; continue; }

    if (ch === ')' || ch === ']' || ch === '}') emit(ch, 'close');
    else emit(ch, 'punct', ch);
    i++;
  }
  return out.join('').trim();
}

export function buildHtmlTemplate(css, scriptTagBody) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>The Forge of the Fallen Star</title>
<style>
${css}
</style>
</head>
<body>
<canvas id="viewport" tabindex="0" aria-label="Interactive WebGL 2 voxel artwork: The Forge of the Fallen Star. Drag or use arrow keys to orbit, scroll or plus and minus to zoom, click any structure or press bracket keys to inspect."></canvas>

<div id="topBar" class="hud">
  <header id="masthead">
    <h1>The Forge of the Fallen Star</h1>
    <div id="statusRow" aria-live="polite" aria-atomic="true">
      <span class="status-lead"><span id="stateDot"></span><span id="stateText">Zenith · Production</span></span>
      <span id="statusReserve">Reserve 64%</span>
    </div>
    <div id="stateNote" aria-live="polite" aria-atomic="true"></div>
    <div id="convApproach" aria-live="polite" aria-atomic="true">
      <div class="ca-head"><span id="caLabel">Alignment building</span><span id="caPct">0%</span></div>
      <div class="ca-track"><div id="caFill"></div></div>
    </div>
  </header>

  <div id="topRight">
    <div id="topTools" role="toolbar" aria-label="Observatory controls">
      <button id="btnResonance" class="t-btn compact-ico" type="button" aria-pressed="false" title="Energy Flow (R)">
        <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="3.5" cy="8" r="1.5" fill="currentColor"/><circle cx="12.5" cy="4" r="1.5" fill="currentColor"/><circle cx="12.5" cy="12" r="1.5" fill="currentColor"/><path d="M5 7.4L11 4.6M5 8.6L11 11.4" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>
        <span class="lbl">Energy Flow</span>
      </button>
      <button id="btnSound" class="t-btn compact-ico" type="button" aria-pressed="false" title="Toggle Sound">
        <svg id="icoSoundOff" class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2 6H4.8L8.2 3.2V12.8L4.8 10H2Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><path d="M10.6 6L14 10M14 6L10.6 10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
        <svg id="icoSoundOn" class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false" style="display:none"><path d="M2 6H4.8L8.2 3.2V12.8L4.8 10H2Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><path d="M10.6 5.6C11.7 6.6 11.7 9.4 10.6 10.4M12.6 3.8C14.3 5.5 14.3 10.5 12.6 12.2" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>
        <span class="lbl" id="btnSoundLabel">Sound</span>
      </button>
      <button id="btnPause" class="t-btn compact-ico" type="button" aria-pressed="false" title="Pause or resume simulation (Space)">
        <svg id="icoPause" class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="3.2" y="2.6" width="3.2" height="10.8" rx="0.9" fill="currentColor"/><rect x="9.6" y="2.6" width="3.2" height="10.8" rx="0.9" fill="currentColor"/></svg>
        <svg id="icoPlay" class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false" style="display:none"><path d="M4.6 2.8L13.2 8L4.6 13.2Z" fill="currentColor"/></svg>
        <span class="lbl" id="btnPauseLabel">Pause</span>
      </button>

      <span class="t-div" aria-hidden="true"></span>

      <button id="btnOverview" class="t-btn compact-ico action-btn" type="button" title="Reset camera view (0)">
        <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.2 7.2A5.2 5.2 0 1 1 4.5 11.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M2.2 3.8V7.4H5.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span class="lbl">Reset View</span>
      </button>

      <span class="t-div" aria-hidden="true"></span>

      <button id="btnAbout" class="t-btn compact-ico" type="button" aria-expanded="false" aria-controls="aboutCard" title="About this project">
        <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.35"/><path d="M8 7.5V11.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="8" cy="5.1" r="0.9" fill="currentColor"/></svg>
        <span class="lbl">About</span>
      </button>
    </div>

    <div id="flowLegend" role="status" aria-label="Energy flow legend">
      <span class="leg-item"><span class="leg-dot c"></span><span class="lbl">Harvest &amp; Relay</span></span>
      <span class="leg-item"><span class="leg-dot g"></span><span class="lbl">Vessel Charge</span></span>
      <span class="leg-item"><span class="leg-dot r"></span><span class="lbl">Blocked Path</span></span>
    </div>

    <aside id="aboutCard" class="side-card" aria-label="About The Forge of the Fallen Star">
      <div class="card-head">
        <div>
          <div class="card-kicker">Interactive WebGL 2 Artwork</div>
          <h2 class="card-title">The Forge of the Fallen Star</h2>
        </div>
        <button id="aboutClose" class="ico-btn" type="button" aria-label="Close about note" title="Close (Esc)">
          <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4L12 12M12 4L4 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="about-copy">
        <p>A real-time procedural voxel simulation built in pure WebGL 2 and Web Audio. Orbiting rings, articulated collectors, relay shuttles, polar crowns, and outer vaults continuously draw, store, and release energy from a dying captive star as it cycles through four physical phases.</p>
        <p>During normal cycles, excess vault charge vents outward from the poles as sharp blue-white <strong>Discharge</strong> jets. In calm phases, inner-ring currents steadily charge sixteen pale-stone segments near the core until they lock into <strong>Convergence</strong>—channeling golden polar resonance to reforge the fallen star, stabilize its core, and surge fresh reserve back into the vaults.</p>
      </div>
      <dl class="about-keys" aria-label="Keyboard and pointer controls">
        <div class="ak-row"><dt><kbd>Drag</kbd></dt><dd>Orbit camera</dd></div>
        <div class="ak-row"><dt><kbd>Scroll</kbd></dt><dd>Zoom view</dd></div>
        <div class="ak-row"><dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>Inspect parts</dd></div>
        <div class="ak-row"><dt><kbd>R</kbd></dt><dd>Energy Flow</dd></div>
        <div class="ak-row"><dt><kbd>Space</kbd></dt><dd>Pause / Resume</dd></div>
        <div class="ak-row"><dt><kbd>H</kbd></dt><dd>Hide UI</dd></div>
      </dl>
    </aside>

    <aside id="inspectCard" class="side-card" aria-label="Selected structure details">
      <div class="card-head">
        <div>
          <div id="icCategory" class="card-kicker">Structure</div>
          <h2 id="icTitle" class="card-title"></h2>
        </div>
        <div class="ic-actions">
          <button id="icPrev" class="ico-btn" type="button" aria-label="Previous structure" title="Previous ([)">
            <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M9.8 3.5L5.3 8L9.8 12.5" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button id="icNext" class="ico-btn" type="button" aria-label="Next structure" title="Next (])">
            <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6.2 3.5L10.7 8L6.2 12.5" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button id="icFocus" class="ico-btn" type="button" aria-label="Focus camera on structure" title="Focus camera">
            <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="3.8" fill="none" stroke="currentColor" stroke-width="1.35"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/><path d="M8 1.8V4M8 12V14.2M1.8 8H4M12 8H14.2" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>
          </button>
          <button id="icClose" class="ico-btn" type="button" aria-label="Close inspect sheet" title="Close (Esc)">
            <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4L12 12M12 4L4 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
        </div>
      </div>
      <p id="icBody" class="ic-desc"></p>
      <div id="icMeta" class="ic-list"></div>
    </aside>
  </div>
</div>

<div id="dockWrap" class="hud">
  <button id="skipIntro" class="action-chip" type="button">
    <span class="lbl">Skip Assembly</span>
    <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.5 3.8L8.5 8L3.5 12.2M8.5 3.8L13 8L8.5 12.2" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>
  <nav id="dock" aria-label="Simulation controls">
    <div id="drawerView" class="drawer" role="region" aria-label="Explore viewpoints and structures">
      <div class="dr-head">Overview Framing</div>
      <div id="viewList" class="dr-grid" role="group" aria-label="Overview angles"></div>
      <div class="dr-sep"></div>
      <div class="dr-head">Inspect &amp; Focus Structures</div>
      <div class="dr-sub">Select any mechanism to focus and inspect it</div>
      <div id="structList" class="dr-grid" role="group" aria-label="Structures"></div>
    </div>

    <div id="optionsCard" class="drawer right" role="region" aria-label="Display, audio and motion settings">
      <div class="card-head">
        <div>
          <div class="card-kicker">Preferences</div>
          <h2 class="card-title">Settings</h2>
        </div>
        <button id="optClose" class="ico-btn" type="button" aria-label="Close settings" title="Close (Esc)">
          <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4L12 12M12 4L4 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </button>
      </div>

      <div id="optBody" class="opt-body">
        <div class="opt-sec-head">Audio &amp; Motion</div>
        <div class="opt-line">
          <label for="volRange">Volume</label>
          <div class="vol-wrap">
            <input id="volRange" class="forge-slider" type="range" min="0" max="1" step="0.01" value="0.50" style="--fill: 50%" aria-valuetext="50%">
            <span id="volPct" class="vol-pct">50%</span>
          </div>
        </div>
        <div class="opt-line">
          <span>Autonomous cycle</span>
          <button id="btnAutoCycle" class="switch on" type="button" role="switch" aria-checked="true" aria-label="Autonomous cycle"></button>
        </div>
        <div class="opt-line">
          <span>Slow camera drift</span>
          <button id="btnOrbit" class="switch on" type="button" role="switch" aria-checked="true" aria-label="Slow camera drift"></button>
        </div>
        <div class="opt-line">
          <span>Reduced motion</span>
          <button id="btnReducedMotion" class="switch" type="button" role="switch" aria-checked="false" aria-label="Reduced motion"></button>
        </div>

        <div class="opt-sep"></div>
        <div class="opt-sec-head">Graphics</div>
        <div class="opt-line">
          <span>Resolution</span>
          <div id="segRes" class="mini-seg" role="group" aria-label="Resolution quality">
            <button class="on" type="button" data-res="auto" aria-pressed="true"><span class="lbl">Auto</span></button>
            <button type="button" data-res="high" aria-pressed="false"><span class="lbl">High</span></button>
            <button type="button" data-res="perf" aria-pressed="false"><span class="lbl">Low</span></button>
          </div>
        </div>
        <div class="opt-line">
          <span>Shadows</span>
          <div id="segShadow" class="mini-seg" role="group" aria-label="Shadow quality">
            <button class="on" type="button" data-shadow="2" aria-pressed="true"><span class="lbl">High</span></button>
            <button type="button" data-shadow="1" aria-pressed="false"><span class="lbl">Med</span></button>
            <button type="button" data-shadow="0" aria-pressed="false"><span class="lbl">Off</span></button>
          </div>
        </div>
        <div class="opt-line">
          <span>Bloom glow</span>
          <button id="btnBloom" class="switch on" type="button" role="switch" aria-checked="true" aria-label="Bloom glow"></button>
        </div>
        <div class="opt-line">
          <span>Corona &amp; plasma</span>
          <button id="btnEffects" class="switch on" type="button" role="switch" aria-checked="true" aria-label="Corona and plasma"></button>
        </div>
        <div class="opt-line">
          <span>Distant ruins</span>
          <button id="btnCosmos" class="switch on" type="button" role="switch" aria-checked="true" aria-label="Distant ruins"></button>
        </div>
      </div>

      <div class="opt-footer">
        <div class="opt-action-row">
          <button id="btnReplay" class="opt-act" type="button"><span class="lbl">Replay Intro</span></button>
          <button id="btnHideUI" class="opt-act" type="button"><span class="lbl">Hide UI (H)</span></button>
        </div>
      </div>
    </div>

    <div class="dock-grp" id="grpExplore">
      <button id="btnView" class="d-btn has-lead" type="button" aria-expanded="false" aria-controls="drawerView">
        <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.35"/><polygon points="10.8,5.2 9.1,9.1 5.2,10.8 6.9,6.9" fill="currentColor"/></svg>
        <span id="btnViewLabel" class="lbl">Full Structure</span>
        <svg class="ico chev" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.5 9.5L8 6L11.5 9.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>

    <span class="d-div" aria-hidden="true"></span>

    <div id="phaseGroup" class="dock-grp lockable" role="group" aria-label="Star phase"><span class="grp-lbl">Star</span></div>

    <span class="d-div" aria-hidden="true"></span>

    <div id="stageGroup" class="dock-grp lockable" role="group" aria-label="Machine stage"><span class="grp-lbl">Stage</span></div>

    <span class="d-div" aria-hidden="true"></span>

    <div class="dock-grp" id="grpSettings">
      <button id="btnMore" class="d-btn icon-only" type="button" aria-expanded="false" aria-controls="optionsCard" aria-label="Settings" title="Settings">
        <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2 4H14M2 8H14M2 12H14" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/><circle cx="5.5" cy="4" r="1.5" fill="currentColor"/><circle cx="10.5" cy="8" r="1.5" fill="currentColor"/><circle cx="6.5" cy="12" r="1.5" fill="currentColor"/></svg>
      </button>
    </div>
  </nav>
</div>

<button id="restoreUI" class="action-chip" type="button" aria-label="Show observatory controls">
  <svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>
  <span class="lbl">Show Controls (H)</span>
</button>

<div id="recoveryNotice" role="alert">Graphics context interrupted — restoring artwork state…</div>

<div id="loader" role="status" aria-live="polite">
  <div class="loader-ring" aria-hidden="true"></div>
  <div class="loader-track"><div id="loaderBar"></div></div>
  <div id="loaderText">PREPARING OBSERVATORY</div>
  <button id="retryBtn" class="action-chip" type="button"><span class="lbl">Reload artwork</span></button>
</div>

<script>
${scriptTagBody}
</script>
</body>
</html>
`;
}

export function bundleSourceJs({ minify = true } = {}) {
  let jsBundle = '(() => {\n"use strict";\n';
  for (const mod of MODULES) {
    const fp = path.join(SRC, mod);
    if (!fs.existsSync(fp)) {
      if (mod === 'audio_assets.js') jsBundle += '\nconst AUDIO_ASSETS = null;\n';
      continue;
    }
    const raw = fs.readFileSync(fp, 'utf8');
    jsBundle += `\n/* ── module: ${mod} ── */\n` + stripEsmSyntax(raw) + '\n';
  }
  jsBundle += '\n})();\n';
  new Function(jsBundle);
  if (minify) {
    const min = minifyJs(jsBundle);
    new Function(min);
    return min;
  }
  return jsBundle;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const noMinify = process.argv.includes('--no-minify');
  const rawCss = fs.readFileSync(path.join(SRC, 'style.css'), 'utf8');
  const css = noMinify ? rawCss : minifyCss(rawCss);
  const jsBundle = bundleSourceJs({ minify: !noMinify });
  const html = buildHtmlTemplate(css, jsBundle);

  const outIndex = path.join(ROOT, 'index.html');
  fs.writeFileSync(outIndex, html, 'utf8');

  const mode = noMinify ? 'unminified' : 'minified';
  console.log(`[OK] Built self-contained ${mode} index.html (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`);
}
