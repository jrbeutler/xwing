# Kestrel Fighter: the Coalition's line fighter, in the Lancer's style. Original model: hull sculpted here in Blender, guns,
# engines and fittings built in Sculta (fighter_kit.sculta, and the Lancer's kit). ~12 m long, modelled 12 units long.
#
# A falcon's head on broad shoulders: a drooped nose and a long framed canopy; two engine nacelles out on the wings, each
# with a lit intake at the front; clipped, down-turned wings carrying a long cannon at each tip; torpedoes in cradles under
# the roots; a canted fin on each nacelle. A dark pressure hull clad in separate silver and team-coloured plates.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/kestrel/kit.glb < apps/web/src/assets/kestrel/fighter_kit.sculta
#   sculta eval --strict --scene --out /tmp/kestrel/lancer.glb < apps/web/src/assets/lancer/lancer_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/kestrel/kestrel_hull.py -- /tmp/kestrel/kit.glb /tmp/kestrel/lancer.glb /tmp/kestrel/kestrel.glb
#   node apps/web/scripts/gen-hull-textures.mjs kestrel /tmp/kestrel/kestrel.glb apps/web/src/assets/kestrel
#   node apps/web/scripts/bake-glb.mjs /tmp/kestrel/kestrel.glb apps/web/src/assets/kestrel/kestrel.bin --length 38 --cell 0.01
#   node apps/web/scripts/pack-models.mjs kestrel
import os, sys, math
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'scripts'))
from ship_sculpt import *

KIT, LANCER, OUT = sys.argv[sys.argv.index('--') + 1:][:3]
rad = math.radians
panel[0] = 2.2

# ───────────────────────── the ship's lines (half sections, crest to keel)
body = Keeled([
    (  6.5, (0,-0.16), (.05,-.17), (.09,-.22), (.05,-.28), (0,-.30)),
    (  5.7, (0, 0.14), (.26, .07), (.44,-.16), (.26,-.40), (0,-.46)),
    (  4.2, (0, 0.50), (.52, .36), (.84,-.08), (.52,-.54), (0,-.64)),
    (  2.4, (0, 0.78), (.70, .60), (1.12, .00), (.72,-.66), (0,-.80)),
    (  0.2, (0, 0.92), (.84, .72), (1.36, .04), (.88,-.68), (0,-.84)),
    ( -2.0, (0, 0.90), (.82, .70), (1.30, .06), (.84,-.58), (0,-.72)),
    ( -3.8, (0, 0.72), (.62, .56), (.96, .08), (.62,-.42), (0,-.52)),
    ( -5.0, (0, 0.46), (.34, .36), (.50, .08), (.34,-.24), (0,-.30))])
cab = Keeled([
    (  4.1, (0, 0.50), (.12, .49), (.22, .45), (.30, .30)),
    (  3.3, (0, 0.98), (.30, .90), (.50, .66), (.60, .30)),
    (  2.2, (0, 1.34), (.40, 1.23), (.66, .86), (.76, .40)),
    (  1.0, (0, 1.42), (.42, 1.31), (.70, .94), (.82, .50)),
    ( -0.6, (0, 1.30), (.36, 1.21), (.62, .92), (.78, .55)),
    ( -2.6, (0, 1.06), (.22, 1.02), (.42, .86), (.58, .60)),
    ( -4.4, (0, 0.66), (.08, .65), (.18, .60), (.28, .44))], soft=0.85)
#            x     cy    cz    w     h    e    lean
nac = Pod([
    (  1.7, 2.90, .02, .62, .62, 1.00, .00),
    (  1.0, 2.90, .03, .76, .74, .92, .00),
    ( -0.8, 2.92, .04, .84, .82, .84, .04),
    ( -2.6, 2.92, .04, .80, .78, .88, .04),
    ( -4.0, 2.90, .04, .64, .64, 1.00, .00)])
#         y     z     LE    chord thick
W = [( .70, .02,  2.10, 5.6, .34), (2.0, .00, 1.10, 4.7, .28), (3.6,-.12, -.10, 3.5, .20), (5.3,-.42, -1.50, 2.0, .12)]
top, under = Wing(W, 4.0), Wing(W, 4.0, under=True)

# ───────────────────────── pressure hull
for s in (1, -1):
    shell(body, 'darksteel', 18, 2, s); shell(cab, 'darksteel', 14, 2, s, caps=False); shell(nac, 'darksteel', 10, 2, s, caps=False)
    for w in (top, under): shell(w, 'gunmetal', 8, 3, s, caps=False)
    ring = [top.at(u, 3, s) for u in np.linspace(0, 4, 8)] + [under.at(u, 0, s) for u in np.linspace(4, 0, 8)]
    emit('gunmetal', ring, [tuple(range(16)) if s < 0 else tuple(range(16))[::-1]])

# ───────────────────────── armour: a few big plates, so they still read when the fighter is a thumbnail
P = dict(lifts=(.034, .042, .05), gap=.022, bev=.022)
clad(body, [
    (0.06, 0.98, 6.2, -4.7, 1.3, 2.1, -.25),
    (1.03, 1.97, 6.1, -4.8, 1.2, 1.9,  .30),
    (2.03, 2.97, 6.0, -4.8, 1.3, 2.1, -.30),
    (3.03, 3.95, 5.9, -4.7, 1.5, 2.4,  .25)], 71,
    lambda u, v: BARE if v > 3 else TEAM if u > 4.3 or (v < 2 and u < -2.6) else SILVER, lambda u, v: 2 < v < 3 and -1.2 < u < 1.6, **P)
clad(cab, [(0.06, 0.98, .55, -4.2, 1.1, 1.8, -.2), (1.03, 1.97, .60, -4.2, 1.0, 1.7, .2), (2.03, 2.8, 3.6, -4.1, 1.2, 1.9, .15)], 73,
     lambda u, v: TEAM if v < 1 else SILVER, **P)
clad(nac, [
    (0.04, 1.30, 1.55, -3.9, 1.1, 1.9, -.2), (1.36, 2.64, 1.55, -3.9, 1.2, 2.0, .2), (2.70, 4.20, 1.55, -3.9, 1.3, 2.1, -.2),
    (4.26, 5.60, 1.55, -3.9, 1.3, 2.1, .2), (6.60, 7.96, 1.55, -3.9, 1.1, 1.9, .2)], 79,
    lambda u, v: BARE if 2.7 < v < 5.6 else TEAM if u > -.2 or u < -2.9 else SILVER, **P)
wing_paint = lambda u, v: TEAM if v > 2 else SILVER
clad(top, [(.32, .98, 3.94, .10, 1.1, 1.8, .0), (1.72, 2.0, 3.94, .10, 1.2, 1.9, .0), (2.04, 2.96, 3.92, .12, 1.4, 2.0, .15)], 83, wing_paint, **P)
clad(under, [(.04, .96, 3.92, .12, 1.4, 2.0, .15), (1.0, 1.28, 3.94, .10, 1.2, 1.9, .0), (2.02, 2.68, 3.94, .10, 1.2, 1.9, .0)], 89, lambda u, v: TEAM if v < 1 else BARE, **P)

# ───────────────────────── canopy: framed glass over the front of the cab
for s in (1, -1):
    sheet('glass', lambda u, v: cab.at(u, v, s, .03), np.linspace(.70, 3.75, 9), np.linspace(0, 1.98, 8), s)
    for u in (.66, 1.75, 2.75): run('hull_trim', cab, [(u, 0), (u, .5), (u, 1), (u, 1.5), (u, 2.02)], s, .05, .035)
    run('hull_trim', cab, [(.66, 2.0), (2.2, 2.0), (3.8, 2.0)], s, .05, .035); run('hull_trim', cab, [(.66, 1.0), (2.2, 1.0), (3.75, 1.0)], s, .028, .04)

# ───────────────────────── machinery: the open flanks between body and wing, louvres, struts and lines
machinery(body, -1.1, 1.5, 2.1, 2.9, 14, 91)
for s in (1, -1):
    for v, m, r in ((2.2, 'copper', .045), (2.8, 'steel', .04)): run(m, body, [(1.6, v), (.2, v+.05), (-1.2, v)], s, r, .05)
    run('conduit', body, [(1.5, 2.5), (-1.1, 2.5)], s, .03, .06)
    for i in range(6): block('copper', frame(cab, -1.5 - .24*i, 1.0, s, .07), .09, .42, .08, .9)
    for i in range(6): block('darksteel', frame(nac, -1.0 - .22*i, .55, s, .06), .08, .50, .09, .9)
    # the shoulder between body and nacelle is bare spars and fuel lines
    for u in (.9, 1.9, 2.9): run('darksteel', top, [(u, .98), (u, 1.35), (u, 1.7)], s, .06, .03)
    for u, m in ((1.3, 'copper'), (1.55, 'steel'), (2.4, 'copper')): run(m, top, [(u, .98), (u, 1.35), (u, 1.7)], s, .04, .03)

# ───────────────────────── fins: one canted out from each nacelle, a small one beneath, canards at the nose
for s in (1, -1):
    blade([((-1.5, 3.10, .66), 2.5, .22, (.94, -.34)), ((-2.6, 3.36, 1.40), 1.7, .14, (.94, -.34)), ((-3.9, 3.66, 2.10), .8, .05, (.94, -.34))], s, [(0, .8, SILVER), (.8, 2, TEAM)], n=7)
    blade([((-2.0, 3.05, -.62), 1.8, .18, (.94, .34)), ((-2.9, 3.22, -1.05), 1.2, .10, (.94, .34)), ((-3.8, 3.36, -1.42), .5, .04, (.94, .34))], s, [(0, 1, SILVER), (1, 2, TEAM)], n=6)
    blade([((4.7, .66, -.08), 1.2, .12, (0, 1)), ((4.2, 1.15, -.12), .8, .08, (0, 1)), ((3.6, 1.60, -.18), .35, .03, (0, 1))], s, [(0, 2, TEAM)], n=6)

# ───────────────────────── the Sculta kit
load_kit(KIT); load_kit(LANCER)
for s in (1, -1):
    put('cannon', fixed(-2.2, 5.40*s, -.44), 1.12)
    put('intake', fixed(1.66, 2.90*s, .02), 1.02)
    put('eng', fixed(-3.95, 2.90*s, .04), 1.10)
    put('torp', fixed(.6, 1.72*s, -.30, (math.pi, 'X')), 1.0)
    put('rcs', frame(body, 5.0, 1.6, s, .05), .7); put('rcs', frame(nac, -3.3, 2.0, s, .06), .8)
put('dish', frame(cab, -1.0, 0, 1, .06), .9)
for s, m in ((1, 'nav_red'), (-1, 'nav_green')): bulb(m, (-3.52, 5.32*s, -.42), .07); bulb(m, (-4.70, 3.67*s, 2.10), .055)
bulb('light_white', body.at(5.2, 0, 1, .07), .06); bulb('beacon', cab.at(-3.9, 0, 1, .09), .07)

save('kestrel', OUT)
