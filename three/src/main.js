// Aether Drift in three.js: loading, menu, race flow, camera and quality settings.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Car, collide, lerp } from './car.js';
import { TEAMS } from './teams.js';
import { World } from './world.js';
import { makeSky } from './sky.js';
import { CarView, Particles } from './cars3d.js';
import { Post } from './post.js';
import { Hud, fmt, nth } from './hud.js';
import { Audio } from './audio.js';
import { FOG, uniforms } from './materials.js';

const $ = (id) => document.getElementById(id);
const flags = new URLSearchParams(location.search);
const QUALITY = [
  { name: 'Low', ratio: 0.75, mirror: 0, msaa: 0, bloom: false },
  { name: 'Medium', ratio: 1, mirror: 0.4, msaa: 2, bloom: true },
  { name: 'High', ratio: 1.5, mirror: 0.6, msaa: 4, bloom: true },
];
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };

class Game {
  async init() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.LinearSRGBColorSpace;      // the last pass does its own conversion
    r.info.autoReset = false;
    this.q = Number(flags.get('q') ?? store.get('adt-quality') ?? 1);
    this.chosen = flags.has('q') || store.get('adt-quality') !== null;
    this.assets = await this.load();
    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(FOG.clone(), 0.0026);
    this.camera = new THREE.PerspectiveCamera(68, 1.78, 0.15, 3200);
    const { dome, env } = makeSky(r);
    this.dome = dome;
    scene.environment = env;
    scene.add(dome);
    this.world = new World(scene, this.assets);
    this.fill = new THREE.PointLight(new THREE.Color(0.75, 0.82, 1), 30, 26, 1.4);     // keeps the car readable from behind
    scene.add(this.fill);
    this.fx = new Particles(scene);
    this.post = new Post(r, scene, this.camera);
    this.hud = new Hud($('hud'), this.world.track);
    this.audio = new Audio();
    this.keys = {};
    this.team = Number(flags.get('team') ?? 0);
    this.laps = Number(flags.get('laps') ?? 1);
    this.camMode = 0; this.frame = 0; this.acc = 0; this.shake = 0; this.slow = 0;
    this.camPos = new THREE.Vector3(); this.look = new THREE.Vector3(); this.dir = new THREE.Vector3();
    this.bind();
    this.newRace(true);
    this.resize();
    // build every shader before the first frame, so nothing stutters mid-race
    await r.compileAsync(scene, this.camera);
    this.menu();
    if (!flags.has('manual')) { this.last = performance.now(); r.setAnimationLoop((t) => this.tick(t)); }
  }

  async load() {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), tl = new THREE.TextureLoader(), out = { tex: {} }, jobs = [];
    let done = 0;
    const step = () => { done++; $('bar').style.width = Math.round(done / jobs.length * 100) + '%'; };
    for (const n of ['city', 'car_ramjet', 'car_wedge', 'car_spike']) jobs.push(loader.loadAsync(`assets/${n}.glb`).then((g) => { out[n] = g.scene; step(); }));
    for (const n of ['facade_a', 'facade_b', 'shop', 'pave', 'plate']) {
      out.tex[n] = {};
      for (const k of ['col', 'nrm', 'orm']) jobs.push(tl.loadAsync(`assets/${n}_${k}.webp`).then((t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
        if (k === 'col') t.colorSpace = THREE.SRGBColorSpace;
        out.tex[n][k] = t; step();
      }));
    }
    jobs.push(Promise.all(['700 20px Orbitron', '600 20px Exo2'].map((f) => document.fonts.load(f))).then(step));
    await Promise.all(jobs);
    return out;
  }

  newRace(demo = false) {
    this.demo = demo;
    this.views?.forEach((v) => { this.scene.remove(v.root); v.paint.dispose(); v.fm.dispose(); v.root.traverse((o) => o.isMesh && o.geometry.dispose()); });
    const order = TEAMS.map((_, i) => i).filter((i) => i !== this.team);
    if (!flags.has('manual')) order.sort(() => Math.random() - 0.5);
    order.splice(4, 0, this.team);
    const t = this.world.track;
    this.cars = order.map((ti, k) => {
      const c = new Car(t, TEAMS[ti], ti === this.team);
      c.place_(-12 - k * 8, 3.15 * (k % 2 ? 1 : -1));
      c.skill = c.isPlayer ? 1 : 0.9 + 0.012 * ((k * 5) % 8);
      return c;
    });
    this.player = this.cars.find((c) => c.isPlayer);
    this.views = this.cars.map((c) => new CarView(this.scene, this.assets, c));
    this.view = this.views[this.cars.indexOf(this.player)];
    this.state = 'countdown'; this.count = 3.6; this.lastCount = 4; this.time = 0; this.msg = ''; this.msgT = 0; this.hint = 9; this.after = 0;
    this.paused = false;
    this.snapCamera();
  }

  say(s, t = 1.6) { this.msg = s; this.msgT = t; }

  bind() {
    addEventListener('resize', () => this.resize());
    addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys[e.code] = true;
      if (e.code === 'KeyL') this.setQuality((this.q + 1) % 3, true);
      if (e.code === 'KeyM') this.audio.on = !this.audio.on;
      if (this.demo) return;
      if (e.code === 'KeyC') { this.camMode = (this.camMode + 1) % 3; this.snapCamera(); }
      if (e.code === 'KeyR' && this.state === 'racing') { const p = this.player, i = p.idx, a = this.world.track.at(i); Object.assign(p.pos, a); p.yaw = this.world.track.yawAt(i); p.vel.x = p.vel.z = 0; p.snapshot(); this.snapCamera(); }
      if (e.code === 'Escape' || e.code === 'KeyP') this.pause(!this.paused);
    });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });
    document.querySelectorAll('[data-team]').forEach((b) => b.addEventListener('click', () => { this.team = Number(b.dataset.team); this.newRace(true); this.menu(); }));
    $('start').addEventListener('click', () => this.start());
    $('laps').addEventListener('click', () => { this.laps = this.laps % 3 + 1; $('laps').textContent = `Laps: ${this.laps}`; });
    $('quality').addEventListener('click', () => this.setQuality((this.q + 1) % 3, true));
    $('resume').addEventListener('click', () => this.pause(false));
    $('again').addEventListener('click', () => this.start());
    $('quit').addEventListener('click', () => { this.newRace(true); this.menu(); });
  }

  show(id) { for (const s of ['loading', 'menu', 'panel']) $(s).hidden = s !== id; }

  menu() {
    this.show('menu');
    this.hud.clear();
    document.querySelectorAll('[data-team]').forEach((b) => b.classList.toggle('on', Number(b.dataset.team) === this.team));
    $('laps').textContent = `Laps: ${this.laps}`;
    $('quality').textContent = `Graphics: ${QUALITY[this.q].name}`;
  }

  start() { this.audio.start(); this.newRace(false); this.show(null); $('view').focus(); }

  pause(p) {
    if (this.state === 'done' || this.demo) return;
    this.paused = p;
    if (p) { $('title2').textContent = 'Paused'; $('table').innerHTML = ''; $('resume').hidden = false; this.show('panel'); } else this.show(null);
  }

  setQuality(q, chosen) {
    this.q = q;
    if (chosen) { this.chosen = true; store.set('adt-quality', q); }
    $('quality').textContent = `Graphics: ${QUALITY[q].name}`;
    this.resize();
    if (!this.demo) this.say(QUALITY[q].name.toUpperCase() + ' GRAPHICS', 1.4);
  }

  resize() {
    const w = innerWidth, h = innerHeight, q = QUALITY[this.q], ratio = flags.has('ratio') ? Number(flags.get('ratio')) : Math.min(q.ratio, Math.max(1, devicePixelRatio) * q.ratio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setup(q, w, h, ratio);
    this.world.mirror.size(w * ratio * (q.mirror || 0.1), h * ratio * (q.mirror || 0.1));
    this.world.roadMat.uniforms.uReflOn.value = q.mirror ? 1 : 0;
    this.world.moteMat.uniforms.uH.value = this.fx.mat.uniforms.uH.value = h * ratio;
    this.hud.size(w, h);
  }

  input(dt) {
    const k = this.keys, p = this.player, pad = navigator.getGamepads?.().find((g) => g), b = (i) => pad?.buttons[i]?.value || 0;
    let st = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    if (pad && Math.abs(pad.axes[0]) > 0.15) st = pad.axes[0];
    p.throttle = Math.max(k.KeyW || k.ArrowUp ? 1 : 0, b(7));
    p.brake = Math.max(k.KeyS || k.ArrowDown ? 1 : 0, b(6));
    const rate = (Math.abs(st) > Math.abs(p.steer) ? 4.5 : 9) * dt;
    p.steer += Math.min(rate, Math.max(-rate, st - p.steer));
    p.wantDrift = !!(k.Space || b(0) > 0.5);
    p.wantBoost = !!(k.ShiftLeft || k.ShiftRight || k.KeyN || b(2) > 0.5);
  }

  /** One physics step (1/60 s) of the whole race. */
  step(dt) {
    if (this.demo) return;
    if (this.state === 'countdown') {
      this.count -= dt;
      const c = Math.ceil(this.count - 0.6);
      if (c < this.lastCount && c >= 1) { this.lastCount = c; this.say(String(c), 0.9); this.audio.tone(440, 0.18); }
      if (this.count <= 0.6) { this.state = 'racing'; this.say('GO!', 1); this.audio.tone(880, 0.5); }
    }
    const racing = this.state !== 'countdown', p = this.player;
    if (racing) this.time += dt;
    this.input(dt);
    for (const c of this.cars) {
      if (c !== p || p.finished || flags.has('auto')) {
        c.think(dt, this.cars);
        c.rubber = c === p ? 1 : Math.min(1.07, Math.max(0.93, 1 - (c.total - p.total) / 2500));
      }
      c.step(dt, racing, this.time, this.laps);
      if (racing && this.world.collect(c.pos, c.idx)) {
        c.aether = Math.min(1, c.aether + 0.15);
        if (c === p) { this.audio.tone(700, 0.25, 'sine', 0.25, 1500); for (let i = 0; i < 16; i++) this.fx.add(c.pos.x, c.pos.y + 1, c.pos.z, c.vel.x + (Math.random() - 0.5) * 9, Math.random() * 5, c.vel.z + (Math.random() - 0.5) * 9, 0.5, 0.09, 0, [0.2, 0.9, 1.2], true, 6); }
      }
      this.trail(c, dt);
    }
    const hit = Math.max(collide(this.cars), p.wallHit * 0.6);
    if (hit > 2) { this.audio.hit(hit / 14); this.shake = Math.max(this.shake, Math.min(0.7, hit / 22)); }
    for (const e of p.events.splice(0)) {
      if (e === 'mini') this.audio.tone(220, 0.4, 'sawtooth', 0.12, 660);
      if (e === 'land') { this.audio.hit(0.4); this.shake = Math.max(this.shake, 0.3); }
      if (e === 'lap' && !p.finished) { this.say(p.laps === this.laps - 1 ? 'FINAL LAP' : `LAP ${p.laps + 1}`, 2); this.audio.tone(660, 0.4); }
    }
    [...this.cars].sort((a, b) => a.finished !== b.finished ? (a.finished ? -1 : 1) : a.finished ? a.finishTime - b.finishTime : b.total - a.total).forEach((c, i) => { c.place = i + 1; });
    if (this.state === 'racing' && p.finished) { this.state = 'finished'; this.say(`FINISH  ${nth(p.place)}`, 4); this.audio.tone(523, 0.8); }
    if (this.state === 'finished' && (this.after += dt) > 5) this.results();
    this.msgT -= dt;
    this.hint -= racing ? dt : 0;
  }

  trail(c, dt) {
    const v = this.view.root.position;
    if ((c.pos.x - v.x) ** 2 + (c.pos.z - v.z) ** 2 > 6400) return;
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw), at = (x, z) => [c.pos.x + x * k + z * s, c.pos.z - x * s + z * k];
    if ((c.drifting || Math.abs(c.slip) > 6) && c.air < 0.1 && Math.random() < 0.75) {
      for (const x of [-0.9, 0.9]) { const [a, b] = at(x, 1.5); this.fx.add(a, c.pos.y + 0.2, b, c.vel.x * 0.3 + (Math.random() - 0.5) * 2, 0.7 + Math.random(), c.vel.z * 0.3 + (Math.random() - 0.5) * 2, 0.9, 0.7, 3.2, [0.20, 0.18, 0.21], false); }
    }
    if (c.wallHit > 1 || (c.offroad && Math.abs(c.lat) > 9.7 && Math.abs(c.speed) > 15 && Math.random() < 0.5)) {
      const sd = Math.sign(c.lat), n = c.wallHit > 5 ? 14 : 3, [a, b] = at(sd * 1.05, -0.5);
      for (let i = 0; i < n; i++) this.fx.add(a, c.pos.y + 0.6, b, c.vel.x * (0.5 + Math.random() * 0.4) + (Math.random() - 0.5) * 6, 1 + Math.random() * 4, c.vel.z * (0.5 + Math.random() * 0.4) + (Math.random() - 0.5) * 6, 0.3 + Math.random() * 0.4, 0.05, 0, [1.4, 0.65, 0.2], true, 14);
    }
  }

  results() {
    this.state = 'done';
    const left = (c) => c.finished ? c.finishTime : this.time + (this.laps * this.world.track.length - c.total) / Math.max(c.total / this.time, 30);
    const rows = [...this.cars].sort((a, b) => left(a) - left(b));
    $('title2').textContent = `${nth(rows.indexOf(this.player) + 1)} place`;
    $('table').innerHTML = rows.map((c, i) => `<tr class="${c === this.player ? 'me' : ''}"><td>${i + 1}</td><td>${c.team.name}</td><td>${fmt(left(c))}</td></tr>`).join('');
    $('resume').hidden = true;
    this.show('panel');
  }

  camTarget() {
    const v = this.view.root.position, c = this.player, f = new THREE.Vector3(-Math.sin(this.view.yaw ?? c.yaw), 0, -Math.cos(this.view.yaw ?? c.yaw));
    const sp = Math.hypot(c.vel.x, c.vel.z);
    if (sp > 5) f.lerp(new THREE.Vector3(c.vel.x / sp, 0, c.vel.z / sp), 0.4).normalize();
    const [back, up, ahead, h] = [[6.7, 2.15, 6, 0.95], [5.0, 1.45, 7, 0.95], [-0.7, 1.12, 14, 0.9]][this.camMode], sl = this.world.track.slopeAt(c.idx);
    return [new THREE.Vector3(v.x - f.x * back, v.y + up - sl * back * 0.7, v.z - f.z * back), new THREE.Vector3(v.x + f.x * ahead, v.y + h + sl * ahead, v.z + f.z * ahead)];
  }

  snapCamera() {
    this.view.update(1, 0, this.camera.position, this.world.roadMat, this.cars.indexOf(this.player), true);
    const [a, b] = this.camTarget();
    this.camPos.copy(a); this.look.copy(b);
  }

  moveCamera(dt) {
    const cam = this.camera, c = this.player;
    if (this.free) { cam.position.set(...this.free[0]); cam.lookAt(...this.free[1]); cam.fov = this.free[2] || 60; cam.updateProjectionMatrix(); return; }
    if (this.demo) {
      const a = uniforms.uTime.value * 0.16 + 0.55, v = this.view.root.position;
      cam.position.set(v.x + Math.sin(a) * 5.6, v.y + 1.35, v.z + Math.cos(a) * 5.6);
      cam.lookAt(v.x, v.y + 0.62, v.z); cam.fov = 48; cam.updateProjectionMatrix();
      return;
    }
    const [a, b] = this.camTarget(), k = this.camMode === 2 ? 1 : 1 - Math.exp(-dt * 9), kl = this.camMode === 2 ? 1 : 1 - Math.exp(-dt * 13);
    this.camPos.lerp(a, k); this.look.lerp(b, kl);
    const t = this.world.track, fy = t.roadY(this.camPos, t.locate(this.camPos, c.idx)) + 0.8;
    if (this.camPos.y < fy) this.camPos.y = fy;
    this.shake = Math.max(0, this.shake - dt * 1.5);
    const sp = Math.min(1.3, Math.abs(c.speed) / 74), j = this.shake * 0.22 + (sp > 0.8 ? (sp - 0.8) * 0.03 : 0) + (c.offroad && c.speed > 10 ? 0.03 : 0), r = () => (Math.random() - 0.5) * 2 * j;
    cam.position.set(this.camPos.x + r(), this.camPos.y + r(), this.camPos.z + r());
    cam.lookAt(this.look);
    cam.rotateZ(-c.roll * 0.35);
    cam.fov = lerp(cam.fov, 62 + sp * 16 + (c.boosting ? 9 : 0), Math.min(1, dt * 3));
    cam.updateProjectionMatrix();
  }

  tick(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.paused) {
      this.acc += dt;
      while (this.acc >= 1 / 60) { this.step(1 / 60); this.acc -= 1 / 60; }
    }
    this.draw(this.paused ? 0 : dt, this.acc * 60);
    // too slow on this computer: step down by itself once or twice, unless the player chose a level
    if (!this.chosen && document.visibilityState === 'visible') {
      this.slow = dt > 1 / 32 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
      if (this.slow > 3 && this.q > 0) { this.slow = -2; this.setQuality(this.q - 1, false); }
    }
  }

  draw(dt, alpha) {
    uniforms.uTime.value += dt;
    this.frame++;
    this.views.forEach((v, k) => v.update(alpha, dt, this.camera.position, this.world.roadMat, k, v === this.view));
    this.moveCamera(dt);
    this.fill.position.copy(this.camera.position).y += 1.6;
    const cam = this.camera, w = this.world, t = w.track;
    cam.updateMatrixWorld();
    cam.getWorldDirection(this.dir);
    const flat = this.dir.clone().setY(0).normalize();
    w.update(dt, cam, flat, this.player, this.frame, this.demo || !!this.free);
    this.fx.update(dt);
    const r = this.renderer;
    r.info.reset();
    if (QUALITY[this.q].mirror) {
      const i = (t.locate(cam.position, this.player.idx) + 9) % t.n, p = t.at(i), sl = t.slopeAt(i);
      const n = new THREE.Vector3(t.R[i * 2 + 1] * -sl, 1, t.R[i * 2] * sl).normalize();
      w.mirror.render(r, this.scene, cam, new THREE.Vector3(p.x, p.y, p.z), n, w.roadMat);
    }
    const u = this.post.final.uniforms, c = this.player;
    u.uSpeed.value = this.demo || this.free ? 0 : Math.max(0, Math.min(1.2, (c.speed - 25) / 50)) * (c.boosting ? 1.5 : 1);
    u.uBoost.value = lerp(u.uBoost.value, c.boosting && !this.demo ? 1 : 0, 0.1);
    u.uTime.value = uniforms.uTime.value;
    this.post.composer.render(dt);
    if (!this.demo) this.hud.draw({ player: c, cars: this.cars, time: this.time, laps: this.laps, msg: this.msg, msgT: this.msgT, hint: this.hint });
    this.audio.update(c, this.state !== 'countdown', this.paused || this.demo);
  }
}

const game = window.game = new Game();
game.init().catch((e) => { console.error(e); $('note').textContent = 'The game could not start: ' + e.message; });
