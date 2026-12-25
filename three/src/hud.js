// The race overlay, drawn on its own canvas at the screen's full resolution.
export const fmt = (t) => !isFinite(t) || t <= 0 ? '--:--.--' : Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
export const nth = (n) => n + (['th', 'st', 'nd', 'rd'][n] || 'th');
export const css = (c, a = 1) => `rgba(${c.map((v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2))).join(',')},${a})`;

export class Hud {
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d'); }

  setTrack(track) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    this.pts = [];
    for (let i = 0; i < track.n; i += 6) { const x = track.P[i * 3], z = track.P[i * 3 + 2]; this.pts.push([x, z, track.isIndoor(i)]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    this.k = 1 / Math.max(x1 - x0, z1 - z0); this.cx = (x0 + x1) / 2; this.cz = (z0 + z1) / 2;
  }

  size(w, h) { const d = Math.min(window.devicePixelRatio || 1, 2); this.cv.width = w * d; this.cv.height = h * d; this.w = w; this.h = h; this.d = d; }

  text(s, x, y, px, { font = 'Exo2', w = 600, a = 'left', c = '#fff', glow = null } = {}) {
    const g = this.g; g.font = `${w} ${px}px ${font}`; g.textAlign = a; g.fillStyle = c; g.shadowColor = glow || 'rgba(0,0,0,.75)'; g.shadowBlur = glow ? px * 0.5 : 5; g.fillText(s, x, y); g.shadowBlur = 0;
  }

  draw({ race, msg, msgT, hint, note }) {
    const g = this.g, W = this.w, H = this.h, u = Math.min(W / 1280, H / 720), p = race.player, glow = css(p.team.glow), hz = race.hazards, N = race.cars.length;
    g.setTransform(this.d, 0, 0, this.d, 0, 0);
    g.clearRect(0, 0, W, H);
    // soft shades behind the numbers, so they read on bright tracks too
    const shade = (x, y, r, a) => { const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, `rgba(4,4,14,${a * (this.day ? 0.62 : 1)})`); s.addColorStop(1, 'rgba(4,4,14,0)'); g.fillStyle = s; g.fillRect(x - r, y - r, r * 2, r * 2); };
    shade(60 * u, 130 * u, 340 * u, 0.62); shade(W - 120 * u, 120 * u, 210 * u, 0.42); shade(W - 138 * u, H - 100 * u, 230 * u, 0.6);
    // place and lap
    const x = 34 * u;
    this.text(String(p.place), x, 88 * u, 74 * u, { font: 'Orbitron', w: 800, glow });
    g.font = `800 ${74 * u}px Orbitron`;
    const pw = g.measureText(String(p.place)).width;
    this.text(`/ ${N}`, x + pw + 8 * u, 88 * u, 24 * u, { c: 'rgba(255,255,255,.7)' });
    this.text('LAP', x + 152 * u, 52 * u, 13 * u, { c: 'rgba(255,255,255,.7)' });
    this.text(`${Math.min(Math.max(p.laps + 1, 1), race.laps)}/${race.laps}`, x + 152 * u, 84 * u, 30 * u, { font: 'Orbitron', w: 700 });
    this.text(fmt(race.time), x, 120 * u, 20 * u, { font: 'Orbitron', w: 500 });
    this.text('BEST ' + fmt(p.best), x + 152 * u, 119 * u, 13 * u, { c: 'rgba(255,255,255,.7)' });
    [...race.cars].sort((a, b) => a.place - b.place).forEach((c, i) => {
      const y = (150 + i * 21) * u;
      g.fillStyle = css(c.team.glow, c === p ? 1 : 0.8); g.fillRect(x, y - 11 * u, 3 * u, 13 * u);
      this.text(`${i + 1}  ${c.driver || c.team.name}`, x + 11 * u, y, 13 * u, { w: c === p ? 800 : c.driver ? 700 : 500, c: c === p ? '#fff' : c.driver ? '#ffe2b8' : 'rgba(255,255,255,.8)' });
    });
    // map, tunnels darker
    const s = 175 * u, mx = W - 34 * u - s / 2, my = 34 * u + s / 2, at = (a, b) => [mx + (a - this.cx) * this.k * s, my + (b - this.cz) * this.k * s];
    const path = (test) => { g.beginPath(); this.pts.forEach((q, i) => { const n = this.pts[(i + 1) % this.pts.length]; if (!test || test(q)) { g.moveTo(...at(q[0], q[1])); g.lineTo(...at(n[0], n[1])); } }); };
    g.lineCap = 'round'; path(); g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 6 * u; g.stroke();
    path((q) => !q[2]); g.strokeStyle = 'rgba(255,255,255,.92)'; g.lineWidth = 2.4 * u; g.stroke();
    path((q) => q[2]); g.strokeStyle = 'rgba(150,160,190,.6)'; g.stroke(); g.lineCap = 'butt';
    const beat = 0.6 + 0.4 * Math.sin(performance.now() / 130);
    for (const q of hz.markers()) { const [a, b] = at(q.x, q.z); g.beginPath(); g.moveTo(a, b - 7 * u); g.lineTo(a + 6.5 * u, b + 5 * u); g.lineTo(a - 6.5 * u, b + 5 * u); g.closePath(); g.fillStyle = `rgba(255,90,40,${beat})`; g.fill(); }
    for (const c of [...race.cars.filter((q) => q !== p), p]) { const [a, b] = at(c.pos.x, c.pos.z); g.beginPath(); g.arc(a, b, (c === p ? 5.5 : 3.6) * u, 0, 7); g.fillStyle = css(c.team.glow); g.fill(); if (c === p || c.driver) { g.strokeStyle = '#fff'; g.lineWidth = (c === p ? 2 : 1.2) * u; g.stroke(); } }
    // speedometer: an arc of blades
    const cx = W - 138 * u, cy = H - 122 * u, R = 92 * u, v = Math.abs(p.speed) * 3.6, f = Math.min(1, v / 360);
    for (let i = 0; i < 45; i++) {
      const a = Math.PI * (0.78 + 1.44 * i / 44), on = i / 44 <= f;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.lineTo(cx + Math.cos(a) * (R - (i % 11 ? 11 : 18) * u), cy + Math.sin(a) * (R - (i % 11 ? 11 : 18) * u));
      g.lineWidth = 3.4 * u; g.strokeStyle = on ? (i > 36 ? '#ff5a3c' : glow) : 'rgba(255,255,255,.22)'; g.shadowColor = glow; g.shadowBlur = on ? 9 * u : 0; g.stroke();
    }
    g.shadowBlur = 0;
    this.text(String(Math.round(v)), cx, cy + 14 * u, 50 * u, { font: 'Orbitron', w: 700, a: 'center' });
    this.text('KM/H', cx, cy + 36 * u, 12 * u, { a: 'center', c: 'rgba(255,255,255,.7)' });
    // aether
    const bw = 200 * u, bx = cx - bw / 2, by = H - 42 * u, n = 20;
    for (let i = 0; i < n; i++) { const on = p.aether * n > i; g.fillStyle = on ? glow : 'rgba(255,255,255,.18)'; g.shadowColor = glow; g.shadowBlur = on ? 8 * u : 0; g.beginPath(); const q = bx + i * bw / n, sk = 4 * u; g.moveTo(q + sk, by); g.lineTo(q + sk + bw / n - 3 * u, by); g.lineTo(q + bw / n - 3 * u, by + 10 * u); g.lineTo(q, by + 10 * u); g.fill(); }
    g.shadowBlur = 0;
    this.text(p.boosting ? 'BOOST' : p.drifting ? 'DRIFT' : 'AETHER', cx, by + 26 * u, 11 * u, { a: 'center', c: p.boosting || p.drifting ? glow : 'rgba(255,255,255,.7)', w: 700 });
    // world events
    if (hz.banner && hz.bannerT > 0) {
      const a = Math.min(1, hz.bannerT * 2, (3.2 - hz.bannerT) * 5), y = 92 * u;
      const s2 = g.createLinearGradient(W / 2 - 330 * u, 0, W / 2 + 330 * u, 0); s2.addColorStop(0, 'rgba(60,10,0,0)'); s2.addColorStop(0.5, `rgba(60,10,0,${0.72 * a})`); s2.addColorStop(1, 'rgba(60,10,0,0)');
      g.fillStyle = s2; g.fillRect(W / 2 - 330 * u, y - 38 * u, 660 * u, 74 * u);
      g.globalAlpha = a;
      this.text(hz.banner.title, W / 2, y, 28 * u, { font: 'Orbitron', w: 800, a: 'center', c: '#ffb37a' });
      this.text(hz.banner.hint, W / 2, y + 24 * u, 15 * u, { a: 'center' });
      g.globalAlpha = 1;
    } else { const d = hz.ahead(p); if (d >= 0 && !p.finished) this.text(`EVENT IN ${Math.round(d / 10) * 10} M`, W / 2, 66 * u, 18 * u, { font: 'Orbitron', w: 700, a: 'center', c: `rgba(255,170,110,${0.6 + 0.4 * beat})` }); }
    if (msgT > 0) this.text(msg, W / 2, H * 0.34, (msg.length < 4 ? 120 : 50) * u, { font: 'Orbitron', w: 800, a: 'center', glow });
    if (note) this.text(note, W / 2, H * 0.42, 20 * u, { a: 'center' });
    if (p.wrongWay > 1) this.text('WRONG WAY', W / 2, H * 0.48, 40 * u, { font: 'Orbitron', w: 800, a: 'center', c: '#ff6a4a' });
    if (hint > 0) { const a = Math.min(1, hint / 2); g.fillStyle = `rgba(4,4,14,${0.5 * a})`; g.fillRect(W / 2 - 400 * u, H - 40 * u, 800 * u, 28 * u); this.text('W A S D or arrows to drive   |   SPACE drift   |   SHIFT boost   |   C camera   |   L graphics   |   M sound   |   Esc menu', W / 2, H - 21 * u, 13 * u, { a: 'center', c: `rgba(255,255,255,${a})` }); }
  }

  clear() { this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.clearRect(0, 0, this.cv.width, this.cv.height); }
}
