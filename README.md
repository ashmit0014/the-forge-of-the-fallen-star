# The Forge of the Fallen Star

An interactive, self-contained **WebGL 2** procedural voxel megastructure and adaptive spatial Web Audio simulation orbiting a dying star, compiled with zero runtime dependencies into a single offline `index.html`.

**[Launch Live Demo](https://sear-x.github.io/the-forge-of-the-fallen-star/)**

<p align="center">
  <a href="https://sear-x.github.io/the-forge-of-the-fallen-star/">
    <img src="docs/media/hero.gif" alt="The Forge of the Fallen Star — live orbiting voxel megastructure" width="920">
  </a>
</p>

An orbital engine assembled around a dying star: concentric rings, articulated collectors, relay shuttles, polar crowns, and outer vaults harvest, store, and vent starlight across four physical star phases. Steady inner-ring currents gradually align sixteen pale-stone segments toward **Convergence**, locking into a unified crucible to reforge the star and surge reserve energy outward.

## Gallery

| Peak Convergence | Energy Flow & Inspection HUD | Instability Phase Shift |
| :---: | :---: | :---: |
| ![Peak Convergence alignment](docs/media/convergence.png) | ![Energy Flow overlay and structure inspection card](docs/media/energy-flow.png) | ![Instability star phase with parted rings, cubemap shadows, and HDR bloom](docs/media/phase-shift.png) |
| Sixteen pale-stone segments locked in harmonic alignment around the reforged golden star. | Live Energy Flow sightline diagnostics (`R`) alongside structure inspection. | Erupting crimson core parting the inner rings, deploying drones, and casting cubemap shadows. |

## Architecture and Rendering Pipeline

Built strictly in Vanilla JavaScript and GLSL 300 es (`src/`) with zero external libraries, bundlers, or network calls.

| Module | Role |
|---|---|
| `src/specs.js` | Mechanical dimensions, kinematic parameters, and architectural constants (387 lines) |
| `src/geometry.js` | Deterministic 3D voxel templates compiled into face-culled, AO-baked bit-packed buffers at 8 bytes/vertex (1,557 lines) |
| `src/sim.js` | 94-body kinematic simulation, joint constraints, relay cycles, and four star phase state machines (1,769 lines) |
| `src/occlusion.js` | Broad/narrow-phase voxel-DDA picking and optical sightline occlusion (305 lines) |
| `src/shaders.js` | GLSL 300 es shaders for omnidirectional cubemap shadows, directional key shadows, HDR bloom, and AgX filmic tone mapping (1,017 lines) |
| `src/audio.js` | Dual-mode HRTF spatial Web Audio engine with procedural synth fallback (745 lines) |
| `src/main.js` | WebGL 2 renderer, interactive camera, HUD, and `webglcontextrestored` recovery (2,467 lines) |
| `src/math.js`, `src/palette.js` | Vector/quaternion math and stellar material colour tables |

### Technical Highlights

- **Dual Real-Time Shadow Pipeline:** Omnidirectional cubemap shadows cast outward from the central star combined with directional cosmic key shadows across 94 articulated rigid bodies.
- **HDR Post-Processing:** Floating-point HDR scene buffer, multi-mip dual-filter bloom, and AgX filmic tone mapping with screen-space dithering.
- **GPU-Instanced Particles & Ribbons:** Hardware-instanced faceted sparks (`drawArraysInstanced`), twist-free axial plasma beams, and polar aperture vortices.
- **Context-Loss Recovery:** Rebuilds GPU buffers, shadow maps, and shaders in place on `webglcontextrestored` without resetting simulation state or camera framing.

## Controls

| Input | Action |
|---|---|
| Drag / Arrow keys | Orbit camera |
| Right-drag / Shift-drag | Pan camera |
| Scroll / Pinch / `+` `-` | Zoom |
| `0` or Reset View | Recenter camera |
| Click structure / Explore drawer / `[` `]` | Inspect mechanisms (`Esc` to close) |
| `R` | Toggle Energy Flow sightline overlay |
| `Space` | Pause or resume simulation |
| `H` | Hide or restore interface |
| Settings (bottom right) | Adjust audio, motion, resolution, shadows, bloom, plasma, and distant ruins |

## Build and Verification

Requires **Node.js 18+** (no `npm install` or third-party packages):

```bash
node build.mjs                         # Compiles src/ into self-contained minified index.html
```

Open `index.html` directly in any WebGL 2-capable browser.

### Automated Verification Suites

```bash
node tests/verify_kinematics.mjs       # 94-body / 4,371-pair clearance, joints, optical & conservation checks
node tests/adversarial_mech_audit.mjs  # GPU-buffer vs voxel-grid match & multi-seed stress suite
node tests/render_audio_mixes.mjs      # AudioParam safety, stem decode & spectral continuity checks
```

## Licensing

- **Source Code (MIT License):** `src/*.js` (excluding `src/audio_assets.js`), `src/style.css`, `build.mjs`, `tests/*.mjs`, and documentation are licensed under the [MIT License](LICENSE).
- **Audio Assets (All Rights Reserved):** `src/audio_assets.js` and the embedded audio payload in `index.html` are excluded from the MIT License (see [AUDIO_LICENSE.md](AUDIO_LICENSE.md)). Delete `src/audio_assets.js` before running `node build.mjs` to produce a pure MIT build using the procedural Web Audio synthesizer fallback.
