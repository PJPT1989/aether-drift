# Need for Speed: ~~Tokyo~~ Aether Drift

*It's time for planeswalkers to learn how to drive a stick, and the importance of family.*

An arcade racing game in **Godot 4.3**, set in the world of a multiversal Grand Prix: eight teams
race across three planes through portals, from a copper-and-aether city of invention to a revived
desert river, a primordial jungle and the boiling desert, and back for the finale. Inspired by the
lore of the *Aetherdrift* Magic: The Gathering set; all art, models, teams and text are original
and generated from code. A fan project, not affiliated with Electronic Arts or Wizards of the Coast.

## Playing

- **Quick race**: pick one of six tracks and one of eight teams; 3 laps against seven AI racers.
- **Grand Prix**: all six legs in race order; points 10-8-6-5-4-3-2-1; most points takes the Aetherspark.
- **Multiplayer**: race friends online, see below.

| Key | Action |
| --- | --- |
| W / Up | accelerate |
| S / Down | brake, then reverse |
| A D / Left Right | steer |
| Space | **drift**: hold through a corner to slide and charge aether, let go for a short burst |
| Shift (or N) | **aether boost**: spends the aether meter |
| R | reset onto the track |
| C | camera (far / near) |
| Esc / P | pause |
| L | graphics quality: Low, Medium, High (remembered) |
| M | sound on / off |

A gamepad works too (left stick, triggers, A/B/X/Y).

Aether fills from drifting and from the glowing **aether orbs** lined up on the road. Grass, sand
and run-off slow you down; walls and rails bounce you back.

## Multiplayer

**Multiplayer - friends and bots** on the title screen. Type your name, then:

- **Host a room**: you get a five-letter room code and a **Copy code** button. In the room
  everyone picks a team (each team once), and the host picks the track, the laps (1, 2, 3 or 5) and
  whether **bots** fill the free seats up to eight cars. The host starts the race.
- **Join**: type the code from your friend.

Up to eight players. The host's computer runs the bots and the world events; each player drives
their own car on their own computer, and the cars meet peer to peer (WebRTC), so a race costs no
server. The rooms are found through the shop page's live channel; nothing is stored. Very strict
networks (some offices or mobile hotspots) can block direct connections between players; the game
then says it found the room but could not connect. Esc opens a menu but never pauses an online
race. If a player leaves mid-race a bot takes over their car; if the host leaves, the room closes.

On a downloaded desktop build the room code is the host's network address (IP), port 24680.

## World events

The tracks fight back. Every 15-25 seconds something happens somewhere ahead of a random racer
(you are picked more often than any one rival). A banner names it and says how far ahead it is, and
an amber dot marks it on the minimap. Rivals are caught out too, and only some of them see a log in
time to steer round it, so every race turns out differently.

| Track | Events |
| --- | --- |
| Ghirapur Nightfall | **Thopter swarm**: buffeting and spins. **Aether pipe burst**: a slick with almost no grip that fills your aether meter |
| The Inventors' Outskirts | **Runaway harvester**: a huge automaton walks across the road. **Crosswind**: gusts push every car sideways |
| Banks of the Living River | **River surge**: water floods the road, top speed drops. **Scarab swarm**: beetles slow you and eat your aether |
| Primordial Canopy | **Geyser eruption**: glowing vents go off and throw cars. **Falling branches**: logs land on the deck; hitting one stops you dead |
| The Broken Sands | **Sandstorm**: thick haze, loose grip, gusts. **Drifting sand**: a dune covers half the road |
| Heart of Ghirapur | **Fireworks misfire**: rockets land on the track and explode. **Aether lightning**: bolts hit random racers, spin them and empty their aether |

A car caught by a blast, a bolt or a slick spins once round and loses most of its speed.

## The tracks (race order)

| # | Track | Plane | Length | Look | Indoors |
| --- | --- | --- | --- | --- | --- |
| 1 | Ghirapur Nightfall | Avishkar | 11.8 km | night city streets: square corners, city blocks, hairpins and chicanes, copper towers, aether pipes over the street, spires with rings, thopters | two aether foundry halls lit by furnaces and an aether conduit |
| 2 | The Inventors' Outskirts | Avishkar | 13.3 km | dawn countryside with fast esses, sweepers and switchbacks over the hills, coloured terraced fields, curling trees, windmills, aether pipelines | three lantern-lit caves through the hills |
| 3 | Banks of the Living River | Amonkhet | 12.5 km | green river valley full of chicanes, palms, reeds, obelisks, guardian statues, pyramids, grandstands | two temples of columns and braziers and a cave |
| 4 | Primordial Canopy | Muraganda | 11.5 km | the twistiest: an elevated wooden track winding above the jungle, giant trees, geysers, volcanoes, long-necked beasts, shattered moon | four hollow giant logs glowing with fungus |
| 5 | The Broken Sands | Amonkhet | 15.7 km | the fastest: long desert sweepers and switchbacks, dunes, ruins and fallen statues, mesas, pyramids, a tomb of ancient kings | two royal tombs cut into the rock and a cave |
| 6 | Heart of Ghirapur | Avishkar | 11.9 km | technical night finale, hairpins, chicanes and city blocks, grandstands, fireworks, the Aetherspark trophy | two aether conduit tunnels and a foundry hall |

A lap takes about four minutes, so a three-lap race is about twelve. Each track has three or four
indoor stretches of 400-800 m that bend and twist inside, each with its own light: the sky light
dims, the fog and colours change as you drive in and back out. World events never start
indoors, and gusts and lightning cannot reach you there. The minimap shows indoor stretches darker.

Every track climbs and falls: long climbs and drops of 10-40 m, short crests and dips, the
steepest parts about 12%. Hit a crest fast and the car lifts off for a moment and comes back down
a little further on. The river banks are the gentlest, the countryside and the elevated canopy
the most up and down.

Tracks 1-5 begin by driving out of a portal ring (the plane-to-plane gates of the story).

## Teams

Indigo Rangers (balanced), Skyfire Racing (top speed), Sunchariot Dynasty (grip), Brasslight
Pilgrims (acceleration), Wraith Speed (fast but slippery), Rocket Rabble (fastest straight-line,
poor grip), Reefjaw Haulers (light, quick), Duskwander Nomads (armoured, grippy). Each has its own
body shape and livery.

## Graphics quality

Menus and the HUD always draw at your screen's full resolution. **High** (desktop default): the 3D
view at full resolution with 4x anti-aliasing, shadows and glow. **Medium** (browser default): the 3D
view at up to 1080 lines with 2x anti-aliasing and glow, no shadows. **Low**: up to 720 lines, no
anti-aliasing or glow, fewer props and particles. In the browser the game drops to Low by itself
once if the first seconds of a race run under 24 fps and nobody chose a level.

## The three.js trial
`three/` holds a trial of the game rebuilt in three.js with cars and buildings made in Blender, to see
how much better it can look in the browser. It has the first track, Ghirapur Nightfall, three car
bodies and seven computer opponents, with the same driving. It does not have the other tracks, the
Grand Prix, multiplayer or world events; the Godot game here is still the real one.
`three/README.md` says how to build and test it.

## Files

| Path | What |
| --- | --- |
| `scripts/main.gd` | menus, race flow, Grand Prix, multiplayer room screens, pause, results, quality, sim test |
| `scripts/game.gd` | `Game` autoload: teams, settings, controls, fonts, materials, generated sounds |
| `scripts/tracks.gd` | the six track definitions (layout as a drive of straights and bends, heights, indoor stretches, sky, colours, props, landmarks) |
| `scripts/track.gd` | builds a track (road, terrain, river, indoor stretches, scenery), answers position queries, changes the light indoors |
| `tools/track_gen.py` | generates the long layouts in each track's style (with tunnels, heights and the river) and writes them into `tracks.gd` |
| `tools/track_check.py` | checks the layouts without Godot (length, tightest bend, clearances) and draws a map of each |
| `scripts/props.gd` | scenery, arches and landmarks made from primitives |
| `scripts/car.gd` | driving physics, drift and boost, lap counting, AI driver |
| `scripts/car_models.gd` | the eight team car models (smooth lofted bodies, glass cabins, detailed wheels) |
| `scripts/race.gd` | one race: grid, countdown, collisions, ranking, camera |
| `scripts/hazards.gd` | world events: what each one does, its visuals, and how the AI reacts |
| `scripts/net.gd` | `Net` autoload: online rooms, players' cars and events between computers |
| `scripts/nettest.gd` | automated online test (`tools/net_test.sh`, or `?aenet=` in the browser) |
| `tools/web/aether-net.js` | browser side of finding a room (WebRTC signalling channel, invite links) |
| `scripts/hud.gd` | race overlay: place, laps, minimap, speedometer, aether meter |
| `scripts/showcase.gd` | the turning car on the menu screens |
| `scripts/mesh_kit.gd` | mesh builder (boxes, cylinders, spheres, rings, smooth lofted shells) |
| `scripts/autotest.gd` | smoke test with screenshots |
| `shaders/` | painted sky, aether glow, glossy car paint |
| `tools/car_lineup.gd` | art check: all eight cars side by side (`-- --lineup`) |
| `fonts/` | Orbitron and Exo 2 (SIL Open Font License) |
| `tools/` | Godot install, smoke test, web export |
