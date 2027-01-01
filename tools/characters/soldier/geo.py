"""Hard-surface building blocks: plates fitted over the body, bevelled boxes, tubes and side-profile extrusions."""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

D = math.radians


class Part:
    """A finished piece: world-space mesh, material name, and the bone it moves with ('skin' = weights from the body)."""

    def __init__(self, ob, mat, bone):
        self.ob, self.mat, self.bone = ob, mat, bone


def finish(verts, faces, mat, bone, thick=0.0, bevel=0.004, seg=1, angle=30, closed=False):
    me = bpy.data.meshes.new("part")
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.validate()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if closed:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("part", me)
    bpy.context.scene.collection.objects.link(ob)
    if thick:
        so = ob.modifiers.new("s", "SOLIDIFY")
        so.thickness, so.offset, so.use_even_offset = thick, 1.0, False
    if bevel:
        b = ob.modifiers.new("b", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit = bevel, seg, "ANGLE", D(angle)
        b.use_clamp_overlap, b.harden_normals, b.miter_outer = True, False, "MITER_ARC"
    dg = bpy.context.evaluated_depsgraph_get()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    ob.data = out
    bpy.data.meshes.remove(me)
    # Wear is kept on the points, so a broad flat face needs some of its own, away from its edges.
    bm = bmesh.new()
    bm.from_mesh(out)
    flat = [f for f in bm.faces if f.calc_area() > 0.0016 and len(f.verts) <= 8 and min(e.calc_length() for e in f.edges) > 0.02] if closed else []
    if flat:
        bmesh.ops.inset_individual(bm, faces=flat, thickness=0.009, use_even_offset=True)
        bm.to_mesh(out)
    bm.free()
    for p in out.polygons:
        p.use_smooth = True
    out.set_sharp_from_angle(angle=D(40))
    return Part(ob, mat, bone)


def lerp(a, b, t):
    return a + (b - a) * t


def call(f, *a):
    return f(*a) if callable(f) else f


class Limb:
    """A smooth fit of the body's radius round an axis, so plates over it have clean curves rather than muscles."""

    def __init__(self, bvh, p0, p1, front, side=(1, 0, 0), order=2, deg=3, amax=180, t0=0.0, t1=1.0):
        self.p0, self.p1 = Vector(p0), Vector(p1)
        self.L = (self.p1 - self.p0).length
        self.a = (self.p1 - self.p0).normalized()
        f = Vector(front)
        self.f = (f - self.a * f.dot(self.a)).normalized()
        s = self.a.cross(self.f)
        self.s = s if s.dot(Vector(side)) >= 0 else -s      # positive angles turn from the front toward `side`
        self.order, self.deg = order, deg
        rows, rs = [], []
        for t in np.linspace(t0, t1, 14):
            c = self.p0 + self.a * self.L * t
            for ang in np.linspace(-amax, amax, 28, endpoint=amax < 180):
                d = self.dir(ang)
                hit = bvh.ray_cast(c + d * 0.5, -d, 0.5)
                if hit[0] is not None:
                    rows.append(self.basis(t, ang))
                    rs.append(0.5 - hit[3])
        A, r = np.array(rows), np.array(rs)
        self.c = np.linalg.lstsq(A, r, rcond=None)[0]
        self.slack = float(np.quantile(r - A @ self.c, 0.93))

    def dir(self, ang):
        return self.f * math.cos(D(ang)) + self.s * math.sin(D(ang))

    def basis(self, t, ang):
        h = [1.0]
        for k in range(1, self.order + 1):
            h += [math.cos(D(k * ang)), math.sin(D(k * ang))]
        return [t ** i * x for i in range(self.deg + 1) for x in h]

    def r(self, t, ang):
        return float(np.dot(self.basis(t, ang), self.c)) + self.slack

    def at(self, t, ang, off=0.0):
        return self.p0 + self.a * self.L * t + self.dir(ang) * (self.r(t, ang) + off)

    def frame(self, t, ang):
        """Rotation whose z points out of the surface and whose y runs back along the axis (up, for a torso or leg)."""
        z, y = self.dir(ang), -self.a
        if y.z < 0:
            y = -y
        return Matrix((y.cross(z), y, z)).transposed()

    def plate(self, mat, bone, t, a, off=0.004, thick=0.012, bulge=0.0, nu=10, nv=6, bevel=0.004, crease=None):
        """t = (from, to) along the limb, each a number or f(u); a = (from, to) degrees, each a number or f(v);
        bulge = extra height, number or f(u, v), u and v in 0..1. crease = u values that get their own column."""
        us = sorted(set(np.round(np.linspace(0, 1, nu + 1), 4)) | set(crease or []))
        vs = np.linspace(0, 1, nv + 1)
        verts, faces = [], []
        for v in vs:
            for u in us:
                ang = lerp(call(a[0], v), call(a[1], v), u)
                tt = lerp(call(t[0], u), call(t[1], u), v)
                verts.append(self.at(tt, ang, off + call(bulge, u, v) if callable(bulge) else off + bulge))
        n = len(us)
        for j in range(len(vs) - 1):
            for i in range(n - 1):
                q = (j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i)
                faces.append(q)
        # Outward faces: compare with the direction away from the axis.
        p = [verts[k] for k in faces[len(faces) // 2]]
        nrm = (p[1] - p[0]).cross(p[2] - p[0])
        mid = (p[0] + p[2]) / 2
        out = mid - (self.p0 + self.a * (mid - self.p0).dot(self.a))
        if nrm.dot(out) < 0:
            faces = [f[::-1] for f in faces]
        return finish(verts, faces, mat, bone, thick, bevel)


def surface(fn, us, vs, mat, bone, thick=0.01, bevel=0.004, skip=None, wrap=False, out=None, angle=30):
    """A grid of fn(u, v) -> point, minus the cells skip(i, j); `out` = a point inside, to face away from."""
    verts = [fn(u, v) for v in vs for u in us]
    n, faces = len(us), []
    for j in range(len(vs) - 1):
        for i in range(n if wrap else n - 1):
            if skip and skip(i, j):
                continue
            k = (i + 1) % n
            faces.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
    s = 0.0
    c = Vector(out)
    for f in faces:
        p = [Vector(verts[k]) for k in f]
        s += (p[2] - p[0]).cross(p[3] - p[1]).dot(sum(p, Vector()) / 4 - c)
    if s < 0:
        faces = [f[::-1] for f in faces]
    return finish(verts, faces, mat, bone, thick, bevel, angle=angle)


def box(mat, bone, size, at, rot=None, taper=(1, 1), shift=(0, 0), bevel=0.006, seg=1):
    """size = full (x, y, z); taper scales the +z end; shift moves it."""
    x, y, z = (s / 2 for s in size)
    R = rot if rot is not None else Matrix.Identity(3)
    v = []
    for sz, tx, ty, ox, oy in ((-z, 1, 1, 0, 0), (z, taper[0], taper[1], shift[0], shift[1])):
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            v.append(Vector(at) + R @ Vector((sx * x * tx + ox, sy * y * ty + oy, sz)))
    f = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return finish(v, f, mat, bone, 0, min(bevel, min(size) * 0.3), seg, closed=True)


def tube(mat, bone, p0, p1, r0, r1=None, n=14, bevel=0.002, hollow=0.0):
    p0, p1 = Vector(p0), Vector(p1)
    r1 = r0 if r1 is None else r1
    a = (p1 - p0).normalized()
    x = a.orthogonal().normalized()
    y = a.cross(x)
    ring = lambda c, r: [c + (x * math.cos(2 * math.pi * i / n) + y * math.sin(2 * math.pi * i / n)) * r for i in range(n)]
    v = ring(p0, r0) + ring(p1, r1)
    f = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n - 1, -1, -1))]
    long = (p1 - p0).length
    if long > 0.07 and r0 > 0.015:            # a ring near each end, as above
        v, f = v + ring(p0.lerp(p1, 0.014 / long), lerp(r0, r1, 0.014 / long)) + ring(p1.lerp(p0, 0.014 / long), lerp(r1, r0, 0.014 / long)), f[n:]
        rows = [0, 2 * n, 3 * n, n]
        f += [(a + i, a + (i + 1) % n, b + (i + 1) % n, b + i) for a, b in zip(rows, rows[1:]) for i in range(n)]
    if hollow:
        m = len(v)
        v += ring(p1, r1 * hollow) + ring(p1 - a * min(0.04, (p1 - p0).length * 0.5), r1 * hollow * 0.95)
        f += [(n + i, n + (i + 1) % n, m + (i + 1) % n, m + i) for i in range(n)]
        f += [(m + i, m + (i + 1) % n, m + n + (i + 1) % n, m + n + i) for i in range(n)] + [tuple(range(m + n, m + 2 * n))]
    else:
        f += [tuple(range(n, 2 * n))]
    return finish(v, f, mat, bone, 0, bevel, 1, closed=True)


def hose(mat, bone, pts, r, n=8, steps=14):
    """A smooth tube through points."""
    P = [Vector(p) for p in pts]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    path = []
    for i in range(1, len(P) - 2):
        for k in range(steps // (len(P) - 3) + 1):
            t = k / (steps // (len(P) - 3) + 1)
            a, b, c, d = P[i - 1 : i + 3]
            path.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    path.append(P[-2])
    v, f = [], []
    x = (path[1] - path[0]).orthogonal().normalized()
    for i, p in enumerate(path):
        a = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        x = (x - a * x.dot(a)).normalized()
        y = a.cross(x)
        v += [p + (x * math.cos(2 * math.pi * k / n) + y * math.sin(2 * math.pi * k / n)) * r for k in range(n)]
    for i in range(len(path) - 1):
        f += [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for k in range(n)]
    return finish(v, f, mat, bone, 0, 0, closed=True)


def profile(mat, bone, pts, half, bevel=0.003, seg=1, x=0.0, top=None):
    """Extrude a side outline (forward, up) across x. `top` narrows it: half-width at the highest points."""
    n = len(pts)
    zs = [p[1] for p in pts]
    z0, z1 = min(zs), max(zs)
    w = lambda z: half if top is None else lerp(half, top, (z - z0) / (z1 - z0 or 1))
    v = [Vector((x + s * w(z), -y, z)) for s in (-1, 1) for y, z in pts]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)]
    return finish(v, f, mat, bone, 0, bevel, seg, closed=True)


def mirrored(parts):
    """The same pieces on the other side, on the other side's bone."""
    out = []
    for p in parts:
        me = p.ob.data.copy()
        me.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
        me.flip_normals()
        ob = bpy.data.objects.new("part", me)
        bpy.context.scene.collection.objects.link(ob)
        b = p.bone
        out.append(Part(ob, p.mat, b[:-2] + "_r" if b.endswith("_l") else b))
    return out


def bone_bvh(V, F, groups, names, least=0.5):
    """The part of the body moved by some bones. groups = per vertex {bone: weight}."""
    ok = [sum(g.get(n, 0) for n in names) >= least for g in groups]
    return BVHTree.FromPolygons([tuple(v) for v in V], [f for f in F if sum(ok[i] for i in f) * 2 >= len(f)])
