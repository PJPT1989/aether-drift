// Aether Drift in three.js: loading, tracks, the race flow of every mode, camera and quality.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { lerp } from './car.js';
import { Race } from './race.js';
import { TEAMS } from './teams.js';
import { TRACKS } from './track.js';
import { THEMES } from './themes.js';
import { World } from './world.js';
import { WildWorld } from './wilds.js';
import { tileArray } from './daylight.js';
import { makeSky } from './sky.js';
import { CarView, Particles } from './cars3d.js';
import { Events3D } from './events3d.js';
import { Post } from './post.js';
import { Hud, nth } from './hud.js';
import { Audio } from './audio.js';
import { inviteCode, LAPS, Net, testArgs } from './net.js';
import { POINTS, UI } from './ui.js';
import { uniforms } from './materials.js';

const $ = (id) => document.getElementById(id);
const flags = new URLSearchParams(location.search);
const QUALITY = [
  { name: 'Low', ratio: 0.75, mirror: 0, msaa: 0, bloom: false, shadow: 0 },
  { name: 'Medium', ratio: 1, mirror: 0.4, msaa: 2, bloom: true, shadow: 2048 },
  { name: 'High', ratio: 1.5, mirror: 0.6, msaa: 4, bloom: true, shadow: 4096 },
];
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const frame = () => new Promise((r) => { const t = setTimeout(r, 200); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); });

// what each stage needs besides the cars
const FACADES = ['facade_a', 'facade_b', 'shop', 'pave', 'plate'];
const NEEDS = [['city', ...FACADES], ['city', 'common', 'outskirts', 'land'], ['city', 'common', 'amonkhet', 'land'], ['city', 'common', 'jungle', 'land'], ['city', 'common', 'amonkhet', 'land'], ['city', 'common', ...FACADES]];
const CARS = TEAMS.map((t) => 'car_' + t.model);

class Game {
  async init() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.LinearSRGBColorSpace;      // the last pass does its own conversion
    r.info.autoReset = false;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    this.q = Number(flags.get('q') ?? store.get('adt-quality') ?? 1);
    this.chosen = flags.has('q') || store.get('adt-quality') !== null;
    this.assets = { tex: {} }; this.jobs = {};
    this.gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); this.tl = new THREE.TextureLoader();
    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0, 0.0026);
    this.camera = new THREE.PerspectiveCamera(68, 1.78, 0.15, 5200);
    this.fill = new THREE.PointLight(new THREE.Color(0.75, 0.82, 1), 30, 26, 1.4);     // keeps the car readable from behind at night
    scene.add(this.fill);
    this.fx = new Particles(scene);
    this.post = new Post(r, scene, this.camera);
    this.hud = new Hud($('hud'));
    this.audio = new Audio();
    this.audio.on = store.get('adt-sound') !== 'off';
    this.playerName = store.get('adt-name') || 'Racer';
    this.net = new Net({
      lobby: () => { if (!this.race || this.demo) this.lobby(); }, status: (s) => this.ui.status(s), start: (c) => this.netStart(c), go: () => this.race?.go(),
      again: () => this.toMenu(() => this.lobby()), left: (why) => this.toMenu(() => { this.mode = ''; this.ui.mp('', why); }), note: (s) => { this.note = s; this.noteT = 3; },
    });
    this.ui = new UI(this);
    this.keys = {};
    this.mode = ''; this.pickTrack = 0;
    this.team = Number(flags.get('team') ?? store.get('adt-team') ?? 0);
    this.laps = Number(flags.get('laps') ?? 3);
    this.camMode = 0; this.frame = 0; this.acc = 0; this.shake = 0; this.slow = 0; this.noteT = 0;
    this.camPos = new THREE.Vector3(); this.look = new THREE.Vector3(); this.dir = new THREE.Vector3();
    this.bind();
    await this.setTrack(Number(flags.get('track') ?? 0));
    this.newRace({ demo: true });
    this.resize();
    await this.warm();
    this.ui.loading(null);
    if (testArgs.host) { this.mode = 'net'; this.net.host('Host'); } else if (testArgs.join) { this.mode = 'net'; this.net.join(testArgs.join, 'Guest'); } else if (inviteCode()) { this.act('mp'); } else this.ui.title();
    if (!flags.has('manual')) { this.last = performance.now(); r.setAnimationLoop((t) => this.tick(t)); }
    this.booted = true;
  }

  get quality() { return QUALITY[this.q]; }

  // --- loading ------------------------------------------------------------------------

  fetchPart(n) {
    return this.jobs[n] ||= (async () => {
      const tex = async (f, srgb) => { const t = await this.tl.loadAsync(`assets/${f}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
      if (FACADES.includes(n)) { const [col, nrm, orm] = await Promise.all(['col', 'nrm', 'orm'].map((k) => tex(`${n}_${k}`, k === 'col'))); this.assets.tex[n] = { col, nrm, orm }; } else if (n === 'land') {
        const [c, m, l] = await Promise.all([tex('land_col'), tex('land_nrm'), tex('leaves', true)]);
        this.assets.land = { col: tileArray(c.image, true), nrm: tileArray(m.image, false) };
        l.wrapS = l.wrapT = THREE.ClampToEdgeWrapping;
        this.assets.tex.leaves = l;
      } else if (n === 'fonts') await Promise.all(['700 20px Orbitron', '600 20px Exo2'].map((f) => document.fonts.load(f)));
      else this.assets[n] = (await this.gltf.loadAsync(`assets/${n}.glb`)).scene;
    })().catch((e) => { delete this.jobs[n]; throw e; });
  }

  /** Loads what stage `i` needs, throws the last one away and builds this one. */
  async setTrack(i) {
    if (this.world?.track.index === i) return;
    const name = TRACKS[i].name, list = [...NEEDS[i], ...CARS, 'fonts'];
    let done = 0;
    this.ui.loading(`Loading ${name}`, 0.05);
    await Promise.all(list.map((n) => this.fetchPart(n).then(() => this.ui.loading(`Loading ${name}`, 0.05 + 0.75 * ++done / list.length))));
    this.ui.loading(`Building ${name}`, 0.85);
    await frame();
    this.clearCars();
    this.world?.dispose(); this.sky?.dispose();
    if (this.sky) this.scene.remove(this.sky.dome);
    const th = THEMES[i], sky = this.sky = makeSky(this.renderer, th);
    this.scene.environment = sky.env;
    this.scene.add(sky.dome);
    this.fill.intensity = th.night ? 30 : 0;
    this.world = new (th.night ? World : WildWorld)(this.scene, this.assets, i, sky);
    this.events3d = new Events3D(this.world, this.fx);
    this.post.exp = th.exp; this.post.day = !th.night;
    this.hud.setTrack(this.world.track); this.hud.day = !th.night;
    this.resize();
  }

  /** Builds every shader before the first frame, so nothing stutters mid-race. */
  async warm() {
    this.ui.loading('Warming up the engines', 0.95);
    await frame();
    await this.renderer.compileAsync(this.scene, this.camera);
    // that leaves out the shadow passes and sends nothing to the graphics card: draw everything once,
    // also what is hidden or out of sight now
    const shown = [], rt = new THREE.WebGLRenderTarget(64, 36, { type: THREE.HalfFloatType });
    this.scene.traverse((o) => { shown.push([o, o.visible, o.frustumCulled, o.count]); o.visible = true; o.frustumCulled = false; if (o.isInstancedMesh && !o.count) o.count = 1; });
    this.renderer.setRenderTarget(rt);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    for (const [o, v, f, n] of shown) { o.visible = v; o.frustumCulled = f; if (o.isInstancedMesh) o.count = n; }
    rt.dispose();
  }

  clearCars() { this.views?.forEach((v) => v.dispose()); this.views = []; }

  // --- races --------------------------------------------------------------------------

  /** opt: demo (only a car to look at behind a menu), grid, me, role for online races. */
  newRace(opt = {}) {
    this.demo = !!opt.demo;
    this.clearCars();
    for (const e of this.race?.hazards.events || []) this.audio.event('end', e);
    for (const e of [...this.events3d.live.keys()]) this.events3d.end(e);
    this.race = new Race(this.world.track, { team: this.team, laps: this.laps, shuffle: !flags.has('manual'), emit: (n, d) => this.hear(n, d), ...opt });
    this.player = this.race.player;
    this.views = this.race.cars.map((c) => new CarView(this.scene, this.assets, c));
    this.view = this.views[this.race.cars.indexOf(this.player)];
    if (this.demo) { this.views.forEach((v) => { v.root.visible = v === this.view; }); }
    this.msg = ''; this.msgT = 0; this.hint = 9; this.paused = false; this.acc = 0;
    this.world.roadMat.uniforms.uCar.value.forEach((v) => v.set(0, -999, 0, 0));
    this.snapCamera();
  }

  /** Loads a stage and lines up a race on it. */
  async begin(track, opt) {
    if (this.busy) return;
    this.busy = true;
    try {
      this.ui.hide(); this.hud.clear();
      const fresh = this.world.track.index !== track;
      await this.setTrack(track);
      this.newRace(opt);
      if (fresh) await this.warm();
      // the first pictures upload textures and models: better now than after the lights
      for (let i = 0; i < 3 && !flags.has('manual'); i++) { this.draw(0, 1); await frame(); }
      this.last = performance.now();
      this.ui.loading(null);
      $('view').focus();
    } catch (e) { console.error(e); this.ui.loading(null); this.busy = false; this.toMenu(() => this.ui.title()); this.ui.status('Loading failed: ' + e.message); return; }
    this.busy = false;
  }

  netStart(c) {
    this.mode = 'net'; this.laps = c.laps;
    this.begin(c.track, { grid: c.grid, me: this.net.id, role: this.net.role, laps: c.laps }).then(() => { if (this.net.role) this.net.ready(this.race); });
  }

  toMenu(then) { this.newRace({ demo: true }); this.hud.clear(); then(); }

  lobby() { if (this.busy) return; this.mode = 'net'; const p = this.net.players[this.net.id]; if (p && p.team !== this.team) { this.team = p.team; this.newRace({ demo: true }); } this.ui.lobby(this.net);
    if (testArgs.start && this.net.isHost && Object.keys(this.net.players).length >= Number(testArgs.start)) { this.net.laps = Number(testArgs.laps ?? 1); this.net.track = Number(testArgs.track ?? 0); testArgs.start = 0; setTimeout(() => this.net.startRace(), 200); }
  }

  /** Everything the race wants shown or heard. */
  hear(n, d) {
    if (this.demo) return;
    if (this.mode === 'net') this.net.relay(n, d);
    this.events3d.hear(n, d, this.camera.position);
    const p = this.player, near = (q) => { const x = q.x - this.camera.position.x, z = q.z - this.camera.position.z, l = Math.hypot(x, z); return { dist: l, pan: l > 1 ? (x * -this.dir.z + z * this.dir.x) / l : 0 }; };
    const say = (s, t = 1.6) => { this.msg = s; this.msgT = t; }, shake = (k) => { this.shake = Math.max(this.shake, k); };
    if (n === 'count') { say(String(d), 0.9); this.sound('count', d); } else if (n === 'go') { say('GO!', 1); this.sound('go'); } else if (n === 'orb') {
      if (d !== p) return;
      this.sound('orb');
      for (let i = 0; i < 16; i++) this.fx.add(d.pos.x, d.pos.y + 1, d.pos.z, d.vel.x + (Math.random() - 0.5) * 9, Math.random() * 5, d.vel.z + (Math.random() - 0.5) * 9, 0.5, 0.09, 0, [0.2, 0.9, 1.2], true, 6);
    } else if (n === 'mini') this.sound('mini');
    else if (n === 'land') { this.sound('land'); shake(0.3); } else if (n === 'lap' && !p.finished) { const last = p.laps === this.race.laps - 1; say(last ? 'FINAL LAP' : `LAP ${p.laps + 1}`, 2); this.sound(last ? 'finalLap' : 'lap'); } else if (n === 'hit') { this.sound('hit', d); shake(Math.min(0.7, d / 22)); } else if (n === 'spun') { say('SPIN OUT', 1.2); this.sound('spun'); shake(0.5); } else if (n === 'bump') { this.sound('bump'); shake(0.6); } else if (n === 'finish') { say(`FINISH  ${nth(d)}`, 4); this.sound('finish', d); } else if (n === 'begin' || n === 'end') this.sound(n, d);      // the event itself: kind, s0, len
    else if (n === 'blast') { const q = near(d.pos); this.sound('blast', { kind: d.e.kind, ...q }); if (q.dist < 60) shake(0.5 * (1 - q.dist / 60)); } else if (n === 'thud') { const q = near(d); this.sound('thud', q); if (q.dist < 40) shake(0.3); } else if (n === 'bolt') { const q = near(d.pos); this.sound('bolt', q); if (q.dist < 80) { this.flash = 1; shake(0.4); } } else if (n === 'results') this.over(d);
  }

  sound(n, d) { this.audio.event(n, d); }

  over(list) {
    this.last_ = list;
    const me = this.race.cars.indexOf(this.player);
    if (this.mode === 'gp') for (const r of list) { this.gp.points[r.team] += POINTS[r.place - 1] || 0; if (r.place === 1) this.gp.wins[r.team] = (this.gp.wins[r.team] || 0) + 1; }
    this.hud.clear();
    this.ui.results(list, me);
  }

  // --- menus --------------------------------------------------------------------------

  setName(n) { this.playerName = n.trim().slice(0, 16) || 'Racer'; store.set('adt-name', this.playerName); }

  act(a, v) {
    this.audio.start();
    const ui = this.ui, net = this.net;
    switch (a) {
      case 'quick': this.mode = 'quick'; ui.tracks(this.pickTrack); break;
      case 'gp': this.mode = 'gp'; this.gp = { leg: 0, points: TEAMS.map(() => 0), wins: {} }; ui.teams(this.team); break;
      case 'mp': this.mode = 'net'; ui.mp(inviteCode()); break;
      case 'track': this.pickTrack = Number(v); ui.tracks(this.pickTrack); break;
      case 'laps': this.laps = LAPS[(LAPS.indexOf(this.laps) + 1) % LAPS.length]; ui.tracks(this.pickTrack); break;
      case 'teams': ui.teams(this.team); break;
      case 'team': this.team = Number(v); store.set('adt-team', v); this.newRace({ demo: true }); ui.teams(this.team); break;
      case 'race': if (this.mode === 'gp') { this.laps = Number(flags.get('laps') ?? 3); this.begin(0); } else this.begin(this.pickTrack); break;
      case 'leg': this.gp.leg++; this.begin(this.gp.leg); break;
      case 'standings': ui.standings(this.gp, this.team); break;
      case 'restart': this.newRace(); ui.hide(); $('view').focus(); break;
      case 'resume': this.pause(false); break;
      case 'quit': net.leave(); this.toMenu(() => { this.mode = ''; ui.title(); }); break;
      case 'quality': this.setQuality((this.q + 1) % 3, true); this.refresh(); break;
      case 'sound': this.setSound(!this.audio.on); this.refresh(); break;
      case 'host': net.host(this.playerName); break;
      case 'join': net.join($('pcode').value, this.playerName); break;
      case 'copy': net.copyCode(); break;
      case 'pick': net.pick(Number(v)); break;
      case 'ntrack': net.set('track', (net.track + Number(v) + TRACKS.length) % TRACKS.length); break;
      case 'nlaps': net.set('laps', LAPS[(LAPS.indexOf(net.laps) + 1) % LAPS.length]); break;
      case 'nbots': net.set('bots', !net.bots); break;
      case 'nstart': net.startRace(); break;
      case 'room': net.backToRoom(); break;
      case 'back': if (ui.name === 'teams' && this.mode === 'quick') ui.tracks(this.pickTrack); else if (ui.name === 'lobby') { net.leave(); net.status = ''; ui.mp(''); } else { net.leave(); this.mode = ''; ui.title(); } break;
    }
  }

  refresh() { if (this.ui.name === 'title') this.ui.title(); else if (this.ui.name === 'pause') this.ui.pause(); }
  setSound(on) { this.audio.on = on; store.set('adt-sound', on ? 'on' : 'off'); }

  pause(p) {
    if (this.demo || this.busy || this.race.state === 'done') return;
    this.paused = p && this.mode !== 'net';
    if (p) this.ui.pause(); else { this.ui.hide(); $('view').focus(); }
  }

  bind() {
    addEventListener('resize', () => this.resize());
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const playing = !this.demo && !this.ui.name;
      if (playing && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys[e.code] = true;
      if (e.code === 'KeyL') { this.setQuality((this.q + 1) % 3, true); this.refresh(); }
      if (e.code === 'KeyM') { this.setSound(!this.audio.on); this.refresh(); }
      if (this.demo || !this.race) return;
      if (e.code === 'KeyC') { this.camMode = (this.camMode + 1) % 3; this.snapCamera(); }
      if (e.code === 'KeyR' && playing && this.race.state === 'racing') { const p = this.player, i = p.idx, a = this.world.track.at(i); Object.assign(p.pos, a); p.yaw = this.world.track.yawAt(i); p.vel.x = p.vel.z = 0; p.snapshot(); this.snapCamera(); }
      if (e.code === 'Escape' || e.code === 'KeyP') this.pause(this.ui.name !== 'pause');
    });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });
    addEventListener('pagehide', () => this.net.leave());
    // online, a hidden tab gets no pictures but its race has to go on
    setInterval(() => { if (document.hidden && this.mode === 'net' && !this.demo && !this.busy && this.booted) { const n = performance.now(), dt = Math.min(1.5, (n - this.last) / 1000); this.last = n; this.run(dt); } }, 100);
  }

  setQuality(q, chosen) {
    this.q = q;
    if (chosen) { this.chosen = true; store.set('adt-quality', q); }
    this.resize();
    if (!this.demo) { this.msg = QUALITY[q].name.toUpperCase() + ' GRAPHICS'; this.msgT = 1.4; }
  }

  resize() {
    if (!this.world) return;
    const w = innerWidth, h = innerHeight, q = this.quality, ratio = flags.has('ratio') ? Number(flags.get('ratio')) : Math.min(q.ratio, Math.max(1, devicePixelRatio) * q.ratio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setup(q, w, h, ratio);
    const k = this.world;
    k.mirror?.size(w * ratio * (q.mirror || 0.1), h * ratio * (q.mirror || 0.1));
    k.roadMat.uniforms.uReflOn.value = q.mirror ? 1 : 0;
    k.shadows?.(q.shadow);
    k.moteMat.uniforms.uH.value = this.fx.mat.uniforms.uH.value = h * ratio;
    this.hud.size(w, h);
  }

  // --- driving ------------------------------------------------------------------------

  input(p, dt) {
    const off = !!this.ui.name, k = off ? {} : this.keys, pad = off ? null : navigator.getGamepads?.().find((g) => g), b = (i) => pad?.buttons[i]?.value || 0;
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
    const r = this.race;
    if (r.state === 'done') { if (this.mode !== 'net') return; }
    r.step(dt, flags.has('auto') || testArgs.bot || r.state === 'done' ? null : (c, t) => this.input(c, t));
    if (this.mode === 'net') this.net.tick(dt);
    for (const c of r.cars) this.trail(c);
    this.msgT -= dt; this.noteT -= dt;
    if (r.state === 'racing') this.hint -= dt;
  }

  trail(c) {
    const v = this.view.root.position, th = this.world.th, t = this.world.track;
    if ((c.pos.x - v.x) ** 2 + (c.pos.z - v.z) ** 2 > 6400) return;
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw), at = (x, z) => [c.pos.x + x * k + z * s, c.pos.z - x * s + z * k];
    if ((c.drifting || Math.abs(c.slip) > 6) && c.air < 0.1 && Math.random() < 0.75) {
      const col = th.night ? [0.20, 0.18, 0.21] : [0.62, 0.58, 0.54];
      for (const x of [-0.9, 0.9]) { const [a, b] = at(x, 1.5); this.fx.add(a, c.pos.y + 0.2, b, c.vel.x * 0.3 + (Math.random() - 0.5) * 2, 0.7 + Math.random(), c.vel.z * 0.3 + (Math.random() - 0.5) * 2, 0.9, 0.7, 3.2, col, false); }
    }
    // dust behind the wheels, thicker off the road
    if (!th.night && c.speed > 18 && c.air < 0.1 && t.inside[c.idx] < 0.3 && Math.random() < (c.offroad ? 0.9 : 0.10 + 0.25 * (th.road.dirt > 0.9))) { const [a, b] = at(Math.random() < 0.5 ? -0.9 : 0.9, 1.9), g = th.road.grime; this.fx.add(a, c.pos.y + 0.15, b, c.vel.x * 0.25, 0.8, c.vel.z * 0.25, 1.1, 0.6, 3.4, g.map((x) => x * 1.15 + 0.05), false); }
    const rail = t.def.edge !== 'none';
    if (c.wallHit > 1 || (rail && c.offroad && Math.abs(c.lat) > t.limit - 1.1 && Math.abs(c.speed) > 15 && Math.random() < 0.5)) {
      const sd = Math.sign(c.lat), n = c.wallHit > 5 ? 14 : 3, [a, b] = at(sd * 1.05, -0.5);
      for (let i = 0; i < n; i++) this.fx.add(a, c.pos.y + 0.6, b, c.vel.x * (0.5 + Math.random() * 0.4) + (Math.random() - 0.5) * 6, 1 + Math.random() * 4, c.vel.z * (0.5 + Math.random() * 0.4) + (Math.random() - 0.5) * 6, 0.3 + Math.random() * 0.4, 0.05, 0, [1.4, 0.65, 0.2], true, 14);
    }
  }

  // --- camera and picture -------------------------------------------------------------

  camTarget() {
    const v = this.view.root.position, c = this.player, yaw = this.view.yaw ?? c.yaw, f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const sp = Math.hypot(c.vel.x, c.vel.z);
    if (sp > 5 && c.spinT <= 0) f.lerp(new THREE.Vector3(c.vel.x / sp, 0, c.vel.z / sp), 0.4).normalize();
    if (c.spinT > 0) { const i = c.idx * 3, t = this.world.track; f.set(t.T[i], 0, t.T[i + 2]).normalize(); }      // spinning: look down the road
    const [back, up, ahead, h] = [[6.7, 2.15, 6, 0.95], [5.0, 1.45, 7, 0.95], [-0.7, 1.12, 14, 0.9]][this.camMode], sl = this.world.track.slopeAt(c.idx);
    return [new THREE.Vector3(v.x - f.x * back, v.y + up - sl * back * 0.7, v.z - f.z * back), new THREE.Vector3(v.x + f.x * ahead, v.y + h + sl * ahead, v.z + f.z * ahead)];
  }

  snapCamera() {
    this.view.update(1, 0, this.camera.position, this.world.roadMat, this.race.cars.indexOf(this.player), true);
    const [a, b] = this.camTarget();
    this.camPos.copy(a); this.look.copy(b);
  }

  moveCamera(dt) {
    const cam = this.camera, c = this.player;
    if (this.free) { cam.position.set(...this.free[0]); cam.lookAt(...this.free[1]); cam.fov = this.free[2] || 60; cam.updateProjectionMatrix(); return; }
    if (this.demo) {
      const a = uniforms.uTime.value * 0.16 + 0.55, v = this.view.root.position, wide = innerWidth / innerHeight > 1.1;
      cam.position.set(v.x + Math.sin(a) * 5.6, v.y + 1.35, v.z + Math.cos(a) * 5.6);
      cam.lookAt(v.x, v.y + 0.72, v.z);
      if (wide) cam.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.17, 0, innerWidth, innerHeight); else cam.clearViewOffset();
      cam.fov = 48; cam.updateProjectionMatrix();
      return;
    }
    if (cam.view?.enabled) cam.clearViewOffset();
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

  run(dt) { this.acc += dt; while (this.acc >= 1 / 60) { this.step(1 / 60); this.acc -= 1 / 60; } }

  tick(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    if (this.busy) return;
    this.last = now;
    if (!this.paused) this.run(dt);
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
    const w = this.world, t = w.track, c = this.player;
    this.views.forEach((v, k) => { if (!this.demo || v === this.view) v.update(alpha, dt, this.camera.position, w.roadMat, k, v === this.view); });
    this.moveCamera(dt);
    this.fill.position.copy(this.camera.position).y += 1.6;
    const cam = this.camera;
    cam.updateMatrixWorld();
    cam.getWorldDirection(this.dir);
    const flat = this.dir.clone().setY(0).normalize();
    this.scene.userData.free = !!this.free;
    this.events3d.eye = this.demo ? null : { pos: cam.position, dir: flat };
    this.events3d.update(dt, cam.position, this.race.hazards);
    w.update(dt, cam, flat, c, this.frame, this.demo && this.frame % 20 === 0 || !!this.free);
    this.fx.update(dt);
    const r = this.renderer;
    r.info.reset();
    if (this.quality.mirror && w.mirror) {
      const i = (t.locate(cam.position, c.idx) + 9) % t.n, p = t.at(i), sl = t.slopeAt(i);
      const n = new THREE.Vector3(t.R[i * 2 + 1] * -sl, 1, t.R[i * 2] * sl).normalize();
      w.mirror.render(r, this.scene, cam, new THREE.Vector3(p.x, p.y, p.z), n, w.roadMat);
    }
    const u = this.post.final.uniforms;
    this.flash = Math.max(0, (this.flash || 0) - dt * 4);
    u.uSpeed.value = this.demo || this.free ? 0 : Math.max(0, Math.min(1.2, (c.speed - 25) / 50)) * (c.boosting ? 1.5 : 1) * (this.post.day ? 0.6 : 1);
    u.uBoost.value = lerp(u.uBoost.value, c.boosting && !this.demo ? 1 : 0, 0.1);
    u.uTime.value = uniforms.uTime.value;
    u.uExp.value = this.post.exp * (1 + this.flash * 1.4 + (w.th.night ? 0 : w.insideNow * 0.5));
    u.uDay.value = this.post.day ? 1 : 0;
    this.post.composer.render(dt);
    if (!this.demo && this.race.state !== 'done') this.hud.draw({ race: this.race, msg: this.msg, msgT: this.msgT, hint: this.hint, note: this.race.state === 'waiting' ? 'Waiting for the other racers' : this.noteT > 0 ? this.note : '' });
    const kind = t.insideOf[c.idx] >= 0 && t.inside[c.idx] > 0.3 ? t.indoor[t.insideOf[c.idx]].kind : '';
    const rivals = this.demo ? [] : this.race.cars.filter((q) => q !== c).map((q) => { const x = q.pos.x - cam.position.x, z = q.pos.z - cam.position.z, l = Math.hypot(x, z) || 1; return { dist: l, pan: (x * -flat.z + z * flat.x) / l, speed: q.speed, boosting: q.boosting }; }).sort((a, b) => a.dist - b.dist).slice(0, 3);
    this.audio.update(c, !this.demo && !['countdown', 'waiting'].includes(this.race.state), this.paused || this.demo, { inside: t.inside[c.idx], kind, track: t.index, storm: Math.min(1, (w.fogMul - 1) / 5), rivals, menu: this.demo });
  }
}

const game = window.game = new Game();
game.init().catch((e) => { console.error(e); $('loading').hidden = false; $('note').textContent = 'The game could not start: ' + e.message; });
