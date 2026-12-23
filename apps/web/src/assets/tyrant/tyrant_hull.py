# Tyrant Dreadnought: the Syndicate's flagship. Original model: hull sculpted here in Blender, guns, engines and launchers
# built in Sculta (tyrant_kit.sculta, with the Cutter's and the Marauder's kits). ~800 m long, modelled 52 units long, the
# Cutter's scale on the table (about 6.85 mm a unit), so the parts they share match.
#
# An armoured leviathan. A great horned head, its open jaws packed with three tiers of cannon; a broad body under two
# lapped shells, as wide as the head; a heavy stern with five engines. The bridge squats off-centre on the head. Bare
# gunmetal, lapped scales and amber light, as the Cutter and the Marauder.
# The fighter bay is the slot between the shells and the lower hull: no doors, no deck, no field. Fighters can fly straight
# through from side to side. Keep it clear: about 2.6 units high, in three openings a side about 4 wide or more between the pylons,
# for fighters about 11 mm (1.6 units) long and wide as fleet battles draw them. No model fighters in it.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   for k in cutter marauder tyrant; do sculta eval --strict --scene --out /tmp/tyrant/$k.glb < apps/web/src/assets/$k/${k}_kit.sculta; done
#   blender -b --factory-startup -P apps/web/src/assets/tyrant/tyrant_hull.py -- /tmp/tyrant/{cutter,marauder,tyrant}.glb /tmp/tyrant/ship.glb
#   node apps/web/scripts/gen-hull-textures.mjs tyrant /tmp/tyrant/ship.glb apps/web/src/assets/tyrant [--preview /tmp/tyrant/preview.glb]
#   node apps/web/scripts/bake-glb.mjs /tmp/tyrant/ship.glb apps/web/src/assets/tyrant/tyrant.bin --length 357 --cell 0.01
#   node apps/web/scripts/pack-models.mjs tyrant
import os, sys, math, random
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'scripts'))
from ship_sculpt import *

*KITS, OUT = sys.argv[sys.argv.index('--') + 1:]
rad = math.radians

# ───────────────────────── the ship's lines (half sections, crest to keel)
skull = Keeled([
    ( 25.2, (0, 1.56), (2.10, 1.48), (3.70, 1.16), (4.10, .62), (3.50, .26), (0, .24)),
    ( 24.0, (0, 2.16), (2.36, 2.04), (4.26, 1.54), (4.78, .66), (3.96, .14), (0, .10)),
    ( 20.0, (0, 2.94), (2.44, 2.72), (4.34, 1.90), (4.96, .56), (3.90,-.14), (0,-.20)),
    ( 16.0, (0, 3.48), (2.50, 3.20), (4.50, 2.14), (5.20, .50), (3.90,-.64), (0,-.86)),
    ( 12.6, (0, 3.74), (2.84, 3.42), (5.60, 2.28), (6.80, .62), (4.60,-.92), (0,-1.30)),
    ( 11.0, (0, 3.56), (2.96, 3.24), (5.96, 2.14), (7.30, .68), (4.70,-.90), (0,-1.34)),
    ( 10.0, (0, 2.94), (2.30, 2.70), (3.90, 1.86), (4.44, .66), (3.20,-.80), (0,-1.20)),
    (  8.4, (0, 2.62), (1.50, 2.42), (2.10, 1.96), (2.26, 1.50), (1.60, 1.24), (0, 1.16))], soft=.6)
jaw = Keeled([
    ( 24.6, (0,-1.78), (1.90,-1.79), (3.30,-1.90), (3.60,-2.24), (2.80,-2.70), (0,-2.84)),
    ( 23.0, (0,-1.72), (2.20,-1.73), (3.96,-1.84), (4.40,-2.32), (3.30,-3.06), (0,-3.34)),
    ( 18.0, (0,-1.52), (2.20,-1.53), (3.96,-1.70), (4.46,-2.24), (3.20,-3.16), (0,-3.56)),
    ( 13.0, (0,-1.30), (1.90,-1.32), (3.40,-1.56), (3.84,-2.06), (2.60,-2.98), (0,-3.38)),
    (  9.4, (0,-1.50), (1.20,-1.52), (1.90,-1.72), (2.10,-2.10), (1.50,-2.74), (0,-3.04)),
    (  7.4, (0,-1.86), (.70,-1.87), (1.10,-2.00), (1.24,-2.24), (.90,-2.60), (0,-2.80))], soft=.6)
# the body: two shells, the fore one lapped over the after one, above the lower hull; the bay is the slot between them
fore = Keeled([
    ( 10.8, (0, 2.60), (2.00, 2.50), (3.50, 2.10), (4.10, 1.66), (3.60, 1.36), (0, 1.30)),
    (  8.0, (0, 3.10), (2.30, 2.96), (4.50, 2.34), (5.50, 1.62), (4.90, 1.24), (0, 1.30)),
    (  4.0, (0, 3.50), (2.50, 3.32), (5.20, 2.52), (6.60, 1.50), (5.90, 1.04), (0, 1.30)),
    (  0.0, (0, 3.56), (2.50, 3.38), (5.30, 2.56), (6.90, 1.42), (6.10,  .96), (0, 1.30)),
    ( -2.6, (0, 3.40), (2.40, 3.24), (5.10, 2.46), (6.70, 1.40), (6.00,  .98), (0, 1.30))], soft=.5)
aft = Keeled([
    ( -1.0, (0, 2.90), (2.20, 2.76), (4.60, 2.08), (6.00, 1.42), (5.40, 1.10), (0, 1.32)),
    ( -5.0, (0, 3.06), (2.20, 2.90), (4.60, 2.16), (6.00, 1.36), (5.40, 1.02), (0, 1.32)),
    ( -9.6, (0, 3.10), (2.00, 2.92), (4.20, 2.14), (5.40, 1.34), (4.80, 1.02), (0, 1.32)),
    (-13.6, (0, 2.98), (1.70, 2.78), (3.40, 2.02), (4.30, 1.36), (3.70, 1.08), (0, 1.32))], soft=.5)
belly = Keeled([
    (  9.4, (0,-1.86), (1.40,-1.88), (2.10,-2.02), (2.30,-2.34), (1.50,-2.84), (0,-3.04)),
    (  5.0, (0,-1.86), (2.40,-1.88), (4.10,-1.98), (4.70,-2.40), (3.10,-3.20), (0,-3.56)),
    ( -3.0, (0,-1.86), (2.60,-1.88), (4.60,-1.98), (5.30,-2.42), (3.50,-3.34), (0,-3.76)),
    ( -9.0, (0,-1.86), (2.40,-1.88), (4.10,-1.98), (4.70,-2.40), (3.10,-3.20), (0,-3.56)),
    (-13.6, (0,-1.86), (1.60,-1.88), (2.60,-2.00), (3.00,-2.30), (2.10,-2.84), (0,-3.10))], soft=.5)
throat = Keeled([   # the bay's forward wall, behind the jaws
    ( 13.0, (0, 1.70), (1.60, 1.70), (2.90, 1.60), (3.10,-.20), (2.60,-2.10), (0,-2.20)),
    (  8.2, (0, 1.70), (1.70, 1.70), (3.10, 1.60), (3.40,-.20), (2.70,-2.10), (0,-2.20)),
    (  7.4, (0, 1.60), (1.50, 1.60), (2.60, 1.40), (2.80,-.20), (2.20,-2.00), (0,-2.10))], soft=.3)
pelvis = Keeled([
    (-11.9, (0, 2.54), (.90, 2.36), (1.36, 2.04), (1.50, 1.80), (1.06, 1.50), (0, 1.40)),
    (-13.0, (0, 2.94), (1.40, 2.70), (2.50, 1.90), (2.86, .30), (2.10,-1.90), (0,-2.50)),
    (-15.4, (0, 3.34), (1.80, 3.04), (3.70, 1.96), (4.36, .00), (3.10,-2.10), (0,-2.80)),
    (-18.6, (0, 3.20), (1.90, 2.90), (3.90, 1.86), (4.60,-.06), (3.30,-2.04), (0,-2.70)),
    (-21.4, (0, 2.74), (1.70, 2.48), (3.50, 1.60), (4.12,-.06), (2.96,-1.76), (0,-2.30)),
    (-23.4, (0, 2.24), (1.50, 2.02), (3.00, 1.32), (3.52,-.04), (2.50,-1.44), (0,-1.88))], soft=.6)
bridge = Offset([
    ( 18.2, (0, 3.00), (.20, 2.99), (.34, 2.93), (.42, 2.50)), ( 17.3, (0, 4.04), (.72, 3.98), (1.10, 3.68), (1.28, 2.50)),
    ( 16.2, (0, 4.82), (.88, 4.70), (1.36, 4.18), (1.56, 2.50)), ( 14.0, (0, 4.96), (.88, 4.84), (1.38, 4.28), (1.62, 2.60)),
    ( 11.6, (0, 4.40), (.66, 4.30), (1.14, 3.88), (1.42, 2.70)), (  9.2, (0, 2.90), (.28, 2.87), (.54, 2.74), (.74, 2.20))], soft=.6)
bridge.dy = 1.15
#             x     cy    cz    w     h    e    lean   (engine pods outboard of the pelvis)
thigh = Pod([
    (-12.6, 5.50,-.30, .06, .08, 1.00, .00), (-13.8, 5.70,-.30, .60, .62, .90, .05), (-16.4, 5.86,-.30, .98, 1.04, .76, .10),
    (-19.4, 5.82,-.30, .96, 1.02, .80, .06), (-21.4, 5.74,-.30, .72, .74, 1.00, .00)])

# ───────────────────────── pressure hull
for s in (1, -1):
    shell(skull, 'gunmetal', 24, 2, s); shell(jaw, 'gunmetal', 18, 2, s); shell(throat, 'darksteel', 7, 1, s)
    shell(fore, 'gunmetal', 13, 2, s); shell(aft, 'gunmetal', 13, 2, s); shell(belly, 'gunmetal', 15, 2, s)
    shell(pelvis, 'gunmetal', 19, 2, s); shell(bridge, 'gunmetal', 13, 2, s); shell(thigh, 'gunmetal', 13, 1, s)

# ───────────────────────── armour: thick lapped scales
thick = dict(lifts=(.07, .09, .11), scale=.08, bev=.04)
def skull_paint(u, v):
    if u > 23.2: return SILVER                       # the snout
    if 10.8 < u < 13.4: return TEAM                  # the frill
    if 19.4 < u < 21.6 and v < 3: return TEAM        # a stripe across the muzzle
    return BARE
clad(skull, [
    (0.04, 0.985, 25.1, 8.8, 1.5, 2.5, -.40), (1.015, 1.98, 25.1, 8.8, 1.4, 2.3, .36), (2.02, 2.98, 25.05, 9.4, 1.4, 2.2, -.30),
    (3.02, 3.96, 25.0, 9.8, 1.5, 2.4, .30)], 151, skull_paint, **thick)
clad(jaw, [
    (2.02, 2.98, 24.5, 7.8, 1.4, 2.3, .34), (3.02, 3.98, 24.4, 7.8, 1.5, 2.5, -.34), (4.02, 4.95, 24.3, 7.8, 1.8, 2.8, .30)], 152,
    lambda u, v: SILVER if u > 22.6 else TEAM if 12.4 < u < 14.6 and v < 4 else BARE, **thick)
def fore_paint(u, v):
    if u < -.6: return SILVER if v > 2 else TEAM     # the after lip
    return TEAM if v > 2 and 1.6 < u < 6.4 else BARE # the shoulders
clad(fore, [
    (0.04, 0.985, 10.0, -2.5, 1.5, 2.5, -.40), (1.015, 1.98, 9.8, -2.5, 1.4, 2.3, .36), (2.02, 2.98, 9.6, -2.5, 1.5, 2.4, -.30),
    (3.03, 3.95, 9.4, -2.5, 1.5, 2.4, .20)], 153, fore_paint, **thick)
clad(aft, [
    (0.04, 0.985, -2.7, -13.4, 1.4, 2.3, -.40), (1.015, 1.98, -2.7, -13.4, 1.3, 2.2, .36), (2.02, 2.98, -2.7, -13.4, 1.4, 2.3, -.30),
    (3.03, 3.95, -2.7, -13.4, 1.5, 2.4, .20)], 159, lambda u, v: TEAM if v > 2 and -10.6 < u < -7.4 else BARE, **thick)
clad(belly, [
    (2.03, 2.97, 9.0, -13.2, 1.5, 2.5, .3), (3.02, 3.97, 9.0, -13.2, 1.5, 2.5, -.3), (4.03, 4.95, 9.0, -13.2, 1.8, 2.8, .3)], 154,
    lambda u, v: TEAM if v < 3 and (3.0 < u < 6.0 or -9.6 < u < -6.6) else BARE, **thick)
clad(pelvis, [
    (0.04, 0.985, -12.6, -23.2, 1.4, 2.3, -.40), (1.015, 1.98, -12.8, -23.2, 1.3, 2.1, .36), (2.02, 2.98, -13.0, -23.2, 1.3, 2.1, -.30),
    (3.02, 3.98, -13.0, -23.2, 1.4, 2.3, .30), (4.02, 4.95, -13.0, -23.2, 1.7, 2.7, -.30)], 155, lambda u, v: TEAM if -20.6 < u < -18.0 and v < 3 else BARE, **thick)
clad(bridge, [(0.04, 0.98, 15.55, 9.6, 1.0, 1.6, -.2), (1.02, 1.98, 15.7, 9.6, .9, 1.5, .2), (2.02, 2.85, 17.9, 9.6, 1.0, 1.7, .14)], 156, lambda u, v: BARE, lifts=(.05, .065), scale=.04)
clad(bridge, [(0.04, 0.98, 18.0, 16.75, .9, 1.2, 0), (1.02, 1.98, 17.95, 16.8, .9, 1.2, 0)], 157, lambda u, v: BARE, lifts=(.05,), scale=0)
clad(thigh, [(0.03, 1.30, -13.1, -21.1, 1.2, 1.9, -.3), (1.35, 2.60, -13.1, -21.1, 1.1, 1.8, .3), (2.65, 4.20, -13.1, -21.1, 1.3, 2.1, -.3), (6.5, 7.97, -13.1, -21.1, 1.2, 1.9, .3)], 158,
     lambda u, v: TEAM if u > -15.4 else BARE, **thick)

# ───────────────────────── the pylons: two a side, raked, holding the shells off the lower hull
X0 = lambda x, y, z, d: Matrix.Translation((x, y, z)) @ Matrix.Rotation(rad(90*d), 4, 'Y')
PYLONS = (2.4, -5.0)   # leading edge at the shell
for s in (1, -1):
    for x in PYLONS:
        sk = fore if x > 0 else aft; y = sk.pos(x-1, 3)[1] - 1.5
        blade([((x+.5, y, 1.75), 3.3, 1.5, (1, 0)), ((x-.4, y-.15, .1), 2.3, 1.15, (1, 0)), ((x-1.0, y-.9, -2.3), 3.1, 1.5, (1, 0))], s, [(0, 2, BARE)], n=6)
        pipe('copper', [(x-2.6, (y-.1)*s, 1.4), (x-2.9, (y-.2)*s, .1), (x-3.6, (y-.8)*s, -2.0)], .08, 6)
        for d in (0, .22): pipe('beacon', [(x-.9-d, (y+.74-.0*d)*s, 1.0), (x-1.3-d, (y+.46)*s, .1), (x-1.9-d, (y+.10)*s, -1.2)], .035, 5)

# ───────────────────────── the bay: furnace light overhead, launch rails across the deck, machinery in the roof
for s in (1, -1):
    for sk, a, b in ((fore, 7.2, -2.3), (aft, -2.8, -12.4)):
        run('beacon', sk, [(a, 4.12), (b, 4.12)], s, .06, .04); run('copper', sk, [(a, 4.75), (b, 4.75)], s, .07, .05)
    run('beacon', belly, [(6.6, 1.93), (-12.2, 1.93)], s, .045, .05)
    for x in (4.9, -1.6, -8.9):                                                # a launch lane through each opening
        for d in (-.85, .85): run('steel', belly, [(x+d, v) for v in np.linspace(0, 1.8, 6)], s, .055, .05)
        for v in np.linspace(.1, 1.75, 9): lamp('beacon', frame(belly, x, v, s, .03), .50, .13)
    block('darksteel', X0(7.36, 1.3*s, -.2, -1), 1.9, 1.5, .10, .9); lamp('beacon', X0(7.24, 1.3*s, .55, -1), .16, 1.5)
    # the glowing seam where the fore shell laps the after one
    run('beacon', aft, [(-2.72, v) for v in np.linspace(0, 3, 13)], s, .07, .05)
machinery(fore, -2.0, 7.0, 4.2, 4.95, 40, 161); machinery(aft, -12.0, -3.0, 4.2, 4.95, 40, 162)

# ───────────────────────── the jaws: a wall of guns in three tiers, and teeth
X = lambda x, y, z: Matrix.Translation((x, y, z)) @ Matrix.Rotation(rad(90), 4, 'Y')
r = random.Random(164)
emit('gunmetal', [(22.2, -4.2, -2.0), (22.2, 4.2, -2.0), (22.2, 4.2, .5), (22.2, -4.2, .5)], [(0, 1, 2, 3)])
MAWS = (0, 1.62, 3.10)
for s in (1, -1):
    for _ in range(46):
        y, z = r.uniform(0, 3.9), r.uniform(-1.65, .05)
        if min(math.hypot(y-m, z+.78) for m in MAWS) > .60: block(r.choice(('darksteel', 'steel', 'gunmetal', 'copper')), X(22.2, y*s, z), r.uniform(.12, .40), r.uniform(.12, .34), r.uniform(.08, .30), .8)
    run('steel', skull, [(25.14, v) for v in np.linspace(0, 5, 16)], s, .13, .02); run('steel', jaw, [(24.54, v) for v in np.linspace(0, 5, 16)], s, .12, .02)
    run('beacon', skull, [(22.6, 4.05), (22.6, 4.5), (22.6, 5)], s, .05, .04)
    for y in (0, -.45): pipe('copper', [(22.25, (4.0+y)*s, -1.5), (21.2, (4.05+y)*s, -.7), (22.25, (3.8+y)*s, .1)], .09, 6)

# ───────────────────────── bridge slit, with a lower gallery
for s in (1, -1):
    sheet('beacon', lambda u, v: bridge.at(u, v, s, .02), [16.30, 16.52], np.linspace(0, 2.0, 9), s)
    run('gunmetal', bridge, [(16.12, 0), (16.12, .5), (16.12, 1), (16.12, 1.5), (16.12, 2.05)], s, .14, .06)
    run('gunmetal', bridge, [(16.70, 0), (16.70, .5), (16.70, 1), (16.70, 1.5), (16.70, 2.05)], s, .09, .03)
    for v in (.2, .55, .9, 1.25, 1.6): run('gunmetal', bridge, [(16.14, v), (16.68, v)], s, .032, .03)
    # radiators, struts to the engine pods, fuel lines
    for i in range(10): block('copper' if i % 2 else 'darksteel', frame(pelvis, -13.9 - .26*i, 1.5, s, .13), .09, .95, .14, .9)
    for i in range(9): block('darksteel', frame(skull, 15.6 - .26*i, 1.75, s, .13), .09, .80, .14, .9)
    for x in (-14.6, -18.4):
        a, b = pelvis.pos(x, 3.0), thigh.pos(x, 6.0)
        blade([((x+1.3, a[1]-.4, a[2]), 2.6, .66, (0, 1)), ((x+1.1, (a[1]+b[1])/2, (a[2]+b[2])/2), 2.0, .50, (0, 1)), ((x+1.0, b[1]+.4, b[2]), 2.4, .60, (0, 1))], s, [(0, 2, BARE)], n=6)
    for d in (0, .35): pipe('copper', [pelvis.at(-16.6-d, 2.6, s), pelvis.at(-16.7-d, 2.6, s) + np.array([0, .45*s, .45]), thigh.at(-16.8-d, 7.2, s)], .09, 6)

# ───────────────────────── horns on the frill, fins on the pelvis
for s in (1, -1):
    for (x, y, z), (dx, dy, dz), ch, n in (((11.6, 2.30, 3.25), (-4.2, .55, 1.55), 1.9, (.8, .6)), ((11.5, 4.30, 2.70), (-4.6, 1.15, 1.25), 2.0, (.6, .8)), ((11.6, 6.10, 1.75), (-4.4, 1.35, .75), 2.0, (.4, .92)), ((11.6, 6.50, .30), (-3.6, 1.10, -.35), 1.7, (.0, 1.0))):
        blade([((x, y, z), ch, .95, n), ((x+dx*.45, y+dy*.62, z+dz*.45), ch*.62, .62, n), ((x+dx, y+dy, z+dz), .22, .12, n)], s, [(0, .9, BARE), (.9, 2, SILVER)], n=6)
    blade([((-15.0, 4.1, .30), 4.6, .52, (-.45, .89)), ((-17.6, 6.3, 1.60), 3.2, .34, (-.45, .89)), ((-20.8, 7.6, 2.60), 1.0, .10, (-.45, .89))], s, [(0, 1.0, BARE), (1.0, 2, TEAM)])
    blade([((-14.8, 1.9, -2.2), 4.8, .50, (.95, .3)), ((-17.2, 2.4, -3.8), 3.2, .32, (.95, .3)), ((-20.2, 2.7, -4.9), 1.0, .10, (.95, .3))], s, [(0, 1.2, BARE), (1.2, 2, TEAM)])

# ───────────────────────── on the shells: missile cells, radiators and fuel lines
for s in (1, -1):
    for i in range(4):
        for v in (.42, .78): block('darksteel', frame(aft, -4.3 - 1.0*i, v, s, .13), .74, .62, .12, .86); lamp('beacon', frame(aft, -4.3 - 1.0*i, v, s, .262), .30, .08)
    for i in range(10): block('copper' if i % 2 else 'darksteel', frame(aft, -9.6 - .26*i, 1.5, s, .13), .09, .95, .14, .9)
    for i in range(9): block('darksteel', frame(fore, 7.4 - .26*i, 1.5, s, .13), .09, .90, .14, .9)
    for d in (0, .3): pipe('copper', [aft.at(-12.6, 1.05+d*.3, s, .2), aft.at(-13.5, 1.05+d*.3, s, .3), pelvis.at(-14.6, 1.1+d*.3, s, .1)], .08, 6)

# ───────────────────────── few, dim lights
amber = dict(mats=('beacon', 'light_white'))
for v in (1.35, 1.6): windows(bridge, 10.6, 15.4, v, .085, step=.2, w=.09, h=.035, fill=.6, **amber)
windows(bridge, 10.6, 17.2, 2.4, .085, step=.2, w=.09, h=.035, fill=.5, **amber)
windows(skull, 11.4, 23.0, 2.45, .165, step=.24, w=.10, h=.04, fill=.5, **amber); windows(jaw, 9.4, 22.4, 2.5, .165, step=.26, w=.10, h=.04, fill=.4, **amber)
windows(fore, -2.0, 9.0, 2.5, .165, step=.24, w=.10, h=.04, fill=.5, **amber); windows(aft, -13.0, -3.0, 2.5, .165, step=.24, w=.10, h=.04, fill=.45, **amber)
windows(belly, -12.6, 8.0, 2.55, .165, step=.26, w=.10, h=.04, fill=.4, **amber)
windows(pelvis, -22.4, -13.6, 2.45, .165, step=.24, w=.10, h=.04, fill=.5, **amber); windows(thigh, -20.4, -14.2, 2.0, .165, step=.26, w=.10, h=.04, fill=.4, **amber)

# ───────────────────────── the kits
for k in KITS: load_kit(k)
put('great', frame(skull, 20.6, 0, 1, .16), 1.0)
put('great', frame(skull, 13.6, .55, -1, .16), .92)
put('great', frame(fore, 3.4, 0, 1, .16), 1.0)
put('great', frame(pelvis, -17.6, 0, 1, .16, math.pi), .92)
put('drum', frame(skull, 17.0, .7, -1, .14), 1.7)
put('burner', fixed(-23.2, 0, .16), 2.45)
put('maw', fixed(22.3, 0, -.78), 1.18)
for s in (1, -1):
    put('maw', fixed(22.3, 1.62*s, -.78), 1.10); put('maw', fixed(22.3, 3.10*s, -.78), .98)
    for y in (.55, 1.65, 2.72): put('port', X(25.22, y*s, .84 if y < 2 else .78), .95)
    for y in (.75, 2.15): put('rack', fixed(24.52, y*s, -2.30), 1.0)
    for y in (.82, 2.36, 3.55):                                                # the teeth: front, then down the sides
        put('tooth', Matrix.Translation((25.02, y*s, .20)) @ Matrix.Rotation(math.pi, 4, 'X') @ Matrix.Rotation(rad(90), 4, 'Z'), 1.9)
        put('tooth', Matrix.Translation((24.42, (y-.75 if y > 1 else .05)*s, -1.80)) @ Matrix.Rotation(rad(90), 4, 'Z'), 1.7)
    for i in range(9): put('tooth', frame(skull, 24.0 - .72*i, 4.0, s, -.02), 1.9 - .07*i); put('tooth', frame(jaw, 23.5 - .72*i, 1.9, s, -.02), 1.8 - .07*i)
    # the broadside rides on the shells' shoulders
    for sk, x, item, k, y in ((fore, 5.2, 'long', 1.25, 14), (fore, 1.0, 'ion', 2.2, 22), (aft, -6.0, 'long', 1.25, 30)):
        base = frame(sk, x, 2.0, s, .12); block('darksteel', base, 1.7, 1.5, .20, .9); put(item, base @ Matrix.Translation((0, 0, .22)) @ Matrix.Rotation(rad(y)*s, 4, 'Z'), k)
    put('flak', frame(fore, -1.6, 1.2, s, .14, rad(40)), 1.4); put('flak', frame(aft, -11.6, 2.2, s, .14, rad(100)), 1.4); put('flak', frame(belly, -2.0, 3.5, s, .12, rad(60)), 1.4)
    put('ion', frame(skull, 23.0, .8, s, .14, rad(5)), 2.0); put('long', frame(skull, 14.4, 2.4, s, .14, rad(24)), 1.15)
    put('car', frame(pelvis, -15.2, 2.2, s, .14, rad(40)), 1.3); put('ion', frame(pelvis, -21.6, 1.3, s, .14, rad(165)), 1.7)
    for u, v in ((18.0, 1.5), (11.6, 1.2)): put('flak', frame(skull, u, v, s, .14, rad(20)), 1.4)
    put('flak', frame(pelvis, -20.6, 1.1, s, .14, rad(140)), 1.4); put('flak', frame(jaw, 16.0, 3.6, s, .12), 1.3); put('flak', frame(thigh, -17.0, 1.6, s, .12, rad(30)), 1.3)
    put('rack', fixed(12.3, 5.35*s, 2.62, (rad(-6), 'Y')), 1.2)
    for i in range(5): put('grap', frame(fore if i < 3 else aft, (5.8, 4.0, -1.2, -7.6, -10.2)[i], 4.4, s, .02), .8)
    put('aerial', frame(bridge, 12.6, .7, s, .06), 1.2)
    put('burner', fixed(-23.2, 2.72*s, -.10), 1.45); put('burner', fixed(-21.25, 5.74*s, -.30), 1.12)

for s, m in ((1, 'nav_red'), (-1, 'nav_green')):
    bulb(m, (-21.75, 7.62*s, 2.62), .07); bulb(m, (.6, 7.02*s, 1.42), .06)
    bulb('beacon', (-21.15, 2.71*s, -4.92), .06); bulb('beacon', (7.2, 2.85*s, 4.8), .06)

save('tyrant', OUT)
