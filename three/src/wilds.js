// The four stages in the daylight: the outskirts, the living river, the jungle canopy and the
// broken sands. Builds the ground, the road, tunnels, railings, scenery and landmarks of a track.
import * as THREE from 'three';
import { Crowd, World } from './world.js';
import { CURB, rng, SPACING } from './track.js';
import { INDOOR } from './themes.js';
import { Builder, fold, uniforms } from './materials.js';
import { bakeLight } from './road.js';
import { caveMaterial, dayMaterial, groundMaterial, hazeK, leafMaterial, waterMaterial } from './daylight.js';

const REACH = 46;      // metres of ground either side that belong to the road's own strip
const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const fr = (x) => x - Math.floor(x);
const h2 = (x, y) => fr(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
function vn(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = ss(0, 1, x - i), v = ss(0, 1, y - j);
  return (h2(i, j) * (1 - u) + h2(i + 1, j) * u) * (1 - v) + (h2(i, j + 1) * (1 - u) + h2(i + 1, j + 1) * u) * v;
}
const fbm = (x, y) => (vn(x, y) * 0.55 + vn(x * 2.1 + 9, y * 2.1 + 4) * 0.28 + vn(x * 4.3 + 2, y * 4.3 + 7) * 0.17) * 2 - 1;

/** Small things along the road in great numbers, kept per stretch of the lap so only the near ones are looked at. */
class Verge {
  constructor(parent, geo, mats, max, n, reach, cast) {
    this.m = new THREE.InstancedMesh(geo.geo, geo.keys.map((k) => mats[k]), max);
    this.m.frustumCulled = false; this.m.castShadow = cast; this.m.receiveShadow = true; this.m.count = 0;
    this.max = max; this.n = n; this.reach = reach; this.b = Array.from({ length: Math.ceil(n / 8) }, () => []);
    parent.add(this.m);
  }
  add(i, m) { this.b[Math.floor((((i % this.n) + this.n) % this.n) / 8)].push(...m.elements); }
  update(i, fwd) {
    let k = 0; const a = this.m.instanceMatrix.array, N = this.b.length, c = Math.floor(i / 8), R = Math.ceil(this.reach / 16);
    for (let q = 0; q <= R + 2; q++) for (const s of q ? [1, -1] : [1]) {
      if (s < 0 && q > 2 && fwd > 0) continue;
      const l = this.b[(c + q * s * (fwd < 0 ? -1 : 1) + N * 4) % N];
      if (k + l.length > this.max * 16) break;
      a.set(l, k); k += l.length;
    }
    this.m.count = k / 16; this.m.visible = k > 0; this.m.instanceMatrix.needsUpdate = true;
  }
}

export class WildWorld extends World {
  build() {
    const t = this.track, s = this.scene, { land, tex } = this.assets, th = this.th, d = t.def;
    th.key = t.index;
    this.elevated = !!d.elevated;
    this.lib = (n) => { for (const g of ['common', 'outskirts', 'amonkhet', 'jungle', 'city']) { const o = this.assets[g]?.getObjectByName(n); if (o) return [o, this.assets[g].getObjectByName(n + '_leaf')].filter(Boolean); } throw new Error('no model ' + n); };
    this.day = dayMaterial(land, th);
    this.leaf = leafMaterial(tex.leaves, land, th);
    this.mats = { misc: this.day, leaf: this.leaf };
    this.placeLamps();
    this.light = bakeLight(t, this.lamps);
    this.roadMat = groundMaterial(land, th, t, this.light);
    this.verges = []; this.taken = new Map(); this.movable = [];
    this.strip();
    this.ground();
    if (d.river) this.river();
    if (this.elevated) this.deck();
    this.rails();
    this.tunnels(land);
    this.landmarks();
    this.arches();
    this.scenery();
    this.undergrowth();
    this.chevrons();
    this.orbs();
    if (d.flyers === 'thopter') this.thopters((n) => this.lib(n), { misc: this.day });
    if (d.flyers === 'birds') this.birds();
    this.motes([th.motes, th.motes.map((x) => x * 0.6)]);
    this.pool = Array.from({ length: 4 }, () => { const l = new THREE.PointLight(0xffffff, 0, 34, 1.7); s.add(l); return l; });
    this.sun = new THREE.DirectionalLight(new THREE.Color(...th.sunCol), th.sunK);
    this.sun.shadow.camera.near = 20; this.sun.shadow.camera.far = 420;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.12;
    s.add(this.sun, this.sun.target);
    this.counts = Object.fromEntries(this.crowds.map((c) => [c.name, c.items.length]));
  }

  /** Shadow map size, or 0 for none. */
  shadows(size) {
    const l = this.sun;
    this.soft = size;
    if (l.shadow.map && l.shadow.map.width !== size) { l.shadow.map.dispose(); l.shadow.map = null; }
    l.castShadow = size > 0;
    if (size) l.shadow.mapSize.set(size, size);
    const r = this.reachS = size > 3000 ? 95 : 70, c = l.shadow.camera;
    c.left = c.bottom = -r; c.right = c.top = r; c.updateProjectionMatrix();
  }

  crowdOf(name, opt = {}) {
    const c = new Crowd(this.scene, fold(this.lib(name)), null, this.mats, { cast: true, back: 30, far: 1000, max: 160, ...opt });
    c.name = name;
    this.crowds.push(c);
    return c;
  }

  // --- the lie of the land ------------------------------------------------------------

  baseHeight(x, z) {
    let h = fbm(x / 190, z / 190);
    if (this.th.dunes) h = (1 - Math.abs(fbm(x / 150 + 5, z / 330))) * 1.4 - 0.75 + h * 0.4;
    return h * this.th.amp;
  }

  riverDist(x, z) {
    const r = this.track.def.river;
    let best = 1e9;
    for (let i = 0; i + 1 < r.length; i++) {
      const [ax, , az] = r[i], bx = r[i + 1][0] - ax, bz = r[i + 1][2] - az;
      const u = Math.min(1, Math.max(0, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz)));
      best = Math.min(best, Math.hypot(x - ax - bx * u, z - az - bz * u));
    }
    return best;
  }

  /** Height of the ground, and what the shader wants to know there: [y, metres from the road, wetness]. */
  groundAt(x, z) {
    let h = this.baseHeight(x, z), wet = 0;
    const t = this.track, [d, i] = t.nearest(x, z, 130);
    if (this.elevated) return [h * 0.6 + 1, Math.min(d, 120), 0];
    if (i >= 0) {
      const k = ss(t.hw + 14, t.hw + 105, d), near = ss(t.limit + 1, t.limit + 16, d);
      h = (t.P[i * 3 + 1] - 0.12 - near * 0.35 + near * fbm(x / 17, z / 17) * 0.8) * (1 - k) + h * k;
    }
    if (t.def.river) {
      const w = t.def.river_width / 2, rd = this.riverDist(x, z), k = ss(w - 6, w + 35, rd);
      h = -5 * (1 - k) + h * k;
      wet = 1 - ss(w - 4, w + 62, rd);
    }
    return [h, Math.min(d, 120), wet];
  }

  groundY(x, z) { return this.groundAt(x, z)[0]; }

  /** The road and the ground beside it, in pieces of 300 m. */
  strip() {
    const t = this.track, hw = t.hw, L = t.limit, n = t.n, o = {};
    const inner = [0, hw / 2, hw - 0.4, hw, hw + 0.4, hw + 0.9, hw + CURB, hw + CURB + 0.05];
    const up = [0.035, 0.02, 0.0, 0.0, 0.11, 0.13, 0.05, 0.0];
    const outer = this.elevated ? [L + 0.3] : [hw + 3, L + 1, L + 4, L + 8, 21, 27, 34, REACH, REACH + 4].filter((x, k, a) => !k || x > a[k - 1]);
    const lats = [...inner, ...outer], full = [...lats.slice(1).reverse().map((x) => -x), ...lats], K = full.length;
    this.road = new THREE.Group();
    for (let i0 = 0; i0 < n; i0 += 150) {
      const i1 = Math.min(i0 + 150, n), rows = i1 - i0 + 1, p = [], st = [], gr = [], rt = [], ix = [];
      for (let q = 0; q < rows; q++) {
        const i = (i0 + q) % n;
        for (let j = 0; j < K; j++) {
          const a = Math.abs(full[j]), k = lats.indexOf(a);
          t.at(i, full[j], 0, o);
          let y = o.y + (up[k] ?? 0), g = 0, w = 0;
          if (!this.elevated && k >= inner.length) {
            const e = this.groundAt(o.x, o.z), b = ss(hw + 2, L + 9, a);
            y = o.y * (1 - b) + e[0] * b; g = e[1]; w = e[2];
            if (a > REACH) y -= 5;
          }
          p.push(o.x, y, o.z); st.push(full[j], (i0 + q) * t.length / n); gr.push(g / 120, w, t.isIndoor(i) && a < L + 1.5 ? 1 : t.inside[i] > 0.4 && a < L + 1.5 ? 0.35 : 0); rt.push(t.R[i * 2], 0, t.R[i * 2 + 1]);
          if (q && j) { const c = q * K + j, e = c - K; ix.push(e - 1, e, c - 1, e, c, c - 1); }
        }
      }
      this.road.add(this.piece(p, st, gr, rt, ix));
    }
    this.scene.add(this.road);
  }

  piece(p, st, gr, rt, ix) {
    const g = new THREE.BufferGeometry();
    for (const [k, a, z] of [['position', p, 3], ['aSt', st, 2], ['aGr', gr, 3], ['aRight', rt, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, z));
    g.setIndex(ix);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.roadMat);
    m.receiveShadow = true;
    return m;
  }

  /** Everything beyond the strip, in square pieces. */
  ground() {
    const t = this.track, S = 17, M = 760, C = 24;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < t.n; i++) { x0 = Math.min(x0, t.P[i * 3]); x1 = Math.max(x1, t.P[i * 3]); z0 = Math.min(z0, t.P[i * 3 + 2]); z1 = Math.max(z1, t.P[i * 3 + 2]); }
    const nx = Math.ceil((x1 - x0 + 2 * M) / S / C) * C, nz = Math.ceil((z1 - z0 + 2 * M) / S / C) * C, W = nx + 1;
    const h = new Float32Array(W * (nz + 1)), g = new Float32Array(W * (nz + 1) * 2);
    for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) {
      const x = x0 - M + a * S, z = z0 - M + b * S, e = this.groundAt(x, z), k = b * W + a;
      h[k] = e[0] - (!this.elevated && e[1] < REACH - 3 ? 1.9 : 0); g[k * 2] = e[1] / 120; g[k * 2 + 1] = e[2];
    }
    for (let cb = 0; cb < nz; cb += C) for (let ca = 0; ca < nx; ca += C) {
      const p = [], st = [], gr = [], rt = [], ix = [], nor = [];
      for (let b = 0; b <= C; b++) for (let a = 0; a <= C; a++) {
        const u = ca + a, v = cb + b, k = v * W + u, q = b * (C + 1) + a;
        p.push(x0 - M + u * S, h[k], z0 - M + v * S); st.push(999, 0); gr.push(g[k * 2], g[k * 2 + 1], 0); rt.push(1, 0, 0);
        const nn = new THREE.Vector3(h[v * W + Math.max(0, u - 1)] - h[v * W + Math.min(nx, u + 1)], 2 * S, h[Math.max(0, v - 1) * W + u] - h[Math.min(nz, v + 1) * W + u]).normalize();
        nor.push(nn.x, nn.y, nn.z);
        if (a && b) { const r = q - C - 1; ix.push(r - 1, q - 1, r, r, q - 1, q); }
      }
      const m = this.piece(p, st, gr, rt, ix);
      m.geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      this.scene.add(m);
    }
  }

  river() {
    const r = this.track.def.river, w = this.track.def.river_width / 2 + 9, p = [], e = [], ix = [], pts = [];
    for (let i = 0; i + 1 < r.length; i++) for (let k = 0; k < 10; k++) pts.push([r[i][0] + (r[i + 1][0] - r[i][0]) * k / 10, r[i][2] + (r[i + 1][2] - r[i][2]) * k / 10]);
    pts.forEach((c, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
      [-1, -0.7, 0, 0.7, 1].forEach((s) => { p.push(c[0] - dz / l * w * s, -1.2, c[1] + dx / l * w * s); e.push(1 - Math.abs(s)); });
      if (i) for (let j = 0; j < 4; j++) { const q = i * 5 + j, o = q - 5; ix.push(o, o + 1, q, q, o + 1, q + 1); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('aE', new THREE.Float32BufferAttribute(e, 1));
    g.setIndex(ix);
    const m = this.water = new THREE.Mesh(g, waterMaterial(this.sky, this.th));
    m.material.side = THREE.DoubleSide;
    m.frustumCulled = false; m.renderOrder = 11;
    this.scene.add(m);
    // barges under striped sails
    const c = this.crowdOf('boat', { far: 1100, max: 20 }), q = new THREE.Matrix4(), R = rng(31);
    for (let i = 14; i < pts.length - 10; i += 17) {
      const a = pts[i], b = pts[i + 1], s = (R() - 0.5) * 36, l = Math.hypot(b[0] - a[0], b[1] - a[1]), x = a[0] - (b[1] - a[1]) / l * s, z = a[1] + (b[0] - a[0]) / l * s;
      if (this.track.nearest(x, z, 60)[0] < this.track.limit + 12) continue;
      c.add(q.makeRotationY(Math.atan2(b[0] - a[0], b[1] - a[1]) + (R() < 0.5 ? Math.PI : 0)).setPosition(x, -1.6, z), 9);
    }
  }

  /** Track 4 stands on pillars: a timber deck, its beams, and the green lines of force under it. */
  deck() {
    const t = this.track, w = t.limit + 0.3, wood = [0.20, 0.13, 0.075], M = [0.85, 0, 0];
    for (let i0 = 0; i0 < t.n; i0 += 150) {
      const b = new Builder(), idx = [];
      for (let i = i0; i <= Math.min(i0 + 150, t.n); i += 2) idx.push(i);
      if (idx.at(-1) !== Math.min(i0 + 150, t.n)) idx.push(t.n);
      b.sweep(t, idx, [[-w, 0.02], [-w - 0.25, 0.02], [-w - 0.25, -1.1], [-w * 0.8, -1.5], [w * 0.8, -1.5], [w + 0.25, -1.1], [w + 0.25, 0.02], [w, 0.02]], wood, M);
      for (let i = i0; i < Math.min(i0 + 150, t.n); i += 4) b.box(t, i, 0, -1.55, [w * 2 + 1.2, 0.42, 0.5], [0.15, 0.10, 0.06], M);
      this.scene.add(this.solid(b, 7));
    }
    const c = this.crowdOf('pillar', { far: 520, max: 90 }), m = new THREE.Matrix4();
    for (let i = 0; i < t.n; i += 14) for (const s of [-1, 1]) { const p = t.at(i, s * (t.limit - 1.6), -1.4); c.add(m.makeRotationY(i).setPosition(p.x, p.y, p.z), 6); }
  }

  /** A built mesh in the daylight material; `tile` lays a land tile over it. */
  solid(b, tile = 0) {
    const m = b.mesh(this.day), n = b.p.length / 3, uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) uv[i * 2] = tile;
    m.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  rails() {
    const t = this.track, kind = this.th.rail, X = t.limit + 0.18;
    if (!kind) return;
    const S = { copper: { c: [0.56, 0.26, 0.11], m: [0.32, 0.9, 0], post: [0.14, 0.10, 0.08], cap: [0.70, 0.45, 0.16] }, stone: { c: [0.58, 0.45, 0.28], m: [0.85, 0, 0], post: [0.62, 0.49, 0.31], cap: [0.75, 0.50, 0.14] }, ley: { c: [0.24, 0.16, 0.09], m: [0.85, 0, 0], post: [0.20, 0.13, 0.07], cap: [0.28, 0.20, 0.11] } }[kind];
    const circle = (cy, r, k) => Array.from({ length: k }, (_, q) => [Math.cos(-q / k * 6.2832) * r, cy + Math.sin(-q / k * 6.2832) * r]);
    for (let i0 = 0; i0 < t.n; i0 += 150) {
      const b = new Builder(), i1 = Math.min(i0 + 150, t.n), idx = [];
      for (let i = i0; i <= i1; i += 2) idx.push(i);
      if (idx.at(-1) !== i1) idx.push(i1);
      for (const s of [-1, 1]) {
        const off = (p) => p.map(([x, y]) => [x + s * X, y]), o = { closed: true, flip: true };
        if (kind === 'stone') {
          b.sweep(t, idx, off([[-0.22, -0.6], [-0.22, 0.72], [-0.30, 0.76], [-0.30, 0.94], [0.30, 0.94], [0.30, 0.76], [0.22, 0.72], [0.22, -0.6]]), S.c, S.m);
          for (let i = i0; i < i1; i += 10) { b.box(t, i, s * X, 0.45, [0.72, 1.9, 0.72], S.post, S.m); b.box(t, i, s * X, 1.46, [0.86, 0.16, 0.86], S.cap, [0.35, 0.8, 0]); }
        } else {
          b.sweep(t, idx, off(circle(0.94, kind === 'ley' ? 0.13 : 0.10, 8)), S.c, S.m, o);
          b.sweep(t, idx, off(circle(0.52, kind === 'ley' ? 0.10 : 0.07, 7)), S.c, S.m, o);
          b.sweep(t, idx, off(circle(1.16, 0.032, 6)), this.th.glow, [0.5, 0, kind === 'ley' ? 2.6 : 1.1], o);
          for (let i = i0; i < i1; i += 4) { b.box(t, i, s * X, 0.42, [0.17, 1.5, 0.17], S.post, S.m); b.box(t, i, s * X, 1.16, [0.24, 0.10, 0.24], S.cap, [0.35, kind === 'ley' ? 0 : 0.9, 0]); }
        }
      }
      this.scene.add(this.solid(b, kind === 'stone' ? 6 : 0));
    }
  }

  placeLamps() {
    const t = this.track, L = t.limit;
    for (const st of t.indoor) {
      const d = INDOOR[st.kind];
      for (let i = st.i0 + 3, k = 0; i < st.i1 - 2; i += 7, k++) for (const a of [-1, 1]) if (st.kind !== 'temple' || k % 2 === 0) this.lamps.push({ ...t.at(i, a * (L - (st.kind === 'temple' ? 1.6 : 0.4)), st.kind === 'temple' ? 1.9 : 4.2), i, c: d.lamp, k: st.kind === 'temple' ? 30 : 21 });
    }
  }

  // --- tunnels ------------------------------------------------------------------------

  tunnels(land) {
    const t = this.track, mat = caveMaterial(land, this.th), sky = this.th.fog;
    for (const st of t.indoor) {
      const d = INDOOR[st.kind], w = t.limit + 1, rough = d.rough || 0, hall = !rough;
      const inner = hall ? [[w, -0.3], [w, 2.5], [w, 5], [w, 8], [w - 1.8, 10.2], [w * 0.5, 11.6], [0, 12]] : Array.from({ length: 11 }, (_, q) => [Math.cos(Math.PI / 2 * q / 10) * w, -0.4 + Math.sin(Math.PI / 2 * q / 10) * 11]);
      const prof = [...inner, ...inner.slice(0, -1).reverse().map(([x, y]) => [-x, y])], K = prof.length;
      const lamps = this.lamps.filter((l) => l.i >= st.i0 && l.i <= st.i1);
      const bump = (i, j, k = 1) => 1 + (fbm(i * 0.16 + j * 3.3, j * 0.9 + i * 0.05) * 1.3 + fbm(i * 0.5, j * 2.1) * 0.5) * rough * k;
      const at = (i, j, out = 0) => {
        const [x, y] = prof[j], foot = j === 0 || j === K - 1, k = foot ? 1 : bump(i, j);
        return t.at(i, x * Math.max(k, 0.96) + Math.sign(x) * out, y * Math.max(k, 0.9) + (y > 6 ? out : 0));
      };
      // the bore, a ring every 2 m
      const G = { p: [], c: [], tl: [], pbr: [], ix: [] };
      for (let i = st.i0, r = 0; i <= st.i1; i++, r++) for (let j = 0; j < K; j++) {
        const o = at(i, j);
        G.p.push(o.x, o.y, o.z);
        const k = hall ? 1 : 0.8 + 0.4 * vn(i * 0.3, j * 1.3);
        G.c.push(...d.wall.map((v) => v * k)); G.tl.push(d.tile, d.size); G.pbr.push(1, 0, 0);
        if (r && j) { const a = r * K + j, e = a - K; G.ix.push(e - 1, a - 1, e, e, a - 1, a); }
      }
      const g = new THREE.BufferGeometry();
      for (const [k, a, z] of [['position', G.p, 3], ['color', G.c, 3], ['aTile', G.tl, 2], ['pbr', G.pbr, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, z));
      g.setIndex(G.ix);
      g.computeVertexNormals();
      this.light1(g, lamps, st, sky);
      this.scene.add(new THREE.Mesh(g, mat));
      // ribs, columns and lamps
      const b = new Builder(), M = [0.8, 0, 0], E = (k) => [0.5, 0, k], tiles = [];
      const mark = (tile, size) => { while (tiles.length < b.p.length / 3 * 2) tiles.push(tile, size); };
      for (let i = st.i0 + 3, c = 0; i < st.i1 - 2; i += 7, c++) {
        for (const s of [-1, 1]) {
          const x = s * (w - 0.35);
          if (st.kind === 'temple') {
            for (const [y, r, h] of [[0.5, 2.1, 1.4], [5.4, 1.36, 8.6], [9.7, 2.0, 0.9]]) b.box(t, i, x - s * 0.55, y, [r, h, r], d.wall.map((v) => v * 1.1), M);
            mark(8, 5);
            for (const y of [2.2, 8.6]) b.box(t, i, x - s * 0.55, y, [1.5, 0.35, 1.5], [0.85, 0.52, 0.12], [0.3, 1, 0]);
            for (let q = 0; q < 5; q++) b.box(t, i, x - s * 1.26, 3 + q * 1.05, [0.06, 0.5, 0.35 + (q * 7 + c) % 3 * 0.2], [0.05, 0.14, 0.5], [0.4, 0, 0]);
            if (c % 2 === 0) { b.box(t, i, s * (t.limit - 1.6), 0.7, [0.7, 1.5, 0.7], [0.3, 0.2, 0.1], M); b.box(t, i, s * (t.limit - 1.6), 1.6, [1.0, 0.3, 1.0], [0.85, 0.52, 0.12], [0.3, 1, 0]); }
          } else if (st.kind === 'tomb') {
            b.box(t, i, x, 4.5, [1.5, 9.4, 1.5], d.wall.map((v) => v * 0.9), M); mark(8, 5);
            for (let q = 0; q < 6; q++) b.box(t, i, x - s * 0.77, 1.4 + q * 1.15, [0.06, q % 2 ? 0.16 : 0.5, 0.9 - (q * 5 + c) % 3 * 0.2], [0.85, 0.52, 0.12], [0.3, 1, 0]);
            b.box(t, i + 3, s * (w - 0.1), 2.2, [0.12, 0.3, 9], [0.85, 0.52, 0.12], [0.3, 1, 0.10]);
          } else if (st.kind === 'cave') {
            b.box(t, i, s * (w - 1.0), 3.6, [0.5, 8.4, 0.5], d.trim, M); mark(6, 3); b.box(t, i, s * (w - 2.4), 8.1, [0.42, 0.42, 0.42], d.trim, M);
          } else if (c % 2 === 0) for (let q = 0; q < 3; q++) b.box(t, i + q, s * (w - 1.0 - q * 0.12), 1.6 + q * 1.3 + (c * 7) % 4 * 0.4, [0.9, 0.16, 1.1], [0.16, 0.34, 0.14], [0.5, 0, 0.5]);
          mark(-1, 1);
          const ly = st.kind === 'temple' ? 2.1 : 4.2, lx = st.kind === 'temple' ? s * (t.limit - 1.6) : st.kind === 'tomb' ? s * (w - 1.3) : s * (w - 1.45);
          if (st.kind !== 'temple' || c % 2 === 0) { b.box(t, i, lx, ly, [0.42, 0.62, 0.42], d.lamp, E(4.5)); b.box(t, i, lx, ly - 0.42, [0.54, 0.14, 0.54], [0.3, 0.2, 0.1], [0.4, 0.8, 0]); b.box(t, i, lx, ly + 0.40, [0.54, 0.14, 0.54], [0.3, 0.2, 0.1], [0.4, 0.8, 0]); }
          mark(-1, 1);
        }
        if (st.kind === 'cave') { b.box(t, i, 0, 9.3, [w * 1.35, 0.5, 0.5], d.trim, M); mark(6, 3); } else if (hall) { b.box(t, i, 0, 11.3, [w * 1.5, 0.7, 1.0], d.wall, M); mark(8, 5); }
      }
      const bm = b.mesh(mat);
      mark(-1, 1);
      bm.geometry.setAttribute('aTile', new THREE.Float32BufferAttribute(tiles, 2));
      this.light1(bm.geometry, lamps, st, sky, 1.5);
      this.scene.add(bm);
      this.casing(st, d, at, K, w);
    }
  }

  /** Lamp light, and a little daylight at the mouths, worked out for every vertex. */
  light1(g, lamps, st, sky, k0 = 1) {
    const p = g.attributes.position, nn = g.attributes.normal, lit = new Float32Array(p.count * 3), t = this.track, by = new Map();
    for (const l of lamps) for (let q = Math.floor((l.i - 14) / 4); q <= (l.i + 14) / 4; q++) { if (!by.has(q)) by.set(q, []); by.get(q).push(l); }
    let hint = st.i0;
    const v = {};
    for (let i = 0; i < p.count; i++) {
      v.x = p.getX(i); v.y = p.getY(i); v.z = p.getZ(i);
      hint = t.locate({ x: v.x, y: t.P[hint * 3 + 1], z: v.z }, hint);
      let sx = nn.getX(i), sy = nn.getY(i), sz = nn.getZ(i);
      // bore normals may face out: turn them to the road
      const lat = t.lateral(v, hint), ix = -t.R[hint * 2] * Math.sign(lat), iz = -t.R[hint * 2 + 1] * Math.sign(lat);
      if (k0 === 1 && sx * ix + sz * iz - sy * Math.max(0, v.y - t.P[hint * 3 + 1] - 6) * 0.3 < 0) { sx = -sx; sy = -sy; sz = -sz; }
      for (const l of by.get(Math.floor(hint / 4)) || []) {
        const x = l.x - v.x, y = l.y - v.y, z = l.z - v.z, q = x * x + y * y + z * z, e = l.k * k0 * (0.30 + 0.70 * Math.max(0, (x * sx + y * sy + z * sz) / Math.sqrt(q + 0.01))) / (q + 7) * 0.85;
        for (let c = 0; c < 3; c++) lit[i * 3 + c] += l.c[c] * e;
      }
      const m = Math.min(hint - st.i0, st.i1 - hint), e = Math.exp(-Math.max(0, m) / 5) * 0.85 + 0.03;
      for (let c = 0; c < 3; c++) lit[i * 3 + c] += sky[c] * e;
    }
    g.setAttribute('aLit', new THREE.BufferAttribute(lit, 3));
  }

  /** What a tunnel looks like from outside: a hill, a stone hall or a hollow trunk, and its mouths. */
  casing(st, d, at, K, w) {
    const t = this.track, log = d.outside === 'log', rock = d.outside === 'rock', N = 17, idx = [];
    for (let i = st.i0; i < st.i1; i += 2) idx.push(i);
    idx.push(st.i1);
    const p = [], c = [], ix = [], th = this.th, rc = th.land.tc, col = rock ? rc.map((v) => v * 0.95) : log ? [0.27, 0.20, 0.13] : [0.66, 0.51, 0.33];
    const out = (i, j) => {
      const a = Math.PI * j / (N - 1), cs = Math.cos(a), sn = Math.sin(a);
      if (!rock && !log) {       // a stone hall with sloping walls
        const pr = [[w + 5, -4], [w + 4.4, 3], [w + 3.6, 9], [w + 3.4, 12.6], [w + 4.2, 12.8], [w + 4.2, 14.2], [w + 2.6, 14.4], [w * 0.5, 14.6], [0, 14.7]], q = j < 9 ? pr[j] : pr[16 - j];
        return t.at(i, j < 9 ? q[0] : -q[0], q[1]);
      }
      const k = 1 + (fbm(i * 0.07 + j * 1.7, j * 0.8) * 1.1 + fbm(i * 0.21, j * 1.9 + 4) * 0.7) * (rock ? 0.30 : 0.10), W = rock ? w + 15 : w + 3.2, H = rock ? 19 : 15;
      const o = t.at(i, cs * W * Math.max(k, 0.86), sn * H * Math.max(k, 0.88) - (rock ? 2.5 : 0.8));
      if (j === 0 || j === N - 1) o.y = log ? o.y - 3 : Math.min(o.y, this.groundY(o.x, o.z) - 2);
      return o;
    };
    const put = (o, k = 1) => { p.push(o.x, o.y, o.z); c.push(...col.map((v) => v * k)); return p.length / 3 - 1; };
    idx.forEach((i, r) => { for (let j = 0; j < N; j++) { const a = put(out(i, j), rock || log ? 0.8 + 0.4 * vn(i * 0.2, j) : 1); if (r && j) ix.push(a - N - 1, a - N, a - 1, a - 1, a - N, a); } });
    // the mouths join the bore to the shell
    for (const [i, s] of [[st.i0, -1], [st.i1, 1]]) {
      const M = 32, A = [], B = [];
      for (let q = 0; q <= M; q++) {
        const f = q / M, j = f * (K - 1), k = f * (N - 1), mix = (fn, x, n) => { const a = fn(i, Math.floor(x)), b = fn(i, Math.min(n - 1, Math.floor(x) + 1)), u = x - Math.floor(x); return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u }; };
        const a = mix(at, j, K), b = mix(out, k, N), dx = t.T[i * 3] * s, dz = t.T[i * 3 + 2] * s, lip = rock ? 1.8 : log ? 0.8 : 0;
        A.push([put({ x: a.x + dx * lip, y: a.y, z: a.z + dz * lip }, 0.85), put({ x: a.x, y: a.y, z: a.z }, 0.6)]);
        const m = { x: (a.x * 0.45 + b.x * 0.55) + dx * lip * (0.6 + fbm(q, i) * 0.8), y: a.y * 0.45 + b.y * 0.55, z: (a.z * 0.45 + b.z * 0.55) + dz * lip * (0.6 + fbm(q, i) * 0.8) };
        B.push([put(m, 0.95), put(b)]);
        if (q) { const f3 = (a1, b1, a2, b2) => { if (s < 0) ix.push(a1, a2, b1, b1, a2, b2); else ix.push(a1, b1, a2, b1, b2, a2); }; f3(A[q - 1][0], B[q - 1][0], A[q][0], B[q][0]); f3(B[q - 1][0], B[q - 1][1], B[q][0], B[q][1]); f3(A[q - 1][1], A[q - 1][0], A[q][1], A[q][0]); }
      }
    }
    let g = new THREE.BufferGeometry();
    const n = p.length / 3, uv = new Float32Array(n * 2), pb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { uv[i * 2] = rock ? 3 : log ? 8 : 9; pb[i * 3] = 0.95; }
    for (const [k, a, z] of [['position', p, 3], ['color', c, 3], ['uv', uv, 2], ['pbr', pb, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, z));
    g.setIndex(ix);
    if (!rock && !log) g = g.toNonIndexed();
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.day2 ||= Object.assign(dayMaterial(this.assets.land, this.th, { side: THREE.DoubleSide, shadowSide: THREE.DoubleSide })));
    m.castShadow = m.receiveShadow = true;
    this.scene.add(m);
    if (!rock && !log) {       // a cornice, a gold disc and two guardians by the doors
      const b = new Builder();
      for (const [i, s] of [[st.i0, -1], [st.i1, 1]]) {
        const o = i + s;
        b.box(t, o, 0, 13.1, [w * 2 + 5, 2.0, 1.6], [0.70, 0.55, 0.35], [0.85, 0, 0]);
        b.box(t, o, 0, 14.4, [w * 2 + 6.4, 0.7, 2.6], [0.74, 0.58, 0.36], [0.85, 0, 0]);
        for (let q = -5; q <= 5; q++) if (q) b.box(t, o + s * 0.45, q * 2.1, 13.1, [0.5, 1.2, 0.12], q % 2 ? [0.05, 0.14, 0.5] : [0.85, 0.52, 0.12], [0.3, q % 2 ? 0 : 1, 0]);
        b.box(t, o + s * 0.45, 0, 13.1, [2.4, 1.5, 0.2], [0.9, 0.56, 0.12], [0.25, 1, 0]);
      }
      this.scene.add(this.solid(b));
      this.guards = this.guards || this.crowdOf('statue', { far: 900, max: 24 });
      const q = new THREE.Matrix4();
      for (const [i, s] of [[st.i0, -1], [st.i1, 1]]) for (const a of [-1, 1]) { const o = t.at(i + s * 6, a * (w + 7), 0); o.y = this.groundY(o.x, o.z); q.makeRotationY(Math.atan2(t.T[i * 3] * s, t.T[i * 3 + 2] * s)).setPosition(o.x, o.y, o.z); this.guards.add(q, 10); this.reserve(o.x, o.z, 8); }
    }
  }

  // --- scenery ------------------------------------------------------------------------

  reserve(x, z, r) { const k = Math.floor(x / 40) + ',' + Math.floor(z / 40); if (!this.taken.has(k)) this.taken.set(k, []); this.taken.get(k).push([x, z, r]); }

  free(x, z, r) {
    const cx = Math.floor(x / 40), cz = Math.floor(z / 40), R = Math.ceil(r / 40) + 1;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (const u of this.taken.get((cx + a) + ',' + (cz + b)) || []) if ((u[0] - x) ** 2 + (u[1] - z) ** 2 < (u[2] + r) ** 2) return false;
    return true;
  }

  /** The nearest spot to track sample i, `dist` out on a side, that keeps `rad` metres off every road. */
  spot(i, side, dist, rad) {
    const t = this.track;
    for (let k = 0; k < 60; k++) {
      const q = i + (k % 2 ? 1 : -1) * Math.floor((k + 1) / 2) * 6, p = t.at(q, side * (t.limit + dist + (k > 30 ? (k - 30) * 8 : 0)));
      if (t.nearest(p.x, p.z, rad + 40)[0] > rad + t.limit + 3 && this.free(p.x, p.z, rad * 0.8)) return { ...p, i: q };
    }
    return null;
  }

  landmarks() {
    const t = this.track, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), V = THREE.Vector3;
    const RAD = { statue: 9, pyramid: 88, stands: 13, mesa: 105, tomb: 34, volcano: 235, dino: 14 }, cr = {};
    const get = (n, o) => cr[n] ||= n === 'statue' && this.guards ? this.guards : this.crowdOf(n, o);
    const put = (n, p, yaw, sc, y, r, o) => { m.compose(new V(p.x, y, p.z), q.setFromEuler(e.set(0, yaw, 0)), new V(sc, sc, sc)); get(n, o).add(m, r); };
    t.def.landmarks.forEach(([kind, f, side, dist, sc], k) => {
      const i = t.idxAt(f * t.length + (kind === 'stands' && f < 0.05 ? 30 : 0));
      if (kind === 'omen') return this.portal();
      if (kind === 'spire') return;
      if (kind === 'pipeline') return this.pipeline(i, side, dist);
      if (kind === 'moonrocks') {
        const r = rng(77);
        for (let a = 0; a < 46; a++) { const j = Math.floor(r() * t.n), p = t.at(j, (r() < 0.5 ? -1 : 1) * (30 + r() * 210)), s0 = 0.25 + r() ** 3 * 1.5; e.set(r() * 6, r() * 6, r() * 6); m.compose(new V(p.x, p.y + 28 + r() * 60, p.z), q.setFromEuler(e), new V(s0, s0, s0)); get('moonrock' + (a % 2), { far: 1100, max: 46, cast: false }).add(m, 12); }
        return;
      }
      const rad = (RAD[kind] || 12) * sc, s = side || 1, near = kind === 'stands' || kind === 'statue';
      const p = near ? this.spot(i, s, kind === 'stands' ? 11 : 13, kind === 'stands' ? 3 : 3) : this.spot(i, s, Math.max(dist - t.limit, rad + 4), rad);
      if (!p) return;
      const face = Math.atan2(-s * t.R[p.i * 2 < 0 ? 0 : (p.i % t.n) * 2], -s * t.R[p.i * 2 < 0 ? 1 : (p.i % t.n) * 2 + 1]);
      const y = near ? t.P[((p.i + t.n) % t.n) * 3 + 1] + (kind === 'stands' ? 0.1 : 0) : this.groundY(p.x, p.z);
      this.reserve(p.x, p.z, rad);
      if (kind === 'dino') put(k % 2 ? 'hunter' : 'longneck', p, face + (k % 3 - 1) * 0.9, sc * (k % 2 ? 1.5 : 1.45), y, 30);
      else put(kind, p, face, sc * (kind === 'statue' ? 1.15 : 1), y - (kind === 'pyramid' ? 6 : kind === 'volcano' ? 8 : 0), rad, { far: near ? 900 : 2600, max: 12, cast: near });
    });
  }

  /** The way between the planes stands over the start: a stone ring with the other side showing in it. */
  portal() {
    const t = this.track, i = t.idxAt(40), p = t.at(i), m = new THREE.Matrix4(), sc = Math.max(1, (t.limit + 3) / 12.5);
    const c = this.crowdOf('omen', { far: 1500, max: 1 });
    m.makeRotationY(t.yawAt(i)).scale(new THREE.Vector3(sc, sc, 1)).setPosition(p.x, p.y - 1.2, p.z);
    c.add(m, 22);
    const next = [[1.0, 0.72, 0.45], [0.45, 0.75, 1.0], [0.5, 1.0, 0.5], [1.0, 0.65, 0.3], [1.0, 0.45, 0.85]][t.index - 1];
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: uniforms.uTime, uC: { value: new THREE.Vector3(...next) } },
      vertexShader: 'varying vec2 vQ; void main(){ vQ = position.xy / 12.6; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 vQ; uniform float uTime; uniform vec3 uC; float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){ float r = length(vQ), a = atan(vQ.y, vQ.x) + r * 3. - uTime * .5; float n = vn(vec2(cos(a), sin(a)) * 3. + r * 4. - uTime * .3) * .6 + vn(vec2(cos(a), sin(a)) * 8. - r * 6.) * .4;
          float edge = smoothstep(1., .86, r); float v = smoothstep(.35, 1., r) * (.35 + n) + .06; gl_FragColor = vec4(uC * v * edge * .85, 1.); }`,
    });
    const g = new THREE.Mesh(new THREE.CircleGeometry(12.6, 48), mat);
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 10.5, 0).premultiply(m));
    g.renderOrder = 12;
    this.scene.add(g);
  }

  pipeline(i0, side, dist) {
    const t = this.track, c = this.pipes ||= this.crowdOf('pipeline', { far: 1100, max: 90 }), m = new THREE.Matrix4(), A = new THREE.Vector3(), B = new THREE.Vector3(), U = new THREE.Vector3(0, 1, 0);
    const pts = [];
    for (let s = 0; s < 40; s++) { const p = t.at(i0 - 160 + s * 8, side * (t.limit + dist)); if (t.nearest(p.x, p.z, 60)[0] < 30) { pts.push(null); continue; } pts.push(new THREE.Vector3(p.x, Math.max(this.groundY(p.x, p.z), t.P[((i0 - 160 + s * 8 + t.n * 2) % t.n) * 3 + 1] - 3), p.z)); }
    for (let s = 1; s < pts.length; s++) {
      if (!pts[s] || !pts[s - 1]) continue;
      A.copy(pts[s - 1]); B.copy(pts[s]);
      const l = A.distanceTo(B), z = B.clone().sub(A).divideScalar(l), x = U.clone().cross(z).normalize(), y = z.clone().cross(x);
      m.makeBasis(x, y, z.multiplyScalar(l / 16)).setPosition((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
      c.add(m, 10);
      this.reserve((A.x + B.x) / 2, (A.z + B.z) / 2, 7);
    }
  }

  arches() {
    const t = this.track, kind = { pipe: 'arch', gate: 'gate', ruin_gate: 'ruin_gate', vine: 'vine_arch' }[t.def.arch], half = { arch: 13.2, gate: 11, ruin_gate: 12.5, vine_arch: 9 }[kind];
    const m = new THREE.Matrix4(), c = this.crowdOf(kind, { far: 1100, max: 14 }), g = this.crowdOf('gantry', { far: 900, max: 1 });
    const put = (cr, i, h, y = 0) => { const p = t.at(i), k = (t.limit + 1.6) / h; m.makeRotationY(t.yawAt(i)).scale(new THREE.Vector3(Math.max(k, 0.8), 1, 1)).setPosition(p.x, p.y + y, p.z); cr.add(m, 18); };
    const every = Math.floor(t.def.arch_every * 0.8 / SPACING);
    for (let i = every; i < t.n - 60; i += every) if (!t.isIndoor(i, 20)) {
      put(c, i, half);
      for (const s of [-1, 1]) { const p = t.at(i, s * (t.limit + 5)); this.reserve(p.x, p.z, 6); }
    }
    put(g, 1, 13);
  }

  /** The props of the track's own list, thicker than in the old game. */
  scenery() {
    const t = this.track, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), V = THREE.Vector3, r = rng(17 + t.index);
    const K = {      // models, room, size range, extra density
      curl_tree: [['curl_tree0', 'curl_tree1', 'curl_tree2'], 4.5, 0.8, 1.45, 1.7], windmill: [['windmill'], 12, 0.9, 1.25, 1.2], dome: [['dome0', 'dome1'], 9, 0.85, 1.25, 1], palm: [['palm0', 'palm1', 'palm2'], 3.2, 0.8, 1.3, 1.7],
      reeds: [['reeds'], 1.6, 0.8, 1.4, 0], obelisk: [['obelisk'], 3.5, 0.8, 1.15, 1], column: [['column0', 'column1', 'column2'], 3.5, 0.7, 1.1, 1], giant_tree: [['giant_tree0', 'giant_tree1', 'giant_tree2'], 5, 0.8, 1.2, 1.5],
      fern: [['fern0', 'fern1'], 2, 1.0, 2.2, 1.2], geyser: [['geyser'], 9, 0.7, 1.1, 1.2], ruin_wall: [['ruin_wall0', 'ruin_wall1'], 6, 0.8, 1.2, 1], rock: [['rock0', 'rock1', 'rock2', 'rock3'], 3.5, 0.7, 2.6, 1.4], broken_statue: [['broken_statue'], 9, 0.8, 1.1, 1],
    };
    const cr = {}, km = t.length / 1000;
    const list = [...t.def.props];
    if (t.index === 1) list.push(['rock', 14, 8, 200]);
    if (t.index === 2) list.push(['rock', 12, 8, 160]);
    for (const [kind, per, d0, d1] of list) {
      const [names, rad, s0, s1, more] = K[kind];
      for (let c = 0, want = per * km * more, tries = 0; c < want && tries < want * 6; tries++) {
        const i = Math.floor(r() * t.n), s = r() < 0.5 ? -1 : 1, dist = d0 + (d1 - d0) * r() ** 1.5, sc = s0 + (s1 - s0) * r(), R = rad * sc;
        const p = t.at(i, s * (t.hw + dist));
        if (t.nearest(p.x, p.z, 80)[0] < t.limit + R + (kind === 'giant_tree' ? 3 : 1.2) || t.isIndoor(i, 3) && dist < 45 || !this.free(p.x, p.z, R)) continue;
        const [y, , wet] = this.groundAt(p.x, p.z);
        if (y < -1.0) continue;                                 // in the river
        if (kind === 'palm' && wet < 0.05 && r() < 0.55) continue;     // palms like the water
        const nm = names[Math.floor(r() * names.length)];
        if (kind === 'windmill') { this.mill(p, y, t.yawAt(i) + (s > 0 ? -1 : 1) * 1.2, sc); } else {
          e.set(0, r() * 6.28, 0);
          if (kind === 'rock') e.set(r() * 0.5, r() * 6.28, r() * 0.5);
          m.compose(new V(p.x, y - (kind === 'rock' ? 0.3 : kind === 'giant_tree' ? 1 : 0.05), p.z), q.setFromEuler(e), new V(sc, sc * (0.9 + r() * 0.25), sc));
          (cr[nm] ||= this.crowdOf(nm, { far: kind === 'fern' ? 260 : kind === 'giant_tree' ? 900 : 780, max: kind === 'fern' ? 320 : 260 })).add(m, R + (kind === 'giant_tree' ? 22 : 5));
        }
        this.reserve(p.x, p.z, R * (kind === 'giant_tree' ? 1.4 : 1));
        c++;
      }
    }
  }

  mill(p, y, yaw, sc) {
    const m = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(sc, sc, sc)).setPosition(p.x, y, p.z);
    (this.mills ||= this.crowdOf('windmill', { far: 1300, max: 40 })).add(m, 14);
    this.movable.push({ m: m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 15.6, 3.9)), s: 0.5 + (p.x * 7 % 1 + 1) % 1 * 0.4, x: p.x, z: p.z });
  }

  /** Grass, flowers, reeds, stones and ferns close to the road. */
  undergrowth() {
    const t = this.track, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), V = THREE.Vector3, r = rng(91), ix = t.index;
    const mk = (n, max, reach, cast = false) => { const v = new Verge(this.scene, fold(this.lib(n)), this.mats, max, t.n, reach, cast); this.verges.push(v); return v; };
    const put = (v, i, lat, s0, s1, sink = 0, wetMin = -1) => {
      const p = t.at(i, lat);
      if (t.isIndoor(i, 2) || t.nearest(p.x, p.z, 40)[0] < Math.min(Math.abs(lat), t.limit) - 0.5) return;
      const [y, , wet] = this.groundAt(p.x, p.z);
      if (y < -1.7 || wet < wetMin) return;
      const s = s0 + (s1 - s0) * r(), b = ss(t.hw + 2, t.limit + 9, Math.abs(lat));
      v.add(i, m.compose(new V(p.x, p.y * (1 - b) + y * b - sink, p.z), q.setFromEuler(e.set(0, r() * 6.28, 0)), new V(s, s * (0.8 + r() * 0.5), s)));
    };
    const side = () => (r() < 0.5 ? -1 : 1);
    if (this.elevated) {
      // the canopy: bushes and ferns crowd both sides of the deck on their own ledges below it
      return;
    }
    if (ix === 1) {
      const a = mk('grass0', 3600, 150), b = mk('grass1', 1500, 150), c = mk('bush', 260, 260, true), f = mk('fence', 200, 260, true);
      for (let i = 0; i < t.n; i++) { for (let k = 0; k < 13; k++) put(a, i, side() * (t.limit + 0.8 + r() ** 1.6 * 32), 0.8, 1.7); for (let k = 0; k < 5; k++) put(b, i, side() * (t.limit + 1 + r() ** 1.4 * 28), 0.8, 1.5); if (r() < 0.16) put(c, i, side() * (t.limit + 6 + r() * 34), 0.7, 1.7, 0.2); }
      for (let d = 200; d < t.length - 200; d += 340) { const s = side(), i0 = t.idxAt(d); for (let k = 0; k < 24; k++) { const i = (i0 + k * 3) % t.n, p = t.at(i, s * (t.limit + 9)); if (t.isIndoor(i, 8) || t.nearest(p.x, p.z, 40)[0] < t.limit + 8) continue; f.add(i, m.makeRotationY(t.yawAt(i)).setPosition(p.x, this.groundY(p.x, p.z), p.z)); } }
    } else if (ix === 2) {
      const a = mk('grass0', 2600, 150), c = mk('reeds', 420, 240, true), b = mk('bush', 200, 240, true), k0 = mk('rock3', 200, 200, true);
      for (let i = 0; i < t.n; i++) { for (let k = 0; k < 13; k++) put(a, i, side() * (t.limit + 0.8 + r() ** 1.5 * 34), 0.8, 1.6, 0, 0.12); for (let k = 0; k < 3; k++) put(c, i, side() * (t.limit + 4 + r() * 60), 0.8, 1.5, 0.1, 0.55); if (r() < 0.13) put(b, i, side() * (t.limit + 5 + r() * 34), 0.6, 1.4, 0.2, 0.1); if (r() < 0.12) put(k0, i, side() * (t.limit + 2 + r() * 30), 0.12, 0.45, 0.05); }
    } else {
      const a = mk('grass0', 420, 150), c = mk('rock3', 460, 220, true), b = mk('rock0', 120, 260, true);
      for (let i = 0; i < t.n; i++) { if (r() < 0.55) put(a, i, side() * (t.hw + 3.5 + r() * 34), 0.5, 1.0); if (r() < 0.8) put(c, i, side() * (t.hw + 4 + r() ** 1.6 * 34), 0.10, 0.5, 0.05); if (r() < 0.07) put(b, i, side() * (t.limit + 2 + r() * 26), 0.3, 0.8, 0.1); }
    }
  }

  birds() {
    const t = this.track, r = rng(3), n = 70, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 0, 0, 0.4, 1.3, 0, 0.1, 0, 0, -0.5, 0, 0, 0.4, -1.3, 0, 0.1], 3));
    this.flock = Array.from({ length: n }, (_, k) => { if (k % 7 === 0) this.fc = { i: Math.floor(r() * t.n), y: 14 + r() * 26, r: 22 + r() * 30, s: 0.18 + r() * 0.15 }; const c = this.fc; return { c: t.at(c.i, (r() - 0.5) * 20, c.y + r() * 5), r: c.r + r() * 8, s: c.s, p: (k % 7) * 0.16 + c.i, q: r() * 6 }; });
    const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uTime: uniforms.uTime }, vertexShader: 'uniform float uTime; varying float vS; void main(){ vec3 p = position; float ph = instanceMatrix[3].x * 2.; p.y += abs(p.x) * sin(uTime * 9. + ph) * .55; vS = abs(p.x); gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(p, 1.); }', fragmentShader: 'varying float vS; void main(){ gl_FragColor = vec4(mix(vec3(.85, .82, .76), vec3(.10, .09, .09), smoothstep(.7, 1.1, vS)), 1.); }' });
    this.birdMesh = new THREE.InstancedMesh(g, mat, n);
    this.birdMesh.frustumCulled = false;
    this.scene.add(this.birdMesh);
  }

  // --- every frame --------------------------------------------------------------------

  update(dt, cam, dir, player, frame, force) {
    const t = this.track, i = t.locate(cam.position, player.idx);
    if (force || frame % 6 === 0) {
      for (const c of this.crowds) c.update(cam.position, dir);
      const f = dir.x * t.T[i * 3] + dir.z * t.T[i * 3 + 2] >= 0 ? 1 : -1;
      if (this.main.userData.free) { const n = t.nearest(cam.position.x, cam.position.z, 160)[1]; for (const v of this.verges) v.update(Math.max(0, n), 1); } else for (const v of this.verges) v.update(i, f);
    }
    this.lampPool(player, force || frame % 3 === 0);
    this.air(cam, player);
    this.movers(dt, cam, force);
    // the shadow map follows the view, in whole texels so edges do not shimmer
    if (this.soft) {
      const l = this.sun, R = this.reachS, c = new THREE.Vector3().copy(cam.position).addScaledVector(dir, R * 0.72), S = new THREE.Vector3(...this.th.sun);
      const x = new THREE.Vector3(0, 1, 0).cross(S).normalize(), y = S.clone().cross(x), px = 2 * R / this.soft, a = Math.round(c.dot(x) / px) * px, b = Math.round(c.dot(y) / px) * px;
      c.copy(x).multiplyScalar(a).addScaledVector(y, b).addScaledVector(S, new THREE.Vector3(cam.position.x, player.pos.y, cam.position.z).dot(S));
      l.target.position.copy(c);
      l.position.copy(c).addScaledVector(S, 210);
    }
  }

  air(cam, player) {
    const t = this.track, th = this.th, vi = t.locate(cam.position, player.idx), f = t.inside[vi], pf = t.inside[player.idx], storm = Math.min(1, (this.fogMul - 1) / 5);
    this.fogNow.copy(this.fogOut).multiplyScalar(1 - storm * 0.25);
    this.main.fog.color.copy(this.fogNow);
    this.main.fog.density = th.fogD * (1 + (this.fogMul - 1) * 2.4 * (1 - f));
    hazeK.value = 1 - storm * 0.8;
    this.main.environmentIntensity = th.env * (1 - pf * 0.72);
    this.sun.intensity = th.sunK * (1 - storm * 0.6) * (this.soft ? 1 : 1 - pf);
    this.roadMat.uniforms.uFog.value.copy(this.fogNow);
    this.insideNow = f;
  }

  movers(dt, cam, force) {
    super.movers(dt, cam, force);
    const time = uniforms.uTime.value;
    if (this.movable.length) {
      if (!this.rotor) { const f = fold(this.lib('rotor')); this.rotor = new THREE.InstancedMesh(f.geo, f.keys.map((k) => this.mats[k]), 24); this.rotor.frustumCulled = false; this.rotor.castShadow = true; this.scene.add(this.rotor); }
      let k = 0;
      const m = new THREE.Matrix4();
      for (const r of this.movable) if (k < 24 && (r.x - cam.position.x) ** 2 + (r.z - cam.position.z) ** 2 < 1.7e6) this.rotor.setMatrixAt(k++, m.makeRotationZ(time * r.s).premultiply(r.m));
      this.rotor.count = k; this.rotor.instanceMatrix.needsUpdate = true;
    }
    if (this.flock) {
      const m = new THREE.Matrix4();
      this.flock.forEach((b, k) => { const a = b.p + time * b.s; this.birdMesh.setMatrixAt(k, m.makeRotationY(-a + Math.PI).setPosition(b.c.x + Math.cos(a) * b.r, b.c.y + Math.sin(time * 0.7 + b.q) * 0.8, b.c.z + Math.sin(a) * b.r)); });
      this.birdMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
