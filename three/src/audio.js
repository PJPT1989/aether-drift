// The game's sound: recordings (public/assets/audio, made by tools/gen_audio.py) mixed live. The
// engine is three recorded engines, low to high revs, blended and pitched together; tyres, wind,
// boost, places and world events are loops whose loudness follows the race. Files are fetched
// after the first click, and only those the current track needs.
import SOUNDS from './sounds.json';

const TOP = 74, REDLINE = 102, IDLE = 23;                      // engine speeds are crank turns a second
const GEARS = [0.2, 0.37, 0.55, 0.75, 0.97, 1.3];             // top of each gear, as a part of TOP
const CORE = ['click', 'back', 'count', 'eng_low', 'eng_mid', 'eng_high', 'go', 'road', 'wind', 'skid', 'gravel', 'boost', 'ignite',
  'scrape', 'hit1', 'hit2', 'hit3', 'land', 'orb', 'pass', 'spin', 'bump', 'warn', 'lap', 'final', 'cheer'];
const OUTDOORS = ['amb_city', 'amb_meadow', 'amb_water', 'amb_jungle', 'amb_desert', 'amb_city'];
const PLACE = [0.5, 0.75, 0.6, 0.22, 0.6, 0.6];                // loudness of each track's surroundings
const INDOORS = { foundry: 'amb_factory', conduit: 'amb_conduit', cave: 'amb_desert', temple: 'amb_desert', hollow: 'amb_desert', tomb: 'amb_desert' };
// world events: the loop that plays while one lasts, its loudness and speed, and one-off sounds
const EVENTS = {
  thopter_swarm: { loop: 'thopters', gain: 0.8 }, pipe_burst: { loop: 'steam', gain: 0.8 }, harvester: { loop: 'harvester', gain: 0.9 },
  crosswind: { loop: 'storm', gain: 0.6 }, river_surge: { loop: 'amb_water', gain: 1.5, rate: 1.1 }, scarabs: { loop: 'scarabs', gain: 0.7 },
  geysers: { loop: 'steam', gain: 0.6, rate: 0.8, blast: 'geyser' }, branches: { blast: 'log' }, sandstorm: { loop: 'storm', gain: 0.9, rate: 0.85 },
  sand_drift: { loop: 'gravel', gain: 0.35, rate: 0.7 }, fireworks: { loop: 'fireworks', gain: 0.8, blast: 'blast' },
  aether_lightning: { loop: 'arc', gain: 0.7, blast: 'bolt' },
};

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ramp = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const far = (d) => 1 / (1 + (d / 28) ** 2);

export class Audio {
  constructor() {
    this.on = true; this.ctx = null;
    this.buffers = {}; this.loops = {}; this.events = new Map();
    this.gear = 0; this.shift = 0; this.crank = IDLE; this.hitPeak = 0; this.lastIgnite = this.lastPass = -9; this.grind = 0; this.boosting = false;
    this.near = [0, 1, 2].map(() => ({ dist: 999, closing: 0 }));
  }

  /** Browsers allow sound only after a click or key: call this from one, as often as you like. */
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume(); return; }
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)(), gain = (g, to) => { const n = c.createGain(); n.gain.value = g; n.connect(to); return n; };
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -14; limit.ratio.value = 5; limit.attack.value = 0.004; limit.release.value = 0.18;
    const soft = c.createWaveShaper();                          // rounds off what the limiter lets through
    soft.curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1, a = Math.abs(x); return Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); });
    limit.connect(soft).connect(c.destination);
    this.out = gain(this.on ? 0.85 : 0, limit);
    this.ui = gain(1, this.out);
    this.world = gain(0, this.out);                             // everything that stops with the race
    this.place = gain(0, this.out);                             // surroundings, also heard in the menu
    // tunnels: an echo made from noise that dies away
    const len = c.sampleRate * 1.7, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < len; i++) { const t = i / len; lp += (Math.random() * 2 - 1 - lp) * (0.75 - 0.6 * t); d[i] = lp * (1 - t) ** 3.2; } }
    const hall = c.createConvolver(); hall.buffer = ir; hall.connect(this.out);
    this.echo = gain(0, hall); this.world.connect(this.echo);
    const lp = this.engineTone = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 800; lp.Q.value = 0.4;
    this.engine = gain(0, this.world); lp.connect(this.engine);
    document.addEventListener('visibilitychange', () => document.hidden ? c.suspend() : c.resume());
    CORE.forEach((n) => this.load(n));
  }

  /** The sound's buffer once it has arrived. A file that fails to load stays silent. */
  load(name) {
    return this.buffers[name] ||= fetch(`assets/audio/${name}.mp3`)
      .then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.arrayBuffer(); })
      .then((b) => new Promise((ok, no) => this.ctx.decodeAudioData(b, ok, no)))
      .catch((e) => { console.warn('sound', e.message || name); return null; });
  }

  /** A running loop, silent until its gain is set: { gain, rate, stop() }. */
  makeLoop(name, to, pan = false) {
    const c = this.ctx, g = c.createGain(), src = c.createBufferSource(), p = pan && c.createStereoPanner ? c.createStereoPanner() : null;
    g.gain.value = 0;
    if (p) g.connect(p).connect(to); else g.connect(to);
    src.connect(g);
    const l = { gain: g.gain, rate: src.playbackRate, pan: p?.pan, dead: false, stop: () => { l.dead = true; try { src.stop(c.currentTime + 1.5); } catch { /* never started */ } g.gain.setTargetAtTime(0, c.currentTime, 0.3); setTimeout(() => (p || g).disconnect(), 2000); } };
    this.load(name).then((b) => {
      if (!b || l.dead) return;
      const len = SOUNDS[name].loop;
      src.buffer = b; src.loop = true; src.loopStart = SOUNDS.pad; src.loopEnd = SOUNDS.pad + len;
      src.start(0, SOUNDS.pad + Math.random() * len);
    });
    return l;
  }

  loop(key, name = key, to = this.world, pan = false) { return this.loops[key] ||= this.makeLoop(name, to, pan); }

  /** Plays a one-off, unless its file arrives too late to make sense. */
  play(name, { gain = 1, rate = 1, pan = 0, delay = 0, cut = 0, to = this.world } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, asked = c.currentTime;
    this.load(name).then((b) => {
      if (!b || c.currentTime - asked > 0.35) return;
      const s = c.createBufferSource(), g = c.createGain();
      let end = g;
      s.buffer = b; s.playbackRate.value = rate; g.gain.value = gain; s.connect(g);
      if (cut) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; end = end.connect(f); }
      if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); end = end.connect(p); }
      end.connect(to);
      s.onended = () => end.disconnect();
      s.start(c.currentTime + delay);
    });
  }

  /** Something `dist` metres away: quieter, duller and later the farther it is. */
  playAt(name, { dist = 0, pan = 0 } = {}, gain = 1) {
    if (dist > 260) return;
    this.play(name, { gain: gain * 1 / (1 + (dist / 45) ** 2), pan, rate: 0.93 + Math.random() * 0.14, delay: dist / 343, cut: dist > 15 ? 14000 / (1 + dist / 25) : 0 });
  }

  /** Every one-off of the game, by the name the race gives it. */
  event(name, data) {
    if (!this.ctx) return;
    const ui = { to: this.ui }, k = data?.kind || data?.e?.kind;
    switch (name) {
      case 'click': this.play('click', { ...ui, gain: 0.6 }); break;
      case 'back': this.play('back', { ...ui, gain: 0.8 }); break;
      case 'count': this.play('count', { ...ui, gain: 0.8 }); break;
      case 'go': this.play('go', { ...ui, gain: 0.9 }); break;
      case 'orb': this.play('orb', { gain: 0.45, rate: 0.96 + Math.random() * 0.1 }); break;
      case 'mini': this.ignite(0.5, 1.15); break;
      case 'land': this.play('land', { gain: 0.9 }); break;
      case 'lap': this.play('lap', { ...ui, gain: 1 }); break;
      case 'finalLap': this.play('final', { ...ui, gain: 0.8 }); break;
      case 'finish': this.play('go', { ...ui, gain: 0.7, rate: 0.8 }); this.play('cheer', { ...ui, gain: data <= 3 ? 0.9 : 0.5 }); break;
      case 'hit': this.crash(Number(data) || 5); break;
      case 'spun': this.play('spin', { gain: 0.8 }); break;
      case 'bump': this.play('bump', { gain: 1 }); this.hitPeak = 20; break;
      case 'begin': this.begin(k, data); break;
      case 'end': for (const [e, l] of this.events) if (e === data || e.kind === k) { l?.stop(); this.events.delete(e); if (e === data) break; } break;
      case 'blast': case 'bolt': case 'thud': this.playAt(name === 'bolt' ? 'bolt' : name === 'thud' ? 'log' : EVENTS[k]?.blast || 'blast', data, 1); break;
    }
  }

  begin(kind, e) {
    const d = EVENTS[kind];
    if (!d) return;
    this.play('warn', { to: this.ui, gain: 0.4 });
    this.events.set(e, d.loop ? this.makeLoop(d.loop, this.world) : null);
  }

  /** Rubbing along a wall reports a hit every step: only a harder one, or one after a pause, sounds. */
  crash(k) {
    if (k <= this.hitPeak) return;
    this.hitPeak = k * 1.25 + 1;
    const s = clamp(k / 14);
    this.play(`hit${1 + Math.floor(Math.random() * 3)}`, { gain: 0.25 + 0.75 * s, rate: 0.92 + Math.random() * 0.16, cut: 1200 + 14000 * s });
  }

  ignite(gain, rate = 1) {
    if (this.ctx.currentTime - this.lastIgnite < 0.9) return;
    this.lastIgnite = this.ctx.currentTime;
    this.play('ignite', { gain, rate });
  }

  /**
   * Every frame. `info`: inside 0..1 under a roof of `kind`, track 0..5, storm 0..1, menu, and
   * rivals [{ dist, pan, speed, boosting }], nearest first. What is missing is read off the car.
   */
  update(car, racing, paused, info = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, dt = clamp(t - (this.t ?? t), 0, 0.1), tr = car.track;
    this.t = t;
    const set = (p, x, k = 0.06) => p.setTargetAtTime(x, t, k);
    const inside = info.inside ?? tr.inside?.[car.idx] ?? 0, kind = info.kind ?? tr.indoor?.[tr.insideOf?.[car.idx]]?.kind ?? '', track = info.track ?? tr.index ?? 0;
    set(this.out.gain, this.on ? 0.85 : 0, 0.03);
    set(this.world.gain, paused || info.menu ? 0 : 1, 0.08);
    set(this.place.gain, info.menu ? 0.6 : paused ? 0 : 1, 0.2);
    set(this.echo.gain, inside * (kind === 'conduit' ? 0.6 : 0.45), 0.2);
    this.surroundings(track, inside, kind, set, tr);
    if (this.car !== car) {                                     // a new race: nothing of the last one goes on
      this.car = car; this.gear = 0; this.crank = IDLE; this.boosting = false;
      for (const l of this.events.values()) l?.stop();
      this.events.clear();
    }
    if (paused || info.menu) return;

    const v = Math.abs(car.speed) / TOP, grounded = car.air < 0.1, slip = Math.abs(car.slip);
    // gearbox: up at the top of a gear, down well below the top of the one before
    this.shift = Math.max(0, this.shift - dt);
    if (v > GEARS[this.gear] && this.gear < 5) { this.gear++; this.shift = 0.13; } else if (this.gear && v < GEARS[this.gear - 1] * 0.86) this.gear--;
    const load = clamp(car.throttle * (this.shift > 0 ? 0.15 : 1) + (car.boosting ? 0.4 : 0), 0, 1.3);
    let want = Math.max(IDLE + car.throttle * 14, REDLINE * v / GEARS[this.gear]);
    want *= (car.drifting ? 1.07 : 1) * (grounded ? 1 : 1.1) * (car.boosting ? 1.05 : 1);
    this.crank += (want - this.crank) * (1 - Math.exp(-dt * (this.shift > 0 ? 22 : 12)));
    const r = this.crank, voice = 0.94 + ([...(car.team?.name || '')].reduce((a, x) => a + x.charCodeAt(0), 0) % 7) * 0.022;
    const a = ramp(28, 50, r), b = ramp(56, 100, r);
    [['eng_low', Math.cos(a * Math.PI / 2) + 0.12 * a], ['eng_mid', Math.sin(a * Math.PI / 2) * Math.cos(b * 1.05)], ['eng_high', Math.sin(b * Math.PI / 2) * 0.85]].forEach(([n, g]) => {
      const l = this.loop(n, n, this.engineTone);
      set(l.gain, g, 0.05); set(l.rate, r * voice / SOUNDS[n].hz, 0.03);
    });
    set(this.engineTone.frequency, 500 + 25 * r + load * (1200 + 55 * r), 0.05);
    set(this.engine.gain, (0.5 + 0.45 * load) * (this.shift > 0 ? 0.6 : 1) * (car.finished ? 0.6 : 1), 0.04);

    // tyres, road and air
    const loose = car.offroad || track === 4, sliding = grounded && v > 0.07 ? Math.max(car.drifting ? 0.45 : 0, ramp(3, 13, slip), car.spinT > 0 ? 0.8 : 0, car.brake > 0.5 && racing && car.speed > 15 ? 0.35 : 0) : 0;
    set(this.loop('skid').gain, sliding * (loose ? 0.2 : 0.75), 0.05); set(this.loops.skid.rate, 0.85 + 0.25 * clamp(v) + slip * 0.006);
    set(this.loop('gravel').gain, grounded ? (loose ? sliding * 0.7 : 0) + (car.offroad ? clamp(v * 1.6) * 0.5 : 0) : 0, 0.07);
    set(this.loop('road').gain, grounded ? clamp(v * 1.3) * 0.4 : 0, 0.06); set(this.loops.road.rate, 0.7 + 0.6 * v);
    set(this.loop('wind').gain, v * v * 0.28 * (grounded ? 1 : 1.5), 0.1); set(this.loops.wind.rate, 0.75 + 0.5 * v);
    this.grind = car.wallHit > 0.05 && v > 0.08 ? 0.14 : Math.max(0, this.grind - dt);
    set(this.loop('scrape').gain, this.grind > 0 ? clamp(0.25 + v) * 0.6 : 0, 0.04); set(this.loops.scrape.rate, 0.8 + 0.5 * v);
    this.hitPeak = Math.max(0, this.hitPeak - dt * (this.grind > 0 ? 6 : 30));
    if (car.boosting && !this.boosting) this.ignite(0.6);
    this.boosting = car.boosting;
    set(this.loop('boost').gain, car.boosting ? 0.75 : 0, car.boosting ? 0.09 : 0.2); set(this.loops.boost.rate, 0.9 + 0.2 * v);

    this.rivals(info.rivals || [], t, dt, set);
    for (const [e, l] of this.events) {
      if (!l) continue;
      const d = EVENTS[e.kind], L = tr.length;
      let near = 1 - 0.75 * inside;                             // storms are the whole track's; the rest is somewhere on the road
      if (e.s0 !== undefined && !['crosswind', 'sandstorm', 'aether_lightning'].includes(e.kind)) {
        const len = e.len || { geysers: 160, fireworks: 160 }[e.kind] || 0, gone = (((car.total - e.s0) % L) + L) % L;
        near = far(gone <= len ? 0 : Math.min(gone - len, L - gone) * 0.6);
      }
      set(l.gain, d.gain * near, 0.25); set(l.rate, (d.rate || 1) * (e.kind === 'sandstorm' ? 1 + 0.06 * Math.sin(t) : 1));
    }
  }

  /** The three nearest cars: engine from their side, pitched by how fast they come closer. */
  rivals(list, t, dt, set) {
    this.near.forEach((n, i) => {
      const o = list[i], l = this.loop(`rival${i}`, 'eng_high', this.world, true);
      if (!o || o.dist > 120) { set(l.gain, 0, 0.1); n.dist = 999; n.closing = 0; return; }
      const move = dt > 0 ? (n.dist - o.dist) / dt : 0, was = n.closing;
      if (Math.abs(move) < 90) n.closing += (move - n.closing) * clamp(dt * 8); else n.closing = 0;      // a jump means another car took this place
      n.dist = o.dist;
      const v = Math.abs(o.speed) / TOP, g = GEARS.findIndex((x) => v <= x), rev = v / GEARS[g < 0 ? 5 : g];
      set(l.rate, clamp(0.38 + 0.62 * rev, 0.35, 1.2) * (0.94 + i * 0.05) * (1 + clamp(n.closing / 343, -0.12, 0.12)), 0.06);
      set(l.gain, (0.22 + 0.4 * clamp(v) + (o.boosting ? 0.15 : 0)) / (1 + (o.dist / 11) ** 1.6), 0.08);
      if (l.pan) set(l.pan, clamp(o.pan, -0.9, 0.9), 0.08);
      if (was > 5 && n.closing <= 5 && o.dist < 10 && t - this.lastPass > 1.2) { this.lastPass = t; this.play('pass', { gain: 0.4, pan: o.pan * 0.8, rate: 0.95 + Math.random() * 0.2 }); }
    });
  }

  /** The sound of the track and, under a roof, of the tunnel. */
  surroundings(track, inside, kind, set, tr) {
    if (this.track !== track) {
      this.track = track;
      this.outside?.stop(); Object.values(this.rooms || {}).forEach((l) => l.stop());
      this.outside = this.makeLoop(OUTDOORS[track] || OUTDOORS[0], this.place);
      this.rooms = {};
      for (const st of tr.indoor || []) this.rooms[st.kind] ||= this.makeLoop(INDOORS[st.kind] || 'amb_desert', this.place);
      for (const k of tr.def?.events || []) { const e = EVENTS[k]; if (e?.loop) this.load(e.loop); if (e?.blast) this.load(e.blast); }
    }
    set(this.outside.gain, PLACE[track] * (1 - 0.9 * inside), 0.2);
    for (const k in this.rooms) { set(this.rooms[k].gain, k === kind ? inside * 0.9 : 0, 0.2); if (INDOORS[k] === 'amb_desert') this.rooms[k].rate.value = 0.7; }
  }
}
