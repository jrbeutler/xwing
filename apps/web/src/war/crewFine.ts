// Better cloth and skin for the crew models seen close to (bridgeFine.ts): a weave, creases that run round the limbs, wear and grime, and pores. It is laid on
// over the models' own pictures, from where each point is on the standing body, so it stays put as they move.
import * as THREE from 'three';
import type { CrewMember } from '../crewAsset';
import { blotches } from '../ground/battlefieldScans';
import { weave } from '../ground/soldierFine';

/** Of a material with its own way in already (a skin tone), both are kept. */
function lay(m: THREE.Material, rest: THREE.Matrix4, cloth: boolean, pics: { linen: THREE.Texture; hide: THREE.Texture }) {
  const k = (m as THREE.MeshStandardMaterial).clone(), was = m.onBeforeCompile;
  const own = { uLinen: { value: pics.linen }, uHide: { value: pics.hide }, uBlot: { value: blotches() }, uRest: { value: rest } };
  k.roughness = cloth ? 0.92 : 0.8; k.metalness = 0; k.envMapIntensity = 0.9;
  k.onBeforeCompile = (s, r) => {
    was.call(m, s, r); Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uRest; varying vec3 vRest, vFace; varying mat3 vTurn;').replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
      vRest = (uRest * vec4(position, 1.)).xyz; vFace = normalize(mat3(uRest) * normal); vTurn = normalMatrix;
      #ifdef USE_SKINNING
        vTurn = normalMatrix * mat3(bindMatrixInverse * skinMatrix * bindMatrix);
      #endif
      // Out of the model's own units and into metres, standing, and back.
      vTurn = vTurn * mat3(inverse(uRest)) * length(uRest[0].xyz);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uLinen, uHide, uBlot; varying vec3 vRest, vFace; varying mat3 vTurn; vec3 bend = vec3(0.);
      // Creases: lines that run round a limb and slant across it, deeper in some places than others.
      float crease(vec3 p) { float a = p.x * .9 + p.z * .8;
        float one = texture2D(uBlot, vec2(a * .55, p.y * 1.9 + a * .5)).g, two = texture2D(uBlot, vec2(a * .5 + .4, p.y * 1.5 - a * .7)).g, deep = smoothstep(.3, .7, texture2D(uBlot, vec2(a * .8, p.y * .9)).r);
        vec2 v = vec2(one, two) - .5; v = sqrt(v * v + .006); return (v.x + v.y) * mix(.3, .85, deep); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      {
        vec3 w = pow(abs(normalize(vFace)), vec3(5.)); w /= w.x + w.y + w.z;
        vec3 at = vRest * ${cloth ? '6.5' : '9.'};
        vec3 x = texture2D(${cloth ? 'uLinen' : 'uHide'}, at.zy).xyz, y = texture2D(${cloth ? 'uLinen' : 'uHide'}, at.xz).xyz, z = texture2D(${cloth ? 'uLinen' : 'uHide'}, at.xy).xyz;
        float grain = x.z * w.x + y.z * w.y + z.z * w.z;
        x.xy = (x.xy * 2. - 1.) * vec2(1., -1.); y.xy = (y.xy * 2. - 1.) * vec2(1., -1.); z.xy = (z.xy * 2. - 1.) * vec2(1., -1.);
        vec3 lean = vec3(0., x.yx) * w.x + vec3(y.x, 0., y.y) * w.y + vec3(z.xy, 0.) * w.z;
        vec4 blot = texture2D(uBlot, vec2(vRest.x + vRest.z * .7, vRest.y) * 1.3), fine = texture2D(uBlot, vec2(vRest.x - vRest.z * .6, vRest.y) * 5.);
        ${cloth ? `
        float c = crease(vRest), e = .006;
        bend = (vec3(crease(vRest + vec3(e, 0., 0.)), crease(vRest + vec3(0., e, 0.)), crease(vRest + vec3(0., 0., e))) - c) / e * -.035 + lean * .5;
        // Pale where it rubs, darker down in the creases and toward the feet.
        diffuseColor.rgb *= mix(.74, 1.1, smoothstep(.04, .26, c)) * mix(.8, 1.2, grain) * (.82 + .36 * blot.r);
        float dirt = clamp(smoothstep(.62, .0, vRest.y) * .5 + (fine.g - .6) * .8, 0., 1.);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.5, .46, .42), dirt);` : `
        // Skin is warm, and a little shiny; gloves, boots and hair are neither.
        float skin = smoothstep(1.2, 1.6, diffuseColor.r / max(.002, diffuseColor.b)) * smoothstep(.08, .2, diffuseColor.r) * step(1.3, vRest.y);
        bend = lean * mix(.45, .12, skin) + (vec3(fine.r, fine.g, blot.g) - .5) * .12;
        diffuseColor.rgb *= mix(mix(.75, 1.25, grain), .96 + .08 * grain, skin) * (.92 + .16 * blot.r);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, .97, .94), skin * fine.r);
        roughnessFactor = mix(.72 + grain * .2, .46 + .16 * fine.g, skin);`}
      }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      bend -= vFace * dot(bend, vFace); vec3 bent = vTurn * bend; normal = normalize(normal + bent * length(bend) / max(1e-6, length(bent)));`);
  };
  k.customProgramCacheKey = () => `crew-fine-${cloth}-${m.customProgramCacheKey()}`;
  return k;
}
let pics: { linen: THREE.Texture; hide: THREE.Texture } | undefined;
/** Better cloth and skin for one of them. Do it after any trimming (crewTrim.ts). */
export function dressCrew(man: CrewMember) {
  pics ??= { linen: weave('linen'), hide: weave('hide') };
  man.template.scene.updateMatrixWorld(true);
  const from = new Map<string, THREE.SkinnedMesh>();
  man.template.scene.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) from.set(m.name, m); });
  man.model.traverse((o) => {
    const m = o as THREE.SkinnedMesh, own = m.isSkinnedMesh && from.get(m.name); if (!own) return;
    const rest = own.matrixWorld.clone(), suit = m === man.suit;
    m.material = Array.isArray(m.material) ? m.material.map((k, i) => lay(k, rest, i > 0, pics!)) : lay(m.material, rest, suit, pics!);
  });
}
