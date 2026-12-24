// The race overlay, drawn on its own canvas at the screen's full resolution.
export const fmt = (t) => !isFinite(t) || t <= 0 ? '--:--.--' : Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
export const nth = (n) => n + (['th', 'st', 'nd', 'rd'][n] || 'th');
const css = (c, a = 1) => `rgba(${c.map((v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2))).join(',')},${a})`;

export class Hud {
  constructor(canvas, track) {
    this.cv = canvas; this.g = canvas.getContext('2d');
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    const pts = this.pts = [];
    for (let i = 0; i < track.n; i += 6) { const x = track.P[i * 3], z = track.P[i * 3 + 2]; pts.push([x, z]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    this.k = 1 / Math.max(x1 - x0, z1 - z0); this.cx = (x0 + x1) / 2; this.cz = (z0 + z1) / 2;
  }

  size(w, h) { const d = Math.min(window.devicePixelRatio || 1, 2); this.cv.width = w * d; this.cv.height = h * d; this.w = w; this.h = h; this.d = d; }

  text(s, x, y, px, { font = 'Exo2', w = 600, a = 'left', c = '#fff', glow = null } = {}) {
    const g = this.g; g.font = `${w} ${px}px ${font}`; g.textAlign = a; g.fillStyle = c; g.shadowColor = glow || 'rgba(0,0,0,.7)'; g.shadowBlur = glow ? px * 0.5 : 5; g.fillText(s, x, y); g.shadowBlur = 0;
  }

  draw(race) {
    const g = this.g, W = this.w, H = this.h, u = Math.min(W / 1280, H / 720), p = race.player, glow = css(p.team.glow);
    g.setTransform(this.d, 0, 0, this.d, 0, 0);
    g.clearRect(0, 0, W, H);
    const sh = g.createLinearGradient(0, 0, 330 * u, 0); sh.addColorStop(0, 'rgba(4,4,14,.55)'); sh.addColorStop(1, 'rgba(4,4,14,0)');
    g.fillStyle = sh; g.fillRect(0, 0, 330 * u, 330 * u);
    // place and lap
    const x = 34 * u;
    this.text(String(p.place), x, 88 * u, 74 * u, { font: 'Orbitron', w: 800, glow });
    const pw = g.measureText(String(p.place)).width;
    this.text('/ 8', x + pw + 8 * u, 88 * u, 24 * u, { c: 'rgba(255,255,255,.65)' });
    this.text('LAP', x + 152 * u, 52 * u, 13 * u, { c: 'rgba(255,255,255,.6)' });
    this.text(`${Math.min(Math.max(p.laps + 1, 1), race.laps)}/${race.laps}`, x + 152 * u, 84 * u, 30 * u, { font: 'Orbitron', w: 700 });
    this.text(fmt(race.time), x, 120 * u, 20 * u, { font: 'Orbitron', w: 500 });
    this.text('BEST ' + fmt(p.best), x + 152 * u, 119 * u, 13 * u, { c: 'rgba(255,255,255,.6)' });
    [...race.cars].sort((a, b) => a.place - b.place).forEach((c, i) => {
      const y = (150 + i * 21) * u;
      g.fillStyle = css(c.team.glow, c === p ? 1 : 0.75); g.fillRect(x, y - 11 * u, 3 * u, 13 * u);
      this.text(`${i + 1}  ${c.team.name}`, x + 11 * u, y, 13 * u, { w: c === p ? 800 : 500, c: c === p ? '#fff' : 'rgba(255,255,255,.72)' });
    });
    // map
    const s = 175 * u, mx = W - 34 * u - s / 2, my = 34 * u + s / 2, at = (a, b) => [mx + (a - this.cx) * this.k * s, my + (b - this.cz) * this.k * s];
    g.beginPath(); this.pts.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](...at(...q))); g.closePath();
    g.lineJoin = 'round'; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 6 * u; g.stroke(); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2.2 * u; g.stroke();
    for (const c of [...race.cars.filter((q) => q !== p), p]) { const [a, b] = at(c.pos.x, c.pos.z); g.beginPath(); g.arc(a, b, (c === p ? 5.5 : 3.4) * u, 0, 7); g.fillStyle = css(c.team.glow); g.fill(); if (c === p) { g.strokeStyle = '#fff'; g.lineWidth = 2 * u; g.stroke(); } }
    // speedometer: an arc of blades
    const cx = W - 138 * u, cy = H - 122 * u, R = 92 * u, v = Math.abs(p.speed) * 3.6, f = Math.min(1, v / 360);
    for (let i = 0; i < 45; i++) {
      const a = Math.PI * (0.78 + 1.44 * i / 44), on = i / 44 <= f;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.lineTo(cx + Math.cos(a) * (R - (i % 11 ? 11 : 18) * u), cy + Math.sin(a) * (R - (i % 11 ? 11 : 18) * u));
      g.lineWidth = 3.4 * u; g.strokeStyle = on ? (i > 36 ? '#ff5a3c' : glow) : 'rgba(255,255,255,.18)'; g.shadowColor = glow; g.shadowBlur = on ? 9 * u : 0; g.stroke();
    }
    g.shadowBlur = 0;
    this.text(String(Math.round(v)), cx, cy + 14 * u, 50 * u, { font: 'Orbitron', w: 700, a: 'center' });
    this.text('KM/H', cx, cy + 36 * u, 12 * u, { a: 'center', c: 'rgba(255,255,255,.6)' });
    // aether
    const bw = 200 * u, bx = cx - bw / 2, by = H - 42 * u, n = 20;
    for (let i = 0; i < n; i++) { const on = p.aether * n > i; g.fillStyle = on ? glow : 'rgba(255,255,255,.15)'; g.shadowColor = glow; g.shadowBlur = on ? 8 * u : 0; g.beginPath(); const q = bx + i * bw / n, sk = 4 * u; g.moveTo(q + sk, by); g.lineTo(q + sk + bw / n - 3 * u, by); g.lineTo(q + bw / n - 3 * u, by + 10 * u); g.lineTo(q, by + 10 * u); g.fill(); }
    g.shadowBlur = 0;
    this.text(p.boosting ? 'BOOST' : p.drifting ? 'DRIFT' : 'AETHER', cx, by + 26 * u, 11 * u, { a: 'center', c: p.boosting || p.drifting ? glow : 'rgba(255,255,255,.6)', w: 700 });
    if (race.msgT > 0) this.text(race.msg, W / 2, H * 0.30, (race.msg.length < 4 ? 120 : 54) * u, { font: 'Orbitron', w: 800, a: 'center', glow });
    if (p.wrongWay > 1) this.text('WRONG WAY', W / 2, H * 0.42, 40 * u, { font: 'Orbitron', w: 800, a: 'center', c: '#ff6a4a' });
    if (race.hint > 0) this.text('W A S D or arrows to drive   |   SPACE drift   |   SHIFT boost   |   C camera   |   L graphics   |   Esc pause', W / 2, H - 22 * u, 13 * u, { a: 'center', c: `rgba(255,255,255,${Math.min(0.8, race.hint / 2)})` });
  }

  clear() { this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.clearRect(0, 0, this.cv.width, this.cv.height); }
}
