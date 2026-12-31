// The dust moon at dusk: walls, tanks and crates, with a ringed planet over the hills.
import * as THREE from 'three';
import { boulder, dome, dressing, mat, materials, mottle, stars, type Place } from './battlefieldKit';

const rock = mat(0x6e5a4c, 0.95, 0);
export const DUST: Place = {
  ground() {
    const map = mottle({ seed: 7, base: '#8a7361', tones: ['60,45,38', '190,160,130'], specks: 5000, speck: (g, x, y, r) => { g.fillStyle = r() < 0.5 ? 'rgba(40,30,25,.35)' : 'rgba(220,195,165,.25)'; const s = 0.6 + r() * 2; g.fillRect(x, y, s, s); } });
    map.repeat.set(22, 22);
    return new THREE.MeshStandardMaterial({ map, roughness: 0.96, metalness: 0 });
  },
  // Dunes and crags.
  rise: (x, z, out) => {
    const roll = Math.sin(x * 0.07 + 1) * Math.cos(z * 0.09) + Math.sin(x * 0.023 - z * 0.031) * 2 + Math.sin(x * 0.19 + z * 0.13) * 0.4;
    return Math.min(1, out / 45) * (roll * 2.2 + 1.5) + Math.max(0, out - 70) * 0.1 * (1 + Math.sin(x * 0.05) * Math.cos(z * 0.06));
  },
  dress: (r) => dressing({ ...materials({ wall: 0x6b7480, dark: 0x343b45, trim: 0xc9a13b, rock: 0x6e5a4c, crateA: 0x5c6b52, crateB: 0x7a5a3c, white: 0xb9c0c8, lamp: 0x9fe0ff, warm: 0xffb468 }), rock }, r),
  floor: () => mat(0x3d434c, 0.65, 0.3),
  scenery(g, r, W, H) {
    for (let i = 0; i < 46; i++) { const a = r() * Math.PI * 2, d = 45 + r() * 70, s = 2 + r() * 8; boulder(g, r, rock, s, s * (0.4 + r() * 0.5), s * (0.7 + r() * 0.5), Math.cos(a) * d * 1.15, Math.sin(a) * d); }
    for (let i = 0; i < 60; i++) { const s = 0.2 + r() * 0.5, x = (r() - 0.5) * W, z = H * (0.5 - r() * 0.66); boulder(g, r, rock, s, s * 0.35, s, x, z); }
  },
  edge: 0x9fb4d8,
  setting() {
    const sun = new THREE.DirectionalLight(0xffc896, 3);
    sun.position.set(-30, 34, -14);
    return { sky: dusk(), fog: new THREE.Fog(0x4a2c26, 90, 330), sun, fill: new THREE.HemisphereLight(0x8ea4e0, 0x5a3b2c, 1.1) };
  },
};

/** Dusk: a banded sky with a ringed planet low over the hills, and stars above. */
function dusk(): THREE.Group {
  const g = new THREE.Group();
  g.add(dome('float h = max(0., d.y); vec3 c = mix(vec3(.50,.25,.15), vec3(.10,.09,.19), smoothstep(0.,.28,h)); c = mix(c, vec3(.008,.012,.035), smoothstep(.2,.8,h)); c += vec3(.5,.22,.08) * pow(max(0., dot(d, normalize(vec3(-.75,.12,-.55)))), 14.); gl_FragColor = vec4(c,1.);'));
  const planet = new THREE.Mesh(new THREE.SphereGeometry(70, 48, 32), new THREE.MeshStandardMaterial({ color: 0x8f9fc4, roughness: 1, fog: false } as THREE.MeshStandardMaterialParameters));
  planet.position.set(190, 120, -480);
  const ring = new THREE.Mesh(new THREE.RingGeometry(92, 128, 80), new THREE.MeshBasicMaterial({ color: 0xc7b9a2, side: THREE.DoubleSide, transparent: true, opacity: 0.35, fog: false }));
  ring.position.copy(planet.position); ring.rotation.set(1.25, 0.3, 0);
  g.add(planet, ring, stars(99, 900, 0xdfe8ff, 0.8));
  return g;
}
