// What the soldiers wear in detail: woven cloth with real folds, webbing, leather, and paint chipped to the metal, dirty from the ground up.
// The pictures come from tools/characters/soldier (cloth.py and surfaces.py). Patterns are laid on from three sides in the standing pose
// and turn with each limb, so nothing slides or stretches as they move.
import * as THREE from 'three';
import { bytes } from '../shipAsset';
import { blotches } from './battlefieldScans';
import type { Wardrobe } from './soldierAsset';

const FILES = import.meta.glob<string>('../assets/soldier/fine/*.webp', { eager: true, query: '?url', import: 'default' });
const images = new Map<string, ImageBitmap>();
let loading: Promise<unknown> | undefined;
/** Load the pictures (once; later calls share the promise). */
export const loadFine = () => (loading ??= Promise.all(Object.entries(FILES).map(async ([path, url]) => {
  images.set(path.slice(path.lastIndexOf('/') + 1, -5), await createImageBitmap(new Blob([await bytes(url)], { type: 'image/webp' })));
})).catch((e) => { loading = undefined; throw e; }));

/** One of them, for cloth on someone else: bumps in red and green, light and dark in blue. */
export function weave(name: string) { const t = new THREE.Texture(images.get(name)!); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; return t; }

/** Which finish each of Blender's materials gets. */
const FINISH: Record<string, string> = { suit: 'cloth', armour: 'paint', accent: 'paint', trim: 'paint', sash: 'web', cross: 'web', glove: 'hide', web: 'web', dark: 'dark', gun: 'metal', steel: 'metal', visor: 'glass', lamp: 'lamp' };
const SIDES: Wardrobe['sides'] = {
  p1: { suit: 0x5a636b, glove: 0x36322e, armour: 0x868d8f, accent: 0x2f7fb8, trim: 0x9da3a1, dark: 0x24272a, web: 0x5c5a4c, gun: 0x3a3e43, steel: 0x8d9298, visor: 0xa9a08c, cross: 0xb01c1c, lamp: 0x57c7ff },
  p2: { suit: 0x4a3f38, glove: 0x2c2522, armour: 0x5a4f49, accent: 0xc0621f, trim: 0xa85525, dark: 0x1e1b1a, web: 0x4d4334, gun: 0x35302e, steel: 0x7d7670, visor: 0x3a2413, cross: 0xb01c1c, lamp: 0xff8a30 },
};
/** `soft`: takes light as cloth does, with no shine at its edges. `per`: how often its picture is laid to a metre. `lean`: how deep the pattern is. `grain`: how much its light and dark show. */
export interface Stuff { pic: string; per: number; lean: number; grain: number; rough: number; metal: number; chip?: number; dust: number; folds?: string | THREE.Texture; env?: number; soft?: boolean }

/** Makes the stuffs clothes are made of, with the dust of a place on them: for the soldiers here, and the ship's crew (war/crewFine.ts). */
export function tailor(sand: number) {
  const held = new Set<THREE.Texture>(), noise = blotches();
  const picture = (name: string, channel = 0) => {
    const t = new THREE.Texture(images.get(name)!);
    // The folds count from the top of the picture, as the models' file format does; the patterns from the bottom.
    t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.channel = channel; t.needsUpdate = true; held.add(t);
    return t;
  };
  const pics = new Map<string, THREE.Texture>(), pattern = (n: string) => { if (!pics.has(n)) pics.set(n, picture(n)); return pics.get(n)!; };
  const make = (o: Stuff) => {
    const k = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: o.rough, metalness: o.metal, envMapIntensity: o.env ?? 1 });
    if (o.folds) { k.normalMap = typeof o.folds === 'string' ? picture(o.folds, 1) : o.folds; k.normalScale.set(1.15, -1.15); }
    const own = { uPic: { value: pattern(o.pic) }, uNoise: { value: noise }, uSand: { value: new THREE.Color(sand) }, uLay: { value: new THREE.Vector4(o.per, o.lean, o.grain, o.chip ?? 0) }, uDust: { value: o.dust } };
    k.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, own);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 worn; varying vec2 vWorn; varying vec3 vRest, vFace; varying mat3 vTurn;')
        .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
        vWorn = worn; vRest = position; vFace = normal; vTurn = normalMatrix;
        #ifdef USE_SKINNING
          vTurn = normalMatrix * mat3(skinMatrix);
        #endif`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D uPic, uNoise; uniform vec3 uSand; uniform vec4 uLay; uniform float uDust;
        varying vec2 vWorn; varying vec3 vRest, vFace; varying mat3 vTurn;`)
        .replace('#include <map_fragment>', `
        vec3 side = pow(abs(normalize(vFace)), vec3(6.)); side /= side.x + side.y + side.z;
        vec3 at = vRest * uLay.x, px = texture2D(uPic, at.zy).xyz, py = texture2D(uPic, at.xz).xyz, pz = texture2D(uPic, at.xy).xyz;
        float grain = px.z * side.x + py.z * side.y + pz.z * side.z;
        // The pictures lie top downward.
        px.xy = (px.xy * 2. - 1.) * vec2(1., -1.); py.xy = (py.xy * 2. - 1.) * vec2(1., -1.); pz.xy = (pz.xy * 2. - 1.) * vec2(1., -1.);
        vec3 lean = vec3(0., px.yx) * side.x + vec3(py.x, 0., py.y) * side.y + vec3(pz.xy, 0.) * side.z;
        float open = 1.;
        #ifdef USE_NORMALMAP
          vec4 folds = texture2D(normalMap, vNormalMapUv); open = folds.b;
        #endif`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        {
          // A class's colour is field paint: duller than on a sign, and no two coats alike.
          float mean = dot(diffuseColor.rgb, vec3(.3, .5, .2)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(mean), .22 * uLay.w) * mix(1., .62, uLay.w * smoothstep(.0, .35, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))));
          vec2 q = vec2(vRest.x + vRest.z * .73, vRest.y + (vRest.x - vRest.z) * .31);
          vec4 broad = texture2D(uNoise, q * .9), close = texture2D(uNoise, q * 3.1 + .37), fine = texture2D(uNoise, q * 9. + .11);
          float scratch = texture2D(uNoise, vec2(q.x * 21. + q.y * 6., q.y * 1.3)).g * .6 + texture2D(uNoise, vec2(q.x * 2., q.y * 30. - q.x * 9.)).g * .4, nook = 1. - vWorn.y;
          diffuseColor.rgb *= mix(1., grain * 2., uLay.z) * (.72 + .56 * broad.r);
          // Paint: thin scratches, and chips along the edges, dark where the undercoat shows and bright where the metal does.
          float chip = smoothstep(.54, .62, vWorn.x * .36 + close.g * .25 + fine.g * .34) * uLay.w, bare = smoothstep(.60, .68, vWorn.x * .36 + close.g * .25 + fine.g * .34) * uLay.w;
          float line = smoothstep(.66, .74, scratch + vWorn.x * .05) * uLay.w * .7;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .35, chip); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .41, .4), max(bare, line * .6));
          roughnessFactor = clamp(roughnessFactor + (grain - .5) * .3 * uLay.z + (close.r - .5) * .22, .05, 1.); roughnessFactor = mix(roughnessFactor, .36, bare); metalnessFactor = mix(metalnessFactor, .85, bare);
          // Cloth is darker in its folds and worn pale along them.
          #ifdef USE_NORMALMAP
            diffuseColor.rgb *= mix(.45, 1.15, smoothstep(.25, .95, open));
          #endif
          #ifdef SOFT
            // Washed many times: paler and greyer where it rubs, and in no two places the same.
            float faded = clamp(.10 + (broad.r - .5) * .22 + (close.g - .5) * .2 + (fine.r - .5) * .12 + smoothstep(.7, 1., open) * .06, 0., .3);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .5, .2))) * 1.1 + .008, faded);
          #endif
          // Dirt gathers in corners and under things, and dust on top and from the ground up.
          float run = texture2D(uNoise, vec2((vRest.x + vRest.z) * 4.3, vRest.y * .5)).g;
          float dirt = clamp(nook * 1.1 + (broad.g - .5) * .7 + (run - .55) * 1.1 * (1. - abs(vFace.y)), 0., 1.) * min(1., uDust * 1.4);
          diffuseColor.rgb *= mix(vec3(1.), vec3(.40, .35, .30), dirt); roughnessFactor = mix(roughnessFactor, .92, dirt * .7);
          float dust = smoothstep(.45, 1., normalize(vFace).y) * (.25 + .6 * close.r) + smoothstep(.40, .75, close.r * .5 + broad.r * .5) * .42;
          #ifdef USE_SKINNING
            dust += exp(-max(vRest.y, 0.) * 3.4) * (.35 + .8 * close.r) + smoothstep(.09, .0, abs(vRest.y - .53)) * step(0., vRest.z) * .45 * broad.g;
          #endif
          dust = clamp(dust * (1. - bare), 0., .9) * uDust;
          diffuseColor.rgb = mix(diffuseColor.rgb, uSand * (.75 + .5 * close.g), dust);
          roughnessFactor = mix(roughnessFactor, .97, dust); metalnessFactor *= 1. - dust;
        }`)
        .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP
          vec3 bent = vec3((folds.xy * 2. - 1.) * normalScale, 0.); bent.z = sqrt(max(.05, 1. - dot(bent.xy, bent.xy)));
          normal = normalize(tbn * bent);
        #endif
        // Nothing that has been worn for months is quite smooth.
        vec2 w = vec2(vRest.x + vRest.z * .6, vRest.y - vRest.z * .5) * 2.3;
        lean += (vec3(texture2D(uNoise, w).r, texture2D(uNoise, w + .31).r, texture2D(uNoise, w.yx + .67).r) - .5) * .30;
        normal = normalize(normal + vTurn * lean * uLay.y * faceDirection);`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef SOFT
          // Its loose fibres catch a little light along the edge, and it never shines: a shine is what makes cloth look like rubber.
          material.specularColor *= .3; material.specularF90 = .12;
          material.diffuseColor *= 1. + .55 * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.);
        #endif`);
    };
    if (o.soft) k.defines = { ...k.defines, SOFT: '' };
    k.customProgramCacheKey = () => 'soldier-fine';
    return k;
  };
  return { make, release: () => { for (const t of held) t.dispose(); } };
}

/** The same for every soldier in a battle. */
export function makeFine(sand: number): Wardrobe {
  const { make, release } = tailor(sand);
  const cloth = (folds: string) => make({ pic: 'linen', per: 4.2, lean: 1.1, grain: 0.85, rough: 0.94, metal: 0, dust: 0.75, folds });
  const finish: Record<string, THREE.Material> = {
    cloth_m: cloth('folds_m'), cloth_f: cloth('folds_f'),
    hide: make({ pic: 'hide', per: 5, lean: 0.9, grain: 0.7, rough: 0.66, metal: 0, dust: 0.75 }),
    web: make({ pic: 'webbing', per: 9, lean: 0.9, grain: 0.8, rough: 0.92, metal: 0, dust: 0.7 }),
    paint: make({ pic: 'coat', per: 2.2, lean: 0.9, grain: 0.55, rough: 0.56, metal: 0.05, chip: 1, dust: 0.62 }),
    dark: make({ pic: 'hide', per: 11, lean: 0.35, grain: 0.35, rough: 0.6, metal: 0, dust: 0.5 }),
    metal: make({ pic: 'coat', per: 3, lean: 0.5, grain: 0.5, rough: 0.42, metal: 0.8, chip: 0.5, dust: 0.3 }),
    glass: make({ pic: 'coat', per: 1, lean: 0, grain: 0.05, rough: 0.14, metal: 1, dust: 0.2, env: 1.2 }),
    lamp: new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2) }),
  };
  return { name: 'fine', finish, of: FINISH, sides: SIDES, release: () => { release(); for (const m of Object.values(finish)) m.dispose(); } };
}
