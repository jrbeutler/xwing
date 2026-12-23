# Bastion Cruiser: the Coalition's flagship. Original model: hull sculpted here in Blender, guns, engines and sensors built
# in Sculta (bastion_kit.sculta, with the Lancer's and the Warden's kits). ~650 m long, modelled 49 units long, the Lancer's
# scale on the table (about 6.5 mm a unit), so the parts they share match.
#
# A star fort. A barbed spearhead of a bow with the long siege guns; a slim keep running aft through a great ring; arrowhead gun
# platforms standing out from the ring; a two-tier citadel with spires over its after side; barbed stern quarters.
# The ring is the fighter bay. The two wells between it and the keep are open from top to bottom, each spanned by an energy
# field that fighters drop or climb straight through. Keep the wells clear, and no model fighters in them: the real ones
# (about 11 mm long, as fleet battles draw them) are the only fighters that should ever be seen there.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   for k in lancer warden bastion; do sculta eval --strict --scene --out /tmp/bastion/$k.glb < apps/web/src/assets/$k/${k}_kit.sculta; done
#   blender -b --factory-startup -P apps/web/src/assets/bastion/bastion_hull.py -- /tmp/bastion/{lancer,warden,bastion}.glb /tmp/bastion/ship.glb
#   node apps/web/scripts/gen-hull-textures.mjs bastion /tmp/bastion/ship.glb apps/web/src/assets/bastion [--preview /tmp/bastion/preview.glb]
#   node apps/web/scripts/bake-glb.mjs /tmp/bastion/ship.glb apps/web/src/assets/bastion/bastion.bin --length 318 --cell 0.01
#   node apps/web/scripts/pack-models.mjs bastion
import os, sys, math, random
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'scripts'))
from ship_sculpt import *

*KITS, OUT = sys.argv[sys.argv.index('--') + 1:]
rad = math.radians

class Ring(Skin):
    """Half of the launch ring (mirroring makes the rest). u runs backwards round it: -R·angle from the bow; v as a Pod's."""
    n, R = 8, 8.6
    def __init__(self, cx, ax, ay, w, h, e): self.cx, self.ax, self.ay, self.w, self.h, self.e = cx, ax, ay, w, h, e; self.x0, self.x1 = -math.pi*self.R, 0
    def pos(self, u, v):
        a = -u/self.R; ca, sa = math.cos(a), math.sin(a)
        nx, ny = ca/self.ax, sa/self.ay; k = math.hypot(nx, ny); nx, ny = nx/k, ny/k
        t = v*math.pi/4; s, c = math.sin(t), math.cos(t)
        o, z = math.copysign(abs(s)**self.e, s)*self.w, math.copysign(abs(c)**self.e, c)*self.h
        return np.array([self.cx + self.ax*ca + nx*o, self.ay*sa + ny*o, z])
    def u(self, deg): return -self.R*rad(deg)
class Placed(Skin):
    """A skin moved and turned to stand somewhere else (its own +X pointing `yaw` degrees outboard of the bow)."""
    def __init__(self, skin, x, y, z, yaw): self.s, self.o, self.c, self.k = skin, np.array([x, y, z]), math.cos(rad(yaw)), math.sin(rad(yaw)); self.x0, self.x1, self.n = skin.x0, skin.x1, skin.n
    def pos(self, u, v): p = self.s.pos(u, v); return self.o + np.array([p[0]*self.c - p[1]*self.k, p[0]*self.k + p[1]*self.c, p[2]])
# ───────────────────────── the ship's lines (half sections, crest to keel)
keep = Keeled([
    ( 24.4, (0, .06), (.04, .05), (.08, .00), (.10,-.08), (.06,-.18), (0,-.20)),
    ( 22.0, (0, .74), (.60, .64), (1.24, .24), (1.54,-.10), (.92,-.70), (0,-.88)),
    ( 19.4, (0, 1.32), (1.28, 1.14), (2.56, .48), (3.12,-.08), (1.84,-1.16), (0,-1.44)),
    ( 17.0, (0, 1.70), (1.80, 1.48), (3.70, .70), (4.50,-.06), (2.56,-1.42), (0,-1.78)),
    ( 16.3, (0, 1.78), (1.50, 1.58), (2.60, .84), (3.02, .00), (1.96,-1.44), (0,-1.80)),
    ( 15.4, (0, 1.78), (1.20, 1.58), (1.98, .88), (2.28, .02), (1.62,-1.38), (0,-1.76)),
    ( 11.0, (0, 1.76), (1.04, 1.56), (1.68, .86), (1.92, .04), (1.44,-1.30), (0,-1.68)),
    (  7.4, (0, 1.92), (1.16, 1.70), (1.96, .96), (2.26, .04), (1.66,-1.40), (0,-1.80)),
    (  4.0, (0, 1.86), (1.02, 1.64), (1.62, .92), (1.86, .04), (1.42,-1.36), (0,-1.76)),
    ( -5.0, (0, 1.96), (1.04, 1.74), (1.66, .98), (1.90, .04), (1.46,-1.42), (0,-1.84)),
    (-10.0, (0, 2.20), (1.24, 1.94), (2.08, 1.08), (2.40, .04), (1.80,-1.54), (0,-2.00)),
    (-15.0, (0, 2.40), (1.46, 2.12), (2.46, 1.18), (2.82, .04), (2.10,-1.64), (0,-2.12)),
    (-16.8, (0, 2.42), (1.80, 2.14), (3.36, 1.20), (4.06, .02), (2.76,-1.66), (0,-2.14)),
    (-20.0, (0, 2.16), (1.94, 1.92), (3.62, 1.10), (4.28, .00), (2.96,-1.52), (0,-1.94)),
    (-22.4, (0, 1.72), (1.80, 1.54), (3.20, .90), (3.70, .00), (2.66,-1.26), (0,-1.58))], soft=.65)
citadel = Keeled([
    ( -5.0, (0, 1.90), (.30, 1.89), (.52, 1.84), (.66, 1.50)), ( -6.2, (0, 2.90), (.92, 2.82), (1.40, 2.46), (1.64, 1.50)),
    ( -8.0, (0, 3.54), (1.20, 3.42), (1.82, 2.86), (2.10, 1.50)), (-11.4, (0, 3.78), (1.28, 3.64), (1.94, 3.02), (2.30, 1.55)),
    (-14.6, (0, 3.36), (1.10, 3.24), (1.74, 2.76), (2.22, 1.60)), (-18.4, (0, 2.10), (.46, 2.07), (.84, 1.98), (1.20, 1.60))], soft=.7)
crown = Keeled([
    ( -8.0, (0, 3.50), (.20, 3.49), (.36, 3.44), (.46, 3.05)), ( -8.9, (0, 4.42), (.62, 4.34), (.96, 4.02), (1.14, 3.05)),
    (-10.1, (0, 5.34), (.80, 5.22), (1.22, 4.66), (1.40, 3.05)), (-11.6, (0, 5.66), (.80, 5.54), (1.24, 4.88), (1.46, 3.05)),
    (-13.4, (0, 5.26), (.64, 5.15), (1.08, 4.58), (1.38, 3.00)), (-16.0, (0, 3.30), (.24, 3.27), (.46, 3.16), (.68, 2.60))], soft=.8)
crypt = Keeled([
    (  5.4, (0,-1.60), (.10,-1.60), (.16,-1.70), (.10,-1.84), (0,-1.90)), (  2.6, (0,-1.60), (.70,-1.62), (1.02,-2.00), (.62,-2.70), (0,-2.96)),
    ( -4.0, (0,-1.60), (1.00,-1.62), (1.42,-2.16), (.86,-3.24), (0,-3.60)), (-11.0, (0,-1.70), (1.06,-1.72), (1.50,-2.24), (.90,-3.20), (0,-3.54)),
    (-17.6, (0,-1.70), (.40,-1.70), (.60,-1.94), (.36,-2.30), (0,-2.44))], soft=.65)
ring = Ring(-2.0, 9.4, 7.55, 1.32, .92, .72)
arrow = Keeled([   # a gun platform on the ring: the plan of a star fort's bastion
    ( 2.35, (0, .16), (.06, .15), (.10, .08), (.12, .00), (.08,-.12), (0,-.16)), ( 1.5, (0, .74), (.50, .66), (.96, .36), (1.16, .00), (.74,-.52), (0,-.68)),
    (  .3, (0, 1.12), (.96, 1.00), (1.70, .54), (1.98, .00), (1.26,-.82), (0,-1.04)), (-.5, (0, 1.18), (.94, 1.06), (1.60, .58), (1.84, .00), (1.20,-.86), (0,-1.08)),
    (-1.3, (0, 1.10), (.60, 1.00), (.96, .56), (1.08, .00), (.80,-.78), (0,-1.00))], soft=.6)
def on_ring(deg): p = ring.pos(ring.u(deg), 2); return p
FORTS = []
for deg in (40, 140):
    p = on_ring(deg); q = ring.pos(ring.u(deg), 6); yaw = math.degrees(math.atan2(p[1]-q[1], p[0]-q[0])); FORTS.append(Placed(arrow, p[0]*.93 + q[0]*.07, p[1]*.93 + q[1]*.07, 0, yaw))

# ───────────────────────── pressure hull
class Local(Skin):   # the far half of a gun platform, wound like the near one
    def __init__(self, f): self.f, self.x0, self.x1, self.n = f, f.x0, f.x1, f.n
    def pos(self, u, v): p = self.f.s.pos(u, self.n - v); return self.f.o + np.array([p[0]*self.f.c + p[1]*self.f.k, p[0]*self.f.k - p[1]*self.f.c, p[2]])
HALVES = [h for f in FORTS for h in (f, Local(f))]
for s in (1, -1):
    shell(keep, 'darksteel', 36, 2, s); shell(citadel, 'darksteel', 12, 2, s); shell(crown, 'darksteel', 11, 2, s); shell(crypt, 'gunmetal', 11, 1, s)
    shell(ring, 'darksteel', 46, 1, s, caps=False)
    for h in HALVES: shell(h, 'darksteel', 8, 1, s)

# ───────────────────────── armour
def keep_paint(u, v):
    if u > 18.2: return TEAM                       # the spearhead
    if -20.4 < u < -17.6 and v < 3: return TEAM    # the stern quarters
    return BARE if v > 3.95 else SILVER
inwell = lambda u, v: 2 < v < 3 and -9.0 < u < 4.6  # the keep's sides inside the wells: launch works
clad(keep, [
    (0.07, 0.985, 23.8, -22.2, 1.4, 2.6, -.40), (1.015, 1.985, 23.6, -22.2, 1.3, 2.3, .42), (2.015, 2.98, 23.6, -22.2, 1.2, 2.1, .30),
    (3.015, 3.985, 23.4, -22.2, 1.5, 2.6, -.40), (4.015, 4.96, 23.2, -22.2, 1.8, 3.0, .30)], 131, keep_paint, inwell)
clad(citadel, [(0.05, 0.985, -5.4, -8.2, 1.0, 1.6, -.1), (1.015, 1.98, -5.5, -17.6, 1.1, 1.9, .28), (2.02, 2.90, -5.4, -17.8, 1.2, 2.1, -.20), (0.05, 0.985, -15.3, -17.8, 1.0, 1.6, -.1)], 132, lambda u, v: SILVER)
clad(crown, [(0.05, 0.985, -10.9, -15.6, 1.0, 1.6, -.22), (1.015, 1.98, -10.7, -15.6, .9, 1.5, .26), (2.02, 2.90, -8.3, -15.6, 1.0, 1.7, .16)], 133, lambda u, v: TEAM if v < 1 else SILVER)
clad(crown, [(0.05, 0.985, -8.15, -9.18, .9, 1.3, 0), (1.015, 1.98, -8.2, -9.2, .9, 1.3, .08)], 134, lambda u, v: SILVER)
clad(crypt, [(1.02, 1.98, 5.0, -17.2, 1.4, 2.4, .28), (2.02, 2.98, 5.0, -17.2, 1.4, 2.4, -.28), (3.02, 3.95, 5.0, -17.2, 1.6, 2.8, .24)], 135, lambda u, v: BARE if v > 2 else SILVER)
def ring_paint(u, v):
    d = math.degrees(-u/ring.R)
    return TEAM if 76 < d < 104 and not 3.4 < v < 5 else BARE if 3.4 < v < 5 else SILVER
clad(ring, [
    (0.03, 0.97, ring.u(12), ring.u(168), 1.4, 2.4, -.30), (1.01, 1.80, ring.u(12), ring.u(168), 1.3, 2.2, .28), (2.55, 3.40, ring.u(12), ring.u(168), 1.3, 2.2, -.28),
    (3.44, 4.80, ring.u(12), ring.u(168), 1.6, 2.6, .28), (7.03, 7.97, ring.u(14), ring.u(166), 1.3, 2.2, .24)], 136, ring_paint)
for i, h in enumerate(HALVES):
    clad(h, [(0.06, 0.98, 2.1, -1.1, .9, 1.5, -.1), (1.02, 1.98, 2.1, -1.1, .9, 1.4, .1), (2.02, 2.98, 2.1, -1.1, .9, 1.4, .1), (3.02, 3.98, 2.0, -1.1, 1.0, 1.6, -.1)], 137 + i, lambda u, v: TEAM if u > .9 else SILVER)

# ───────────────────────── the launch ring: fields across the wells, emitters round the wall, lights
def well(deg):
    """The two edges of the well at an angle round the ring: on the keep, and on the ring's inner wall."""
    q = ring.pos(ring.u(deg), 6); return np.array([q[0], keep.pos(q[0], 3)[1], .0]), np.array([q[0], q[1], .0])
A = np.linspace(24, 156, 34)
for s in (1, -1):
    G = [[a + (b-a)*t for t in (0, .5, 1)] for a, b in map(well, A)]
    emit('field', [(*(p*np.array([1, s, 1])),) for row in G for p in row], grid_faces(len(G), 3, s > 0))
    run('conduit', ring, [(ring.u(d), 5.62) for d in range(16, 166, 6)], s, .045, .05); run('conduit', ring, [(ring.u(d), 6.38) for d in range(16, 166, 6)], s, .045, .05)
    for d in range(18, 163, 6): block('hull_trim', frame(ring, ring.u(d), 6.0, s, .0), .30, .62, .16, .7); lamp('conduit', frame(ring, ring.u(d), 6.0, s, .165), .16, .40)
    for i, d in enumerate(range(16, 165, 2)):                                  # approach lights round the top and bottom rims
        for v in (6.86, 5.14): lamp('light_white' if i % 3 else 'beacon', frame(ring, ring.u(d), v, s, .05), .10, .16)
    run('copper', ring, [(ring.u(d), 1.92) for d in range(14, 168, 7)], s, .06, .05); run('steel', ring, [(ring.u(d), 2.36) for d in range(14, 168, 7)], s, .05, .05)
    run('conduit', ring, [(ring.u(d), 2.14) for d in range(14, 168, 7)], s, .05, .05)
    for d in range(16, 166, 10): run('hull_trim', ring, [(ring.u(d), 1.78), (ring.u(d), 2.15), (ring.u(d), 2.58)], s, .10, .08)
    # the keep's side of the wells: rails, lamps and tractor emitters
    for v, m, q in ((2.10, 'steel', .05), (2.90, 'copper', .05)): run(m, keep, [(4.6, v), (0, v), (-5, v), (-9.0, v)], s, q, .06)
    run('conduit', keep, [(4.5, 2.5), (0, 2.5), (-5, 2.5), (-8.9, 2.5)], s, .045, .07)
    for u in np.linspace(3.8, -8.2, 11): block('hull_trim', frame(keep, u, 2.5, s), .34, .70, .16, .7); lamp('conduit', frame(keep, u, 2.5, s, .165), .18, .44)
    # buttresses where the ring meets the keep
    for d, x in ((13, 6.9), (167, -10.9)):
        a, b = keep.pos(x, 3.0), ring.pos(ring.u(d + (12 if d < 90 else -12)), 6.0)
        blade([((x+1.0, a[1]-.4, 0), 2.2, .9, (0, 1)), ((x+.9, (a[1]+b[1])/2, 0), 1.7, .7, (0, 1)), ((b[0]+.9, b[1]+.3, 0), 1.8, .8, (0, 1))], s, [(0, 2, SILVER)], n=6)
machinery(keep, -8.8, 4.4, 2.05, 2.35, 40, 141); machinery(keep, -8.8, 4.4, 2.65, 2.95, 34, 142); machinery(keep, 8.6, 21.5, 0, .06, 18, 143)
machinery(ring, ring.u(164), ring.u(16), 1.86, 2.44, 70, 144)

# ───────────────────────── the bridge
for s in (1, -1):
    sheet('glass', lambda u, v: crown.at(u, v, s, .035), np.linspace(-10.42, -9.42, 6), np.linspace(0, 2.02, 9), s)
    for u in (-10.50, -9.34): run('hull_trim', crown, [(u, 0), (u, .5), (u, 1), (u, 1.5), (u, 2.06)], s, .065, .03)
    for v in (.02, .4, .8, 1.2, 1.6, 2.06): run('hull_trim', crown, [(-10.5, v), (-9.9, v), (-9.34, v)], s, .026, .045)
    run('bridge_glow', crown, [(-10.1, .04), (-10.1, .5), (-10.1, 1), (-10.1, 1.5), (-10.1, 1.96)], s, .016, .035)
    # an admiral's gallery along the front of the lower tier
    sheet('glass', lambda u, v: citadel.at(u, v, s, .075), np.linspace(-7.3, -6.75, 4), np.linspace(0, 1.95, 8), s)
    for v in (.02, .4, .8, 1.2, 1.6, 2.0): run('hull_trim', citadel, [(-7.36, v), (-6.69, v)], s, .024, .085)
    run('bridge_glow', citadel, [(-7.05, .02), (-7.05, .65), (-7.05, 1.3), (-7.05, 1.9)], s, .014, .08)
    for u in (-7.36, -6.69): run('hull_trim', citadel, [(u, 0), (u, .65), (u, 1.3), (u, 2.0)], s, .055, .07)

# ───────────────────────── barbs on the spearhead, spires, stern fins, radiators
for s in (1, -1):
    blade([((18.3, 3.5, -.06), 3.2, .62, (0, 1)), ((16.9, 4.7, -.06), 2.2, .36, (0, 1)), ((14.6, 5.5, -.06), .6, .07, (0, 1))], s, [(0, 2, TEAM)], n=7)
V = [(0, 1.2, SILVER), (1.2, 1.45, TEAM), (1.45, 1.6, SILVER), (1.6, 3, TEAM)]
for s in (1, -1):
    blade([((-12.2, 1.92, 2.3), 3.6, .44, (1, 0)), ((-13.0, 2.04, 4.2), 2.5, .30, (1, 0)), ((-13.9, 2.12, 5.9), 1.5, .18, (1, 0)), ((-14.9, 2.16, 7.3), .5, .06, (1, 0))], s, V)
    blade([((-17.4, 3.9, .15), 4.6, .50, (-.3, .95)), ((-19.0, 5.3, .60), 3.3, .32, (-.3, .95)), ((-20.8, 6.5, .95), 2.1, .20, (-.3, .95)), ((-22.6, 7.4, 1.15), .8, .07, (-.2, .97))], s, V)
    blade([((-14.4, 1.0, -2.4), 5.2, .46, (.96, .25)), ((-16.4, 1.35, -3.9), 3.6, .30, (.96, .25)), ((-19.0, 1.6, -5.0), 1.2, .09, (.96, .25))], s, [(0, 1.1, SILVER), (1.1, 2, TEAM)])
    for i in range(13): block('copper', frame(keep, -18.2 - .22*i, .72, s, .07), .07, 1.25, .12, .9)
    for i in range(10): block('darksteel', frame(citadel, -12.4 - .24*i, 1.5, s, .07), .07, .62, .11, .9)

# ───────────────────────── lit decks
for v in (1.35, 1.55): windows(keep, 7.6, 18.6, v, .078); windows(keep, -17.2, -10.4, v, .078)
windows(keep, 9.2, 16.0, 2.45, .078); windows(keep, 9.2, 16.0, 2.62, .078, fill=.55); windows(keep, -21.8, -11.4, 2.40, .078)
for v in (1.25, 1.45, 1.65): windows(citadel, -16.6, -7.6, v, .075)
for v in (2.25, 2.50): windows(citadel, -17.0, -5.9, v, .075)
for v in (1.25, 1.50, 1.75): windows(crown, -14.8, -10.9, v, .075)
windows(crown, -14.8, -8.8, 2.30, .075); windows(crown, -14.8, -8.8, 2.55, .075); windows(crypt, -15.6, 3.8, 1.5, .072); windows(crypt, -14.6, 3.0, 2.45, .072, fill=.5)
windows(ring, ring.u(162), ring.u(18), 1.50, .078, step=.15); windows(ring, ring.u(162), ring.u(18), 2.85, .078, step=.17, fill=.6)

# ───────────────────────── the kits
for k in KITS: load_kit(k)
put('siege', frame(keep, 17.6, 0, 1, .10), 1.0)
block('hull_trim', frame(keep, 12.7, 0, 1, .0), 3.6, 2.0, .80, .82); put('siege', fixed(12.7, 0, 2.56), 1.0)
put('siege', frame(keep, -19.2, 0, 1, .12, math.pi), .90)
for s in (1, -1):
    for f, y in zip(FORTS, (30, 62)):                                          # the ring's gun platforms, and turrets between them
        put('big', frame(f, .35, 0, s, .10, rad(y)), 1.12)
    for d, y in ((70, 14), (110, 30)): put('big', frame(ring, ring.u(d), .75, s, .10, rad(y)), 1.02)
    for d in (62, 78, 102, 118): put('culv', frame(ring, ring.u(d), 2.14, s, -.16), .85)
    put('ion', frame(ring, ring.u(90), .75, s, .10, rad(24)), 1.25); put('ion', frame(keep, -20.8, 1.4, s, .10, rad(165)), 1.15); put('ion', frame(keep, 19.9, 1.15, s, .10, rad(6)), 1.2)
    put('lance', fixed(18.6, 1.05*s, -1.75), 1.15)
    put('aegis', frame(keep, 14.6, 1.35, s, .06), .62); put('aegis', frame(ring, ring.u(23), .2, s, .06), .95); put('aegis', frame(ring, ring.u(157), .2, s, .06), .95)
    for u, v in ((9.6, 1.1), (-16.4, 1.15), (6.6, 3.3)): put('pd', frame(keep, u, v, s, .08, rad(8)), 1.1)
    put('pd', frame(crypt, -1, 2.5, s, .07), 1.1)
    put('dock', frame(keep, 13.2, 2.5, s, .08), 1.1); put('dock', frame(keep, -13.4, 2.5, s, .08), 1.2)
    put('dish', frame(crown, -13.6, .8, s, .06, rad(30)), 1.2); put('dish', frame(crypt, -13.0, 2.6, s, .06), 1.1); put('mast', frame(crown, -11.8, .5, s, .05), 1.1)
    for i in range(7): put('pod', frame(keep, 10.2 + .32*i, 1.12, s, .08)); put('pod', frame(citadel, -9.6 - .32*i, 1.12, s, .08))
    put('rcs', frame(keep, 22.0, 2.1, s, .08), 1.1); put('rcs', frame(keep, -21.6, 2.1, s, .08), 1.2)
    put('eng', fixed(-22.35, 2.34*s, .02), 1.62)
put('eng', fixed(-22.35, 0, .10), 1.90)

for s, m in ((1, 'nav_red'), (-1, 'nav_green')):
    bulb(m, (-23.45, 7.42*s, 1.17), .07); bulb(m, ring.at(ring.u(90), 2, s, .20), .07); bulb(m, (14.0, 5.51*s, -.06), .06)
    bulb('beacon', (-15.42, 2.17*s, 7.34), .06); bulb('light_white', (-20.25, 1.61*s, -5.02), .06)

save('bastion', OUT)
