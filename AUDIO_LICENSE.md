# Audio Asset License Notice (All Rights Reserved)

The source code of *The Forge of the Fallen Star* (`src/*.js` excluding `src/audio_assets.js`, `src/style.css`, `build.mjs`, and `tests/*.mjs`) is licensed under the **MIT License** (see [`LICENSE`](LICENSE)).

## Embedded Audio Assets (`src/audio_assets.js` and compiled payload in `index.html`)

The bespoke instrumental music stems and gravitic/cosmic sound effects contained in `src/audio_assets.js` and compiled into the live single-file `index.html` are **All Rights Reserved** and are **explicitly excluded from the MIT License**.

- **Ownership & Provenance:** Generated specifically for *The Forge of the Fallen Star* under a paid ElevenLabs plan with perpetual rights held by the author, then trimmed, loop-crossfaded, loudness-normalized, and compressed offline for 100% local playback with zero runtime API calls or external requests.
- **Permitted Use (Combined Artwork Only):** Included strictly as an integrated component of *The Forge of the Fallen Star* for viewing and listening to the live artwork and personal local playback.
- **Prohibited Uses:** Do **not** extract, isolate, redistribute, mirror, sublicense under MIT or any other open-source license, or reuse these audio assets as standalone audio files, sample packs, sound libraries, streaming tracks, or training datasets without prior written permission from the copyright holder.

## 100% MIT Procedural Web Audio Build

`src/audio.js` includes a complete, self-contained **procedural Web Audio synthesizer fallback** (dark D-Phrygian contrabass/organ score, spatial structural hums, gravitic swells, and convergence chimes). Delete `src/audio_assets.js` before running `node build.mjs` to build a 100% MIT-licensed `index.html` powered solely by procedural Web Audio synthesis.
