// Plays the built game in headless Chromium: node tools/playtest.mjs [race|gp|net]
//   race  menus, keyboard driving, pause, camera and quality keys, a full race with every event
//         kind of the track, results and restart; no shader may be built during the race (those
//         builds are what makes a browser game stutter)
//   gp    a whole Grand Prix, one lap a leg, to the final standings
//   net   a host and a guest in two tabs with bots; both must end with the same results
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(execSync('npm root -g').toString().trim() + '/playwright')); }
const root = new URL('../dist/', import.meta.url).pathname, types = { html: 'text/html', js: 'text/javascript', webp: 'image/webp', glb: 'model/gltf-binary', ttf: 'font/ttf', mp3: 'audio/mpeg' };
const srv = createServer((q, r) => { const f = root + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' }).end(readFileSync(f)); }).listen(0);
const mode = process.argv[2] || 'race', base = `http://localhost:${srv.address().port}/index.html`;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
const ctx = await b.newContext({ viewport: { width: 480, height: 270 } }), errors = [];
let bad = 0;
const ok = (n, v, x = '') => { console.log(v ? 'ok  ' : 'FAIL', n, x); if (!v) bad++; };
const open = async (query, name = '') => {
  const p = await ctx.newPage();
  p.on('console', (m) => m.type() === 'error' && errors.push(name + m.text().slice(0, 300)));
  p.on('pageerror', (e) => errors.push(name + e.stack));
  p.on('response', (r) => r.status() >= 400 && !r.url().includes('favicon') && errors.push(r.status() + ' ' + r.url()));
  await p.addInitScript(() => { window.links = 0; const o = WebGL2RenderingContext.prototype.linkProgram; WebGL2RenderingContext.prototype.linkProgram = function (x) { window.links++; return o.call(this, x); }; });
  await p.goto(base + query);
  await p.waitForFunction(() => window.game?.booted, null, { timeout: 100000 });
  return p;
};
const click = (p, act, v) => p.click(`[data-act="${act}"]${v === undefined ? '' : `[data-v="${v}"]`}`);
const ready = (p) => p.waitForFunction(() => !game.busy && !game.demo && document.getElementById('loading').hidden, null, { timeout: 60000 });
const run = (p, n, draw = 0) => p.evaluate(([n, draw]) => { for (let i = 0; i < n && game.race.state !== 'done'; i++) { game.step(1 / 60); if (draw && i % draw === 0) game.draw(1 / 60, 1); } return { v: game.player.speed, yaw: game.player.yaw, state: game.race.state, links: window.links }; }, [n, draw]);

if (mode === 'race') {
  const p = await open('?manual&q=1&laps=1&track=' + (process.env.TRACK || 1));
  await click(p, 'quick'); await click(p, 'track', process.env.TRACK || 1); await click(p, 'teams'); await click(p, 'team', 5);
  ok('team picked', await p.evaluate(() => game.player.team.name) === 'Rocket Rabble');
  await click(p, 'race'); await ready(p);
  await run(p, 220, 100);
  await p.keyboard.down('KeyW');
  const a = await run(p, 150, 50);
  ok('W accelerates', a.v > 25, `${(a.v * 3.6).toFixed(0)} km/h`);
  await p.keyboard.down('KeyA');
  const c = await run(p, 20);
  ok('A steers left', c.yaw > a.yaw);
  await p.keyboard.up('KeyA'); await p.keyboard.up('KeyW');
  await p.keyboard.press('Escape');
  ok('Esc pauses', await p.evaluate(() => game.paused && game.ui.name === 'pause'));
  await click(p, 'resume');
  ok('resume', await p.evaluate(() => !game.paused && !game.ui.name));
  await p.keyboard.press('KeyC');
  const links = (await run(p, 1, 1)).links;
  let st;
  await p.evaluate(() => { window.known = new Set(game.renderer.info.programs.map((x) => x.id)); });
  await p.evaluate(() => { window.autoStep = game.race.step; const o = game.race.step.bind(game.race); game.race.step = (dt) => o(dt, null); });
  for (let i = 0; i < 80; i++) { await p.evaluate((i) => { const k = game.world.track.def.events; if (i % 4 === 1) game.race.hazards.trigger(k[(i >> 2) % 2], game.player, 90); }, i); st = await run(p, 300, 300); if (st.state === 'done') break; }
  await run(p, 1);
  ok('race reaches the results', st.state === 'done', await p.evaluate(() => `${document.querySelector('h2')?.textContent}, ${game.race.cars.filter((x) => x.finished).length} cars home`));
  ok('no shader built mid-race', st.links === links, `${st.links - links} built ` + await p.evaluate(() => game.renderer.info.programs.filter((x) => !known.has(x.id)).map((x) => x.name + ' ' + x.cacheKey.slice(-160)).join('\n')));
  for (let i = 0; i < 3; i++) { await p.keyboard.press('KeyL'); await p.evaluate(() => game.draw(1 / 60, 1)); }
  await click(p, 'restart'); await run(p, 260, 130);
  ok('restart', await p.evaluate(() => game.race.state === 'racing' && game.race.time < 5));
  await p.keyboard.press('Escape'); await click(p, 'quit');
  ok('back to the menu', await p.evaluate(() => { game.draw(1 / 60, 1); return game.demo && game.ui.name === 'title'; }));
} else if (mode === 'gp') {
  const p = await open('?manual&auto&q=0&laps=1');
  await click(p, 'gp'); await click(p, 'team', 2); await click(p, 'race');
  for (let leg = 0; leg < 6; leg++) {
    await ready(p);
    for (let i = 0; i < 60; i++) if ((await run(p, 1500, 1500)).state === 'done') break;
    ok(`leg ${leg + 1}`, await p.evaluate((l) => game.ui.name === 'results' && game.world.track.index === l, leg), await p.evaluate(() => document.querySelector('h2').textContent));
    await click(p, 'standings');
    if (leg < 5) await click(p, 'leg');
  }
  ok('final standings', await p.evaluate(() => /Aetherspark|over/.test(document.querySelector('h2').textContent)), await p.evaluate(() => document.querySelector('h2').textContent + ' ' + game.gp.points));
  ok('points add up', await p.evaluate(() => game.gp.points.reduce((a, c) => a + c)) === 39 * 6, await p.evaluate(() => game.gp.points.reduce((a, c) => a + c)));
  await click(p, 'quit');
  ok('memory given back', await p.evaluate(() => game.renderer.info.memory.geometries) < 900, await p.evaluate(() => JSON.stringify(game.renderer.info.memory)));
} else {
  const code = 'TEST' + Math.floor(Math.random() * 9);
  // the browser draws slowly without a graphics card: time runs from a timer, few pictures
  const [h, g] = await Promise.all([open(`?manual&q=0&aenet=host=${code},start=2,laps=1,bot`, 'host: '), open(`?manual&q=0&aenet=join=${code},bot`, 'guest: ')]);
  for (const p of [h, g]) await p.evaluate(() => { let last = performance.now(); setInterval(() => { const n = performance.now(); if (!game.busy && !game.demo) game.run(Math.min(0.5, (n - last) / 1000)); last = n; }, 30); });
  for (const [n, p] of [['host', h], ['guest', g]]) await p.waitForFunction(() => game.race && !game.demo && game.race.state === 'racing', null, { timeout: 60000 }).then(() => ok(n + ' is racing', true), async () => ok(n + ' is racing', false, await p.evaluate(() => game.net.status + ' ' + game.ui.name + ' ' + game.race.state)));
  await new Promise((r) => setTimeout(r, 12000));
  const pos = (p) => p.evaluate(() => ({ t: game.race.time, id: game.net.id, cars: game.race.cars.map((c) => [c.team.name, Math.round(c.total)]) }));
  const [x, y] = await Promise.all([pos(h), pos(g)]);
  ok('both see the same cars', x.cars.length === 8 && y.cars.every((c, i) => c[0] === x.cars[i][0] && Math.abs(c[1] - x.cars[i][1]) < 40), JSON.stringify([x, y]));
  // put everyone near the finish instead of driving four minutes
  for (const p of [h, g]) await p.evaluate(() => { const t = game.world.track; game.race.cars.forEach((c, k) => { if (!c.remote) { c.place_(t.length - 500 - k * 14, t.gridLat(k)); c.laps = 0; const i = c.idx; c.vel.x = t.T[i * 3] * 40; c.vel.z = t.T[i * 3 + 2] * 40; } }); });
  for (const p of [h, g]) await p.waitForFunction(() => game.ui.name === 'results', null, { timeout: 70000 }).catch(() => {});
  const res = (p) => p.evaluate(() => JSON.stringify(game.last_?.map((r) => [r.place, r.team, r.time.toFixed(2), r.driver])));
  const [ra, rb] = [await res(h), await res(g)];
  ok('same results', ra && ra === rb, `${ra}\n${rb}`);
  await click(h, 'room').catch(() => ok('back to the room', false));
  await g.waitForFunction(() => game.ui.name === 'lobby', null, { timeout: 15000 }).then(() => ok('guest is back in the room', true), () => ok('guest is back in the room', false));
  await click(h, 'back');
  await g.waitForFunction(() => game.ui.name === 'mp', null, { timeout: 15000 }).then(() => ok('guest hears the host leave', true), () => ok('guest hears the host leave', false));
}
ok('no errors', !errors.length, [...new Set(errors)].slice(0, 6).join('\n'));
await b.close(); srv.close();
process.exit(bad ? 1 : 0);
