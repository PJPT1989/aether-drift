// One race, without anything drawn: the grid, the countdown, eight cars, bumps, orbs, world events
// and the classification. main.js shows it; tools/simtest.mjs runs it on its own.
import { Car, collide } from './car.js';
import { Hazards } from './hazards.js';
import { TEAMS } from './teams.js';

const NET_FINISH_WAIT = 45;      // online, once the first player is home the others get this long

export class Race {
  /**
   * grid (online): the cars from pole, [{ team, peer (0 for a bot), name }]; without it the
   * player's `team` starts fifth of eight. `me` is this computer's peer id, `role` 'host' or
   * 'guest' online. `emit(name, data)` hears everything worth showing or playing.
   */
  constructor(track, { team = 0, laps = 3, grid = null, me = 1, role = '', emit = () => {}, shuffle = true } = {}) {
    Object.assign(this, { track, laps, emit, role, isGuest: role === 'guest', online: !!grid, state: grid ? 'waiting' : 'countdown', count: 3.6, lastCount: 4, time: 0, after: 0, firstHome: -1 });
    if (!grid) {
      const order = TEAMS.map((_, i) => i).filter((i) => i !== team);
      if (shuffle) order.sort(() => Math.random() - 0.5);
      order.splice(4, 0, team);
      grid = order.map((t) => ({ team: t, peer: 0, name: '', mine: t === team }));
    }
    for (const o of track.orbs) o.t = 0;
    this.cars = grid.map((g, k) => {
      const mine = g.mine ?? g.peer === me, c = new Car(track, TEAMS[g.team], mine);
      c.teamIndex = g.team;
      c.place_(-12 - k * 8, track.gridLat(k));
      c.skill = mine ? 1 : 0.9 + 0.012 * ((k * 5 + track.index * 3) % 8);
      c.peer = g.peer; c.driver = g.name;
      c.remote = this.online && !mine && !(role === 'host' && !g.peer);
      return c;
    });
    this.player = this.cars.find((c) => c.isPlayer);
    this.hazards = new Hazards(this, emit);
    this.rank();
  }

  /** Online: every player has loaded. */
  go() { if (this.state === 'waiting') this.state = 'countdown'; }

  /** One step of 1/60 s. `drive(car, dt)` sets the player's controls; without it the AI drives. */
  step(dt, drive = null) {
    const { cars, player: p, track, hazards } = this;
    if (this.state === 'waiting') { for (const c of cars) if (c.remote) c.netFollow(dt); else c.snapshot(); return; }
    if (this.state === 'countdown') {
      this.count -= dt;
      const c = Math.ceil(this.count - 0.6);
      if (c < this.lastCount && c >= 1) { this.lastCount = c; this.emit('count', c); }
      if (this.count <= 0.6) { this.state = 'racing'; this.emit('go'); }
    }
    const racing = this.state !== 'countdown';
    if (racing) { this.time += dt; for (const o of track.orbs) if (o.t > 0) o.t -= dt; }
    hazards.update(dt, this.state === 'racing');
    const dangers = hazards.dangers(), people = cars.filter((c) => c === p || c.peer);
    for (const c of cars) {
      if (c.remote) { c.netFollow(dt); if (racing) track.collect(c.pos, c.idx); continue; }
      if (c === p && !p.finished && drive) drive(c, dt);
      else {
        c.think(dt, cars, dangers);
        // bots ease off when far ahead of the nearest player and push when far behind
        let gap = Infinity;
        for (const h of people) if (Math.abs(c.total - h.total) < Math.abs(gap)) gap = c.total - h.total;
        c.rubber = c === p ? 1 : Math.min(1.07, Math.max(0.93, 1 - gap / 2500));
      }
      if (racing) hazards.affect(c, dt);
      c.step(dt, racing, this.time, this.laps);
      if (racing && track.collect(c.pos, c.idx)) { c.aether = Math.min(1, c.aether + 0.15); this.emit('orb', c); }
      for (const e of c.events.splice(0)) if (c === p) this.emit(e, c);
    }
    const hit = collide(cars);
    if (Math.max(hit, p.wallHit * 0.6) > 2) this.emit('hit', Math.max(hit, p.wallHit * 0.6));
    this.rank();
    if (this.state === 'racing' && p.finished) { this.state = 'finished'; this.emit('finish', p.place); }
    if (this.state === 'done') return;
    if (this.online) { if (this.role === 'host') this.hostCheck(dt, people); return; }
    if (this.state === 'finished') {
      this.after += dt;
      if (this.after > 6 || (this.after > 2 && cars.every((c) => c.finished))) this.finish(this.results());
    }
  }

  /** Online, host: over when every player is home and the bots too, or a while after the first. */
  hostCheck(dt, people) {
    if (!people.some((c) => c.finished)) return;
    this.firstHome = Math.max(0, this.firstHome) + dt;
    const home = people.every((c) => c.finished);
    if (home) this.after += dt;
    if ((home && (this.after > 6 || (this.after > 2 && this.cars.every((c) => c.finished)))) || this.firstHome > NET_FINISH_WAIT) this.finish(this.results());
  }

  finish(results) { this.state = 'done'; this.emit('results', results); }

  /** Online, host: a player left mid-race and a bot takes over their car. */
  peerLeft(peer) { for (const c of this.cars) if (c.peer === peer) { c.remote = false; c.peer = 0; c.driver = ''; c.lane = c.laneTarget = c.lat; } }

  rank() {
    [...this.cars].sort((a, b) => a.finished !== b.finished ? (a.finished ? -1 : 1) : a.finished ? a.finishTime - b.finishTime : b.total - a.total).forEach((c, i) => { c.place = i + 1; });
  }

  /** Cars still racing get a time estimated from the distance they have left. */
  results() {
    return this.cars.map((c, slot) => ({
      slot, team: c.teamIndex, driver: c.driver, peer: c.peer, best: isFinite(c.best) ? c.best : 0,
      time: c.finished ? c.finishTime : this.time + (this.laps * this.track.length - c.total) / Math.max(c.total / Math.max(this.time, 1), 30),
    })).sort((a, b) => a.time - b.time).map((r, i) => ({ ...r, place: i + 1 }));
  }
}
