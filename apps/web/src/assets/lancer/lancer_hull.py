# Lancer Corvette: the Coalition's fast escort. Original model: hull sculpted here in Blender, guns, engines and sensors
# built in Sculta (lancer_kit.sculta). ~150 m long, modelled 22 units long (1 unit is about 7 m).
#
# A drooped lance prow over an open jaw that carries the spinal gun; a wasp-waisted body; two blade-tipped sponsons that
# run beside it, carry the broadside turrets and swell aft into engine nacelles; a conning tower with a wraparound visor
# flowing into a swept sail. Every surface is a spline skin (no primitives): a dark pressure hull, clad in separate
# armour plates that follow its curves with real gaps between them, and machinery showing where plates are left off.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up).
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/lancer/kit.glb < apps/web/src/assets/lancer/lancer_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/lancer/lancer_hull.py -- /tmp/lancer/kit.glb /tmp/lancer/lancer.glb
#   node apps/web/scripts/gen-hull-textures.mjs lancer /tmp/lancer/lancer.glb apps/web/src/assets/lancer [--preview /tmp/lancer/preview.glb]
#   node apps/web/scripts/bake-glb.mjs /tmp/lancer/lancer.glb apps/web/src/assets/lancer/lancer.bin --length 142 --cell 0.01
#   node apps/web/scripts/pack-models.mjs lancer
#
# The sculpting tools (skins, plates, fins, kit placement, export) are in apps/web/scripts/ship_sculpt.py.
import os, sys, math, random
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'scripts'))
from ship_sculpt import *

KIT, OUT = sys.argv[sys.argv.index('--') + 1:][:2]

# ───────────────────────── the ship's lines (half sections, crest to keel)
body = Keeled([
    ( 11.0, (0,-0.20), (.03,-.21), (.05,-.25), (.06,-.30), (.04,-.36), (0,-.38)),
    ( 10.2, (0, 0.10), (.13, .06), (.26,-.06), (.33,-.20), (.20,-.38), (0,-.44)),
    (  9.0, (0, 0.46), (.30, .38), (.58, .15), (.74,-.14), (.46,-.44), (0,-.52)),
    (  7.2, (0, 0.82), (.50, .70), (.98, .34), (1.26,-.10), (.80,-.58), (0,-.66)),
    (  5.0, (0, 1.14), (.72, .97), (1.36, .50), (1.68,-.06), (1.10,-.82), (0,-.94)),
    (  2.6, (0, 1.32), (.84, 1.13), (1.44, .60), (1.72, .00), (1.20,-.98), (0,-1.22)),
    (  0.0, (0, 1.40), (.86, 1.20), (1.36, .64), (1.58, .02), (1.12,-1.02), (0,-1.32)),
    ( -3.0, (0, 1.52), (1.04, 1.32), (1.74, .74), (2.02, .04), (1.40,-.98), (0,-1.28)),
    ( -6.0, (0, 1.46), (1.24, 1.27), (2.10, .74), (2.36, .06), (1.70,-.86), (0,-1.10)),
    ( -8.2, (0, 1.16), (1.18, 1.04), (1.86, .62), (2.02, .08), (1.52,-.66), (0,-.84)),
    ( -9.2, (0, 0.92), (1.06, .84), (1.62, .52), (1.74, .08), (1.34,-.52), (0,-.66))])
jaw = Keeled([
    (  9.0, (0,-1.34), (.03,-1.35), (.06,-1.40), (.03,-1.47), (0,-1.49)),
    (  8.2, (0,-1.28), (.16,-1.28), (.28,-1.40), (.17,-1.60), (0,-1.66)),
    (  6.6, (0,-1.22), (.36,-1.21), (.58,-1.40), (.36,-1.74), (0,-1.84)),
    (  4.4, (0,-1.05), (.54,-1.06), (.86,-1.36), (.54,-1.86), (0,-2.00)),
    (  1.2, (0,-0.90), (.70,-.96), (1.04,-1.34), (.62,-1.92), (0,-2.08)),
    ( -2.0, (0,-0.90), (.70,-.95), (1.02,-1.30), (.60,-1.80), (0,-1.95)),
    ( -4.6, (0,-0.90), (.50,-.92), (.74,-1.14), (.42,-1.46), (0,-1.56)),
    ( -6.8, (0,-0.86), (.10,-.86), (.15,-.92), (.10,-1.02), (0,-1.05))])
tower = Keeled([
    (-0.4, (0, 1.30), (.10, 1.29), (.18, 1.26), (.24, 1.10)),
    (-1.4, (0, 1.68), (.34, 1.62), (.60, 1.44), (.74, 1.10)),
    (-2.4, (0, 2.26), (.48, 2.17), (.78, 1.82), (.92, 1.10)),
    (-3.4, (0, 2.56), (.52, 2.46), (.82, 2.00), (1.00, 1.10)),
    (-4.8, (0, 2.50), (.46, 2.40), (.80, 1.94), (1.06, 1.10)),
    (-6.4, (0, 2.04), (.36, 1.95), (.70, 1.62), (1.00, 1.05)),
    (-8.4, (0, 1.32), (.18, 1.28), (.40, 1.12), (.60, .90))], soft=0.85)
#            x     cy    cz    w     h    e    lean
sponson = Pod([
    (  7.0, 1.92,-.26, .03, .03, 1.00, .00),
    (  6.0, 2.10,-.20, .20, .09, 1.00, .05),
    (  4.4, 2.42,-.12, .42, .22, .95, .16),
    (  2.2, 2.78,-.04, .62, .40, .86, .22),
    ( -0.6, 3.02, .00, .72, .54, .80, .20),
    ( -3.6, 3.06, .00, .74, .62, .80, .12),
    ( -6.6, 3.00, .00, .72, .68, .88, .04),
    ( -8.4, 2.95, .00, .67, .67, 1.00, .00),
    ( -9.3, 2.94, .00, .60, .60, 1.00, .00)])

# ───────────────────────── pressure hull
for s in (1, -1):
    shell(body, 'darksteel', 24, 2, s); shell(jaw, 'gunmetal', 13, 1, s); shell(tower, 'darksteel', 14, 2, s)
    shell(sponson, 'darksteel', 19, 2, s)

# ───────────────────────── armour. Each row runs along the hull; seams are raked and staggered, so no two rows line up
def body_paint(u, v):
    # few, big blocks of colour: the ship is a few centimetres long on screen, and stripes turn to noise there
    if u > 6.9: return TEAM                     # the lance
    if u < -7.2 and v < 3: return TEAM          # the stern
    if v > 3.9: return BARE
    return SILVER
galley = lambda u, v: 2 < v < 3 and -2.6 < u < 5.4      # the waist: machinery behind the sponsons
clad(body, [
    (0.13, 0.985, 10.75, -9.1, .8, 1.7, -.30),
    (1.015, 1.985, 10.60, -9.1, .7, 1.5,  .34),
    (2.015, 2.98, 10.50, -9.1, .7, 1.4,  .30),
    (3.015, 3.985, 10.40, -9.1, .9, 1.7, -.36),
    (4.015, 4.96, 10.10, -9.1, 1.0, 1.9, .25)], 3, body_paint, galley)
clad(jaw, [
    (1.02, 1.98, 8.7, -6.2, .8, 1.5, .26),
    (2.015, 2.98, 8.7, -6.2, .7, 1.4, -.28),
    (3.015, 3.96, 8.6, -6.2, 1.0, 1.8, .22)], 5, lambda u, v: TEAM if u > 6.6 else BARE if v > 3 else SILVER)
clad(tower, [
    (0.07, 0.985, -2.95, -8.0, .7, 1.3, -.22),
    (1.015, 1.98, -2.80, -8.1, .6, 1.2, .26),
    (2.02, 2.72, -0.90, -8.1, .7, 1.3, .16)], 9, lambda u, v: TEAM if v < 1 else SILVER)
clad(tower, [(0.07, 0.985, -0.55, -1.72, .8, 1.2, -.05), (1.015, 1.98, -0.70, -1.74, .8, 1.2, .1)], 11, lambda u, v: SILVER)
def sponson_paint(u, v):
    return TEAM if u > 2.9 or u < -6.9 else BARE if 3 < v < 5 else SILVER
bay = lambda u, v: 1.6 < v < 2.5 and (-1.5 < u < 1.3 or -6.4 < u < -3.4)   # broadside recesses in the outer flank
clad(sponson, [
    (0.03, 0.80, 6.5, -9.0, .8, 1.6, -.30),
    (0.84, 1.58, 6.4, -9.0, .7, 1.5,  .28),
    (1.62, 2.46, 6.3, -9.0, .7, 1.3, -.20),
    (2.50, 3.42, 6.4, -9.0, .8, 1.5,  .24),
    (3.46, 4.60, 6.4, -9.0, 1.0, 1.8, -.24),
    (6.90, 7.95, 6.4, -9.0, .8, 1.5,  .20)], 13, sponson_paint, bay)

# ───────────────────────── bridge visor, wrapped round the front of the tower
for s in (1, -1):
    sheet('glass', lambda u, v: tower.at(u, v, s, .035), np.linspace(-2.62, -1.82, 5), np.linspace(0, 2.02, 9), s)
    for u in (-2.66, -1.78): run('hull_trim', tower, [(u, 0), (u, .5), (u, 1), (u, 1.5), (u, 2.04)], s, .045, .03)
    for v in (.02, .5, 1.0, 1.5, 2.04): run('hull_trim', tower, [(-2.66, v), (-2.2, v), (-1.78, v)], s, .02, .045)
    run('bridge_glow', tower, [(-2.36, .04), (-2.36, .5), (-2.36, 1), (-2.36, 1.5), (-2.36, 1.98)], s, .012, .035)

# ───────────────────────── machinery where the plates are left off
machinery(body, -2.5, 5.2, 2.15, 2.9, 64, 21)
machinery(sponson, -1.4, 1.2, 1.72, 2.36, 16, 22); machinery(sponson, -6.3, -3.5, 1.72, 2.36, 18, 23)
machinery(body, -1.0, 7.5, 0.0, 0.10, 14, 24)
for s in (1, -1):
    for v, m, r in ((2.22, 'copper', .035), (2.36, 'steel', .025), (2.70, 'darksteel', .05), (2.84, 'copper', .025)):
        run(m, body, [(5.5, v), (3.0, v+.05), (2.6, v-.05), (-.4, v), (-.8, v+.06), (-2.8, v)], s, r, .05)
    run('conduit', body, [(5.3, 2.53), (-2.6, 2.53)], s, .02, .06)
    for u0, u1 in ((-1.4, 1.2), (-6.3, -3.5)):
        run('copper', sponson, [(u0, 1.72), (u1, 1.72)], s, .022, .04); run('steel', sponson, [(u0, 2.36), (u1, 2.36)], s, .028, .04)
        run('hull_trim', sponson, [(u0-.12, 1.58), (u0-.02, 2.48)], s, .05, .06); run('hull_trim', sponson, [(u1+.12, 1.58), (u1+.2, 2.48)], s, .05, .06)
    # a wide cable run along the crest, and louvred radiators on the haunches and nacelles
    run('darksteel', body, [(8.4, .09), (0, .06)], s, .03, .05)
    for i in range(9): block('copper', frame(body, -6.9 - .16*i, .62, s, .07), .05, .62, .09, .9)
    for i in range(12): block('darksteel', frame(sponson, -6.7 - .13*i, 1.2, s, .07), .045, .40, .07, .9)
    # struts across the slot between body and sponson, swept like the fins, with coolant lines beside them
    for x, ch in ((3.3, 1.3), (0.4, 1.7), (-2.4, 1.5)):
        a, b = body.pos(x, 3.05), sponson.pos(x-.5, 6.2)
        blade([((x+ch/2, a[1]-.25, a[2]), ch*1.15, .30, (0, 1)), ((x+ch/2-.2, (a[1]+b[1])/2, (a[2]+b[2])/2+.03), ch*.85, .20, (0, 1)), ((x+ch/2-.45, b[1]+.35, b[2]), ch*1.1, .28, (0, 1))], s, [(0, 2, BARE)], n=6)
        for d in (-.2, .1): pipe('copper' if d > 0 else 'steel', [body.at(x+d-ch*.6, 2.6, s), (np.array(body.at(x+d-ch*.6, 2.6, s)) + sponson.at(x+d-ch*.7, 6, s))/2 + np.array([0, 0, .12]), sponson.at(x+d-ch*.7, 6, s)], .035)

# ───────────────────────── fins
F = lambda *secs: list(secs)
for s in (1, -1):
    blade(F(((-5.6, 3.25, -.40), 3.1, .30, (.9, .43)), ((-6.5, 3.55, -1.00), 2.4, .20, (.9, .43)), ((-7.5, 3.75, -1.62), 1.6, .12, (.95, .3)), ((-8.7, 3.78, -2.20), .8, .05, (1, .1))), s,
          [(0, 1.2, SILVER), (1.2, 1.5, TEAM), (1.5, 1.65, SILVER), (1.65, 3, TEAM)])
    # twin sails off the haunches, canted out and swept well back over the engines
    blade(F(((-4.7, 1.62, .78), 3.5, .32, (.93, -.36)), ((-6.0, 1.86, 1.72), 2.6, .22, (.93, -.36)), ((-7.5, 2.18, 2.55), 1.75, .13, (.93, -.36)), ((-9.0, 2.52, 3.15), .85, .05, (.93, -.36))), s,
          [(0, 1.15, SILVER), (1.15, 1.5, TEAM), (1.5, 1.65, SILVER), (1.65, 3, TEAM)])
    # small canards by the lance's root
    blade(F(((8.0, .90, -.12), 1.5, .15, (0, 1)), ((7.5, 1.35, -.17), 1.05, .10, (0, 1)), ((6.8, 1.85, -.26), .5, .04, (0, 1))), s, [(0, 1.1, SILVER), (1.1, 2, TEAM)], n=7)

# ───────────────────────── lit decks
windows(body, -5.8, 6.4, 1.62, .072); windows(body, -5.8, 4.4, 1.74, .072)
windows(body, 5.6, 8.6, 2.45, .072); windows(body, -8.4, -3.2, 2.30, .072)
windows(tower, -7.0, -2.9, 1.40, .072); windows(tower, -7.2, -2.9, 1.60, .072); windows(tower, -7.2, -1.6, 2.35, .072)
windows(jaw, -3.8, 5.8, 1.55, .072); windows(sponson, -7.6, 3.6, 2.92, .072)

# ───────────────────────── the Sculta kit
load_kit(KIT)
put('gun', frame(body, 5.6, 0, 1, .10), .92)
put('gun', frame(body, -8.25, 0, 1, .12, math.pi), .72)
put('lance', fixed(5.35, 0, -.98), 1.1)
for s in (1, -1):
    put('gun', frame(sponson, 1.7, .62, s, .09, math.radians(13)), .84)
    put('gun', frame(sponson, -2.6, .62, s, .10, math.radians(16)), .92)
    for u, v, y in ((-.1, 2.04, 20), (-4.9, 2.04, -20)): put('pd', frame(sponson, u, v, s, .06, math.radians(y)), 1.15)
    put('pd', frame(jaw, 3.4, 2.6, s, .07), 1.0); put('pd', frame(tower, -5.6, 1.2, s, .08, math.pi), .95); put('pd', frame(body, 3.1, .95, s, .08, .5), .95)
    put('eng', fixed(-9.1, 2.94*s, 0), 1.0); put('eng', fixed(-9.0, .80*s, .12), 1.12)
    put('dock', frame(body, -4.1, 2.5, s, .10), 1.0); put('dock', frame(body, 6.9, 1.5, s, .09), .62)
    put('dish', frame(tower, -4.7, .55, s, .08, math.radians(35)), 1.0); put('dish', frame(jaw, -2.6, 3.4, s, .06), .8)
    for i in range(5): put('pod', frame(sponson, -5.9 + .27*i, 2.1, s, .09)); put('pod', frame(body, -.8 + .3*i, 1.3, s, .09))
    put('rcs', frame(body, 8.7, 1.8, s, .09), .8); put('rcs', frame(sponson, -8.2, 2.1, s, .09), 1.0); put('rcs', frame(sponson, 4.5, 2.0, s, .07), .7)
    put('mast', frame(tower, -3.9, .75, s, .06), .75)
put('mast', fixed(11.0, 0, -.30, (math.radians(90), 'Y')), .3)

for s, m in ((1, 'nav_red'), (-1, 'nav_green')):
    bulb(m, (-9.45, 3.78*s, -2.22), .06); bulb(m, sponson.at(6.9, 2, s, .03), .05); bulb(m, sponson.at(-1.7, 2, s, .12), .05)
[bulb('beacon', (-9.88, 2.53*s, 3.17), .06) for s in (1, -1)]; bulb('light_white', body.at(9.9, 0, 1, .1), .04); bulb('light_white', (-6.2, 0, -1.1), .05)

save('lancer', OUT)
