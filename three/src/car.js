// Driving physics and the AI drivers: a port of the Godot game's scripts/car.gd with the same
// numbers, so cars accelerate, drift, boost and hit walls the way they did there.
import { HW, CURB, LIMIT, SPACING } from './track.js';

export const TOP = 74;
const ACCEL = 21, BRAKE = 38, GRIP = 9, DRIFT_GRIP = 3.2, LIFT_G = 18, HALF_W = 1;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerpAngle = (a, b, t) => a + (((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * t;

export class Car {
  constructor(track, team, isPlayer) {
    Object.assign(this, {
      track, team, isPlayer, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, yaw: 0, idx: 0, speed: 0, aether: 0.3,
      drifting: false, driftTime: 0, mini: 0, boosting: false, offroad: false, wallHit: 0, wrongWay: 0, slip: 0,
      throttle: 0, brake: 0, steer: 0, wantDrift: false, wantBoost: false,
      laps: -1, lapStart: 0, best: Infinity, last: 0, finished: false, finishTime: 0, sPrev: 0, sMax: 0, total: 0, place: 1,
      skill: 1, lane: 0, laneTarget: 0, thinkT: 0, rubber: 1, air: 0, vy: 0, wheel: 0, roll: 0, pitch: 0, steerVis: 0,
      prev: null, events: [],
    });
  }

  place_(dist, lat) {
    const t = this.track;
    this.idx = t.idxAt(dist);
    t.at(this.idx, lat, 0, this.pos);
    this.yaw = t.yawAt(this.idx);
    this.vel.x = this.vel.z = this.speed = this.air = 0;
    this.sPrev = this.sMax = t.along(this.pos, this.idx);
    this.total = this.sPrev - t.length;
    this.lane = this.laneTarget = lat;
    this.snapshot();
  }

  snapshot() { this.prev = { x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, roll: this.roll, pitch: this.pitch }; }

  topSpeed() { return TOP * this.team.speed * this.rubber * (this.boosting ? 1.28 : 1) * (this.offroad ? 0.55 : 1); }

  step(dt, racing, now, laps) {
    this.snapshot();
    if (!racing) { this.throttle = 0; this.brake = 1; }
    let fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const vf0 = this.vel.x * fx + this.vel.z * fz;
    let turn = 2.3 * clamp(Math.abs(vf0) / 9, 0, 1) / (1 + Math.abs(vf0) / 55);
    if (this.drifting) turn *= 1.25;
    this.yaw -= this.steer * turn * Math.sign(vf0) * dt;
    fx = -Math.sin(this.yaw); fz = -Math.cos(this.yaw);
    const rx = -fz, rz = fx;
    let vf = this.vel.x * fx + this.vel.z * fz, vs = this.vel.x * rx + this.vel.z * rz;
    if (this.wantDrift && vf > 16 && Math.abs(this.steer) > 0.15) {
      this.drifting = true;
      this.driftTime += dt;
      this.aether = Math.min(1, this.aether + dt * (0.08 + Math.abs(vs) * 0.006));
    } else if (this.drifting) {
      this.drifting = false;
      if (this.driftTime > 0.6) { this.mini = clamp(this.driftTime * 0.55, 0.3, 1.6); this.events.push('mini'); }
      this.driftTime = 0;
    }
    this.boosting = this.mini > 0 || (this.wantBoost && this.aether > 0 && racing);
    if (this.mini > 0) this.mini -= dt;
    else if (this.boosting) this.aether = Math.max(0, this.aether - 0.32 * dt);
    const top = this.topSpeed();
    if (this.throttle > 0 && vf < top) vf += (ACCEL * this.team.accel * (1 - clamp(vf / top, 0, 1) ** 2) + 3) * this.throttle * dt;
    if (this.boosting && racing) vf += 16 * dt;
    if (this.brake > 0) {
      if (vf > 0.5) vf -= BRAKE * this.brake * dt;
      else if (racing) vf = Math.max(vf - ACCEL * 0.6 * this.brake * dt, -14);
      else vf = 0;
    }
    if (this.throttle <= 0 && this.brake <= 0) vf -= Math.sign(vf) * Math.min(Math.abs(vf), (3 + Math.abs(vf) * 0.02) * dt);
    if (vf > top) vf = lerp(vf, top, clamp(dt * (this.offroad ? 2.5 : 0.8), 0, 1));
    vf -= vf * 0.0002 * Math.abs(vf) * dt;
    const g = (this.drifting ? DRIFT_GRIP : GRIP) * this.team.grip * (this.offroad ? 0.7 : 1);
    vs *= Math.exp(-g * dt);
    if (this.drifting) vf += Math.abs(vs) * 1.4 * dt;
    this.slip = vs;
    this.vel.x = fx * vf + rx * vs;
    this.vel.z = fz * vf + rz * vs;
    this.speed = vf;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    const t = this.track, i = this.idx = t.locate(this.pos, this.idx);
    const lat = t.lateral(this.pos, i), lim = LIMIT - HALF_W;
    this.lat = lat;
    this.offroad = Math.abs(lat) > HW + CURB;
    this.wallHit = 0;
    if (Math.abs(lat) > lim) {
      const s = Math.sign(lat), ox = t.R[i * 2] * s, oz = t.R[i * 2 + 1] * s;
      const into = this.vel.x * ox + this.vel.z * oz, over = Math.abs(lat) - lim;
      this.pos.x -= ox * over;
      this.pos.z -= oz * over;
      if (into > 0) {
        const k = 1 - clamp(into / 60, 0.03, 0.35);
        this.vel.x = (this.vel.x - ox * into * 1.3) * k;
        this.vel.z = (this.vel.z - oz * into * 1.3) * k;
        this.wallHit = into;
        this.yaw = lerpAngle(this.yaw, t.yawAt(i), clamp(into / 40, 0.05, 0.4));
      }
    }
    // follow the road; over a crest taken fast enough the car lifts off
    const ry = t.roadY(this.pos, i), h = Math.hypot(t.T[i * 3], t.T[i * 3 + 2]);
    const vAlong = (this.vel.x * t.T[i * 3] + this.vel.z * t.T[i * 3 + 2]) / h;
    if (this.air > 0) {
      this.vy -= LIFT_G * dt;
      const y = this.pos.y + this.vy * dt;
      if (y <= ry || y - ry > 30) {
        if (this.air > 0.4 && this.vy < -5) this.events.push('land');
        this.air = 0;
      } else this.air = y - ry;
    }
    if (this.air <= 0) {
      this.vy = t.slopeAt(i) * vAlong;
      if (vAlong > 25 && vAlong * vAlong * t.crestAt(i) > LIFT_G) this.air = 0.001;
    }
    this.pos.y = ry + this.air;

    const s = t.along(this.pos, i), L = t.length;
    if (this.sPrev > L * 0.75 && s < L * 0.25) {
      if (this.sMax > L * 0.5) {
        this.laps++;
        if (this.laps >= 1) { this.last = now - this.lapStart; this.best = Math.min(this.best, this.last); this.events.push('lap'); }
        this.lapStart = now;
        if (this.laps >= laps && !this.finished) { this.finished = true; this.finishTime = now; }
      }
      this.sMax = s;
    } else if (this.sPrev < L * 0.25 && s > L * 0.75) { this.laps--; this.sMax = s; }
    this.sMax = Math.max(this.sMax, s);
    this.sPrev = s;
    this.total = this.laps * L + s;
    const facing = fx * t.T[i * 3] + fz * t.T[i * 3 + 2];
    this.wrongWay = facing < -0.3 && Math.abs(vf) > 4 ? this.wrongWay + dt : 0;

    // body attitude
    const k6 = clamp(dt * 6, 0, 1);
    const wantPitch = this.air > 0.05 ? Math.atan2(this.vy, Math.max(Math.abs(vf), 5)) : Math.asin(clamp(t.T[i * 3 + 1], -1, 1)) * facing / h;
    const squat = racing ? (this.throttle * 0.014 - this.brake * 0.03) * clamp(1 - vf / 90, 0, 1) : 0;
    this.pitch = lerp(this.pitch, wantPitch + squat, k6);
    this.roll = lerp(this.roll, this.steer * clamp(vf / 40, 0, 1) * (this.drifting ? 0.06 : 0.04), k6);
    this.wheel += vf * dt / 0.38;
    this.steerVis = lerp(this.steerVis, -this.steer * 0.42 - (this.drifting ? Math.sign(vs) * -0.2 : 0), clamp(dt * 10, 0, 1));
  }

  think(dt, cars) {
    const t = this.track;
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 1.5 + Math.random() * 2;
      this.laneTarget = clamp(this.laneTarget + (Math.random() - 0.5) * 0.5 * HW, -0.55 * HW, 0.55 * HW);
    }
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    for (const o of cars) {
      if (o === this) continue;
      const dx = o.pos.x - this.pos.x, dz = o.pos.z - this.pos.z, a = dx * fx + dz * fz;
      if (a > 0 && a < 16) {
        const side = dx * -fz + dz * fx;
        if (Math.abs(side) < 2.6) this.laneTarget = clamp(this.lane + (side > 0 ? -3.5 : 3.5), -0.7 * HW, 0.7 * HW);
      }
    }
    this.lane += clamp(this.laneTarget - this.lane, -dt * 2.5, dt * 2.5);
    const ti = (this.idx + Math.floor((9 + Math.max(this.speed, 0) * 0.42) / SPACING)) % t.n;
    const tx = t.P[ti * 3] + t.R[ti * 2] * this.lane - this.pos.x, tz = t.P[ti * 3 + 2] + t.R[ti * 2 + 1] * this.lane - this.pos.z;
    const ang = Math.atan2(tx * -fz + tz * fx, tx * fx + tz * fz);
    this.steer = clamp(ang * 2.4, -1, 1);
    let want = this.topSpeed() * this.skill;
    const grip = 26 * this.team.grip * this.skill, scan = Math.floor((Math.max(this.speed, 10) * 1.8 + 30) / SPACING);
    for (let j = 4; j < scan; j += 3) {
      const a = ((this.idx + j) % t.n) * 3, b = ((this.idx + j + 6) % t.n) * 3;
      const dot = t.T[a] * t.T[b] + t.T[a + 1] * t.T[b + 1] + t.T[a + 2] * t.T[b + 2];
      const bend = Math.acos(clamp(dot, -1, 1)) / (6 * SPACING);
      if (bend > 0.0005) want = Math.min(want, Math.sqrt(grip / bend + 2 * BRAKE * 0.7 * j * SPACING));
    }
    this.throttle = this.speed < want - 1.5 ? 1 : this.speed < want + 1 ? 0.3 : 0;
    this.brake = this.speed > want + 5 ? 1 : 0;
    this.wantDrift = false;
    this.wantBoost = this.aether > 0.35 && want > this.speed + 8 && Math.abs(this.steer) < 0.3;
    this.aether = Math.min(1, this.aether + dt * 0.02);
  }
}

/** Pushes overlapping cars apart (each is a box 2.1 x 4.6 m). Returns the player's hardest hit. */
export function collide(cars) {
  let hit = 0;
  for (let a = 0; a < cars.length; a++) {
    for (let b = a + 1; b < cars.length; b++) {
      const A = cars[a], B = cars[b], dx = B.pos.x - A.pos.x, dz = B.pos.z - A.pos.z;
      if (dx * dx + dz * dz > 25 || Math.abs(A.pos.y - B.pos.y) > 1.5) continue;
      // both nearly parallel most of the time: test in the average heading
      const yaw = lerpAngle(A.yaw, B.yaw, 0.5), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const f = dx * fx + dz * fz, r = dx * -fz + dz * fx;
      const of = 4.6 - Math.abs(f), or = 2.1 - Math.abs(r);
      if (of <= 0 || or <= 0) continue;
      let nx, nz, depth;
      if (or < of) { const s = Math.sign(r) || 1; nx = -fz * s; nz = fx * s; depth = or; } else { const s = Math.sign(f) || 1; nx = fx * s; nz = fz * s; depth = of; }
      A.pos.x -= nx * depth / 2; A.pos.z -= nz * depth / 2;
      B.pos.x += nx * depth / 2; B.pos.z += nz * depth / 2;
      const rel = (B.vel.x - A.vel.x) * nx + (B.vel.z - A.vel.z) * nz;
      if (rel < 0) {
        const imp = -rel * 0.6;
        A.vel.x -= nx * imp; A.vel.z -= nz * imp;
        B.vel.x += nx * imp; B.vel.z += nz * imp;
        if (A.isPlayer || B.isPlayer) hit = Math.max(hit, imp);
      }
    }
  }
  return hit;
}
