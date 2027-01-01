// Forces, Med bay in 3D: three healing beds in a row, whoever is in them, the medic on their rounds, and the wall where the
// lost are remembered. No rules: it draws what it is given. Built on first use and kept.
import * as THREE from 'three';
import type { ClassId } from '@xw/ground';
import { loadCrew, spawnCrew, type CrewId, type CrewMember } from '../crewAsset';
import { loadSoldiers, Trooper } from '../ground/trooper';
import { Stage3D } from './stage3d';

/** `cls`: a soldier of that role, who walks in wearing its armour. `turns`: until they are up again. */
export interface Patient { key: string; female: boolean; skin: number; cls?: ClassId; turns: number }
/** Everyone, the bed looked at from close by, or the wall. */
export type WardView = 'all' | 'wall' | number;

interface Bed {
  g: THREE.Group; canopy: THREE.Group; ribs: THREE.Mesh[]; glass: THREE.Mesh; scan: THREE.Mesh; strip: THREE.MeshBasicMaterial; lamp: THREE.PointLight;
  screen: CanvasRenderingContext2D; shown: THREE.CanvasTexture; who: Patient | null; body: CrewMember | null;
  /** 0 open, 1 shut. */ shut: number; /** Light that bursts as they lie down: 1, fading. */ burst: number;
}
/** Someone on their feet, and the corners they still have to walk round. */
interface Walker { man: Trooper | CrewMember; path: THREE.Vector3[]; pace: number; face: number; then?: () => void }
const TOP = 0.7, GAP = 1.5, AISLE = 1.75, WALL = -3.3, HEAL = new THREE.Color(0x45e8c6), IDLE = new THREE.Color(0x3d7fb0);
const placeOf = (i: number) => new THREE.Vector3((i % 3 - 1) * GAP, 0, Math.floor(i / 3) * 3.4);

/** Models without some of their pieces, or with those in cloth of their own. `off` is given each loose piece's corners and a triangle's middle, in metres, standing. */
const trimmed = new Map<string, THREE.BufferGeometry>();
function trim(man: CrewMember, off: (piece: THREE.Box3, mid: THREE.Vector3) => boolean, cloth?: THREE.Material) {
  man.template.scene.updateMatrixWorld(true);
  const own = new Map<string, THREE.SkinnedMesh>();
  man.template.scene.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) own.set((m.material as THREE.Material).name, m); });
  man.traverse((o) => {
    const m = o as THREE.SkinnedMesh, from = m.isSkinnedMesh && m !== man.suit ? [...own.values()].find((x) => x.geometry === m.geometry) : undefined;
    if (!from) return;
    let g = trimmed.get(man.crewId);
    if (!g) {
      const old = from.geometry, ix = old.index!, at = Array.from({ length: old.attributes.position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(old.attributes.position, i).applyMatrix4(from.matrixWorld));
      // Loose pieces: triangles joined by a corner in the same place.
      const up = at.map((_, i) => i), root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, first = new Map<string, number>(), box = new Map<number, THREE.Box3>();
      at.forEach((v, i) => { const k = v.toArray().map((x) => x.toFixed(3)).join(); if (first.has(k)) up[root(i)] = root(first.get(k)!); else first.set(k, i); });
      for (let i = 0; i < ix.count; i += 3) { up[root(ix.getX(i))] = root(ix.getX(i + 1)); up[root(ix.getX(i + 1))] = root(ix.getX(i + 2)); }
      at.forEach((v, i) => { const r = root(i); if (!box.has(r)) box.set(r, new THREE.Box3()); box.get(r)!.expandByPoint(v); });
      const keep: number[] = [], rest: number[] = [], mid = new THREE.Vector3();
      for (let i = 0; i < ix.count; i += 3) { const t = [0, 1, 2].map((k) => ix.getX(i + k)); mid.copy(at[t[0]]).add(at[t[1]]).add(at[t[2]]).divideScalar(3); (off(box.get(root(t[0]))!, mid) ? rest : keep).push(...t); }
      g = new THREE.BufferGeometry(); g.attributes = old.attributes; g.setIndex(cloth ? [...keep, ...rest] : keep); if (cloth) { g.addGroup(0, keep.length, 0); g.addGroup(keep.length, rest.length, 1); } g.boundingSphere = old.boundingSphere; g.boundingBox = old.boundingBox;
      trimmed.set(man.crewId, g);
    }
    m.geometry = g;
    if (cloth) m.material = [m.material as THREE.Material, cloth];
  });
}
/** Off duty: no ear defenders (two cups and a band) and no reflective strips. */
const gear = (b: THREE.Box3) => (b.max.z - b.min.z < 0.03 && b.max.x - b.min.x > 0.15) || (b.min.y > 1.38 && b.max.y < 1.5 && (b.min.x > 0.08 || b.max.x < -0.08)) || (b.max.y - b.min.y < 0.1 && b.max.y < 1.25);
/** The medic's suit has no shoulders of its own: the skin there is coloured as cloth. */
const shoulders = (b: THREE.Box3, mid: THREE.Vector3) => b.min.y > 1.28 && b.max.y > 1.6 && mid.y < 1.4 && Math.abs(mid.x) > 0.085;

class Ward extends Stage3D {
  private beds: Bed[] = [];
  private want: (Patient | null)[] = [];
  private looking: WardView = 'all';
  private ready = false;
  private medic: Walker | null = null;
  private comer: (Walker & { bed: number }) | null = null;
  private pos = new THREE.Vector3(0, 4, 8);
  private at = new THREE.Vector3(0, 0.7, 0);
  private names: CanvasRenderingContext2D;
  private plaque: THREE.CanvasTexture;
  private engraved = '-';
  private tick = 0;
  /** A bed was pressed. */
  onBed: (i: number) => void = () => {};
  private steel = new THREE.MeshStandardMaterial({ color: 0x5f7388, roughness: 0.35, metalness: 0.55 });
  private dark = new THREE.MeshStandardMaterial({ color: 0x17222d, roughness: 0.45, metalness: 0.6 });
  private sheet = new THREE.MeshStandardMaterial({ color: 0x6f8799, roughness: 0.9 });

  constructor() {
    super(new THREE.PerspectiveCamera(30, 1, 0.1, 60), { hint: 'Opening the med bay…', cls: 'md-screen', ratio: 1.75, background: 0x050b11, light: 0.5, bloom: [0.3, 0.45] });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.fog = new THREE.Fog(0x050b11, 11, 24);
    const c = document.createElement('canvas'); c.width = 1024; c.height = 420;
    this.names = c.getContext('2d')!; this.plaque = new THREE.CanvasTexture(c); this.plaque.colorSpace = THREE.SRGBColorSpace;
    this.room();
    this.hands({ turn: 0.005, flick: () => typeof this.looking === 'number', tap: (e) => this.press(e) });
    void Promise.allSettled([loadCrew(), loadSoldiers()]).then(() => {
      this.ready = true; this.loaded();
      const man = spawnCrew('medic');
      if (man) { trim(man, shoulders, new THREE.MeshStandardMaterial({ color: 0xdcdcd6, roughness: 0.9 })); this.dress(man); man.position.set(GAP / 2, 0, 0.3); this.scene.add(man); this.medic = { man, path: [], pace: 1.3, face: -0.5 }; }
      this.show(this.want, this.looking);
    });
  }
  private dress(o: THREE.Object3D) { o.traverse((x) => { x.castShadow = true; x.receiveShadow = true; x.frustumCulled = false; }); }

  private room() {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.receiveShadow = true; this.scene.add(o); return o; };
    const floor = new THREE.MeshStandardMaterial({ color: 0x1b2833, roughness: 0.3, metalness: 0.5 }), panel = new THREE.MeshStandardMaterial({ color: 0x33475a, roughness: 0.55, metalness: 0.35 });
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9fe9ff).multiplyScalar(1.25) }), line = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x45e8c6).multiplyScalar(0.7) });
    add(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), floor, 0, 0, 0);
    for (const x of [-2.25, -0.75, 0.75, 2.25]) add(new THREE.BoxGeometry(0.02, 0.004, 3), line, x, 0.003, -0.2);
    for (let x = -4; x <= 4; x++) {
      add(new THREE.BoxGeometry(1.44, 4.4, 0.14), panel, x * 1.5, 2.2, WALL);
      add(new THREE.BoxGeometry(1.44, 0.03, 0.02), lamp, x * 1.5, 1.28, WALL + 0.08);
      add(new THREE.BoxGeometry(1.44, 0.5, 0.24), this.dark, x * 1.5, 0.25, WALL + 0.06);
    }
    add(new THREE.BoxGeometry(3.66, 1.62, 0.06), this.dark, 0, 2.42, WALL + 0.1);
    add(new THREE.PlaneGeometry(3.56, 1.46), new THREE.MeshBasicMaterial({ map: this.plaque }), 0, 2.42, WALL + 0.14);
    // Store cupboards either side, with lit shelves.
    for (const s of [-1, 1]) { add(new THREE.BoxGeometry(1.5, 2.2, 0.7), panel, s * 3.55, 1.1, WALL + 0.45); for (const y of [0.7, 1.25, 1.8]) add(new THREE.BoxGeometry(1.2, 0.025, 0.02), lamp, s * 3.55, y, WALL + 0.81); }
    const key = new THREE.SpotLight(0xf4fbff, 105, 18, 0.62, 0.8);
    key.position.set(2.4, 6.6, 3.4); key.target.position.set(0, 0.4, 0); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    const fill = new THREE.DirectionalLight(0x8fd8ff, 0.5); fill.position.set(-5, 4, 4);
    this.scene.add(key, key.target, fill, new THREE.HemisphereLight(0xbfe6ff, 0x0c1a20, 0.55));
  }

  private make(i: number): Bed {
    const g = new THREE.Group(), box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, into: THREE.Object3D = g) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; into.add(o); return o; };
    g.position.copy(placeOf(i));
    const strip = new THREE.MeshBasicMaterial();
    box(0.62, 0.36, 1.7, this.dark, 0, 0.18, 0); box(0.98, 0.2, 2.16, this.steel, 0, 0.46, 0); box(0.86, 0.12, 2.02, this.sheet, 0, 0.62, 0); box(0.5, 0.07, 0.3, this.sheet, 0, 0.69, -0.82);
    for (const s of [-1, 1]) box(0.02, 0.03, 2.1, strip, s * 0.495, 0.47, 0);
    box(0.9, 0.03, 0.02, strip, 0, 0.47, 1.085);
    box(0.98, 0.62, 0.12, this.steel, 0, 0.72, -1.12);
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const shown = new THREE.CanvasTexture(c); shown.colorSpace = THREE.SRGBColorSpace;
    const mon = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.42), new THREE.MeshBasicMaterial({ map: shown })); mon.position.set(0, 1.46, -1.1); mon.rotation.x = -0.12;
    const back = box(0.92, 0.5, 0.05, this.dark, 0, 1.46, -1.135); back.rotation.x = -0.12;
    g.add(mon);
    const canopy = new THREE.Group(); canopy.position.y = 0.56; g.add(canopy);
    const rib = new THREE.TorusGeometry(0.5, 0.016, 8, 40, Math.PI), ribs = Array.from({ length: 5 }, () => { const o = new THREE.Mesh(rib, this.steel); o.castShadow = true; canopy.add(o); return o; });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.49, 2, 40, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xa8f5ea, transparent: true, opacity: 0.09, roughness: 0.08, metalness: 0.3, side: THREE.DoubleSide, depthWrite: false }));
    const scan = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.012, 8, 48, Math.PI), new THREE.MeshBasicMaterial({ color: HEAL.clone().multiplyScalar(2.2) }));
    canopy.add(glass, scan);
    const lamp = new THREE.PointLight(HEAL, 0, 2.6, 1.6); lamp.position.set(0, 1.3, 0.1); g.add(lamp);
    this.scene.add(g);
    return { g, canopy, ribs, glass, scan, strip, lamp, screen: c.getContext('2d')!, shown, who: null, body: null, shut: 0, burst: 0 };
  }

  /** Who is in each bed, and what to look at. `lost`: the names on the wall. */
  show(list: (Patient | null)[], looking: WardView, lost?: string[]) {
    if (looking !== this.looking) { this.yaw = 0; this.speed = 0; }
    this.want = list; this.looking = looking;
    if (lost && lost.join() !== this.engraved) { this.engraved = lost.join(); this.engrave(lost); }
    while (this.beds.length < list.length) this.beds.push(this.make(this.beds.length));
    while (this.beds.length > Math.max(3, list.length)) { const b = this.beds.pop()!; this.clear(b); b.g.removeFromParent(); }
    if (!this.ready) return;
    list.forEach((p, i) => {
      const b = this.beds[i];
      if (b.who?.key === p?.key) { b.who = p; return; }
      if (this.comer?.bed === i) this.seat();
      this.clear(b); b.who = p;
      if (p) { this.lay(b); b.shut = 1; }
    });
    if (typeof looking === 'number') this.round(looking);
  }
  /** As `show`, but the new one in bed `i` walks in first. */
  admit(i: number, p: Patient, list: (Patient | null)[]) {
    if (!this.ready || this.calm || !p.cls) { this.show(list, this.looking); if (this.beds[i]) this.beds[i].burst = 1; return; }
    this.seat();
    this.show(list.map((x, k) => (k === i ? null : x)), this.looking);
    this.want = list;
    const b = this.beds[i], man = Trooper.make(p.cls, 'p1', p.female), at = placeOf(i), from = Math.sign(at.x || 1) * 4.2;
    b.who = p; this.dress(man); man.position.set(from, 0, at.z + AISLE); this.scene.add(man);
    this.comer = { man, bed: i, pace: 3.4, face: Math.PI, path: [new THREE.Vector3(at.x, 0, at.z + AISLE), new THREE.Vector3(at.x, 0, at.z + 1.3)], then: () => this.seat() };
    this.round(i);
  }
  /** Whoever was walking in is in bed now. */
  private seat() {
    const c = this.comer;
    if (!c) return;
    this.comer = null; c.man.dispose(); c.man.removeFromParent();
    const b = this.beds[c.bed];
    if (b?.who && !b.body) { this.lay(b); b.burst = 1; }
  }
  private lay(b: Bed) {
    const p = b.who!, id: CrewId = p.female ? 'deck_b' : 'patient', man = spawnCrew(id, { clip: 'lie', tint: p.cls ? 0x49606f : 0x35507c });
    if (!man) return;
    if (p.female) trim(man, gear);
    man.setSkin(p.skin); this.dress(man); man.position.set(0, TOP - 0.02, 0); b.g.add(man); b.body = man;
  }
  private clear(b: Bed) { b.body?.dispose(); b.body?.removeFromParent(); b.body = null; b.who = null; }
  /** Send the medic to the side of a bed, by way of the aisle. */
  private round(i: number) {
    const m = this.medic, at = placeOf(i), side = i % 3 === 2 ? -1 : 1, to = new THREE.Vector3(at.x + side * GAP / 2, 0, at.z - 0.1);
    if (!m) return;
    m.face = -side * Math.PI / 2;
    const now = m.man.position, end = m.path[m.path.length - 1] ?? now;
    if (end.distanceTo(to) < 0.1) return;
    if (this.calm) { now.copy(to); return; }
    m.pace = 1.9;
    m.path = Math.abs(now.x - to.x) < 0.1 ? [to] : [new THREE.Vector3(now.x, 0, AISLE), new THREE.Vector3(to.x, 0, AISLE), to];
  }

  override close() { super.close(); this.seat(); this.beds.forEach((b) => this.clear(b)); this.onBed = () => {}; }

  private press(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    const box = new THREE.Box3(), hit = this.beds.map((b, i) => { const p = placeOf(i); box.min.set(p.x - 0.55, 0, p.z - 1.2); box.max.set(p.x + 0.55, 1.1, p.z + 1.15); const at = ray.ray.intersectBox(box, new THREE.Vector3()); return { i, d: at ? at.distanceTo(ray.ray.origin) : Infinity }; }).sort((a, b) => a.d - b.d)[0];
    if (hit && hit.d < Infinity) this.onBed(hit.i);
  }

  private engrave(lost: string[]) {
    const g = this.names, W = 1024, H = 420;
    g.fillStyle = '#07111a'; g.fillRect(0, 0, W, H); g.strokeStyle = '#8a7440'; g.lineWidth = 3; g.strokeRect(14, 14, W - 28, H - 28);
    g.textAlign = 'center'; g.fillStyle = '#d9b866'; g.font = '600 34px Oxanium, sans-serif'; g.fillText('THE LONG WATCH REMEMBERS', W / 2, 74);
    const cols = lost.length > 5 ? (lost.length > 10 ? 3 : 2) : 1, rows = Math.max(1, Math.ceil(lost.length / cols)), size = Math.min(40, 290 / rows);
    g.font = `500 ${size * 0.85}px Barlow, sans-serif`; g.fillStyle = '#f3e6c4';
    lost.forEach((n, i) => g.fillText(n, (W / cols) * (Math.floor(i / rows) + 0.5), 128 + size / 2 + (i % rows) * (size + 4)));
    if (!lost.length) { g.fillStyle = '#7f8b96'; g.font = '500 32px Barlow, sans-serif'; g.fillText('No names. Keep it that way.', W / 2, 230); }
    this.plaque.needsUpdate = true;
  }
  /** A bed's screen: a heart that beats while there is someone to watch. */
  private monitor(b: Bed, t: number) {
    const g = b.screen;
    g.fillStyle = '#04161b'; g.fillRect(0, 0, 256, 128);
    const on = !!b.body;
    g.strokeStyle = on ? '#59ffd9' : '#2b5a78'; g.lineWidth = 3; g.beginPath();
    for (let x = 8; x <= 248; x += 3) { const p = (x / 95 - (this.calm ? 0 : t / 1100) + 1e4) % 1, y = !on ? 0 : p < 0.06 ? p * 120 : p < 0.1 ? 7 - (p - 0.06) * 1100 : p < 0.15 ? -37 + (p - 0.1) * 1000 : p < 0.19 ? 13 - (p - 0.15) * 325 : 0; if (x === 8) g.moveTo(x, 50 + y); else g.lineTo(x, 50 + y); }
    g.stroke();
    g.fillStyle = on ? '#c9fff2' : '#6f9ab5'; g.font = '600 25px Oxanium, sans-serif'; g.textAlign = 'center';
    g.fillText(on ? `${b.who!.turns} TURN${b.who!.turns === 1 ? '' : 'S'}` : b.who ? 'READY' : 'FREE', 128, 112);
    b.shown.needsUpdate = true;
  }

  private stride(w: Walker, dt: number) {
    const o = w.man, to = w.path[0];
    let face = w.face;
    if (to) {
      const gap = to.clone().sub(o.position), d = gap.length(), step = w.pace * dt;
      face = Math.atan2(gap.x, gap.z);
      if (d <= step) { o.position.copy(to); w.path.shift(); } else o.position.addScaledVector(gap, step / d);
    }
    o.rotation.y += Math.atan2(Math.sin(face - o.rotation.y), Math.cos(face - o.rotation.y)) * (1 - Math.exp(-dt * 9));
    if (o instanceof Trooper) o.walk(w.path.length ? w.pace : 0);
    else { o.setWalkSpeed(w.pace); const clip = w.path.length ? 'walk' : typeof this.looking === 'number' ? 'talk' : 'idle'; if (o.clip !== clip) o.play(clip); }
    o.update(this.calm ? 0 : dt);
    if (to && !w.path.length) w.then?.();
  }

  protected spot() { return null; }

  private aim(k: number) {
    const { w, h, free, wide } = this.centre(k), v = this.looking, rows = Math.ceil(this.beds.length / 3), tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.yaw = THREE.MathUtils.clamp(this.yaw, -0.6, 0.6);
    let at: THREE.Vector3, x: number, y: number, tilt: number, turn = -this.yaw;
    if (v === 'wall') { at = new THREE.Vector3(0, 2.4, WALL); x = 2; y = 1.05; tilt = 0.02; }
    else if (v === 'all') { at = new THREE.Vector3(0, 0.55, 0.12 + (rows - 1) * 2); x = 2.12; y = 1.12 + (rows - 1) * 1.5; tilt = rows > 1 ? 0.95 : 0.62; }
    else { at = placeOf(v).add(new THREE.Vector3(0, 0.75, -0.1)); x = 0.95; y = 1.02; tilt = 0.66; turn += v % 3 === 2 ? -0.5 : 0.5; }
    const d = Math.max(y / (tv * Math.max(110, free) / h), x / (tv * wide / h));
    this.pos.lerp(new THREE.Vector3(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt)).multiplyScalar(d).add(at), k);
    this.at.lerp(at, k);
    const fog = this.scene.fog as THREE.Fog; fog.near = d + 3; fog.far = d + 16;
    this.camera.position.copy(this.pos); this.camera.lookAt(this.at);
    // The charts hang at the foot of each bed.
    this.camera.updateMatrixWorld();
    const p = new THREE.Vector3();
    this.ui.querySelectorAll<HTMLElement>('[data-bed]').forEach((el) => {
      p.copy(placeOf(Number(el.dataset.bed))).add(new THREE.Vector3(0, 0.28, 1.1)).project(this.camera);
      el.style.transform = `translate(-50%, 0) translate(${(((p.x + 1) / 2) * w).toFixed(1)}px, ${(((1 - p.y) / 2) * h).toFixed(1)}px)`;
    });
  }

  protected frame(t: number, dt: number, first: boolean) {
    if (!this.held) { this.yaw += this.speed * dt; this.speed *= Math.exp(-dt * 3); }
    if (this.medic) this.stride(this.medic, dt);
    if (this.comer) this.stride(this.comer, dt);
    const slow = t - this.tick > 80;
    if (slow) this.tick = t;
    for (const b of this.beds) {
      const on = !!b.body;
      b.shut += ((on ? 1 : 0) - b.shut) * (this.calm ? 1 : 1 - Math.exp(-dt * 3.2));
      b.burst = Math.max(0, b.burst - dt / 1.3);
      b.ribs.forEach((r, i) => { r.position.z = -1 + 0.05 * i + b.shut * i * 0.45; });
      b.glass.scale.z = Math.max(0.1, b.shut); b.glass.position.z = -1 + b.glass.scale.z;
      b.scan.visible = on && b.shut > 0.8; b.scan.position.z = this.calm ? 0 : Math.sin(t / 1300 + b.g.position.x) * 0.92;
      b.strip.color.copy(on ? HEAL : IDLE).multiplyScalar(on ? 1.5 + b.burst * 2 : 0.9);
      b.lamp.intensity = (on ? 1.1 : 0) + b.burst * 9;
      b.body?.update(this.calm ? 0 : dt);
      if (slow) this.monitor(b, t);
    }
    this.aim(first ? 1 : 1 - Math.exp(-dt * (this.calm ? 50 : 4)));
  }
}

let made: Ward | null = null;
export const ward = () => (made ??= new Ward());
