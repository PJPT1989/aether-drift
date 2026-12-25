// Everything along the lap besides the street itself: rails, lamps, tunnels, the city with its
// instanced buildings, arches over the road, spires, bend markers, aether orbs and thopters.
import * as THREE from 'three';
import { Track, rng, SPACING } from './track.js';
import { INDOOR as TUNNEL, THEMES } from './themes.js';
import { Builder, HASH, facadeMaterial, fold, propMaterial, uniforms } from './materials.js';
import { bakeLight, Mirror, roadMaterial, roadMeshes, SPREAD } from './road.js';

const COPPER = [0.60, 0.27, 0.12], BRASS = [0.72, 0.46, 0.17], IRON = [0.03, 0.03, 0.04];
const WARM = [1.0, 0.58, 0.26];

/** A crowd of the same model: positions kept in arrays, the near ones copied to the GPU as you drive. */
export class Crowd {
  constructor(scene, hi, lo, mats, { near = 150, far = 1100, max = 220, back = 6, cast = false } = {}) {
    this.items = [];
    this.near = near; this.far = far; this.max = max; this.back = back;
    const mk = (f, layer) => {
      const m = new THREE.InstancedMesh(f.geo, f.keys.map((k) => mats[k]), max);
      m.frustumCulled = false; m.count = 0; m.layers.set(layer[0]); m.castShadow = cast; m.receiveShadow = cast;
      layer.slice(1).forEach((l) => m.layers.enable(l));
      scene.add(m);
      return m;
    };
    this.hi = mk(hi, lo ? [0] : [0, 1]);
    if (lo) { this.lo = mk(lo, [0, 1]); this.mir = mk(lo, [1]); }
  }

  add(m, r = 12) { this.items.push({ m: m.clone(), x: m.elements[12], y: m.elements[13], z: m.elements[14], r }); }

  update(cam, dir) {
    let h = 0, l = 0, q = 0;
    for (const it of this.items) {
      const dx = it.x - cam.x, dz = it.z - cam.z, d2 = dx * dx + dz * dz;
      if (d2 > this.far * this.far) continue;
      const a = dx * dir.x + dz * dir.z, side = Math.abs(dx * -dir.z + dz * dir.x);
      if (a < -it.r - this.back || side > (Math.max(a, 0) + it.r) * 1.5 + it.r + this.back + 2) continue;     // behind, or outside a wide view cone
      if (!this.lo || d2 < this.near * this.near) {
        if (h < this.max) this.hi.setMatrixAt(h++, it.m);
        if (this.lo && q < this.max) this.mir.setMatrixAt(q++, it.m);
      } else if (l < this.max) this.lo.setMatrixAt(l++, it.m);
    }
    for (const [m, c] of [[this.hi, h], [this.lo, l], [this.mir, q]]) if (m) { m.count = c; m.visible = c > 0; m.instanceMatrix.needsUpdate = true; }
  }
}

export class World {
  constructor(scene, assets, index, sky) {
    this.main = scene;
    this.scene = new THREE.Group();       // everything of this track, so it can be thrown away together
    scene.add(this.scene);
    this.track = new Track(index);
    this.th = THEMES[index];
    this.sky = sky;
    this.assets = assets;
    this.crowds = [];
    this.lamps = [];
    this.fogNow = this.fogOut = new THREE.Color(...this.th.fog);
    this.fogNow = this.fogOut.clone();
    this.fogMul = 1;          // a sandstorm raises it
    this.build();
  }

  dispose() {
    this.main.remove(this.scene);
    this.scene.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) m?.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.isLight) o.dispose?.(); });
    this.light?.dispose();
    this.mirror?.rt.dispose();
  }

  build() {
    this.prop = propMaterial({ street: 0.35 });
    const t = this.track, s = this.scene, city = this.assets.city, tex = this.assets.tex;
    const node = (n) => city.getObjectByName(n);
    const mats = {
      misc: propMaterial({ street: 1 }), facade_a: facadeMaterial(tex.facade_a, [4, 4], false),
      facade_b: facadeMaterial(tex.facade_b, [4, 4], false), shop: facadeMaterial(tex.shop, [4, 1], true),
    };
    this.placeLamps(node, mats);
    this.light = bakeLight(t, this.lamps);
    this.roadMat = roadMaterial(tex.pave, this.light, t, this.th);
    this.mirror = new Mirror();
    this.road = new THREE.Group();
    roadMeshes(t, this.roadMat).forEach((m) => this.road.add(m));
    s.add(this.road);
    this.rails();
    this.tunnels(tex.plate);
    this.terrain();
    this.keep = [];
    if (this.th.finale) this.finale();
    this.buildCity(node, mats);
    this.arches(node, mats);
    this.glows();
    this.chevrons();
    this.orbs();
    this.thopters(node, mats);
    this.motes();
    // four lights that hop from lamp to lamp with the player, for highlights on the paint
    this.pool = Array.from({ length: 4 }, () => { const l = new THREE.PointLight(0xffffff, 0, 34, 1.7); s.add(l); return l; });
    this.moon = new THREE.DirectionalLight(new THREE.Color(...this.th.moon), 0.55);
    this.moon.position.set(-0.55, 0.42, -0.72);
    s.add(this.moon);
  }

  crowd(node, mats, hi, lo, opt) {
    const c = new Crowd(this.scene, fold(node(hi)), lo && fold(node(lo)), mats, opt);
    this.crowds.push(c);
    return c;
  }

  placeLamps(node, mats) {
    const LIMIT = this.track.limit;
    const t = this.track, c = this.crowd(node, mats, 'lamp', null, { far: 420, max: 90 }), m = new THREE.Matrix4(), o = {};
    this.lampPosts = [];
    let side = 1;
    for (let i = 6; i < t.n; i += 13) {
      side = -side;
      if (t.isIndoor(i, 3)) continue;
      t.at(i, side * (LIMIT + 1.7), 0.12, o);
      m.makeRotationY(Math.atan2(-t.R[i * 2 + 1], t.R[i * 2])).setPosition(o.x, o.y, o.z);
      c.add(m, 4);
      for (const a of [-1.35, 1.35]) {
        const p = t.at(i, side * (LIMIT + 1.7) + a, 6.95);
        this.lamps.push({ ...p, i, c: WARM, k: 46, post: 1 });
      }
    }
    for (const st of t.indoor) {
      const d = TUNNEL[st.kind];
      for (let i = st.i0 + 3; i < st.i1 - 2; i += 7) {
        this.lamps.push({ ...t.at(i, 0, 10.6), i, c: d.lamp, k: 24 });
        for (const a of [-1, 1]) this.lamps.push({ ...t.at(i, a * (LIMIT - 0.2), 2.2), i, c: d.lamp, k: 5 });
      }
    }
  }

  rails() {
    const LIMIT = this.track.limit;
    const t = this.track, g = new THREE.Group();
    const circle = (cy, r, k) => Array.from({ length: k }, (_, q) => [Math.cos(-q / k * 6.2832) * r, cy + Math.sin(-q / k * 6.2832) * r]);
    for (let i0 = 0; i0 < t.n; i0 += 150) {
      const b = new Builder(), i1 = Math.min(i0 + 150, t.n), idx = [];
      for (let i = i0; i <= i1; i += 2) idx.push(i);
      if (idx.at(-1) !== i1) idx.push(i1);
      for (const s of [-1, 1]) {
        const off = (p) => p.map(([x, y]) => [x + s * (LIMIT + 0.18), y]);
        b.sweep(t, idx, off(circle(0.94, 0.11, 10)), COPPER, [0.28, 0.9, 0], { closed: true, flip: true });
        b.sweep(t, idx, off(circle(0.56, 0.075, 8)), COPPER, [0.32, 0.9, 0], { closed: true, flip: true });
        b.sweep(t, idx, off([[-0.045, 0.22], [-0.045, 0.36], [0.045, 0.36], [0.045, 0.22]]), IRON, [0.5, 0.6, 0], { closed: true });
        b.sweep(t, idx, off(circle(1.11, 0.035, 6)), this.th.rail, [0.5, 0, 1.7], { closed: true, flip: true });
        for (let i = i0; i < i1; i += 4) {
          b.box(t, i, s * (LIMIT + 0.18), 0.5, [0.13, 1.06, 0.13], IRON, [0.45, 0.7, 0]);
          b.box(t, i, s * (LIMIT + 0.18), 1.05, [0.2, 0.09, 0.2], BRASS, [0.28, 0.95, 0]);
        }
      }
      const m = b.mesh(this.prop);
      m.layers.enable(1);
      g.add(m);
    }
    this.scene.add(g);
    this.railGroup = g;
  }

  tunnels(plate) {
    const LIMIT = this.track.limit, t = this.track, w = LIMIT + 1, o = {};
    const mat = propMaterial({ street: 0 });
    const wallMat = new THREE.MeshStandardMaterial({ map: plate.col, normalMap: plate.nrm, roughnessMap: plate.orm, metalnessMap: plate.orm, vertexColors: true, roughness: 1, metalness: 1, side: THREE.DoubleSide });
    // light from the tunnel's own lamps is worked out per vertex and carried in `aLit`
    wallMat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aLit; varying vec3 vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLit;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vLit;');
    };
    for (const st of t.indoor) {
      const d = TUNNEL[st.kind], b = new Builder();
      const inner = [[w, -0.2], [w, 2], [w, 4], [w, 6], [w, 8], [w - 1.8, 10.2], [w * 0.5, 11.6], [0, 12]];
      const prof = [...inner, ...inner.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
      const lamps = this.lamps.filter((l) => l.i >= st.i0 && l.i <= st.i1 && !l.post);
      const pos = [], nor = [], uv = [], col = [], lit = [], ix = [], K = prof.length;
      let run = 0;
      const us = prof.map((p, j) => (run += j ? Math.hypot(p[0] - prof[j - 1][0], p[1] - prof[j - 1][1]) : 0));
      for (let i = st.i0, r = 0; i <= st.i1; i += 1, r++) {
        const near = lamps.filter((l) => Math.abs(l.i - i) < 9);
        prof.forEach((p, j) => {
          t.at(i, p[0], p[1], o);
          const nl = -Math.sign(p[0]) * (p[1] < 8.1 ? 1 : 0.45), nu = p[1] < 8.1 ? 0 : -0.9, L = [0, 0, 0];
          const N = [t.R[i * 2] * nl, nu, t.R[i * 2 + 1] * nl], nn = Math.hypot(...N) || 1;
          for (const l of near) {
            const v = [l.x - o.x, l.y - o.y, l.z - o.z], q = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
            const e = l.k * (0.25 + 0.75 * Math.max(0, (v[0] * N[0] + v[1] * N[1] + v[2] * N[2]) / nn / Math.sqrt(q))) / (q + 7) * 0.8;
            for (let c = 0; c < 3; c++) L[c] += l.c[c] * e;
          }
          pos.push(o.x, o.y, o.z); nor.push(N[0] / nn, N[1] / nn, N[2] / nn); uv.push(us[j] / 4, i * SPACING / 4); col.push(...d.wall.map((v) => v * 2.4)); lit.push(...L);
        });
        if (r) for (let j = 0; j < K - 1; j++) { const a = (r - 1) * K + j, e = r * K + j; ix.push(a, e, a + 1, a + 1, e, e + 1); }
      }
      const g = new THREE.BufferGeometry();
      for (const [n, a, k] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3], ['aLit', lit, 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
      g.setIndex(ix);
      const wm = new THREE.Mesh(g, wallMat);
      wm.layers.enable(1);
      this.scene.add(wm);
      // ribs, light strips, pipes, the outer casing and a framed portal at both ends
      const M = [0.36, 0.85, 0], E = (k) => [0.5, 0, k];
      const idx = [];
      for (let i = st.i0; i < st.i1; i += 2) idx.push(i);
      idx.push(st.i1);
      const ring = (g0, up) => prof.map(([x, y]) => [x + Math.sign(x) * g0 * (y < 8.1 ? 1 : 0.6), y + (y > 8 ? up : 0)]);
      b.sweep(t, idx, ring(1.8, 1.8), d.wall.map((v) => v * 0.8), [0.7, 0.2, 0], { flip: true });
      for (let i = st.i0 + 3, c = 0; i < st.i1 - 2; i += 7, c++) {
        for (const s of [-1, 1]) {
          b.box(t, i, s * (w - 0.3), 4.3, [0.7, 9, 0.6], d.trim, M);
          b.box(t, i, s * (w - 0.7), 4.3, [0.12, 7.2, 0.2], d.lamp, E(st.kind === 'conduit' ? 2.4 : 1.8));
          b.box(t, i, s * (w - 1.3), 9.7, [3.4, 0.6, 0.55], d.trim, M);
          if (st.kind === 'foundry' && c % 3 === 1) {
            // furnace mouths behind an iron grate in a copper frame
            b.box(t, i + 3, s * (w - 0.12), 2.9, [0.14, 3.0, 4.6], [1, 0.26, 0.04], E(1.5));
            for (let q = 0; q < 6; q++) b.box(t, i + 3, s * (w - 0.28), 1.75 + q * 0.46, [0.1, 0.17, 4.6], IRON, M);
            for (const q of [1.3, 4.5]) b.box(t, i + 3, s * (w - 0.3), q, [0.5, 0.34, 5.2], COPPER, M);
            for (const q of [2, 4]) b.box(t, i + q, s * (w - 0.3), 2.9, [0.5, 3.4, 0.4], COPPER, M);
            b.box(t, i + 3, s * (w - 0.3), 2.9, [0.36, 3.0, 0.3], IRON, M);
          }
        }
        b.box(t, i, 0, 11.3, [w * 1.4, 0.55, 0.6], d.trim, M);
      }
      for (const x of [-1, 1]) {
        const c = (cx, cy, r) => Array.from({ length: 10 }, (_, q) => [x * (w - cx) + Math.cos(-q / 10 * 6.2832) * r, cy + Math.sin(-q / 10 * 6.2832) * r]);
        b.sweep(t, idx, c(0.75, 7.0, 0.42), COPPER, [0.3, 0.9, 0], { closed: true, flip: true });
        b.sweep(t, idx, c(0.45, 6.2, 0.2), BRASS, [0.3, 0.9, 0], { closed: true, flip: true });
        b.sweep(t, idx, [[x * 2.2 - 0.12, 11.0], [x * 2.2 + 0.12, 11.0]], d.lamp, E(3), { flip: true });
      }
      for (const [i, s] of [[st.i0, -1], [st.i1, 1]]) {
        const f = prof.length;
        for (let j = 0; j < f - 1; j++) {
          const outP = ring(3.4, 3.2), q = [prof[j], prof[j + 1], outP[j + 1], outP[j]].map((p) => t.at(i, p[0], p[1]));
          const n = { x: t.T[i * 3] * s, y: 0, z: t.T[i * 3 + 2] * s }, id = q.map((p) => b.vert(p, n, d.trim.map((v) => v * 0.8), [0.45, 0.6, 0]));
          if (s < 0) b.i.push(id[0], id[2], id[1], id[0], id[3], id[2]); else b.i.push(id[0], id[1], id[2], id[0], id[2], id[3]);
          const e = [prof[j], prof[j + 1]].map(([x, y]) => [x * 1.05, y * 1.03]), z = [e[0], e[1], [e[1][0] * 1.025, e[1][1] * 1.025], [e[0][0] * 1.025, e[0][1] * 1.025]].map((p) => t.at(i, p[0], p[1]));
          const zz = z.map((p) => b.vert({ x: p.x + n.x * 0.15, y: p.y, z: p.z + n.z * 0.15 }, n, d.lamp, E(2.2)));
          if (s < 0) b.i.push(zz[0], zz[2], zz[1], zz[0], zz[3], zz[2]); else b.i.push(zz[0], zz[1], zz[2], zz[0], zz[2], zz[3]);
        }
      }
      const m = b.mesh(mat);
      m.layers.enable(1);
      this.scene.add(m);
    }
  }

  groundY(x, z) {
    const [d, i] = this.track.nearest(x, z, 130);
    if (i < 0) return 4;
    const k = Math.min(1, Math.max(0, (d - 30) / 110)), e = k * k * (3 - 2 * k);
    return (this.track.P[i * 3 + 1] - 0.45) * (1 - e) + 4 * e;
  }

  terrain() {
    const t = this.track, S = 14;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < t.n; i++) { x0 = Math.min(x0, t.P[i * 3]); x1 = Math.max(x1, t.P[i * 3]); z0 = Math.min(z0, t.P[i * 3 + 2]); z1 = Math.max(z1, t.P[i * 3 + 2]); }
    x0 -= 420; z0 -= 420;
    const nx = Math.ceil((x1 + 420 - x0) / S), nz = Math.ceil((z1 + 420 - z0) / S), p = new Float32Array((nx + 1) * (nz + 1) * 3), ix = [];
    for (let a = 0; a <= nz; a++) {
      for (let b = 0; b <= nx; b++) {
        const x = x0 + b * S, z = z0 + a * S, [d, i] = t.nearest(x, z, 40);
        // tucked under the paved strip, so it never shows through on a crest or in a dip
        p.set([x, this.groundY(x, z) - (i >= 0 && d < SPREAD + 6 ? 1.6 : 0), z], (a * (nx + 1) + b) * 3);
        if (a && b) { const q = a * (nx + 1) + b, r = q - nx - 1; ix.push(r - 1, q - 1, r, r, q - 1, q); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setIndex(ix);
    this.groundMat = new THREE.ShaderMaterial({
      uniforms: { uFog: this.roadMat.uniforms.uFog, uFogD: this.roadMat.uniforms.uFogD },
      vertexShader: 'varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 vW; uniform vec3 uFog; uniform float uFogD; ${HASH}
        void main(){ float n = fbm(vW.xz * .05), g = vn(vW.xz * .6);
          vec2 q = abs(fract(vW.xz / 38.) - .5); float lane = smoothstep(.40, .47, max(q.x, q.y));
          vec3 c = vec3(.020, .018, .030) * (.6 + n) + vec3(.16, .075, .028) * smoothstep(.45, .85, vn(vW.xz * .045 + 9.)) * (.5 + .5 * g) * .55;
          c = mix(c, c * 1.5 + vec3(.012, .009, .012), lane);
          float d = length(cameraPosition - vW); gl_FragColor = vec4(mix(c, uFog, 1. - exp(-pow(d * uFogD, 2.))), 1.); }`,
    });
    const m = new THREE.Mesh(g, this.groundMat);
    m.layers.enable(1);
    this.scene.add(m);
  }

  buildCity(node, mats) {
    const LIMIT = this.track.limit;
    const t = this.track, r = rng(11), taken = new Map(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), o = {};
    const size = { b0: [18, 15], b1: [24, 15], b2: [15, 15], b3: [21, 16], b4: [18, 18], b5: [15, 13], b6: [27, 17] };
    this.city = {};
    for (const k of Object.keys(size)) this.city[k] = this.crowd(node, mats, k + '_hi', k + '_lo', { near: 170, far: 1000, max: 260 });
    this.city.spire = this.crowd(node, mats, 'spire', null, { far: 2600, max: 12 });
    for (const [x, z, rad] of this.keep) { const k = Math.floor(x / 40) + ',' + Math.floor(z / 40); if (!taken.has(k)) taken.set(k, []); taken.get(k).push([x, z, rad]); }
    const free = (x, z, rad) => {
      const cx = Math.floor(x / 40), cz = Math.floor(z / 40);
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const u of taken.get((cx + a) + ',' + (cz + b)) || []) if ((u[0] - x) ** 2 + (u[1] - z) ** 2 < (u[2] + rad) ** 2) return false;
      return true;
    };
    const put = (kind, x, z, yaw, sc, rad, y = null) => {
      const k = Math.floor(x / 40) + ',' + Math.floor(z / 40);
      if (!taken.has(k)) taken.set(k, []);
      taken.get(k).push([x, z, rad]);
      m.compose(new THREE.Vector3(x, y ?? this.groundY(x, z), z), q.setFromEuler(e.set(0, yaw, 0)), new THREE.Vector3(sc, sc, sc));
      this.city[kind].add(m, rad + 6);
    };
    const clear = (x, z, w, d, yaw, room) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      return [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1]].every(([a, b]) => t.nearest(x + a * w / 2 * c + b * d / 2 * s, z - a * w / 2 * s + b * d / 2 * c, 60)[0] > room);
    };
    // spires first: they need the most room
    for (const [f, side, dist] of [[0.045, 1, 95], [0.12, -1, 120], [0.3, 1, 80], [0.42, -1, 90], [0.57, 1, 100], [0.7, 1, 110], [0.84, -1, 85]]) {
      for (let k = 0; k < 8; k++) {
        const i = t.idxAt(f * t.length + k * 25);
        t.at(i, side * dist, 0, o);
        if (clear(o.x, o.z, 30, 30, 0, 26)) { put('spire', o.x, o.z, t.yawAt(i), 1, 17); break; }
      }
    }
    // the street front: shops facing the road, shoulder to shoulder
    const front = ['b0', 'b1', 'b3', 'b1', 'b0', 'b4', 'b2', 'b6', 'b5'];
    for (const s of [-1, 1]) {
      let d = 34;
      while (d < t.length - 30) {
        const k = front[Math.floor(r() * front.length)], [w, dp] = size[k], i = t.idxAt(d + w / 2);
        d += w + 2 + (r() < 0.16 ? 16 : 0);
        if (t.isIndoor(i, 12)) continue;
        const back = LIMIT + 7.5 + r() * 2.5 + dp / 2;
        t.at(i, s * back, 0.05, o);
        const yaw = Math.atan2(-s * t.R[i * 2], -s * t.R[i * 2 + 1]);
        if (clear(o.x, o.z, w, dp, yaw, LIMIT + 5) && free(o.x, o.z, w * 0.42)) put(k, o.x, o.z, yaw, 1, w * 0.46, t.P[i * 3 + 1] + 0.08);
      }
    }
    // taller blocks behind, and the rest of the city out to the haze
    for (let c = 0; c < 9000; c++) {
      const i = Math.floor(r() * t.n), s = r() < 0.5 ? -1 : 1, dist = 46 + r() ** 1.5 * 330;
      const k = ['b2', 'b5', 'b6', 'b3', 'b0', 'b2'][Math.floor(r() * 6)], sc = dist > 90 ? 1.1 + r() * 0.7 : 1, [w, dp] = size[k];
      t.at(i, s * dist, 0, o);
      const rad = Math.hypot(w, dp) / 2 * sc * 0.86, yaw = Math.round(r() * 4) * Math.PI / 2 + t.yawAt(i);
      if (free(o.x, o.z, rad) && t.nearest(o.x, o.z, 80)[0] > rad + 27) put(k, o.x, o.z, yaw, sc, rad);
    }
    this.counts = Object.fromEntries(Object.entries(this.city).map(([k, v]) => [k, v.items.length]));
  }

  arches(node, mats) {
    const t = this.track, c = this.crowd(node, mats, 'arch', null, { far: 900, max: 14 }), g = this.crowd(node, mats, 'gantry', null, { far: 900, max: 2 }), m = new THREE.Matrix4();
    const place = (cr, i) => { const p = t.at(i, 0, 0); m.makeRotationY(t.yawAt(i)).scale(new THREE.Vector3((t.limit + 2.4) / 13.2, 1, 1)).setPosition(p.x, p.y, p.z); cr.add(m, 16); };
    for (let i = 95; i < t.n - 60; i += 118) if (!t.isIndoor(i, 14)) place(c, i);
    place(g, 1);
  }

  /** Soft halos round every lamp, always facing the camera. */
  glows() {
    const L = this.lamps.filter((l) => l.post), g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const p = new Float32Array(L.length * 3);
    L.forEach((l, i) => p.set([l.x, l.y - 0.1, l.z], i * 3));
    g.setAttribute('aP', new THREE.InstancedBufferAttribute(p, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 aP; varying vec2 vQ; varying float vF; void main(){ vQ = position.xy; vec4 v = viewMatrix * vec4(aP, 1.); float d = -v.z;
        vF = exp(-pow(d * .0021, 2.)) * smoothstep(3., 26., d); if (d > 750. || d < 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
        v.xy += position.xy * (1.7 + d * .004); v.z += .5; gl_Position = projectionMatrix * v; }`,
      fragmentShader: `varying vec2 vQ; varying float vF; void main(){ float r = length(vQ); float a = pow(max(1. - r, 0.), 3.) * .42 + exp(-r * r * 90.) * 4.; gl_FragColor = vec4(vec3(1., .60, .28) * a * vF, 1.); }`,
    });
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    m.layers.enable(1);
    this.scene.add(m);
  }

  /** Lit arrow boards on the outside of every sharp bend. */
  chevrons() {
    const LIMIT = this.track.limit;
    const t = this.track, list = [];
    for (let i = 0; i < t.n; i += 5) {
      const a = i * 3, b = ((i + 6) % t.n) * 3, cr = t.T[a] * t.T[b + 2] - t.T[a + 2] * t.T[b];     // > 0 turns right
      if (Math.abs(cr) > 12 / 75 && !t.isIndoor(i, 2)) list.push([(i + 3) % t.n, Math.sign(cr)]);
    }
    const sh = new THREE.Shape([[-0.5, 0.62], [0.05, 0.62], [0.55, 0], [0.05, -0.62], [-0.5, -0.62], [0, 0]].map((p) => new THREE.Vector2(...p)));
    const arrow = new THREE.InstancedMesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 1.15, 0.18), side: THREE.DoubleSide }), list.length);
    const board = new THREE.InstancedMesh(new THREE.BoxGeometry(1.75, 1.6, 0.1), new THREE.MeshStandardMaterial({ color: 0x0a0a0e, roughness: 0.4, metalness: 0.6 }), list.length);
    const m = new THREE.Matrix4(), o = {};
    list.forEach(([i, s], k) => {
      t.at(i, -s * (LIMIT + 0.55), 2.05, o);
      const yaw = t.yawAt(i) + -s * -0.35;
      m.makeRotationY(yaw).setPosition(o.x, o.y, o.z);
      board.setMatrixAt(k, m);
      m.makeRotationY(yaw).scale(new THREE.Vector3(s, 1, 1)).setPosition(o.x + Math.sin(yaw) * 0.08, o.y, o.z + Math.cos(yaw) * 0.08);
      arrow.setMatrixAt(k, m);
    });
    for (const x of [arrow, board]) { x.frustumCulled = false; x.layers.enable(1); this.scene.add(x); }
    this.bends = list.length;
  }

  orbs() {
    const n = this.track.orbs.length;
    this.orbCore = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.34, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 3.4, 4.6) }), n);
    this.orbRing = new THREE.InstancedMesh(new THREE.TorusGeometry(0.62, 0.035, 8, 36), new THREE.MeshStandardMaterial({ color: new THREE.Color(...BRASS), metalness: 0.95, roughness: 0.25, emissive: new THREE.Color(0.05, 0.3, 0.4) }), n);
    for (const m of [this.orbCore, this.orbRing]) { m.frustumCulled = false; m.layers.enable(1); this.scene.add(m); }
  }

  thopters(node, mats) {
    const t = this.track, r = rng(3), n = 34;
    this.flyers = Array.from({ length: n }, () => { const i = Math.floor(r() * t.n); return { c: t.at(i, (r() - 0.5) * 60, 17 + r() * 22), r: 18 + r() * 34, s: (0.16 + r() * 0.2) * (r() < 0.5 ? -1 : 1), p: r() * 6.28 }; });
    const mk = (nm, k) => { const f = fold(node(nm)), m = new THREE.InstancedMesh(f.geo, f.keys.map((q) => mats[q]), k); m.frustumCulled = false; this.scene.add(m); return m; };
    this.fBody = mk('thopter', n);
    this.fWing = mk('thopter_wing', n * 2);
  }

  motes(m = [[0.2, 0.8, 1], [1, 0.6, 0.2]]) {
    const c = (a) => `vec3(${a.map((x) => x.toFixed(3)).join(',')})`;
    const n = 420, p = new Float32Array(n * 3), r = rng(9);
    for (let i = 0; i < n * 3; i++) p[i] = r();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.moteMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: uniforms.uTime, uH: { value: 720 } },
      vertexShader: `uniform float uTime, uH; varying float vA, vK; void main(){ vec3 b = vec3(70., 22., 70.); vec3 p = position * b + vec3(sin(uTime * .3 + position.x * 40.), uTime * .5, cos(uTime * .24 + position.z * 50.)) * 1.2;
        p = mod(p - cameraPosition, b) - b * .5 + cameraPosition; vec4 v = viewMatrix * vec4(p, 1.); float d = -v.z; vK = fract(position.x * 77.);
        vA = smoothstep(35., 12., d) * smoothstep(1.5, 5., d) * (.5 + .5 * sin(uTime * 2. + position.y * 90.)); gl_PointSize = uH * .055 / max(d, .5); gl_Position = projectionMatrix * v; }`,
      fragmentShader: `varying float vA, vK; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(mix(${c(m[0])}, ${c(m[1])}, step(.7, vK)) * exp(-r * r * 6.) * vA * .9, 1.); }`,
    });
    const pts = new THREE.Points(g, this.moteMat);
    pts.frustumCulled = false;
    this.scene.add(pts);
  }

  /** Called every frame: instances near the camera, lights round the player, tunnel air. */
  update(dt, cam, dir, player, frame, force) {
    if (force || frame % 6 === 0) for (const c of this.crowds) c.update(cam.position, dir);
    this.lampPool(player, force || frame % 3 === 0);
    this.air(cam, player);
    this.movers(dt, cam, force);
  }

  /** The few real lights stand at the lamps nearest to the player. */
  lampPool(player, now) {
    const t = this.track;
    if (now) {
      const near = [];
      const lim = 16;
      for (const l of this.lamps) {
        const di = Math.abs(l.i - player.idx);
        if (di < lim || di > t.n - lim) near.push([(l.x - player.pos.x) ** 2 + (l.y - player.pos.y) ** 2 + (l.z - player.pos.z) ** 2, l]);
      }
      near.sort((a, b) => a[0] - b[0]);
      const edge = near[4] ? near[4][0] : 1200;
      this.pool.forEach((p, k) => {
        const l = near[k];
        if (!l) { p.intensity = 0; return; }
        p.position.set(l[1].x, l[1].y, l[1].z);
        p.color.setRGB(...l[1].c);
        p.intensity = l[1].k * 2.6 * Math.min(1, Math.max(0, (edge - l[0]) / 160 + 0.12));    // fades out before it hops away
      });
    }
  }

  /** Fog and light where the camera is, outside or in a tunnel. */
  air(cam, player) {
    const t = this.track, vi = t.locate(cam.position, player.idx), f = t.inside[vi];
    const st = t.insideOf[vi] >= 0 ? TUNNEL[t.indoor[t.insideOf[vi]].kind] : null;
    this.fogNow.copy(this.fogOut);
    if (st) this.fogNow.lerp(new THREE.Color(...st.fog), f);
    this.main.fog.color.copy(this.fogNow);
    this.main.fog.density = this.th.fogD * this.fogMul + f * 0.003;
    this.main.environmentIntensity = this.th.env - f * 0.5;
    this.moon.intensity = 0.55 * (1 - f);
    this.roadMat.uniforms.uFog.value.copy(this.fogNow);
    this.roadMat.uniforms.uFogD.value = this.main.fog.density;
    this.roadMat.uniforms.uAmb.value.setRGB(...this.th.amb).multiplyScalar(1 - f * 0.7);
    this.insideNow = f;
  }

  movers(dt, cam, force) {
    const t = this.track, time = uniforms.uTime.value, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    t.orbs.forEach((o, k) => {
      const s = o.t > 0 ? 0.0001 : 1;
      if (Math.abs(o.x - cam.position.x) + Math.abs(o.z - cam.position.z) > 500 && !force) return;
      const y = o.y + Math.sin(time * 2 + k) * 0.08;
      m.makeScale(s, s, s).setPosition(o.x, y, o.z);
      this.orbCore.setMatrixAt(k, m);
      m.compose(new THREE.Vector3(o.x, y, o.z), q.setFromEuler(e.set(time * 1.3 + k, time * 0.9, 0)), new THREE.Vector3(s, s, s));
      this.orbRing.setMatrixAt(k, m);
    });
    this.orbCore.instanceMatrix.needsUpdate = this.orbRing.instanceMatrix.needsUpdate = true;
    if (this.flyers) this.flap(time);
  }

  flap(time) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    this.flyers.forEach((y, k) => {
      const a = y.p + time * y.s, up = Math.sin(time * 1.1 + k) * 0.8, dirn = Math.sign(y.s);
      const pos = new THREE.Vector3(y.c.x + Math.cos(a) * y.r, y.c.y + up, y.c.z + Math.sin(a) * y.r);
      const yaw = Math.atan2(Math.sin(a) * dirn, -Math.cos(a) * dirn);
      const base = new THREE.Matrix4().compose(pos, q.setFromEuler(e.set(0, yaw, dirn * -0.25, 'YXZ')), new THREE.Vector3(1.5, 1.5, 1.5));
      this.fBody.setMatrixAt(k, base);
      const flap = Math.sin(time * 17 + k * 2) * 0.42 + 0.12;
      for (const s of [0, 1]) {
        m.compose(new THREE.Vector3(s ? 0.25 : -0.25, 0.22, 0), q.setFromEuler(e.set(0, s ? 0 : Math.PI, 0)), new THREE.Vector3(1, 1, s ? 1 : -1));
        const w = new THREE.Matrix4().makeRotationZ(flap);
        this.fWing.setMatrixAt(k * 2 + s, base.clone().multiply(m).multiply(w));
      }
    });
    this.fBody.instanceMatrix.needsUpdate = this.fWing.instanceMatrix.needsUpdate = true;
  }

  /** Track 6: grandstands with a full house, the trophy, banners along the street. */
  finale() {
    const t = this.track, lib = this.assets.common, m = new THREE.Matrix4(), r = rng(21), mats = { misc: propMaterial({ street: 1.6 }) };
    const mk = (n, opt) => { const c = new Crowd(this.scene, fold(lib.getObjectByName(n)), null, mats, opt); this.crowds.push(c); return c; };
    const st = mk('stands', { far: 700, max: 12 }), tr = mk('trophy', { far: 1200, max: 2 }), bn = mk('banner', { far: 420, max: 60 });
    for (const [kind, f, side, dist] of t.def.landmarks) {
      if (kind === 'spire') continue;
      const i = t.idxAt(f * t.length + (f < 0.05 ? 24 : 0)), s = side || 1;
      const p = t.at(i, s * (t.limit + (kind === 'trophy' ? 13 : 9.5)));
      m.makeRotationY(Math.atan2(-s * t.R[i * 2], -s * t.R[i * 2 + 1])).setPosition(p.x, p.y + 0.1, p.z);
      (kind === 'trophy' ? tr : st).add(m, 16);
      this.keep.push([p.x, p.z, 17]);
    }
    for (let d = 60; d < t.length - 40; d += 36 + r() * 30) {
      const i = t.idxAt(d), s = r() < 0.5 ? -1 : 1;
      if (t.isIndoor(i, 4)) continue;
      const p = t.at(i, s * (t.limit + 2.6));
      m.makeRotationY(t.yawAt(i) + (s > 0 ? Math.PI / 2 : -Math.PI / 2)).setPosition(p.x, p.y + 0.1, p.z);
      bn.add(m, 6);
    }
  }
}
