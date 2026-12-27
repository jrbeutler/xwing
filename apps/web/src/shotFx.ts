// Weapon effects shared by the squadron and fleet games: lasers, ion arcs, missiles, rocket salvoes, torpedoes,
// and their impacts (flares, crackles, fireballs, shockwaves). Everything is built inside one group: the fleet
// game scales that group up (its ships are several times bigger), so every effect keeps its proportions.
import * as THREE from 'three';
import type { ShotLook } from '@xw/engine';
import { glowTexture, hot } from './visuals';

/** Effect colours that mean the same thing whoever fires: ion is electric blue. */
export const ION = 0x7fd8ff;
/** Flight time of one shot, and the gap between shots in a volley, per kind of weapon (ms at 1×). */
export const SHOT_TIMING: Record<ShotLook, { flight: number; gap: number }> = {
  laser: { flight: 170, gap: 110 }, ion: { flight: 300, gap: 170 }, rockets: { flight: 330, gap: 75 },
  missile: { flight: 640, gap: 240 }, torpedo: { flight: 820, gap: 320 },
};

/** Where a shot leaves the attacker: `side` -1..1 picks a gun along the hull (world space). */
export type Muzzle = (side?: number) => THREE.Vector3 | null;

const UNIT_TUBE = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
const UP = new THREE.Vector3(0, 1, 0);
/**
 * A jagged electric arc thick enough to read on any screen (WebGL lines are one pixel wide): a run of
 * short tubes, each a hot core inside a coloured glow. `set` moves it to new points; the shared tube
 * geometry is never disposed.
 */
export class ArcRibbon extends THREE.Group {
  private coreMat: THREE.MeshBasicMaterial;
  private glowMat: THREE.MeshBasicMaterial;
  private segs: { c: THREE.Mesh; g: THREE.Mesh }[] = [];
  constructor(points: number, core: THREE.ColorRepresentation, glow: THREE.ColorRepresentation, private coreR: number, private glowR: number) {
    super();
    const mat = (color: THREE.ColorRepresentation) => new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.coreMat = mat(core);
    this.glowMat = mat(glow);
    for (let k = 0; k < points - 1; k++) {
      const c = new THREE.Mesh(UNIT_TUBE, this.coreMat), g = new THREE.Mesh(UNIT_TUBE, this.glowMat);
      c.frustumCulled = g.frustumCulled = false;
      this.add(g, c);
      this.segs.push({ c, g });
    }
    this.opacity = 0;
  }
  set(pts: THREE.Vector3[]) {
    const d = new THREE.Vector3();
    this.segs.forEach(({ c, g }, k) => {
      const a = pts[k], b = pts[k + 1];
      d.subVectors(b, a);
      const len = d.length();
      c.visible = g.visible = len > 0.01;
      if (!c.visible) return;
      d.divideScalar(len);
      for (const [m, r] of [[c, this.coreR], [g, this.glowR]] as const) {
        m.position.lerpVectors(a, b, 0.5);
        m.quaternion.setFromUnitVectors(UP, d);
        m.scale.set(r, len + r, r); // overlap a little so the bends have no gaps
      }
    });
  }
  set opacity(o: number) { this.coreMat.opacity = o; this.glowMat.opacity = o * 0.4; }
  get opacity() { return this.coreMat.opacity; }
  dispose() { this.removeFromParent(); this.coreMat.dispose(); this.glowMat.dispose(); }
}
/** Points along a jagged path from `a` to `b`: kinks up to `amp` off the straight line, ends fixed. */
export function jagged(a: THREE.Vector3, b: THREE.Vector3, n: number, amp: number, reach = 1) {
  return Array.from({ length: n }, (_, k) => {
    const f = (k / (n - 1)) * reach;
    const p = new THREE.Vector3().lerpVectors(a, b, f);
    if (k > 0 && k < n - 1) p.add(new THREE.Vector3().randomDirection().multiplyScalar(amp * (0.4 + Math.random() * 0.6) * Math.sin(Math.min(1, f) * Math.PI)));
    return p;
  });
}

export class ShotFx {
  /** The group every effect is built in; its scale is the effects' size. */
  readonly root = new THREE.Group();
  private flash: (at: THREE.Vector3, color: number, peak: number, ms: number) => void;
  /**
   * `tween` runs an animation (honouring the game's speed and skipping); `flash` lights up the surroundings
   * from a world-space point; `scale` sizes every effect (1 in the squadron game).
   */
  constructor(parent: THREE.Object3D, readonly tween: (ms: number, fn: (t: number) => void) => Promise<void>,
    flash: (at: THREE.Vector3, color: number, peak: number, ms: number) => void, readonly scale = 1) {
    this.root.scale.setScalar(scale);
    parent.add(this.root);
    this.flash = (at, color, peak, ms) => flash(at.clone().multiplyScalar(scale), color, peak, ms);
  }
  /** World space to the effects group's space. */
  local(v: THREE.Vector3) { return v.clone().divideScalar(this.scale); }
  /** Impacts at a world-space point (for hits the shot itself doesn't show). */
  impactAt(at: THREE.Vector3, color: number, size = 1) { return this.impactFlare(this.local(at), color, size); }
  fireballAt(at: THREE.Vector3, size = 1) { return this.fireball(this.local(at), size); }
  shockwaveAt(at: THREE.Vector3, color: number, size = 1) { return this.shockwave(this.local(at), color, size); }

  additive(color: THREE.ColorRepresentation, opacity = 1, map?: THREE.Texture) {
    return new THREE.MeshBasicMaterial({ color, ...(map ? { map } : {}), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  }


  /** A glowing sprite (additive) at `at`, added to the scene. */
  glow(at: THREE.Vector3, color: THREE.Color, size: number, opacity = 1) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }));
    sp.position.copy(at);
    sp.scale.setScalar(size);
    this.root.add(sp);
    return sp;
  }
  drop(...objs: (THREE.Sprite | THREE.Mesh | THREE.Line | THREE.Points)[]) {
    for (const o of objs) {
      o.removeFromParent();
      o.geometry.dispose();
      const m = o.material as THREE.Material | THREE.Material[];
      (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
    }
  }


  /**
   * Smoke puffs left along a flight path: they hang where they were made, swell and fade. `add` drops one
   * puff; `settle()` lets the last ones fade out (not awaited by the shot).
   */
  smokeTrail(life: number, size: number, color = 0x8a8f99) {
    const puffs: { sp: THREE.Sprite; born: number; drift: THREE.Vector3 }[] = [];
    const tex = glowTexture();
    let clock = 0;
    const add = (at: THREE.Vector3, now: number) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity: 0.45, depthWrite: false }));
      sp.position.copy(at);
      sp.scale.setScalar(size * 0.4);
      this.root.add(sp);
      puffs.push({ sp, born: now, drift: new THREE.Vector3().randomDirection().multiplyScalar(4) });
    };
    const update = (now: number) => {
      clock = now;
      for (const p of puffs) {
        const age = Math.min(1, (now - p.born) / life);
        p.sp.scale.setScalar(size * (0.4 + age * 1.1));
        p.sp.material.opacity = 0.45 * (1 - age) * (1 - age);
        p.sp.position.addScaledVector(p.drift, 0.016);
      }
    };
    const settle = () => this.tween(life, (t) => update(clock + t * life)).then(() => puffs.forEach((p) => this.drop(p.sp)));
    return { add, update, settle };
  }


  /** Points flying out from `origin`, slowing as they go. Call update(t) per frame, then dispose(). */
  burst(origin: THREE.Vector3, color: THREE.Color, count: number, speed: number, size: number) {
    const pos = new Float32Array(count * 3);
    const vel = Array.from({ length: count }, () => new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.4 + Math.random())));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // Points ignore the group's scale: shrink them by hand for effects smaller than the squadron game's.
    const mat = new THREE.PointsMaterial({ color, size: size * Math.min(1, this.scale), map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false; // bounds would come from the all-zero start positions
    this.root.add(pts);
    return {
      update: (t: number) => {
        const k = 1 - (1 - t) * (1 - t); // ease out
        vel.forEach((vv, i) => pos.set([origin.x + vv.x * k, origin.y + vv.y * k, origin.z + vv.z * k], i * 3));
        geo.attributes.position.needsUpdate = true;
        mat.opacity = 1 - t;
      },
      dispose: () => { pts.removeFromParent(); geo.dispose(); mat.dispose(); },
    };
  }


  /**
   * One shot from the attacker to `end` (on the target for a hit, past it for a miss), resolving when it
   * arrives. Each kind of weapon has its own look: lasers, ion arcs, missiles, rocket salvoes, torpedoes.
   * `i` is the shot's number in the volley (alternates the guns, varies the paths).
   */
  async shot(kind: ShotLook, muzzle: Muzzle, worldEnd: THREE.Vector3, color: number, hit: boolean, i = 0) {
    const ms = SHOT_TIMING[kind].flight;
    const fromId: Muzzle = (side) => { const p = muzzle(side); return p ? this.local(p) : null; };
    const end = this.local(worldEnd);
    if (kind === 'laser') return this.laserShot(fromId, end, color, hit, i, ms);
    if (kind === 'ion') return this.ionShot(fromId, end, hit, ms);
    if (kind === 'missile') return this.missileShot(fromId, end, hit, i, ms, false);
    if (kind === 'rockets') return this.missileShot(fromId, end, hit, i, ms, true);
    return this.torpedoShot(fromId, end, color, hit, ms);
  }

  /** Laser: a white-hot core in a coloured glow with a short fading tail, from alternating guns. */
  async laserShot(fromId: Muzzle, end: THREE.Vector3, color: number, hit: boolean, i: number, ms: number) {
    const start = fromId(i % 2 ? 1 : -1);
    if (!start) return;
    const dir = end.clone().sub(start).normalize();
    const len = 30;
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, len, 6).rotateZ(Math.PI / 2), this.additive(hot(0xffffff, 3.2)));
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, len * 1.15, 10).rotateZ(Math.PI / 2), this.additive(hot(color, 2.6), 0.6));
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 2.6, len * 1.8, 8).rotateZ(Math.PI / 2), this.additive(hot(color, 1.6), 0.35));
    tail.position.x = -len * 1.2; // trailing behind the bolt
    g.add(core, glow, tail);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    const flare = this.glow(start, hot(color, 4), 22);
    this.flash(start, color, 380, 150);
    void this.tween(150, (t) => { flare.scale.setScalar(22 * (1 + t)); flare.material.opacity = 1 - t; }).then(() => this.drop(flare));
    this.root.add(g);
    await this.tween(ms, (t) => g.position.lerpVectors(start, end, t));
    g.removeFromParent();
    [core, glow, tail].forEach((m) => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
    if (hit) void this.impactFlare(end, color, 1);
  }

  /** A quick flare and a few sparks where a shot lands; `scale` 1 for a laser, more for warheads. */
  async impactFlare(at: THREE.Vector3, color: number, scale: number) {
    const core = this.glow(at, hot(0xfff4e0, 3.5), 10 * scale);
    const ring = this.glow(at, hot(color, 2.4), 16 * scale, 0.8);
    const pts = this.burst(at, hot(color, 2.6), Math.round(10 * scale), 30 * scale, 4);
    await this.tween(260, (t) => {
      core.scale.setScalar(10 * scale * (1 + t * 1.5)); core.material.opacity = 1 - t;
      ring.scale.setScalar(16 * scale * (1 + t * 2)); ring.material.opacity = 0.8 * (1 - t);
      pts.update(t);
    });
    this.drop(core, ring);
    pts.dispose();
  }

  /**
   * Ion cannon: a jagged arc of electricity that reaches out to the target, flickers, and fades. A hit
   * crackles over the target.
   */
  async ionShot(fromId: Muzzle, end: THREE.Vector3, hit: boolean, ms: number) {
    const start = fromId();
    if (!start) return;
    const n = 18;
    // The main bolt, and a thinner second strand that wanders around it.
    const main = new ArcRibbon(n, hot(0xeefaff, 3.2), hot(ION, 2.6), 1.1, 4.2);
    const strand = new ArcRibbon(n, hot(0xd8f4ff, 2.4), hot(ION, 2), 0.6, 2.6);
    this.root.add(main, strand);
    const amp = Math.min(12, end.distanceTo(start) * 0.045);
    const muzzleGlow = this.glow(start, hot(ION, 3), 26);
    let reach = 0, last = -1;
    this.flash(start, ION, 500, 300);
    await this.tween(ms, (t) => {
      reach = Math.min(1, t * 2.2);
      const step = Math.floor(t * 14); // re-jag the arc a dozen times while it lives
      if (step !== last) {
        last = step;
        main.set(jagged(start, end, n, amp, reach));
        strand.set(jagged(start, end, n, amp * 1.6, reach));
      }
      const fade = t > 0.75 ? (1 - t) / 0.25 : 1;
      main.opacity = fade * (0.7 + Math.random() * 0.3);
      strand.opacity = fade * (Math.random() < 0.7 ? 0.7 : 0.15);
      muzzleGlow.material.opacity = fade * (0.6 + Math.random() * 0.4);
    });
    main.dispose();
    strand.dispose();
    this.drop(muzzleGlow);
    if (hit) void this.crackle(end, 18, 480);
  }

  /** Little arcs of electricity flickering around a point (an ion hit, or an ionized ship). */
  async crackle(at: THREE.Vector3, radius: number, ms: number) {
    const arcs = Array.from({ length: 3 }, () => {
      const r = new ArcRibbon(6, hot(0xeefaff, 3), hot(ION, 2.4), 0.7, 2.6);
      this.root.add(r);
      return r;
    });
    const core = this.glow(at, hot(ION, 2.4), 26);
    const pts = this.burst(at, hot(ION, 2.6), 14, 26, 4);
    this.flash(at, ION, 700, ms);
    let last = -1;
    await this.tween(ms, (t) => {
      const step = Math.floor(t * 12);
      if (step !== last) {
        last = step;
        for (const r of arcs) {
          const a = new THREE.Vector3().randomDirection().multiplyScalar(radius).add(at), b = new THREE.Vector3().randomDirection().multiplyScalar(radius).add(at);
          r.set(jagged(a, b, 6, 6));
        }
      }
      arcs.forEach((r) => { r.opacity = (1 - t) * (Math.random() < 0.8 ? 1 : 0.2); });
      core.scale.setScalar(26 * (1 + t)); core.material.opacity = 0.7 * (1 - t);
      pts.update(t);
    });
    arcs.forEach((r) => r.dispose());
    this.drop(core);
    pts.dispose();
  }

  /**
   * Missile: a body with a flickering exhaust drops off the launcher, curves in on the target and leaves
   * smoke hanging behind it; a hit is a fireball. `rocket`: a small, fast, wobbling rocket from a salvo.
   */
  async missileShot(fromId: Muzzle, end: THREE.Vector3, hit: boolean, i: number, ms: number, rocket: boolean) {
    const start = fromId(rocket ? ((i % 3) - 1) * 0.8 : i % 2 ? 0.8 : -0.8);
    if (!start) return;
    const s = rocket ? 0.6 : 1;
    const body = new THREE.Mesh(new THREE.ConeGeometry(1.8 * s, 9 * s, 8), new THREE.MeshBasicMaterial({ color: 0xc9ced6 }));
    const exhaust = this.glow(start, hot(0xffb060, 3), 14 * s);
    const head = this.glow(start, hot(0xfff0d0, 2.2), 7 * s);
    this.root.add(body);
    const smoke = this.smokeTrail(rocket ? 420 : 900, rocket ? 12 : 20);
    const dir = end.clone().sub(start);
    const dist = dir.length();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(i % 2 ? 1 : -1);
    // Missiles drop away, then swing round onto the target; rockets fly nearly straight with a wobble.
    const c1 = start.clone().addScaledVector(side, rocket ? 4 : dist * 0.22).add(new THREE.Vector3(0, rocket ? 0 : -6, 0));
    const c2 = end.clone().addScaledVector(dir, -0.35).addScaledVector(side, rocket ? 0 : dist * 0.12).add(new THREE.Vector3(0, rocket ? 3 : dist * 0.1, 0));
    const at = (t: number) => {
      const u = 1 - t;
      const p = start.clone().multiplyScalar(u * u * u).addScaledVector(c1, 3 * u * u * t).addScaledVector(c2, 3 * u * t * t).addScaledVector(end, t * t * t);
      if (rocket) p.addScaledVector(side, Math.sin(t * Math.PI * 4 + i) * 2.5 * Math.sin(t * Math.PI));
      return p;
    };
    this.flash(start, 0xffa040, rocket ? 160 : 320, 200);
    let lastPuff = -1, now = 0;
    await this.tween(ms, (t) => {
      now = t * ms;
      const p = at(t), ahead = at(Math.min(1, t + 0.02));
      body.position.copy(p);
      const v = ahead.clone().sub(p);
      if (v.lengthSq() > 1e-6) body.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
      head.position.copy(p);
      exhaust.position.copy(p).addScaledVector(v, -5 * s);
      exhaust.scale.setScalar(14 * s * (0.75 + Math.random() * 0.5));
      const puff = Math.floor(t * (rocket ? 10 : 22));
      if (puff !== lastPuff) { lastPuff = puff; smoke.add(exhaust.position, now); }
      smoke.update(now);
    });
    this.drop(body, exhaust, head);
    void smoke.settle();
    if (hit) void (rocket ? this.impactFlare(end, 0xff9a40, 1.3) : this.fireball(end, 1));
    else void this.impactFlare(end, 0xffb060, rocket ? 0.6 : 0.9); // a miss self-destructs past the target
  }

  /** A small explosion: white core, licks of fire, smoke and sparks. `scale` 1 for a missile, more for a torpedo. */
  async fireball(at: THREE.Vector3, scale: number) {
    const core = this.glow(at, hot(0xfff2d0, 5), 14 * scale);
    const fire = Array.from({ length: 4 }, () => {
      const sp = this.glow(at, hot(Math.random() < 0.5 ? 0xff7a2a : 0xffb347, 3), 12 * scale);
      sp.userData.off = new THREE.Vector3().randomDirection().multiplyScalar(8 * scale);
      return sp;
    });
    const pts = this.burst(at, hot(0xffc070, 3), Math.round(24 * scale), 50 * scale, 5);
    this.flash(at, 0xff9944, 1200 * scale, 450);
    await this.tween(520, (t) => {
      const e = 1 - Math.pow(1 - t, 3);
      core.scale.setScalar(14 * scale * (1 + e * 2.5)); core.material.opacity = Math.max(0, 1 - t * 2);
      fire.forEach((f) => { f.position.copy(at).addScaledVector(f.userData.off, e * 1.6); f.scale.setScalar(12 * scale * (1 + e * 2)); f.material.opacity = (1 - t) * (1 - t); });
      pts.update(t);
    });
    this.drop(core, ...fire);
    pts.dispose();
  }

  /**
   * Torpedo: a slow, heavy warhead that pulses as it comes, with a sparkling wake; a hit is a big flash with
   * a shockwave ring (ion torpedoes crackle too). Proton warheads glow orange-white, ion ones blue.
   */
  async torpedoShot(fromId: Muzzle, end: THREE.Vector3, color: number, hit: boolean, ms: number) {
    const start = fromId();
    if (!start) return;
    const ion = color === ION;
    const tint = ion ? ION : 0xff8a3d;
    const core = this.glow(start, hot(0xffffff, 4), 12);
    const halo = this.glow(start, hot(tint, 2.6), 34, 0.85);
    const wakeN = 26;
    const wakePos = new Float32Array(wakeN * 3);
    const wakeGeo = new THREE.BufferGeometry();
    wakeGeo.setAttribute('position', new THREE.BufferAttribute(wakePos, 3));
    const wake = new THREE.Points(wakeGeo, new THREE.PointsMaterial({ color: hot(tint, 2.2), size: 7 * Math.min(1, this.scale), map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    wake.frustumCulled = false;
    this.root.add(wake);
    const lift = new THREE.Vector3(0, start.distanceTo(end) * 0.06, 0);
    const at = (t: number) => new THREE.Vector3().lerpVectors(start, end, t).addScaledVector(lift, Math.sin(t * Math.PI));
    this.flash(start, tint, 700, 350);
    await this.tween(ms, (t) => {
      // Slow off the launcher, then accelerating in.
      const e = t * t * (1.6 - 0.6 * t);
      const p = at(e);
      core.position.copy(p);
      halo.position.copy(p);
      halo.scale.setScalar(34 * (0.85 + 0.2 * Math.sin(t * 40)));
      for (let k = 0; k < wakeN; k++) {
        const q = at(Math.max(0, e - (k / wakeN) * 0.25)).add(new THREE.Vector3().randomDirection().multiplyScalar(k * 0.35));
        wakePos.set([q.x, q.y, q.z], k * 3);
      }
      wakeGeo.attributes.position.needsUpdate = true;
    });
    this.drop(core, halo, wake);
    if (!hit) { void this.impactFlare(end, tint, 1.2); return; }
    void this.shockwave(end, tint, 1);
    void this.fireball(end, 1.7);
    if (ion) void this.crackle(end, 24, 650);
  }

  /** A flat ring racing out along the table from a blast. */
  async shockwave(at: THREE.Vector3, color: number, scale: number) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), this.additive(hot(color, 2.4)));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(at);
    this.root.add(ring);
    await this.tween(600, (t) => {
      const e = 1 - Math.pow(1 - t, 3);
      ring.scale.setScalar(8 + 90 * scale * e);
      (ring.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
    });
    this.drop(ring);
  }

}
