import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Goes between the scene and the bloom: clamps HDR and drops NaN/Inf. One bad pixel otherwise spreads through the
 * bloom's downsampling until much of the frame is black, which shows as flicker.
 */
export const cleanPass = () => new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() { vec4 c = texture2D(tDiffuse, vUv); bool nan = !(c.r >= -1.0 && c.g >= -1.0 && c.b >= -1.0);
      gl_FragColor = vec4(nan ? vec3(0.0) : clamp(c.rgb, 0.0, 32.0), 1.0); }`,
});
