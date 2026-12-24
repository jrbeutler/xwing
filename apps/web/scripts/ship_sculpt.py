# Sculpting capital ships in Blender: spline skins, armour plates that follow them, fins, pipes, machinery, lit decks,
# and a Sculta kit's parts seated on the hull. Used by the hull scripts in apps/web/src/assets/<ship>/<ship>_hull.py
# (the capital ships, and the squadron ships restyled to match); each of those holds only its ship's lines, armour layout and fittings.
#
# Everything is collected in `buckets`, one mesh per material, and written by save(). Materials are picked by name in the
# game (loadScultaShip in shipAsset.ts). The "hull" mesh also carries a vertex colour the texture script reads
# (`vertexPaint` in gen-hull-textures.mjs): red 1 = team colour, 0 = silver; green 1 = bare gunmetal; blue and alpha are the
# distances along and across the plate (÷ 16), so its panel lines run with it.
import bpy, math, random
import numpy as np
from mathutils import Matrix, Vector

rng = random.Random(7)   # where each plate starts its panel lines
lit = random.Random(31)  # which windows are lit
TEAM, SILVER, BARE = (1, 0, 0, 1), (0, 0, 0, 1), (0, 1, 0, 1)

# ───────────────────────── splines and skins
def pchip(xs, ys):
    """Monotone cubic through the stations: smooth lines with no overshoot."""
    xs, ys = np.asarray(xs, float), np.asarray(ys, float)
    h, d = np.diff(xs), np.diff(ys, axis=0) / np.diff(xs)[:, None]
    m = np.zeros_like(ys); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1):
        same = d[i-1] * d[i] > 0
        w1, w2 = 2*h[i] + h[i-1], h[i] + 2*h[i-1]
        with np.errstate(divide='ignore', invalid='ignore'):
            m[i] = np.where(same, (w1 + w2) / (w1/d[i-1] + w2/d[i]), 0)
    def f(x):
        x = min(max(x, xs[0]), xs[-1]); i = min(int(np.searchsorted(xs, x, 'right')) - 1, len(xs) - 2)
        t = (x - xs[i]) / h[i]
        return (2*t**3-3*t*t+1)*ys[i] + (t**3-2*t*t+t)*h[i]*m[i] + (3*t*t-2*t**3)*ys[i+1] + (t**3-t*t)*h[i]*m[i+1]
    return f

class Skin:
    """A surface S(u, v); `side` mirrors it to port (+1) or starboard (-1)."""
    def pos(self, u, v): raise NotImplementedError
    def at(self, u, v, side=1, lift=0.0):
        p, n = self.pos(u, v), self.normal(u, v)
        p = p + n * lift
        return np.array([p[0], p[1]*side, p[2]])
    def normal(self, u, v):
        e = 1e-3
        n = np.cross(self.pos(u+e, v) - self.pos(u-e, v), self.pos(u, v+e) - self.pos(u, v-e))
        return n / (np.linalg.norm(n) or 1)

class Keeled(Skin):
    """Half section from the crest (v=0) to the keel (v=n) through control points: soft curves with character lines."""
    def __init__(self, stations, soft=0.75):
        st = sorted(stations, key=lambda s: s[0])
        self.x0, self.x1 = st[0][0], st[-1][0]
        self.f = pchip([s[0] for s in st], [[c for p in s[1:] for c in p] for s in st])
        self.n, self.soft = len(st[0]) - 2, soft
    def pos(self, u, v):
        P = self.f(u).reshape(-1, 2)
        i = int(min(max(math.floor(v), 0), self.n - 1)); t = v - i
        get = lambda k: P[k] if 0 <= k <= self.n else P[-k if k < 0 else 2*self.n - k] * np.array([-1, 1])
        a, b, c, d = get(i-1), get(i), get(i+1), get(i+2)
        cr = 0.5*((2*b) + (c-a)*t + (2*a-5*b+4*c-d)*t*t + (-a+3*b-3*c+d)*t**3)
        q = cr*self.soft + (b + (c-b)*t)*(1-self.soft)
        return np.array([min(max(u, self.x0 - 1), self.x1 + 1), q[0], q[1]])

class Offset(Keeled):
    """A keeled hull standing `dy` off the centre line (the Syndicate's bridges)."""
    dy = 0.0
    def at(self, u, v, side=1, lift=0.0): return super().at(u, v, side, lift) + np.array([0, self.dy, 0])

class Pod(Skin):
    """A closed section round a centre line: v runs 0..8 from the top, outboard, under and back up."""
    def __init__(self, stations):
        st = sorted(stations, key=lambda s: s[0])
        self.x0, self.x1, self.n = st[0][0], st[-1][0], 8
        self.f = pchip([s[0] for s in st], [s[1:] for s in st])
    def pos(self, u, v):
        cy, cz, w, h, e, lean = self.f(u); a = v * math.pi / 4
        s, c = math.sin(a), math.cos(a)
        y, z = math.copysign(abs(s)**e, s) * w, math.copysign(abs(c)**e, c) * h
        return np.array([u, cy + y + lean*z, cz + z - lean*0.5*y])

class Wing(Skin):
    """One face of a wing, to be clad like a hull. v runs from root to tip (0..n) on the top face and back from tip to root on
    the under face, so both face out; u runs from the trailing edge (0) to the leading edge (`span_u`, about its chord).
    Stations, root to tip: (y, z, leading edge x, chord, thickness)."""
    def __init__(self, stations, span_u, under=False):
        self.f = pchip(range(len(stations)), stations); self.n = len(stations) - 1
        self.x0, self.x1, self.under = 0.0, span_u, under
    def pos(self, u, v):
        y, z, le, ch, tk = self.f(self.n - v if self.under else v)
        c = min(max(1 - u/self.x1, 0), 1)
        h = tk * 3.2*(0.30*math.sqrt(c) - 0.13*c - 0.36*c*c + 0.19*c**3) + 0.012
        return np.array([le - (1 - u/self.x1)*ch, y, z + (-h if self.under else h)])

# ───────────────────────── mesh buckets, one per material
class Bucket:
    def __init__(self): self.v, self.f, self.uv, self.col = [], [], [], []
buckets = {}
uv_shift, local = [0.0], [None]
panel = [1.0]  # size of the fine panels drawn on each plate; bigger for small ships, where they'd turn to brickwork
def emit(mat, verts, faces, uvs=None, col=TEAM):
    b = buckets.setdefault(mat, Bucket()); o = len(b.v)
    b.v += [tuple(p) for p in verts]; b.f += [tuple(i + o for i in f) for f in faces]
    b.uv += uvs if uvs is not None else [(0, 0)] * len(verts)
    if uvs is None: b.col += [col] * len(verts); return
    du, dv = local[0]; o1, o2 = rng.uniform(0, 3), rng.uniform(0, 3)  # each plate starts its panel lines somewhere else
    b.col += [(col[0], col[1], (x/panel[0] + o1)/16, (y/panel[0] + o2)/16) for x in du for y in dv]
def grid_faces(nu, nv, flip):
    out = []
    for i in range(nu - 1):
        for j in range(nv - 1):
            q = (i*nv + j, (i+1)*nv + j, (i+1)*nv + j+1, i*nv + j+1)
            out.append(q[::-1] if flip else q)
    return out
def grid_uv(G):
    """Flat-ish UVs from arc length, each patch its own island (packed later)."""
    du = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(G, axis=0), axis=2).mean(axis=1))])
    dv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(G, axis=1), axis=2).mean(axis=0))])
    uv_shift[0] += dv[-1] + 1; local[0] = (du, dv)
    return [(a, b + uv_shift[0]) for a in du for b in dv]
def sheet(mat, fn, us, vs, side=1, col=TEAM):
    G = np.array([[fn(u, v) for v in vs] for u in us])
    emit(mat, G.reshape(-1, 3), grid_faces(len(us), len(vs), side < 0), grid_uv(G), col)

def shell(skin, mat, nu, per_v=3, side=1, caps=True):
    """The dark pressure hull under the plates."""
    us = np.linspace(skin.x0, skin.x1, nu); vs = np.linspace(0, skin.n, skin.n*per_v + 1)
    sheet(mat, lambda u, v: skin.at(u, v, side), us, vs, side)
    if caps:
        for u, fl in ((skin.x0, side > 0), (skin.x1, side < 0)):
            ring = [skin.at(u, v, side) for v in vs]; c = np.mean(ring, axis=0)
            if isinstance(skin, Keeled): c[1] = ring[0][1]
            k = len(ring)
            emit(mat, ring + [c], [((i, i+1, k) if fl else (i+1, i, k)) for i in range(k-1)])

def plate(skin, u0, u1, v0, v1, side=1, rake=0.0, lift=0.045, base=0.0, bev=0.018, cut=(0, 0), col=TEAM, mat='hull', step=0.95, scale=0.0):
    """An armour plate lying on the skin: raked ends, clipped corners, a chamfered rim, curved with the hull.
    `scale` lifts its after edge, so plates lap over the next one like scales."""
    lu = np.linalg.norm(skin.pos(u1, (v0+v1)/2) - skin.pos(u0, (v0+v1)/2)); lv = np.linalg.norm(skin.pos((u0+u1)/2, v1) - skin.pos((u0+u1)/2, v0))
    if lu < 0.12 or lv < 0.06: return
    bu, bv = min(bev/lu, 0.2), min(bev/lv, 0.2)
    k = max(1, math.ceil(lu/step))
    a = [0, bu] + [bu + (1-2*bu)*i/k for i in range(1, k)] + [1-bu, 1]
    marks = sorted({(m - v0)/(v1-v0) for m in range(math.ceil(v0+0.12), math.floor(v1-0.12)+1)} | ({0.5} if v1-v0 > 0.45 and lv > 0.7 and not any(cut) else set()))
    if cut[0] or cut[1]: marks = sorted(set(marks) | {0.72})
    b = [0, bv] + [m for m in marks if bv*1.5 < m < 1-bv*1.5] + [1-bv, 1]
    H = lambda i, n: -0.03 if i in (0, n-1) else lift
    G = []
    for i, s in enumerate(a):
        row = []
        for j, t in enumerate(b):
            c = max(0, (t-0.72)/0.28) # clipped corners on the lower edge
            ua, ub = u0 + cut[0]*c + rake*(t-0.5), u1 - cut[1]*c + rake*(t-0.5)
            row.append(skin.at(ua + (ub-ua)*s, v0 + (v1-v0)*t, side, base + min(H(i, len(a)), H(j, len(b))) + (scale*(1-s) if 0 < i < len(a)-1 and 0 < j < len(b)-1 else 0)))
        G.append(row)
    G = np.array(G)
    emit(mat, G.reshape(-1, 3), grid_faces(len(a), len(b), side < 0), grid_uv(G), col)

def frame(skin, u, v, side=1, lift=0.0, yaw=0.0):
    """Stand something on the skin: Z out of the hull, X toward the nose (then turned by yaw, outboard positive)."""
    p = skin.at(u, v, side, lift); n = skin.normal(u, v); n = Vector((n[0], n[1]*side, n[2]))
    x = Vector((1, 0, 0)); x = (x - n*x.dot(n)).normalized(); y = n.cross(x)
    return Matrix.Translation(Vector(p)) @ Matrix((x, y, n)).transposed().to_4x4() @ Matrix.Rotation(yaw*side, 4, 'Z')
def block(mat, M, sx, sy, sz, taper=0.8):
    """A small tapered housing standing on a frame."""
    c = [(-1,-1), (1,-1), (1,1), (-1,1)]
    v = [M @ Vector((x*sx/2, y*sy/2, -0.02)) for x, y in c] + [M @ Vector((x*sx/2*taper, y*sy/2*taper, sz)) for x, y in c]
    emit(mat, v, [(4,5,6,7), (0,1,5,4), (1,2,6,5), (2,3,7,6), (3,0,4,7)])
def lamp(mat, M, w, h):
    emit(mat, [M @ Vector(p) for p in ((-w/2,-h/2,0), (w/2,-h/2,0), (w/2,h/2,0), (-w/2,h/2,0))], [(0,1,2,3)])
def pipe(mat, pts, r, seg=6):
    """A tube through points, following the curve."""
    P = [Vector(p) for p in pts]; V, F = [], []
    up = Vector((0.13, 0.21, 0.97))
    for i, p in enumerate(P):
        d = (P[min(i+1, len(P)-1)] - P[max(i-1, 0)]).normalized(); a = d.cross(up).normalized(); b = a.cross(d)
        V += [p + (a*math.cos(t) + b*math.sin(t))*r for t in (2*math.pi*k/seg for k in range(seg))]
    for i in range(len(P)-1):
        for k in range(seg):
            q = (i*seg+k, i*seg+(k+1)%seg, (i+1)*seg+(k+1)%seg, (i+1)*seg+k); F.append(q[::-1])
    F += [tuple(range(seg)), tuple(range((len(P)-1)*seg, len(P)*seg))[::-1]]
    emit(mat, V, F)
def run(mat, skin, uv, side, r, lift=0.02):
    pts = []
    for (u0, v0), (u1, v1) in zip(uv, uv[1:]):
        k = max(1, round(abs(u1-u0)/0.7)); pts += [skin.at(u0+(u1-u0)*i/k, v0+(v1-v0)*i/k, side, lift) for i in range(k)]
    pipe(mat, pts + [skin.at(*uv[-1], side, lift)], r)

def blade(sections, side=1, cols=None, n=9, mat='hull', close=True):
    """A curved fin through airfoil sections (centre-line point, chord direction +X, chord, thickness, tilt): swept and rounded, not a wedge."""
    S = pchip(range(len(sections)), [[*s[0], s[1], s[2], *s[3]] for s in sections])
    prof = [(0.5 - 0.5*math.cos(math.pi*i/n)) for i in range(n+1)]
    th = lambda c: 3.2*(0.30*math.sqrt(c) - 0.13*c - 0.36*c*c + 0.19*c**3) + 0.012
    loop = [(c, th(c)) for c in prof] + [(c, -th(c)) for c in prof[::-1]]
    def pt(t, k):
        lx, ly, lz, ch, tk, ny, nz = S(t); c, h = loop[k]
        return np.array([lx - c*ch, (ly + h*tk*ny)*side, lz + h*tk*nz])
    N = len(sections) - 1
    ts = np.linspace(0, N, N*2 + 1)
    flip = side > 0
    for lo, hi in ((0, n), (n+1, 2*n+1)):
        for a, b, col in (cols or [(0, N, TEAM)]):
            tt = [t for t in ts if a < t < b]; tt = [a] + tt + [b]
            G = np.array([[pt(t, k) for k in range(lo, hi+1)] for t in tt])
            f = grid_faces(len(tt), hi-lo+1, flip)
            # orient by the airfoil's own outside
            m = f[len(f)//2]; Vv = G.reshape(-1, 3); nrm = np.cross(Vv[m[1]]-Vv[m[0]], Vv[m[2]]-Vv[m[0]])
            t0 = S((a+b)/2); out = np.array([0, t0[5]*side, t0[6]]) * (1 if lo == 0 else -1)
            if nrm.dot(out) < 0: f = [x[::-1] for x in f]
            emit(mat, Vv, f, grid_uv(G), col)
    tip = [pt(N, k) for k in range(len(loop))]
    c = np.mean(tip, axis=0); k = len(tip)
    emit('hull_trim', tip + [c], [(i, (i+1) % k, k) for i in range(k)] + [((i+1) % k, i, k) for i in range(k)])

# ───────────────────────── armour. Rows run along the hull; seams are raked and staggered, so no two rows line up
def seams(x_hi, x_lo, lo, hi, r):
    xs = [x_hi]
    while xs[-1] - x_lo > hi*0.9:
        xs.append(xs[-1] - r.uniform(lo, hi)*(1.25 if len(xs) % 3 == 0 else 1))
    xs[-1 if xs[-1] - x_lo < lo*0.6 else len(xs):] = [x_lo]
    return list(zip(xs[1:], xs[:-1]))
def clad(skin, rows, seed, paint, skip=lambda u, v: False, gap=0.016, lifts=(.034, .044, .044, .058), scale=0.0, bev=0.018):
    for ri, (v0, v1, hi, lo, wmin, wmax, rake) in enumerate(rows):
        r = random.Random(seed*100 + ri)
        for a, b in seams(hi, lo, wmin, wmax, r):
            m = (a+b)/2
            lift, split, extra, cl, cr = r.choice(lifts), r.random(), r.random(), r.random(), r.random()
            if skip(m, (v0+v1)/2): continue
            cut = (0.22 if cl < .3 else 0, 0.22 if cr < .3 else 0)
            for s in (1, -1):
                col = paint(m, (v0+v1)/2)
                if split < .22 and v1-v0 > .6:
                    vm = v0 + (v1-v0)*.52
                    plate(skin, a+gap, b-gap, v0, vm-.014, s, rake*.5, lift, col=col, scale=scale, bev=bev); plate(skin, a+gap, b-gap, vm+.014, v1, s, rake*.5, lift*.8, cut=cut, col=col, scale=scale, bev=bev)
                else:
                    plate(skin, a+gap, b-gap, v0, v1, s, rake, lift, cut=cut, col=col, scale=scale, bev=bev)
                if extra > .62 and b-a > .7: # an access panel riveted on top
                    w = (b-a)*r.uniform(.28, .5); c = a + (b-a)*r.uniform(.35, .65); vh = (v1-v0)*.22; vc = v0 + (v1-v0)*.4
                    plate(skin, c-w/2, c+w/2, vc-vh, vc+vh, s, rake*.3, .020, base=lift + scale*.5, bev=.012, col=col)


# ───────────────────────── machinery and lights
def machinery(skin, u0, u1, v0, v1, count, seed, mats=('darksteel', 'darksteel', 'steel', 'gunmetal')):
    r = random.Random(seed)
    for _ in range(count):
        u, v = r.uniform(u0, u1), r.uniform(v0, v1); a, b, h = r.uniform(.10, .42), r.uniform(.06, .20), r.uniform(.04, .15)
        m, t = r.choice(mats), r.uniform(.6, .95)
        for s in (1, -1): block(m, frame(skin, u, v, s), a, b, h, t)
def windows(skin, u0, u1, v, lift, step=.135, w=.075, h=.03, fill=.72, mats=('bridge_glow', 'light_white')):
    dv = .040 / np.linalg.norm(skin.pos((u0+u1)/2, v+.5) - skin.pos((u0+u1)/2, v-.5)) # a dark band behind them, so they read on bright plating
    for s in (1, -1): sheet('gunmetal', lambda a, b: skin.at(a, b, s, lift-.008), np.linspace(u0-.08, u1, max(2, round((u1-u0)/.8))), [v-dv, v+dv], s)
    u = u0
    while u < u1:
        for s in (1, -1):
            if lit.random() < fill: lamp(mats[0] if lit.random() < .7 else mats[1], frame(skin, u, v, s, lift), w, h)
        u += step
def bulb(mat, p, q=.045):
    v = [Vector(p) + Vector(d)*q for d in ((1,0,0), (-1,0,0), (0,1,0), (0,-1,0), (0,0,1), (0,0,-1))]
    emit(mat, v, [(0,2,4), (2,1,4), (1,3,4), (3,0,4), (2,0,5), (1,2,5), (3,1,5), (0,3,5)])

# ───────────────────────── the Sculta kit
kit = {}
def load_kit(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    for o in bpy.data.objects:
        if o.type != 'MESH' or '__' not in o.name: continue
        item, mat = o.name.split('.')[0].split('__')
        kit.setdefault(item, []).append((mat, [o.matrix_world @ v.co for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons]))
def put(item, M, scale=1.0, turret=False):
    """`turret`: this is the ship's swivelling gun. The game turns every turret_* part about its housing (turret_hull)."""
    for mat, V, Fc in kit[item]:
        emit(('turret_' + {'hull_trim': 'hull'}.get(mat, mat)) if turret else mat, [M @ (v*scale) for v in V], Fc)
def fixed(x, y, z, *rot): 
    M = Matrix.Translation((x, y, z))
    for a, ax in rot: M = M @ Matrix.Rotation(a, 4, ax)
    return M


# ───────────────────────── out: one mesh per material
def save(ship, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    total = 0
    for mat, b in sorted(buckets.items()):
        me = bpy.data.meshes.new(f'{ship}_{mat}'); me.from_pydata(b.v, [], b.f)
        m = bpy.data.materials.new(mat); m.use_nodes = True; me.materials.append(m)
        ob = bpy.data.objects.new(me.name, me); bpy.context.collection.objects.link(ob)
        if mat == 'hull':
            uv = me.uv_layers.new(name='UVMap')
            for l in me.loops: uv.data[l.index].uv = b.uv[l.vertex_index]
            ca = me.color_attributes.new('Paint', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', [c for col in b.col for c in col])
            me.color_attributes.active_color = ca
        me.validate(); me.polygons.foreach_set('use_smooth', [True]*len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(26))
        if mat == 'hull':
            bpy.context.view_layer.objects.active = ob; ob.select_set(True)
            bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
            bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=.0012)
            bpy.ops.object.mode_set(mode='OBJECT'); ob.select_set(False)
        me.calc_loop_triangles(); t = len(me.loop_triangles); total += t
        print(f'  {mat:12} {t:6} triangles')
    c = np.array([p for b in buckets.values() for p in b.v]); print('bbox', c.min(0).round(2), c.max(0).round(2), 'triangles', total)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_apply=True)
