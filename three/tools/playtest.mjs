// Plays the built game in headless Chromium and checks the whole flow: node tools/playtest.mjs
// Menu, keyboard driving, pause, camera and quality keys, a full lap to the results, restart, and
// that no shader is built during the race (those builds are what makes a browser game stutter).
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(execSync('npm root -g').toString().trim() + '/playwright')); }
const root = new URL('../dist/', import.meta.url).pathname, types = { html: 'text/html', js: 'text/javascript', webp: 'image/webp', glb: 'model/gltf-binary', ttf: 'font/ttf' };
const srv = createServer((q, r) => { const f = root + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' }).end(readFileSync(f)); }).listen(0);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 480, height: 270 } });
const errors = [];
let bad = 0;
const ok = (n, v, x = '') => { console.log(v ? 'ok  ' : 'FAIL', n, x); if (!v) bad++; };
p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
p.on('pageerror', (e) => errors.push(e.message));
p.on('response', (r) => r.status() >= 400 && !r.url().includes('favicon') && errors.push(r.status() + ' ' + r.url()));
await p.addInitScript(() => { window.links = 0; const o = WebGL2RenderingContext.prototype.linkProgram; WebGL2RenderingContext.prototype.linkProgram = function (x) { window.links++; return o.call(this, x); }; });
await p.goto(`http://localhost:${srv.address().port}/index.html?manual`);
await p.waitForSelector('#menu:not([hidden])', { timeout: 60000 });
await p.click('[data-team="1"]');
ok('team picked', await p.evaluate(() => game.player.team.name) === 'Skyfire Racing');
await p.click('#start');
const run = (n, draw = 0) => p.evaluate(([n, draw]) => { for (let i = 0; i < n; i++) { game.step(1 / 60); if (draw && i % draw === 0) game.draw(1 / 60, 1); } return { v: game.player.speed, yaw: game.player.yaw, state: game.state, links: window.links, total: game.player.total }; }, [n, draw]);
await run(200, 100);
await p.keyboard.down('KeyW');
const a = await run(150, 50);
ok('W accelerates', a.v > 25, `${(a.v * 3.6).toFixed(0)} km/h`);
const y0 = a.yaw;
await p.keyboard.down('KeyA');
const c = await run(20);
ok('A steers left', c.yaw > y0);
await p.keyboard.up('KeyA'); await p.keyboard.up('KeyW');
await p.keyboard.press('Escape');
ok('Esc pauses', await p.evaluate(() => game.paused && !document.getElementById('panel').hidden));
await p.click('#resume');
await p.keyboard.press('KeyC');
const links = (await run(1)).links;
// drive a whole lap with the AI at the wheel, drawing now and then all round the track
await p.evaluate(() => { game.player.isAuto = true; const s = game.input; game.input = () => {}; const t = game.player.step; game.player.step = function (...x) { if (!this.finished) this.think(1 / 60, game.cars); this.wantDrift = Math.abs(this.steer) > 0.8; return t.apply(this, x); }; window.undo = () => { game.input = s; }; });
let st;
for (let i = 0; i < 60; i++) { st = await run(300, 300); if (st.state === 'done') break; }
ok('race reaches the results', st.state === 'done', await p.evaluate(() => `${document.getElementById('title2').textContent}, lap ${game.player.last.toFixed(1)} s, ${game.cars.filter((x) => x.finished).length} cars home`));
ok('no shader built mid-race', st.links === links, `${st.links - links} built`);
for (const q of [2, 0, 1]) { await p.keyboard.press('KeyL'); await p.evaluate(() => game.draw(1 / 60, 1)); void q; }
await p.click('#again');
await run(260, 130);
ok('restart', await p.evaluate(() => game.state === 'racing' && game.time < 5));
await p.keyboard.press('Escape'); await p.click('#quit');
await p.evaluate(() => game.draw(1 / 60, 1));
ok('back to the menu', await p.evaluate(() => game.demo && !document.getElementById('menu').hidden));
ok('no errors', !errors.length, [...new Set(errors)].slice(0, 4).join('\n'));
await b.close(); srv.close();
process.exit(bad ? 1 : 0);
