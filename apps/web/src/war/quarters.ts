// Forces, Crew in 3D: one person at a time on a lit platform. They walk on, turn as you drag, wear their kit and react to
// what you give them; a flick brings the next one. No rules: it draws who it is given. Built on first use and kept.
import * as THREE from 'three';
import type { ClassId, GearId } from '@xw/ground';
import { loadCrew, spawnCrew, type CrewMember } from '../crewAsset';
import { CLASS_COLOR, loadSoldiers, Trooper } from '../ground/trooper';
import { neatPilot } from './crewTrim';
import { Stage3D, wrap } from './stage3d';

export type CrewSlot = 'initiative' | 'talent-0' | 'talent-1' | 'training' | 'pack' | 'gun';
/** `cls`: a soldier of that role; without it, a pilot. `hurt`: in the med bay. */
export interface Person { key: string; female: boolean; cls?: ClassId; gear?: GearId[]; suit?: number; skin?: number; hurt?: boolean }
export type Cheer = 'train' | 'pack-pouch' | 'pack' | 'gun' | 'join';

interface Actor { p: Person; g: THREE.Group; man: Trooper | CrewMember; x: number; to: number; turned: number; gone: boolean }
/** Where each slot is on the body (x left, y up, z ahead), and the way to turn to show it. */
const SPOT: Record<CrewSlot, { at: [number, number, number]; turn: number }> = {
  initiative: { at: [0, 1.62, 0.1], turn: 0.15 }, training: { at: [0, 1.68, 0.12], turn: 0.15 }, 'talent-0': { at: [-0.13, 1.3, 0.12], turn: 0.4 }, 'talent-1': { at: [0.13, 1.3, 0.12], turn: -0.25 },
  pack: { at: [0.23, 1.0, 0.04], turn: -0.75 }, gun: { at: [-0.05, 1.12, 0.3], turn: -0.5 },
};
const FRONT = 0.12;

class Quarters extends Stage3D {
  private actors: Actor[] = [];
  private want: { p: Person | null; dir: number } = { p: null, dir: 1 };
  private slot: CrewSlot | null = null;
  private ready = false;
  /** How far to the side is out of sight. */
  private wings = 2.6;
  private pos = new THREE.Vector3(0, 1.3, 6);
  private at = new THREE.Vector3(0, 1, 0);
  private glow = new THREE.Color(0x57c7ff);
  private ring = new THREE.MeshBasicMaterial();
  private halo = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  private rim = new THREE.SpotLight(0x57c7ff, 40, 12, 0.7, 0.8);
  /** The light that runs up the body when something is learned or fitted: 0 to 1, then over. */
  private wave = 2;
  private hoop: THREE.Mesh;
  private sparks: THREE.Points;
  private timers: number[] = [];

  constructor() {
    super(new THREE.PerspectiveCamera(28, 1, 0.1, 60), { hint: 'Calling the crew…', cls: 'cr-screen', ratio: 1.75, background: 0x05080f, light: 0.45, bloom: [0.35, 0.5] });
    this.yaw = FRONT;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.fog = new THREE.Fog(0x05080f, 7, 17);
    this.room();
    this.hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 64, 1, true), this.halo);
    this.hoop.visible = false;
    const n = 60, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => { const a = (i - (i % 3)) * 2.4, k = 0.35 + ((i - (i % 3)) % 7) * 0.05; return i % 3 === 0 ? Math.cos(a) * k : i % 3 === 1 ? ((i * 0.618) % 1) * 1.6 : Math.sin(a) * k; }), 3));
    this.sparks = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.022, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sparks.visible = false;
    this.scene.add(this.hoop, this.sparks);

    this.hands({ turn: 0.011, flick: () => !this.slot, tap: () => this.greet() });
    void Promise.allSettled([loadCrew(), loadSoldiers()]).then(() => {
      this.ready = true;
      this.loaded();
      this.show(this.want.p, this.slot, this.want.dir);
    });
  }

  /** A dark ready room: a lit platform, ribs of light behind it, a floor that catches them. */
  private room() {
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); this.scene.add(o); return o; };
    const steel = new THREE.MeshStandardMaterial({ color: 0x29323e, roughness: 0.45, metalness: 0.8 }), dark = new THREE.MeshStandardMaterial({ color: 0x10161e, roughness: 0.38, metalness: 0.7 }), lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7fc4f0).multiplyScalar(1.3) });
    add(new THREE.CircleGeometry(16, 48).rotateX(-Math.PI / 2), dark, 0, -0.12, 0).receiveShadow = true;
    add(new THREE.CylinderGeometry(0.86, 0.95, 0.12, 64), steel, 0, -0.06, 0).receiveShadow = true;
    add(new THREE.TorusGeometry(0.88, 0.012, 8, 96).rotateX(Math.PI / 2), this.ring, 0, 0, 0);
    add(new THREE.TorusGeometry(1.35, 0.008, 8, 96).rotateX(Math.PI / 2), this.ring, 0, -0.115, 0);
    for (let i = -5; i <= 5; i++) {
      const a = i * 0.27, x = Math.sin(a) * 7, z = -Math.cos(a) * 7 + 1.5;
      const rib = add(new THREE.BoxGeometry(0.5, 6, 0.5), steel, x, 2.6, z); rib.rotation.y = -a;
      const panel = add(new THREE.BoxGeometry(1.5, 6, 0.1), dark, Math.sin(a + 0.135) * 7.2, 2.6, -Math.cos(a + 0.135) * 7.2 + 1.5); panel.rotation.y = -a - 0.135;
      const strip = add(new THREE.BoxGeometry(0.035, 3.4, 0.03), lamp, Math.sin(a) * 6.72, 1.9, -Math.cos(a) * 6.72 + 1.5); strip.rotation.y = -a;
    }
    const key = new THREE.SpotLight(0xfff1de, 75, 14, 0.42, 0.7);
    key.position.set(2.2, 4.4, 3.6); key.target.position.set(0, 0.9, 0); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    this.rim.position.set(-2.4, 2.8, -2.6); this.rim.target.position.set(0, 1.1, 0);
    const fill = new THREE.DirectionalLight(0x7fa9ff, 0.7); fill.position.set(-4, 2, 5);
    this.scene.add(key, key.target, this.rim, this.rim.target, fill, new THREE.HemisphereLight(0x9ebcff, 0x0c1118, 0.5));
  }

  /** Who is on the platform (null: nobody), and which slot is open. `dir`: the side a new one comes from. */
  show(p: Person | null, slot: CrewSlot | null, dir = 1) {
    this.want = { p, dir };
    if (slot !== this.slot) { this.speed = 0; if (!slot) this.yaw = wrap(this.yaw); }
    this.slot = slot;
    if (!this.ready) return;
    const now = this.actors.find((a) => !a.gone);
    if (now?.p.key === p?.key) {
      if (now && p) { now.p = p; if (now.man instanceof Trooper) now.man.wear(p.gear ?? []); }
      return;
    }
    if (now) { now.gone = true; now.to = -dir * this.wings; }
    this.clearTimers();
    if (!p) return;
    let man: Trooper | CrewMember | null;
    if (p.cls) { man = Trooper.make(p.cls, 'p1', p.female); man.wear(p.gear ?? []); }
    else man = spawnCrew(p.female ? 'pilot_f' : 'pilot_m', { tint: p.suit });
    if (man && !(man instanceof Trooper)) { neatPilot(man); if (p.skin !== undefined) man.setSkin(p.skin); }
    if (!man) return;
    man.traverse((o) => { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; });
    const g = new THREE.Group();
    g.add(man);
    this.scene.add(g);
    this.yaw = FRONT; this.speed = 0;
    this.actors.push({ p, g, man, x: this.calm ? 0 : dir * this.wings, to: 0, turned: 0, gone: false });
  }

  override close() {
    super.close(); this.clearTimers();
    for (const a of this.actors) this.drop(a);
    this.actors = [];
  }
  private drop(a: Actor) { a.man.dispose(); a.g.removeFromParent(); }
  private clearTimers() { this.timers.forEach(clearTimeout); this.timers = []; }
  private later(ms: number, f: () => void) { this.timers.push(window.setTimeout(f, ms)); }

  /** Tapped: they answer. */
  private greet() {
    const a = this.actors.find((x) => !x.gone);
    if (!a || a.x !== a.to || a.p.hurt || this.calm) return;
    if (a.man instanceof Trooper) a.man.act('signal');
    else { const m = a.man; m.play('talk'); this.later(2600, () => m.play('idle')); }
  }

  /** What they do about something new. */
  cheer(what: Cheer) {
    this.wave = 0;
    const a = this.actors.find((x) => !x.gone);
    if (!a || this.calm) return;
    if (!(a.man instanceof Trooper)) { const m = a.man; m.play('talk'); this.later(2600, () => m.play('idle')); return; }
    const m = a.man, shoot = (n: number) => { m.pose = 'aim'; for (let i = 0; i < n; i++) this.later(520 + i * 260, () => m.kick()); this.later(700 + n * 260, () => { m.pose = 'ready'; }); };
    if (what === 'train') shoot(3);
    else if (what === 'gun') { const { end } = m.act('reload'); this.later(end, () => shoot(1)); }
    else if (what === 'pack-pouch') m.toss();
    else m.act('signal');
  }

  private aim(k: number) {
    const { w, h, free: room } = this.centre(k), free = Math.max(120, room);
    // Head to toe where there is room, from the knees or the waist up where there is not.
    let span = free > 330 ? 2.02 : free > 250 ? 1.5 : 1.12, y = 1.86 - span / 2;
    if (this.slot) { span = Math.min(span, free > 330 ? 1.35 : 0.98); y = 1.9 - span / 2; }
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), d = Math.max((span / 2) / (tv * free / h), 0.42 / (tv * w / h));
    this.wings = tv * (w / h) * d + 0.6;
    this.pos.lerp(new THREE.Vector3(0, y + d * 0.07, d), k);
    this.at.lerp(new THREE.Vector3(0, y, 0), k);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.at);
  }

  protected spot(slot: string, v: THREE.Vector3) {
    const a = this.actors.find((x) => !x.gone);
    if (this.slot || !a || Math.abs(a.x) > 0.05) return null;
    return slot === 'gun' && a.man instanceof Trooper ? v.copy(a.man.hands()) : v.set(...SPOT[slot as CrewSlot].at).applyMatrix4(a.g.matrixWorld);
  }

  private move(dt: number) {
    const ease = 1 - Math.exp(-dt * (this.calm ? 50 : 5)), on = this.actors.find((a) => !a.gone);
    if (this.slot && !this.held) this.yaw += wrap(SPOT[this.slot].turn - this.yaw) * ease;
    else if (!this.held) { this.yaw += this.speed * dt; this.speed *= Math.exp(-dt * 2.6); }
    this.actors = this.actors.filter((a) => {
      const left = a.to - a.x, going = left !== 0, soldier = a.man instanceof Trooper, pace = soldier ? 3.6 : 2.6;
      if (going) a.x = this.calm || Math.abs(left) <= pace * dt ? a.to : a.x + Math.sign(left) * pace * dt;
      if (a.gone && a.x === a.to) { this.drop(a); return false; }
      if (a.man instanceof Trooper) a.man.walk(going ? pace : 0); else { a.man.setWalkSpeed(pace); if (going) a.man.play('walk', 0.15); else if (a.man.clip === 'walk') a.man.play('idle'); }
      // They face the way they walk, then turn to you.
      a.turned += ((going ? 0 : 1) - a.turned) * (1 - Math.exp(-dt * (this.calm ? 50 : 7)));
      const side = Math.sign(left || -a.to || 1) * Math.PI / 2;
      if (going) a.g.rotation.y = side; else a.g.rotation.y += wrap(this.yaw - a.g.rotation.y) * (a.turned > 0.98 ? 1 : 1 - Math.exp(-dt * 9));
      a.g.position.set(a.x, Math.abs(a.x) < 0.86 ? 0 : -0.12, 0);
      a.g.updateMatrixWorld(true);
      a.man.update(this.calm && a.turned > 0.99 && !going ? 0 : dt);
      return true;
    });
    const p = on?.p;
    this.glow.lerp(new THREE.Color(p?.hurt ? 0xff6b5a : p?.cls ? CLASS_COLOR[p.cls] ?? 0x57c7ff : 0x57c7ff), ease);
    this.ring.color.copy(this.glow).multiplyScalar(1.8);
    this.rim.color.copy(this.glow);
    this.wave += dt / 0.9;
    const k = this.wave, live = k < 1;
    this.hoop.visible = this.sparks.visible = live;
    this.rim.intensity = 40 + (live ? 160 * (1 - k) : 0);
    if (live) {
      this.hoop.position.y = k * 2; this.halo.color.copy(this.glow).multiplyScalar(1.6 * (1 - k));
      this.sparks.position.y = k * 0.9; this.sparks.rotation.y = k * 1.5; (this.sparks.material as THREE.PointsMaterial).color.copy(this.glow).multiplyScalar(3); (this.sparks.material as THREE.PointsMaterial).opacity = 1 - k;
    }
  }

  protected frame(_t: number, dt: number, first: boolean) {
    this.move(dt);
    this.aim(first ? 1 : 1 - Math.exp(-dt * (this.calm ? 50 : 4.5)));
  }
}

let made: Quarters | null = null;
export const quarters = () => (made ??= new Quarters());
