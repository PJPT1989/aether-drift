// The night sky, painted once into a texture while loading: dusk along the horizon, lit clouds, a
// far skyline with windows, a moon and ribbons of aether. The stars are drawn sharp every frame.
import * as THREE from 'three';
import { HASH, uniforms } from './materials.js';

export const MOON = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();

const PAINT = /* glsl */`
varying vec2 vUv; uniform vec3 uMoon; ${HASH}
vec3 sky(vec3 d) {
  float h = d.y, az = atan(d.z, d.x);
  float west = .5 + .5 * dot(normalize(d.xz + 1e-5), normalize(vec2(1., .35)));     // where the sun went down
  vec3 zen = vec3(.006, .010, .040), mid = vec3(.022, .024, .085);
  vec3 hor = mix(vec3(.050, .040, .115), vec3(.62, .20, .11), pow(west, 2.2));
  float u = clamp(h, 0., 1.);
  vec3 c = mix(mix(hor, mid, smoothstep(0., .26, u)), zen, smoothstep(.12, .75, u));
  c += vec3(.30, .06, .10) * pow(west, 3.) * exp(-u * 9.) * .8;
  // aether ribbons
  if (h > 0.) {
    vec2 p = d.xz / (h + .22);
    for (int i = 0; i < 3; i++) {
      float fi = float(i), w = fbm(p * .55 + fi * 9.) * 2.6;
      float l = p.x * (.5 + fi * .16) + p.y * (.75 - fi * .3) + w + fi * 1.4;
      float band = abs(fract(l * .42) - .5) * 2.;
      float r = pow(smoothstep(.55, 1., band), 2.) * (.35 + .65 * fbm(p * vec2(7., 2.) + fi));
      c += mix(vec3(.03, .42, .62), vec3(.18, .14, .75), fi * .45) * r * smoothstep(.10, .34, h) * smoothstep(1., .45, h) * .42;
    }
  }
  // the moon and its halo
  float ma = dot(d, uMoon);
  c += vec3(.42, .50, .75) * (pow(max(ma, 0.), 350.) * .35 + pow(max(ma, 0.), 24.) * .05);
  // clouds, lit from below by the city and at the edges by the moon
  if (h > -.02) {
    vec2 q = d.xz / (h + .16) * .9;
    float n = fbm(q + fbm(q * 1.7) * .9), m = smoothstep(.46, .80, n) * smoothstep(-.02, .10, h);
    float edge = smoothstep(.46, .56, n) * (1. - smoothstep(.56, .74, n));
    vec3 lit = mix(vec3(.030, .026, .060), vec3(.42, .15, .10), exp(-u * 5.) * (.25 + .75 * west));
    lit += vec3(.20, .25, .40) * edge * (.25 + .9 * pow(max(ma, 0.), 6.));
    c = mix(c, lit, m * .85);
  }
  vec3 side = normalize(cross(uMoon, vec3(0, 1, 0))), up = cross(side, uMoon);
  vec2 mv = vec2(dot(d, side), dot(d, up)) / .030;
  float disc = smoothstep(1., .94, length(mv)) * step(0., ma);
  float sea = fbm(mv * 1.6 + 4.);
  c = mix(c, vec3(1.7, 1.75, 1.95) * (.55 + .65 * smoothstep(.3, .65, sea)) * sqrt(max(.0, 1. - dot(mv, mv) * .55)), disc);
  // three rows of rooftops fading into the haze
  for (int i = 0; i < 3; i++) {
    float fi = float(i), n = 150. + fi * -36.;
    float a = (az / 6.28318 + .5) * n + fi * 3.7, id = floor(a), f = fract(a);
    float k = h21(vec2(id, fi)), hh = (.030 + .055 * k * k + .030 * step(.86, k)) * (1.15 - fi * .22);
    float roof = k > .55 ? hh * (1. - .35 * pow(abs(f - .5) * 2., 3.)) : hh;
    if (k > .78) roof += .030 * smoothstep(.09, .0, abs(f - .5));
    float gap = step(.05, f) * step(f, .97);
    if (h < roof * gap + .006 && h > -.2) {
      vec3 b = mix(hor * .55, vec3(.016, .015, .034), .35 + fi * .28);
      vec2 w = vec2(f * (7. + 5. * k), h * 260.);
      float on = step(.62, h21(floor(w) + id * 3.1)) * step(.25, fract(w.x)) * step(.3, fract(w.y)) * step(h, roof - .006);
      vec3 wc = h21(floor(w) + 5.) > .85 ? vec3(.2, .8, 1.) : vec3(1., .58, .24);
      c = b + wc * on * (.20 + fi * .22);
    }
  }
  if (h < 0.) c = mix(c, vec3(.030, .026, .066), smoothstep(0., -.05, h));
  return c;
}
void main() {
  float th = (vUv.x - .5) * 6.2831853, ph = (vUv.y - .5) * 3.14159265;
  gl_FragColor = vec4(sky(vec3(cos(ph) * cos(th), sin(ph), cos(ph) * sin(th))), 1.);
}`;

export function makeSky(renderer) {
  const rt = new THREE.WebGLRenderTarget(4096, 2048, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: PAINT, uniforms: { uMoon: { value: MOON } }, depthTest: false }));
  quad.frustumCulled = false;
  const s = new THREE.Scene();
  s.add(quad);
  renderer.setRenderTarget(rt);
  renderer.render(s, new THREE.Camera());
  renderer.setRenderTarget(null);
  quad.material.dispose();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { tSky: { value: rt.texture }, uDim: { value: 1 }, uTime: uniforms.uTime },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform sampler2D tSky; uniform float uDim, uTime; ${HASH}
      void main(){ vec3 d = normalize(vD); vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + .5, asin(clamp(d.y, -1., 1.)) / 3.14159265 + .5);
        vec3 c = textureLod(tSky, uv, 0.).rgb;
        if (d.y > .06) {
          vec2 g = d.xz / (d.y + .35) * 95., id = floor(g), f = fract(g) - .5;
          float k = h21(id), b = smoothstep(.93, 1., k);
          vec2 o = (vec2(fract(k * 71.), fract(k * 313.)) - .5) * .6;
          float tw = .7 + .3 * sin(uTime * (1. + 3. * fract(k * 17.)) + k * 90.);
          float dark = 1. - smoothstep(.03, .16, dot(c, vec3(.333)));
          c += mix(vec3(.7, .8, 1.), vec3(1., .8, .6), fract(k * 7.)) * b * smoothstep(.16, .02, length(f - o)) * tw * dark * smoothstep(.06, .3, d.y) * 1.6;
        }
        gl_FragColor = vec4(c * uDim, 1.); }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat);
  dome.frustumCulled = false;
  dome.renderOrder = 10;    // after everything solid
  dome.layers.enable(1);

  // what the paintwork reflects: the sky plus rows of warm windows and lamps around the car
  const es = new THREE.Scene();
  es.add(new THREE.Mesh(dome.geometry, mat));
  const card = (x, y, z, w, h, c, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0.4, 0);
    es.add(m);
  };
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * Math.PI * 2, r = 7.5, k = (i * 7919 % 13) / 13;
    card(Math.cos(a) * r, 0.7 + k * 1.6, Math.sin(a) * r, 0.5 + k * 0.5, 0.9 + k, i % 6 === 0 ? [0.2, 0.8, 1] : [1, 0.55, 0.22], 1.6 + k * 1.6);
    if (i % 3 === 0) card(Math.cos(a) * 6, 3.6, Math.sin(a) * 6, 0.35, 0.35, [1, 0.66, 0.34], 26);
  }
  const g = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.035, 0.026, 0.03) }));
  g.rotation.x = -Math.PI / 2;
  g.position.y = -0.6;
  es.add(g);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(es, 0, 0.1, 100).texture;
  pm.dispose();
  return { dome, env };
}
