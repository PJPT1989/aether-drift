// Screenshots from headless Chromium: node tools/shots.mjs <out dir> [shot ...]. The draw loop is
// stopped; the race is stepped by hand and only the pictures asked for are rendered. A shot is
// "track:metres[:key=value...]": secs of racing before it, team, free=across,up,back camera,
// event=kind (t = seconds into it, look=metres to view it from), menu. Q = quality, SIZE = 1280x720, NOHUD=1.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(execSync('npm root -g').toString().trim() + '/playwright')); }
const root = new URL('../dist/', import.meta.url).pathname, out = process.argv[2] || '/tmp/adt';
mkdirSync(out, { recursive: true });
const types = { html: 'text/html', js: 'text/javascript', webp: 'image/webp', glb: 'model/gltf-binary', ttf: 'font/ttf' };
const srv = createServer((q, r) => { const f = root + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' }).end(readFileSync(f)); }).listen(0);
const url = `http://localhost:${srv.address().port}/index.html`;
const [W, H] = (process.env.SIZE || '1280x720').split('x').map(Number);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pages = {};
for (const spec of process.argv.slice(3)) {
  const [tr, at, ...kv] = spec.split(':'), o = Object.fromEntries(kv.map((x) => x.split('='))), team = Number(o.team ?? 0), key = tr;
  let p = pages[key];
  if (!p) {
    p = pages[key] = await b.newPage({ viewport: { width: W, height: H } });
    p.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|swiftshader|ReadPixels|parallel_shader|useProgram/i.test(m.text()))) console.log(`[${spec}]`, m.text().slice(0, 1800)); });
    p.on('pageerror', (e) => console.log(`[${spec}] PAGE ERROR`, e.stack));
    await p.goto(`${url}?manual&auto&track=${tr}&q=${process.env.Q || 1}&team=${team}`);
    await p.waitForFunction(() => window.game?.booted || /could not/.test(document.getElementById('note').textContent), null, { timeout: 110000 });
    const n = await p.evaluate(() => document.getElementById('note').textContent);
    if (/could not/.test(n)) { console.log(n); continue; }
  }
  const info = await p.evaluate(async ([at, o, team]) => {
    const g = window.game, t = g.world.track, ms = performance.now();
    g.free = null; g.team = team; g.demo = false; g.ui.hide(); g.mode = 'quick'; g.laps = 3;
    if (o.menu) { g.newRace({ demo: true }); g.hud.clear(); g.ui[o.menu](o.menu === 'tracks' ? 2 : team); } else {
      g.newRace(); g.hint = 0;
      const r = g.race, secs = Number(o.secs ?? 1.5);
      r.hazards.next = 999;
      if (at !== 'start') {
        while (r.state === 'countdown') g.step(1 / 60);
        r.cars.forEach((c, k) => { c.place_(Number(at) - (k - 4) * 13, t.gridLat(k)); c.laps = 0; const i = c.idx; c.vel.x = t.T[i * 3] * 50; c.vel.z = t.T[i * 3 + 2] * 50; });
        if (o.event) r.hazards.trigger(o.event, g.player, Number(o.ahead ?? 60));
        for (let i = 0; i < (o.event ? Number(o.t ?? 3) : secs) * 60; i++) { if (o.event) { const c = g.player; if (!o.drive) { for (const q of r.cars) { q.vel.x *= 0.97; q.vel.z *= 0.97; } } } g.step(1 / 60); if (i % 2 === 0) { g.view.update(1, 1 / 30, g.camera.position, g.world.roadMat, r.cars.indexOf(g.player), true); g.moveCamera(1 / 30); g.events3d.update(1 / 30, g.camera.position, r.hazards); g.fx.update(1 / 30); } }
      }
      g.snapCamera(); g.msgT = at === 'start' ? 1 : g.msgT;
      if (o.free) { const f = o.free.split(',').map(Number), i = g.player.idx, a = t.at(i + (f[2] || 0) / 2, f[0], f[1]), c = t.at(i + (f[3] ?? 30) / 2, f[4] ?? 0, f[5] ?? 3); g.free = [[a.x, a.y, a.z], [c.x, c.y, c.z], f[6] || 62]; }
      if (o.look) { const e = r.hazards.events[0], a = t.at(e.idx - Number(o.look) / 2, 2, 3), c = t.at(e.idx + 10, 0, 2); g.free = [[a.x, a.y, a.z], [c.x, c.y, c.z], 60]; }
      g.camera.fov = 74;
    }
    for (let i = 0; i < 2; i++) { g.frame = 5; g.draw(1 / 60, 1); }
    return { calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, kmh: Math.round(g.player.speed * 3.6), ms: Math.round(performance.now() - ms), png: g.renderer.domElement.toDataURL('image/jpeg', 0.94), hud: g.hud.cv.toDataURL(), counts: o.counts ? g.world.counts : undefined };
  }, [at, o, team]);
  const name = o.name || spec.replace(/[:=,]/g, '_'), { png, hud, ...rest } = info;
  if (o.menu) await p.screenshot({ path: `${out}/${name}.jpg`, quality: 92, type: 'jpeg' });
  else {
    writeFileSync(`${out}/${name}.jpg`, Buffer.from(png.split(',')[1], 'base64'));
    if (!process.env.NOHUD && !o.free) { writeFileSync(`${out}/_${name}.png`, Buffer.from(hud.split(',')[1], 'base64')); execSync(`ffmpeg -v error -y -i ${out}/${name}.jpg -i ${out}/_${name}.png -filter_complex "[1][0]scale2ref[h][v];[v][h]overlay" -q:v 2 -update 1 -frames:v 1 ${out}/_${name}.jpg && mv ${out}/_${name}.jpg ${out}/${name}.jpg && rm ${out}/_${name}.png`); }
  }
  console.log(name, JSON.stringify(rest));
}
await b.close();
srv.close();
