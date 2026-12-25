// The last step to the screen: bloom, speed blur, tone mapping and a light colour grade.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const Final = {
  uniforms: { tDiffuse: { value: null }, uSpeed: { value: 0 }, uBoost: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1.78 }, uFade: { value: 1 }, uExp: { value: 1.12 }, uDay: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uSpeed, uBoost, uTime, uAspect, uFade, uExp, uDay;
    float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    vec3 aces(vec3 v){ v = mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777) * v; vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .4329510) + .238081;
      return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602) * (a / b), 0., 1.); }
    void main(){
      vec2 c = vUv - vec2(.5, .53), q = c * vec2(uAspect, 1.);
      // blur away from the vanishing point, keeping the player's car (low in the middle) sharp
      float car = smoothstep(.20, .42, length((vUv - vec2(.5, .33)) * vec2(uAspect * .72, 1.15)));
      float am = (uSpeed + uBoost * .4) * smoothstep(.12, .85, length(q)) * car;
      vec3 col = vec3(0.); float j = h(gl_FragCoord.xy + fract(uTime) * 60.) * .8;
      if (am > .002) { for (int i = 0; i < 12; i++) { vec2 u = vUv - c * am * ((float(i) + j) / 12.) * .10; col += min(texture2D(tDiffuse, u).rgb, vec3(12.)); } col /= 12.; }
      else col = texture2D(tDiffuse, vUv).rgb;
      col = aces(col * uExp * 1.45);
      float l = dot(col, vec3(.2126, .7152, .0722));
      col = mix(vec3(l), col, 1.10 + uDay * .06) + vec3(-.006, .000, .016) * (1. - l) * (1. - l) * (1. - uDay);          // cool shadows
      col *= 1. - mix(.42, .24, uDay) * pow(length(q) / 1.02, 2.6);
      col = mix(col * 12.92, 1.055 * pow(max(col, 0.), vec3(1. / 2.4)) - .055, step(.0031308, col));
      col += (h(gl_FragCoord.xy + uTime) - .5) * .014;
      gl_FragColor = vec4(col * uFade, 1.);
    }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.make = (samples) => {
      this.composer?.dispose();
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
      this.composer = new EffectComposer(renderer, rt);
      this.composer.addPass(new RenderPass(scene, camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.26, 0.6, 1.0);
      this.composer.addPass(this.bloom);
      this.final = new ShaderPass(Final);
      this.composer.addPass(this.final);
    };
  }

  setup(q, w, h, ratio) {
    this.make(q.msaa);
    this.bloom.enabled = q.bloom;
    this.bloom.strength = this.day ? 0.13 : 0.26;
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.final.uniforms.uAspect.value = w / h;
  }
}
