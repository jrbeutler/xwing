# Wayfarer Light Freighter, in the Lancer's style. Original model: hull sculpted here in Blender, guns, engines and fittings
# from Sculta (fighter_kit.sculta, and the Lancer's kit). ~30 m, modelled 20.6 units long.
#
# A working ship: a blunt-prowed body with a bridge tower on its back, freight containers racked in the open waist on both
# sides, two engine sponsons blended into the stern and a booster between them. The main turret stands on the foredeck and
# swivels with the turret arc; missiles in the prow's cheeks, an antenna mast for jamming.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/wayfarer/kit.glb < apps/web/src/assets/kestrel/fighter_kit.sculta
#   sculta eval --strict --scene --out /tmp/wayfarer/k2.glb < apps/web/src/assets/lancer/lancer_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/wayfarer/wayfarer_hull.py -- /tmp/wayfarer/kit.glb /tmp/wayfarer/k2.glb /tmp/wayfarer/wayfarer.glb
#   node apps/web/scripts/gen-hull-textures.mjs wayfarer /tmp/wayfarer/wayfarer.glb apps/web/src/assets/wayfarer
#   node apps/web/scripts/bake-glb.mjs /tmp/wayfarer/wayfarer.glb apps/web/src/assets/wayfarer/wayfarer.bin --length 66 --cell 0.01
#   node apps/web/scripts/pack-models.mjs wayfarer
import os, sys, math
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "scripts"))
from ship_sculpt import *

KIT, KIT2, OUT = sys.argv[sys.argv.index("--") + 1:][:3]
rad = math.radians
panel[0] = 2.0

body = Keeled([
    ( 10.6, (0, 0.16), (.34, .12), (.62,-.02), (.72,-.22), (.40,-.42), (0,-.46)),
    (  9.6, (0, 0.52), (.62, .44), (1.10, .18), (1.30,-.18), (.84,-.68), (0,-.76)),
    (  7.4, (0, 0.92), (.90, .80), (1.56, .40), (1.80,-.12), (1.20,-.92), (0,-1.06)),
    (  4.6, (0, 1.20), (1.06, 1.04), (1.76, .56), (2.02,-.06), (1.40,-1.06), (0,-1.24)),
    (  1.0, (0, 1.36), (1.10, 1.18), (1.72, .62), (1.92, .00), (1.42,-1.10), (0,-1.32)),
    ( -3.0, (0, 1.42), (1.24, 1.22), (1.96, .68), (2.22, .04), (1.64,-1.04), (0,-1.26)),
    ( -6.6, (0, 1.30), (1.30, 1.12), (2.16, .66), (2.46, .08), (1.80,-.86), (0,-1.04)),
    ( -8.8, (0, 1.02), (1.14, .88), (1.86, .54), (2.10, .08), (1.52,-.64), (0,-.78))])
tower = Keeled([
    (  3.4, (0, 1.24), (.26, 1.22), (.46, 1.16), (.58, .96)),
    (  2.5, (0, 1.90), (.58, 1.82), (.92, 1.54), (1.08, 1.00)),
    (  1.2, (0, 2.44), (.66, 2.33), (1.04, 1.86), (1.22, 1.04)),
    ( -0.6, (0, 2.50), (.64, 2.39), (1.02, 1.92), (1.22, 1.06)),
    ( -3.4, (0, 2.12), (.48, 2.04), (.84, 1.70), (1.08, 1.06)),
    ( -7.2, (0, 1.32), (.20, 1.29), (.40, 1.20), (.56, 1.00))], soft=0.82)
nac = Pod([
    ( -1.6, 3.10, .00, .52, .50, .95, .00),
    ( -2.4, 3.30, .00, .84, .80, .84, .06),
    ( -4.8, 3.46, .00, 1.02, .98, .80, .08),
    ( -7.2, 3.44, .00, .96, .94, .86, .04),
    ( -8.6, 3.40, .00, .80, .80, 1.00, .00)])

for s in (1, -1):
    shell(body, 'darksteel', 20, 2, s); shell(tower, 'darksteel', 14, 2, s, caps=False); shell(nac, 'darksteel', 11, 2, s, caps=False)

P = dict(lifts=(.036, .046, .058), gap=.024, bev=.024)
hold = lambda u, v: 1.9 < v < 3.1 and -1.4 < u < 5.4
clad(body, [
    (.06, .98, 10.3, -8.7, 1.4, 2.3, -.30), (1.03, 1.97, 10.2, -8.7, 1.3, 2.1, .32), (2.03, 2.97, 10.1, -8.7, 1.3, 2.1, -.30),
    (3.03, 3.97, 10.0, -8.7, 1.6, 2.6, .32), (4.03, 4.95, 9.9, -8.7, 1.8, 2.8, .25)], 471,
    lambda u, v: BARE if v > 3 else TEAM if u > 7.6 or u < -6.6 else SILVER, hold, **P)
clad(tower, [(.06, .98, .95, -6.9, 1.2, 2.0, -.2), (1.03, 1.97, 1.0, -6.9, 1.1, 1.9, .2), (2.03, 2.75, 2.9, -6.9, 1.3, 2.0, .15)], 473, lambda u, v: TEAM if v < 1 else SILVER, **P)
clad(nac, [
    (.04, 1.3, -1.8, -8.5, 1.3, 2.1, -.25), (1.36, 2.6, -1.8, -8.5, 1.3, 2.1, .25), (2.66, 4.2, -1.8, -8.5, 1.5, 2.3, -.25),
    (4.26, 5.4, -1.8, -8.5, 1.5, 2.3, .25), (6.7, 7.96, -1.8, -8.5, 1.3, 2.1, .2)], 479,
    lambda u, v: BARE if 2.66 < v < 5.5 else TEAM if u > -3.6 or u < -7 else SILVER, **P)

for s in (1, -1):
    sheet('glass', lambda u, v: tower.at(u, v, s, .035), np.linspace(1.16, 2.66, 6), np.linspace(0, 2.02, 9), s)
    for u in (1.10, 2.72): run('hull_trim', tower, [(u, 0), (u, .5), (u, 1), (u, 1.5), (u, 2.06)], s, .055, .035)
    for v in (.36, 1.0, 1.5, 2.04): run('hull_trim', tower, [(1.1, v), (1.9, v), (2.7, v)], s, .032, .045)
    # the open waist: ribs, lines, and four freight containers racked on each side
    for u in (-1.3, .33, 1.96, 3.6, 5.3): run('darksteel', body, [(u, 1.7), (u, 2.2), (u, 2.7), (u, 3.2)], s, .09, .16)
    for v, m, r in ((1.96, 'copper', .05), (3.04, 'steel', .05)): run(m, body, [(5.3, v), (3.4, v), (1.0, v), (-1.3, v)], s, r, .08)
    for i, m in enumerate(('hull_trim', 'steel', 'hull_trim', 'copper')):
        M = frame(body, -.48 + 1.63*i, 2.46, s, .06)
        block(m, M, 1.38, .92, .50, .96)
        for d in (-.45, 0, .45): block('gunmetal', M @ Matrix.Translation((d, 0, .02)), .07, .96, .51, .97)
    # troop hatch framed in yellow, abaft the prow
    for a, b in (((5.9, 2.15), (6.9, 2.15)), ((5.9, 2.95), (6.9, 2.95)), ((5.9, 2.15), (5.9, 2.95)), ((6.9, 2.15), (6.9, 2.95))): run('hazard', body, [a, b], s, .035, .075)
    for i in range(9): block('copper', frame(tower, -3.6 - .26*i, .62, s, .07), .10, .52, .09, .9)
    for i in range(6): block('darksteel', frame(nac, -5.2 - .26*i, .7, s, .07), .10, .56, .09, .9)
    # pylons to the sponsons, downswept stabilizers, a pair of tail blades
    for x in (-3.6, -6.2): blade([((x+1.0, 1.9, .06), 2.0, .36, (0, 1)), ((x+.9, 2.5, .04), 1.7, .28, (0, 1)), ((x+.8, 3.0, .0), 1.9, .32, (0, 1))], s, [(0, 2, BARE)], n=6)
    blade([((-4.6, 4.10,-.30), 3.2, .32, (.5, .86)), ((-5.9, 4.92,-.86), 2.2, .20, (.5, .86)), ((-7.7, 5.70,-1.36), 1.0, .07, (.5, .86))], s, [(0, .9, SILVER), (.9, 2, TEAM)], n=7)
    blade([((-5.6, 1.30, 1.00), 2.6, .26, (.92, -.38)), ((-6.8, 1.62, 1.86), 1.8, .17, (.92, -.38)), ((-8.4, 1.98, 2.58), .8, .05, (.92, -.38))], s, [(0, .9, SILVER), (.9, 2, TEAM)], n=7)
machinery(body, -1.2, 5.2, 1.95, 3.05, 22, 491)
windows(tower, -5.6, .4, 1.6, .075, step=.28, w=.15, h=.065); windows(body, -6.0, -1.8, 2.3, .075, step=.28, w=.15, h=.065)

load_kit(KIT); load_kit(KIT2)
put('turret', frame(body, 6.1, 0, 1, .06), 1.25, turret=True)
put('eng', fixed(-8.55, 0, .20), 1.30)
for s in (1, -1):
    put('eng', fixed(-8.45, 3.40*s, 0), 1.36); put('intake', fixed(-1.62, 3.10*s, 0), .86)
    for i in range(3): put('pod', frame(body, 8.0 + .52*i, 2.35, s, .08), 1.7)
    put('dock', frame(body, 6.4, 2.55, s, .06), 1.15)
    put('pd', frame(tower, -2.4, 1.0, s, .07, math.pi), 1.5); put('pd', frame(body, 3.0, 4.2, s, .06), 1.5)
    put('rcs', frame(body, 9.0, 1.4, s, .06), .9); put('rcs', frame(nac, -7.8, 2.0, s, .07), 1.0)
put('mast', frame(tower, -.6, .4, 1, .05), 1.5); put('dish', frame(tower, -.9, .5, -1, .05), 1.7)
for s, m in ((1, 'nav_red'), (-1, 'nav_green')): bulb(m, (-8.72, 5.70*s, -1.37), .07); bulb(m, (-9.2, 1.98*s, 2.59), .06)
bulb('light_white', body.at(9.8, 0, 1, .07), .07); bulb('beacon', tower.at(-5.9, 0, 1, .09), .07)

save('wayfarer', OUT)
