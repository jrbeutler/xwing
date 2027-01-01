// The battle results in 3D: everyone who came back walks out of the dark toward you and lines up, each over their own column of the
// page; whoever didn't leaves a red light on the deck. A fleet's ships come in the same way. No rules: it draws what it is given.
import * as THREE from 'three';
import { FLEET_SHIPS } from '@xw/fleet';
import { loadCrew, spawnCrew, type CrewMember } from '../crewAsset';
import { loadFleetModels } from '../fleet/fleetScene';
import { loadSoldiers, Trooper } from '../ground/trooper';
import { buildShip, glowTexture } from '../visuals';
import type { BodyLook } from './bodies';
import { neatPilot } from './crewTrim';
import { Stage3D } from './stage3d';

/** `gone`: lost or captured. `glad`: something to celebrate. */
export interface Marcher { look?: BodyLook; ship?: string; gone: boolean; hurt: boolean; glad: boolean }
interface Actor { m: Marcher; g: THREE.Group; man: Trooper | CrewMember | null; hull: THREE.Object3D | null; ring: THREE.Mesh; lamp: THREE.MeshBasicMaterial; embers: THREE.Points | null; z: number; wait: number; cheered: boolean }

const FROM = -4.2, PACE = 1.75, WON = new THREE.Color(0x3fb4ff), LOST = new THREE.Color(0xff3b30), GOLD = new THREE.Color(0xffc24d), FINE = new THREE.Color(0x57c7ff);

class Parade extends Stage3D {
  private actors: Actor[] = [];
  private list: Marcher[] = [];
  private won = true;
  private ready = false;
  private fleet = false;
  private t = 0;
  private deck = new THREE.Group();
  private space = new THREE.Group();
  private wall = new THREE.MeshBasicMaterial();
  private back = [new THREE.SpotLight(0xffffff, 0, 16, 0.9, 0.8), new THREE.SpotLight(0xffffff, 0, 16, 0.9, 0.8)];
  private motes: THREE.Points;
  private pos = new THREE.Vector3(0, 1.3, 9);
  private at = new THREE.Vector3(0, 1, 0);

  constructor() {
    super(new THREE.PerspectiveCamera(24, 1, 0.1, 90), { hint: '', cls: 'db-screen', ratio: 1.75, background: 0x04060b, light: 0.4, bloom: [0.45, 0.6] });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.fog = new THREE.Fog(0x04060b, 9, 22);
    const dark = new THREE.MeshStandardMaterial({ color: 0x0e141c, roughness: 0.34, metalness: 0.75 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 30).rotateX(-Math.PI / 2), dark); floor.receiveShadow = true; this.deck.add(floor);
    // A gate of light they come out of.
    for (let i = -7; i <= 7; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.05, 5.5, 0.05), this.wall); s.position.set(i * 0.85, 2.75, -5.4 - Math.abs(i) * 0.12); this.deck.add(s); }
    const line = new THREE.Mesh(new THREE.BoxGeometry(14, 0.02, 0.05), this.wall); line.position.set(0, 0.01, 0.75); this.deck.add(line);
    const n = 260, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) p.set([(Math.random() - 0.5) * 12, Math.random() * 5, -5 + Math.random() * 6], i * 3);
    this.motes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)), new THREE.PointsMaterial({ size: 0.035, map: glowTexture(), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    const stars = new Float32Array(2100).map((_, i) => (i % 3 === 2 ? -45 - Math.random() * 10 : (Math.random() - 0.5) * 60));
    this.space.add(new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(stars, 3)), new THREE.PointsMaterial({ color: 0xa9bede, size: 0.11, fog: false })));
    const key = new THREE.SpotLight(0xfff0dc, 190, 24, 0.5, 0.8);
    key.position.set(2.5, 6, 8); key.target.position.set(0, 0.9, 0); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    this.back.forEach((l, i) => { l.position.set(i ? 4 : -4, 4, -4.5); l.target.position.set(0, 1, 0.3); this.scene.add(l, l.target); });
    this.scene.add(key, key.target, new THREE.HemisphereLight(0x9ebcff, 0x0c1118, 0.6), this.deck, this.space, this.motes);
    this.renderer.domElement.addEventListener('click', () => this.skip());
    void Promise.allSettled([loadCrew(), loadSoldiers(), Promise.race([loadFleetModels(), new Promise((ok) => setTimeout(ok, 10000))])]).then(() => { this.ready = true; this.loaded(); this.cast(); });
  }

  /** Pressed: everyone is in place, and the page under them is filled in. */
  onSkip: () => void = () => {};
  private skip() { for (const a of this.actors) { a.wait = 0; a.z = 0; } this.onSkip(); }

  show(list: Marcher[], won: boolean) {
    this.list = list; this.won = won; this.fleet = list.some((m) => m.ship);
    this.deck.visible = !this.fleet; this.space.visible = this.fleet; this.t = 0;
    const c = won ? WON : LOST;
    this.wall.color.copy(c).multiplyScalar(1.5); (this.motes.material as THREE.PointsMaterial).color.copy(c);
    for (const l of this.back) { l.color.copy(c); l.intensity = 120; }
    if (this.ready) this.cast();
  }
  private clear() {
    for (const a of this.actors) { a.man?.dispose(); a.g.removeFromParent(); a.ring.geometry.dispose(); a.lamp.dispose(); if (a.embers) { a.embers.geometry.dispose(); (a.embers.material as THREE.Material).dispose(); } }
    this.actors = [];
  }
  override close() { super.close(); this.clear(); this.list = []; this.onSkip = () => {}; }

  private cast() {
    this.clear();
    const longest = Math.max(1, ...this.list.map((m) => (m.ship ? FLEET_SHIPS[m.ship].footprint.l : 0)));
    this.actors = this.list.map((m, i) => {
      const g = new THREE.Group(), lamp = new THREE.MeshBasicMaterial(), ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.012, 8, 64).rotateX(Math.PI / 2), lamp);
      let man: Actor['man'] = null, hull: Actor['hull'] = null, embers: Actor['embers'] = null;
      if (m.look && !m.gone) {
        if (m.look.cls) { man = Trooper.make(m.look.cls, 'p1', m.look.female); man.wear(m.look.gear ?? []); }
        else { man = spawnCrew(m.look.female ? 'pilot_f' : 'pilot_m', { tint: m.look.suit }); if (man) { neatPilot(man as CrewMember); if (m.look.skin !== undefined) (man as CrewMember).setSkin(m.look.skin); } }
        if (man) { man.traverse((o) => { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }); g.add(man); }
      } else if (m.ship && !m.gone) {
        // Its nose toward you, and a little to the side.
        const { model } = buildShip(`fleet-${m.ship}`, 0x57c7ff, 'blue'), b = new THREE.Box3().setFromObject(model), c = b.getCenter(new THREE.Vector3()), k = (FLEET_SHIPS[m.ship].footprint.l / longest) / Math.max(1e-3, b.max.x - b.min.x);
        model.scale.multiplyScalar(k); model.position.sub(c.multiplyScalar(k));
        hull = new THREE.Group(); hull.add(model); hull.rotation.set(0, -Math.PI / 2 + 0.62, 0); g.add(hull);
      }
      if (m.gone) {
        const p = Float32Array.from({ length: 120 }, (_, j) => (j % 3 === 1 ? Math.random() * (this.fleet ? 0.5 : 1.5) : (Math.random() - 0.5) * 0.5));
        embers = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)), new THREE.PointsMaterial({ color: 0xff6a3a, size: this.fleet ? 0.06 : 0.05, map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        g.add(embers);
      }
      ring.position.y = 0.015; ring.visible = !this.fleet; g.add(ring);
      this.scene.add(g);
      const mid = Math.abs(i - (this.list.length - 1) / 2);
      return { m, g, man, hull, ring, lamp, embers, z: this.calm || m.gone ? 0 : this.fleet ? -30 : FROM, wait: this.calm ? 0 : mid * 0.22, cheered: this.calm };
    });
    // Past the blend into their first pose, for when nothing moves.
    if (this.calm) for (const a of this.actors) for (let i = 0; i < 30; i++) a.man?.update(0.05);
  }

  protected spot() { return null; }

  protected frame(_t: number, dt: number, first: boolean) {
    this.t += dt;
    const row = this.ui.querySelector<HTMLElement>('.db-row'), under = this.ui.querySelector<HTMLElement>('.sy-under'), n = Math.max(1, this.list.length), v = new THREE.Vector3();
    // Beside the page the row lies over the picture; under it, it is part of the page.
    const over = row && under && under.offsetWidth < this.stage.clientWidth * 0.6 ? row.offsetHeight : 0;
    const k = first || this.calm ? 1 : 1 - Math.exp(-dt * 5), { h, free } = this.centre(k, over), room = Math.max(90, free);
    const col = (row?.firstElementChild as HTMLElement | null)?.offsetWidth || 80, tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // Pixels to a metre: as tall as fits, without touching the next one.
    const px = this.fleet ? Math.min(room / 0.8, col / 0.66) : Math.min((room - 8) / 2.02, col / 0.66), d = h / (2 * tv * px), y = this.fleet ? 0 : room / (2 * px) - 0.1, gap = col / px;
    this.pos.lerp(v.set(0, y + d * (this.fleet ? 0.16 : 0.045), d), k); this.at.lerp(v.set(0, y, 0), k);
    this.camera.position.copy(this.pos); this.camera.lookAt(this.at);
    (this.scene.fog as THREE.Fog).near = this.fleet ? 200 : d + 1.5; (this.scene.fog as THREE.Fog).far = this.fleet ? 300 : d + 9;
    this.actors.forEach((a, i) => {
      if (a.wait > 0) a.wait -= dt;
      const going = a.z < 0 && a.wait <= 0;
      if (this.fleet) { if (going) a.z = a.z > -0.02 ? 0 : a.z * Math.exp(-dt * 2.4); } else if (going) a.z = Math.min(0, a.z + PACE * dt);
      a.g.position.set((i - (n - 1) / 2) * gap, this.fleet && !this.calm ? Math.sin(this.t * 0.8 + i * 1.7) * 0.012 : 0, a.z);
      if (a.man instanceof Trooper) a.man.walk(going ? PACE : 0);
      else if (a.man) { a.man.setWalkSpeed(PACE); if (going) a.man.play('walk', 0.1); else if (a.z === 0 && a.man.clip === 'walk') a.man.play('idle', 0.35); }
      if (a.z === 0 && !a.cheered) {
        a.cheered = true;
        if (this.won && a.man instanceof Trooper && (a.m.glad || i === Math.floor(n / 2))) a.man.act('signal'); else if (this.won && a.man && !(a.man instanceof Trooper) && a.m.glad) a.man.play('talk', 0.5);
      }
      if (!this.calm) a.man?.update(dt);
      if (a.hull && !this.calm) a.hull.rotation.z = a.m.hurt ? Math.sin(this.t * 0.9 + i) * 0.05 + 0.08 : 0;
      const beat = this.calm ? 1 : 0.75 + 0.25 * Math.sin(this.t * 3 + i);
      a.lamp.color.copy(a.m.gone || a.m.hurt ? LOST : a.m.glad ? GOLD : FINE).multiplyScalar((a.m.glad || a.m.gone ? 2.2 * beat : 1.2) * (a.z === 0 ? 1 : 0.2));
      if (a.embers && !this.calm) { const p = a.embers.geometry.attributes.position as THREE.BufferAttribute, top = this.fleet ? 0.5 : 1.5; for (let j = 0; j < p.count; j++) { const up = p.getY(j) + dt * (0.12 + (j % 5) * 0.05); p.setY(j, up > top ? 0 : up); } p.needsUpdate = true; if (this.fleet) a.embers.position.y = -0.25; }
    });
    if (!this.calm) this.motes.rotation.y = Math.sin(this.t * 0.06) * 0.2;
  }
}

let made: Parade | null = null;
export const parade = () => (made ??= new Parade());
