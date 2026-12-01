# Embedded Audio Asset Notice & License Separation

The source code of *The Forge of the Fallen Star* (`src/*.js` excluding `src/audio_assets.js`, `src/style.css`, `build.mjs`, `build-protected.mjs`, `tests/*.mjs`) is licensed under the **MIT License** (see [`LICENSE`](LICENSE)).

## Embedded Audio Assets (`src/audio_assets.js` and compiled audio payload in `index.html`)

The bespoke instrumental music stems and gravitic/cosmic sound effects embedded inside `src/audio_assets.js` (and compiled into the standalone `index.html` / `the-forge-of-the-fallen-star.html` / protected `dist/index.html` artwork) are **NOT** licensed under the MIT License and are **NOT** distributed as a standalone audio library or reusable sound pack.

- **Provenance:** Generated specifically for *The Forge of the Fallen Star* using the authenticated ElevenLabs Starter subscription (`eleven_music_v2_5` strictly instrumental, zero voices/lyrics; `eleven_text_to_sound_v3`), then locally trimmed, loop-crossfaded, loudness-normalized, and compressed offline via `ffmpeg` for 100% local offline playback with zero runtime API keys or external network calls.
- **Permitted Use (Combined Artwork Only):** Under the ElevenLabs Music Terms and Creative Terms (Exhibit 4, Starter plan), these audio assets are embedded strictly as an integrated component combined with the interactive visual artwork *The Forge of the Fallen Star* (including web/offline presentation of the combined artwork).
- **Prohibited Uses:** Do **not** extract, isolate, redistribute, sublicense under MIT/open-source terms, or publish these audio assets as standalone audio files, sample packs, sound libraries, streaming-platform tracks, or training datasets.
- **Independent Open-Source Builds:** Because `src/audio.js` includes a complete self-contained procedural Web Audio synthesizer fallback, anyone cloning or modifying the MIT-licensed source code may omit or delete `src/audio_assets.js` before running `node build.mjs` to produce a 100% MIT-licensed build with procedural Web Audio sound.
