// Races one lap with eight AI cars without drawing: node tools/simtest.mjs (needs npm i).
import { build } from 'esbuild';
const r = await build({ stdin: { contents: `export * from './src/track.js'; export * from './src/car.js'; export * from './src/teams.js';`, resolveDir: new URL('..', import.meta.url).pathname }, bundle: true, format: 'esm', write: false, loader: { '.json': 'json' } });
const { Track, Car, collide, TEAMS } = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'));
const track = new Track();
console.log('length', track.length.toFixed(1), 'm, indoor', track.indoor.map((s) => s.kind).join(', '));
const cars = TEAMS.map((t, k) => { const c = new Car(track, t, false); c.place_(-12 - k * 8, 3.1 * (k % 2 ? 1 : -1)); c.skill = 0.9 + 0.012 * ((k * 5) % 8); return c; });
let now = 0, walls = 0, lifts = 0;
while (now < 400 && cars.some((c) => !c.finished)) {
  now += 1 / 60;
  for (const c of cars) { c.think(1 / 60, cars); const a = c.air; c.step(1 / 60, true, now, 1); if (c.wallHit > 6) walls++; if (a <= 0.3 && c.air > 0.3) lifts++; }
  collide(cars);
}
for (const c of [...cars].sort((a, b) => a.finishTime - b.finishTime)) console.log(c.team.name.padEnd(20), c.finished ? c.last.toFixed(1) + ' s' : 'DID NOT FINISH at ' + (c.total / track.length).toFixed(2));
console.log('wall hits', walls, 'lift-offs', lifts);
process.exit(cars.every((c) => c.finished) ? 0 : 1);
