// Races one lap of every track with eight AI cars and world events, without drawing:
// node tools/simtest.mjs [track 0-5]. Every car must finish. The tracks run side by side.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
if (process.argv[2] === undefined) {
  const codes = await Promise.all([0, 1, 2, 3, 4, 5].map((t) => new Promise((ok) => spawn(process.execPath, [process.argv[1], t], { stdio: 'inherit' }).on('close', ok))));
  console.log(codes.some(Boolean) ? 'SIMTEST FAILED' : 'SIMTEST passed');
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const r = await build({ stdin: { contents: `export * from './src/track.js'; export * from './src/race.js';`, resolveDir: new URL('..', import.meta.url).pathname }, bundle: true, format: 'esm', write: false, loader: { '.json': 'json' } });
const { Track, Race } = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'));
const track = new Track(Number(process.argv[2])), seen = {};
const race = new Race(track, { laps: 1, emit: (n, d) => { if (n === 'begin') seen[d.kind] = (seen[d.kind] || 0) + 1; } });
let walls = 0, lifts = 0, stuck = 0, steps = 0;
const last = new Map();
while (steps < 60 * 420 && race.cars.some((c) => !c.finished)) {
  const air = race.cars.map((c) => c.air);
  race.step(1 / 60);
  race.cars.forEach((c, k) => { if (c.wallHit > 6) walls++; if (air[k] <= 0.3 && c.air > 0.3) lifts++; });
  if (++steps % 600 === 0) for (const c of race.cars) { if (last.has(c) && c.total - last.get(c) < 50 && !c.finished) stuck++; last.set(c, c.total); }
}
const t = race.cars.filter((c) => c.finished).map((c) => c.finishTime);
console.log(`${track.index} ${track.def.name.padEnd(26)} ${track.length.toFixed(0)} m, laps ${Math.min(...t).toFixed(1)}-${Math.max(...t).toFixed(1)} s, wall hits ${walls}, stuck ${stuck}, lift-offs ${lifts}, spins ${race.hazards.spins}, events ${JSON.stringify(seen)}, finished ${t.length}/8`);
process.exit(t.length === 8 ? 0 : 1);
