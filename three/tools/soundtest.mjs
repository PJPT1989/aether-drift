// Renders the sound of a race without playing or drawing it: node tools/soundtest.mjs <dir> [track 0-5] [seconds]
// The AI drives the player's car; both world events are set off, and drifts, boosts, crashes and
// a tunnel are included. Saves <dir>/track<n>.wav and checks that nothing is silent, clipped or missing.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(execSync('npm root -g').toString().trim() + '/playwright')); }
const [dir = '/tmp/ad-sound', only, secs = 45] = process.argv.slice(2), root = new URL('..', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const js = (await build({ stdin: { contents: `export * from './src/track.js'; export * from './src/race.js'; export * from './src/audio.js';`, resolveDir: root }, bundle: true, format: 'iife', globalName: 'G', write: false, loader: { '.json': 'json' } })).outputFiles[0].text;
const srv = createServer((q, r) => { const f = root + 'public' + q.url.split('?')[0]; if (q.url === '/') r.writeHead(200, { 'content-type': 'text/html' }).end('<!DOCTYPE html>'); else if (existsSync(f)) r.writeHead(200).end(readFileSync(f)); else r.writeHead(404).end(); }).listen(0);
const b = await chromium.launch();
let bad = 0;

async function render(n) {
  const p = await b.newPage(), errors = [];
  p.on('console', (m) => ['warning', 'error'].includes(m.type()) && !m.text().includes('favicon') && errors.push(m.text().slice(0, 200)));
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:${srv.address().port}/`);
  await p.addScriptTag({ content: js });
  const out = await p.evaluate(async ([n, secs]) => {
    let seed = 7; Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const ctx = new OfflineAudioContext(2, 44100 * secs, 44100);
    window.AudioContext = function () { return ctx; };
    const a = new G.Audio(), track = new G.Track(n), log = [], st = track.indoor[0];
    a.start();
    const place = (pos) => { const c = race.player, x = pos.x - c.pos.x, z = pos.z - c.pos.z, d = Math.hypot(x, z); return { dist: d, pan: d > 1 ? (x * Math.cos(c.yaw) - z * Math.sin(c.yaw)) / d : 0 }; };
    const emit = (name, d) => {
      if (['event', 'results', 'strike'].includes(name)) return;
      if (name === 'blast') d = { kind: d.e.kind, ...place(d.pos) }; else if (name === 'thud') d = place(d); else if (name === 'bolt') d = place(d.pos); else if (name === 'orb' && d !== race.player) return;
      if (name !== 'hit') log.push(`${ctx.currentTime.toFixed(1)} ${name}${d?.kind ? ' ' + d.kind : ''}`);
      a.event(name, d);
    };
    const race = new G.Race(track, { laps: 1, emit });
    race.hazards.next = 1e9;
    const p = race.player, ev = track.def.events;
    a.update(p, false, false, {});
    await Promise.all([...Object.values(a.buffers)]);
    const drive = (c, dt) => { c.think(dt, race.cars, race.hazards.dangers()); c.wantDrift = Math.abs(c.steer) > 0.5; c.wantBoost = T > 16 && T < 19; if (T > 25 && T < 25.6) c.steer = 1; };
    let T = 0, jumped = false;
    const levels = [];
    const step = () => {
      for (let i = 0; i < 2; i++) race.step(1 / 60, drive);
      if (T > 11 && race.hazards.fired === 0) race.hazards.trigger(ev[0], p, 150);
      if (T > 27 && race.hazards.fired === 1) race.hazards.trigger(ev[1], p, 150);
      if (T > 36 && !jumped) { jumped = true; const i = (st.i0 - 40 + track.n) % track.n; for (const c of race.cars) { const back = c.total - p.total; if (Math.abs(back) < 150) { c.place_(track.length * i / track.n + back, c.lat); c.vel.x = track.T[i * 3] * 55; c.vel.z = track.T[i * 3 + 2] * 55; c.speed = 55; } } }
      const rivals = race.cars.filter((c) => c !== p).map((c) => ({ ...place(c.pos), speed: c.speed, boosting: c.boosting })).sort((x, y) => x.dist - y.dist).slice(0, 3);
      const q = track.insideOf[p.idx];
      a.update(p, race.state !== 'countdown', false, { inside: track.inside[p.idx], kind: q >= 0 ? track.indoor[q].kind : '', track: n, storm: race.hazards.fog > 1 ? 1 : 0, rivals, menu: false });
      if (Math.round(T * 30) % 30 === 0) levels.push([T.toFixed(0), (p.speed * 3.6).toFixed(0), a.gear + 1, a.crank.toFixed(0), track.inside[p.idx].toFixed(1)]);
    };
    for (let k = 1; k < secs * 30; k++) ctx.suspend(k / 30).then(async () => { T = k / 30; step(); for (let q = 0; q < 6; q++) await null; ctx.resume(); });
    const buf = await ctx.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1), pcm = new Int16Array(L.length * 2);
    let peak = 0;
    for (let i = 0; i < L.length; i++) { peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); pcm[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767; pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
    const rms = []; for (let s = 0; s < secs; s++) { let e = 0; for (let i = s * 44100; i < (s + 1) * 44100; i++) e += L[i] * L[i]; rms.push(Math.round(10 * Math.log10(e / 44100 + 1e-10))); }
    let bin = ''; const u = new Uint8Array(pcm.buffer); for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode(...u.subarray(i, i + 32768));
    return { name: track.def.name, pcm: btoa(bin), peak, rms, log, levels, files: Object.keys(a.buffers).length };
  }, [n, Number(secs)]);
  const pcm = Buffer.from(out.pcm, 'base64'), h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(44100, 24); h.writeUInt32LE(176400, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  writeFileSync(`${dir}/track${n}.wav`, Buffer.concat([h, pcm]));
  const quiet = out.rms.filter((x) => x < -45).length, good = !errors.length && !quiet && out.peak < 1;
  if (!good) bad++;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${n} ${out.name}: ${out.files} files, peak ${out.peak.toFixed(2)}, loudness by second ${out.rms.join(' ')}\n     ${out.log.join(', ')}\n     t:km/h:gear:revs:inside ${out.levels.map((l) => l.join(':')).join(' ')}${errors.length ? '\n     ' + [...new Set(errors)].join('\n     ') : ''}`);
  await p.close();
}
for (const n of only === undefined ? [0, 1, 2, 3, 4, 5] : [Number(only)]) await render(n);
await b.close(); srv.close();
process.exit(bad ? 1 : 0);
