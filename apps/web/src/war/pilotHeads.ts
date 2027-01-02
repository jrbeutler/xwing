// The 64 pilots' own heads for the detailed crew (crewFine.ts), the same people as in their portraits: made by tools/characters/fullbody/heads.py,
// whose header says how they are packed. A head is built when its pilot is first seen; the pictures are shared, and fetched when first needed.
import * as THREE from 'three';
import { bytes } from '../shipAsset';

const FILES = import.meta.glob<string>('../assets/crew/heads/*.*', { eager: true, query: '?url', import: 'default' });
/** Where some numbers are in the file, and how many. */
type At = [number, number];
interface Surface { n: number; mean: At; of: At; u: At; v: At; tris: At; moves?: At[]; light?: At; scalp?: At }
export interface Look { hair: string; brow: string; lash: string; eye: string; skin: string; rgb: number[]; grown: number[]; beard: number[]; marks: string[]; buzz: number; lid: number; at: Record<string, At> }
interface Book { skin: Surface & { bone: At; weight: At }; bones: string[]; eye: Record<string, Surface>; brow: Record<string, Surface>; lash: Record<string, Surface>; hair: Record<string, Surface>; people: Record<string, Look>; tone: Record<string, number[]>; sheet: Record<string, number[]> }
/** A head, standing at the height of the body its suit was made on. `hair` is missing on a shaved one. */
export interface Head { look: Look; tone: number[]; skin: THREE.BufferGeometry; eye: THREE.BufferGeometry; brow: THREE.BufferGeometry; hair?: THREE.BufferGeometry; skinPic: THREE.Texture; hairPic?: THREE.Texture; fringe: THREE.Texture; marks: THREE.Texture }

let book: Book, data: Uint8Array, loading: Promise<void> | undefined;
export const loadHeads = () => (loading ??= (async () => {
  const packed = new Blob([await bytes(FILES['../assets/crew/heads/heads.pack'])]).stream().pipeThrough(new DecompressionStream('gzip')), all = await new Response(packed).arrayBuffer(), n = new DataView(all).getUint32(0, true);
  book = JSON.parse(new TextDecoder().decode(new Uint8Array(all, 4, n))) as Book; data = new Uint8Array(all, 4 + n);
})().catch((e) => { loading = undefined; throw e; }));
export const hasHead = (seed: number) => !!book?.people[seed];

const raw = ([at, n]: At) => data.subarray(at, at + n);
/** Numbers stored as zigzag differences, low bytes first. */
function numbers([at, n]: At) { const out = new Int32Array(n); for (let i = 0, x = 0; i < n; i++) { const d = data[at + i] | (data[at + n + i] << 8); x += (d >>> 1) ^ -(d & 1); out[i] = x; } return out; }
/** Points: all the x, then the y, then the z, in tenths of a millimetre. */
function points(mean: Int32Array, own?: Int32Array) { const n = mean.length / 3, out = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = (mean[k * n + i] + (own ? own[k * n + i] : 0)) * 1e-4; return out; }

/** Put each point everywhere its surface uses it, with its normal from the whole, unbroken surface. */
function build(s: Surface, own: At, o: { uv?: number[]; lid: number; light?: Uint8Array; red?: Uint8Array; bone?: (i: number) => [number[], number[]]; head: number }) {
  const of = numbers(s.of), u = numbers(s.u), v = numbers(s.v), tris = numbers(s.tris), p = points(numbers(s.mean), numbers(own)), n = of.length, [x0, y0, w, h] = o.uv ?? [0, 0, 1, 1];
  const whole = new THREE.BufferGeometry(); whole.setAttribute('position', new THREE.BufferAttribute(p, 3)); whole.setIndex(Array.from(tris, (i) => of[i])); whole.computeVertexNormals();
  const N = whole.attributes.normal.array, g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), worn = new Float32Array(n * 2), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = of[i];
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = p[a * 3 + k]; nor[i * 3 + k] = N[a * 3 + k]; }
    uv[i * 2] = x0 + (u[i] / 32767) * w; uv[i * 2 + 1] = 1 - (y0 + (v[i] / 32767) * h);
    worn[i * 2] = o.red ? o.red[a] / 255 : 0; worn[i * 2 + 1] = o.light ? o.light[a] / 255 : 1;
    if (o.bone) { const [b, q] = o.bone(a); si.set(b, i * 4); sw.set(q, i * 4); } else { si[i * 4] = o.head; sw[i * 4] = 1; }
  }
  const put = (name: string, a: Float32Array | Uint16Array, size: number) => g.setAttribute(name, new THREE.BufferAttribute(a, size));
  put('position', pos, 3); put('normal', nor, 3); put('uv', uv, 2); put('worn', worn, 2); put('skinIndex', si, 4); put('skinWeight', sw, 4);
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(tris), 1));
  if (s.moves) {
    g.morphAttributes.position = s.moves.map((m, j) => { const d = points(numbers(m)), out = new Float32Array(n * 3), k = j ? 1 : o.lid; for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = d[of[i] * 3 + c] * k; return new THREE.BufferAttribute(out, 3); });
    g.morphTargetsRelative = true;
  }
  return g;
}

const pictures = new Map<string, THREE.Texture>();
/** A picture of the set. Until it has come, one plain pixel: clear for hair, which is then not drawn. */
function picture(name: string, color: boolean, first: number[]) {
  let t = pictures.get(name); if (t) return t;
  const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d')!; g.fillStyle = `rgba(${first.join(',')})`; g.fillRect(0, 0, 1, 1);
  t = new THREE.Texture(c); t.flipY = false; t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; pictures.set(name, t);
  const small = matchMedia('(pointer: coarse)').matches, mine = t;
  void bytes(FILES[`../assets/crew/heads/${name}.webp`]).then((b) => createImageBitmap(new Blob([b], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(small && name.startsWith('skin') ? { resizeWidth: 512, resizeHeight: 1194, resizeQuality: 'high' as const } : {}) }))
    .then((bmp) => { mine.dispose(); mine.image = bmp; mine.needsUpdate = true; }).catch((e) => { pictures.delete(name); console.warn(`a pilot's ${name} failed to load`, e); });
  return t;
}

const heads = new Map<number, Head>();
/** The head of the pilot with this portrait. `bones`: the body's, by name. */
export function headOf(seed: number, bones: string[]): Head | null {
  const look = book?.people[seed]; if (!look) return null;
  let h = heads.get(seed); if (h) return h;
  // Every body has the same bones in the same order.
  const s = book.skin, bone = raw(s.bone), weight = raw(s.weight), to = book.bones.map((b) => bones.indexOf(b)), head = bones.indexOf('head'), { lid } = look;
  const four = (i: number): [number[], number[]] => { const q = [0, 1, 2, 3].map((k) => weight[i * 4 + k]), t = q[0] + q[1] + q[2] + q[3]; return [[0, 1, 2, 3].map((k) => to[bone[i * 4 + k]]), q.map((x) => x / t)]; };
  const hair = book.hair[look.hair], part = (kind: 'brow' | 'lash') => build(book[kind][look[kind]], look.at[kind], { uv: book.sheet[look[kind]], lid, head });
  h = {
    look, tone: book.tone[look.skin], skin: build(s, look.at.skin, { lid, light: raw(look.at.light), red: hair && raw(hair.scalp!), bone: four, head }), eye: build(book.eye.eye, look.at.eye, { uv: book.sheet[look.eye], lid, head }),
    brow: join(part('brow'), part('lash')), hair: hair && build(hair, look.at.hair, { lid, light: raw(hair.light!), head }),
    skinPic: picture(`skin_${look.skin}`, true, [150, 105, 80, 1]), hairPic: hair && picture(look.hair, true, [0, 0, 0, 0]), fringe: picture('fringe', true, [0, 0, 0, 0]), marks: picture('marks', false, [0, 0, 0, 1]),
  };
  heads.set(seed, h);
  return h;
}
/** Brows and lashes as one. */
function join(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry(), n = a.attributes.position.count;
  const both = (x: THREE.BufferAttribute, y: THREE.BufferAttribute) => { const A = x.array as Float32Array, out = new (A.constructor as Float32ArrayConstructor)(A.length + y.array.length); out.set(A); out.set(y.array, A.length); return new THREE.BufferAttribute(out, x.itemSize); };
  for (const k of Object.keys(a.attributes)) g.setAttribute(k, both(a.attributes[k] as THREE.BufferAttribute, b.attributes[k] as THREE.BufferAttribute));
  g.morphAttributes.position = a.morphAttributes.position!.map((x, i) => both(x as THREE.BufferAttribute, b.morphAttributes.position![i] as THREE.BufferAttribute)); g.morphTargetsRelative = true;
  g.setIndex([...a.index!.array, ...Array.from(b.index!.array, (i) => i + n)]);
  return g;
}
/** Let the graphics card forget the pictures. */
export function restHeads() { for (const t of pictures.values()) t.dispose(); for (const h of heads.values()) for (const g of [h.skin, h.eye, h.brow, h.hair]) g?.dispose(); }
