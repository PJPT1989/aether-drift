# Aether Drift: three.js trial

The first track, Ghirapur Nightfall, in three.js with assets made in Blender.

## Build
```
npm install
npm run build        # dist/, a static site
```
The finished assets are in `public/assets`. To make them again (needs `pip install bpy pillow numpy`):
`npm run assets`; see `package.json` for the steps.

## Test
- `node tools/simtest.mjs` races one lap with eight AI cars without drawing; every car must finish.
- `node tools/playtest.mjs` plays a full race in headless Chromium: menu, keys, pause, results,
  restart. It must end with every line passing and no shaders built during the race.
- `node tools/shots.mjs <dir> [names]` saves screenshots (street, drift, conduit, view, menu, ...).
  `SIZE` sets the size and `Q` the quality (0 low, 1 medium, 2 high).

- `node tools/soundtest.mjs <dir> [track]` renders the sound of 45 seconds of racing on every track
  to WAV files (a few seconds each) and checks that nothing is silent, clipped or missing.

## Sound
The recordings come from the Sonniss GameAudioGDC 2026 bundle: free to use inside games, not to be
passed on as raw files, so the originals are not here. `python3 tools/gen_audio.py "<bundle folder>"
[names]` cuts, layers and loops them into `public/assets/audio` and lists them in `src/sounds.json`.
`src/audio.js` mixes them: `start()` on a click, `update(car, racing, paused, info)` every frame and
`event(name, data)` for one-offs. A new sound needs an entry in `MAKE` and a use in `audio.js`.

## How it is put together
| Path | What |
| --- | --- |
| `tools/blender/` | Models and bakes the cars and the city with Blender's Python module |
| `tools/gen_textures.py` | Street textures, and `src/track1.json` from the Godot game's `tracks.gd` |
| `tools/pack_assets.mjs` | Packs the models for the web |
| `src/track.js`, `src/car.js` | Layout and driving, ported from the Godot game |
| `src/road.js` | The wet street: mirror image, lamp light, headlights |
| `src/world.js`, `src/materials.js`, `src/sky.js` | City, window rooms, paint, sky |
| `src/post.js` | Bloom, speed blur, colour |
| `src/main.js`, `src/hud.js`, `src/audio.js` | Race, menus, display, sound |
