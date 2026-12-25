// What a car looks like: the Blender body in team colours under clear coat, turning wheels, aether
// flames, and the smoke and sparks it leaves behind.
import * as THREE from 'three';
import { fold, propMaterial, uniforms } from './materials.js';
import { lerp, lerpAngle } from './car.js';

const WHEELS = {
  wedge: [[0.86, -1.40, 0.35], [0.90, 1.42, 0.395]],
  spike: [[0.85, -1.40, 0.36], [0.89, 1.42, 0.385]],
  ramjet: [[0.71, -1.40, 0.36], [0.74, 1.42, 0.385]],
  chariot: [[0.84, -1.40, 0.36], [0.88, 1.42, 0.40]],
  pod: [[0.83, -1.40, 0.36], [0.86, 1.42, 0.39]],
  rocket: [[0.84, -1.40, 0.36], [0.88, 1.42, 0.42]],
  fin: [[0.84, -1.40, 0.35], [0.88, 1.42, 0.39]],
  rig: [[0.87, -1.40, 0.44], [0.89, 1.42, 0.45]],
};
// flames: across (0 = one in the middle), up, back, radius
const JETS = {
  chariot: [[0, 0.55, 2.34, 0.13]], pod: [[0.52, 0.55, 2.32, 0.08]], rocket: [[0, 1.26, 2.3, 0.3]], fin: [[0.39, 0.425, 2.3, 0.055]], rig: [[0.80, 2.15, 1.95, 0.07]],
  wedge: [[0.40, 0.425, 2.3, 0.055]], spike: [[0.39, 0.425, 2.3, 0.055]], ramjet: [[1.12, 0.70, 2.12, 0.2]] };

const flameMat = (glow) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uC: { value: new THREE.Color(...glow) }, uP: { value: 0.3 }, uTime: uniforms.uTime },
  vertexShader: 'varying vec3 vP; varying float vN; uniform float uTime, uP; void main(){ vP = position; vec3 p = position; float w = p.z; p.xy *= 1. + sin(w * 26. - uTime * 60.) * .10 * w; vec4 v = modelViewMatrix * vec4(p, 1.); vN = abs(dot(normalize(normalMatrix * normal), normalize(-v.xyz))); gl_Position = projectionMatrix * v; }',
  fragmentShader: 'varying vec3 vP; varying float vN; uniform vec3 uC; uniform float uP; void main(){ float z = clamp(vP.z, 0., 1.); float a = pow(1. - z, 1.7) * pow(vN, 1.5); vec3 c = mix(uC * 2.4, vec3(1.8, 2., 2.3), pow(1. - z, 5.) * .8); gl_FragColor = vec4(c * a * (.35 + uP * 2.2), 1.); }',
});

const cache = {};

export class CarView {
  constructor(scene, assets, car, env) {
    this.car = car;
    const t = car.team, gl = assets['car_' + t.model], tint = { trim: t.trim, glow: t.glow };
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.paint = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(...t.paint), vertexColors: true, metalness: 0.55, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 2.4 });
    if (t.name === 'Wraith Speed') { this.paint.iridescence = 0.35; this.paint.iridescenceIOR = 1.9; this.paint.iridescenceThicknessMinimum = 180; this.paint.iridescenceThicknessMaximum = 420; }
    this.misc = cache.misc ||= Object.assign(propMaterial(), { envMapIntensity: 1.7 });
    const mats = { paint: this.paint, misc: this.misc };
    const mk = (n, layer) => {
      const f = fold(gl.getObjectByName(n), tint), m = new THREE.Mesh(f.geo, f.keys.map((k) => mats[k]));
      m.layers.set(layer);
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    this.hi = mk('body_hi', 0);
    this.lo = mk('body_lo', 0);
    this.lo.layers.enable(1);
    this.body.add(this.hi, this.lo);
    this.wheels = [];
    for (const [x, z, r] of WHEELS[t.model]) {
      for (const s of [-1, 1]) {
        const p = new THREE.Group(), h = mk('wheel_hi', 0), l = mk('wheel_lo', 1);
        p.position.set(s * x, r, z);
        const k = r / 0.42;
        for (const w of [h, l]) { w.scale.set(s * k, k, k); p.add(w); }
        this.root.add(p);
        this.wheels.push({ p, spin: [h, l], front: z < 0, s });
      }
    }
    this.flames = [];
    const cone = new THREE.CylinderGeometry(0.02, 1, 1, 18, 8, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    this.fm = flameMat(t.glow);
    for (const [x, y, z, r] of JETS[t.model]) for (const s of x ? [-1, 1] : [1]) {
      const f = new THREE.Mesh(cone, this.fm);
      f.position.set(s * x, y, z);
      f.scale.set(r, r, 0.5);
      f.layers.enable(1);
      f.userData.r = r;
      this.body.add(f);
      this.flames.push(f);
    }
    scene.add(this.root);
    this.scene = scene;
    this.power = 0.2;
  }

  dispose() {
    this.scene.remove(this.root);
    this.paint.dispose(); this.fm.dispose();
    this.root.traverse((o) => o.isMesh && o.geometry.dispose());
  }

  update(alpha, dt, camPos, roadMat, k, isPlayer) {
    const c = this.car, p = c.prev || c.pos, q = this.root.position;
    q.set(lerp(p.x, c.pos.x, alpha), lerp(p.y, c.pos.y, alpha) + 0.02 + lerp(p.hop || 0, c.hop(), alpha), lerp(p.z, c.pos.z, alpha));
    this.yaw = lerpAngle(p.yaw ?? c.yaw, c.yaw, alpha);
    this.root.rotation.set(lerp(p.pitch ?? c.pitch, c.pitch, alpha), this.yaw, 0, 'YXZ');
    this.body.rotation.z = lerp(p.roll ?? c.roll, c.roll, alpha);
    const rumble = Math.min(1, Math.abs(c.speed) / 60) * 0.005;
    this.body.position.y = Math.sin(uniforms.uTime.value * 47 + k) * rumble;
    const d = q.distanceTo(camPos), near = isPlayer || d < 34;
    this.hi.visible = near;
    if (near) this.lo.layers.disable(0); else this.lo.layers.enable(0);
    this.root.visible = d < 900;
    for (const w of this.wheels) {
      w.p.rotation.y = w.front ? c.steerVis : 0;
      for (const m of w.spin) m.rotation.x = -c.wheel;
    }
    const want = c.boosting ? 1 : 0.12 + c.throttle * 0.2;
    this.power = lerp(this.power, want, Math.min(1, dt * 9));
    this.fm.uniforms.uP.value = this.power * (0.85 + Math.random() * 0.3);
    for (const f of this.flames) f.scale.set(f.userData.r * (0.9 + this.power * 0.35), f.userData.r * (0.9 + this.power * 0.35), (0.25 + this.power * 2.6) * (0.9 + Math.random() * 0.2) * (f.userData.r > 0.1 ? 1 : 0.55));
    const u = roadMat.uniforms;
    u.uCar.value[k].set(q.x, q.y - 0.02 - c.air - c.hop(), q.z, this.yaw);
    u.uFx.value[k].set(c.brake > 0 ? 1 : 0, c.boosting ? 1 : 0, c.air + c.hop(), isPlayer ? 1 : 0.55);
    u.uGlow.value[k].set(...c.team.glow);
  }
}

/** Tyre smoke, sparks and orb bursts: one pool of soft points. */
export class Particles {
  constructor(scene, n = 900) {
    this.n = n; this.i = 0;
    this.d = Array.from({ length: n }, () => ({ life: 0 }));
    const g = this.g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
    g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(n), 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uH: { value: 720 } }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 aC; attribute float aS; varying vec4 vC; uniform float uH; void main(){ vC = aC; vec4 v = viewMatrix * vec4(position, 1.); gl_PointSize = min(aS * uH / max(-v.z, .3), 420.); gl_Position = projectionMatrix * v; if (aC.a == 0. && aC.r == 0.) gl_Position = vec4(2.); }',
      // alpha below zero marks a spark: it only adds light
      fragmentShader: 'varying vec4 vC; void main(){ float r = length(gl_PointCoord - .5) * 2.; float a = exp(-r * r * 3.2) * smoothstep(1., .7, r); gl_FragColor = vC.a < 0. ? vec4(vC.rgb * exp(-r * r * 7.), 0.) : vec4(vC.rgb * vC.a * a, vC.a * a); }',
    });
    this.m = new THREE.Points(g, this.mat);
    this.m.frustumCulled = false;
    scene.add(this.m);
  }

  add(x, y, z, vx, vy, vz, life, size, grow, c, spark, g = 0) { this.d[this.i = (this.i + 1) % this.n] = { x, y, z, vx, vy, vz, life, max: life, size, grow, c, spark, g }; }

  update(dt) {
    const p = this.g.attributes.position.array, c = this.g.attributes.aC.array, s = this.g.attributes.aS.array;
    this.d.forEach((o, i) => {
      if (o.life <= 0) { c.fill(0, i * 4, i * 4 + 4); return; }
      o.life -= dt;
      const k = Math.max(0, o.life / o.max);
      o.vy -= o.g * dt;
      o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
      if (!o.spark) { o.vx *= 1 - dt * 1.5; o.vz *= 1 - dt * 1.5; }
      p.set([o.x, o.y, o.z], i * 3);
      s[i] = o.size + o.grow * (1 - k);
      const f = o.spark ? k * 5 : 1;
      c.set([o.c[0] * f, o.c[1] * f, o.c[2] * f, o.spark ? -1 : k * k * 0.30], i * 4);
    });
    for (const a of ['position', 'aC', 'aS']) this.g.attributes[a].needsUpdate = true;
  }
}
