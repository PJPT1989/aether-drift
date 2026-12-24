// Engine, tyres, wind and signals, all synthesised; nothing to download.
export class Audio {
  constructor() { this.on = true; this.ctx = null; }

  start() {
    if (this.ctx) return;
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.out = c.createGain(); this.out.gain.value = 0.5; this.out.connect(c.destination);
    const lp = this.lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
    this.eg = c.createGain(); this.eg.gain.value = 0; lp.connect(this.eg).connect(this.out);
    this.osc = [['sawtooth', 1, 0.5], ['sawtooth', 1.007, 0.4], ['square', 0.5, 0.35], ['triangle', 2.01, 0.25]].map(([t, k, g]) => {
      const o = c.createOscillator(), a = c.createGain(); o.type = t; a.gain.value = g; o.connect(a).connect(lp); o.start(); return [o, k];
    });
    const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.buf = b;
    const noise = (type, f, q) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; s.connect(fl).connect(g).connect(this.out); s.start(); return [fl, g]; };
    this.wind = noise('bandpass', 500, 0.6); this.skid = noise('bandpass', 1900, 3); this.jet = noise('bandpass', 260, 0.9);
  }

  update(car, racing, paused) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.abs(car.speed) / 74, set = (p, x, k = 0.05) => p.setTargetAtTime(x, t, k);
    const gear = Math.min(5, Math.floor(v * 5.2)), rev = 0.35 + (v * 5.2 - gear) * 0.5 + gear * 0.05 + car.throttle * 0.05;
    for (const [o, k] of this.osc) set(o.frequency, 150 * rev * k, 0.04);
    set(this.lp.frequency, 260 + 1500 * rev * (0.4 + car.throttle * 0.6));
    set(this.eg.gain, paused || !racing && car.speed < 1 ? 0.03 : 0.12 + car.throttle * 0.08);
    set(this.wind[1].gain, paused ? 0 : v * v * 0.16); set(this.wind[0].frequency, 350 + v * 700);
    set(this.skid[1].gain, !paused && (car.drifting || Math.abs(car.slip) > 5) && car.air < 0.1 ? 0.16 : 0, 0.06);
    set(this.jet[1].gain, !paused && car.boosting ? 0.5 : 0, 0.08);
    this.out.gain.value = this.on ? 0.5 : 0;
  }

  tone(f, len, type = 'triangle', g = 0.3, to = f) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), a = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
    a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(a).connect(this.out); o.start(t); o.stop(t + len);
  }

  hit(k) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), a = this.ctx.createGain();
    s.buffer = this.buf; f.type = 'lowpass'; f.frequency.value = 900;
    a.gain.setValueAtTime(Math.min(0.9, k), t); a.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    s.connect(f).connect(a).connect(this.out); s.start(t, Math.random()); s.stop(t + 0.4);
  }
}
