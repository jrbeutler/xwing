import * as THREE from 'three';

/** How far a finger or the mouse moves before a press counts as a drag (px). */
const SLOP = 6;
/** Two fingers turn the view only past this much twist, so a plain pinch doesn't (radians). */
const TWIST_SLOP = 0.14;
const TURN_PER_PX = 0.005;

type Finger = { x: number; y: number; x0: number; y0: number };

/**
 * The camera controls of both battle views. They work like a map: the point of the table under the pointer stays under it.
 * - Drag (left button or one finger): slide the table.
 * - Wheel, trackpad pinch or two-finger pinch: zoom to the pointer or fingers.
 * - Right-drag (or Shift/Ctrl/Cmd + drag), or twisting two fingers: turn the view. Two fingers up or down together: tilt it.
 *
 * The camera always looks at `target`. The limits hold for the player's own moves; the game may frame a view beyond them.
 */
export class TableControls {
  target = new THREE.Vector3();
  enabled = true;
  minDistance = 100;
  maxDistance = 5000;
  /** The lowest the player can tilt the view (radians from straight down). */
  maxPolarAngle = 1.35;
  /** How far from the table's middle the view's centre may be taken. */
  bounds = { x: Infinity, z: Infinity };
  /** Whether the game wants this one-finger press for itself (steering a ship) instead of a drag of the table. */
  claims: ((e: PointerEvent) => boolean) | null = null;
  /** The player starts moving the camera. */
  onMove: (() => void) | null = null;
  /** The current (or last) press moved the camera, so letting go is not a click. */
  moved = false;

  private fingers = new Map<number, Finger>();
  private mode: 'none' | 'claimed' | 'pan' | 'turn' | 'two' | 'pinch' | 'tilt' = 'none';
  private grabbed = new THREE.Vector3();
  private twist = 0;
  private twisting = false;
  private zoomLeft = 0;
  private zoomAt = { x: 0, y: 0 };
  private ray = new THREE.Raycaster();

  /** `surface` is what the wheel works over: the canvas and the tags floating above it. */
  constructor(private camera: THREE.PerspectiveCamera, private dom: HTMLElement, surface: HTMLElement = dom) {
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.down);
    dom.addEventListener('pointermove', this.drag);
    dom.addEventListener('pointerup', this.up);
    dom.addEventListener('pointercancel', this.up);
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('wheel', this.wheel, { passive: false });
  }

  /** The player is moving the camera right now. */
  get active() { return this.enabled && (Math.abs(this.zoomLeft) > 0.001 || (this.moved && this.fingers.size > 0 && this.mode !== 'claimed')); }

  /** Once a frame: ease the wheel's zoom in, and look at the target. */
  update(dt = 1 / 60) {
    if (!this.enabled) this.zoomLeft = 0;
    if (this.zoomLeft) {
      const step = Math.abs(this.zoomLeft) < 0.002 ? this.zoomLeft : this.zoomLeft * (1 - Math.exp(-dt * 18));
      this.zoomLeft -= step;
      this.zoom(Math.exp(step), this.zoomAt.x, this.zoomAt.y);
    }
    this.look();
  }

  private look() {
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  /** The point of the table under a point of the screen. Near the horizon, where that runs off to infinity, a point well short of it. */
  ground(x: number, y: number): THREE.Vector3 {
    const r = this.dom.getBoundingClientRect(), cam = this.camera;
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), cam);
    const { origin, direction } = this.ray.ray, far = 3 * cam.position.distanceTo(this.target);
    const t = direction.y < 0 ? Math.min(far, -origin.y / direction.y) : far;
    return origin.clone().addScaledVector(direction, Math.max(0, t)).setY(0);
  }

  /** Slide the view, keeping its centre over the table (or no further off it than the game put it). */
  private slide(dx: number, dz: number) {
    const keep = (now: number, by: number, lim: number) => THREE.MathUtils.clamp(now + by, Math.min(-lim, now), Math.max(lim, now)) - now;
    const x = keep(this.target.x, dx, this.bounds.x), z = keep(this.target.z, dz, this.bounds.z);
    this.target.x += x; this.target.z += z;
    this.camera.position.x += x; this.camera.position.z += z;
    this.look();
  }

  /** Slide the table so that `point` is under a point of the screen. */
  private hold(point: THREE.Vector3, x: number, y: number) {
    const p = this.ground(x, y);
    this.slide(point.x - p.x, point.z - p.z);
  }

  /** Scale the distance by `k` about the point of the table under (x, y), which stays where it is on the screen. */
  private zoom(k: number, x: number, y: number) {
    this.look();
    const d = this.camera.position.distanceTo(this.target);
    k = THREE.MathUtils.clamp(d * k, Math.min(d, this.minDistance), Math.max(d, this.maxDistance)) / d;
    const g = this.ground(x, y), t0 = this.target.clone();
    const to = t0.clone().sub(g).multiplyScalar(k).add(g);
    this.camera.position.sub(t0).multiplyScalar(k).add(t0);
    this.camera.position.y += to.y - t0.y;
    this.target.y = to.y;
    this.slide(to.x - t0.x, to.z - t0.z);
  }

  /** Turn and tilt about the middle of the view. */
  private turn(yaw: number, tilt: number) {
    const s = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.target));
    s.theta += yaw;
    s.phi = THREE.MathUtils.clamp(s.phi + tilt, 0.001, Math.max(s.phi, this.maxPolarAngle));
    this.camera.position.setFromSpherical(s).add(this.target);
    this.look();
  }

  private start() {
    if (this.moved) return;
    this.moved = true;
    this.onMove?.();
  }

  private down = (e: PointerEvent) => {
    // A primary pointer means no other finger is down: forget any whose lift was missed.
    if (e.isPrimary) { this.fingers.clear(); this.mode = 'none'; this.moved = false; }
    if (!this.enabled) return;
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    this.zoomLeft = 0;
    if (this.fingers.size === 1) {
      const mouse = e.pointerType === 'mouse';
      this.mode = mouse && (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) ? 'turn' : !mouse && this.claims?.(e) ? 'claimed' : 'pan';
    } else if (this.fingers.size === 2) {
      this.mode = 'two';
      this.twist = 0;
      this.twisting = false;
      for (const f of this.fingers.values()) { f.x0 = f.x; f.y0 = f.y; }
    }
    // Keep following a drag that runs over a panel.
    if (this.mode !== 'claimed') try { this.dom.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
  };

  private drag = (e: PointerEvent) => {
    const f = this.fingers.get(e.pointerId);
    if (!f || !this.enabled) return;
    if (this.fingers.size >= 2) { this.dragTwo(f, e); return; }
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (this.mode === 'pan' || this.mode === 'turn') {
      if (!this.moved) {
        if (Math.hypot(e.clientX - f.x0, e.clientY - f.y0) <= SLOP) return;
        this.start();
        this.look();
        this.grabbed.copy(this.ground(e.clientX, e.clientY));
      } else if (this.mode === 'pan') this.hold(this.grabbed, e.clientX, e.clientY);
      else this.turn(-dx * TURN_PER_PX, -dy * TURN_PER_PX);
    }
    f.x = e.clientX; f.y = e.clientY;
  };

  private dragTwo(f: Finger, e: PointerEvent) {
    const [a, b] = [...this.fingers.values()];
    if (f !== a && f !== b) return;
    const span = () => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(b.x - a.x, b.y - a.y)), a: Math.atan2(b.y - a.y, b.x - a.x) });
    const was = span();
    f.x = e.clientX; f.y = e.clientY;
    const now = span();
    if (this.mode === 'two') {
      // Both fingers up or down together tilt; anything else pinches. Fingers report one at a time, so wait to hear from both.
      const ay = a.y - a.y0, by = b.y - b.y0, far = Math.max(Math.hypot(a.x - a.x0, ay), Math.hypot(b.x - b.x0, by));
      const both = Math.min(Math.abs(ay), Math.abs(by)) > SLOP && ay * by > 0;
      if (far <= SLOP || (!both && far < 24)) return;
      const upright = Math.abs(ay) > 1.5 * Math.abs(a.x - a.x0) && Math.abs(by) > 1.5 * Math.abs(b.x - b.x0);
      this.mode = both && upright ? 'tilt' : 'pinch';
      this.start();
      return;
    }
    if (this.mode === 'tilt') { this.turn(0, -(now.y - was.y) * TURN_PER_PX); return; }
    if (this.mode !== 'pinch') return;
    this.look();
    const held = this.ground(was.x, was.y);
    this.zoom(was.d / now.d, was.x, was.y);
    const turned = Math.atan2(Math.sin(now.a - was.a), Math.cos(now.a - was.a));
    this.twist += turned;
    if (this.twisting) this.turn(turned, 0);
    else this.twisting = Math.abs(this.twist) > TWIST_SLOP;
    this.hold(held, now.x, now.y);
  }

  private up = (e: PointerEvent) => {
    if (!this.fingers.delete(e.pointerId)) return;
    // Lifting one finger of two leaves the other sliding the table from where it is.
    if (this.fingers.size === 1) {
      const [f] = this.fingers.values();
      this.mode = 'pan';
      this.moved = true;
      this.look();
      this.grabbed.copy(this.ground(f.x, f.y));
    } else if (this.fingers.size === 0) this.mode = 'none';
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!this.enabled) return;
    const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    if (!px) return;
    if (!this.zoomLeft) this.onMove?.();
    // A trackpad pinch arrives as a wheel with Ctrl held, in much smaller steps.
    this.zoomLeft = THREE.MathUtils.clamp(this.zoomLeft + THREE.MathUtils.clamp(px * (e.ctrlKey ? 0.01 : 0.0018), -0.3, 0.3), -1.2, 1.2);
    this.zoomAt = { x: e.clientX, y: e.clientY };
  };
}
