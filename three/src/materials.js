// Shared materials and the shader pieces added to three's own: one vertex-coloured PBR material
// for almost every model, and the walls with lit rooms behind their windows.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const uniforms = { uTime: { value: 0 } };

export const HASH = /* glsl */`
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a*vn(p); p = p*2.03 + 17.7; a *= .5; } return s; }
`;

/** Street light that reaches the foot of every building, strongest near the ground. */
const STREET = /* glsl */`
totalEmissiveRadiance += diffuseColor.rgb * uStreet * (exp(-max(vLocalY, 0.) * .15) * vec3(1., .56, .27) * .24 + vec3(.032, .045, .095));
`;

/** Vertex colours hold the surface colour, attribute `pbr` its roughness, metalness and glow. */
export function propMaterial({ street = 0, flap = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uStreet = { value: street };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 pbr; varying vec3 vPbr; varying float vLocalY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = pbr; vLocalY = position.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPbr; varying float vLocalY; uniform float uStreet;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPbr.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.y;')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * vPbr.z; if (vPbr.z < .01) { ${STREET} }`);
  };
  m.customProgramCacheKey = () => 'prop' + flap;
  return m;
}

/** Walls: a baked tile, with a room traced behind each pane of glass (interior mapping). */
export function facadeMaterial(tex, cells, isShop) {
  const m = new THREE.MeshStandardMaterial({ map: tex.col, normalMap: tex.nrm, roughnessMap: tex.orm, metalnessMap: tex.orm, roughness: 1, metalness: 1 });
  m.normalScale.set(1.2, 1.2);
  m.vertexColors = true;
  m.onBeforeCompile = (s) => {
    s.uniforms.uStreet = { value: 1 };
    s.uniforms.uCells = { value: new THREE.Vector2(...cells) };
    s.uniforms.uShop = { value: isShop ? 1 : 0 };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLocalY; flat varying vec2 vSeed; flat varying vec3 vWn; varying vec3 vWp;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vLocalY = position.y;
        vec4 wpp = vec4(position, 1.); vec3 wnn = normal;
        #ifdef USE_INSTANCING
          wpp = instanceMatrix * wpp; wnn = mat3(instanceMatrix) * wnn; vSeed = floor(instanceMatrix[3].xz);
        #endif
        vWp = (modelMatrix * wpp).xyz; vWn = mat3(modelMatrix) * wnn;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vLocalY; flat varying vec2 vSeed; flat varying vec3 vWn; varying vec3 vWp;
      uniform float uStreet, uShop; uniform vec2 uCells;
      ${HASH}
      vec3 room(vec2 uv, vec3 wn) {
        vec2 c = uv * uCells, id = floor(c), f = fract(c);
        float k = h21(id * 1.7 + fract(vSeed * .0137) * 91. + floor(wn.xz * 3.1) * 7.3);
        float k2 = fract(k * 57.31), k3 = fract(k * 191.7);
        float lit = uShop > .5 ? step(.12, k) : step(.52, k);
        if (lit < .5) return vec3(.0);
        vec3 T = normalize(cross(vec3(0,1,0), wn)), V = normalize(vWp - cameraPosition);
        vec3 rd = vec3(dot(V, T), V.y, max(-dot(V, wn), .02)), size = vec3(3., 3.5, uShop > .5 ? 5. : 3.4), ro = vec3(f * size.xy, 0.);
        vec3 t3 = (step(0., rd) * size - ro) / (rd + vec3(1e-5));
        float t = min(t3.x, min(t3.y, t3.z));
        vec3 p = ro + rd * t;
        vec3 tint = k2 < .62 ? vec3(1., .60, .26) : k2 < .84 ? vec3(1., .74, .42) : k2 < .94 ? vec3(.28, .85, 1.) : vec3(1., .32, .2);
        vec3 lampP = vec3(1.5, 3., size.z * .55);
        float fall = 2.2 / (1. + dot(p - lampP, p - lampP) * .55);
        vec3 col = tint * fall;
        if (t == t3.z) {      // the back wall: shelves, pictures and a doorway
          float sh = step(.5, h21(floor(p.xy * vec2(2.2, 1.7)) + k * 40.));
          col *= mix(.45, 1.1, sh) * (p.y < .9 ? .5 : 1.);
        } else if (t == t3.y) col *= rd.y > 0. ? 1.5 : .35;
        else col *= .75;
        col += tint * 3. * smoothstep(.35, .0, length(cross(rd, lampP - ro)) / length(rd));   // the lamp itself
        if (uShop < .5 && k3 < .42) col = mix(col * .25, tint * (.35 + .5 * f.y), smoothstep(.16, .3, abs(f.x - .5) + k3 * .3));   // curtains
        return col * (uShop > .5 ? 1.5 : .55 + k3 * .7);
      }`)
      .replace('#include <emissivemap_fragment>', `float win = smoothstep(.45, .8, texture2D(roughnessMap, vRoughnessMapUv).r);
        ${STREET}
        totalEmissiveRadiance += win * room(vMapUv, normalize(vWn)) * .8;`);
  };
  m.customProgramCacheKey = () => 'facade';
  return m;
}

const SIMPLE = { facade_a: 1, facade_b: 1, shop: 1, paint: 1, leaf: 1 };

/**
 * Turns the primitives of a Blender model into one geometry with few draw calls: walls and paint
 * keep their own material, everything else is folded into the shared one through vertex colours.
 * `tint` overrides colours by material name (a team's trim and glow). `node` may be a list, such
 * as a tree and its foliage. A material called "<name>_d<k>" marks its vertices, in `uv`, for
 * land tile k (see wilds-materials.js).
 */
export function fold(node, tint = {}) {
  const parts = {}, nodes = [node].flat();
  for (const nd of nodes) nd.updateWorldMatrix(true, true);
  for (const nd of nodes) nd.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material, name = m.name.replace(/\.\d+$/, '');
    const key = SIMPLE[name] ? name : 'misc';
    const src = o.geometry, n = src.attributes.position.count, g = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), pbr = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
    const glow = m.emissiveIntensity > 0 && (m.emissive.r + m.emissive.g + m.emissive.b) > 0;
    const c = tint[name] ? new THREE.Color(...tint[name]) : (glow ? m.emissive : m.color);
    const ao = src.attributes.color, tile = /_d(\d)$/.exec(name);
    let leaf = null;
    if (key === 'leaf') { src.computeBoundingSphere(); leaf = src.boundingSphere.clone().applyMatrix4(o.matrixWorld); }
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(src.attributes.position, i).applyMatrix4(o.matrixWorld).toArray(pos, i * 3);
      v.fromBufferAttribute(src.attributes.normal, i).applyMatrix3(nm).normalize().toArray(nor, i * 3);
      const a = glow ? 1 : (ao ? Math.min(1, 0.12 + ao.getX(i) * 0.95) : 1);
      if (key === 'misc') { col[i * 3] = c.r * a; col[i * 3 + 1] = c.g * a; col[i * 3 + 2] = c.b * a; } else col.fill(a, i * 3, i * 3 + 3);
      pbr[i * 3] = m.roughness; pbr[i * 3 + 1] = m.metalness; pbr[i * 3 + 2] = glow ? m.emissiveIntensity * 0.45 : 0;
      if (leaf) {      // foliage is shaded as one soft ball, darker towards the middle
        v.fromArray(pos, i * 3).sub(leaf.center);
        v.y += leaf.radius * 0.35;
        const d = Math.min(1, v.length() / leaf.radius);
        col.fill(0.45 + 0.6 * d * d, i * 3, i * 3 + 3);
        v.normalize().toArray(nor, i * 3);
      }
      if (tile) { uv[i * 2] = Number(tile[1]) + 1; uv[i * 2 + 1] = 0; } else if (src.attributes.uv) { uv[i * 2] = src.attributes.uv.getX(i); uv[i * 2 + 1] = 1 - src.attributes.uv.getY(i); }   // glTF counts v downwards
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('pbr', new THREE.BufferAttribute(pbr, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(src.index ? Array.from(src.index.array) : [...Array(n).keys()]);
    (parts[key] ||= []).push(g);
  });
  const keys = Object.keys(parts);
  const geo = mergeGeometries(keys.map((k) => mergeGeometries(parts[k])), true);
  return { geo, keys };
}

/** Collects swept and boxed geometry with vertex colours for the prop material. */
export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.i = []; }

  vert(p, n, c, m) {
    this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.c.push(...c); this.m.push(...m);
    return this.p.length / 3 - 1;
  }

  /** Sweeps an open or closed profile [[lat, up], ...] along track samples. Normals to the left of the profile's direction. */
  sweep(track, idx, prof, c, m, { closed = false, colour = null, flip = false } = {}) {
    const k = prof.length, rows = [];
    const nrm = prof.map((_, j) => {
      const a = prof[closed ? (j - 1 + k) % k : Math.max(0, j - 1)], b = prof[closed ? (j + 1) % k : Math.min(k - 1, j + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, s = flip ? -1 : 1;
      return [-(b[1] - a[1]) / l * s, (b[0] - a[0]) / l * s];
    });
    for (const i of idx) {
      const q = ((i % track.n) + track.n) % track.n, rx = track.R[q * 2], rz = track.R[q * 2 + 1];
      rows.push(prof.map((p, j) => this.vert(track.at(q, p[0], p[1]), { x: rx * nrm[j][0], y: nrm[j][1], z: rz * nrm[j][0] }, colour ? colour(q, p, j) : c, m)));
    }
    for (let r = 0; r + 1 < rows.length; r++) {
      for (let j = 0; j < (closed ? k : k - 1); j++) {
        const a = rows[r][j], b = rows[r][(j + 1) % k], d = rows[r + 1][j], e = rows[r + 1][(j + 1) % k];
        if (flip) this.i.push(a, d, b, b, d, e); else this.i.push(a, b, d, b, e, d);
      }
    }
  }

  /** A box at a track sample, sized [across, up, along]. */
  box(track, i, lat, up, size, c, m) {
    const q = ((i % track.n) + track.n) % track.n, o = track.at(q, lat, up);
    const R = [track.R[q * 2], 0, track.R[q * 2 + 1]], T = [R[2], 0, -R[0]], U = [0, 1, 0], ax = [R, U, T];
    for (let a = 0; a < 3; a++) {
      for (const s of [-1, 1]) {
        const b = (a + 1) % 3, d = (a + 2) % 3, id = [];
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const f = (w) => o['xyz'[w]] + ax[a][w] * s * size[a] / 2 + ax[b][w] * u * size[b] / 2 + ax[d][w] * v * size[d] / 2;
          id.push(this.vert({ x: f(0), y: f(1), z: f(2) }, { x: ax[a][0] * s, y: ax[a][1] * s, z: ax[a][2] * s }, c, m));
        }
        // R x U = -T here, so the winding is mirrored
        if (s < 0) this.i.push(id[0], id[1], id[2], id[0], id[2], id[3]); else this.i.push(id[0], id[2], id[1], id[0], id[3], id[2]);
      }
    }
  }

  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('pbr', new THREE.Float32BufferAttribute(this.m, 3));
    g.setIndex(this.i);
    return new THREE.Mesh(g, mat);
  }
}
