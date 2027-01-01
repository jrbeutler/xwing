"""Everything that bolts on: fighter gear, the modules on capital ships, and soldiers' kit.

Models each piece, unwraps them all into one atlas, bakes worn paint, metal, grime, bevelled edges and lights into it, and writes a GLB
with one mesh per piece, named after the upgrade it stands for. See README.md here.

    build.sh            # all three files
    python build.py --set gear|modules|kit --out x.glb [--size 1536]     (Blender 5.3+: `blender -b --python build.py -- ...`, or `pip install bpy`)

Places are in the game's axes: y up. Gear: the nose along +x, hung pieces reach down from y = 0, the others stand on it. Modules: on y = 0,
the bow along +x, at half size. Kit: where it sits on the standing body (x left, z ahead), or along the gun from its grip (z ahead).
"""
import math
import sys

import bpy  # first: outside Blender it brings bmesh and mathutils
import bmesh
from mathutils import Matrix, Vector

ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
opt = lambda k, d: ARGV[ARGV.index(k) + 1] if k in ARGV else d
SET, OUT, SIZE = opt("--set", "gear"), opt("--out", "attachments.glb"), int(opt("--size", "1536"))
PI = math.pi
# The game's axes to Blender's.
AX = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))

# ---- finishes -------------------------------------------------------------------------------------------------------------------------
# colour, metal, roughness, what shows where it is worn, light (None or strength), pattern
FINISH = {
    "white": ((.60, .64, .69), .1, .42, (.34, .36, .38), None, None), "grey": ((.20, .235, .28), .2, .48, (.50, .53, .56), None, None),
    "armour": ((.28, .36, .45), .3, .42, (.62, .66, .70), None, None), "blue": ((.035, .16, .42), .15, .4, (.5, .54, .58), None, None),
    "steel": ((.42, .44, .47), .95, .34, (.75, .76, .78), None, None), "dark": ((.045, .053, .065), .6, .46, (.36, .38, .40), None, None),
    "burnt": ((.16, .11, .09), .9, .5, (.38, .33, .30), None, None), "black": ((.012, .012, .018), .35, .3, (.10, .10, .13), None, None),
    "red": ((.50, .045, .03), .1, .42, (.55, .55, .56), None, None), "gold": ((.72, .44, .13), 1, .28, (.95, .76, .42), None, None),
    "orange": ((.62, .20, .025), .1, .45, (.5, .5, .5), None, None), "green": ((.10, .26, .15), .1, .5, (.5, .52, .5), None, None),
    "canvas": ((.085, .11, .075), 0, .93, (.17, .20, .14), None, "weave"), "webbing": ((.04, .05, .038), 0, .9, (.1, .12, .09), None, "weave"),
    "rubber": ((.016, .018, .02), 0, .82, (.05, .05, .055), None, None), "hazard": ((.66, .42, .03), .1, .5, (.4, .4, .4), None, "hazard"),
    "grille": ((.05, .056, .065), .8, .5, (.35, .36, .38), None, "grille"), "glass": ((.01, .03, .06), .1, .06, (.01, .03, .06), None, None),
    "l_dim": ((.13, .07, .32), 0, .4, None, 1, None), "l_cyan": ((.04, .42, 1), 0, .3, None, 1, None), "l_red": ((1, .07, .035), 0, .3, None, 1, None), "l_orange": ((1, .30, .05), 0, .3, None, 1, None),
    "l_gold": ((1, .58, .16), 0, .3, None, 1, None), "l_green": ((.12, .95, .42), 0, .3, None, 1, None), "l_violet": ((.36, .14, 1), 0, .3, None, 1, None),
}


class Build:
    """One piece being made. `at` moves, `turn` (x, y, z in degrees, the game's axes) turns; both are for the part just being added."""

    def __init__(self, name, k=1.0):
        self.name, self.k, self.obs = name, k, []

    def _add(self, verts, faces, mat, at=(0, 0, 0), turn=(0, 0, 0), bevel=.006, seg=1, angle=35, smooth=35):
        rot = Matrix.Rotation(math.radians(turn[2]), 3, "Z") @ Matrix.Rotation(math.radians(turn[1]), 3, "Y") @ Matrix.Rotation(math.radians(turn[0]), 3, "X")
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([AX @ ((rot @ Vector(v) + Vector(at)) * self.k) for v in verts], [], faces)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        if bevel:
            b = ob.modifiers.new("b", "BEVEL")
            b.width, b.segments, b.limit_method, b.angle_limit, b.use_clamp_overlap = bevel * self.k, seg, "ANGLE", math.radians(angle), True
            new = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
            ob.modifiers.clear()
            ob.data = new
        ob.data.materials.clear()
        ob.data.materials.append(bpy.data.materials[mat])
        for p in ob.data.polygons:
            p.use_smooth, p.material_index = True, 0
        ob.data.set_sharp_from_angle(angle=math.radians(smooth))
        self.obs.append(ob)

    def box(self, w, h, d, mat, at=(0, 0, 0), turn=(0, 0, 0), bevel=.008, top=1.0, topz=None, seg=1):
        """`top`: the upper face's size against the lower's."""
        tz = top if topz is None else topz
        v = [(sx * w / 2 * (top if y > 0 else 1), y * h / 2, sz * d / 2 * (tz if y > 0 else 1)) for y in (-1, 1) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        self._add(v, [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], mat, at, turn, bevel, seg)

    def lathe(self, prof, mat, at=(0, 0, 0), turn=(0, 0, 0), n=24, bevel=.004, axis="x", seg=1):
        """Turned on a lathe: (along, radius) pairs; the ends are closed."""
        v, f = [], []
        for a, r in prof:
            for i in range(n):
                c, s = math.cos(2 * PI * i / n) * max(r, 1e-5), math.sin(2 * PI * i / n) * max(r, 1e-5)
                v.append((a, c, s) if axis == "x" else (c, a, s) if axis == "y" else (c, s, a))
        for j in range(len(prof) - 1):
            f += [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for i in range(n)]
        if prof[0][1] > 1e-4: f.append(tuple(range(n)))
        if prof[-1][1] > 1e-4: f.append(tuple((len(prof) - 1) * n + i for i in range(n)))
        self._add(v, f, mat, at, turn, bevel, seg, 30)

    def rod(self, r, l, mat, at=(0, 0, 0), axis="x", r2=None, n=16, turn=(0, 0, 0), bevel=.004):
        self.lathe([(-l / 2, r), (l / 2, r if r2 is None else r2)], mat, at, turn, n, bevel, axis)

    def tube(self, r, inner, l, mat, at=(0, 0, 0), axis="x", n=20, deep=None, turn=(0, 0, 0)):
        """Open at the + end, `deep` down."""
        d = l * .6 if deep is None else deep
        self.lathe([(-l / 2, r), (l / 2, r), (l / 2, inner), (l / 2 - d, inner)], mat, at, turn, n, .003, axis)

    def torus(self, R, r, mat, at=(0, 0, 0), axis="x", n=28, m=8, turn=(0, 0, 0)):
        v, f = [], []
        for i in range(n):
            a = 2 * PI * i / n
            for j in range(m):
                b = 2 * PI * j / m
                q, h = R + r * math.cos(b), r * math.sin(b)
                v.append((h, q * math.cos(a), q * math.sin(a)) if axis == "x" else (q * math.cos(a), h, q * math.sin(a)) if axis == "y" else (q * math.cos(a), q * math.sin(a), h))
                f.append((i * m + j, ((i + 1) % n) * m + j, ((i + 1) % n) * m + (j + 1) % m, i * m + (j + 1) % m))
        self._add(v, f, mat, at, turn, 0)

    def slab(self, poly, thick, mat, at=(0, 0, 0), turn=(0, 0, 0), bevel=.006, plane="xy"):
        """A flat outline given a thickness. plane xy: standing, thick along z. xz: lying, thick along y."""
        n = len(poly)
        v = [(p[0], p[1], s * thick / 2) if plane == "xy" else (p[0], s * thick / 2, p[1]) for s in (-1, 1) for p in poly]
        self._add(v, [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], mat, at, turn, bevel)

    def dome(self, r, mat, at=(0, 0, 0), to=90, n=28, axis="y", squash=1.0, back=0.0):
        prof = ([(-back, r)] if back else []) + [(r * squash * math.sin(math.radians(t)), r * math.cos(math.radians(t))) for t in [to * i / 9 for i in range(10)]]
        self.lathe(prof, mat, at, n=n, axis=axis, bevel=0)

    def ball(self, r, mat, at=(0, 0, 0), n=24):
        self.lathe([(-r * math.cos(PI * i / 14), r * math.sin(PI * i / 14)) for i in range(15)], mat, at, n=n, axis="y", bevel=0)

    def bolts(self, spots, r, mat="steel", up="y"):
        for p in spots:
            self.rod(r, r * .9, mat, p, up, r2=r * .8, n=8, bevel=0)

    def fins(self, x, y, z, span, chord, mat, n=4, start=45, r=.0, sweep=.4, thick=.012):
        for i in range(n):
            a = start + 360 * i / n
            c = [(-chord / 2, r), (chord / 2, r), (chord / 2 - chord * sweep, r + span), (-chord / 2, r + span)]
            self.slab(c, thick, mat, (x, y, z), (a, 0, 0), .003)

    def pylon(self, l=.46, h=.16, d=.05):
        self.slab([(l / 2, 0), (l * .32, -h), (-l * .38, -h), (-l / 2, 0)], d, "grey", bevel=.008)
        self.box(l * .5, .025, d * 1.7, "dark", (0, -h + .008, 0), bevel=.005)
        self.bolts([(x, -h * .45, z * (d / 2)) for x in (-.1, .08) for z in (1, -1)], .012, "steel", "z")

    def done(self):
        bpy.ops.object.select_all(action="DESELECT")
        for o in self.obs: o.select_set(True)
        bpy.context.view_layer.objects.active = self.obs[0]
        bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        ob.name = ob.data.name = self.name
        return ob


PIECES = {"gear": [], "modules": [], "kit": []}


def piece(name, k=1.0, kind="gear"):
    def wrap(f):
        PIECES[kind].append((name, k, f))
        return f
    return wrap


def module(name):
    return piece(name, .5, "modules")


ring = lambda n, r, a0=0: [(r * math.cos(2 * PI * i / n + a0), r * math.sin(2 * PI * i / n + a0)) for i in range(n)]
hexa = lambda r: ring(6, r, PI / 6)


# ---- fighter gear ---------------------------------------------------------------------------------------------------------------------
def missile(b, y, z, r, l, body, band, tip):
    h = l / 2
    b.lathe([(-h - .03, r * .5), (-h, r * .72), (-h, r * .95), (-h + .03, r), (-h * .42, r), (-h * .42, r * .93), (-h * .38, r * .93), (-h * .38, r), (h * .35, r)], body, (0, y, z), n=20)
    b.lathe([(-h - .045, r * .35), (-h - .03, r * .62), (-h + .02, r * .62)], "burnt", (0, y, z), n=16)
    b.lathe([(h * .35, r), (h * .35, r * 1.03), (h * .45, r * 1.03), (h * .45, r)], band, (0, y, z), n=20, bevel=0)
    b.lathe([(h * .45, r), (h * .62, r * .97), (h * .8, r * .78), (h * .93, r * .48)], "dark", (0, y, z), n=20, bevel=0)
    b.lathe([(h * .93, r * .48), (h * .98, r * .34), (h, .002)], tip, (0, y, z), n=14, bevel=0)


@piece("concussion-missiles")
def _(b):
    b.pylon(.44, .12)
    b.box(.56, .035, .3, "grey", (0, -.125, 0), bevel=.01)
    for z in (-.125, .125):
        b.box(.5, .03, .035, "dark", (0, -.15, z), bevel=.004)
        missile(b, -.222, z, .057, 1.05, "white", "red", "l_red")
        b.fins(-.42, -.222, z, .075, .15, "grey", r=.045)
        b.fins(.06, -.222, z, .035, .22, "grey", r=.05, sweep=.55, thick=.008)
        for x in (-.16, .14): b.torus(.06, .008, "steel", (x, -.222, z), n=20, m=6)


@piece("rocket-pods")
def _(b):
    b.pylon(.4, .12, .06)
    y = -.29
    b.lathe([(-.52, .06), (-.44, .13), (-.34, .168), (-.3, .175), (-.06, .175), (-.06, .168), (-.03, .168), (-.03, .175), (.34, .175), (.37, .168)], "armour", (0, y, 0), n=28)
    b.lathe([(.33, .18), (.4, .18), (.42, .172), (.42, .15)], "dark", (0, y, 0), n=28)
    b.lathe([(-.16, .177), (-.16, .18), (-.1, .18), (-.1, .177)], "orange", (0, y, 0), n=28, bevel=0)
    for (c, s) in [(0, 0)] + ring(6, .104):
        b.tube(.046, .037, .07, "steel", (.415, y + c, s), n=16, deep=.05)
        b.lathe([(.37, .032), (.405, .03), (.445, .004)], "l_orange", (0, y + c, s), n=12, bevel=0)
    b.lathe([(-.55, .03), (-.51, .055), (-.46, .06)], "burnt", (0, y, 0), n=16)
    for x in (-.14, .16): b.box(.05, .06, .11, "steel", (x, -.125, 0))


def torpedo(b, light, coils):
    b.pylon(.46, .12, .07)
    y, r = -.255, .118
    b.lathe([(-.56, .05), (-.54, .07), (-.47, .1), (-.4, r), (-.13, r), (-.13, r * .94), (-.1, r * .94), (-.1, r), (.06, r)], "grey", (0, y, 0), n=28)
    b.lathe([(-.33, r * 1.01), (-.33, r * 1.025), (-.2, r * 1.025), (-.2, r * 1.01)], "white", (0, y, 0), n=28, bevel=0)
    b.lathe([(.06, r * .86), (.3, r * .86)], light, (0, y, 0), n=28, bevel=0)
    for x in ([.06, .11, .16, .21, .26, .31] if coils else [.06, .18, .31]): b.torus(r * .93, .0165, "steel", (x, y, 0), n=28, m=8)
    b.lathe([(.31, r), (.36, r), (.45, r * .86), (.52, r * .58)], "white", (0, y, 0), n=28)
    b.lathe([(.52, r * .58), (.56, r * .42), (.585, .003)], light, (0, y, 0), n=20, bevel=0)
    b.fins(-.43, y, 0, .1, .2, "dark", r=.08, thick=.016)
    b.torus(.075, .012, "burnt", (-.56, y, 0), n=20)
    for x in (-.24, .2): b.box(.06, .05, .1, "steel", (x, -.135, 0))


@piece("proton-torpedoes")
def _(b): torpedo(b, "l_orange", False)
@piece("ion-torpedoes")
def _(b): torpedo(b, "l_cyan", True)


def breech(b, l=.62, h=.2, d=.19):
    b.box(l, h, d, "grey", (-.1, -.11, 0), bevel=.02, top=1.06, topz=.86, seg=3)
    b.box(l * .42, .05, d * 1.04, "grille", (-.2, -.1, 0), bevel=.004)
    b.box(.12, h * .9, d * 1.06, "dark", (.16, -.11, 0), bevel=.012)
    b.box(.1, .05, .08, "steel", (-.38, -.05, 0))
    b.rod(.035, .1, "steel", (-.44, -.13, 0))
    b.bolts([(x, -.16, z * d * .51) for x in (-.34, .02) for z in (1, -1)], .013, "steel", "z")


def muzzle(b, x, y, z, r, light):
    b.tube(r * 1.4, r * .85, .13, "dark", (x, y, z), deep=.06)
    b.rod(r * .84, .012, light, (x + .012, y, z), bevel=0)
    for i in (-.035, .01): b.torus(r * 1.4, .006, "steel", (x + i, y, z), n=20, m=6)


@piece("heavy-laser-cannon")
def _(b):
    breech(b, .7)
    b.lathe([(.18, .085), (.34, .085), (.36, .062), (.9, .058), (.92, .048), (1.72, .042)], "steel", (0, -.12, 0), n=20)
    for i in range(7): b.rod(.085, .018, "dark", (.44 + i * .065, -.12, 0), n=20, bevel=.003)
    b.slab([(.2, -.02), (.95, -.055), (.95, -.075), (.2, -.06)], .03, "grey", bevel=.004)
    muzzle(b, 1.77, -.12, 0, .042, "l_red")
    b.rod(.05, .03, "l_red", (.28, -.12, 0), r2=.05); b.torus(.088, .009, "l_red", (.26, -.12, 0), n=24, m=6)


@piece("ion-cannon")
def _(b):
    breech(b)
    b.lathe([(.18, .08), (.3, .08), (.32, .05), (1.14, .046)], "dark", (0, -.12, 0), n=20)
    for i in range(5):
        b.torus(.088 - i * .005, .02, "l_cyan", (.4 + i * .15, -.12, 0), n=28)
        b.torus(.088 - i * .005, .026, "steel", (.44 + i * .15, -.12, 0), n=28)
    for a in (0, 120, 240): b.rod(.01, .78, "gold", (.74, -.12 + .1 * math.cos(math.radians(a)), .1 * math.sin(math.radians(a))), n=8)
    muzzle(b, 1.18, -.12, 0, .046, "l_cyan")


@piece("autocannon")
def _(b):
    breech(b, .6)
    b.lathe([(-.2, .13), (-.18, .145), (.1, .145), (.12, .13)], "green", (-.05, -.27, 0), n=28)
    for x in (-.17, -.02): b.torus(.146, .009, "steel", (x, -.27, 0), n=28, m=6)
    b.box(.1, .12, .06, "gold", (.1, -.17, .09), (0, 0, 20))
    for c, s in ring(5, .05): b.tube(.019, .012, 1.05, "steel", (.72, -.12 + c, s), n=10, deep=.05)
    for x in (.3, .68, 1.12): b.lathe([(-.02, .076), (.02, .076)], "dark", (x, -.12, 0), n=20)
    b.rod(.028, .8, "dark", (.6, -.12, 0), n=10); b.torus(.078, .008, "l_red", (1.08, -.12, 0), n=24, m=6)


@piece("proton-bomb")
def _(b):
    b.pylon(.3, .1)
    y = -.28
    b.lathe([(-.3, .05), (-.24, .09), (-.12, .15), (.02, .178), (.02, .168), (.05, .168), (.05, .178), (.14, .165), (.22, .125), (.27, .07), (.29, .002)], "steel", (0, y, 0), n=28)
    b.lathe([(-.06, .171), (-.06, .18), (-.01, .186), (-.01, .171)], "l_orange", (0, y, 0), n=28, bevel=0)
    b.lathe([(.1, .178), (.14, .17), (.14, .165)], "hazard", (0, y, 0), n=28, bevel=0)
    b.fins(-.25, y, 0, .09, .14, "grey", r=.06, sweep=.2); b.tube(.15, .138, .07, "grey", (-.3, y, 0), deep=.069, n=28)


@piece("proximity-mine")
def _(b):
    b.pylon(.26, .1)
    y = -.245
    b.ball(.15, "dark", (0, y, 0)); b.torus(.153, .022, "steel", (0, y, 0), "y"); b.torus(.153, .01, "l_red", (0, y + .035, 0), "y", m=6); b.torus(.153, .01, "l_red", (0, y - .035, 0), "y", m=6)
    for a in range(0, 360, 45):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        b.lathe([(.14, .03), (.18, .026), (.18, .014), (.25, .008)], "steel", (0, y, 0), (0, -a, 0), n=10)
        if a % 90 == 0: b.lathe([(.14, .03), (.18, .026), (.18, .014), (.24, .008)], "steel", (0, y, 0), (0, -a - 20, -48), n=10)
    b.rod(.05, .04, "l_red", (0, y - .15, 0), "y", n=16)


def droid(b, paint, light):
    b.lathe([(-.02, .215), (.03, .215), (.045, .2), (.1, .2)], "dark", axis="y", n=32)
    b.lathe([(.1, .19), (.125, .195), (.15, .195), (.16, .188)], "steel", axis="y", n=32)
    b.dome(.185, "white", (0, .16, 0), n=32)
    b.torus(.1875, .008, light, (0, .162, 0), "y", m=6)
    for a in (55, 180, 305):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        b.box(.02, .07, .09, paint, (.168 * c, .215, .168 * s), (0, -a, 24), bevel=.004)
    b.dome(.07, paint, (0, .308, 0), squash=.55)
    b.lathe([(-.02, .055), (.02, .055), (.03, .045)], "dark", (.158, .245, 0), (0, 0, 24), n=20)
    b.dome(.036, light, (.176, .254, 0), axis="x", n=16)


@piece("patch-droid")
def _(b):
    droid(b, "blue", "l_cyan")
    b.rod(.006, .2, "steel", (-.06, .4, .07), "y", n=6); b.ball(.013, "l_cyan", (-.06, .505, .07), n=10)


@piece("repair-droid")
def _(b):
    droid(b, "green", "l_green")
    for z in (-.12, .12):
        b.rod(.02, .1, "steel", (-.03, .34, z), "y", n=10); b.rod(.014, .24, "gold", (.07, .4, z), turn=(0, 0, -14), n=8); b.ball(.024, "dark", (-.04, .4, z), n=12)
        b.slab([(0, -.02), (.05, -.03), (.07, -.01), (.03, 0), (.07, .012), (.05, .03), (0, .02)], .014, "steel", (.18, .368, z), (0, 0, -14), .002)


@piece("nav-droid")
def _(b):
    droid(b, "orange", "l_gold")
    for z in (-.075, .075): b.dome(.024, "l_gold", (.155, .265, z), axis="x", n=12)
    b.rod(.012, .1, "steel", (-.05, .36, 0), "y", n=8); b.lathe([(0, .02), (.02, .06), (.045, .085), (.05, .085), (.03, .05)], "steel", (-.05, .4, 0), (0, 0, -30), axis="y", n=24)


@piece("targeting-computer")
def _(b):
    b.lathe([(0, .14), (.03, .14), (.05, .09), (.12, .07), (.14, .07)], "grey", axis="y", n=24); b.bolts([(c, .034, s) for c, s in ring(6, .115)], .011)
    for z in (-.1, .1): b.slab([(-.04, 0), (.04, 0), (.03, .2), (-.03, .2)], .02, "steel", (0, .12, z), bevel=.005)
    b.rod(.06, .2, "dark", (0, .29, 0), "z")
    t = (0, 0, 28)
    b.lathe([(.03, .05), (.06, .12), (.1, .17), (.14, .2), (.15, .2), (.115, .165), (.08, .11), (.07, .04)], "white", (0, .29, 0), t, n=32)
    b.rod(.008, .14, "steel", (.14, .365, 0), turn=t, n=8)
    b.ball(.022, "l_cyan", (.205, .398, 0), n=14); b.box(.1, .08, .08, "dark", (-.08, .25, 0), t)


@piece("fire-control-system")
def _(b):
    b.slab([(.26, .1), (.26, -.1), (.1, -.18), (-.24, -.18), (-.24, .18), (.1, .18)], .05, "grey", (0, .025, 0), plane="xz", bevel=.012)
    b.box(.3, .15, .26, "armour", (-.06, .12, 0), bevel=.016, top=.82, topz=.8)
    for z in (-.075, .075):
        b.lathe([(-.06, .06), (.06, .06), (.07, .05)], "dark", (.13, .13, z), n=20); b.dome(.045, "glass", (.19, .13, z), axis="x", squash=.5, n=18); b.torus(.05, .007, "l_cyan", (.2, .13, z), n=20, m=6)
    b.box(.1, .03, .18, "l_cyan", (-.06, .2, 0), bevel=.004); b.box(.12, .1, .02, "grille", (-.08, .11, .125), (-10, 0, 0)); b.box(.12, .1, .02, "grille", (-.08, .11, -.125), (10, 0, 0))
    b.rod(.006, .22, "steel", (-.17, .28, .07), "y", n=6); b.rod(.006, .16, "steel", (-.17, .25, -.07), "y", n=6)


@piece("second-gunner")
def _(b):
    b.lathe([(-.01, .26), (.04, .26), (.06, .235), (.1, .235)], "dark", axis="y", n=36); b.bolts([(c, .044, s) for c, s in ring(12, .248)], .01)
    b.dome(.215, "armour", (0, .09, 0), n=36, squash=.9)
    b.dome(.16, "glass", (.045, .155, 0), n=28, squash=.95)
    for a in (-38, 0, 38): b.slab([(.15 * math.cos(t), .15 * math.sin(t)) for t in [PI * i / 10 for i in range(11)]] + [(.168 * math.cos(t), .168 * math.sin(t)) for t in [PI * (10 - i) / 10 for i in range(11)]], .014, "steel", (.045, .158, 0), (a, 0, 0), .002)
    b.box(.16, .12, .24, "grey", (-.17, .17, 0), bevel=.014, top=.85)
    for z in (-.08, .08):
        b.lathe([(-.72, .03), (-.64, .03), (-.64, .02), (-.36, .022), (-.36, .034), (-.2, .034)], "steel", (0, .19, z), n=16)
        b.rod(.018, .01, "l_red", (-.724, .19, z), bevel=0); b.torus(.032, .006, "l_red", (-.38, .19, z), n=16, m=6)


@piece("hull-plating")
def _(b):
    for i in range(3):
        x, y = .36 - i * .35, .07 + i * .01  # thick, as the hull falls away under them
        b.slab([(.2, .13), (.2, -.13), (.1, -.23), (-.19, -.23), (-.19, .23), (.1, .23)], .15, "armour", (x, y - .05, 0), (0, 0, -2.5), .014, "xz")
        b.slab([(.1, .08), (.1, -.08), (.05, -.14), (-.11, -.14), (-.11, .14), (.05, .14)], .018, "blue" if i != 1 else "white", (x - .01, y + .03, 0), (0, 0, -2.5), .006, "xz")
        b.bolts([(x + dx, y + .027 - dx * .04, dz) for dx, dz in ((-.15, .19), (-.15, -.19), (.08, .19), (.08, -.19), (.165, .1), (.165, -.1))], .014)
    b.box(.06, .02, .36, "hazard", (-.5, .116, 0), bevel=.003)


@piece("shield-booster")
def _(b):
    b.lathe([(-.01, .2), (.03, .2), (.05, .16), (.09, .13)], "grey", axis="y", n=32); b.bolts([(c, .034, s) for c, s in ring(8, .178)], .011)
    b.lathe([(.09, .1), (.13, .1), (.13, .075), (.15, .075), (.15, .1), (.19, .1), (.19, .075), (.21, .075), (.21, .1), (.24, .09)], "gold", axis="y", n=28)
    b.ball(.07, "l_cyan", (0, .28, 0)); b.torus(.18, .024, "white", (0, .28, 0), "y", n=44); b.torus(.18, .011, "l_cyan", (0, .306, 0), "y", n=44, m=6)
    for a in range(45, 405, 90): b.slab([(.13, .06), (.19, .03), (.215, .26), (.18, .27), (.165, .1)], .026, "steel", turn=(0, a, 0), bevel=.005)


@piece("stealth-coating")
def _(b):
    o = [(.54, .1), (.54, -.1), (.4, -.27), (-.42, -.27), (-.52, -.14), (-.52, .14), (-.42, .27), (.4, .27)]
    b.slab(o, .1, "black", (0, .018, 0), plane="xz", bevel=.012); b.slab([(x * .9, z * .84) for x, z in o], .012, "l_dim", (0, .066, 0), plane="xz", bevel=0)
    for i in range(-3, 4):
        for j in range(-1, 2):
            x, z = i * .158 + (j % 2) * .079, j * .158 * .9
            if abs(x) < .47: b.slab(hexa(.086), .03 + .006 * ((i * 5 + j * 3) % 3), "black", (x, .072, z), plane="xz", bevel=.01)


# ---- capital ships' modules ------------------------------------------------------------------------------------------------------------
def plinth(b, r=.8, mat="grey", n=8):
    b.slab(ring(n, r, PI / n), .16, mat, (0, .06, 0), plane="xz", bevel=.03); b.slab(ring(n, r * .82, PI / n), .1, "dark", (0, .18, 0), plane="xz", bevel=.02)
    b.bolts([(c, .145, s) for c, s in ring(n, r * .86)], .035)


def windows(b, w, d, y, light, n=5):
    """A lit strip round the front and sides, with its frames."""
    b.box(w, .09, d, light, (0, y, 0), bevel=.01)
    for z in (-1, 1):
        for i in range(n): b.box(.035, .12, .04, "dark", (-w / 2 + w * (i + .5) / n, y, z * d / 2), bevel=.006)
    for i in range(3): b.box(.04, .12, .035, "dark", (w / 2, y, (i - 1) * d / 3), bevel=.006)


@module("commander")
def _(b):
    plinth(b, .85)
    b.box(1.15, .4, .85, "white", (0, .4, 0), bevel=.04, top=.86, topz=.82); windows(b, .94, .68, .66, "l_gold")
    b.box(.95, .14, .72, "blue", (0, .77, 0), bevel=.03, top=.86); b.box(.55, .32, .46, "white", (-.1, .98, 0), bevel=.03, top=.84); windows(b, .5, .42, 1.17, "l_gold", 3)
    b.box(.56, .08, .48, "grey", (-.1, 1.25, 0), bevel=.02); b.lathe([(1.28, .07), (1.6, .045), (1.62, .03), (2.05, .02)], "steel", (-.18, 0, 0), axis="y", n=12)
    b.box(.06, .09, .78, "grey", (-.14, 1.62, 0), (0, 25, 0), .01); b.ball(.055, "l_gold", (-.18, 2.07, 0), 14)
    for z in (-.3, .3): b.box(.34, .12, .05, "grille", (-.2, .45, z * 1.34), bevel=.01); b.rod(.012, .5, "steel", (-.34, 1.5, z * .6), "y", n=6)


@module("veteran-helm")
def _(b):
    plinth(b, .68); b.lathe([(.2, .5), (.5, .44), (.52, .4)], "white", axis="y", n=12); b.lathe([(.52, .4), (.66, .42)], "l_green", axis="y", n=12, bevel=0)
    for c, s in ring(12, .425): b.box(.035, .15, .05, "dark", (c, .59, s), (0, -math.degrees(math.atan2(s, c)), 0), .005)
    b.lathe([(.66, .46), (.74, .46), (.86, .26), (.88, .1)], "blue", axis="y", n=12); b.rod(.03, .5, "steel", (0, 1.08, 0), "y", n=10); b.torus(.16, .025, "steel", (0, 1.25, 0), "y", n=24, m=8); b.ball(.05, "l_green", (0, 1.36, 0), 12)


@module("signals-officer")
def _(b):
    plinth(b, .68); b.box(.7, .36, .6, "white", (0, .38, 0), bevel=.03, top=.9); b.box(.3, .14, .62, "grille", (-.14, .4, 0), bevel=.01); b.box(.06, .1, .4, "l_green", (.34, .42, 0), bevel=.01)
    b.lathe([(0, .05), (.06, .22), (.15, .36), (.2, .4), (.22, .4), (.14, .3), (.07, .14), (.06, .05)], "white", (.02, .76, .05), (0, 20, 38), n=32); b.rod(.016, .34, "steel", (.16, .87, .02), turn=(0, 20, 38), n=8); b.ball(.04, "l_green", (.28, .97, -.03), 12); b.rod(.06, .24, "steel", (0, .66, .05), "y", n=12)
    for x, z, h in ((-.28, .2, .9), (-.28, -.2, 1.2), (-.12, -.24, .7)): b.lathe([(.5, .035), (.56, .018), (.5 + h, .01)], "steel", (x, 0, z), axis="y", n=8); b.ball(.025, "l_red", (x, .5 + h, z), 8)


@module("damage-control-chief")
def _(b):
    plinth(b, .68, "orange"); b.box(.62, .3, .56, "grey", (-.08, .36, 0), bevel=.03); b.box(.64, .07, .58, "hazard", (-.08, .46, 0), bevel=.008)
    b.lathe([(.5, .2), (.6, .2), (.62, .15)], "dark", (-.1, 0, 0), axis="y", n=20); b.slab([(-.06, 0), (.06, 0), (.05, .6), (-.03, .62)], .12, "orange", (-.1, .6, 0), (0, 0, 14), .015); b.ball(.085, "steel", (-.24, 1.2, 0), 16)
    b.slab([(0, -.05), (.72, -.03), (.74, .03), (0, .06)], .1, "orange", (-.24, 1.2, 0), (0, 0, -22), .012); b.rod(.018, .5, "steel", (.02, .96, .08), turn=(0, 0, 48), n=8); b.ball(.055, "dark", (.44, .92, 0), 12)
    b.slab([(0, .02), (.05, .07), (.02, .2), (.06, .26), (0, .3), (-.06, .2), (-.04, .06)], .05, "steel", (.44, .9, 0), (0, 0, 180), .008); b.box(.05, .08, .4, "l_green", (.24, .36, 0), bevel=.008)


def turret(b, mat="white", w=.9, d=.9, h=.36):
    b.lathe([(.18, .62), (.28, .62), (.3, .56)], "steel", axis="y", n=32)
    b.slab([(w * .5, .22 * d), (w * .5, -.22 * d), (w * .2, -.5 * d), (-w * .42, -.46 * d), (-w * .55, -.24 * d), (-w * .55, .24 * d), (-w * .42, .46 * d), (w * .2, .5 * d)], h, mat, (0, .3 + h / 2, 0), plane="xz", bevel=.04)
    b.box(w * .42, .06, d * .5, "grey", (-.1, .32 + h, 0), bevel=.015); b.box(.14, .2, .04, "grille", (-.2, .46, d * .475), bevel=.008); b.box(.14, .2, .04, "grille", (-.2, .46, -d * .475), bevel=.008)


def barrel(b, x, y, z, l, r, light, tilt=0):
    t = math.radians(tilt)
    p = lambda a: (x + a * math.cos(t), y + a * math.sin(t), z)
    b.lathe([(0, r * 1.9), (.24, r * 1.7), (.26, r * 1.25), (l * .55, r * 1.1), (l * .57, r), (l - .12, r * .92), (l - .12, r * 1.4), (l, r * 1.4), (l, r * .7), (l - .05, r * .7)], "steel", (x, y, z), (0, 0, tilt), n=18)
    b.rod(r * .69, .012, light, p(l - .035), turn=(0, 0, tilt), bevel=0); b.torus(r * 1.5, r * .22, light, p(.3), turn=(0, 0, tilt), n=20, m=6)


@module("master-gunner")
def _(b):
    plinth(b, .74); turret(b)
    for z in (-.17, .17): barrel(b, .36, .5, z, 1.05, .055, "l_orange", 12)
    b.box(.14, .12, .8, "dark", (-.18, .8, 0), bevel=.02)
    for z in (-.41, .41): b.rod(.085, .05, "glass", (-.1, .8, z), n=16); b.torus(.085, .014, "l_orange", (-.085, .8, z), n=20, m=6)


@module("flak-crews")
def _(b):
    plinth(b, .74); b.lathe([(.18, .6), (.3, .58), (.34, .46)], "steel", axis="y", n=28)
    for z in (-.34, .34): b.slab([(-.2, 0), (.24, 0), (.14, .5), (-.08, .56)], .12, "orange", (0, .3, z), bevel=.02); b.rod(.17, .17, "dark", (.02, .68, z * 1.1), "z", n=20)
    b.box(.36, .3, .5, "grey", (-.02, .68, 0), (0, 0, 38), .03)
    for y in (-.08, .08):
        for z in (-.12, .12): barrel(b, .08 - y * .6, .74 + y, z, .78, .036, "l_orange", 38)


@module("forward-spotters")
def _(b):
    plinth(b, .7); b.lathe([(.2, .42), (.34, .36), (.36, .18), (.78, .14), (.8, .24), (.88, .24)], "grey", axis="y", n=20)
    b.lathe([(-.42, .16), (-.36, .24), (.3, .26), (.34, .3), (.5, .3), (.5, .25), (.4, .24)], "white", (0, 1.08, 0), n=28); b.dome(.24, "glass", (.4, 1.08, 0), axis="x", squash=.35, n=28); b.torus(.275, .022, "l_orange", (.5, 1.08, 0), n=32, m=8)
    for z in (-.3, .3): b.lathe([(-.2, .06), (.2, .075), (.24, .075)], "dark", (.02, 1.08, z), n=14); b.rod(.055, .01, "l_orange", (.262, 1.08, z), bevel=0)
    b.lathe([(-.06, .272), (-.06, .285), (.04, .285), (.04, .272)], "orange", (0, 1.08, 0), n=28, bevel=0)


@module("long-turbolasers")
def _(b):
    plinth(b, .8); turret(b, w=1.05, d=1.02, h=.38)
    for z in (-.25, .25): barrel(b, .42, .5, z, 2.05, .072, "l_red", 3); b.box(.6, .07, .07, "dark", (.85, .64, z), (0, 0, 3), .012)
    b.box(.3, .1, .7, "red", (.26, .7, 0), bevel=.02)


@module("ion-batteries")
def _(b):
    plinth(b, .8); turret(b, "armour")
    for z in (-.27, 0, .27):
        b.lathe([(0, .13), (.2, .12), (.22, .075), (1.1, .065)], "dark", (.3, .5, z), (0, 0, 5), n=18)
        for i in range(4): b.torus(.1, .025, "l_cyan", (.62 + i * .19, .53 + i * .0166, z), turn=(0, 0, 5), n=22, m=8); b.torus(.1, .032, "steel", (.68 + i * .19, .535 + i * .0166, z), turn=(0, 0, 5), n=22, m=8)
    b.dome(.18, "l_cyan", (-.1, .7, 0), squash=.6)


@module("siege-missiles")
def _(b):
    plinth(b, .84); b.slab([(-.6, 0), (.62, 0), (.62, .34), (-.6, .72)], .96, "green", (0, .2, 0), bevel=.03)
    a = -math.degrees(math.atan2(.38, 1.22))
    for i in range(3):
        for j in (-1, 0, 1):
            x = -.4 + i * .4; y = .2 + .72 - (x + .6) * .38 / 1.22
            open_ = (i * 3 + j) % 4 == 0
            b.box(.32, .05, .27, "dark", (x, y + .005, j * .3), (0, 0, a), .012)
            if open_: b.lathe([(-.02, .09), (.05, .08), (.15, .03), (.18, .003)], "red", (x, y, j * .3), (0, 0, a), axis="y", n=16, bevel=0); b.torus(.11, .016, "l_red", (x, y + .032, j * .3), "y", turn=(0, 0, a), n=22, m=6)
            else: b.box(.27, .04, .22, "white", (x, y + .035, j * .3), (0, 0, a), .012); b.box(.2, .012, .035, "red", (x, y + .058, j * .3), (0, 0, a), .002)
    b.box(.04, .12, .98, "hazard", (.62, .3, 0), bevel=.006)


@module("hangar-crews")
def _(b):
    b.box(1.9, .1, 1.1, "grey", (0, .05, 0), bevel=.03); w, d = 1.6, .78
    for z in (-1, 1): b.box(w + .24, .34, .14, "white", (0, .24, z * (d / 2 + .05)), bevel=.03, topz=.6); b.box(w, .03, .03, "l_cyan", (0, .36, z * (d / 2 - .03)), bevel=.004)
    for x in (-1, 1): b.box(.14, .34, d + .2, "white", (x * (w / 2 + .05), .24, 0), bevel=.03, top=.6, topz=1)
    b.box(w, .04, d, "dark", (0, .11, 0), bevel=0); b.box(w * .46, .05, d * .96, "grille", (-w * .27, .25, 0), bevel=.01)
    for i in range(4): b.box(.16, .012, .05, "l_gold", (.06 + i * .17, .137, 0), bevel=.002)
    b.box(.05, .055, d * .96, "hazard", (-.02, .252, 0), bevel=.004)
    b.slab([(.2, 0), (.02, .05), (-.14, .17), (-.17, .05), (-.17, -.05), (-.14, -.17), (.02, -.05)], .05, "blue", (.42, .175, 0), plane="xz", bevel=.01)


@module("relay-antennas")
def _(b):
    b.box(1.5, .14, .8, "grey", (0, .07, 0), bevel=.03); b.box(.4, .24, .5, "white", (0, .24, 0), bevel=.03, top=.85); b.box(.3, .05, .52, "l_cyan", (0, .29, 0), bevel=.006)
    for x, k, t in ((-.48, 1, 64), (.5, .8, 50)):
        b.rod(.07, .3, "steel", (x, .26, 0), "y", n=12); b.lathe([(r0 * k, r1 * k) for r0, r1 in ((0, .05), (.05, .2), (.13, .33), (.18, .38), (.2, .38), (.12, .28), (.06, .1))], "white", (x, .42, 0), (0, 0, t), n=32)
        c, s = math.cos(math.radians(t)), math.sin(math.radians(t)); b.rod(.014, .32 * k, "steel", (x + .2 * k * c, .42 + .2 * k * s, 0), turn=(0, 0, t), n=8); b.ball(.04, "l_cyan", (x + .37 * k * c, .42 + .37 * k * s, 0), 12)
    for z in (-.3, .3): b.lathe([(.12, .03), (.2, .014), (.95, .008)], "steel", (.08, 0, z), axis="y", n=8)


@module("strike-coordinator")
def _(b):
    b.box(1.5, .14, .86, "grey", (0, .07, 0), bevel=.03); b.box(.9, .26, .6, "white", (-.1, .26, 0), bevel=.03, top=.9); b.lathe([(.38, .2), (.62, .17), (.64, .3), (.7, .34)], "grey", (-.1, 0, 0), axis="y", n=12); b.lathe([(.7, .33), (.84, .38)], "l_cyan", (-.1, 0, 0), axis="y", n=12, bevel=0)
    for c, s in ring(12, .365): b.box(.035, .16, .04, "dark", (-.1 + c, .77, s), (0, -math.degrees(math.atan2(s, c)), -18), .005)
    b.lathe([(.84, .41), (.9, .41), (.95, .2)], "blue", (-.1, 0, 0), axis="y", n=12); b.box(.05, .08, .4, "steel", (-.1, 1.06, 0), (0, 30, 0), .01); b.rod(.02, .14, "steel", (-.1, .99, 0), "y", n=8)
    for z in (-.34, .34):
        for i in range(4): b.box(.1, .03, .05, "l_gold", (-.5 + i * .36, .15, z * 1.1), bevel=.004)


@module("armor-belt")
def _(b):
    for i in range(3):
        for z in (-1, 1): b.slab([(.3, .03), (.3, .42), (.2, .52), (-.26, .52), (-.26, .03)], .12, "armour", (.55 - i * .58, .07 + .012 * i, 0), (0, 0, -1.5) if z > 0 else (180, 0, 1.5), .03, "xz"); b.bolts([(.55 - i * .58 + dx, .14 + .012 * i, z * dz) for dx, dz in ((-.19, .1), (.22, .1), (-.19, .45), (.16, .44))], .032)
        b.box(.34, .03, .16, "red" if i == 1 else "white", (.53 - i * .58, .15 + .012 * i, 0), bevel=.008)
    b.box(1.8, .1, .1, "steel", (0, .09, 0), bevel=.02)


def emitter(b, x, z, k, light):
    b.lathe([(0, .3 * k), (.1 * k, .3 * k), (.14 * k, .2 * k), (.34 * k, .16 * k)], "gold", (x, .18, z), axis="y", n=24); b.ball(.15 * k, light, (x, .18 + .48 * k, z)); b.torus(.26 * k, .04 * k, "white", (x, .18 + .48 * k, z), "y", n=32)
    for a in range(0, 360, 120): b.slab([(.18 * k, .1 * k), (.28 * k, .06 * k), (.31 * k, .46 * k), (.25 * k, .5 * k)], .05 * k, "steel", (x, .18, z), (0, a, 0), .008)


@module("flank-shields")
def _(b):
    plinth(b, .8); b.box(.42, .24, 1.2, "white", (0, .3, 0), bevel=.03, top=.8); b.box(.44, .05, .6, "l_cyan", (0, .32, 0), bevel=.006)
    for z in (-.5, .5): emitter(b, 0, z, .8, "l_cyan")


@module("emergency-shields")
def _(b):
    plinth(b, .76); emitter(b, 0, 0, 1.35, "l_violet")
    for a in range(0, 360, 60): c, s = math.cos(math.radians(a)), math.sin(math.radians(a)); b.lathe([(0, .07), (.24, .07), (.27, .04)], "dark", (.54 * c, .2, .54 * s), axis="y", n=12); b.torus(.071, .01, "l_violet", (.54 * c, .38, .54 * s), "y", n=14, m=6)


@module("blast-doors")
def _(b):
    b.box(1.5, .14, 1.1, "grey", (0, .07, 0), bevel=.03)
    for z in (-1, 1): b.slab([(-.62, .02), (-.1, .02), (0, .09), (.1, .02), (.62, .02), (.62, .42), (-.62, .42)], .14, "armour", (0, .18, 0), (0, 0, 0) if z > 0 else (0, 180, 0), .02, "xz"); b.box(1.24, .03, .1, "hazard", (0, .26, z * .34), bevel=.004)
    for x in (-1, 1): b.box(.16, .24, 1.06, "dark", (x * .68, .22, 0), bevel=.03); b.box(.04, .06, .16, "l_red", (x * .68, .35, 0), bevel=.006)
    b.lathe([(.24, .13), (.3, .13), (.32, .08)], "steel", axis="y", n=20); b.torus(.1, .012, "l_red", (0, .31, 0), "y", n=20, m=6)


@module("maneuver-thrusters")
def _(b):
    plinth(b, .78); b.box(.7, .4, .7, "white", (0, .4, 0), bevel=.04, top=.86); b.box(.72, .08, .4, "orange", (0, .4, 0), bevel=.01); b.dome(.16, "grey", (0, .6, 0), squash=.7)
    for a in range(45, 405, 90):
        b.lathe([(.28, .1), (.42, .1), (.44, .07), (.5, .09), (.62, .15), (.72, .18), (.72, .16), (.6, .12), (.52, .07)], "burnt", (0, .44, 0), (0, a, 8), n=20); b.lathe([(.52, .066), (.56, .09)], "l_cyan", (0, .44, 0), (0, a, 8), n=20, bevel=0)


# ---- soldiers' kit ---------------------------------------------------------------------------------------------------------------------
def kit(name): return piece(name, 1, "kit")


@kit("pouch")
def _(b):
    b.box(.066, .125, .135, "canvas", (.215, .965, .03), bevel=.016, seg=3); b.box(.072, .045, .14, "canvas", (.217, 1.01, .03), bevel=.012, seg=3); b.box(.012, .075, .022, "webbing", (.252, .985, .03), bevel=.003); b.box(.012, .02, .03, "dark", (.254, .955, .03), bevel=.003)
    for z in (-.008, .068): b.lathe([(-.032, .012), (-.026, .024), (0, .031), (.022, .025), (.028, .014)], "green", (.222, 1.05, z), axis="y", n=18, bevel=0); b.lathe([(.026, .014), (.046, .014), (.05, .009)], "steel", (.222, 1.05, z), axis="y", n=12); b.box(.008, .045, .014, "steel", (.24, 1.075, z), (0, 0, 24), .002); b.torus(.011, .0022, "gold", (.212, 1.1, z), "z", n=14, m=5); b.torus(.0305, .0025, "l_orange", (.222, 1.05, z), "y", n=20, m=5)


@kit("stims")
def _(b):
    b.box(.05, .135, .14, "dark", (.208, .97, .03), bevel=.012, seg=3); b.box(.02, .025, .146, "webbing", (.232, .94, .03), bevel=.004); b.box(.02, .018, .146, "webbing", (.232, 1.0, .03), bevel=.004)
    for z in (-.014, .03, .074): b.lathe([(-.06, .0125), (.03, .0125)], "l_green", (.24, .975, z), axis="y", n=14, bevel=0); b.lathe([(-.068, .009), (-.064, .0145), (-.045, .0145), (-.045, .0125)], "steel", (.24, .975, z), axis="y", n=14, bevel=.001); b.lathe([(.03, .0145), (.05, .0145), (.053, .008), (.07, .008), (.072, .0125), (.078, .0125)], "white", (.24, .975, z), axis="y", n=14, bevel=.001)
    b.box(.004, .03, .01, "red", (.2345, 1.022, .03), bevel=0); b.box(.004, .01, .03, "red", (.2345, 1.022, .03), bevel=0)


@kit("plates")
def _(b):
    t = (-7, 0, 0)
    b.slab([(-.135, .05), (-.1, .085), (.1, .085), (.135, .05), (.12, -.07), (.085, -.09), (-.085, -.09), (-.12, -.07)], .036, "armour", (0, 1.36, .188), t, .01); b.slab([(-.085, .03), (-.065, .05), (.065, .05), (.085, .03), (.07, -.05), (-.07, -.05)], .012, "white", (0, 1.362, .209), t, .004)
    b.slab([(-.11, .04), (.11, .04), (.095, -.035), (.07, -.05), (-.07, -.05), (-.095, -.035)], .032, "armour", (0, 1.222, .186), (4, 0, 0), .009); b.box(.13, .012, .008, "gold", (0, 1.318, .212), t, .002)
    b.bolts([(x, y, .207 + (1.36 - y) * -.12) for x in (-.1, .1) for y in (1.41, 1.3)], .006, "steel", "z"); b.bolts([(x, 1.225, .204) for x in (-.085, .085)], .006, "steel", "z")
    for x in (-.105, .105): b.box(.028, .05, .02, "webbing", (x, 1.275, .182), bevel=.004)


@kit("scope")
def _(b):
    y = .157
    b.lathe([(-.06, .021), (-.055, .025), (-.025, .025), (-.02, .018), (.085, .018), (.1, .027), (.15, .029), (.152, .026), (.152, .024), (.14, .023)], "dark", (0, y, .03), axis="z", n=24, bevel=.001); b.dome(.0235, "l_cyan", (0, y, .171), axis="z", squash=.25, n=20); b.rod(.019, .003, "glass", (0, y, -.031), "z", n=16, bevel=0)
    b.lathe([(0, .012), (.014, .012), (.016, .009)], "steel", (0, y + .016, .06), axis="y", n=14, bevel=.001); b.lathe([(.016, .012), (.03, .012), (.032, .009)], "steel", (0, y, .06), axis="x", n=14, bevel=.001)
    for z in (.025, .095): b.box(.014, .04, .016, "steel", (0, .125, z), bevel=.002); b.torus(.0195, .004, "steel", (0, y, z), "z", n=20, m=6)
    b.box(.02, .01, .11, "dark", (0, .106, .06), bevel=.002)


@kit("rounds")
def _(b):
    b.box(.012, .032, .155, "webbing", (.037, .042, .074), bevel=.003)
    for i in range(5): z = .02 + i * .027; b.lathe([(-.034, .0115), (-.031, .0115), (-.029, .0095), (-.027, .0105), (.012, .0105), (.016, .008)], "gold", (.047, .05, z), axis="y", n=14, bevel=0); b.lathe([(.016, .008), (.028, .0068), (.04, .001)], "red", (.047, .05, z), axis="y", n=12, bevel=0); b.box(.016, .01, .024, "webbing", (.048, .044, z), bevel=.003)


@kit("trigger")
def _(b):
    b.box(.02, .046, .185, "dark", (.032, .06, .06), bevel=.005, seg=3); b.box(.008, .03, .07, "grille", (.041, .06, .1), bevel=.001); b.box(.006, .022, .05, "l_red", (.0415, .06, .03), bevel=.002); b.bolts([(.0425, .06 + y, z) for y in (-.015, .015) for z in (-.02, .145)], .003, "steel", "x")
    b.lathe([(-.05, .005), (.05, .005)], "gold", (.045, .078, .09), axis="z", n=8, bevel=0); b.rod(.008, .02, "l_red", (.046, .078, .15), "z", n=10)


# ---- finishes as nodes, then baked -----------------------------------------------------------------------------------------------------
def finishes(k):
    """A worn surface. `k`: the size of its detail. Each keeps its channels by name, for the bake to pick from."""
    for name, (col, metal, rough, worn, light, pattern) in FINISH.items():
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        t = m.node_tree
        t.nodes.clear()
        new, link = t.nodes.new, t.links.new

        def math_(op, a, b=None, c=None):
            n = new("ShaderNodeMath"); n.operation = op
            for i, x in enumerate((a, b, c)):
                if x is None: continue
                if isinstance(x, (int, float)): n.inputs[i].default_value = x
                else: link(x, n.inputs[i])
            return n.outputs[0]

        def mix(f, a, b):
            n = new("ShaderNodeMix"); n.data_type = "RGBA"
            for i, x in ((0, f), (6, a), (7, b)):
                if isinstance(x, tuple): n.inputs[i].default_value = (*x, 1)
                elif isinstance(x, (int, float)): n.inputs[i].default_value = x if i == 0 else (x, x, x, 1)
                else: link(x, n.inputs[i])
            return n.outputs[2]

        pos = new("ShaderNodeTexCoord").outputs["Object"]

        def noise(scale, detail=5, stretch=None):
            n = new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale / k; n.inputs["Detail"].default_value = detail
            v = pos
            if stretch:
                mp = new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = stretch; link(pos, mp.inputs[0]); v = mp.outputs[0]
            link(v, n.inputs["Vector"])
            return n.outputs["Fac"]

        out = {}
        if light:
            out = {"base": tuple(x * .12 for x in col), "emit": col, "orm": (1, rough, 0), "normal": None}
        else:
            ao = new("ShaderNodeAmbientOcclusion"); ao.samples, ao.only_local = 10, True; ao.inputs["Distance"].default_value = .16 * k
            bev = new("ShaderNodeBevel"); bev.samples = 8; bev.inputs["Radius"].default_value = .012 * k
            dot = new("ShaderNodeVectorMath"); dot.operation = "DOT_PRODUCT"; link(bev.outputs[0], dot.inputs[0]); link(new("ShaderNodeNewGeometry").outputs["Normal"], dot.inputs[1])
            edge = math_("MULTIPLY", math_("SUBTRACT", 1, dot.outputs["Value"]), 9)
            blotch, fine, run = noise(7), noise(38, 3), noise(9, 4, (1, 1, .16))
            # Paint goes at the edges first, in patches, and in a few chips elsewhere.
            wear = math_("MINIMUM", math_("ADD", math_("MULTIPLY", edge, math_("MULTIPLY", math_("MAXIMUM", math_("SUBTRACT", noise(16), .38), 0), 5)), math_("MULTIPLY", math_("GREATER_THAN", noise(24, 2), .68), .8)), 1)
            if pattern == "weave": wear = math_("MULTIPLY", wear, .6)
            grime = math_("MINIMUM", math_("MULTIPLY", math_("SUBTRACT", 1, ao.outputs["AO"]), 1.25), 1)
            base = col
            if pattern == "hazard":
                s = new("ShaderNodeSeparateXYZ"); link(pos, s.inputs[0])
                base = mix(math_("GREATER_THAN", math_("FRACT", math_("MULTIPLY", math_("ADD", math_("ADD", s.outputs[0], s.outputs[1]), s.outputs[2]), 11 / k)), .5), col, (.02, .02, .022))
            height = math_("MULTIPLY", fine, .12)
            if pattern == "grille":
                s = new("ShaderNodeSeparateXYZ"); link(pos, s.inputs[0]); slot = math_("GREATER_THAN", math_("FRACT", math_("MULTIPLY", s.outputs[0], 30 / k)), .45)
                base = mix(slot, (.006, .007, .009), (.10, .11, .125)); height = slot
            if pattern == "weave":
                s = new("ShaderNodeSeparateXYZ"); link(pos, s.inputs[0]); w = math_("MULTIPLY", math_("SINE", math_("MULTIPLY", math_("ADD", s.outputs[0], s.outputs[1]), 900 / k)), math_("SINE", math_("MULTIPLY", s.outputs[2], 900 / k)))
                height = math_("ADD", math_("MULTIPLY", w, .3), height)
            tone = math_("ADD", .62, math_("ADD", math_("MULTIPLY", blotch, .36), math_("MULTIPLY", run, .34)))
            shade = new("ShaderNodeVectorMath"); shade.operation = "SCALE"
            c = mix(wear, base, worn)
            link(c, shade.inputs[0]); link(tone, shade.inputs["Scale"])
            base = mix(math_("MULTIPLY", grime, .78), shade.outputs[0], (.014, .013, .012))
            r = math_("ADD", math_("ADD", rough - .12, math_("MULTIPLY", blotch, .26)), math_("SUBTRACT", math_("MULTIPLY", grime, .3), math_("MULTIPLY", wear, .12)))
            orm = new("ShaderNodeCombineColor"); link(ao.outputs["AO"], orm.inputs[0]); link(r, orm.inputs[1]); link(math_("ADD", metal, math_("MULTIPLY", wear, .85 * (1 - metal) if pattern != "weave" else 0)), orm.inputs[2])
            bump = new("ShaderNodeBump"); bump.inputs["Strength"].default_value = .8 if pattern else .35; bump.inputs["Distance"].default_value = .006 * k; link(height, bump.inputs["Height"]); link(bev.outputs[0], bump.inputs["Normal"])
            out = {"base": base, "emit": (0, 0, 0), "orm": orm.outputs[0], "normal": bump.outputs[0]}
        bsdf, em, o, tex = new("ShaderNodeBsdfDiffuse"), new("ShaderNodeEmission"), new("ShaderNodeOutputMaterial"), new("ShaderNodeTexImage")
        if out["normal"]: link(out["normal"], bsdf.inputs["Normal"])
        t.nodes.active = tex
        CHAN[name] = (t, out, bsdf, em, o, tex)


CHAN = {}


def bake(obs, size):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 6; sc.cycles.use_denoising = False
    sc.render.bake.margin = max(2, size // 700)
    sc.view_settings.view_transform = "Standard"
    # One object, the pieces well apart: baked one by one, each piece's margin would paint over the others'.
    bpy.ops.object.select_all(action="DESELECT")
    for i, o in enumerate(obs):
        c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c)
        c.data.transform(Matrix.Translation((i % 6 * 6, i // 6 * 6, 0))); c.select_set(True); o.hide_render = True
        bpy.context.view_layer.objects.active = c
    bpy.ops.object.join()
    whole = bpy.context.view_layer.objects.active
    imgs = {}
    for ch in ("base", "orm", "emit", "normal"):
        im = imgs[ch] = bpy.data.images.new(ch, size, size, alpha=False)
        im.colorspace_settings.name = "sRGB" if ch in ("base", "emit") else "Non-Color"
        for t, out, bsdf, em, o, tex in CHAN.values():
            tex.image = im
            for l in list(o.inputs[0].links) + list(em.inputs[0].links): t.links.remove(l)
            if ch == "normal": t.links.new(bsdf.outputs[0], o.inputs[0])
            else:
                if isinstance(out[ch], tuple): em.inputs[0].default_value = (*out[ch], 1)
                else: t.links.new(out[ch], em.inputs[0])
                t.links.new(em.outputs[0], o.inputs[0])
        sc.cycles.samples = {"base": 5, "orm": 5, "emit": 1, "normal": 4}[ch]
        bpy.ops.object.bake(type="NORMAL" if ch == "normal" else "EMIT", use_clear=True)
        im.pack()
        print("BAKED", ch, flush=True)
    bpy.data.objects.remove(whole)
    return imgs


def unwrap(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin=.0015, margin_method="FRACTION")
    bpy.ops.object.mode_set(mode="OBJECT")
    # Nothing may share a pixel: fill the atlas face by face and count what is taken twice.
    n, own, twice, used = 1024, {}, 0, 0
    for k, o in enumerate(obs):
        uv = o.data.uv_layers.active.data
        for p in o.data.polygons:
            q = [uv[i].uv * n for i in p.loop_indices]
            for a, b, c in ((q[0], q[i], q[i + 1]) for i in range(1, len(q) - 1)):
                area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)
                if abs(area) < 1e-9: continue
                for y in range(int(min(a.y, b.y, c.y)), int(max(a.y, b.y, c.y)) + 1):
                    for x in range(int(min(a.x, b.x, c.x)), int(max(a.x, b.x, c.x)) + 1):
                        X, Y = x + .5, y + .5
                        w = ((b.x - X) * (c.y - Y) - (c.x - X) * (b.y - Y)) / area, ((c.x - X) * (a.y - Y) - (a.x - X) * (c.y - Y)) / area
                        if min(w[0], w[1], 1 - w[0] - w[1]) > .02:
                            used += 1; twice += own.setdefault((x, y), (k, p.index)) != (k, p.index)
    print(f"ATLAS {100 * used / n / n:.0f}% full, {twice} of {used} pixels taken twice", flush=True)
    if "--check" in ARGV: sys.exit()


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    finishes(.16 if SET == "kit" else 1)
    obs = []
    for name, k, f in PIECES[SET]:
        b = Build(name, k); f(b); obs.append(b.done())
    print("PIECES", len(obs), "triangles", sum(len(p.vertices) - 2 for o in obs for p in o.data.polygons), flush=True)
    unwrap(obs)
    im = bake(obs, SIZE)
    m = bpy.data.materials.new("attachments"); m.use_nodes = True
    t = m.node_tree; p = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
    tex = {k: t.nodes.new("ShaderNodeTexImage") for k in im}
    for k, n in tex.items(): n.image = im[k]
    sep = t.nodes.new("ShaderNodeSeparateColor"); nm = t.nodes.new("ShaderNodeNormalMap")
    for a, c in ((tex["base"].outputs[0], p.inputs["Base Color"]), (tex["orm"].outputs[0], sep.inputs[0]), (sep.outputs[1], p.inputs["Roughness"]), (sep.outputs[2], p.inputs["Metallic"]), (tex["normal"].outputs[0], nm.inputs["Color"]), (nm.outputs[0], p.inputs["Normal"]), (tex["emit"].outputs[0], p.inputs["Emission Color"])): t.links.new(a, c)
    p.inputs["Emission Strength"].default_value = 1
    for o in obs: o.data.materials.clear(); o.data.materials.append(m)
    for o in obs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format="GLB", export_image_format="WEBP", export_image_quality=86, export_apply=False, export_yup=True)
    print("WROTE", OUT, flush=True)


main()
