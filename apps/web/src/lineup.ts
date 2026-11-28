// Dev page (not part of the game): every hull side by side, seen from above, for comparing sizes.
// Open /lineup.html?mode=table (as drawn in the games) or ?mode=story (assumed real lengths); &focus=Fighter,Corvette limits the groups.
import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { loadShipModels } from './shipAsset';
import { buildShip } from './visuals';
import { MODEL_SCALE } from './scene';
import { loadFleetModels } from './fleet/fleetScene';

const mode = new URLSearchParams(location.search).get('mode') ?? 'table';
const focus = new URLSearchParams(location.search).get('focus');
// [type id, label, group, story length in metres]
const SHIPS: [string, string, string, number][] = [
  ['javelin', 'Javelin Interceptor', 'Fighter', 10],
  ['wasp', 'Wasp Interceptor', 'Fighter', 9],
  ['kestrel', 'Kestrel Fighter', 'Fighter', 12],
  ['anvil', 'Anvil Bomber', 'Bomber', 16],
  ['wayfarer', 'Wayfarer Light Freighter', 'Freighter', 30],
  ['bulwark', 'Bulwark Gunship', 'Freighter', 38],
  ['medic', 'Medevac Tender', 'Freighter', 60],
  ['fleet-cutter', 'Cutter Raider', 'Corvette', 140],
  ['fleet-lancer', 'Lancer Corvette', 'Corvette', 150],
  ['fleet-marauder', 'Marauder Gunship', 'Frigate', 280],
  ['fleet-warden', 'Warden Frigate', 'Frigate', 300],
  ['fleet-bastion', 'Bastion Cruiser', 'Capital ship', 650],
  ['fleet-tyrant', 'Tyrant Dreadnought', 'Capital ship', 800],
];

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
document.body.style.margin = '0';
document.body.style.background = '#05070d';
document.body.appendChild(renderer.domElement);
const labels = new CSS2DRenderer();
labels.setSize(innerWidth, innerHeight);
Object.assign(labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
document.body.appendChild(labels.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b14);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new THREE.HemisphereLight(0x9bb7ff, 0x0b0b18, 1.0));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(-300, 800, 600);
scene.add(sun);

const title = document.createElement('div');
Object.assign(title.style, { position: 'absolute', left: '20px', top: '14px', color: '#dbe4f5', font: '600 18px system-ui', textShadow: '0 0 4px #000' });
title.innerHTML = mode === 'story'
  ? 'Story scale <span style="color:#8796b3;font-weight:400;font-size:14px">· assumed real lengths (fighter ≈ 12 m, cruiser ≈ 650 m). Seen from above. Grid: 50 m squares.</span>'
  : 'As drawn in the games <span style="color:#8796b3;font-weight:400;font-size:14px">· fighters and freighters at squadron-table size, corvettes and up at fleet-table size. Seen from above. Grid: 5 cm squares.</span>';
document.body.appendChild(title);

void (async () => {
  await Promise.all([loadShipModels(renderer), loadFleetModels()]);
  const story = mode === 'story';
  // One row, sterns on a line, noses pointing up the screen; seen straight down with no perspective.
  let x = 0;
  const items: { len: number; beam: number; x: number; name: string; group: string; metres: number; h: number }[] = [];
  for (const [id, name, group, metres] of SHIPS) {
    if (focus && !focus.split(',').includes(group)) continue;
    const { model } = buildShip(id, 0x57c7ff, 'blue');
    if (!id.startsWith('fleet-')) model.scale.setScalar(MODEL_SCALE);
    let box = new THREE.Box3().setFromObject(model);
    let len = box.max.x - box.min.x;
    if (story) { model.scale.multiplyScalar(metres / len); box = new THREE.Box3().setFromObject(model); len = box.max.x - box.min.x; }
    const beam = box.max.z - box.min.z;
    const pivot = new THREE.Group();
    pivot.add(model);
    model.position.set(-box.min.x, -box.min.y, -(box.min.z + box.max.z) / 2);
    pivot.rotation.y = Math.PI / 2; // +x (the nose) points up the screen (-z)
    const gap = Math.max(beam * 0.35, story ? 4 : 8);
    x += beam / 2;
    pivot.position.set(x, 0, 0);
    scene.add(pivot);
    items.push({ len, beam, x, name, group, metres, h: box.max.y - box.min.y });
    x += beam / 2 + gap;
  }
  const maxLen = Math.max(...items.map((i) => i.len));
  const width = x;
  // Labels below the sterns, alternating two rows so narrow neighbours don't collide.
  items.forEach((it, i) => {
    const el = document.createElement('div');
    const drop = i % 2 ? 50 : 6;
    el.innerHTML = `<div style="width:1px;height:${drop}px;background:#3a5070;margin:0 auto"></div>
      <div style="color:#dbe4f5;font:12px system-ui;text-align:center;background:rgba(5,8,15,.85);border:1px solid #24324f;border-radius:5px;padding:2px 6px;white-space:nowrap">
      <b>${it.name}</b><br><span style="color:#8796b3">${it.group} · ${story ? `${it.metres} m` : `${Math.round(it.len)} mm`}</span></div>`;
    const lbl = new CSS2DObject(el);
    lbl.center.set(0.5, 0);
    lbl.position.set(it.x, 0, 0);
    scene.add(lbl);
  });
  const cell = story ? 50 : 50;
  const span = Math.max(width, maxLen) * 1.2;
  const grid = new THREE.GridHelper(Math.ceil(span * 2 / cell) * cell, Math.ceil(span * 2 / cell), 0x2a4470, 0x182640);
  grid.position.set(width / 2, -1, 0);
  scene.add(grid);
  // Fit the row: width across, length up, room below for labels.
  const aspect = innerWidth / innerHeight;
  let halfW = width * 0.56, halfH = maxLen * 0.68;
  if (halfW / halfH > aspect) halfH = halfW / aspect; else halfW = halfH * aspect;
  const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 1, 100000);
  camera.position.set(width / 2, 5000, -maxLen * 0.42);
  camera.up.set(0, 0, -1);
  camera.lookAt(width / 2, 0, -maxLen * 0.42);
  renderer.render(scene, camera);
  labels.render(scene, camera);
  document.body.dataset.ready = '1';
})();
