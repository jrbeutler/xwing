// Forces, Fighters in 3D: one fighter at a time on a launch pad, open to space behind. The one leaving lifts off and banks away as
// the next comes in to land; gear flies in and bolts on where it belongs. No rules: it draws what it is given. Built on first use and kept.
import * as THREE from 'three';
import { SHIP_TYPES, type SlotType } from '@xw/engine';
import { shipModelsReady } from '../shipAsset';
import { buildShip } from '../visuals';
import { Stage3D, wrap } from './stage3d';

/** A slot, and which of its kind: an Anvil has two for devices. */
export type Bolt = `${SlotType}-${number}`;
/** `gear`: what is in each slot. */
export interface Craft { key: string; hull: string; gear: Partial<Record<Bolt, string>> }

/** Where a slot is on a hull: along it (nose 0.5), across it, on top or hung beneath, in pairs or alone; and the way to turn to show it. */
interface Mount { at: [number, number]; low?: boolean; pair?: boolean; turn: number }
const MOUNTS: Partial<Record<SlotType, Mount[]>> = {
  cannon: [{ at: [0.16, 0.13], low: true, pair: true, turn: 0.75 }], missile: [{ at: [-0.1, 0.3], low: true, pair: true, turn: 0.35 }], torpedo: [{ at: [-0.02, 0.19], low: true, pair: true, turn: 0.55 }],
  device: [{ at: [0.04, 0], low: true, turn: 1.1 }, { at: [-0.22, 0], low: true, turn: 1.9 }], droid: [{ at: [-0.08, 0], turn: 0.9 }], sensor: [{ at: [0.27, 0], turn: 0.5 }],
  gunner: [{ at: [-0.24, 0], turn: 2.3 }], turret: [{ at: [-0.16, 0], turn: 1.5 }], modification: [{ at: [-0.2, 0.2], pair: true, turn: 2.0 }], crew: [{ at: [0.05, 0], turn: 0.9 }],
};
export const SLOT_TINT: Partial<Record<SlotType, number>> = { cannon: 0xff6b6b, missile: 0xff9a5c, torpedo: 0xc08bff, device: 0xffd166, droid: 0x57c7ff, sensor: 0x7cf0c5, gunner: 0xff9a5c, modification: 0x8fb7ff };
const LENGTH = 5, FRONT = 0.62, AWAY = 15;
interface Place { p: THREE.Vector3[]; turn: number; slot: SlotType }
interface Actor { c: Craft; g: THREE.Group; hull: THREE.Group; engines: THREE.Sprite[]; places: Map<Bolt, Place>; mods: Map<Bolt, { id: string; g: THREE.Group[]; t: number }>; /** Where in its flight: -1 off to one side, 0 on the pad, 1 off to the other. */ at: number; to: number; high: number }

class Flightline extends Stage3D {
  private actors: Actor[] = [];
  private want: { c: Craft | null; slot: Bolt | null; dir: number } = { c: null, slot: null, dir: 1 };
  private slot: Bolt | null = null;
  private ready = false;
  private pos = new THREE.Vector3(0, 4, 16);
  private look = new THREE.Vector3(0, 1, 0);
  private bursts: { o: THREE.Points; v: Float32Array; ring: THREE.Mesh; t: number }[] = [];
  private bubble: THREE.Mesh;
  private shield = 2;
  private rev = 0;
  private padLight = new THREE.PointLight(0x57c7ff, 5, 12);
  private m = {
    steel: new THREE.MeshStandardMaterial({ color: 0x7d8794, roughness: 0.4, metalness: 0.8 }), dark: new THREE.MeshStandardMaterial({ color: 0x2a323d, roughness: 0.5, metalness: 0.7 }),
    white: new THREE.MeshStandardMaterial({ color: 0xdfe5ec, roughness: 0.45, metalness: 0.25 }), armour: new THREE.MeshStandardMaterial({ color: 0x9fb3c8, roughness: 0.4, metalness: 0.55 }), black: new THREE.MeshStandardMaterial({ color: 0x14101f, roughness: 0.25, metalness: 0.6 }),
  };
  private glows = new Map<number, THREE.MeshStandardMaterial>();

  constructor() {
    super(new THREE.PerspectiveCamera(34, 1, 0.1, 900), { hint: 'Clearing the pad…', cls: 'fl-screen', ratio: 1.5, background: 0x03060d, light: 0.5, bloom: [0.4, 0.45] });
    this.yaw = FRONT;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.bay();
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 } },
      vertexShader: 'varying vec3 n; varying vec3 v; varying float y; void main(){ n = normalize(normalMatrix*normal); vec4 p = modelViewMatrix*vec4(position,1.); v = normalize(-p.xyz); y = position.y; gl_Position = projectionMatrix*p; }',
      fragmentShader: 'uniform float k; varying vec3 n; varying vec3 v; varying float y; void main(){ float rim = pow(1. - abs(dot(n,v)), 2.); float band = smoothstep(.16, 0., abs(y - (k*2.6 - 1.3))); gl_FragColor = vec4(vec3(.25,.65,1.)*(rim*1.3 + band*.8)*(1.-k), 1.); }',
    }));
    this.bubble.visible = false;
    this.scene.add(this.bubble);
    this.hands({ turn: 0.01, tilt: [-0.35, 0.55], flick: () => !this.slot, tap: () => { this.rev = 1; } });
    void Promise.race([shipModelsReady, new Promise((ok) => setTimeout(ok, 10000))]).then(() => { this.ready = true; this.loaded(); this.show(this.want.c, this.want.slot, this.want.dir); });
  }

  /** The launch bay: a lit pad, ribs down both sides, and a wide mouth with the stars beyond. */
  private bay() {
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shade = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.receiveShadow = shade; this.scene.add(o); return o; };
    const floor = new THREE.MeshStandardMaterial({ color: 0x141a23, roughness: 0.62, metalness: 0.35 }), wall = new THREE.MeshStandardMaterial({ color: 0x1b232e, roughness: 0.6, metalness: 0.6 }), rib = new THREE.MeshStandardMaterial({ color: 0x3b4653, roughness: 0.5, metalness: 0.75 });
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9fd8ff).multiplyScalar(1.5) }), amber = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb347).multiplyScalar(1.6) }), ring = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x57c7ff).multiplyScalar(1.8) });
    add(new THREE.BoxGeometry(34, 0.4, 44), floor, 0, -1.2, 2);
    add(new THREE.CylinderGeometry(4, 4.25, 0.25, 72), rib, 0, -0.9, 0);
    add(new THREE.CylinderGeometry(3.85, 3.85, 0.03, 72), floor, 0, -0.76, 0);
    for (const r of [3.9, 2.6]) add(new THREE.TorusGeometry(r, r > 3 ? 0.035 : 0.014, 8, 120).rotateX(Math.PI / 2), ring, 0, -0.74, 0, false);
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.6, 14, 44), wall, s * 13, 4, 2);
      for (let i = 0; i < 6; i++) {
        const z = -18 + i * 5.4;
        add(new THREE.BoxGeometry(1.5, 14, 0.9), rib, s * 12.4, 4, z);
        add(new THREE.BoxGeometry(0.1, 6.5, 0.16), lamp, s * 11.6, 2.8, z, false);
      }
      // Lights down the run to the mouth.
      for (let i = 0; i < 12; i++) add(new THREE.BoxGeometry(0.16, 0.05, 0.7), amber, s * 5.6, -0.97, -19 + i * 2.6, false);
      add(new THREE.BoxGeometry(1, 14, 1.2), rib, s * 11.4, 4, -20);
    }
    add(new THREE.BoxGeometry(27, 1.4, 1.4), rib, 0, 9.4, -20); add(new THREE.BoxGeometry(27, 0.5, 40), wall, 0, 10.4, 0);
    add(new THREE.BoxGeometry(22, 0.1, 0.12), lamp, 0, 8.6, -19.5, false); add(new THREE.BoxGeometry(22, 0.06, 0.12), lamp, 0, -0.96, -19.5, false);
    const n = 1500, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) p.set([(Math.random() - 0.5) * 760, (Math.random() - 0.4) * 420, -300 - Math.random() * 120], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 1.1 })));
    const world = add(new THREE.SphereGeometry(70, 64, 40), new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 n; varying vec3 v; varying vec3 o; void main(){ n = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.); v = normalize(cameraPosition - w.xyz); o = position/70.; gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: 'varying vec3 n; varying vec3 v; varying vec3 o; void main(){ float l = clamp(dot(n, normalize(vec3(-.7,.45,.55)))*1.2, 0., 1.), rim = pow(1.-clamp(dot(n,v),0.,1.), 3.), b = .5 + .5*sin(o.y*19. + sin(o.x*6. + o.y*9.)*1.3); vec3 c = mix(vec3(.05,.13,.24), vec3(.28,.38,.46), b*.55); gl_FragColor = vec4(c*(l*.9+.02) + vec3(.2,.5,1.)*rim*(l*.9+.04), 1.); }',
    }), 52, 20, -250, false);
    world.rotation.z = 0.3;
    const key = new THREE.SpotLight(0xfff0dc, 420, 34, 0.5, 0.7);
    key.position.set(6, 11, 8); key.target.position.set(0, 0, 0); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.03;
    const rim = new THREE.DirectionalLight(0x7fb4ff, 1.4); rim.position.set(-5, 5, -10);
    this.padLight.position.set(0, -0.4, 0);
    this.scene.add(key, key.target, rim, this.padLight, new THREE.HemisphereLight(0xa9c4ff, 0x141c26, 0.9));
  }

  /** Which fighter is on the pad (null: none), and the slot being looked at. `dir`: the side a new one comes from. */
  show(c: Craft | null, slot: Bolt | null, dir = 1) {
    this.want = { c, slot, dir };
    if (slot !== this.slot) { this.speed = 0; this.pitch = 0; this.yaw = wrap(this.yaw); }
    this.slot = slot;
    if (!this.ready) return;
    const now = this.actors.find((a) => a.to === 0);
    if (now && now.c.key === c?.key) { now.c = c; this.fit(now, true); return; }
    if (now) now.to = -dir;
    if (!c) return;
    const a = this.craft(c, dir);
    this.yaw = FRONT; this.pitch = 0; this.speed = 0;
    this.fit(a, false);
    this.actors.push(a);
  }

  /** The one on the pad was just bought: it stays, under its new key, and runs up its engines. */
  claim(key: string) { const a = this.actors.find((x) => x.to === 0); if (a) { a.c = { ...a.c, key }; this.rev = 1; if (Math.abs(a.at) < 0.1) this.shield = 0; } }

  private craft(c: Craft, dir: number): Actor {
    const { model, engines } = buildShip(c.hull, 0x3f8cff, 'blue'), hull = new THREE.Group(), g = new THREE.Group();
    const box = new THREE.Box3().setFromObject(model), mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()), k = LENGTH / Math.max(size.x, size.z * 1.05);
    model.scale.setScalar(k); model.position.copy(mid).multiplyScalar(-k);
    model.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    hull.add(model); g.add(hull);
    const a: Actor = { c, g, hull, engines, places: new Map(), mods: new Map(), at: this.calm ? 0 : dir, to: 0, high: size.y * k };
    this.findPlaces(a, size.multiplyScalar(k));
    g.position.x = this.calm ? 0 : dir * AWAY;
    this.scene.add(g);
    return a;
  }

  /** Find the hull's skin at each slot, from above or below. */
  private findPlaces(a: Actor, size: THREE.Vector3) {
    const meshes: THREE.Object3D[] = [], ray = new THREE.Raycaster(), count: Partial<Record<SlotType, number>> = {};
    a.hull.updateMatrixWorld(true);
    a.hull.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) meshes.push(o); });
    for (const slot of SHIP_TYPES[a.c.hull].slots) {
      const i = count[slot] = (count[slot] ?? -1) + 1, m = MOUNTS[slot]?.[i] ?? MOUNTS[slot]?.[0];
      if (!m) continue;
      const up = m.low ? -1 : 1, find = (z: number) => {
        // Nothing there on this hull: closer in, until there is.
        for (let t = 1; t >= 0; t -= 0.125) {
          const o = new THREE.Vector3(m.at[0] * size.x, up * 10, z * t * size.z);
          ray.set(o, new THREE.Vector3(0, -up, 0));
          const hit = ray.intersectObjects(meshes, false)[0];
          if (hit) return hit.point.clone();
        }
        return new THREE.Vector3(m.at[0] * size.x, 0, 0);
      };
      a.places.set(`${slot}-${i}`, { slot, turn: m.turn, p: m.pair ? [find(m.at[1]), find(-m.at[1])] : [find(m.at[1])] });
    }
  }

  /** Bring what is on the hull in line with what is fitted; something new flies in when `live`. */
  private fit(a: Actor, live: boolean) {
    for (const [k, at] of a.places) {
      const id = a.c.gear[k], now = a.mods.get(k);
      if (now?.id === id) continue;
      if (now) { this.scrap(now.g); a.mods.delete(k); }
      if (!id) continue;
      const g = at.p.map((p) => { const o = this.part(id, at.slot); o.position.copy(p); a.hull.add(o); return o; });
      a.mods.set(k, { id, g, t: live && !this.calm ? 0 : 1 });
    }
  }
  private scrap(gs: THREE.Group[]) { for (const g of gs) { g.traverse((o) => { const geo = (o as THREE.Mesh).geometry; if (geo) geo.dispose(); }); g.removeFromParent(); } }

  private glow(c: number) { let m = this.glows.get(c); if (!m) this.glows.set(c, m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.45, roughness: 0.35, metalness: 0.2 })); return m; }
  /** What a piece of gear looks like, its nose along +x; hung ones reach down from the skin, others stand on it. */
  private part(id: string, slot: SlotType) {
    const g = new THREE.Group(), { steel, dark, white, armour, black } = this.m, hot = this.glow(SLOT_TINT[slot] ?? 0x57c7ff);
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    const rod = (r: number, l: number, r2 = r) => new THREE.CylinderGeometry(r, r2, l, 18).rotateZ(-Math.PI / 2), box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z), ball = (r: number) => new THREE.SphereGeometry(r, 20, 14);
    const fins = (x: number, y: number, s: number, z = 0) => { add(box(s, s * 1.9, 0.02), dark, x, y, z); add(box(s, 0.02, s * 1.9), dark, x, y, z); };
    if (slot === 'missile' && id === 'rocket-pods') {
      add(box(0.3, 0.14, 0.06), dark, 0, -0.05); add(rod(0.17, 0.85), armour, 0, -0.27); add(rod(0.175, 0.06), dark, 0.42, -0.27);
      for (let i = 0; i < 6; i++) add(rod(0.038, 0.04), hot, 0.45, -0.27 + Math.sin(i * 1.047) * 0.1, Math.cos(i * 1.047) * 0.1);
    } else if (slot === 'missile') {
      add(box(0.4, 0.12, 0.05), dark, 0, -0.05); for (const z of [-0.12, 0.12]) { add(rod(0.06, 1), white, 0, -0.19, z); add(rod(0.004, 0.2, 0.06), hot, 0.6, -0.19, z); fins(-0.4, -0.19, 0.13, z); }
    } else if (slot === 'torpedo') {
      add(box(0.4, 0.14, 0.08), dark, 0, -0.05); add(rod(0.125, 1.05), dark, 0, -0.24); add(rod(0.132, 0.1), hot, 0.28, -0.24); add(rod(0.132, 0.05), hot, 0.1, -0.24); add(ball(0.125), id === 'ion-torpedoes' ? this.glow(0x57c7ff) : hot, 0.52, -0.24); fins(-0.46, -0.24, 0.16);
    } else if (slot === 'cannon') {
      const long = id === 'heavy-laser-cannon', ion = id === 'ion-cannon';
      add(box(0.6, 0.2, 0.2), dark, -0.1, -0.09); add(rod(0.055, long ? 1.9 : 1.25), steel, (long ? 0.95 : 0.65), -0.11); add(rod(0.068, 0.07), hot, long ? 1.9 : 1.28, -0.11);
      if (id === 'autocannon') add(rod(0.055, 1.25), steel, 0.65, -0.24), add(rod(0.068, 0.07), hot, 1.28, -0.24);
      if (ion) for (let i = 0; i < 4; i++) add(new THREE.TorusGeometry(0.095, 0.025, 8, 20).rotateY(Math.PI / 2), this.glow(0x57c7ff), 0.4 + i * 0.19, -0.11);
    } else if (slot === 'device') {
      add(box(0.22, 0.12, 0.1), dark, 0, -0.05);
      if (id === 'proximity-mine') { add(ball(0.17), dark, 0, -0.26); for (let i = 0; i < 8; i++) { const a = i * 0.785, o = add(rod(0.02, 0.13), steel, Math.cos(a) * 0.2, -0.26, Math.sin(a) * 0.2); o.rotation.y = -a; } add(new THREE.TorusGeometry(0.172, 0.018, 8, 28).rotateX(Math.PI / 2), this.glow(0xff4a3a), 0, -0.26); }
      else { add(ball(0.19), steel, 0, -0.27); add(new THREE.TorusGeometry(0.19, 0.028, 8, 28).rotateX(Math.PI / 2), hot, 0, -0.27); }
    } else if (slot === 'droid') {
      const c = this.glow(id === 'repair-droid' ? 0x7cf0c5 : id === 'nav-droid' ? 0xffd166 : 0x57c7ff);
      add(new THREE.CylinderGeometry(0.2, 0.21, 0.12, 24), dark, 0, 0.05); add(new THREE.SphereGeometry(0.19, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), white, 0, 0.11); add(new THREE.CylinderGeometry(0.195, 0.195, 0.03, 24), c, 0, 0.12); add(ball(0.045), c, 0.15, 0.2); add(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), steel, -0.06, 0.34, 0.06);
    } else if (slot === 'sensor') {
      add(new THREE.CylinderGeometry(0.05, 0.08, 0.16, 12), steel, 0, 0.07); const d = add(new THREE.SphereGeometry(0.17, 20, 8, 0, Math.PI * 2, 0, 1), white, 0, 0.03); d.rotation.z = Math.PI - 0.9; d.position.set(0.06, 0.34, 0); add(ball(0.04), hot, 0.1, 0.26);
    } else if (slot === 'gunner' || slot === 'turret') {
      add(new THREE.CylinderGeometry(0.22, 0.26, 0.1, 24), dark, 0, 0.05); add(new THREE.SphereGeometry(0.2, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), armour, 0, 0.1); for (const z of [-0.08, 0.08]) { add(rod(0.028, 0.6), steel, -0.42, 0.2, z); add(rod(0.04, 0.06), hot, -0.72, 0.2, z); }
    } else if (id === 'hull-plating') {
      for (const i of [0, 1, 2]) { add(box(0.34, 0.05, 0.42), armour, 0.36 - i * 0.37, 0.03); add(box(0.03, 0.055, 0.34), hot, 0.55 - i * 0.37, 0.032); }
    } else if (id === 'shield-booster') {
      add(new THREE.CylinderGeometry(0.1, 0.15, 0.16, 16), dark, 0, 0.07); add(new THREE.TorusGeometry(0.19, 0.03, 10, 36).rotateX(Math.PI / 2), this.glow(0x57c7ff), 0, 0.2); add(ball(0.08), this.glow(0x57c7ff), 0, 0.2);
    } else {
      for (const i of [0, 1, 2]) for (const j of [0, 1]) add(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 6), black, 0.3 - i * 0.28 - j * 0.14, 0.025, j * 0.25 - 0.12); add(box(0.7, 0.05, 0.02), this.glow(0xb79cff), 0, 0.035, 0.005);
    }
    g.scale.setScalar(0.8);
    return g;
  }

  private burst(a: Actor, p: THREE.Vector3, color: number, low: boolean) {
    if (this.calm) return;
    const n = 50, v = new Float32Array(n * 3), pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const t = Math.random() * 6.283, k = 0.5 + Math.random() * 1.8; v.set([Math.cos(t) * k, (low ? -1 : 1) * (0.3 + Math.random() * 1.3), Math.sin(t) * k], i * 3); pos.set([p.x, p.y, p.z], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const o = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(0xfff0c8).multiplyScalar(3), size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.87, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    ring.position.copy(p); o.frustumCulled = false;
    a.hull.add(o, ring);
    this.bursts.push({ o, v, ring, t: 0 });
  }

  override close() {
    super.close();
    for (const a of this.actors) this.drop(a);
    this.actors = []; this.bursts = []; this.slot = null; this.shield = 2;
  }
  private drop(a: Actor) { for (const m of a.mods.values()) this.scrap(m.g); a.g.removeFromParent(); }

  protected spot(slot: string, v: THREE.Vector3) {
    const a = this.actors.find((x) => x.to === 0), m = a?.places.get(slot as Bolt);
    if (this.slot || !a || Math.abs(a.at) > 0.02 || !m) return null;
    // Of a pair, the one nearer the camera.
    const one = m.p.map((p) => p.clone().applyMatrix4(a.hull.matrixWorld)).sort((x, y) => x.distanceTo(this.camera.position) - y.distanceTo(this.camera.position))[0];
    return v.copy(one);
  }

  protected frame(t: number, dt: number, first: boolean) {
    const ease = 1 - Math.exp(-dt * (this.calm ? 50 : 4)), on = this.actors.find((a) => a.to === 0);
    const at = this.slot && on?.places.get(this.slot);
    if (at && !this.held) this.yaw += wrap(at.turn - this.yaw) * ease;
    else if (!this.held) { this.yaw += this.speed * dt; this.speed *= Math.exp(-dt * 2.4); }
    this.rev = Math.max(0, this.rev - dt * 0.8);
    this.actors = this.actors.filter((a) => {
      const left = a.to - a.at, step = dt / 1.05;
      a.at = this.calm || Math.abs(left) <= step ? a.to : a.at + Math.sign(left) * step;
      if (a.to && a.at === a.to) { this.drop(a); return false; }
      // In flight it leans into the turn, and settles as it lands. How far along the flight, slow near the pad.
      const k = Math.abs(a.at), far = k * k * (3 - 2 * k), side = Math.sign(a.at);
      const rest = a.high / 2 - 0.3, hover = this.calm ? 0 : Math.sin(t / 900) * 0.045;
      a.g.position.set(side * far * AWAY, rest + 0.35 + hover + far * 4.5, -far * 5);
      a.g.rotation.set(0, 0, -side * Math.sin(k * Math.PI) * 0.5);
      a.hull.rotation.set(0, 0, 0);
      const tilt = a.to === 0 ? this.pitch * (1 - far) : 0, yaw = a.to === 0 ? this.yaw * (1 - far) + FRONT * far : a.hull.userData.yaw ?? FRONT;
      a.hull.rotation.y = yaw - Math.PI / 2; a.hull.userData.yaw = yaw;
      a.g.rotation.x = tilt;
      const burn = 0.42 + k * 0.8 + this.rev * (a.to === 0 ? 0.9 : 0);
      for (const [i, e] of a.engines.entries()) e.scale.setScalar(e.userData.base * burn * (this.calm ? 1 : 0.94 + Math.sin(t / 31 + i * 2) * 0.06));
      for (const [b, m] of a.mods) {
        if (m.t >= 1) continue;
        m.t = Math.min(1, m.t + dt / 0.5);
        const pl = a.places.get(b)!, low = !!MOUNTS[pl.slot]?.[0].low;
        m.g.forEach((g, i) => g.position.copy(pl.p[i]).add(new THREE.Vector3(0, (low ? -1 : 1) * (1 - m.t ** 3) * 1.6, 0)));
        if (m.t === 1) { pl.p.forEach((p) => this.burst(a, p, SLOT_TINT[pl.slot] ?? 0x57c7ff, low)); if (m.id === 'shield-booster') this.shield = 0; }
      }
      return true;
    });
    this.shield += dt / 1.1;
    this.bubble.visible = this.shield < 1 && !!on;
    if (on && this.bubble.visible) { this.bubble.position.copy(on.g.position); this.bubble.scale.set(3.1, 1.7, 3.1); (this.bubble.material as THREE.ShaderMaterial).uniforms.k.value = this.shield; }
    this.bursts = this.bursts.filter((b) => {
      b.t += dt;
      const p = b.o.geometry.getAttribute('position') as THREE.BufferAttribute, k = Math.max(0, 1 - b.t / 0.8);
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + b.v[i * 3] * dt * k, p.getY(i) + (b.v[i * 3 + 1] * k - b.t) * dt, p.getZ(i) + b.v[i * 3 + 2] * dt * k);
      p.needsUpdate = true;
      (b.o.material as THREE.PointsMaterial).opacity = (b.ring.material as THREE.MeshBasicMaterial).opacity = k;
      b.ring.scale.setScalar(0.1 + b.t * 1.7);
      if (k > 0) return true;
      for (const o of [b.o, b.ring]) { o.removeFromParent(); o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
      return false;
    });

    const s = first ? 1 : 1 - Math.exp(-dt * (this.calm ? 50 : 3.8)), { w, h, free } = this.centre(s);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), th = tv * w / h, share = Math.max(0.28, free / h);
    let d = Math.max(2.75 / th, 1.4 / (tv * share)), rise = 0.3;
    const aim = new THREE.Vector3(0, 0.3, 0);
    if (at && on) { on.hull.updateWorldMatrix(true, false); aim.copy(at.p[0]).lerp(at.p[at.p.length - 1], at.p.length > 1 ? 0.35 : 0).applyMatrix4(on.hull.matrixWorld); d *= 0.72; rise = MOUNTS[at.slot]?.[0].low ? 0.02 : 0.5; }
    this.pos.lerp(new THREE.Vector3(0, aim.y + d * rise, d), s);
    this.look.lerp(aim, s);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }
}

let made: Flightline | null = null;
export const flightline = () => (made ??= new Flightline());
