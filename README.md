# The Forge of the Fallen Star

An interactive, 100% offline **WebGL 2** procedural voxel megastructure simulation and adaptive spatial audio artwork.

**[▶ Launch Live Preview](https://ashmit0014.github.io/the-forge-of-the-fallen-star/)**

<p align="center">
  <a href="https://ashmit0014.github.io/the-forge-of-the-fallen-star/">
    <img src="docs/media/hero.gif" alt="The Forge of the Fallen Star — live orbiting voxel megastructure" width="960">
  </a>
</p>

An ancient orbital engine built around a dying star. Concentric rings, articulated collectors, relay shuttles, polar crowns, and outer vaults continuously draw, store, and vent starlight across four physical star phases—while calm inner-ring currents gradually charge sixteen pale-stone segments toward **Convergence**, locking them into a unified crucible to reforge the fallen star and surge reserve back into the vaults.

---

## Gallery

| Peak Convergence | Energy Flow & Inspection UI | Instability Phase Shift |
| :---: | :---: | :---: |
| ![Peak Convergence alignment](docs/media/convergence.png) | ![Energy Flow overlay and structure inspection card](docs/media/energy-flow.png) | ![Instability star phase with parted rings, cubemap shadows, and HDR bloom](docs/media/phase-shift.png) |
| *Sixteen pale-stone segments locked in harmonic alignment around the reforged golden star.* | *Live Energy Flow sightline diagnostics (`R`) alongside the structure inspection HUD.* | *Erupting crimson core parting the inner rings, deploying perimeter drones, and casting dynamic cubemap shadows.* |

---

## Technical Highlights

- **Zero-Dependency Vanilla JS + GLSL 300 es:** Built from scratch with zero runtime libraries, zero CDNs, and zero network requests—compiling cleanly into a single self-contained offline `index.html`.
- **Dual Real-Time Shadow Pipeline:** Omnidirectional **cubemap star shadows** cast outward from the live central star combined with **directional cosmic key shadows** across 94 articulated rigid bodies.
- **HDR Rendering & Post-Processing:** Floating-point HDR scene buffer, **multi-mip dual-filter bloom**, and **AgX filmic tone mapping** with subtle screen-space dithering.
- **Procedural Voxel Meshing & Exact Raycast Occlusion:** Deterministic 3D voxel templates compiled into face-culled, AO-baked bit-packed vertex buffers (`8 bytes/vertex`), paired with exact broad/narrow-phase **voxel-DDA picking and optical sightline occlusion**.
- **GPU-Instanced Particles & Volumetric Ribbons:** Hardware-instanced faceted sparks and motes (`drawArraysInstanced`) alongside custom twist-free axial plasma beams and concentric polar aperture vortices.
- **Dual-Mode Spatial Web Audio Engine:** Equal-power crossfaded multi-stem soundtrack and HRTF-spatialized structural audio in the live release, paired with a complete self-contained **procedural Web Audio synthesizer fallback** when building locally from source.
- **In-Place WebGL Context-Loss Recovery:** Rebuilds GPU buffers, shadow targets, and shaders seamlessly on `webglcontextrestored` while preserving live simulation state, camera framing, and UI.

---

## Controls

- **Camera:** Drag (or Arrow keys) to orbit · Right-drag or Shift-drag to pan · Scroll / pinch / `+` `-` to zoom · `0` or **Reset View** to recenter
- **Explore & Inspect:** Click any structure in 3D space, open the bottom **Explore** drawer, or press `[` and `]` to cycle mechanisms · `Esc` to close
- **Overlays & Playback:** `R` toggles **Energy Flow** · `Space` pauses/resumes · `H` hides/restores UI · **Settings** (bottom right) adjusts audio, motion, resolution, shadows, bloom, plasma, and distant ruins

---

## Run Locally

Requires **Node.js 18+** (no `npm install` or external packages required):

```bash
node build.mjs                         # Builds self-contained index.html from src/ (uses procedural Web Audio fallback)
```

Then open `index.html` directly in any WebGL 2-capable desktop or mobile browser.

### Verification Suites

```bash
node tests/verify_kinematics.mjs       # 94-body / 4,371-pair clearance, joints, optical & conservation audit
node tests/adversarial_mech_audit.mjs  # GPU-buffer vs voxel grid match & multi-seed stress suite
node tests/render_audio_mixes.mjs      # AudioParam safety, spectral continuity & fallback smoke test
```

---

## Licensing

- **Source & Artwork:** Source-Available — All Rights Reserved. See [`LICENSE`](LICENSE) for full terms (public viewing and personal local execution permitted; no redistribution, cloning for republication, or commercial use).
- **Embedded Audio:** Standalone ElevenLabs audio stems (`src/audio_assets.js`) are excluded from this repository. Embedded audio compiled into the live `index.html` release is governed by [`AUDIO_LICENSE.md`](AUDIO_LICENSE.md); local builds via `node build.mjs` automatically use the procedural Web Audio fallback.
