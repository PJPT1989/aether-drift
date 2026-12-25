# Aether Drift in three.js

The whole game in three.js with assets made in Blender: six tracks, eight cars, quick race, Grand
Prix, world events and online rooms. The driving, layouts and rules are the Godot game's.

## Build
```
npm install
npm run build        # dist/, a static site
```
The finished assets are in `public/assets`. To make them again (needs `pip install bpy pillow numpy`):
`npm run assets`; see `package.json` for the steps.

## Test
- `node tools/simtest.mjs [track]` races one lap with eight AI cars on every track without drawing;
  every car must finish.
- `node tools/playtest.mjs race` plays a full race in headless Chromium (`TRACK=0..5`): menus, keys,
  pause, events, results, restart, and no shader built during the race. `gp` drives a whole Grand
  Prix, `net` a host and a guest in two tabs. Every line must say ok.
- `node tools/shots.mjs <dir> <track:metres[:key=value]> ...` saves screenshots; the keys are at the
  top of the script. `SIZE` sets the size, `Q` the quality (0 low, 1 medium, 2 high).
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
| `tools/blender/` | Models and bakes the cars, the city and the open country (`wilds.py`) with Blender's Python module |
| `tools/gen_textures.py`, `tools/gen_wilds.py` | Street textures and `src/tracks.json` from the Godot game's `tracks.gd`; land tiles and leaves |
| `tools/pack_assets.mjs` | Packs the models for the web |
| `src/track.js`, `src/car.js`, `src/hazards.js`, `src/race.js` | Layouts, driving, world events and rules, ported from the Godot game; they draw nothing |
| `src/net.js` | Online rooms: WebRTC, the host runs the race. Room prefix `3`, apart from the Godot game's |
| `src/themes.js` | How each track looks: light, haze, sky, road, land, tunnels |
| `src/world.js`, `src/road.js`, `src/materials.js` | The night tracks: city, wet street with its mirror image, window rooms, paint |
| `src/wilds.js`, `src/daylight.js` | The four day tracks: ground, scenery, tunnels, river, their materials |
| `src/cars3d.js`, `src/events3d.js`, `src/sky.js`, `src/post.js` | Cars and particles, the look of the events, skies, bloom and colour |
| `src/main.js`, `src/ui.js`, `src/hud.js`, `src/audio.js` | Loading, race flow, camera and quality; menus; display; sound |

Everything a race may show is built and drawn once while loading (`Game.warm`); a material or light
that first appears mid-race makes the browser stutter. Keep the number of lights constant.
