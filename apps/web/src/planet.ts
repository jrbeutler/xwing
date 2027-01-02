// A world seen from space: seas or none, dry land and peaks, weather with its shadow below it, a bright edge of air, and night. All of them are
// the same two maps (planetMaps.ts) turned and coloured differently. Put the group where it should be, and call `update` if it is to turn.
import * as THREE from 'three';

interface World {
  /** How high the sea stands on the map (0.5 is the map's own shore, 0 none), and its colours, deep and by the shore. */
  sea: number; deep: number; shore: number;
  /** Low ground where it rains and where it does not, and high ground. */
  low: number; dry: number; high: number;
  /** How far from the poles the ice comes, 0 to 1, and how high the snow line is (1: no snow). */
  ice: number; snow: number;
  /** How much cloud, and its colour. */
  cover: number; cloud: number;
  /** The air at its edge, and how thick it is. */
  air: number; haze: number;
  /** Towns on the night side, or fire in the ground. */
  towns?: number; fire?: number;
  /** Which part of the map faces you, in turns. */
  turn: number;
}
export type WorldId = 'haven' | 'relay' | 'depot' | 'gate' | 'blackreef';
/** The five systems of the war. */
const WORLDS: Record<WorldId, World> = {
  haven: { sea: 0.5, deep: 0x04162f, shore: 0x12566a, low: 0x2b3f20, dry: 0x6b5a3a, high: 0x4a4036, ice: 0.14, snow: 0.86, cover: 0.9, cloud: 0xf2f5f8, air: 0x5aa6ff, haze: 1, towns: 1, turn: 0.4 },
  relay: { sea: 0.4, deep: 0x1d3a52, shore: 0x6f93a6, low: 0x8e9aa5, dry: 0xaab4bc, high: 0x5d666f, ice: 0.62, snow: 0.6, cover: 0.55, cloud: 0xf4f7fa, air: 0xa4c6ff, haze: 0.8, towns: 0.4, turn: 0.62 },
  depot: { sea: 0, deep: 0x3d2413, shore: 0x6b4022, low: 0x8a5429, dry: 0xb98449, high: 0x4a2f20, ice: 0.07, snow: 1, cover: 0.3, cloud: 0xe8cfae, air: 0xffb874, haze: 0.8, towns: 0.5, turn: 0.33 },
  gate: { sea: 0.55, deep: 0x160c33, shore: 0x4b3a86, low: 0x4a3a63, dry: 0x7f6a92, high: 0x3a2f45, ice: 0.14, snow: 0.9, cover: 0.9, cloud: 0xe2d8f2, air: 0xa98cff, haze: 1.1, turn: 0.84 },
  blackreef: { sea: 0, deep: 0x120c0b, shore: 0x1f1513, low: 0x2b1d19, dry: 0x46302a, high: 0x191312, ice: 0, snow: 1, cover: 0.5, cloud: 0x6e5a52, air: 0xff6a3c, haze: 0.9, fire: 1, turn: 0.5 },
};
export const isWorld = (id: string): id is WorldId => id in WORLDS;

/** Shared by the ball and the air round it: where things are, and how the sun falls through the air. */
const VERTEX = 'varying vec3 vAt, vN, vP; varying vec2 vUv; varying mat3 vTurn; void main(){ vUv = uv; vTurn = mat3(modelMatrix); vP = normalize(position); vN = mat3(modelMatrix) * position; vec4 w = modelMatrix * vec4(position, 1.); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const BALL = /* glsl */ `
  uniform sampler2D uLand, uCloud; uniform float uReady, uTurn, uDrift, uGain;
  uniform vec3 uSun, uDeep, uShore, uLow, uDry, uHigh, uVapour, uAir; uniform vec4 uForm, uMore;
  varying vec3 vAt, vN, vP; varying vec2 vUv; varying mat3 vTurn;
  float ground(vec2 p) { return texture2D(uLand, p).r; }
  float sky(vec2 p) { return texture2D(uCloud, p).r; }
  void main() {
    // uForm: sea, ice, snow, cloud. uMore: towns, fire, haze.
    vec3 n = normalize(vN), v = normalize(cameraPosition - vAt), toEast = normalize(vec3(vP.z, 1e-5, -vP.x)), toNorth = cross(vP, toEast);
    vec3 east = normalize(vTurn * toEast), north = normalize(vTurn * toNorth);
    float girth = max(.08, sqrt(1. - vP.y * vP.y)), lat = abs(vP.y);
    vec2 p = vec2(vUv.x + uTurn, 1. - vUv.y), q = p + vec2(uDrift + .37, 0.), e = vec2(1. / 2048., 0.);
    float h = ground(p), near = ground(p * vec2(9., 7.) + .13), nearer = ground(p * vec2(31., 23.) + .4), wet = ground(p * vec2(2., 1.) + vec2(.41, .2));
    float rough = (near - .5) * .6 + (nearer - .5) * .4;
    h += rough * .07;
    float sea = smoothstep(uForm.x + .004, uForm.x - .004, h) * step(.01, uForm.x), up = clamp((h - uForm.x) / max(.1, 1. - uForm.x), 0., 1.);
    vec3 land = mix(uLow, uDry, smoothstep(.38, .62, wet + rough * .35 + up * .15 - abs(lat - .35) * .25));
    land = mix(land, uHigh, smoothstep(.3, .75, up + rough * .5)) * (.72 + 1.1 * near * (.5 + nearer));
    float snow = max(smoothstep(uForm.z, uForm.z + .12, up + lat * lat * .5 + rough * .4), smoothstep(1. - uForm.y, 1. - uForm.y + .05, lat + rough * .22 + (h - .5) * .12) * step(.001, uForm.y));
    vec3 tone = mix(land, mix(uShore, uDeep, smoothstep(0., .1, uForm.x - h)), sea);
    tone = mix(tone, vec3(.72, .77, .82), snow); sea *= 1. - snow;
    // The slope of the ground, and of the cloud over it.
    vec2 lean = vec2(ground(p + e) - ground(p - e) + (ground((p + e * .2) * vec2(9., 7.) + .13) - ground((p - e * .2) * vec2(9., 7.) + .13)) * .5, ground(p - e.yx) - ground(p + e.yx)) * (1. - sea);
    float c = sky(q), fine = sky(q * vec2(6., 5.) + .21), finer = sky(q * vec2(23., 17.) + .6);
    float thick = smoothstep(.06, .92, (c * 1.05 + (fine - .4) * .3 * smoothstep(.02, .4, c) + (finer - .4) * .16 * smoothstep(.02, .3, c)) * uForm.w);
    vec2 puff = vec2(sky(q + e) - sky(q - e), sky(q - e.yx) - sky(q + e.yx)) + vec2(fine - sky(q * vec2(6., 5.) + .21 + e * 2.), fine - sky(q * vec2(6., 5.) + .21 - e.yx * 2.)) * .35;
    vec3 ng = normalize(n - (east * lean.x / girth + north * lean.y) * 5.5), nc = normalize(n - (east * puff.x / girth + north * puff.y) * 1.1);
    vec2 off = vec2(dot(uSun, east) / girth, -dot(uSun, north)) * .0016;
    float shade = smoothstep(.1, .9, sky(q + off) * uForm.w * 1.05), high = dot(n, uSun);
    float day = smoothstep(-.07, .12, high);
    vec3 dusk = mix(vec3(1., .42, .2), vec3(1.), smoothstep(-.02, .28, high));
    float lg = clamp(dot(ng, uSun), 0., 1.), lc = clamp(dot(nc, uSun) * .9 + .1, 0., 1.);
    vec3 ball = tone * lg * (1. - shade * .62);
    float glint = pow(max(dot(reflect(-uSun, normalize(n + (east * (near - .5) + north * (nearer - .5)) * .05)), v), 0.), 42.) * sea;
    ball += vec3(1., .93, .8) * glint * .55 * (1. - shade);
    ball = mix(ball, uVapour * lc, thick * .94) * dusk * day;
    // Night: towns by the shore, seen through thin cloud, or fire in the low ground.
    float dark = 1. - smoothstep(-.12, .05, high);
    float town = smoothstep(.66, .8, nearer * .6 + ground(p * vec2(97., 71.)) * .5) * smoothstep(.58, .7, near) * (1. - sea) * (1. - snow) * step(.01, up) * smoothstep(.45, .04, up);
    ball += vec3(1., .62, .26) * town * uMore.x * dark * (1. - thick * .9) * .9;
    float crack = smoothstep(.055, .0, abs(near - .5)) * smoothstep(.56, .42, h) + smoothstep(.02, .0, abs(nearer - .5)) * smoothstep(.5, .36, h);
    ball += vec3(1., .22, .04) * crack * uMore.y * (1. - thick * .85) * mix(.35, 1.1, dark);
    // Air: a thin veil over everything, thicker toward the edge.
    float edge = 1. - clamp(dot(n, v), 0., 1.), veil = (.05 + .32 * pow(edge, 2.2) + .62 * pow(edge, 7.)) * uMore.z;
    ball = mix(ball, uAir * (.16 + .84 * edge), clamp(veil, 0., .85) * day) + uAir * veil * day * .12;
    vec3 plain = uLow * clamp(high, 0., 1.) * .5 + uAir * pow(edge, 3.) * day * .6;
    gl_FragColor = vec4(mix(plain, ball, uReady) * uGain, 1.);
  }`;
const HALO = /* glsl */ `
  uniform vec3 uSun, uAir, uMid; uniform float uR, uGain; uniform vec4 uMore; varying vec3 vAt;
  void main() {
    // How high above the ground the line of sight passes, and whether the sun is up there.
    vec3 d = normalize(vAt - cameraPosition), m = uMid - cameraPosition, near = d * dot(m, d) - m;
    float up = (length(near) / uR - 1.) / .03, sun = smoothstep(-.25, .35, dot(normalize(near), uSun));
    gl_FragColor = vec4(uAir * (exp(-max(up, 0.) * 3.6) - .027) * smoothstep(-.12, .02, up) * sun * .95 * uMore.z * uGain, 1.);
  }`;

export class Planet {
  readonly group = new THREE.Group();
  private u = {
    uLand: { value: null as THREE.Texture | null }, uCloud: { value: null as THREE.Texture | null }, uReady: { value: 0 }, uTurn: { value: 0 }, uDrift: { value: 0 }, uGain: { value: 1 }, uR: { value: 1 }, uMid: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3() }, uDeep: { value: new THREE.Color() }, uShore: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uDry: { value: new THREE.Color() }, uHigh: { value: new THREE.Color() },
    uVapour: { value: new THREE.Color() }, uAir: { value: new THREE.Color() }, uForm: { value: new THREE.Vector4() }, uMore: { value: new THREE.Vector4() },
  };
  /** `sun`: which way the light comes from. `gain`: how bright it is. `tilt`: how far over its poles lean. `turn`: which side of it is toward you, if not the usual. */
  constructor(r: number, world: WorldId, o: { sun: THREE.Vector3; gain?: number; tilt?: number; turn?: number }) {
    this.u.uSun.value.copy(o.sun).normalize(); this.u.uGain.value = o.gain ?? 1; this.u.uR.value = r;
    const mat = (fragmentShader: string, more: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERTEX, fragmentShader, fog: false, ...more });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 128, 80), mat(BALL));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(r * 1.045, 96, 64), mat(HALO, { side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.onBeforeRender = () => { this.u.uMid.value.setFromMatrixPosition(this.group.matrixWorld); this.u.uR.value = r * this.group.matrixWorld.getMaxScaleOnAxis(); };
    ball.rotation.z = o.tilt ?? 0.3;
    this.group.add(ball, halo);
    this.become(world);
    if (o.turn !== undefined) this.u.uTurn.value = o.turn;
    void import('./planetMaps').then((m) => m.maps).then(([land, cloud]) => { this.u.uLand.value = land; this.u.uCloud.value = cloud; this.u.uReady.value = 1; }, (e) => console.warn('the planet maps failed to load', e));
  }
  become(id: WorldId) {
    const w = WORLDS[id], u = this.u;
    for (const [k, c] of [[u.uDeep, w.deep], [u.uShore, w.shore], [u.uLow, w.low], [u.uDry, w.dry], [u.uHigh, w.high], [u.uVapour, w.cloud], [u.uAir, w.air]] as const) k.value.set(c);
    u.uForm.value.set(w.sea, w.ice, w.snow, w.cover); u.uMore.value.set(w.towns ?? 0, w.fire ?? 0, w.haze, 0); u.uTurn.value = w.turn;
  }
  /** Turns, slowly, with the weather moving over it. */
  update(dt: number) { this.u.uTurn.value = (this.u.uTurn.value + dt * 0.00022) % 1; this.u.uDrift.value = (this.u.uDrift.value + dt * 0.00009) % 1; }
}
