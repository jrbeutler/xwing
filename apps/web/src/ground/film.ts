// The camera work on a detailed battlefield: soft shade where things meet, and the picture graded like film.
import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** Shade in corners and under things. Glows, sheets, glass and leaves take no part in it. `share` of the picture's size is enough to work it out at. */
export class ContactShade extends GTAOPass {
  constructor(scene: THREE.Scene, camera: THREE.Camera, private share: () => number, metre = 1) {
    super(scene, camera, 8, 8);
    this.updateGtaoMaterial({ radius: 0.85 * metre, distanceExponent: 1.2, thickness: 1.2 * metre, scale: 1.25, samples: 12 });
    this.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 12 });
  }
  override setSize(w: number, h: number) { const k = this.share?.() ?? 1; super.setSize(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))); }
  override overrideVisibility() {
    super.overrideVisibility();
    (this as unknown as { scene: THREE.Scene }).scene.traverse((o) => { const k = (o as THREE.Mesh).material as THREE.Material | undefined; if ((o as THREE.Sprite).isSprite || (k && !Array.isArray(k) && (k.transparent || !k.depthWrite || k.alphaTest > 0))) hide(o); });
  }
}
/** Out of this one picture, without hiding what hangs from it: the pass puts `visible` back itself. */
function hide(o: THREE.Object3D) { o.visible = o.children.length > 0 && !(o as THREE.Mesh).isMesh && !(o as THREE.Sprite).isSprite; }

/** A gentle curve, warm light and cool shade, darker corners and a little grain. Works on the finished picture. */
export const grade = () => new ShaderPass(new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 at; void main(){ at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 at;
    float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main() {
      vec3 c = texture2D(tDiffuse, at).rgb;
      c = mix(c, c * c * (3. - 2. * c), .38);
      float l = dot(c, vec3(.3, .59, .11));
      c = mix(vec3(l), c, 1.08);
      c += mix(vec3(-.008, .002, .016), vec3(.016, .004, -.014), smoothstep(.1, .7, l));
      vec2 m = at - .5; c *= 1. - dot(m, m) * .42;
      c += (speck(gl_FragCoord.xy) - .5) * .018;
      gl_FragColor = vec4(c, 1.);
    }`,
}));
