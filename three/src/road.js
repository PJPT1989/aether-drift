// The street: one strip from pavement to pavement, wet basalt setts with copper inlay. Lamp light is
// worked out once into a small map along the lap; headlights, tail lights, underglow and the soft
// shadow of every car are added in the shader, and puddles mirror the scene.
import * as THREE from 'three';
import { CURB } from './track.js';
import { HASH, uniforms } from './materials.js';

export const SPREAD = 26;     // metres either side of the centre line covered by the light map
const COLS = 40;

/** lamps: [{x, y, z, i, c: [r, g, b], k}] -> half-float texture, across x along the lap. */
export function bakeLight(track, lamps) {
  const n = track.n, H = Math.min(n, 4096), d = new Uint16Array(COLS * H * 4), acc = new Float32Array(COLS * H * 3), o = {};
  const rows = 26 * H / n;
  for (const l of lamps) {
    const r0 = l.i * H / n;
    for (let r = Math.floor(r0 - rows); r <= r0 + rows; r++) {
      const row = (r + H) % H, i = Math.floor(row * n / H);
      for (let c = 0; c < COLS; c++) {
        track.at(i, ((c + 0.5) / COLS * 2 - 1) * SPREAD, 0, o);
        const dx = o.x - l.x, dy = l.y - o.y, dz = o.z - l.z, q = dx * dx + dy * dy + dz * dz;
        const e = l.k * Math.max(dy, 0.4) / Math.sqrt(q) / (q + 4);
        const a = (row * COLS + c) * 3;
        acc[a] += l.c[0] * e; acc[a + 1] += l.c[1] * e; acc[a + 2] += l.c[2] * e;
      }
    }
  }
  for (let i = 0; i < COLS * H; i++) {
    for (let c = 0; c < 3; c++) d[i * 4 + c] = THREE.DataUtils.toHalfFloat(Math.min(acc[i * 3 + c], 60));
    d[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
  }
  const t = new THREE.DataTexture(d, COLS, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

export function roadMaterial(tex, light, track, th) {
  const HW = track.hw, LIMIT = track.limit, length = track.length, v3 = (c) => `vec3(${c.map((x) => x.toFixed(4)).join(',')})`;
  return new THREE.ShaderMaterial({
    uniforms: {
      tCol: { value: tex.col }, tNrm: { value: tex.nrm }, tOrm: { value: tex.orm }, tLight: { value: light }, tRefl: { value: null },
      uRefl: { value: new THREE.Matrix4() }, uReflOn: { value: 1 }, uLen: { value: length }, uFog: { value: new THREE.Color(...th.fog) }, uFogD: { value: th.fogD },
      uCar: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -999, 0, 0)) },
      uFx: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },       // brake, boost, lift, headlights
      uGlow: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
      uAmb: { value: new THREE.Color(...th.amb) }, uTime: uniforms.uTime,
    },
    vertexShader: /* glsl */`
      attribute vec2 aSt; attribute vec3 aRight;
      varying vec2 vSt; varying vec3 vW, vN, vR;
      void main() { vSt = aSt; vW = position; vN = normal; vR = aRight; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */`
      varying vec2 vSt; varying vec3 vW, vN, vR;
      uniform sampler2D tCol, tNrm, tOrm, tLight, tRefl; uniform mat4 uRefl; uniform float uLen, uFogD, uTime, uReflOn; uniform vec3 uFog, uAmb;
      uniform vec4 uCar[8], uFx[8]; uniform vec3 uGlow[8];
      ${HASH}
      float line(float x, float c, float w) { float a = fwidth(x) * .7 + .004; return 1. - smoothstep(w - a, w + a, abs(x - c)); }
      void main() {
        float lat = vSt.x, s = vSt.y, al = abs(lat);
        vec2 uv = vec2(lat, s) / 3.0;
        vec3 col = texture2D(tCol, uv).rgb, orm = texture2D(tOrm, uv).rgb, tn = texture2D(tNrm, uv).rgb * 2. - 1.;
        float metal = 0., rough = orm.g, glow = 0.; vec3 emi = vec3(0.);
        float big = fbm(vW.xz * .055), mid = vn(vW.xz * .35);
        bool road = al < ${HW.toFixed(1)}, curb = al >= ${HW.toFixed(1)} && al < ${(HW + CURB).toFixed(1)};
        if (road) {
          col = mix(vec3(dot(col, vec3(.333))) + vec3(-.004, 0., .012), col, .5); col = mix(col, vec3(.075, .075, .088), .62) * .70 * (1. - .28 * exp(-pow((al - 2.6) / 1.1, 2.)));          // polished by the racing line
          float edge = line(al, ${(HW - 0.55).toFixed(2)}, .075) + line(al, ${(HW - 0.82).toFixed(2)}, .025);
          float dash = line(lat, 0., .06) * step(.42, fract(s / 9.));
          float sun = 0.;
          { vec2 q = vec2(lat, mod(s, 120.) - 60.); float r = length(q), a = atan(q.y, q.x);   // a brass sun let into the street
            sun = line(r, 2.6, .07) + line(r, 1.5, .05) + step(1.6, r) * step(r, 2.5) * smoothstep(.35, .6, cos(a * 12.)); }
          float inlay = clamp(edge + dash + sun, 0., 1.);
          col = mix(col, ${v3(th.line)}, inlay); metal = inlay; rough = mix(rough, .24, inlay); tn.xy *= 1. - inlay * .8;
          emi += ${v3(th.glow)} * line(al, ${(HW - 0.55).toFixed(2)}, .035) * .9;
        } else if (curb) {
          float k = step(.5, fract(s / 6.));
          col = mix(${v3(th.curb[0])}, ${v3(th.curb[1])}, k) * (.7 + .5 * col.r); tn.xy *= .25; rough = .34;
        } else if (al < ${(LIMIT + 0.4).toFixed(1)}) col *= .5;
        else { uv = vec2(lat, s) / 9.; col = texture2D(tCol, uv).rgb * vec3(.66, .58, .55); tn = texture2D(tNrm, uv).rgb * 2. - 1.; }
        float puddle = road || curb ? smoothstep(.34, .60, big * .8 + mid * .22 + (1. - orm.r) * .16) : smoothstep(.55, .75, big + mid * .15) * .6;
        rough = mix(rough * .75, .035, puddle * (1. - metal));
        col *= mix(1., .55, puddle);
        tn.xy *= mix(.62, .05, puddle);
        vec3 up = normalize(vN), R = normalize(vR), T = cross(up, R);
        vec3 N = normalize(R * tn.x - T * tn.y + up * max(tn.z, .3));
        vec3 toC = cameraPosition - vW; float dist = length(toC); vec3 V = toC / dist;
        N = normalize(mix(N, up, smoothstep(30., 160., dist) * .7));

        vec3 L = texture2D(tLight, vec2(lat / ${(SPREAD * 2).toFixed(1)} + .5, s / uLen)).rgb;
        float shade = 1.; vec3 carL = vec3(0.);
        for (int i = 0; i < 8; i++) {
          vec3 d = vW - uCar[i].xyz; if (dot(d, d) > 3600.) continue;
          float cs = cos(uCar[i].w), sn = sin(uCar[i].w);
          vec2 p = vec2(d.x * cs - d.z * sn, -(d.x * sn + d.z * cs));       // right, forward
          vec2 b = abs(p) - vec2(.72, 1.85); float sd = length(max(b, 0.)) + min(max(b.x, b.y), 0.);
          float lift = uFx[i].z;
          shade *= mix(1., smoothstep(-.35, .75 + lift, sd), .93 / (1. + lift * 1.5));
          carL += uGlow[i] * exp(-max(sd, 0.) * 2.6) * (.55 + uFx[i].y * 1.2);
          float f = p.y - 2.3;
          if (f > 0.) {
            float w = .55 + f * .19, a = exp(-pow((p.x - .62) / w, 2.)) + exp(-pow((p.x + .62) / w, 2.));
            carL += vec3(1., .93, .80) * a * uFx[i].w * smoothstep(.3, 6., f) * 3.6 / (1. + f * f * .006);
          } else if (p.y < -2.2) {
            float g = -2.2 - p.y;
            carL += vec3(1., .035, .015) * exp(-g * .55) * exp(-p.x * p.x * .5) * (.5 + uFx[i].x * 2.2);
            carL += uGlow[i] * uFx[i].y * 2.6 * exp(-g * .32) * exp(-p.x * p.x * .35);
          }
        }
        float nv = max(dot(N, V), .02), slope = .55 + .45 * clamp(dot(N, normalize(vec3(.2, 1., .1))), 0., 1.);
        vec3 diff = col * (1. - metal * .7) * (uAmb * shade + (L * mix(1., shade, .75) + carL) * slope);
        vec3 F0 = mix(vec3(.04), col, metal);
        vec3 F = F0 + (max(vec3(1. - rough), F0) - F0) * pow(1. - nv, 5.);
        vec3 refl;
        if (uReflOn > .5) {
          vec4 rp = uRefl * vec4(vW, 1.); vec2 ruv = rp.xy / rp.w + vec2(dot(N, R), dot(N, T)) * vec2(.10, .05) * smoothstep(2., 14., dist);
          float lod = rough * 6.5, st = .008 + rough * .075; vec3 acc = vec3(0.); float ws = 0.;
          for (int k = -2; k <= 3; k++) { float w = exp(-float(k * k) * .22); acc += min(textureLod(tRefl, ruv + vec2(0., float(k) * st), lod).rgb, vec3(9.)) * w; ws += w; }
          refl = acc / ws * smoothstep(-.01, .05, ruv.y) * smoothstep(1.02, .95, ruv.y);
        } else refl = uAmb * .5 + L * .05;
        // lamps also leave a broad sheen on wet stone
        vec3 c = diff + refl * F * mix(1.3, 2.3, puddle) * mix(1., shade, .55) + L * F * .22 * (1. - rough) + emi;
        float fg = 1. - exp(-pow(dist * uFogD, 2.));
        gl_FragColor = vec4(mix(c, uFog, fg), 1.);
      }`,
  });
}

/** The strip itself, in pieces of 300 m so the ones out of sight are skipped. */
export function roadMeshes(track, mat) {
  const HW = track.hw, LIMIT = track.limit;
  const prof = [[-SPREAD, 0.1], [-LIMIT - 0.42, 0.16], [-LIMIT - 0.4, 0.0], [-HW - CURB - 0.05, 0.0], [-HW - CURB, 0.05], [-HW - 0.9, 0.13], [-HW - 0.35, 0.12], [-HW, 0.0], [-HW / 2, 0.02], [0, 0.035]];
  const full = [...prof, ...prof.slice(0, -1).reverse().map(([a, b]) => [-a, b])];
  const out = [], n = track.n, K = full.length, o = {};
  for (let i0 = 0; i0 < n; i0 += 150) {
    const i1 = Math.min(i0 + 150, n), rows = i1 - i0 + 1;
    const p = new Float32Array(rows * K * 3), nn = new Float32Array(rows * K * 3), r = new Float32Array(rows * K * 3), st = new Float32Array(rows * K * 2), idx = [];
    for (let q = 0; q < rows; q++) {
      const i = (i0 + q) % n, t = i * 3;
      for (let j = 0; j < K; j++) {
        const a = (q * K + j), [lat, y] = full[j];
        track.at(i, lat, y, o);
        p.set([o.x, o.y, o.z], a * 3);
        const pa = full[Math.max(0, j - 1)], pb = full[Math.min(K - 1, j + 1)], dl = pb[0] - pa[0], dy = pb[1] - pa[1], l = Math.hypot(dl, dy);
        const nl = -dy / l * 0.8, nu = dl / l, sl = track.slopeAt(i), hx = track.R[i * 2 + 1], hz = -track.R[i * 2];
        const v = new THREE.Vector3(track.R[i * 2] * nl - hx * sl * nu, nu, track.R[i * 2 + 1] * nl - hz * sl * nu).normalize();
        nn.set([v.x, v.y, v.z], a * 3);
        r.set([track.R[i * 2], 0, track.R[i * 2 + 1]], a * 3);
        st.set([lat, (i0 + q) * track.length / n], a * 2);
      }
      if (q) for (let j = 0; j < K - 1; j++) { const a = (q - 1) * K + j, b = q * K + j; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
    g.setAttribute('aRight', new THREE.BufferAttribute(r, 3));
    g.setAttribute('aSt', new THREE.BufferAttribute(st, 2));
    g.setIndex(idx);
    out.push(new THREE.Mesh(g, mat));
  }
  return out;
}

/** Draws the mirrored scene for the wet street, using the road's own slope a little ahead of the car. */
export class Mirror {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping });
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.set(1);
    this.n = new THREE.Vector3(0, 1, 0);
  }

  size(w, h) { this.rt.setSize(Math.max(8, w | 0), Math.max(8, h | 0)); }

  render(renderer, scene, cam, point, normal, mat) {
    const n = this.n.lerp(normal, 0.25).normalize(), c = this.cam, V = THREE.Vector3;
    const eye = cam.getWorldPosition(new V()), dir = cam.getWorldDirection(new V());
    const side = eye.clone().sub(point).dot(n);
    if (side < 0.05) return;
    c.position.copy(eye).addScaledVector(n, -2 * side);
    c.up.set(0, 1, 0).applyQuaternion(cam.quaternion).reflect(n);
    c.lookAt(c.position.clone().add(dir.reflect(n)));
    c.projectionMatrix.copy(cam.projectionMatrix);
    c.updateMatrixWorld();
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    mat.uniforms.uRefl.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // near plane on the road, so nothing below it shows
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, point.clone().addScaledVector(n, -0.15)).applyMatrix4(c.matrixWorldInverse);
    const cp = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), e = c.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    cp.multiplyScalar(2 / cp.dot(q));
    e[2] = cp.x; e[6] = cp.y; e[10] = cp.z + 1; e[14] = cp.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, c);
    renderer.setRenderTarget(null);
    mat.uniforms.tRefl.value = this.rt.texture;
  }
}
