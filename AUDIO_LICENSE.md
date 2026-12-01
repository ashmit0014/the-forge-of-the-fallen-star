# Embedded Audio Asset Notice

*The Forge of the Fallen Star* is released under a **Source-Available (All Rights Reserved)** license (see [`LICENSE`](LICENSE)). Public viewing and personal local execution are permitted; redistribution, cloning for republication, derivative distribution, and commercial use are not permitted.

## Embedded Audio Assets (Live `index.html` Build)

The bespoke instrumental music stems and gravitic/cosmic sound effects compiled into the live single-file `index.html` (GitHub Pages release) are **not** included as standalone source files in this repository (`src/audio_assets.js` is gitignored and kept private) and are **not** licensed as a standalone audio library or reusable sound pack.

- **Provenance:** Generated specifically for *The Forge of the Fallen Star* using ElevenLabs instrumental music and sound effect models, then trimmed, loop-crossfaded, loudness-normalized, and compressed offline for 100% local playback with zero runtime API calls or external requests.
- **Permitted Use (Combined Artwork Only):** Embedded strictly as an integrated component of the interactive visual artwork *The Forge of the Fallen Star* for personal viewing and local playback.
- **Prohibited Uses:** Do **not** extract, isolate, redistribute, mirror, sublicense, or publish these audio assets as standalone audio files, sample packs, sound libraries, streaming tracks, or training datasets, and do **not** use them commercially.

## Local Builds & Procedural Web Audio Fallback

`src/audio.js` includes a complete, self-contained **procedural Web Audio synthesizer fallback** (dark D-Phrygian contrabass/organ score, spatial structural hums, gravitic swells, and convergence chimes). Running `node build.mjs` locally without `src/audio_assets.js` automatically builds a self-contained `index.html` powered entirely by procedural Web Audio synthesis.
