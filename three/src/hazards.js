// World events: every 15-25 seconds something happens on the road ahead of a random racer. The
// rules are a port of the Godot game's scripts/hazards.gd; what the events look like is in
// events3d.js. Everything random about an event comes from its seed, so online every player
// builds the same one; each computer applies it to the cars it drives itself.
import { rng, SPACING } from './track.js';

/**
 * zone: a stretch of road that changes grip, top speed or aether and may spin cars entering it.
 * global: the whole track. obstacles: lie on the road; hitting one stops you. walker: one big
 * obstacle crossing. blasts: spots that glow, then go off. strikes: bolts that hit random racers.
 */
export const KINDS = {
  thopter_swarm: { title: 'THOPTER SWARM', hint: 'a flock of thopters dives on the road', type: 'zone', len: 80, dur: 14, grip: 0.8, top: 0.9, spin: 0.3, buffet: 7 },
  pipe_burst: { title: 'AETHER PIPE BURST', hint: 'slick with aether: no grip, but it fills your meter', type: 'zone', len: 60, dur: 16, grip: 0.3, top: 1, spin: 0.15, aether: 0.35 },
  harvester: { title: 'RUNAWAY HARVESTER', hint: 'an automaton is crossing the road', type: 'walker', dur: 13, radius: 4 },
  crosswind: { title: 'CROSSWIND', hint: 'gusts push every car sideways', type: 'global', dur: 9, push: 10, grip: 0.9 },
  river_surge: { title: 'RIVER SURGE', hint: 'the river floods the road', type: 'zone', len: 100, dur: 16, grip: 0.7, top: 0.62, spin: 0.1 },
  scarabs: { title: 'SCARAB SWARM', hint: 'beetles on the road eat your aether', type: 'zone', len: 70, dur: 15, grip: 0.85, top: 0.8, spin: 0.2, aether: -0.5 },
  geysers: { title: 'GEYSER ERUPTION', hint: 'watch the steaming vents', type: 'blasts', count: 5, dur: 8, radius: 5.5 },
  branches: { title: 'FALLING BRANCHES', hint: 'the canopy drops logs on the track', type: 'obstacles', count: 5, dur: 18, radius: 1 },
  sandstorm: { title: 'SANDSTORM', hint: 'blinding sand, loose grip, gusts', type: 'global', dur: 13, push: 6, grip: 0.78, fog: 6 },
  sand_drift: { title: 'DRIFTING SAND', hint: 'a dune spills across half the road', type: 'zone', len: 120, dur: 18, grip: 0.75, top: 0.5, spin: 0.15, half: true },
  fireworks: { title: 'FIREWORKS MISFIRE', hint: 'rockets are landing on the track', type: 'blasts', count: 6, dur: 7, radius: 5 },
  aether_lightning: { title: 'AETHER LIGHTNING', hint: 'bolts strike random racers', type: 'strikes', count: 3, dur: 4 },
};

const AI_NOTICE = 0.6;       // how likely an AI driver is to see an obstacle in time
const between = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const wrap = (x, m) => ((x % m) + m) % m;

export class Hazards {
  /** `emit(name, data)` tells the race what to show and play. */
  constructor(race, emit) {
    this.race = race; this.track = race.track; this.emit = emit;
    this.kinds = race.track.def.events;
    this.events = [];
    this.next = between(9, 14);
    this.fired = this.spins = 0;
    this.banner = null; this.bannerT = 0;
    this.fog = 1;
  }

  /** Starts an event ahead of `focus` (the player is picked more often than any one rival). */
  trigger(kind = pick(this.kinds), focus = null, ahead = between(170, 300)) {
    const live = this.race.cars.filter((c) => !c.finished);
    if (!focus) {
      if (!live.length) return;
      const people = live.filter((c) => c.isPlayer || c.peer);
      focus = people.length && Math.random() < 0.4 ? pick(people) : pick(live);
    }
    const s0 = this.clearOfIndoor(wrap(focus.total + ahead, this.track.length), 170), seed = Math.floor(Math.random() * 2 ** 31);
    this.start(kind, s0, seed);
    this.emit('event', { kind, s0, seed });
  }

  /** `s0` moved past any indoor stretch that the `span` metres after it would reach. */
  clearOfIndoor(s0, span) {
    const t = this.track;
    for (const st of t.indoor) {
      for (let x = 0; x <= span; x += 10) {
        const i = t.idxAt(s0 + x);
        if (i >= st.i0 - 15 && i <= st.i1 + 15) { s0 = wrap(st.i1 * t.length / t.n + 45, t.length); break; }
      }
    }
    return s0;
  }

  start(kind, s0, seed) {
    const k = KINDS[kind], r = rng(seed), t = this.track;
    const e = { kind, def: k, type: k.type, t: 0, dur: k.dur, s0, idx: t.idxAt(s0), seed, inside: new Set(), items: [], side: 0, wind: 0 };
    this.fired++;
    for (const c of this.race.cars) c.alert = r() < AI_NOTICE;
    if (k.type === 'zone') { e.len = k.len; e.side = k.half ? (r() < 0.5 ? 1 : -1) : 0; }
    if (k.type === 'global') e.dir = r() < 0.5 ? 1 : -1;
    if (k.type === 'strikes') { e.nextStrike = 1.2; e.left = k.count; }
    if (k.type === 'walker') { e.side = r() < 0.5 ? 1 : -1; e.items.push({ pos: t.at(e.idx, e.side * (t.limit + 3)), lat: e.side * (t.limit + 3), live: true }); }
    if (k.type === 'obstacles') {
      for (let q = 0; q < k.count; q++) {
        // each log lies across one side of the road, leaving the other side open
        const i = t.idxAt(s0 + 140 * (q + 0.1 + r() * 0.8) / k.count), lat = (r() < 0.5 ? 1 : -1) * (1.5 + r() * Math.max(t.hw - 4, 0.1));
        const yaw = t.yawAt(i) + r() - 0.5, ground = t.at(i, lat), drop = r() * 1.2, log = { ground, yaw, drop, y: 30 };
        for (const o of [-1, 0, 1]) e.items.push({ pos: { x: ground.x + Math.cos(yaw) * o, y: ground.y, z: ground.z - Math.sin(yaw) * o }, lat, live: false, log, lead: o === 0 });
      }
    }
    if (k.type === 'blasts') {
      for (let q = 0; q < k.count; q++) {
        const i = t.idxAt(s0 + 160 * (q + 0.1 + r() * 0.8) / k.count);
        e.items.push({ pos: t.at(i, (r() * 2 - 1) * (t.hw - 2.5)), fuse: 2 + r() * (k.dur - 3.5), done: false });
      }
    }
    this.events.push(e);
    this.banner = k; this.bannerT = 3.2;
    this.emit('begin', e);
    return e;
  }

  clear() { for (const e of this.events) this.emit('end', e); this.events = []; this.fog = 1; }

  fade(e) { return Math.min(1, Math.max(0, Math.min(e.t / 1.5, (e.dur - e.t) / 1.5))); }

  update(dt, racing) {
    this.bannerT -= dt;
    if (racing && !this.race.isGuest) {
      this.next -= dt;
      if (this.next <= 0 && this.events.length < 2) { this.trigger(); this.next = between(15, 25); }
    }
    const t = this.track;
    this.fog = 1;
    for (const e of [...this.events]) {
      e.t += dt;
      if (e.type === 'global') {
        if (e.def.fog) this.fog = Math.max(this.fog, 1 + (e.def.fog - 1) * this.fade(e));
        e.wind = e.dir * e.def.push * (0.6 + 0.4 * Math.sin(e.t * 2.3) * Math.sin(e.t * 0.9 + 1)) * this.fade(e);
      } else if (e.type === 'walker') {
        const w = e.items[0];
        w.lat = e.side * (t.limit + 3) * (1 - 2 * Math.min(1, e.t / e.dur));
        t.at(e.idx, w.lat, 0, w.pos);
      } else if (e.type === 'obstacles') {
        for (const it of e.items) {
          const q = e.t - it.log.drop;
          if (q < 0) continue;
          it.log.y = Math.max(0.6, 30 - q * q * 14);
          if (it.log.y <= 0.6 && !it.live && !it.gone) { it.live = true; if (it.lead) this.emit('thud', it.pos); }
          if (e.t > e.dur - 1) { it.live = false; it.gone = true; it.log.y = 0.6 - (e.t - e.dur + 1) * 2; }
        }
      } else if (e.type === 'blasts') this.blasts(e);
      else if (e.type === 'strikes' && !this.race.isGuest) this.strikes(e, dt);
      if (e.t >= e.dur) { this.events.splice(this.events.indexOf(e), 1); this.emit('end', e); }
    }
  }

  blasts(e) {
    for (const it of e.items) {
      if (it.done || it.fuse > e.t) continue;
      it.done = true;
      this.emit('blast', { e, pos: it.pos });
      for (const c of this.race.cars) {
        if (c.remote) continue;
        const x = c.pos.x - it.pos.x, z = c.pos.z - it.pos.z, d = Math.hypot(x, z);
        if (d >= e.def.radius + 1 || Math.abs(c.pos.y - it.pos.y) > 5) continue;
        c.vel.x += (d > 0.1 ? x / d : 1) * 9;
        c.vel.z += (d > 0.1 ? z / d : 0) * 9;
        c.hopT = 0.7;
        this.spin(c);
      }
    }
  }

  strikes(e, dt) {
    e.nextStrike -= dt;
    if (e.nextStrike > 0 || e.left <= 0) return;
    e.left--;
    e.nextStrike = between(0.5, 1.1);
    const live = this.race.cars.filter((c) => !c.finished && c.spinT <= 0 && this.track.inside[c.idx] < 0.5);
    if (!live.length) return;
    const c = pick(live);
    this.emit('strike', this.race.cars.indexOf(c));
    this.strike(c);
  }

  /** A bolt hits `car` on every computer; only the one driving it spins it. */
  strike(car) {
    this.emit('bolt', car);
    car.hopT = 0.4;
    if (!car.remote) { car.aether = 0; this.spin(car, 0.8); }
  }

  /** Changes a car's next step according to the events it is in. */
  affect(car, dt) {
    const t = this.track, s = wrap(car.total, t.length), rx = t.R[car.idx * 2], rz = t.R[car.idx * 2 + 1], d = car.pos;
    for (const e of this.events) {
      if (e.type === 'zone') {
        if (e.t < 1 || e.t > e.dur - 0.5) continue;
        const a = wrap(s - e.s0, t.length), inside = a < e.len && (!e.side || t.lateral(d, car.idx) * e.side > -1);
        if (inside) {
          car.fxGrip *= e.def.grip;
          car.fxTop *= e.def.top;
          car.aether = Math.min(1, Math.max(0, car.aether + (e.def.aether || 0) * dt));
          if (e.def.buffet) { const b = Math.sin(e.t * 9 + this.race.cars.indexOf(car) * 1.7) * e.def.buffet; car.fxPush.x += rx * b; car.fxPush.z += rz * b; }
          if (!e.inside.has(car)) { e.inside.add(car); if (Math.random() < e.def.spin && car.speed > 25) this.spin(car); }
        } else if (a > e.len + 20) e.inside.delete(car);
      } else if (e.type === 'global') {
        if (t.inside[car.idx] > 0.5) continue;
        car.fxGrip *= 1 + (e.def.grip - 1) * this.fade(e);
        car.fxPush.x += rx * e.wind; car.fxPush.z += rz * e.wind;
      } else if (e.type === 'obstacles' || e.type === 'walker') {
        for (const it of e.items) if (it.live) this.bump(car, it.pos, e.def.radius);
      }
    }
  }

  spin(car, power = 1) {
    if (car.spinT > 0 || car.finished) return;
    car.spinOut(power);
    this.spins++;
    if (car.isPlayer) this.emit('spun');
  }

  bump(car, pos, r) {
    const x = car.pos.x - pos.x, z = car.pos.z - pos.z, d = Math.hypot(x, z), reach = r + 1.2;
    if (d >= reach || d < 0.001 || Math.abs(car.pos.y - pos.y) > 4) return;
    const nx = x / d, nz = z / d, into = -(car.vel.x * nx + car.vel.z * nz);
    car.pos.x += nx * (reach - d); car.pos.z += nz * (reach - d);
    car.alert = true;        // once bitten, every driver steers round it
    if (into > 0) {
      car.vel.x = (car.vel.x + nx * into * 1.4) * 0.35;
      car.vel.z = (car.vel.z + nz * into * 1.4) * 0.35;
      car.speed *= 0.35;
      if (into > 20) this.spins++;
      if (car.isPlayer) this.emit('bump');
    }
  }

  dangers() { return this.events.flatMap((e) => e.type === 'obstacles' || e.type === 'walker' ? e.items.filter((i) => i.live).map((i) => [i.pos, e.def.radius, i.lat]) : []); }

  /** Places of the events on the road, for the map. */
  markers() { return this.events.filter((e) => e.type !== 'global' && e.type !== 'strikes').map((e) => this.track.at(e.type === 'zone' ? e.idx + Math.floor(e.len / 2 / SPACING) : e.idx)); }

  /** Metres from the car to the next event ahead of it, or -1. */
  ahead(car) {
    let best = -1;
    for (const e of this.events) {
      if (e.type === 'global' || e.type === 'strikes') continue;
      const d = wrap(e.s0 - car.total, this.track.length);
      if (d < 900 && (best < 0 || d < best)) best = d;
    }
    return best;
  }
}
