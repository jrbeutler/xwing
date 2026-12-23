# Marauder Gunship: the Syndicate's armoured gunship. Original model: hull sculpted here in Blender, guns, engines and
# launchers built in Sculta (marauder_kit.sculta, and the Cutter's cutter_kit.sculta). ~280 m long, modelled 29 units long,
# the Cutter's scale on the table (about 6.85 mm a unit), so the parts they share match.
#
# A war hammer. The head is a slab of armour as wide as the ship, three great cannon in its face and an ironclad's ram
# beneath; the haft is a spine in banded armour, its fires showing between the bands, turning a six-shot missile revolver;
# the pommel a flared stern with three engines. Gun pontoons ride beside the haft. The bridge squats off-centre on the back
# of the head. Bare gunmetal, lapped scales and amber light, as the Cutter, with salvaged plates that don't match.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/marauder/cutter_kit.glb < apps/web/src/assets/cutter/cutter_kit.sculta
#   sculta eval --strict --scene --out /tmp/marauder/kit.glb < apps/web/src/assets/marauder/marauder_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/marauder/marauder_hull.py -- /tmp/marauder/cutter_kit.glb /tmp/marauder/kit.glb /tmp/marauder/marauder.glb
#   node apps/web/scripts/gen-hull-textures.mjs marauder /tmp/marauder/marauder.glb apps/web/src/assets/marauder [--preview /tmp/marauder/preview.glb]
#   node apps/web/scripts/bake-glb.mjs /tmp/marauder/marauder.glb apps/web/src/assets/marauder/marauder.bin --length 200 --cell 0.01
#   node apps/web/scripts/pack-models.mjs marauder
import os, sys, math, random
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'scripts'))
from ship_sculpt import *

KIT_CUTTER, KIT, OUT = sys.argv[sys.argv.index('--') + 1:][:3]
rad = math.radians

# ───────────────────────── the ship's lines (half sections, crest to keel)
head = Keeled([
    ( 13.7, (0, 1.02), (1.50, .98), (3.02, .74), (3.62, .04), (2.70,-.86), (0,-1.00)),
    ( 12.9, (0, 1.40), (1.72, 1.32), (3.42, .98), (4.12, .06), (3.04,-1.14), (0,-1.34)),
    ( 11.2, (0, 1.74), (1.80, 1.62), (3.58, 1.14), (4.34, .08), (3.10,-1.32), (0,-1.58)),
    (  9.4, (0, 1.84), (1.62, 1.70), (3.10, 1.16), (3.86, .08), (2.72,-1.32), (0,-1.62)),
    (  7.8, (0, 1.66), (1.24, 1.50), (2.08, .98), (2.46, .08), (1.84,-1.16), (0,-1.46)),
    (  6.2, (0, 1.30), (.90, 1.16), (1.40, .74), (1.58, .06), (1.24,-.92), (0,-1.16))], soft=0.6)
ram = Keeled([
    ( 14.9, (0,-1.18), (.04,-1.18), (.07,-1.24), (.04,-1.32), (0,-1.34)),
    ( 14.0, (0,-1.04), (.34,-1.06), (.62,-1.28), (.36,-1.62), (0,-1.76)),
    ( 12.4, (0,-1.00), (.80,-1.04), (1.40,-1.44), (.80,-2.02), (0,-2.24)),
    ( 10.0, (0,-1.10), (.92,-1.12), (1.54,-1.56), (.86,-2.14), (0,-2.36)),
    (  7.4, (0,-1.00), (.50,-1.00), (.80,-1.28), (.46,-1.62), (0,-1.74)),
    (  6.0, (0,-.92), (.10,-.92), (.16,-1.00), (.10,-1.10), (0,-1.14))])
spine = Keeled([
    (  7.0, (0, 1.10), (.72, .96), (1.14, .58), (1.28, .04), (1.00,-.76), (0,-.98)),
    (  3.0, (0, 1.06), (.72, .92), (1.14, .56), (1.28, .04), (1.00,-.74), (0,-.96)),
    ( -3.0, (0, 1.22), (.86, 1.06), (1.34, .64), (1.50, .04), (1.16,-.84), (0,-1.08)),
    ( -8.0, (0, 1.10), (.80, .96), (1.24, .58), (1.40, .04), (1.10,-.78), (0,-1.00)),
    ( -9.6, (0, 1.06), (.76, .92), (1.18, .56), (1.34, .04), (1.04,-.74), (0,-.96))])
stern = Keeled([
    ( -7.6, (0, 1.22), (.70, 1.10), (1.14, .70), (1.34, .02), (1.02,-.82), (0,-1.02)),
    ( -8.8, (0, 1.74), (1.06, 1.56), (2.00, 1.00), (2.36, .00), (1.80,-1.10), (0,-1.34)),
    (-10.6, (0, 1.96), (1.22, 1.76), (2.50, 1.14), (2.96,-.02), (2.24,-1.26), (0,-1.50)),
    (-12.0, (0, 1.78), (1.16, 1.58), (2.36, 1.02), (2.78,-.04), (2.12,-1.16), (0,-1.38)),
    (-12.9, (0, 1.52), (1.06, 1.36), (2.12, .88), (2.48,-.04), (1.92,-1.02), (0,-1.22))], soft=0.6)
bridge = Offset([
    ( 10.6, (0, 1.40), (.14, 1.39), (.22, 1.34), (.28, 1.00)),
    (  9.9, (0, 2.06), (.50, 2.02), (.74, 1.84), (.84, 1.00)),
    (  9.1, (0, 2.46), (.58, 2.38), (.88, 2.06), (1.00, 1.00)),
    (  7.8, (0, 2.48), (.56, 2.40), (.88, 2.06), (1.02, .95)),
    (  6.4, (0, 2.04), (.40, 1.98), (.70, 1.74), (.88, .90)),
    (  5.2, (0, 1.24), (.18, 1.22), (.34, 1.14), (.46, .85))], soft=0.6)
bridge.dy = -.95
#            x     cy    cz    w     h    e    lean   (gun pontoons beside the haft)
pontoon = Pod([
    (  0.8, 2.62,-.10, .05, .06, 1.00, .00), ( -0.2, 2.78,-.10, .46, .40, .90, .06), ( -2.2, 2.94,-.10, .74, .66, .72, .12),
    ( -5.2, 2.94,-.10, .76, .70, .72, .12), ( -7.0, 2.74,-.10, .54, .52, .85, .06), ( -8.2, 2.50,-.10, .12, .14, 1.00, .00)])

# ───────────────────────── pressure hull
for s in (1, -1):
    shell(head, 'gunmetal', 17, 2, s); shell(ram, 'gunmetal', 13, 1, s); shell(spine, 'gunmetal', 16, 2, s); shell(stern, 'gunmetal', 11, 2, s)
    shell(bridge, 'gunmetal', 11, 2, s); shell(pontoon, 'gunmetal', 13, 2, s)

# ───────────────────────── armour: thick lapped scales
thick = dict(lifts=(.06, .075, .09), scale=.06, bev=.035)
salvage = random.Random(5)
def head_paint(u, v):
    if u > 12.6: return SILVER                       # the honed striking face
    if 10.4 < u < 12.6 and v < 3.5: return TEAM      # one broad band behind it
    return BARE
clad(head, [
    (0.05, 0.985, 13.6, 6.4, 1.3, 1.9, -.20), (1.015, 1.98, 13.6, 6.4, 1.2, 1.8, .20), (2.02, 2.98, 13.55, 6.4, 1.2, 1.7, -.15),
    (3.02, 3.98, 13.5, 6.4, 1.3, 1.9, .20), (4.02, 4.95, 13.4, 6.4, 1.5, 2.2, -.15)], 111, head_paint, **thick)
clad(ram, [(1.03, 1.97, 14.6, 6.4, 1.0, 1.7, .24), (2.02, 2.98, 14.6, 6.4, 1.0, 1.7, -.24), (3.02, 3.95, 14.6, 6.4, 1.2, 1.9, .20)], 112, lambda u, v: SILVER if u > 12.8 else BARE, lifts=(.05, .06), scale=.05)
def stern_paint(u, v): return TEAM if -11.7 < u < -9.9 and v < 3 else BARE
clad(stern, [
    (0.05, 0.985, -7.9, -12.8, 1.1, 1.7, -.24), (1.015, 1.98, -7.9, -12.8, 1.0, 1.6, .24), (2.02, 2.98, -7.9, -12.8, 1.0, 1.6, -.2),
    (3.02, 3.98, -7.9, -12.8, 1.1, 1.8, .2), (4.02, 4.95, -7.9, -12.8, 1.4, 2.2, -.2)], 113, stern_paint, **thick)
clad(bridge, [(0.04, 0.98, 8.62, 5.4, .8, 1.3, -.15), (1.02, 1.98, 8.75, 5.4, .8, 1.2, .15), (2.02, 2.80, 10.3, 5.4, .8, 1.3, .1)], 114, lambda u, v: BARE, lifts=(.04, .05), scale=.03)
clad(bridge, [(0.04, 0.98, 10.4, 9.62, .8, 1.0, 0), (1.02, 1.98, 10.35, 9.65, .8, 1.0, 0)], 115, lambda u, v: BARE, lifts=(.045,), scale=0)
well = lambda u, v: 1.5 < v < 2.5 and -5.6 < u < -1.4
clad(pontoon, [
    (0.03, 0.80, .4, -7.9, 1.0, 1.7, -.30), (0.84, 1.52, .4, -7.9, .9, 1.5, .25), (1.56, 2.48, .4, -7.9, .9, 1.4, -.2),
    (2.52, 3.42, .4, -7.9, 1.0, 1.6, .25), (3.46, 4.70, .3, -7.9, 1.2, 1.9, -.25), (6.70, 7.97, .3, -7.9, 1.0, 1.6, .2)], 116,
    lambda u, v: TEAM if u > -1.4 else BARE, well, **thick)

# the haft's bands: hoops of plate standing proud of the spine, fire showing between them
BANDS = [(-.55, .75), (-2.15, .75), (-3.75, .75), (-5.35, .75), (-6.95, .70)]
for i, (u, w) in enumerate(BANDS):
    for s in (1, -1):
        for v0, v1 in ((.04, .985), (1.015, 1.985), (2.015, 2.985), (3.015, 3.985), (4.015, 4.96)):
            odd = salvage.random()
            plate(spine, u-w, u+w-.02, v0, v1, s, -.10, .30, col=TEAM if odd > .93 else SILVER if odd > .85 else BARE, bev=.05, scale=.14)
    for s in (1, -1):
        g = u - w - .06
        run('beacon', spine, [(g, v) for v in np.linspace(0, 5, 11)], s, .040, .07); run('copper', spine, [(g-.09, v) for v in np.linspace(0, 5, 11)], s, .035, .05)

# ───────────────────────── the striking face: a thick lip, collars and works round the three muzzles
X = lambda y, z, x=13.72: Matrix.Translation((x, y, z)) @ Matrix.Rotation(rad(90), 4, 'Y')
r = random.Random(121)
for s in (1, -1):
    run('steel', head, [(13.66, v) for v in np.linspace(0, 5, 16)], s, .13, .02)
    for _ in range(34):
        y, z = r.uniform(.1, 3.2), r.uniform(-.8, .85)
        if min(math.hypot(y, z-.05), math.hypot(y-2.02, z+.02)) > .72 and y < 3.1 - .5*abs(z): block(r.choice(('darksteel', 'steel', 'gunmetal')), X(y*s, z), r.uniform(.10, .34), r.uniform(.10, .30), r.uniform(.05, .16), .8)
    for i in range(6): block('steel', frame(head, 13.0 - .62*i, 3.0, s, .06), .42, .15, .24, .3)   # studs down the hammer's cheek

# ───────────────────────── bridge slit
for s in (1, -1):
    sheet('beacon', lambda u, v: bridge.at(u, v, s, .02), [9.26, 9.42], np.linspace(0, 2.0, 9), s)
    run('gunmetal', bridge, [(9.12, 0), (9.12, .5), (9.12, 1), (9.12, 1.5), (9.12, 2.05)], s, .10, .05)
    run('gunmetal', bridge, [(9.56, 0), (9.56, .5), (9.56, 1), (9.56, 1.5), (9.56, 2.05)], s, .065, .03)
    for v in (.25, .75, 1.25, 1.75): run('gunmetal', bridge, [(9.14, v), (9.54, v)], s, .024, .03)

# ───────────────────────── machinery
machinery(spine, 5.6, 6.2, .2, 4.8, 18, 122); machinery(spine, .3, .9, .2, 4.8, 18, 123); machinery(pontoon, -5.5, -1.5, 1.6, 2.4, 26, 124)
for s in (1, -1):
    run('copper', pontoon, [(-1.5, 1.62), (-5.5, 1.62)], s, .04, .06); run('steel', pontoon, [(-1.5, 2.40), (-5.5, 2.40)], s, .045, .06)
    for u in (-1.35, -5.65): run('darksteel', pontoon, [(u, 1.5), (u, 2.0), (u, 2.5)], s, .08, .08)
    # struts from the haft to the pontoons, and feed pipes from the revolver
    for x in (-1.6, -5.4):
        a, b = spine.pos(x, 3.0), pontoon.pos(x, 6.0)
        blade([((x+.9, a[1]-.3, a[2]), 1.8, .42, (0, 1)), ((x+.8, (a[1]+b[1])/2, (a[2]+b[2])/2), 1.4, .32, (0, 1)), ((x+.7, b[1]+.35, b[2]), 1.7, .40, (0, 1))], s, [(0, 2, BARE)], n=6)
    for v, q in ((1.3, .09), (2.2, .07)): pipe('copper', [spine.at(1.3, v, s, .25), spine.at(.6, v, s, .55), pontoon.at(-.6, 7.0, s, .15), pontoon.at(-1.6, 6.9, s, .10)], q, 7)
    for v in (1.5, 2.5, 3.5): pipe('darksteel', [head.at(6.5, v, s, .0), spine.at(5.9, v, s, .45), spine.at(5.35, v, s, .5)], .10, 7)
    for i in range(8): block('copper' if i % 2 else 'darksteel', frame(stern, -9.0 - .2*i, 1.5, s, .11), .07, .70, .11, .9)
    for i in range(7): block('darksteel', frame(head, 8.9 - .2*i, 1.6, s, .11), .07, .62, .11, .9)

# ───────────────────────── blades: fins on the pommel, a keel, and barbs trailing from the hammer's corners
for s in (1, -1):
    blade([((11.6, 3.75, .10), 3.4, .50, (0, 1)), ((10.3, 4.25, .10), 2.0, .26, (0, 1)), ((8.4, 4.50, .10), .5, .06, (0, 1))], s, [(0, 1, BARE), (1, 2, SILVER)], n=7)
    blade([((-9.4, 2.55, .20), 3.2, .36, (-.5, .86)), ((-10.9, 3.45, .80), 2.2, .24, (-.5, .86)), ((-12.8, 4.20, 1.30), .7, .08, (-.5, .86))], s, [(0, 1.1, BARE), (1.1, 2, TEAM)])
    blade([((-9.4, 1.20, -1.05), 3.2, .32, (.95, .3)), ((-10.8, 1.50, -2.05), 2.1, .20, (.95, .3)), ((-12.6, 1.70, -2.75), .7, .07, (.95, .3))], s, [(0, 1.2, BARE), (1.2, 2, TEAM)])

# ───────────────────────── few, dim lights
amber = dict(mats=('beacon', 'light_white'))
windows(bridge, 5.8, 8.5, 1.45, .068, step=.2, w=.09, h=.035, fill=.6, **amber)
windows(head, 7.2, 12.4, 2.45, .135, step=.24, w=.10, h=.035, fill=.45, **amber); windows(stern, -12.2, -8.6, 2.45, .135, step=.24, w=.10, h=.035, fill=.5, **amber)
windows(pontoon, -6.8, -.6, 2.85, .135, step=.24, w=.10, h=.035, fill=.4, **amber)

# ───────────────────────── the kits
load_kit(KIT_CUTTER); load_kit(KIT)
put('maw', fixed(12.35, 0, .05), 1.42)
put('rev', fixed(3.2, 0, .04, (rad(12), 'X')), 1.0)
put('long', frame(head, 11.5, 0, 1, .14), 1.12)
put('drum', frame(head, 8.2, .8, 1, .12), 1.35)
put('long', frame(stern, -11.2, 0, 1, .14, math.pi), .92)
put('burner', fixed(-12.75, 0, .72), 1.30)
for s in (1, -1):
    put('maw', fixed(12.35, 2.02*s, -.02), 1.18)
    put('rack', fixed(12.2, 2.75*s, 1.24, (rad(-5), 'Y')), 1.05)
    put('long', frame(pontoon, -1.7, .55, s, .13, rad(14)), .92); put('car', frame(pontoon, -4.5, .65, s, .12, rad(26)), 1.12)
    put('ion', frame(pontoon, -2.6, 2.0, s, .02, rad(10)), 1.0); put('flak', frame(pontoon, -4.6, 2.0, s, .04, rad(10)), 1.1)
    put('flak', frame(head, 9.6, 1.35, s, .13, rad(30)), 1.2); put('flak', frame(stern, -9.4, .6, s, .13, rad(140)), 1.1); put('flak', frame(ram, 10.6, 2.5, s, .08), 1.1)
    put('burner', fixed(-12.75, 1.52*s, -.42), 1.02)
    put('aerial', frame(bridge, 7.0, .7, s, .05), .8)
    for i in range(4): put('tooth', frame(ram, 13.9 - .45*i, 2.0, s, .04), .9)

for s, m in ((1, 'nav_red'), (-1, 'nav_green')):
    bulb(m, (-13.55, 4.22*s, 1.32), .06); bulb(m, (7.86, 4.50*s, .10), .055)
    bulb('beacon', (-13.35, 1.71*s, -2.77), .05)

save('marauder', OUT)
