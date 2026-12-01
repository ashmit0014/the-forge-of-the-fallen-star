# The Forge of the Fallen Star

An interactive, 100% offline WebGL 2 procedural voxel simulation and adaptive spatial audio artwork.

**Live Site (GitHub Pages):** [https://ashmit0014.github.io/the-forge-of-the-fallen-star/](https://ashmit0014.github.io/the-forge-of-the-fallen-star/)

Open [`index.html`](index.html) directly in any WebGL 2-capable desktop or mobile browser—no server, build step, CDN, or internet connection required.

---

## Overview

A real-time procedural voxel machine built in pure WebGL 2 and Web Audio. Orbiting rings, articulated collectors, relay shuttles, polar crowns, and outer vaults continuously draw, store, and release energy from a live star as it cycles through four physical phases (**Rekindling**, **Zenith**, **Instability**, and **Depletion**).

Every mechanism reacts in real time to the star’s expanding size and heat—clearing space when rings part, shielding against flares, deploying perimeter drones when the star swells, and steadily charging sixteen pale-stone segments near the core toward a full orbital alignment called **Convergence**.

## Controls

- **Orbit / Pan / Zoom:** Drag (or Arrow keys) to orbit · Right-drag or Shift-drag to pan · Scroll / pinch / `+` `-` to zoom · `0` to reset view
- **Inspect Structures:** Click any structure in 3D space, open **Explore**, or press `[` and `]` to cycle parts · `Esc` to close
- **Modes:** `R` toggles **Energy Flow** · `Space` pauses/resumes · `H` hides/restores controls

## Building & Running Tests

Requires Node.js 18+ (zero external npm dependencies):

```bash
node build.mjs                         # Rebuilds self-contained index.html from src/
node tests/verify_kinematics.mjs       # 94-body / 4,371-pair clearance, joints, optical & Convergence audit
node tests/adversarial_mech_audit.mjs  # GPU-buffer vs voxel grid match & rapid-switch stress suite
node tests/render_audio_mixes.mjs      # Offline stem decode, AudioParam & spectral audit
```

## Licensing

- **Source Code (MIT License):** `src/*.js` (excluding `src/audio_assets.js`), `src/style.css`, `build.mjs`, and `tests/*.mjs` are licensed under the **MIT License** ([`LICENSE`](LICENSE)).
- **Embedded Audio Assets (Combined Artwork Only):** Embedded audio payloads in `src/audio_assets.js` and `index.html` are governed separately by [`AUDIO_LICENSE.md`](AUDIO_LICENSE.md). Delete `src/audio_assets.js` before running `node build.mjs` to generate a 100% MIT procedural-audio build.
