# History

## 1. The first version (2026-10-12)
> I want to add new game into my gaming section. Game will be called Ned for speed: Aether drift.
> Name will have before Aether work Tokie crossstriked (as a reference). It will be racing Nedd for
> speed like game, but set into Magic The gathering: Aetherdrift set lore. Learn what was the lore of
> that set and put it my game into that visuals. Use Godot engine to build the game, just like my
> previous game. I want there to be at least 6 different tracks to play/race and race tracks will
> have visuals of aetherdrift lore/world.

Petr confirmed the title "Need for Speed: ~~Tokyo~~ Aether Drift" and created this repository.

Lore used (from Wizards' Planeswalker's Guide to Aetherdrift): the Grand Prix starts at nightfall in
Ghirapur on Avishkar (the renamed plane of invention), runs into its rural outskirts, through a
portal to Amonkhet along the revived river, onto an elevated track over Muraganda's primordial
jungle (geysers, volcanoes, giant beasts, a shattered moon), back across Amonkhet's desert and ends
in the heart of Ghirapur; the prize is the Aetherspark. The six tracks follow those legs in order.
Ten teams raced in the story; the game has eight original teams loosely echoing them (aether
ramjets, last year's champions, desert charioteers, automaton pilgrims, haunted racers, rocket
goblins, shark-folk riders, wasteland nomads).

Built: arcade driving with drift that charges aether and a boost, aether orbs, 7 AI racers with
corner-speed look-ahead and gentle catch-up, 3-lap races, Quick Race and a 6-leg Grand Prix with
points, HUD with minimap, menus with a turning car, pause, results, Low/Medium/High quality (the
same three levels as Ashen Depths, browser defaults to Medium and drops to Low once if slow),
keyboard and gamepad, generated sounds. All art is generated from code.

Tested: headless simulation (all 8 cars finish on every track, laps 34-44 s), smoke test screenshots
of every track, web build loaded and raced in headless Chromium. Not yet tuned by a human player.

## 2. Tagline (2026-10-12)
> Put in the title of video game phrase like "Its time for planeswalkers to learn how to drive a
> stick and importance of family"

The title screen now shows "It's time for planeswalkers to learn how to drive a stick, and the
importance of family." under the logo (`Game.TAGLINE`), in gold; the shop's game page shows it too.

## 3. Sharper graphics, better cars and world (2026-10-12)
> I like the tone and visual theme but game we make graphics more sharper, better models of cars, world etc

- Sharper: menus and HUD always draw at the screen's full resolution; the 3D view renders at full
  resolution with 4x anti-aliasing on High and at up to 1080 lines with 2x anti-aliasing on Medium
  (before: Medium drew everything at 1280x720 and scaled it up). 8x anisotropic filtering, road
  textures at 512-1024 px, ground detail at 512 px.
- Cars: rebuilt as smooth lofted bodies in a glossy paint shader that reflects each track's sky,
  with glass cabins, painted wheel arches, head and tail lights, rims with spokes, and each team's
  own parts (ramjets, wings, sun-disc prow, brass hover pod, spines, goblin rocket, shark fin, war-rig cage).
- World: detailed city buildings (shop fronts, set-back tiers, framed windows, balconies, domes and
  turrets), fuller trees and palms, fluted columns, rounded curbs and crash barriers, and more
  detailed arches and landmarks. Distant props and Low quality use lighter versions.

## 4. World events (2026-10-12)
> Lets do one more change, I want "world" in individual races to interact with the race itself. Each
> race should have certain "events" that introduce complications and set backs to the racing cars,
> thus making outcome more rng dependent.

Built `scripts/hazards.gd`: every 15-25 s one of the track's two events fires 170-300 m ahead of a
random racer (the player 40% of the time), with a HUD banner, distance and minimap marker. Twelve
events, two per track (see README). Effects: grip and top-speed zones, aether gain or drain, sideways
gusts, obstacles, blasts and lightning that spin a car once round. AI drivers notice obstacles only
60% of the time per event (and always after hitting one), so results vary from race to race.
Sim test: every car still finishes every track; about 5-8 events and 2-16 spins per race.
Also fixed: the HUD's minimap, speedometer and aether meter never showed (the HUD had zero size).

## 5. Multiplayer with friends and bots (2026-10-13)
> I want to adjust the game now, I want there to be multiplayer option so that this can be played
> with friends and bots

Online rooms (`scripts/net.gd`): a player hosts a room (five-letter code and invite link), friends
join, everyone picks a team, the host picks track, laps and whether bots fill the grid, up to eight
players. Each player's car is simulated on their own computer and sent 20 times a second; the host
runs the bots, the world events (sent as kind + place + seed, so every player builds the same
event) and the results. In the browser the players connect peer to peer with WebRTC; the shop
page's Supabase Realtime channel only carries the connection handshake (`tools/web/aether-net.js`
batches it). On desktop the same code runs over ENet with the host's IP as the code.
Decided without asking: online play rather than split screen on one keyboard (the game lives on a
website, and "friends" usually means each at their own computer); no TURN relay server, so very
strict networks may not connect.
Tests: `tools/net_test.sh` (two Godot processes race a lap and must agree on the results) and two
headless Chromium tabs joining a room through the web build.

Fixes after playtesting:
> enemy racers feel like im driving trhough them, when i should be coliding with them

Cars collided as 2.3 m circles while the bodies are 4.6 m long, so nose-to-tail and diagonal hits
overlapped deeply first. They now collide as boxes turned with each car (`Race._collide_cars`).
> just before world event is announced, game stutters for few seconds

Setting off an event takes a few milliseconds; the freeze was the renderer compiling shaders for
event objects the first time they were drawn (slow in browsers). `Hazards.warm_up` now builds every
event of the track once behind the loading screen, so that happens before the race.

## 6. Longer, twistier tracks with indoor stretches (2026-10-17)
> ok, now make the tracks longer and more "complicated" (more curves etc..), also you can introduce
> slight changes in environment during one track, for example that one part will be "indoor"
> (for example in cave etc...)

All six tracks redrawn as drives of straights and bends (`"layout"` in `tracks.gd`), replacing the
smoothed control points: 3.5-4.6 km instead of 2.1-3.1 km, hairpins, chicanes and esses, laps a
little over a minute. `tools/track_check.py` checks layouts and draws maps. Each track has one
indoor stretch with its own look and light: Ghirapur's aether foundry, a cave through the
Outskirts hill, a temple on the river, a hollow giant log on the Canopy, a royal tomb in the Broken
Sands and an aether conduit under the Heart of Ghirapur. Driving in blends the ambient light, fog
and sun towards the stretch's own; world events, scenery and arches stay out, gusts and lightning
cannot reach cars inside. Minimap shows indoor stretches darker.
Decided without asking: one indoor stretch per track, laps stay at 3 by default.

## 7. Four-minute laps with curving tunnels (2026-10-18)
> make the tracks even larger so that one round is around 4 minutes (that means like 4 times larger
> then now), make sure to make it even more twistier. Each track should have multiple "tunnel" like
> parts and those should also have curves and twists

Layouts are now generated by `tools/track_gen.py` from a style per track (bend radii, straight
lengths, which features: city blocks, esses, chicanes, switchbacks, sweepers) and a seed: the drive
loosely follows a big closed outline, keeps every part of the lap clear of the others (more room
round tunnels), and closes exactly on the start straight. 11.5-15.7 km; the AI lapped in
3:30-3:58. Each track has three or four indoor stretches of 400-800 m with three to five bends
inside: Nightfall foundry, conduit, foundry; Outskirts three caves; River temple, cave, temple;
Canopy four hollow logs; Sands tomb, cave, tomb; Heart conduit, foundry, conduit.
To keep it fast, road, curbs and rails are cut into 300 m pieces and scenery is batched per 400 m
square, each with a view distance, so the parts out of sight are skipped. Props are counted per km,
more landmarks along each lap, terrain resolution follows the track's size. The sim test runs one lap.
Decided without asking: laps stay at 3 by default (a race is about 12 minutes).

## 8. No stutter when a world event is announced (2026-10-19)
> I have noticed that some maps still suffer from "stutters" when event is announced, can that be fixed?

Cause: the browser (WebGL) cannot keep compiled shaders between runs, so the first time an event's
pieces, a lit prop or a particle effect appeared in a new light state (in the headlights, near a
landmark lamp, or after the automatic switch to Low) the game compiled 7-15 shader programs in the
middle of the race. `Hazards.warm_up` now draws, while the race loads, every event of the track,
every particle effect and one hidden copy of every distinct material and mesh format, near and far,
with and without a point light, with glow on and off. Measured in headless Chromium by counting
WebGL `linkProgram` calls: 0-2 compiles during a race instead of 7-15 per event. Loading takes a
moment longer (about 30 extra frames on a real GPU).

## 9. Hills: climbs, drops, crests and dips (2026-10-21)
> Can you adjust maps a little bit "vertically". Meaning introducing various inclines/declines to
> maps in different places

`tools/track_gen.py` now draws each track's height as a run of hills in the track's style: long
climbs and drops (5-10% average, up to about 12%), crests and dips of 3-13 m, level stretches, a
level start straight. Where two parts of the lap run close the plan is redrawn until the ground
between them is no steeper than a bank, and crests stay out of tunnels. The layouts are unchanged.
Climbing per lap went from 11-79 m to 213-349 m (Nightfall 11 to 249 m, River 22 to 213 m).
Cars follow the road but lift off over a crest taken fast and land a little further on (a thud for
the player); the terrain sits a little lower in hollows so it never shows through the road. The sim
test counts lift-offs; the smoke test shoots the biggest climb and drop on every track.
Decided without asking: car speed does not change on slopes (the AI and lap times stay as they were).

## 10. Freeze just before an event banner (2026-10-21)
> global event announcments still lag the game few seconds beforehand
> (first track, most events, the game freezes for a moment before the banner, single player)

Cause: the warm-up while loading drew every event once and then threw it away, and Godot frees a
material's shader together with the last material using it. Each event makes new materials, so on
the first track the aether pipe burst's glowing strip needed 6 shader programs built again in the
browser, in the frame the event was created, before the banner showed. `Hazards._kept` now holds
the warmed-up materials for the whole race. Measured in headless Chromium with only one event kind
firing (new test flag `event=KIND`): pipe burst 6 programs built before, 0 after; thopter swarm and
river surge 0.

## 11. Car twitching after wall crashes (2026-10-24)
> after several seconds/minute, car starts to be "twitching". Not sure if related but happens a lot
> after several crashes to track boundries.

Cause: the crest lift-off from round 9 worked out the car's vertical speed from how much the road
height changed between frames. Scraping along a wall the car's place on the centre line jumps a
little each frame, so the road height jumped by a few centimetres, which read as a steep climb and
threw the car 10-20 cm up again and again. Now the vertical speed comes from the road's own slope
(`Track.slope_at`) times the speed along it, and the car only lifts off above 25 m/s where the road
bends down sharply enough (`Track.crest_at`). Checked with a temporary test that rammed a wall every
six seconds over 5 km of Heart of Ghirapur: many hops before, none after; the sim test still counts 5-8
lift-offs among the eight cars on most tracks.

## 12. Trial in three.js and Blender (2026-12-24)
> can we try to migrate my need for speed game in eshop to three.js/blender game..idea is to
> increase visual quality

Built as a trial next to the Godot game, in `three/`: the first track (same layout and driving
numbers), eight cars, a full race with results. Cars (three bodies; the other five teams borrow one in
their own colours) and the city are modelled and baked in Blender by script. New in the look: a wet
street that mirrors the city and cars, lamp light on the road, lit rooms behind the windows, clear-coat paint,
bloom and speed blur. The other five tracks, Grand Prix, multiplayer and world events are not in it.
Checked: all eight AI cars finish a lap (223-230 s), a full race in headless Chromium without errors
and no shaders built mid-race. The frame rate on a real graphics card was not measured.

## 13. The whole game in three.js, with recorded sound (2026-12-25)
> (chose "Move the whole game" when asked "Move the whole racing game to three.js and Blender?")

> I also want to update my audio quality in the game, go inside folder [audio files] where you can find
> various audio files/samples, find most appropriate ones for this game and use them to improve sound
> quality

The other five tracks, the five missing car bodies, Grand Prix, all twelve world events, the full menus
and online rooms with bots now run in `three/`. The four day tracks got their own look: textured ground
and roads, sun shadows, leafy trees, a river, stone and rock tunnels, all modelled or painted by script.
Engines, tyres, places and events play recordings from Petr's sample folder. The Godot game stays live
until Petr approves the swap. Checked: a full race on every track, a whole Grand Prix and an online race
of two players in headless Chromium, without errors or shaders built mid-race. Not measured: the frame
rate on a real graphics card.

Petr approved the swap the same day ("Replace the live game"): the shop's Aether Drift page now starts the
three.js version. The Godot build stays in the shop repository, unused.
