// What the world events look like. Everything is built with the track and only shown, moved or
// resized during a race, so no shader has to be compiled while driving.
import * as THREE from 'three';
import { fold, HASH, propMaterial, uniforms } from './materials.js';
import { SPACING } from './track.js';

const ROWS = 80, COLS = 12;
const RIBBON = {      // the shader body: `q` = 0..1 along and across, `p` = metres, `k` = fade
  pipe_burst: `float n = fbm(p * .35 + vec2(0., t * .8)), m = smoothstep(.34, .56, n + edge * .25 - .12); vec3 c = mix(vec3(.02, .35, .50), vec3(.5, 1.5, 1.9), smoothstep(.5, .75, n)); col = c * (.9 + .5 * sin(t * 5. + n * 20.)); a = m * edge * .85;`,
  river_surge: `float n = fbm(p * .22 + vec2(t * .5, t * 1.3)), f = smoothstep(.52, .70, fbm(p * .7 + vec2(-t, t * 2.)) + (1. - edge) * .2); col = mix(vec3(.03, .10, .10), vec3(.13, .25, .28), n) + f * vec3(.38, .42, .42); a = smoothstep(0., .25, edge) * mix(.72, .92, f);`,
  scarabs: `float n = vn(p * 3. + t * 2.) * vn(p * 5. - t * 3.); col = mix(vec3(.01, .02, .02), vec3(.006, .055, .05), smoothstep(.2, .6, n)); a = smoothstep(.1, .5, edge + (vn(p * 2.) - .5) * .5) * .72;`,
  sand_drift: `float n = fbm(p * .5), r = .5 + .5 * sin(p.y * 5. + n * 9.); col = vec3(.46, .28, .135) * (.62 + .35 * n + .16 * r) * lit; a = smoothstep(.02, .22, edge + (n - .5) * .3);`,
};

/** A patch of something lying along the road, its rows laid out when an event starts. */
class Ribbon {
  constructor(parent, kind) {
    const g = this.g = new THREE.BufferGeometry(), n = (ROWS + 1) * (COLS + 1), ix = [], q = [];
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) { q.push(r / ROWS, c / COLS); if (r && c) { const a = r * (COLS + 1) + c, b = a - COLS - 1; ix.push(b - 1, b, a - 1, b, a, a - 1); } }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aQ', new THREE.Float32BufferAttribute(q, 2));
    g.setIndex(ix);
    this.u = { uTime: uniforms.uTime, uK: { value: 0 } };
    const m = this.m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      vertexShader: 'attribute vec2 aQ; varying vec2 vQ; varying vec3 vW; void main(){ vQ = aQ; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 vQ; varying vec3 vW; uniform float uTime, uK; ${HASH}
        void main(){ vec2 p = vW.xz, q = vQ; float t = uTime, a = 0., edge = min(1., min(q.x, 1. - q.x) * 7.) * min(1., min(q.y, 1. - q.y) * 5.); vec3 col, nn = normalize(cross(dFdx(vW), dFdy(vW))); float lit = .55 + .75 * abs(nn.y) - .25 * nn.x; ${RIBBON[kind]} gl_FragColor = vec4(col, a * uK); }`,
    }));
    m.frustumCulled = false; m.visible = false; m.renderOrder = 13;
    parent.add(m);
  }

  lay(track, s0, len, l0, l1, height) {
    const p = this.g.attributes.position, o = {}, i0 = track.idxAt(s0);
    for (let r = 0; r <= ROWS; r++) { const i = i0 + Math.round(r / ROWS * len / SPACING); for (let c = 0; c <= COLS; c++) { track.at(i, l0 + (l1 - l0) * c / COLS, height(r / ROWS, c / COLS), o); p.setXYZ(r * (COLS + 1) + c, o.x, o.y, o.z); } }
    p.needsUpdate = true;
  }
}

const rand = (a, b) => a + Math.random() * (b - a);

export class Events3D {
  constructor(world, fx) {
    this.world = world; this.fx = fx; this.track = world.track;
    this.root = new THREE.Group();
    world.scene.add(this.root);
    this.live = new Map();
    this.pool = {};
    const kinds = this.track.def.events, mats = world.mats?.misc ? world.mats : { misc: propMaterial({ street: 0.4 }) }, lib = (n) => ['common', 'outskirts', 'amonkhet', 'jungle', 'city'].map((g) => world.assets[g]?.getObjectByName(n)).find(Boolean);
    const many = (n, k) => { const l = [lib(n), lib(n + '_leaf')].filter(Boolean), f = fold(l), m = new THREE.InstancedMesh(f.geo, f.keys.map((q) => mats[q]), k); m.frustumCulled = false; m.count = 0; m.visible = false; m.castShadow = true; this.root.add(m); return m; };
    for (const k of kinds) {
      const two = (f) => [f(), f()];
      if (RIBBON[k]) this.pool[k] = two(() => ({ ribbon: new Ribbon(this.root, k), bugs: k === 'scarabs' ? many('beetle', 150) : null }));
      if (k === 'thopter_swarm') this.pool[k] = two(() => ({ body: many('thopter', 16), wing: many('thopter_wing', 32) }));
      if (k === 'harvester') this.pool[k] = two(() => ({ walker: many('harvester', 1) }));
      if (k === 'branches') this.pool[k] = two(() => ({ logs: many('log', 5) }));
      if (k === 'crosswind' || k === 'sandstorm') this.pool[k] = two(() => ({ streaks: this.streaks(k === 'sandstorm') }));
      if (k === 'geysers' || k === 'fireworks') this.pool[k] = two(() => ({ marks: this.marks(k === 'geysers' ? [0.35, 1.0, 0.45] : [1.0, 0.35, 0.55]) }));
    }
    if (kinds.includes('aether_lightning') || world.th.finale) this.bolt = this.makeBolt();
    this.rockets = 1;
  }

  streaks(sand) {
    const n = sand ? 900 : 260, g = new THREE.InstancedBufferGeometry(), s = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) s[i] = Math.random();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 3));
    const u = { uTime: uniforms.uTime, uK: { value: 0 }, uDir: { value: new THREE.Vector3(1, 0, 0) }, uTravel: { value: 0 } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: u,
      vertexShader: `attribute vec3 aS; varying vec2 vQ; varying float vA; uniform vec3 uDir; uniform float uTravel; void main(){ vQ = position.xy; vec3 b = vec3(56., ${sand ? '16.' : '12.'}, 56.), p = aS * b + uDir * uTravel * (.7 + aS.y * .6);
        p.xz = mod(p.xz - cameraPosition.xz, b.xz) - b.xz * .5 + cameraPosition.xz; p.y = cameraPosition.y - 4. + aS.y * b.y + sin(uTravel * .1 + aS.x * 40.) * .6;
        p += uDir * position.x * ${sand ? '3.6' : '7.'}; vec4 v = viewMatrix * vec4(p, 1.); vec2 d = normalize((viewMatrix * vec4(uDir, 0.)).xy + 1e-4); v.xy += vec2(-d.y, d.x) * position.y * ${sand ? '.030' : '.022'}; vA = smoothstep(28., 14., -v.z) * smoothstep(1.2, 4., -v.z); gl_Position = projectionMatrix * v; }`,
      fragmentShader: `varying vec2 vQ; varying float vA; uniform float uK; void main(){ float a = sin(vQ.x * 3.14159) * (1. - vQ.y * vQ.y); gl_FragColor = vec4(${sand ? 'vec3(1.0, .74, .46)' : 'vec3(1.0, .95, .84)'}, a * vA * uK * ${sand ? '.55' : '.42'}); }`,
    }));
    m.frustumCulled = false; m.visible = false; m.renderOrder = 14;
    this.root.add(m);
    return { m, u };
  }

  /** Glowing rings where something is about to go off, and the burst itself. */
  marks(c) {
    const geo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), out = [];
    for (let i = 0; i < 6; i++) {
      const u = { uTime: uniforms.uTime, uK: { value: 0 }, uC: { value: new THREE.Vector3(...c) } };
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: u, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
        vertexShader: 'varying vec2 vQ; void main(){ vQ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: 'varying vec2 vQ; uniform float uK, uTime; uniform vec3 uC; void main(){ float r = length(vQ), ring = smoothstep(.06, .0, abs(r - .93)) + smoothstep(.05, .0, abs(r - fract(uTime * (.8 + uK * 1.6)))) * .7; float f = smoothstep(1., .2, r) * uK * .8; gl_FragColor = vec4(uC * (ring * (.6 + uK) + f) * (.7 + .3 * sin(uTime * (8. + uK * 22.))) * 2.6 * step(r, 1.) * min(1., uK * 8.), 1.); }',
      }));
      const jet = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.8, 1, 20, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: uniforms.uTime, uK: { value: 0 }, uC: u.uC },
        vertexShader: 'varying vec2 vQ; varying float vN; void main(){ vQ = uv; vec4 v = modelViewMatrix * vec4(position, 1.); vN = abs(dot(normalize(normalMatrix * normal), normalize(-v.xyz))); gl_Position = projectionMatrix * v; }',
        fragmentShader: `varying vec2 vQ; varying float vN; uniform float uTime, uK; uniform vec3 uC; ${HASH} void main(){ float n = fbm(vec2(vQ.x * 9., vQ.y * 5. - uTime * 7.)); float a = smoothstep(.25, .7, n + (1. - vQ.y) * .35) * vN * (1. - vQ.y) * uK; gl_FragColor = vec4(mix(vec3(.9), uC * 2., .35 + .4 * n) , a * .85); }`,
      }));
      for (const x of [m, jet]) { x.visible = false; x.frustumCulled = false; x.renderOrder = 13; this.root.add(x); }
      out.push({ m, jet, t: 0 });
    }
    return out;
  }

  makeBolt() {
    const g = new THREE.BufferGeometry(), n = 26, ix = [];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6 * 3), 3));
    for (let b = 0; b < 3; b++) for (let i = 0; i + 1 < n; i++) { const a = b * n * 2 + i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(ix);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4.5, 12), side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    m.frustumCulled = false; m.visible = false; m.renderOrder = 15;
    this.root.add(m);
    return { m, n, t: 0 };
  }

  /** The race says something; true if it can be seen. */
  hear(name, d, cam) {
    if (name === 'begin') this.begin(d);
    else if (name === 'end') this.end(d);
    else if (name === 'thud') for (let i = 0; i < 22; i++) this.fx.add(d.x + rand(-2.5, 2.5), d.y + 0.3, d.z + rand(-2.5, 2.5), rand(-4, 4), rand(1, 4), rand(-4, 4), rand(0.6, 1.3), 0.8, 3, [0.40, 0.32, 0.22], false);
    else if (name === 'blast') this.blast(d);
    else if (name === 'bolt') this.strike(d, cam);
  }

  begin(e) {
    const t = this.track, set = this.pool[e.kind];
    if (!set) return;
    const v = set.find((q) => ![...this.live.values()].includes(q)) || set[0], W = t.limit + 0.4;
    this.live.set(e, v);
    if (v.ribbon) {
      const up = { pipe_burst: () => 0.09, river_surge: (r, c) => 0.30 + 0.10 * Math.sin(r * 40 + c * 5), scarabs: () => 0.10, sand_drift: (r, c) => 0.06 + 1.25 * Math.sin(r * Math.PI) ** 0.6 * (e.side > 0 ? c : 1 - c) ** 1.6 }[e.kind];
      const [a, b] = e.side ? (e.side > 0 ? [-1.5, W] : [-W, 1.5]) : [-W, W];
      v.ribbon.lay(t, e.s0, e.len, a, b, up);
      v.ribbon.m.visible = true;
    }
    if (v.bugs) v.seed = Array.from({ length: 150 }, () => ({ s: Math.random(), l: rand(-1, 1), v: rand(0.5, 1.6) * (Math.random() < 0.5 ? -1 : 1), k: rand(0.5, 1.25), p: Math.random() * 6 }));
    if (v.body) v.seed = Array.from({ length: 16 }, (_, i) => ({ s: (i + Math.random()) / 16, p: Math.random() * 6, v: rand(0.8, 1.5), d: i % 2 ? 1 : -1 }));
    if (v.marks) v.marks.forEach((m, i) => { const it = e.items[i]; m.m.visible = !!it; m.jet.visible = false; m.t = 0; if (it) { m.m.position.set(it.pos.x, it.pos.y + 0.12, it.pos.z); m.m.scale.setScalar(e.def.radius); m.jet.position.copy(m.m.position); } });
  }

  end(e) {
    const v = this.live.get(e);
    if (!v) return;
    this.live.delete(e);
    if (v.ribbon) v.ribbon.m.visible = false;
    for (const k of ['bugs', 'body', 'wing', 'walker', 'logs']) if (v[k]) v[k].visible = false;
    if (v.streaks) v.streaks.m.visible = false;
    if (v.marks) for (const m of v.marks) m.m.visible = m.jet.visible = false;
  }

  blast({ e, pos }) {
    const v = this.live.get(e), i = e.items.findIndex((q) => q.pos === pos), m = v?.marks?.[i], gey = e.kind === 'geysers';
    if (m) { m.m.visible = false; m.t = gey ? 1.6 : 0.5; m.jet.visible = true; }
    const cols = [[1.4, 0.4, 0.2], [0.4, 0.8, 1.6], [1.4, 1.1, 0.3], [1.3, 0.3, 1.0]], c = cols[i % 4];
    for (let q = 0; q < (gey ? 60 : 90); q++) {
      const a = Math.random() * 6.28, s = rand(2, gey ? 6 : 19);
      if (gey) this.fx.add(pos.x + rand(-1, 1), pos.y + 0.5, pos.z + rand(-1, 1), Math.cos(a) * s, rand(9, 24), Math.sin(a) * s, rand(0.8, 1.7), 0.7, 3.2, [0.85, 0.92, 0.84], false, 16);
      else this.fx.add(pos.x, pos.y + 1, pos.z, Math.cos(a) * s, rand(1, 16), Math.sin(a) * s, rand(0.5, 1.2), 0.14, 0, c, true, 13);
    }
  }

  strike(car, cam) {
    const b = this.bolt, p = b.m.geometry.attributes.position;
    const top = { x: car.pos.x + rand(-30, 30), y: car.pos.y + 90, z: car.pos.z + rand(-30, 30) }, dx = cam.z - car.pos.z, dz = car.pos.x - cam.x, l = Math.hypot(dx, dz) || 1;
    for (let k = 0; k < 3; k++) {
      let ox = 0, oz = 0; const from = k ? 0.35 + k * 0.15 : 0, ex = k ? rand(-22, 22) : 0, ez = k ? rand(-22, 22) : 0;
      for (let i = 0; i < b.n; i++) {
        const f = from + (1 - from) * i / (b.n - 1), q = k ? (f - from) : 0, w = (k ? 0.10 : 0.26) * (1 - f * 0.4);
        ox = i === b.n - 1 && !k ? 0 : ox * 0.75 + rand(-2.2, 2.2); oz = i === b.n - 1 && !k ? 0 : oz * 0.75 + rand(-2.2, 2.2);
        const x = top.x + (car.pos.x - top.x) * f + ox + ex * q, y = top.y + (car.pos.y + 0.8 - top.y) * (k ? f * 0.75 : f), z = top.z + (car.pos.z - top.z) * f + oz + ez * q;
        p.setXYZ((k * b.n + i) * 2, x - dx / l * w, y, z - dz / l * w); p.setXYZ((k * b.n + i) * 2 + 1, x + dx / l * w, y, z + dz / l * w);
      }
    }
    p.needsUpdate = true;
    b.t = 0.38; b.m.visible = true;
    for (let i = 0; i < 50; i++) this.fx.add(car.pos.x, car.pos.y + 0.8, car.pos.z, car.vel.x * 0.5 + rand(-9, 9), rand(1, 9), car.vel.z * 0.5 + rand(-9, 9), rand(0.3, 0.8), 0.08, 0, [0.9, 0.6, 1.6], true, 12);
  }

  update(dt, cam, hazards) {
    const t = this.track, time = uniforms.uTime.value, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = THREE.Vector3, o = {};
    if (this.bolt?.m.visible) { this.bolt.t -= dt; this.bolt.m.material.opacity = Math.max(0, this.bolt.t / 0.38) * (Math.random() < 0.3 ? 0.4 : 1); if (this.bolt.t <= 0) this.bolt.m.visible = false; }
    if (this.world.th.finale) this.show(dt);
    this.world.fogMul = hazards?.fog ?? 1;
    for (const [e, v] of this.live) {
      const k = hazards.fade(e);
      if (v.ribbon) v.ribbon.u.uK.value = k;
      if (e.kind === 'pipe_burst' && Math.random() < 0.8) { t.at(e.idx + Math.floor(Math.random() * e.len / SPACING), rand(-1, 1) * t.limit, 0.3, o); this.fx.add(o.x, o.y, o.z, rand(-1, 1), rand(3, 11), rand(-1, 1), rand(0.4, 1), 0.10, 0, [0.2, 0.9, 1.3], true, 9); }
      if (e.kind === 'river_surge' && Math.random() < 0.9) { t.at(e.idx + Math.floor(Math.random() * e.len / SPACING), rand(-1, 1) * t.limit, 0.4, o); this.fx.add(o.x, o.y, o.z, rand(-2, 2), rand(1, 3), rand(-2, 2), 0.7, 0.4, 1.6, [0.85, 0.92, 0.95], false); }
      if (e.kind === 'sand_drift' && Math.random() < 0.5) { t.at(e.idx + Math.floor(Math.random() * e.len / SPACING), e.side * rand(1, t.limit), 0.9, o); this.fx.add(o.x, o.y, o.z, rand(-3, 3), rand(0, 1), rand(-3, 3), 1.2, 0.9, 2.6, [0.80, 0.56, 0.32], false); }
      if (v.bugs) {
        v.seed.forEach((b, i) => { const s = (((b.s + time * b.v * 0.03) % 1) + 1) % 1, l = b.l * t.limit + Math.sin(time * b.v * 2 + b.p) * 1.2; t.at(e.idx + s * e.len / SPACING | 0, l, 0.06 + Math.abs(Math.sin(time * 16 + b.p)) * 0.05, o); const f = s * e.len / SPACING % 1 * SPACING, j = t.idxAt(e.s0 + s * e.len); M.compose(new V(o.x + t.T[j * 3] * f, o.y, o.z + t.T[j * 3 + 2] * f), Q.setFromEuler(E.set(0, t.yawAt(j) + (b.v < 0 ? Math.PI : 0) + Math.sin(time * 3 + b.p) * 0.5, 0)), new V(1, 1, 1).multiplyScalar(b.k * 1.5 * k + 0.001)); v.bugs.setMatrixAt(i, M); });
        v.bugs.count = 150; v.bugs.visible = true; v.bugs.instanceMatrix.needsUpdate = true;
      }
      if (v.body) {
        v.seed.forEach((b, i) => {
          const s = b.s * e.len + Math.sin(time * b.v * 0.7 + b.p) * 10, ph = time * b.v + b.p, j = t.idxAt(e.s0 + s), y = 1.9 + 7.5 * (1 - k) ** 1 * 3 + 3.4 * (0.5 + 0.5 * Math.sin(ph)), lat = Math.sin(ph * 0.8) * t.limit * 1.1;
          t.at(j, lat, y, o);
          const B = new THREE.Matrix4().compose(new V(o.x, o.y, o.z), Q.setFromEuler(E.set(Math.cos(ph) * 0.4, t.yawAt(j) + Math.cos(ph * 0.8) * b.d * 1.3, Math.cos(ph * 0.8) * -0.5, 'YXZ')), new V(1.15, 1.15, 1.15));
          v.body.setMatrixAt(i, B);
          const flap = Math.sin(time * 24 + i * 2) * 0.5 + 0.1;
          for (const z of [0, 1]) { M.compose(new V(z ? 0.25 : -0.25, 0.22, 0), Q.setFromEuler(E.set(0, z ? 0 : Math.PI, 0, 'XYZ')), new V(1, 1, z ? 1 : -1)); v.wing.setMatrixAt(i * 2 + z, B.clone().multiply(M).multiply(new THREE.Matrix4().makeRotationZ(flap))); }
        });
        v.body.count = 16; v.wing.count = 32;
        for (const x of [v.body, v.wing]) { x.visible = true; x.instanceMatrix.needsUpdate = true; }
      }
      if (v.walker) {
        const p = e.items[0].pos, i = e.idx, w = Math.sin(time * 7);
        M.compose(new V(p.x, p.y + 0.1 + Math.abs(w) * 0.25, p.z), Q.setFromEuler(E.set(w * 0.03, Math.atan2(-e.side * t.R[i * 2], -e.side * t.R[i * 2 + 1]), Math.cos(time * 7) * 0.05, 'YXZ')), new V(1, 1, 1));
        v.walker.setMatrixAt(0, M); v.walker.count = 1; v.walker.visible = true; v.walker.instanceMatrix.needsUpdate = true;
        if (Math.random() < 0.5) this.fx.add(p.x + rand(-3, 3), p.y + 0.3, p.z + rand(-3, 3), rand(-1, 1), rand(0.5, 2), rand(-1, 1), 1, 0.7, 2.4, [0.55, 0.45, 0.32], false);
      }
      if (v.logs) {
        const l = [...new Set(e.items.map((q) => q.log))];
        l.forEach((g, i) => { M.compose(new V(g.ground.x, g.ground.y + g.y, g.ground.z), Q.setFromEuler(E.set(g.y > 0.7 ? g.y * 0.2 : 0, g.yaw, g.y > 0.7 ? g.y * 0.04 : 0)), new V(0.85, 0.95, 0.95)); v.logs.setMatrixAt(i, M); });
        v.logs.count = l.length; v.logs.visible = true; v.logs.instanceMatrix.needsUpdate = true;
      }
      if (v.streaks) { const i = t.locate(cam, t.nearest(cam.x, cam.z, 120)[1] < 0 ? 0 : t.nearest(cam.x, cam.z, 120)[1]), u = v.streaks.u, sd = e.dir; u.uDir.value.set(t.R[i * 2] * sd, 0, t.R[i * 2 + 1] * sd); u.uTravel.value += dt * (e.kind === 'sandstorm' ? 34 : 42); u.uK.value = k * (1 - t.inside[i]); v.streaks.m.visible = true; }
      if (v.marks) v.marks.forEach((m, i) => {
        const it = e.items[i];
        if (it && !it.done) m.m.material.uniforms.uK.value = Math.min(1, Math.max(0.12, 1 - (it.fuse - e.t) / 2.2));
        if (m.t > 0) { m.t -= dt; const q = e.kind === 'geysers' ? Math.min(1, m.t * 1.6, (1.6 - m.t) * 7) : m.t * 2; m.jet.material.uniforms.uK.value = Math.max(0, q); m.jet.scale.set(e.kind === 'geysers' ? 1.5 : 3, e.kind === 'geysers' ? 5 + 13 * Math.min(1, (1.6 - m.t) * 3) : 7, e.kind === 'geysers' ? 1.5 : 3); if (m.t <= 0) m.jet.visible = false; }
        if (it && !it.done && e.kind === 'geysers' && Math.random() < 0.25) this.fx.add(it.pos.x + rand(-1, 1), it.pos.y + 0.2, it.pos.z + rand(-1, 1), 0, rand(1, 3), 0, 1.3, 0.6, 2, [0.8, 0.9, 0.8], false);
      });
    }
  }

  /** Track 6: fireworks over the city all race long, near enough for whoever is watching. */
  show(dt) {
    this.rockets -= dt;
    if (this.rockets > 0 || !this.eye) return;
    this.rockets = rand(0.35, 1.3);
    const c = [[1.6, 0.4, 0.3], [0.4, 0.9, 1.8], [1.6, 1.2, 0.4], [1.5, 0.35, 1.2], [0.5, 1.6, 0.6]][Math.floor(Math.random() * 5)], a = Math.atan2(this.eye.dir.z, this.eye.dir.x) + rand(-0.6, 0.6), d = rand(90, 170), x = this.eye.pos.x + Math.cos(a) * d, z = this.eye.pos.z + Math.sin(a) * d, y = this.eye.pos.y + rand(38, 75);
    for (let i = 0; i < 70; i++) { const u = Math.random() * 2 - 1, p = Math.random() * 6.28, r = Math.sqrt(1 - u * u), s = rand(15, 19); this.fx.add(x, y, z, Math.cos(p) * r * s, u * s, Math.sin(p) * r * s, rand(1.0, 1.7), 0.9, 0, c, true, 5); }
  }
}
