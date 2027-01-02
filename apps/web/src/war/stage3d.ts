// What the four Forces screens' 3D views share (dock.ts, quarters.ts, flightline.ts, ward.ts) and the battle results (parade.ts): a full-screen renderer with the controls over
// it, the camera centred on what the controls leave free, lines from the slots' buttons to the thing itself, and turning by hand.
import '../commandShip.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { cleanPass } from '../cleanPass';
import { graphics } from '../graphics';
import { restPeople } from './people';

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export abstract class Stage3D {
  readonly root = document.createElement('div');
  /** Flicked to the next one (1) or the one before (-1). */
  onFlick: (d: number) => void = () => {};
  protected stage: HTMLElement;
  protected renderer: THREE.WebGLRenderer;
  protected scene = new THREE.Scene();
  protected calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** How it has been turned by hand, and how fast it is still turning. */
  protected yaw = 0;
  protected pitch = 0;
  protected speed = 0;
  protected held = false;
  private lines: SVGSVGElement;
  private composer: EffectComposer;
  private shift = 0;
  private aside = 0;
  private raf = 0;
  private last = 0;
  private size = '';

  constructor(protected camera: THREE.PerspectiveCamera, o: { hint: string; cls?: string; ratio: number; background: number; light: number; bloom: [number, number] }) {
    this.root.className = `sy-screen ${o.cls ?? ''}`;
    this.root.innerHTML = `<div class="ix-stage"><svg class="sy-lines" aria-hidden="true"></svg><p class="ix-hint">${o.hint}</p></div><div class="sy-ui"></div>`;
    this.stage = this.root.querySelector('.ix-stage')!;
    this.lines = this.root.querySelector('.sy-lines')!;
    const handheld = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, handheld ? o.ratio : 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    this.stage.prepend(r.domElement);
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = o.light;
    pmrem.dispose();
    this.scene.background = new THREE.Color(o.background);
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, camera));
    this.composer.addPass(cleanPass());
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), ...o.bloom, 0.95));
    this.composer.addPass(new OutputPass());
  }

  /** Move things for this frame, and point the camera. */
  protected abstract frame(t: number, dt: number, first: boolean): void;
  /** Where a slot is, in the world, or null if its line should not be drawn. */
  protected abstract spot(slot: string, v: THREE.Vector3): THREE.Vector3 | null;

  get ui() { return this.root.querySelector<HTMLElement>('.sy-ui')!; }
  open() { if (!this.root.isConnected) document.body.append(this.root); cancelAnimationFrame(this.raf); this.last = performance.now(); this.raf = requestAnimationFrame(this.draw); }
  close() { cancelAnimationFrame(this.raf); this.root.remove(); this.onFlick = () => {}; restPeople(); }
  /** Gone for good, and its place on the graphics card with it. */
  dispose() { this.close(); this.renderer.dispose(); this.renderer.forceContextLoss(); }
  /** The models are in. */
  protected loaded() { this.root.querySelector('.ix-hint')?.remove(); }

  /** Drag to turn it; let go while moving and it keeps turning for a moment. `flick`: a quick one is for the next instead. */
  protected hands(o: { turn: number; tilt?: [number, number]; flick?: () => boolean; tap?: (e: PointerEvent) => void }) {
    let from: { x: number; y: number; t: number; x0: number; t0: number } | null = null;
    const el = this.renderer.domElement;
    el.style.touchAction = 'none';
    el.onpointerdown = (e) => { from = { x: e.clientX, y: e.clientY, t: e.timeStamp, x0: e.clientX, t0: e.timeStamp }; this.held = true; this.speed = 0; el.setPointerCapture(e.pointerId); };
    el.onpointermove = (e) => {
      if (!from) return;
      const d = (e.clientX - from.x) * o.turn, dt = Math.max(1, e.timeStamp - from.t) / 1000;
      this.yaw += d;
      if (o.tilt) this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - from.y) * 0.006, ...o.tilt);
      this.speed = THREE.MathUtils.clamp(this.speed * 0.6 + (d / dt) * 0.4, -7, 7);
      from.x = e.clientX; from.y = e.clientY; from.t = e.timeStamp;
    };
    el.onpointerup = (e) => {
      if (!from) return;
      const dx = e.clientX - from.x0, quick = e.timeStamp - from.t0 < 260;
      if (e.timeStamp - from.t > 80) this.speed = 0;
      from = null; this.held = false;
      if (quick && Math.abs(dx) > 50 && o.flick?.()) { this.speed = 0; this.onFlick(dx < 0 ? 1 : -1); } else if (quick && Math.abs(dx) < 8) o.tap?.(e);
    };
    el.onpointercancel = () => { from = null; this.held = false; this.speed = 0; };
  }

  /** Centre the camera's picture in what the controls leave free, by `k` of the way. `more`: pixels covered at the bottom besides the controls. `free` is that height in pixels, `wide` the width: controls in a column at the right leave the rest of it. */
  protected centre(k: number, more = 0) {
    const w = this.stage.clientWidth || 1, h = this.stage.clientHeight || 1;
    const low = this.ui.querySelector<HTMLElement>('.sy-under'), side = low && low.offsetWidth < w * 0.6 ? low.offsetWidth : 0;
    const top = this.ui.querySelector<HTMLElement>('.sy-top')?.offsetHeight ?? 0, under = (side ? 0 : low?.offsetHeight ?? 0) + more;
    this.aside += (side / 2 - this.aside) * k;
    this.shift += ((under - top) / 2 - this.shift) * k;
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, this.aside, this.shift, w, h);
    this.camera.updateProjectionMatrix();
    return { w, h, free: h - top - under, wide: w - side };
  }

  /** A line from each slot's button to its place. */
  private wires(w: number, h: number) {
    const box = this.stage.getBoundingClientRect(), v = new THREE.Vector3();
    this.lines.innerHTML = Array.from(this.ui.querySelectorAll<HTMLElement>('[data-slot]')).map((c) => {
      if (!this.spot(c.dataset.slot!, v)) return '';
      v.project(this.camera);
      const x = ((v.x + 1) / 2) * w, y = ((1 - v.y) / 2) * h, r = c.getBoundingClientRect(), l = r.left - box.left, t = r.top - box.top;
      // From the edge of the button that faces it.
      const cx = x < l ? l : x > l + r.width ? l + r.width : l + r.width / 2, cy = y > t + r.height ? t + r.height : y < t ? t : t + r.height / 2;
      return `<g class="${c.classList.contains('filled') ? 'on' : ''}"><line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4"/></g>`;
    }).join('');
  }

  private draw = (t: number) => {
    this.raf = requestAnimationFrame(this.draw);
    const dt = Math.min(0.05, Math.max(0, (t - this.last) / 1000)), w = this.stage.clientWidth, h = this.stage.clientHeight, first = !this.size;
    this.last = t;
    if (!w || !h) return;
    if (this.size !== `${w}x${h}`) {
      this.size = `${w}x${h}`;
      this.renderer.setSize(w, h);
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    this.frame(t, dt, first);
    this.camera.updateMatrixWorld();
    this.wires(w, h);
    this.composer.render(dt);
  };
}

/** One view, kept; another is made when Graphics has been changed since. */
export function perDetail<V extends Stage3D>(make: () => V) {
  let made: V | null = null, at = -1;
  return () => { const now = graphics(); if (made && at !== now && !made.root.isConnected) { made.dispose(); made = null; } at = made ? at : now; return (made ??= make()); };
}
