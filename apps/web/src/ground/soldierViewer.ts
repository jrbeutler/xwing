// Dev page (not part of the game): every soldier in the mission's light, in any clip. Open /soldier-viewer.html.
// Keys: 1-9, 0, - and the letters from Q on choose what they do, in the order of DO; F swaps men and women. ?fine in the address dresses them as on a detailed place. window.__sv has what screenshots need.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { ClassId } from '@xw/ground';
import { Trooper, loadSoldiers } from './trooper';
import { dressSoldiers } from './soldierAsset';
import { RISE, RUNGS, TOWARD, ladder } from './battlefieldKit';

const ALL: ClassId[] = ['assault', 'heavy', 'sharpshooter', 'medic', 'comms', 'trooper', 'raider', 'gunner', 'captain'];
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.style.margin = '0'; document.body.append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 200), controls = new OrbitControls(camera, renderer.domElement);
scene.background = new THREE.Color(0x3a2a2c);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.3;
const sun = new THREE.DirectionalLight(0xffc896, 3); sun.position.set(-8, 12, 10); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7a6454, roughness: 0.95 })); floor.receiveShadow = true;
scene.add(sun, new THREE.HemisphereLight(0x8ea4e0, 0x5a3b2c, 1.1), floor, new THREE.GridHelper(60, 40, 0x443830, 0x544840));
camera.position.set(0, 1.7, 6.5); controls.target.set(0, 1, 0); controls.update();
let men: Trooper[] = [], female = false, high: number | null = null, time = 0;
const props: THREE.Object3D[] = [];
const DO: Record<string, (t: Trooper) => void> = {
  idle: () => {}, run: (t) => t.walk(5.6), aim: (t) => { t.pose = 'aim'; }, low_aim: (t) => { t.pose = 'aim'; t.low = true; }, low: (t) => { t.hiding = { cover: 1, shoulder: 'l', tight: false }; }, curl: (t) => { t.hiding = { cover: 1, shoulder: 'l', tight: true }; },
  high: (t) => { t.hiding = { cover: 2, shoulder: 'l', tight: false }; }, tight: (t) => { t.hiding = { cover: 2, shoulder: 'r', tight: true }; }, throw: (t) => { t.toss(); }, fall: (t) => t.fall(), die: (t) => t.fall(true),
  reload: (t) => { t.act('reload'); }, low_reload: (t) => { DO.low(t); t.act('reload'); }, pistol: (t) => { t.pose = 'aim'; t.hold('pistol'); }, low_pistol: (t) => { t.low = true; DO.pistol(t); }, brace: (t) => { t.pose = 'aim'; t.braced = true; },
  heal: (t) => { t.act('heal'); }, heal_self: (t) => { t.act('heal_self'); }, treat: (t) => { t.act('treat'); }, plant: (t) => { t.act('plant'); }, lift: (t) => { t.laden = true; t.act('lift'); }, signal: (t) => { t.act('signal'); }, alert: (t) => { t.act('alert'); }, flinch: (t) => t.flinch(),
  carry: (t) => { t.laden = true; }, low_carry: (t) => { t.laden = true; DO.low(t); }, carry_run: (t) => { t.laden = true; t.walk(3.6); },
  // Up and down a ladder, over and over. `__sv.high` holds them at a height.
  climb: (t) => { const at = t.position.clone().addScaledVector(TOWARD[3], 0.4), o = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0xc98d2c }); ladder(o, 3, { rail: m, rung: m }); o.position.copy(at).addScaledVector(TOWARD[3], RUNGS.out - 0.75); scene.add(o); props.push(o); t.ladder = { at, way: TOWARD[3], half: RUNGS.half, gap: RUNGS.gap, count: RUNGS.count }; },
};
const KEYS = '1234567890-qwertyuiopasdghjklz';
function line(what = 'idle', yaw = 0) {
  for (const m of men) m.dispose();
  for (const o of props.splice(0)) o.removeFromParent();
  men = ALL.map((c, i) => { const m = Trooper.make(c, i < 4 ? 'p1' : 'p2', female); m.position.set((i - 3.5) * 1.25, 0, 0); m.rotation.y = yaw; scene.add(m); DO[what]?.(m); return m; });
}
addEventListener('keydown', (e) => { if (e.key === 'f') { female = !female; line(); } const k = Object.keys(DO)[KEYS.indexOf(e.key)]; if (k) line(k); });
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => { const dt = Math.min(0.05, clock.getDelta()); time += dt; for (const m of men) { if (m.ladder) m.position.y = high ?? RISE * (0.5 - 0.5 * Math.cos(time * 1.5)); m.update(dt); } controls.update(); renderer.render(scene, camera); });
const fine = new URLSearchParams(location.search).has('fine') ? import('./soldierFine').then(async (f) => { await f.loadFine(); dressSoldiers(f.makeFine(0x8a7260)); }) : null;
void Promise.all([loadSoldiers(), fine]).then(() => { line(); Object.assign(window, { __sv: { line, men: () => men, camera, controls, renderer, sex: (f: boolean) => { female = f; }, high: (y: number | null) => { high = y; } } }); });
