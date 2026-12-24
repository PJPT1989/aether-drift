// Screenshots from headless Chromium: node tools/shots.mjs <out dir> [name ...]. The draw loop is
// stopped; the race is stepped by hand and only the pictures asked for are rendered.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(execSync('npm root -g').toString().trim() + '/playwright')); }
const root = new URL('../dist/', import.meta.url).pathname, out = process.argv[2] || '/tmp/adt', only = process.argv.slice(3);
mkdirSync(out, { recursive: true });
const types = { html: 'text/html', js: 'text/javascript', webp: 'image/webp', glb: 'model/gltf-binary', ttf: 'font/ttf' };
const srv = createServer((q, r) => { const f = root + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' }).end(readFileSync(f)); }).listen(0);
const url = `http://localhost:${srv.address().port}/index.html`;
const [W, H] = (process.env.SIZE || '1280x720').split('x').map(Number);
const SHOTS = {      // metres into the lap for the player, seconds of racing before the picture, options
  start: { at: null, secs: 0 }, race: { at: null, secs: 9 }, street: { at: 1500, secs: 4 }, tunnel: { at: 2650, secs: 4 }, conduit: { at: 7250, secs: 4, team: 1 },
  drift: { at: 3560, secs: 3, team: 1, drift: true }, menu: { menu: true }, view: { at: 1500, secs: 1, free: [-14, 7, -30] }, city: { at: 5200, secs: 3, team: 1 }, spike: { menu: true, team: 4 }, wedge: { menu: true, team: 1 },
};
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [n, s] of Object.entries(SHOTS)) {
  if (only.length && !only.includes(n)) continue;
  const p = await b.newPage({ viewport: { width: W, height: H } });
  p.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|swiftshader|ReadPixels/i.test(m.text()))) console.log(`[${n}]`, m.text().slice(0, 1500)); });
  p.on('pageerror', (e) => console.log(`[${n}] PAGE ERROR`, e.message));
  await p.goto(`${url}?manual&auto&q=${process.env.Q || 1}&team=${s.team ?? 0}`);
  await p.waitForFunction(() => !document.getElementById('menu').hidden || /could not/.test(document.getElementById('note').textContent), null, { timeout: 170000 });
  const info = await p.evaluate(async (s) => {
    const g = window.game;
    if (!s.menu) {
      g.start();
      while (g.state === 'countdown' && (s.secs || g.count > 2.9)) g.step(1 / 60);
      if (s.at != null) {
        const me = g.player.place - 1;
        g.cars.forEach((c, k) => { c.place_(s.at - (k - 4) * 13, 3.1 * (k % 2 ? 1 : -1)); c.laps = 0; const i = c.idx, t = g.world.track; c.vel.x = t.T[i * 3] * 45; c.vel.z = t.T[i * 3 + 2] * 45; });
        void me;
      }
      for (let i = 0; i < s.secs * 60; i++) { if (s.drift && i > s.secs * 60 - 50) { const f = g.player.think; g.player.think = function (...a) { f.apply(this, a); this.wantDrift = true; this.steer = Math.sign(this.steer) * 0.9; }; g.step(1 / 60); g.player.think = f; } else g.step(1 / 60); if (i > s.secs * 60 - 60) { g.view.update(1, 1 / 60, g.camera.position, g.world.roadMat, g.cars.indexOf(g.player), true); g.moveCamera(1 / 60); g.fx.update(1 / 60); } }
      if (s.at != null) g.snapCamera(); else if (!s.secs) g.snapCamera();
    }
    if (s.free) { const t = g.world.track, i = g.player.idx, a = t.at(i, s.free[0], s.free[1]), b = t.at(i + 22, 3, 7); g.free = [[a.x, a.y, a.z], [b.x, b.y, b.z], 62]; }
    g.camera.fov = s.menu ? 48 : 74;
    for (let i = 0; i < 2; i++) { g.frame = 5; g.draw(1 / 60, 1); }
    const info = { calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, idx: g.player.idx, kmh: Math.round(g.player.speed * 3.6), counts: g.world.counts };
    return { ...info, png: g.renderer.domElement.toDataURL('image/jpeg', 0.94), hud: g.hud.cv.toDataURL() };
  }, s);
  const { png, hud, ...rest } = info;
  writeFileSync(`${out}/${n}_3d.jpg`, Buffer.from(png.split(',')[1], 'base64'));
  writeFileSync(`${out}/${n}_hud.png`, Buffer.from(hud.split(',')[1], 'base64'));
  execSync(`ffmpeg -v error -y -i ${out}/${n}_3d.jpg -i ${out}/${n}_hud.png -filter_complex "[1][0]scale2ref[h][v];[v][h]overlay" -q:v 2 -update 1 -frames:v 1 ${out}/${n}.jpg`);
  console.log(n, JSON.stringify(rest));
  await p.close();
}
await b.close();
srv.close();
