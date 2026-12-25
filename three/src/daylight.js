// Materials of the four daytime tracks. Everything solid wears tiles from one texture array
// (land_col / land_nrm, made by tools/gen_wilds.py), laid on from three sides, over the baked
// vertex colours; the ground and the road are one material that blends the tiles by place.
import * as THREE from 'three';
import { HASH, uniforms } from './materials.js';

const TILES = 9, SIZE = 1024, MEAN = 0.25;       // the tiles' mean brightness
export const TILE_M = [5, 6, 6.5, 6, 4.2, 6, 3.4, 5.5, 7.5];      // metres each covers on models

/** Cuts a tall picture of stacked tiles into a texture array. */
export function tileArray(img, srgb) {
  const cv = document.createElement('canvas'), d = new Uint8Array(SIZE * SIZE * 4 * TILES);
  cv.width = SIZE; cv.height = SIZE;
  const g = cv.getContext('2d', { willReadFrequently: true });
  for (let k = 0; k < TILES; k++) { g.drawImage(img, 0, -k * SIZE); d.set(g.getImageData(0, 0, SIZE, SIZE).data, k * SIZE * SIZE * 4); }
  const t = new THREE.DataArrayTexture(d, SIZE, SIZE, TILES);
  t.format = THREE.RGBAFormat;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

const f = (x) => Number(x).toFixed(4), v3 = (a) => `vec3(${a.map(f).join(',')})`;
const HEAD = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray tLand, tLandN;
const float TM[9] = float[9](${TILE_M.map((x) => x.toFixed(2)).join(',')});
`;

/** Haze that glows towards the sun; every daytime material ends with it. */
const haze = (th) => /* glsl */`
#ifdef USE_FOG
  { vec3 hz = mix(fogColor, ${v3(th.fogSun)}, pow(max(dot(normalize(vWp - cameraPosition), ${v3(th.sun)}), 0.), 5.) * uHaze * .8);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hz, 1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth)); }
#endif`;
export const hazeK = { value: 1 };       // 0 inside a sandstorm, where there is no sun to glow

function patch(m, th, land, key, edit) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tLand: { value: land.col }, tLandN: { value: land.nrm }, uTime: uniforms.uTime, uHaze: hazeK });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform float uTime;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wq = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          wq = instanceMatrix * wq;
        #endif
        vWp = (modelMatrix * wq).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; uniform float uTime, uHaze;\n${HEAD}`).replace('#include <fog_fragment>', haze(th));
    edit(s);
  };
  m.customProgramCacheKey = () => key + th.key;
  return m;
}

/** Models: vertex colours, `pbr` = roughness, metalness, glow, `uv.x` = land tile + 1 or 0. */
export function dayMaterial(land, th, opt = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, ...opt });
  return patch(m, th, land, 'day', (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 pbr; varying vec3 vPbr, vOp, vOn; flat varying float vTile; flat varying mat3 vM;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPbr = pbr; vTile = uv.x; vOn = normal; vM = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          vM = vM * mat3(instanceMatrix);
        #endif
        vOp = position * length(vM[0]);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPbr, vOp, vOn; flat varying float vTile; flat varying mat3 vM; vec3 gDn; float gRo;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        gDn = vec3(0.); gRo = 1.;
        if (vTile > .5 && vTile < 9.5) {
          float l = floor(vTile - .5), k = 1. / TM[int(l)];
          vec3 w = pow(abs(normalize(vOn)), vec3(5.)); w /= w.x + w.y + w.z;
          vec3 p = vOp * k; vec3 c = vec3(0.), q;
          if (w.x > .02) { vec2 u = vec2(p.z, -p.y); c += w.x * texture(tLand, vec3(u, l)).rgb; q = texture(tLandN, vec3(u, l)).rgb; q.xy = q.xy * 2. - 1.; gDn += w.x * vec3(0., q.y, q.x); gRo = q.z; }
          if (w.y > .02) { vec2 u = p.xz; c += w.y * texture(tLand, vec3(u, l)).rgb; q = texture(tLandN, vec3(u, l)).rgb; q.xy = q.xy * 2. - 1.; gDn += w.y * vec3(q.x, 0., -q.y); gRo = q.z; }
          if (w.z > .02) { vec2 u = vec2(p.x, -p.y); c += w.z * texture(tLand, vec3(u, l)).rgb; q = texture(tLandN, vec3(u, l)).rgb; q.xy = q.xy * 2. - 1.; gDn += w.z * vec3(q.x, q.y, 0.); gRo = q.z; }
          vec3 big = texture(tLand, vec3((vOp.xz + vOp.y) * k * .17, 2.)).rgb;
          diffuseColor.rgb *= c / ${f(MEAN)} * mix(.72, 1.25, clamp(dot(big, vec3(1.33)), 0., 1.));
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vPbr.x * gRo, .04, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.y;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (vTile > .5) normal = normalize(normal + mat3(viewMatrix) * (vM * gDn) / max(length(vM[0]), 1e-3) * .85);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vPbr.z * .55;');
  });
}

/** Foliage cards: shaded as soft balls, lit through by the sun, moving in the wind. */
export function leafMaterial(tex, land, th) {
  const m = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, color: new THREE.Color(...th.leaf), roughness: 0.62, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.42, envMapIntensity: 0.9 });
  return patch(m, th, land, 'leaf', (s) => {
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec2 ph = vec2(0.);
        #ifdef USE_INSTANCING
          ph = instanceMatrix[3].xz;
        #endif
          float a = sin(uTime * 1.3 + ph.x * .13 + ph.y * .11) + .4 * sin(uTime * 3.1 + position.x * 1.7 + ph.x), h = min(max(position.y, 0.), 12.);
          transformed.x += a * h * .010 + sin(uTime * 4.2 + position.z * 2.3 + position.y * 3.) * .025 * min(h, 1.); transformed.z += a * h * .006; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <emissivemap_fragment>', `{ vec3 vd = normalize(vWp - cameraPosition); float t = pow(max(dot(vd, ${v3(th.sun)}), 0.), 3.);
          totalEmissiveRadiance += diffuseColor.rgb * ${v3(th.sunCol)} * (t * .95 + .10) * vec3(1.05, 1.1, .6); }`);
  });
}

/**
 * Ground and road in one. `aSt` is metres right of the centre line and along it (beyond 900: open
 * ground), `aGr` = metres from the road over 120, how wet, how far inside a tunnel.
 */
export function groundMaterial(land, th, track, light) {
  const L = th.land, R = th.road, hw = track.hw, cu = track.def.curb, elev = track.def.elevated;
  const lin = (c) => c.map((x) => x ** 2.2);
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const un = m.userData.un = {
    tLight: { value: light }, uLen: { value: track.length },
    uCar: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -999, 0, 0)) }, uFx: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    uGlow: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) }, uShadow: { value: 1 },
    uFog: { value: new THREE.Color() }, uFogD: { value: 0 }, uAmb: { value: new THREE.Color() }, uReflOn: { value: 0 }, tRefl: { value: null },
  };
  m.uniforms = un;       // same handle as the wet street's shader has
  return patch(m, th, land, 'ground' + track.index, (s) => {
    Object.assign(s.uniforms, un);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSt; attribute vec3 aGr, aRight; varying vec2 vSt; varying vec3 vGr, vRt, vWn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSt = aSt; vGr = aGr; vRt = aRight; vWn = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vSt; varying vec3 vGr, vRt, vWn; uniform sampler2D tLight; uniform float uLen, uShadow; uniform vec4 uCar[8], uFx[8]; uniform vec3 uGlow[8];
      vec3 gN; float gRough, gCar; vec3 gLamp, gEmi;
      ${HASH}
      float line(float x, float c, float w) { float a = fwidth(x) * .7 + .004; return 1. - smoothstep(w - a, w + a, abs(x - c)); }
      // one tile, sampled at two sizes so its repeat does not show
      vec3 tl(float l, vec2 u, float far, out vec3 n) {
        n = texture(tLandN, vec3(u, l)).rgb; n.xy = (n.xy * 2. - 1.) * (1. - far * .7);
        vec3 a = texture(tLand, vec3(u, l)).rgb, b = texture(tLand, vec3(u.yx * .213 + .37, l)).rgb;
        return mix(a, b, .35 + .4 * far) / ${f(MEAN)};
      }`)
      .replace('#include <map_fragment>', `
        float dist = length(cameraPosition - vWp), far = smoothstep(20., 140., dist);
        vec2 P = vWp.xz; float lat = vSt.x, al = abs(lat), s = vSt.y;
        vec3 n1, n2, col; float big = fbm(P * .021), mid = fbm(P * .13 + 7.);
        // open ground
        float off = vGr.x * 120.;
        float wb = smoothstep(.42, .60, big * .75 + mid * .35);
        ${L.river ? 'wb = max(smoothstep(.62, .75, big * .8 + mid * .3) * .75, smoothstep(.12, .55, vGr.y + (mid - .5) * .35));' : ''}
        float steep = smoothstep(.045, .16, 1. - normalize(vWn).y + (mid - .5) * .07);
        vec3 ca = tl(${f(L.a)}, P / ${f(L.sa)}, far, n1) * ${v3(L.ta)}, cb = tl(${f(L.b)}, P.yx / ${f(L.sb)}, far, n2) * ${v3(L.tb)}; n2.xy = n2.yx * vec2(-1., -1.);
        col = mix(ca, cb, wb); gN = mix(n1, n2, wb);
        ${L.fields ? `{ // tilled strips between the hedges
          vec2 r = mat2(.94, -.34, .34, .94) * P, c = r / vec2(74., 46.), id = floor(c), q = fract(c); float k = h21(id + 3.), w = smoothstep(34., 60., off) * step(.25, k) * (1. - steep);
          vec3 t = k < .42 ? vec3(.46, .40, .10) : k < .58 ? vec3(.60, .42, .13) : k < .72 ? vec3(.30, .20, .30) : k < .86 ? vec3(.18, .30, .07) : vec3(.34, .22, .12);
          float row = .5 + .5 * sin((k > .6 ? r.x : r.y) * 3.6); float hedge = smoothstep(.030, .012, min(min(q.x, 1. - q.x) * 1.6, min(q.y, 1. - q.y)));
          col = mix(col, t * (.55 + .6 * mix(row, .5, smoothstep(60., 260., dist))) * (.7 + .6 * mid), w * .85); col = mix(col, vec3(.05, .09, .02), hedge * w); }` : ''}
        ${L.river ? 'col = mix(col, vec3(.16, .12, .07) * (.6 + mid), smoothstep(.72, .95, vGr.y));' : ''}
        vec3 n3, cc = tl(${f(L.c)}, P / ${f(L.sc)}, far, n3) * ${v3(L.tc)};
        col = mix(col, cc, steep); gN = mix(gN, n3, steep);
        col *= .72 + .62 * big;
        gRough = gN.z; gEmi = vec3(0.); gLamp = vec3(0.); gCar = 1.;
        vec3 nw = vec3(gN.x, 0., -gN.y);
        if (al < 200.) {
          float W = fwidth(lat);
          vec3 rn, rc = tl(${f(R.tile)}, vec2(lat, s) / ${f(R.size)}, far, rn); rc *= ${v3(R.tint)};
          float road = 1. - smoothstep(${f(hw)} - W, ${f(hw)} + W, al), curb = (1. - smoothstep(${f(hw + 1.3)} - W, ${f(hw + 1.3)} + W, al)) * (1. - road);
          float wear = vn(vec2(lat * 1.3, s * .23)) * .55 + mid * .65;
          // polished and darkened along the racing line
          rc *= 1. - .20 * exp(-pow((al - 2.6) / 1.3, 2.)) - .10 * wear;
          float paint = (line(al, ${f(hw - 0.55)}, .10) + line(lat, 0., .075) * step(.45, fract(s / 9.))) * smoothstep(.95, .45, wear);
          rc = mix(rc, ${v3(R.line)}, clamp(paint, 0., 1.) * .85);
          ${R.ley ? `{ float l = line(al, ${f(hw - 0.2)}, .05) + .55 * line(abs(lat + sin(s * .11) * 1.6), .9 + .5 * sin(s * .31), .035); gEmi += ${v3(th.glow)} * l * (.8 + .6 * sin(s * .4 - uTime * 6.)) * 1.3; }` : ''}
          float kk = step(.5, fract(s / 6.));
          vec3 cb2 = mix(${v3(lin(cu[0]))}, ${v3(lin(cu[1]))}, kk) * (.62 + .55 * tl(2., vec2(lat, s) / 3., far, n1).g);
          // soil and sand blown over the edges, in the joints and in long tongues
          float dirt = smoothstep(${f(hw - 3.4)}, ${f(hw + 1.6)}, al + (mid - .5) * 9.) * ${f(R.dirt)};
          dirt = max(dirt, smoothstep(.62, .80, vn(vec2(lat * .16 + big * 3., s * .045)) * .7 + mid * .45) * ${f(R.dirt * 0.8)});
          vec3 gc = tl(${f(R.grimeTile)}, P / 5., far, n1) * ${v3(R.grime)};
          vec3 rr = mix(rc, cb2, curb); rn.xy *= mix(1., .3, curb);
          float cover = clamp(dirt * (.55 + .9 * (1. - rn.z)), 0., 1.) * mix(1., .55, curb);
          rr = mix(rr, gc, cover); rn = mix(rn, n1, cover);
          float on = max(road, curb);
          ${elev ? 'on = 1.;' : ''}
          vec3 r3 = normalize(vRt), t3 = cross(vec3(0., 1., 0.), r3);
          // the shoulder: gravel and trodden earth
          float sh = (1. - smoothstep(${f(hw + 1.6)}, ${f(hw + 5.2)}, al + (mid - .5) * 4.)) * (1. - on);
          col = mix(col, tl(2., P / 3.1, far, n2) * mix(gc, ${v3(L.tc)}, .55) * .85, sh * .85); nw = mix(nw, vec3(n2.x, 0., -n2.y), sh);
          col = mix(col, rr, on); nw = mix(nw, r3 * rn.x - t3 * rn.y, on); gRough = mix(gRough, rn.z, on);
          gLamp = texture2D(tLight, vec2(lat / 52. + .5, s / uLen)).rgb;
          for (int i = 0; i < 8; i++) {
            vec3 d = vWp - uCar[i].xyz; if (dot(d, d) > 2500.) continue;
            float cs = cos(uCar[i].w), sn = sin(uCar[i].w); vec2 p = vec2(d.x * cs - d.z * sn, -(d.x * sn + d.z * cs));
            vec2 b = abs(p) - vec2(.72, 1.85); float sd = length(max(b, 0.)) + min(max(b.x, b.y), 0.), lift = uFx[i].z;
            gCar *= mix(1., smoothstep(-.45, .55 + lift, sd), .82 / (1. + lift * 1.5));
            gEmi += col * uGlow[i] * exp(-max(sd, 0.) * 2.6) * (.10 + uFx[i].y * 1.1);
            float ff = p.y - 2.3;
            if (ff > 0. && vGr.z > .02) { float w = .55 + ff * .19; gLamp += vGr.z * vec3(1., .93, .8) * (exp(-pow((p.x - .62) / w, 2.)) + exp(-pow((p.x + .62) / w, 2.))) * uFx[i].w * smoothstep(.3, 6., ff) * 3.4 / (1. + ff * ff * .006); }
            else if (p.y < -2.2) { float g = -2.2 - p.y; gEmi += col * uGlow[i] * uFx[i].y * 2.4 * exp(-g * .32) * exp(-p.x * p.x * .35); }
          }
        }
        diffuseColor.rgb = max(col, 0.);
        gN = nw;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gRough, .3, 1.);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix) * gN * (1. - far * .5));')
      .replace('#include <opaque_fragment>', `
        outgoingLight = outgoingLight * mix(1., gCar, .8) * (1. - vGr.z) + gEmi;
        outgoingLight += diffuseColor.rgb * gLamp * gCar * mix(.25, 1.15, vGr.z) * (.75 + .5 * (gN.x + gN.z));
        #include <opaque_fragment>`);
  });
}

/** Tunnel walls, ribs and columns: lit only by their own lamps and the light at the mouths (`aLit`). */
export function caveMaterial(land, th) {
  return new THREE.ShaderMaterial({
    fog: true, side: THREE.DoubleSide,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), tLand: { value: land.col }, tLandN: { value: land.nrm }, uHaze: hazeK },
    vertexShader: `attribute vec3 color, aLit, pbr; attribute vec2 aTile; varying vec3 vC, vL, vWp, vN, vP; varying vec2 vT; varying float vFogDepth;
      void main() { vC = color; vL = aLit; vWp = position; vN = normal; vT = aTile; vP = pbr; vec4 v = viewMatrix * vec4(position, 1.); vFogDepth = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `varying vec3 vC, vL, vWp, vN, vP; varying vec2 vT; varying float vFogDepth; uniform vec3 fogColor; uniform float fogDensity, uHaze;
      ${HEAD}
      void main() {
        vec3 c = vC, L = vL;
        if (vT.x > -.5) {
          vec3 w = pow(abs(normalize(vN)), vec3(4.)); w /= w.x + w.y + w.z; vec3 p = vWp / vT.y; vec3 a = vec3(0.), n = vec3(0.);
          vec2 u[3] = vec2[3](vec2(p.z, -p.y), p.xz, vec2(p.x, -p.y));
          for (int i = 0; i < 3; i++) { a += w[i] * texture(tLand, vec3(u[i], vT.x)).rgb; n += w[i] * texture(tLandN, vec3(u[i], vT.x)).rgb; }
          c *= a / ${f(MEAN)}; n.xy = n.xy * 2. - 1.;
          vec3 V = normalize(cameraPosition - vWp);
          L *= clamp(1. + n.y * 1.1 + n.x * .7 * sign(dot(cross(vN, vec3(0., 1., 0.)), V) + .001), .15, 2.4);
          L += vL * pow(1. - abs(dot(V, normalize(vN))), 4.) * .5 * (1. - n.z);
        } else L *= mix(1., 1.7, vP.y);
        vec3 col = c * L + c * vP.z;
        gl_FragColor = vec4(col, 1.);
        ${haze(th).replace('#ifdef USE_FOG', '').replace('#endif', '')}
      }`,
  });
}

/** The river: small waves, the sky and the sun in them, clearer and greener at the banks. */
export function waterMaterial(sky, th) {
  return new THREE.ShaderMaterial({
    fog: true, transparent: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), tSky: { value: sky.tex }, uTime: uniforms.uTime, uHaze: hazeK },
    vertexShader: `attribute float aE; varying vec3 vWp; varying float vE, vFogDepth; void main() { vWp = (modelMatrix * vec4(position, 1.)).xyz; vE = aE; vec4 v = viewMatrix * vec4(vWp, 1.); vFogDepth = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `varying vec3 vWp; varying float vE, vFogDepth; uniform sampler2D tSky; uniform float uTime, uHaze, fogDensity; uniform vec3 fogColor; ${HASH}
      float wv(vec2 p) { return vn(p + uTime * vec2(.7, .2)) + .5 * vn(p * 2.3 - uTime * vec2(.9, .5)) + .25 * vn(p * 5.1 + uTime * vec2(.6, -1.4)); }
      void main() {
        vec2 p = vWp.xz * .55; float dist = length(cameraPosition - vWp), e = .06, k = .20 / (1. + dist * .012), h = wv(p);
        vec3 n = normalize(vec3((h - wv(p + vec2(e, 0.))) / e * k, 1., (h - wv(p + vec2(0., e))) / e * k)), V = normalize(cameraPosition - vWp), r = reflect(-V, n);
        r.y = abs(r.y); float fr = .03 + .97 * pow(1. - max(dot(n, V), 0.), 5.);
        vec3 sky = min(textureLod(tSky, vec2(atan(r.z, r.x) / 6.2831853 + .5, asin(clamp(r.y, -1., 1.)) / 3.14159265 + .5), 2.).rgb, vec3(2.));
        vec3 deep = mix(vec3(.10, .17, .10), vec3(.012, .085, .095), smoothstep(0., .35, vE));
        float gl = pow(max(dot(r, ${v3(th.sun)}), 0.), 420.) * 24. + pow(max(dot(r, ${v3(th.sun)}), 0.), 60.) * .5;
        float foam = smoothstep(.10, .0, vE + (h - .8) * .05) * .5;
        gl_FragColor = vec4(mix(deep, sky, fr) + ${v3(th.sunCol)} * gl + foam * .5, mix(.72, .97, smoothstep(0., .25, vE)));
        ${haze(th).replace('#ifdef USE_FOG', '').replace('#endif', '')}
      }`,
  });
}
