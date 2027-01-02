"""Makes the undersuit cloth: cuts it a little too big, lets it settle over the body so that it gathers into folds wherever no armour
holds it down, puts the large folds into the soldier's own mesh and the rest into a picture (folds_m / folds_f: the normal in red and
green, and in blue how open to the light each place is)."""
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SUIT = 1                          # make_body's zone number


def mesh_tree(obs):
    V, F, k = [], [], 0
    for o in obs:
        V += [v.co.copy() for v in o.data.vertices]
        F += [[i + k for i in p.vertices] for p in o.data.polygons]
        k = len(V)
    return BVHTree.FromPolygons(V, F)


def links(me):
    e = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get("vertices", e)
    return e.reshape(-1, 2)


def spread(x, e, times, keep=0.0):
    """Average with the neighbours, some times over."""
    n = len(x)
    c = np.bincount(e.ravel(), minlength=n).astype(float)
    c[c == 0] = 1
    for _ in range(times):
        s = np.zeros_like(x, dtype=float)
        np.add.at(s, e[:, 0], x[e[:, 1]]); np.add.at(s, e[:, 1], x[e[:, 0]])
        x = keep * x + (1 - keep) * (s / (c if x.ndim == 1 else c[:, None]))
    return x


def co(me):
    a = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", a)
    return a.reshape(-1, 3).astype(float)


def normals(me):
    a = np.empty(len(me.vertices) * 3, np.float32)
    me.vertex_normals.foreach_get("vector", a)
    return a.reshape(-1, 3).astype(float)


def settle(px, zones, plates, frames=30, excess=0.24, loose=0.006, grain=(0.011, 0.0065), bend=0.2, weight=0.35, most=0.040, crisp=0.5):
    """px = the body, zones = a number for each of its faces, plates = what lies over it. Moves px's own vertices; returns the fine
    cloth as another object. `grain`: how finely it is cut; `bend`: how stiff; `weight`: how it hangs; `most`: how far it may stand off;
    `crisp`: how much of each crease is kept."""
    me = px.data
    fine = bpy.data.objects.new("fine", me.copy())
    bpy.context.scene.collection.objects.link(fine)
    bm = bmesh.new()
    bm.from_mesh(fine.data)
    zl = bm.faces.layers.int["zone"]
    for limit in grain:
        es = [x for x in bm.edges if x.calc_length() > limit and any(f[zl] == SUIT for f in x.link_faces)]
        bmesh.ops.subdivide_edges(bm, edges=es, cuts=1, use_grid_fill=True, smooth=0.4)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(fine.data)
    suit = np.array([all(f[zl] == SUIT for f in v.link_faces) and not v.is_boundary for v in bm.verts])
    bm.free()
    m = fine.data
    e, p0, nor = links(m), co(m), normals(m)
    # How far it may stand out before it meets what lies over it.
    over = mesh_tree(plates)
    room = np.full(len(p0), 0.045)
    for i in np.nonzero(suit)[0]:
        o, n = Vector(p0[i]), Vector(nor[i])
        for d in (n, n + Vector((0, 0, 0.35)), n - Vector((0, 0, 0.35))):
            hit = over.ray_cast(o - n * 0.004, d.normalized(), 0.06)
            if hit[0] is not None:
                room[i] = min(room[i], max(0.0, hit[3] - 0.0065))
    room[~suit] = 0
    free = spread((room > 0.006).astype(float), e, 3)
    free[~suit] = 0
    pin = np.clip(1 - free * 1.6, 0, 1)
    # Sweep it out a touch, so it starts clear of the body.
    m.vertices.foreach_set("co", (p0 + nor * (loose * np.clip(free, 0, 1))[:, None]).astype(np.float32).ravel())
    g = fine.vertex_groups.new(name="pin")
    for i, w in enumerate(pin):
        if w > 0.01:
            g.add([i], float(w), "REPLACE")
    wall = bpy.data.objects.new("wall", me.copy())
    bpy.context.scene.collection.objects.link(wall)
    wall.modifiers.new("c", "COLLISION")
    wall.collision.thickness_outer, wall.collision.cloth_friction = 0.002, 12
    c = fine.modifiers.new("cloth", "CLOTH")
    s = c.settings
    s.quality, s.mass, s.air_damping = 6, 0.25, 2.0
    s.tension_stiffness = s.compression_stiffness = 25
    s.shear_stiffness, s.bending_stiffness, s.bending_damping = 8, bend, 0.6
    s.vertex_group_mass, s.pin_stiffness = "pin", 2.0
    s.shrink_min = s.shrink_max = -excess
    s.effector_weights.gravity = weight
    c.collision_settings.distance_min, c.collision_settings.collision_quality = 0.002, 3
    c.point_cache.frame_start, c.point_cache.frame_end = 1, frames
    sc = bpy.context.scene
    for f in range(1, frames + 1):
        sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = fine.evaluated_get(dg)
    p = co(ev.data)
    fine.modifiers.clear()
    bpy.data.objects.remove(wall, do_unlink=True)
    sc.frame_set(1)
    # Keep it between the body and the armour, and let it down gently where it is held.
    d = p - p0
    out = (d * nor).sum(1)
    lim = np.minimum(room, most)
    want = np.clip(out, -0.002, lim)
    side = d - nor * out[:, None]
    size = np.linalg.norm(side, axis=1)
    side *= np.minimum(1, 0.014 / np.maximum(size, 1e-6))[:, None]
    hold = np.clip(free * 1.5, 0, 1)
    p = p0 + (nor * want[:, None] + side) * hold[:, None]
    p = p * crisp + spread(p, e, 1) * (1 - crisp)
    p[~suit] = p0[~suit]
    m.vertices.foreach_set("co", p.astype(np.float32).ravel()); m.update()
    # The soldier's own, coarser mesh takes the folds it can show.
    n = len(me.vertices)
    soft = spread(p, e, 4, 0.3)
    soft[~suit] = p0[~suit]
    me.vertices.foreach_set("co", soft[:n].astype(np.float32).ravel()); me.update()
    print("CLOTH", len(p), "points, out by mm", np.round(np.percentile(want[free > 0.5] * 1000, [5, 50, 95]), 1), "free", round(float((free > 0.5).mean()), 2), flush=True)
    return fine


def bake(px, fine, path, size=1024):
    """The fine cloth's shape as a picture over px's own layout."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device, sc.cycles.samples = "CPU", 32
    low = bpy.data.objects.new("low", px.data.copy())
    sc.collection.objects.link(low)
    low.data.materials.clear()
    mat = bpy.data.materials.new("bake"); mat.use_nodes = True
    low.data.materials.append(mat); fine.data.materials.clear(); fine.data.materials.append(mat.copy())
    for o in (low, fine):
        o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons)); o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons))
    node = mat.node_tree.nodes.new("ShaderNodeTexImage"); mat.node_tree.nodes.active = node
    hidden = [o for o in bpy.data.objects if o not in (low, fine) and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    got = {}
    for kind, n in (("NORMAL", size), ("AO", size // 2)):
        im = bpy.data.images.new(kind, n, n, float_buffer=True); im.colorspace_settings.name = "Non-Color"
        node.image = im
        bpy.ops.object.select_all(action="DESELECT")
        fine.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low
        if kind == "AO":
            sc.world = sc.world or bpy.data.worlds.new("w"); sc.world.light_settings.distance = 0.05
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.02, max_ray_distance=0.045, margin=12, normal_space="TANGENT")
        a = np.empty(n * n * 4, np.float32); im.pixels.foreach_get(a)
        got[kind] = a.reshape(n, n, 4)
    ao = np.repeat(np.repeat(got["AO"][..., 0], 2, 0), 2, 1)
    out = got["NORMAL"].copy()
    out[..., 2], out[..., 3] = ao, 1
    im = bpy.data.images.new("out", size, size); im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(out.ravel())
    im.filepath_raw, im.file_format = path, "WEBP"
    im.save(quality=90)
    for o in hidden:
        o.hide_render = False
    bpy.data.objects.remove(low, do_unlink=True)
