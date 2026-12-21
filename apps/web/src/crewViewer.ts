// Dev page (not part of the game): every crew character on a hangar floor. Open /crew-viewer.html (npm run dev -w @xw/web).
// A line-up (clip switcher + suit tint apply to the selected character or to all of them), walkers circling, a patient on a
// bed, a talking pair and the hangar droids. Camera presets: close, and ~20 m (the game's typical distance).
// ?px=1 forces pixel ratio 1 (phone-like fill), ?ui=0 hides the panel (screenshots); window.__crewReady is set once loaded.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CREW_CLIPS, CREW_IDS, WALK_SPEED, loadCrew, spawnCrew, type CrewId, type CrewMember } from './crewAsset';
import { DROID_IDS, loadDroids, makeDroid, type Droid } from './droidAsset';

const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(params.get('px') ? Number(params.get('px')) : Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.style.margin = '0';
document.body.style.background = '#05070d';
document.body.style.overflow = 'hidden';
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x10141c);
scene.fog = new THREE.Fog(0x10141c, 30, 70);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;
scene.add(new THREE.HemisphereLight(0xbcd0ff, 0x30302a, 1.2));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
sun.position.set(-6, 14, 9);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 40 });
sun.shadow.bias = -0.0005;
scene.add(sun);

// hangar floor: 1 m grid with 5 m lines
const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.8, metalness: 0.1 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const grid = new THREE.GridHelper(80, 80, 0x5a6270, 0x4a515c);
(grid.material as THREE.Material).transparent = true;
(grid.material as THREE.Material).opacity = 0.35;
grid.position.y = 0.002;
scene.add(grid);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 200);
const controls = new OrbitControls(camera, renderer.domElement);
const VIEWS = {
  close: { pos: new THREE.Vector3(0, 2.2, 9), target: new THREE.Vector3(0, 1.0, 0) },
  far: { pos: new THREE.Vector3(4, 9, 22), target: new THREE.Vector3(0, 0.8, 1) },
  bay: { pos: new THREE.Vector3(10, 3.2, 1.5), target: new THREE.Vector3(7, 0.8, -3.5) },
};
const setView = (v: keyof typeof VIEWS) => { camera.position.copy(VIEWS[v].pos); controls.target.copy(VIEWS[v].target); controls.update(); };
setView((params.get('view') as keyof typeof VIEWS) ?? 'close');
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- UI
const ui = document.createElement('div');
Object.assign(ui.style, {
  position: 'absolute', left: '10px', top: '10px', padding: '8px 10px', background: 'rgba(8,12,20,0.78)', color: '#dbe4f5',
  font: '13px system-ui', borderRadius: '6px', lineHeight: '1.7', maxWidth: '360px', display: params.get('ui') === '0' ? 'none' : 'block',
});
document.body.appendChild(ui);
const stats = document.createElement('div');
Object.assign(stats.style, { position: 'absolute', right: '10px', top: '10px', color: '#dbe4f5', font: '12px ui-monospace, monospace', background: 'rgba(8,12,20,0.7)', padding: '6px 8px', borderRadius: '6px', whiteSpace: 'pre' });
document.body.appendChild(stats);
const button = (label: string, on: () => void, parent: HTMLElement = ui) => {
  const b = document.createElement('button');
  b.textContent = label;
  Object.assign(b.style, { margin: '2px', padding: '2px 8px', background: '#1e2a3f', color: '#dbe4f5', border: '1px solid #33476a', borderRadius: '4px', cursor: 'pointer' });
  b.onclick = on;
  parent.appendChild(b);
  return b;
};
const row = (label: string) => {
  const d = document.createElement('div');
  d.innerHTML = `<span style="color:#8796b3">${label}</span> `;
  ui.appendChild(d);
  return d;
};
ui.innerHTML = '<b>Crew viewer</b> <span style="color:#8796b3">loading…</span>';

// ---------------------------------------------------------------- population
interface Walker { m: CrewMember; centre: THREE.Vector3; r: number; a: number; dir: 1 | -1; v: number }
const lineup: CrewMember[] = [];
const walkers: Walker[] = [];
const others: CrewMember[] = [];
const droids: { d: Droid; centre: THREE.Vector3; r: number; a: number; v: number }[] = [];

const place = (m: CrewMember, x: number, z: number, yaw = 0) => {
  m.position.set(x, 0, z);
  m.rotation.y = yaw;
  scene.add(m);
  return m;
};

void (async () => {
  const [crew] = await Promise.all([loadCrew(), loadDroids(renderer).catch((e) => { console.warn('droids failed to load', e); return null; })]);
  // line-up, facing the camera (+Z), 1.4 m apart
  CREW_IDS.forEach((id, i) => {
    const m = spawnCrew(id)!;
    lineup.push(place(m, (i - (CREW_IDS.length - 1) / 2) * 1.4, 0));
  });
  // walkers circling behind the line-up, with other suit colours
  const walk = (id: CrewId, r: number, a: number, dir: 1 | -1, tint?: number, v = WALK_SPEED) => {
    const m = spawnCrew(id, { tint, clip: 'walk' })!;
    m.setWalkSpeed(v);
    scene.add(m);
    walkers.push({ m, centre: new THREE.Vector3(0, 0, -7), r, a, dir, v });
  };
  walk('pilot_m', 3.2, 0, 1, 0x2f4f8f);
  walk('pilot_f', 3.2, Math.PI, 1);
  walk('deck_a', 5.0, 1.0, -1, 0xc89a1a, 1.1);
  walk('medic', 5.0, 4.0, -1, undefined, 1.0);
  // a talking pair
  others.push(place(spawnCrew('deck_b', { clip: 'talk' })!, -7, -2.5, Math.PI / 2 - 0.4));
  others.push(place(spawnCrew('pilot_m', { clip: 'idle', tint: 0x5a5f2a })!, -5.8, -2.3, -Math.PI / 2 + 0.3));
  // med bay: a patient on a bed, a medic beside it
  const bed = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.5, 2.1), new THREE.MeshStandardMaterial({ color: 0x8a9099, roughness: 0.5, metalness: 0.4 }));
  frame.position.y = 0.25;
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 2.0), new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.9 }));
  mattress.position.y = 0.57;
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 0.35), new THREE.MeshStandardMaterial({ color: 0xf0f2f4, roughness: 0.9 }));
  pillow.position.set(0, 0.68, -0.8);
  for (const p of [frame, mattress, pillow]) { p.castShadow = p.receiveShadow = true; bed.add(p); }
  bed.position.set(7, 0, -3.5);
  scene.add(bed);
  const patient = spawnCrew('patient', { clip: 'lie' })!;
  patient.position.set(0, 0.64, 0.05); // back on the mattress top, head on the pillow (towards -Z)
  bed.add(patient);
  others.push(patient);
  others.push(place(spawnCrew('medic', { clip: 'idle' })!, 7.9, -3.2, -Math.PI / 2));
  // droids roaming the outer ring
  if (crew) {
    DROID_IDS.forEach((id, i) => {
      const d = makeDroid(id);
      if (!d) return;
      scene.add(d);
      droids.push({ d, centre: new THREE.Vector3(0, 0, -7), r: 7.5, a: (i * Math.PI * 2) / DROID_IDS.length, v: 0.9 });
    });
  }

  // UI
  ui.innerHTML = '<b>Crew viewer</b> <span style="color:#8796b3">· drag to orbit</span>';
  let target: CrewMember | null = null;
  const sel = row('character');
  const selectBtns: HTMLButtonElement[] = [];
  const mark = (b: HTMLButtonElement) => { for (const x of selectBtns) x.style.background = '#1e2a3f'; b.style.background = '#3d5a8a'; };
  const allBtn = button('all', () => { target = null; mark(allBtn); }, sel);
  selectBtns.push(allBtn);
  lineup.forEach((m) => { const b = button(m.crewId, () => { target = m; mark(b); }, sel); selectBtns.push(b); });
  mark(allBtn);
  const clips = row('clip');
  for (const c of CREW_CLIPS) button(c, () => { for (const m of target ? [target] : lineup) m.play(c); }, clips);
  const tint = row('suit');
  for (const [name, hex] of [['default', -1], ['blue', 0x2f4f8f], ['red', 0x8a1c14], ['olive', 0x55602a], ['white', 0xd8d8d2], ['black', 0x18191c]] as const) {
    button(name, () => {
      for (const m of target ? [target] : lineup) {
        if (hex < 0) { const d = m.template.meta?.suitColor; if (d) m.setTint(new THREE.Color().setRGB(d[0], d[1], d[2], THREE.LinearSRGBColorSpace)); }
        else m.setTint(hex);
      }
    }, tint);
  }
  const view = row('view');
  for (const v of Object.keys(VIEWS) as (keyof typeof VIEWS)[]) button(v, () => setView(v), view);
  const info = document.createElement('div');
  info.style.color = '#8796b3';
  info.innerHTML = CREW_IDS.map((id) => {
    const t = crew[id];
    return `${id}: ${t.meta?.tris ?? '?'} tris, ${t.meta?.bones ?? '?'} bones, ${t.height.toFixed(2)} m`;
  }).join('<br>');
  ui.appendChild(info);
  (window as unknown as { __crewReady: boolean }).__crewReady = true;
})().catch((e) => {
  ui.innerHTML = `<b style="color:#f88">failed to load: ${String(e)}</b>`;
  console.error(e);
});

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
let fps = 60;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  for (const w of walkers) {
    w.a += (w.dir * w.v * dt) / w.r;
    const x = Math.cos(w.a), z = Math.sin(w.a);
    w.m.position.set(w.centre.x + w.r * x, 0, w.centre.z + w.r * z);
    // face along the tangent (the model faces +Z)
    w.m.rotation.y = Math.atan2(-z * w.dir, x * w.dir);
    w.m.update(dt);
  }
  for (const m of lineup) m.update(dt);
  for (const m of others) m.update(dt);
  for (const d of droids) {
    d.a -= (d.v * dt) / d.r;
    d.d.position.set(d.centre.x + d.r * Math.cos(d.a), 0, d.centre.z + d.r * Math.sin(d.a));
    // droids face +X: point +X along the (clockwise) tangent
    d.d.rotation.y = Math.atan2(Math.cos(d.a), Math.sin(d.a));
    d.d.update(dt, d.v);
  }
  controls.update();
  renderer.render(scene, camera);
  const r = renderer.info.render;
  stats.textContent = `${fps.toFixed(0)} fps\n${r.triangles.toLocaleString()} tris\n${r.calls} draw calls\n${walkers.length + lineup.length + others.length} crew`;
});
