# Embedded Audio Asset Notice & License Separation

The source code of *The Forge of the Fallen Star* (`src/*.js` excluding `src/audio_assets.js`, `src/style.css`, `build.mjs`, and `tests/*.mjs`) is licensed under the **MIT License** (see [`LICENSE`](LICENSE)).

## Embedded Audio Assets (`src/audio_assets.js` and compiled audio payload in `index.html`)

The bespoke instrumental music stems and gravitic/cosmic sound effects embedded inside `src/audio_assets.js` (and compiled into the standalone `index.html`) are **NOT** licensed under the MIT License and are **NOT** distributed as a standalone audio library or reusable sound pack.

- **Provenance:** Generated specifically for *The Forge of the Fallen Star* using ElevenLabs instrumental music and sound effect models, then trimmed, loop-crossfaded, loudness-normalized, and compressed offline for 100% local playback with zero runtime API calls or external requests.
- **Permitted Use (Combined Artwork Only):** Embedded strictly as an integrated component of the interactive visual artwork *The Forge of the Fallen Star*.
- **Prohibited Uses:** Do **not** extract, isolate, redistribute, sublicense under MIT/open-source terms, or publish these audio assets as standalone audio files, sample packs, sound libraries, streaming tracks, or training datasets.
- **100% MIT Builds:** `src/audio.js` includes a complete self-contained procedural Web Audio fallback. Delete `src/audio_assets.js` before running `node build.mjs` to build a 100% MIT-licensed version using procedural Web Audio.
