import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { TableControls } from '../src/tableControls';

const SIZE = { w: 1600, h: 900 };
let dom: EventTarget, cam: THREE.PerspectiveCamera, c: TableControls;
const fire = (type: string, x: number, y: number, more: object = {}) =>
  dom.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, deltaMode: 0, ...more }));
const finger = (type: string, id: number, x: number, y: number) => fire(type, x, y, { pointerId: id, pointerType: 'touch', isPrimary: id === 1 });
/** Where a point of the table is on the screen. */
const onScreen = (p: THREE.Vector3) => { const v = p.clone().project(cam); return { x: ((v.x + 1) / 2) * SIZE.w, y: ((1 - v.y) / 2) * SIZE.h }; };
const expectAt = (p: THREE.Vector3, x: number, y: number) => { const s = onScreen(p); expect(s.x).toBeCloseTo(x, 3); expect(s.y).toBeCloseTo(y, 3); };
const settle = () => { for (let i = 0; i < 90; i++) c.update(1 / 60); };
const distance = () => cam.position.distanceTo(c.target);

beforeEach(() => {
  dom = Object.assign(new EventTarget(), { style: {}, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: SIZE.w, height: SIZE.h }) });
  cam = new THREE.PerspectiveCamera(42, SIZE.w / SIZE.h, 1, 30000);
  cam.position.set(200, 700, 650);
  c = new TableControls(cam, dom as unknown as HTMLElement);
  c.update();
});

describe('table controls', () => {
  it('a drag keeps the grabbed point under the pointer', () => {
    fire('pointerdown', 700, 500);
    fire('pointermove', 710, 500);
    const g = c.ground(710, 500);
    fire('pointermove', 900, 300);
    expectAt(g, 900, 300);
    fire('pointermove', 500, 700);
    expectAt(g, 500, 700);
    expect(c.moved).toBe(true);
  });
  it('a click moves nothing', () => {
    let told = 0; c.onMove = () => told++;
    const p = cam.position.clone();
    fire('pointerdown', 700, 500); fire('pointermove', 703, 502); fire('pointerup', 703, 502);
    expect([cam.position.equals(p), c.moved, told]).toEqual([true, false, 0]);
  });
  it('the wheel zooms to the pointer, both ways, within the limits', () => {
    const g = c.ground(1100, 300), d = distance();
    fire('wheel', 1100, 300, { deltaY: -120 }); settle();
    expect(distance()).toBeLessThan(d * 0.9);
    expectAt(g, 1100, 300);
    fire('wheel', 1100, 300, { deltaY: 120 }); settle();
    expect(distance()).toBeCloseTo(d, 3);
    for (let i = 0; i < 40; i++) { fire('wheel', 1100, 300, { deltaY: -500 }); settle(); }
    expect(distance()).toBeCloseTo(c.minDistance, 3);
  });
  it('a pinch zooms about the fingers and follows them', () => {
    finger('pointerdown', 1, 600, 400); finger('pointerdown', 2, 800, 400);
    finger('pointermove', 1, 570, 400); finger('pointermove', 2, 830, 400);
    const g = c.ground(700, 400), d = distance();
    finger('pointermove', 1, 440, 400); finger('pointermove', 2, 960, 400);
    expect(distance()).toBeCloseTo(d / 2, 0);
    expectAt(g, 700, 400);
  });
  it('a twist turns the table with the fingers', () => {
    finger('pointerdown', 1, 600, 450); finger('pointerdown', 2, 1000, 450);
    const at = (a: number) => { finger('pointermove', 1, 800 - 200 * Math.cos(a), 450 - 200 * Math.sin(a)); finger('pointermove', 2, 800 + 200 * Math.cos(a), 450 + 200 * Math.sin(a)); };
    cam.position.set(0, 1000, 1); c.update(); // from overhead, so screen angles are table angles
    for (let a = 0.05; a < 0.4; a += 0.05) at(a);
    const p = c.ground(1000, 450), q = c.ground(600, 450);
    at(0.6);
    const s = onScreen(p), r = onScreen(q);
    expect(Math.atan2(s.y - r.y, s.x - r.x)).toBeGreaterThan(0.15);
  });
  it('two fingers together tilt, and a right-drag turns, down to the limit', () => {
    const polar = () => new THREE.Spherical().setFromVector3(cam.position.clone().sub(c.target)).phi;
    const p = polar();
    finger('pointerdown', 1, 600, 500); finger('pointerdown', 2, 800, 500);
    for (let y = 490; y > 400; y -= 10) { finger('pointermove', 1, 600, y); finger('pointermove', 2, 800, y); }
    expect(polar()).toBeGreaterThan(p + 0.2);
    finger('pointerup', 1, 600, 410); finger('pointerup', 2, 800, 410);
    fire('pointerdown', 800, 800, { button: 2 }); for (let y = 780; y > 0; y -= 20) fire('pointermove', 800, y);
    expect(polar()).toBeCloseTo(c.maxPolarAngle, 5);
  });
  it('leaves a finger the game wants alone', () => {
    c.claims = () => true;
    const p = cam.position.clone();
    finger('pointerdown', 1, 600, 500); finger('pointermove', 1, 800, 300);
    expect([cam.position.equals(p), c.moved]).toEqual([true, false]);
  });
});
