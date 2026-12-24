// The bridge of the Long Watch, built round the war map's hologram so that opening the map is one camera move toward
// the table. It is drawn at the map's scale: the table is about 5 m across, so a metre is `M` map units.
import * as THREE from 'three';
import { loadCrew, spawnCrew, type CrewClip, type CrewId, type CrewMember } from '../crewAsset';
import { buildShip } from '../visuals';

const M = 330;
/** The table's top, just under the hologram, and the deck a metre below it. */
const TOP = -60, DECK = TOP - M * 0.95;
const BACK = -M * 8, HALF = M * 8.5, CEIL = DECK + M * 4.6;
const TEAM = 0x57c7ff;
/** The planet outside, by system: day side, and the glow round its rim. */
const SKIES: Record<string, [number, number]> = { haven: [0x3f7fb0, 0x5fb0ff], relay: [0x7d8aa0, 0xa9c4ff], depot: [0x9a7350, 0xffc488], gate: [0x6a5aa0, 0xb09aff], blackreef: [0x7a3a30, 0xff7a5a] };

/** A console's screen: a dark ground with a trace or a scope, and columns of readouts. */
function display(kind: number) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b1a24'; g.fillRect(0, 0, 512, 320);
  g.strokeStyle = '#ffffff30'; g.lineWidth = 1.5;
  for (let x = 24; x <= 344; x += 40) { g.beginPath(); g.moveTo(x, 24); g.lineTo(x, 296); g.stroke(); }
  for (let y = 24; y <= 296; y += 34) { g.beginPath(); g.moveTo(24, y); g.lineTo(344, y); g.stroke(); }
  g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.beginPath();
  if (kind) { for (const r of [40, 80, 120]) { g.moveTo(184 + r, 160); g.arc(184, 160, r, 0, Math.PI * 2); } g.moveTo(184, 160); g.lineTo(272, 78); }
  else for (let x = 24; x <= 344; x += 4) g.lineTo(x, 160 + Math.sin(x / 23) * 52 + Math.sin(x / 7.3) * 22);
  g.stroke();
  for (let i = 0; i < 13; i++) { g.fillStyle = i % 4 ? '#ffffff90' : '#ffffff'; g.fillRect(372, 28 + i * 21, 36 + ((i * 47 + kind * 31) % 80), 9); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Bridge {
  readonly group = new THREE.Group();
  private people: CrewMember[] = [];
  private outside = new THREE.Group();
  private planet: THREE.ShaderMaterial;
  private lights: { l: THREE.Light; full: number }[] = [];
  /** Unlit strips and screens, which have to be dimmed by hand. */
  private glows: { m: THREE.MeshBasicMaterial; full: THREE.Color }[] = [];
  private wanted = false;
  private seen = '';
  private level = -1;

  constructor(private calm: boolean) {
    const dark = new THREE.MeshStandardMaterial({ color: 0x141a22, roughness: 0.55, metalness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x38424f, roughness: 0.5, metalness: 0.6 });
    const deck = new THREE.MeshStandardMaterial({ color: 0x10151c, roughness: 0.35, metalness: 0.5 });
    const strip = this.glow(TEAM, 0.75), warm = this.glow(0xffb36b, 0.7), screen = this.glow(0x4fb4e0, 0.8, display(0)), teal = this.glow(0x45d8c2, 0.75, display(1));
    const g = this.group;
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0, into: THREE.Object3D = g) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w * M, h * M, d * M), m);
      b.position.set(x * M, DECK + y * M, z * M); b.rotation.y = ry; into.add(b); return b;
    };
    const disc = (r0: number, r1: number, h: number, m: THREE.Material, y: number) => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r0 * M, r1 * M, h * M, 72), m);
      c.position.y = DECK + y * M; g.add(c); return c;
    };
    const hoop = (r: number, tube: number, m: THREE.Material, y: number) => {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r * M, tube * M, 8, 96), m);
      t.rotation.x = Math.PI / 2; t.position.y = DECK + y * M; g.add(t);
    };

    // The deck, a step round the table, and the table: a dark drum with a lit rim.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, M * 26), deck);
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, DECK, M * 5); g.add(floor);
    disc(4.1, 4.2, 0.12, dark, 0.06); hoop(4.12, 0.018, strip, 0.13);
    disc(2.72, 2.2, 0.8, dark, 0.52);
    const rim = new THREE.Mesh(new THREE.RingGeometry(2.6 * M, 2.8 * M, 96), steel);
    rim.rotation.x = -Math.PI / 2; rim.position.y = TOP + 4; g.add(rim);
    hoop(2.8, 0.022, strip, 0.93); hoop(2.3, 0.015, strip, 0.2);

    // The window: a sill, a header, slanted posts, and side walls with screens.
    box(17, 0.9, 0.5, dark, 0, 0.45, -8); box(17, 0.05, 0.1, strip, 0, 0.93, -7.72);
    box(17, 0.7, 0.6, dark, 0, 4.4, -8); box(17, 0.04, 0.1, strip, 0, 4.03, -7.7);
    for (const x of [-5.4, -1.8, 1.8, 5.4]) box(0.16, 3.4, 0.3, steel, x, 2.5, -8).rotation.z = x * 0.02;
    for (const s of [-1, 1]) {
      box(0.4, 4.8, 24, dark, s * 8.5, 2.3, 4);
      for (const z of [-6, -2.6, 0.8, 4.2]) {
        box(0.5, 4.8, 0.35, steel, s * 8.25, 2.3, z - 1.7);
        box(0.06, 1.3, 2.1, z === -2.6 ? teal : screen, s * 8.26, 2.3, z);
        box(0.08, 0.05, 2.6, warm, s * 8.25, 3.6, z);
      }
      // Two stations by the window, their screens facing the room.
      for (const x of [3.3, 6]) {
        box(1.9, 0.95, 0.8, dark, s * x, 0.48, -6.1); box(1.9, 0.04, 0.05, strip, s * x, 0.9, -5.68);
        box(1.5, 0.6, 0.04, x > 4 ? teal : screen, s * x, 1.4, -6.4).rotation.x = -0.25;
      }
    }
    // The ceiling is open over the table, which is the way the camera goes to the map.
    const ceil = new THREE.Shape([new THREE.Vector2(-HALF, -M * 8), new THREE.Vector2(HALF, -M * 8), new THREE.Vector2(HALF, M * 9), new THREE.Vector2(-HALF, M * 9)]);
    ceil.holes.push(new THREE.Path().absarc(0, -M * 0.6, M * 5.4, 0, Math.PI * 2, true));
    const top = new THREE.Mesh(new THREE.ShapeGeometry(ceil, 48), new THREE.MeshStandardMaterial({ color: 0x0d1218, roughness: 0.8, metalness: 0.4, side: THREE.DoubleSide }));
    top.rotation.x = Math.PI / 2; top.position.y = CEIL; g.add(top);

    // Light: the hologram from below, a cool wash from the window, a little warmth behind.
    const lamp = (l: THREE.Light, x = 0, y = 0, z = 0) => { l.position.set(x * M, DECK + y * M, z * M); g.add(l); this.lights.push({ l, full: l.intensity }); };
    lamp(new THREE.HemisphereLight(0x9cc4ea, 0x1a2634, 2.2));
    lamp(new THREE.PointLight(0x6fcaff, 900, M * 11, 1), 0, 1.9, 0);
    lamp(new THREE.DirectionalLight(0x9cc8ff, 0.9), 2, 6, -9);
    lamp(new THREE.DirectionalLight(0xffe2c0, 1.5), -4, 5, 9);

    // Outside: stars, the planet of the system the fleet is at, and the fleet's own ships.
    const n = 900, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) p.set([(Math.random() - 0.5) * 24000, (Math.random() - 0.35) * 11000, -9500 - Math.random() * 800], i * 3);
    const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)), new THREE.PointsMaterial({ color: 0x9fb4d8, size: 17 }));
    this.planet = new THREE.ShaderMaterial({
      uniforms: { day: { value: new THREE.Color() }, air: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vN; varying vec3 vP; varying vec3 vV; void main(){ vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.); vV = normalize(cameraPosition - w.xyz); vP = normalize(position); gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform vec3 day; uniform vec3 air; varying vec3 vN; varying vec3 vP; varying vec3 vV;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y), mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
        void main(){ float a = n(vP*4.)*.6 + n(vP*11.)*.28 + n(vP*34.)*.12, c = n(vP*vec3(6.,16.,6.) + n(vP*8.)*2.);
          vec3 col = mix(day*.35, day, smoothstep(.42,.62,a)); col = mix(col, vec3(.8), smoothstep(.58,.9,c)*.5);
          float l = clamp(dot(vN, normalize(vec3(.75,.5,.45))), 0., 1.), rim = pow(1. - clamp(dot(vN,vV),0.,1.), 3.);
          gl_FragColor = vec4(col*l*.5 + air*rim*(l*.5+.03), 1.); }`,
    });
    const planet = new THREE.Mesh(new THREE.SphereGeometry(3600, 80, 56), this.planet);
    planet.position.set(-2900, -2300, -8600);
    this.outside.add(stars, planet);
    g.add(this.outside);
    this.ships.position.set(0, 0, 0);
    this.outside.add(this.ships);
    this.dim(0);
  }
  private ships = new THREE.Group();

  private glow(color: number, k: number, map: THREE.Texture | null = null) {
    const full = new THREE.Color(color).multiplyScalar(k), m = new THREE.MeshBasicMaterial({ color: full.clone(), map });
    this.glows.push({ m, full });
    return m;
  }

  /** Where the fleet is and what is in it: what shows through the window. Ships appear once their models have loaded. */
  scene(at: string, types: string[], ready: boolean) {
    const key = `${at}/${types.join()}/${ready}`;
    if (key === this.seen) return;
    this.seen = key;
    const [day, air] = SKIES[at] ?? SKIES.haven;
    this.planet.uniforms.day.value.set(day); this.planet.uniforms.air.value.set(air);
    this.ships.clear();
    if (!ready) return;
    const spots = [[1500, 760, -5600, 2500], [3500, 260, -7600, 2100], [-600, 1150, -8200, 1700]];
    types.slice(0, spots.length).forEach((t, i) => {
      const { model } = buildShip(`fleet-${t}`, TEAM, 'blue'), [x, y, z, len] = spots[i];
      const b = new THREE.Box3().setFromObject(model), c = b.getCenter(new THREE.Vector3()), k = len / Math.max(1e-3, b.max.x - b.min.x);
      model.scale.multiplyScalar(k); model.position.sub(c.multiplyScalar(k));
      const ship = new THREE.Group(); ship.add(model); ship.position.set(x, y, z); ship.rotation.y = 0.35;
      this.ships.add(ship);
    });
  }

  /** People come aboard the first time the bridge is shown. */
  private board() {
    if (this.wanted) return;
    this.wanted = true;
    void loadCrew().then(() => {
      // Two officers across the table, one beside it, and two at the stations by the window.
      const posts: [CrewId, number, number, number, CrewClip, number][] = [
        ['pilot_m', -3.35, -0.9, Math.PI / 2 - 0.2, 'talk', 0x35536e], ['deck_a', -2.9, -2.1, Math.PI / 3, 'idle', 0x3b4656],
        ['medic', 3.4, -1.1, -Math.PI / 2 + 0.25, 'idle', 0xc8d0d8], ['deck_b', 3.4, -5.1, Math.PI, 'idle', 0x3b4656], ['pilot_f', -6, -5.1, Math.PI, 'idle', 0x35536e],
      ];
      for (const [id, x, z, face, clip, tint] of posts) {
        const c = spawnCrew(id, { clip, tint });
        if (!c) continue;
        const near = Math.hypot(x, z) < 4.1;
        c.scale.setScalar(M); c.position.set(x * M, DECK + (near ? 0.12 * M : 0), z * M); c.rotation.y = face;
        this.people.push(c);
        this.group.add(c);
      }
      for (const c of this.people) c.update(Math.random() * 2);
    }, (e) => console.warn('the bridge crew failed to load', e));
  }

  /** The house lights: 1 on the bridge, 0 once the camera is at the map (nothing is drawn then). */
  dim(k: number) {
    if (k === this.level) return;
    this.level = k;
    this.group.visible = k > 0.01;
    if (k > 0.01) this.board();
    for (const { l, full } of this.lights) l.intensity = full * k;
    for (const { m, full } of this.glows) m.color.copy(full).multiplyScalar(k);
    this.outside.visible = k > 0.35;
  }

  update(dt: number, t: number) {
    if (!this.group.visible || this.calm) return;
    for (const c of this.people) c.update(dt);
    this.ships.children.forEach((s, i) => { s.position.y += Math.sin(t * 0.4 + i * 2) * 0.12; });
  }
}
