import { describe, expect, it } from 'vitest';
import { HIGH_GROUND, LOW, GROUND_GEAR, TRAINING, PERKS, abilitiesOf, REACTOR, STATION, SQUAD, STRIKE, TEAM, HOLD, autoGround, groundReport, inStrike, CLASSES, LOOKS, MAPS, makeMap, applyGround, blocked, cell, clear, coverFrom, createGroundGame, groundDecide, inBlast, isFree, key, same, sees, shotAt, targetsOf, unitOf, walk, canStop, type GroundState, type Piece, shotFrom } from '../src';

/** An empty field with the pieces given, one of ours (a1..a4) and two enemies (e1, e2) in play. */
const field = (pieces: [number, number, boolean][] = [], seed = 1): GroundState => {
  const s = createGroundGame({ seed });
  s.pieces = pieces.map(([x, y, high], i): Piece => ({ id: `p${i}`, x, y, w: 1, h: 1, high, soft: true, look: high ? 'stack' : 'crates' }));
  s.units = s.units.filter((u) => u.side === 'p1' || u.id === 'e1' || u.id === 'e2');
  put(s, 'a1', 5, 5); put(s, 'a2', 0, 0); put(s, 'a3', 1, 0); put(s, 'a4', 2, 0); put(s, 'e1', 5, 11); put(s, 'e2', 23, 31);
  for (const u of s.units) u.awake = true;
  return s;
};
const put = (s: GroundState, id: string, x: number, y: number) => Object.assign(unitOf(s, id), { x, y });
const kinds = (s: GroundState) => s.log.map((e) => e.type);

describe('ground mission', () => {
  it.each(MAPS)('$id is a sound map: nobody starts in a wall or in sight, and the reactor and the way out can be reached', (map) => {
    for (let seed = 0; seed < 100; seed++) {
      const s = createGroundGame({ seed, map });
      for (const u of s.units) expect(isFree(s, u, u), `${u.id} ${u.x},${u.y}`).toBe(true);
      expect(new Set(s.units.map(key)).size).toBe(s.units.length);
      expect(s.units.filter((u) => u.side === 'p2' && s.units.some((a) => a.side === 'p1' && sees(s, a, u))), `seed ${seed}`).toEqual([]);
    }
    const s = createGroundGame({ seed: 1, map }), bare = { ...s, units: [] }, w = walk(bare, s.units[0], 200);
    const reach = (t: { x: number; y: number }) => canStop(w.get(key(t)));
    // The computer heads for the tile just south of the reactor.
    expect(reach({ x: map.reactor.x, y: map.reactor.y - 1 })).toBe(true);
    for (const t of [...map.evac, ...map.drops, ...map.starts, ...map.pods.flatMap((p) => [p.at, p.walk])]) {
      expect(cell(s, t.x, t.y), `${t.x},${t.y}`).toBe(0);
      expect(reach(t) || (t.x === s.units[0].x && t.y === s.units[0].y), `${t.x},${t.y}`).toBe(true);
    }
  });
  it('pieces sit on the map, never on each other, and each look is as strong as its kind', () => {
    expect(new Set(MAPS.map((m) => m.id)).size).toBe(MAPS.length);
    for (const map of MAPS) {
      const used = new Set<number>();
      for (const p of map.pieces) {
        expect({ high: p.high, soft: p.soft }, p.id).toEqual(LOOKS[p.look]);
        for (let x = p.x; x < p.x + p.w; x++) for (let y = p.y; y < p.y + p.h; y++) {
          expect(x >= 0 && y >= 0 && x < map.w && y < map.h, p.id).toBe(true);
          expect(used.has(key({ x, y })), `${map.id} ${p.id}`).toBe(false);
          used.add(key({ x, y }));
        }
      }
    }
  });
  it('no single doorway on the station can shut the team out of the reactor or the way out', () => {
    const map = MAPS.find((m) => m.id === 'station')!, s = createGroundGame({ seed: 1, map });
    const wall = (x: number, y: number) => map.pieces.some((p) => p.look === 'wall' && x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);
    // A doorway: one or two open tiles in a line, with wall at both ends.
    const doors: { x: number; y: number }[][] = [];
    for (const [dx, dy] of [[1, 0], [0, 1]]) for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) if (wall(x, y)) for (const n of [1, 2]) {
      const gap = Array.from({ length: n }, (_, i) => ({ x: x + dx * (i + 1), y: y + dy * (i + 1) }));
      if (gap.every((t) => !wall(t.x, t.y)) && wall(x + dx * (n + 1), y + dy * (n + 1))) doors.push(gap);
    }
    expect(doors.length).toBeGreaterThan(10);
    for (const door of doors) {
      const shut = { ...s, units: [], pieces: [...s.pieces, ...door.map((t, i): Piece => ({ id: `shut${i}`, ...t, w: 1, h: 1, high: true, soft: false, look: 'wall' }))] };
      const ways = walk(shut, s.units[0], 200);
      for (const t of [{ x: map.reactor.x, y: map.reactor.y - 1 }, ...map.evac]) expect(ways.has(key(t)), `${door[0].x},${door[0].y} shut: ${t.x},${t.y}`).toBe(true);
    }
  });
  it.each(MAPS)('makes a new and fair $id every time: nobody in a wall or in sight, everything in reach, and no one doorway that shuts the team out', (base) => {
    const looks = new Set<string>(); let roofs = 0;
    for (let seed = 0; seed < 60; seed++) {
      const map = makeMap(base.id, seed), s = createGroundGame({ seed, map }), why = `seed ${seed}`;
      expect(map, why).not.toBe(base); looks.add(JSON.stringify(map.pieces));
      const used = new Set<number>();
      for (const p of map.pieces) { expect({ high: p.high, soft: p.soft }).toEqual(LOOKS[p.look]); if (p.on) { expect(map.pieces.some((q) => q.look === 'roof' && p.x >= q.x && p.y >= q.y && p.x < q.x + q.w && p.y < q.y + q.h)).toBe(true); continue; } if (p.look === 'ladder') { const d = [[1, 0], [-1, 0], [0, 1], [0, -1]][p.up!]; expect(map.pieces.some((q) => q.look === 'roof' && p.x + d[0] >= q.x && p.y + d[1] >= q.y && p.x + d[0] < q.x + q.w && p.y + d[1] < q.y + q.h), `${why} ${p.id}`).toBe(true); } for (let x = p.x; x < p.x + p.w; x++) for (let y = p.y; y < p.y + p.h; y++) { expect(x >= 0 && y >= 0 && x < map.w && y < map.h && !used.has(key({ x, y })), `${why} ${p.id}`).toBe(true); used.add(key({ x, y })); } }
      for (const u of s.units) expect(isFree(s, u, u), `${why} ${u.id}`).toBe(true);
      expect(s.units.filter((u) => u.side === 'p2' && s.units.some((a) => a.side === 'p1' && sees(s, a, u))), why).toEqual([]);
      expect(map.pods.flatMap((p) => p.cls).sort()).toEqual(base.pods.flatMap((p) => p.cls).sort());
      roofs += map.pieces.some((p) => p.look === 'roof') ? 1 : 0;
      const front = { x: map.reactor.x, y: map.reactor.y - 1 }, must = [front, ...map.evac, ...map.drops, ...map.pods.flatMap((p) => [p.at, p.walk])], ways = walk({ ...s, units: [] }, s.units[0], 200);
      for (const t of must) expect(canStop(ways.get(key(t))), `${why} ${t.x},${t.y}`).toBe(true);
      // Any one tile held, and there is still a way: a sample of them, as there are many.
      for (let x = seed % 7; x < map.w; x += 7) for (let y = 4; y < map.h; y += 3) if (!cell(s, x, y) && !must.some((t) => t.x === x && t.y === y)) expect(walk({ ...s, units: [], pieces: [...s.pieces, { id: 'shut', x, y, w: 1, h: 1, high: true, soft: false, look: 'wall' }] }, s.units[0], 200).has(key(front)), `${why} ${x},${y} shut`).toBe(true);
    }
    expect(looks.size).toBe(60); expect(roofs).toBeGreaterThan(45);
    expect(makeMap(base.id, 5)).toEqual(makeMap(base.id, 5));
  }, 20000);
  it('cover works only on the side the fire comes from', () => {
    const s = field([[5, 10, false]]);
    expect(coverFrom(s, { x: 5, y: 11 }, { x: 5, y: 5 })).toBe(1);
    expect(coverFrom(s, { x: 5, y: 11 }, { x: 11, y: 11 })).toBe(0);
    const front = shotAt(s, unitOf(s, 'a2'), unitOf(s, 'e1'), { from: { x: 5, y: 4 } })!, side = shotAt(s, unitOf(s, 'a2'), unitOf(s, 'e1'), { from: { x: 12, y: 11 } })!;
    // Half cover is worth 25, and standing in the open costs 12 more; both ranges are the same 7 tiles.
    expect(side.chance - front.chance).toBe(37);
    expect(side.flanked && side.crit > front.crit).toBe(true);
  });
  it('high pieces block sight, but a soldier beside one leans round it', () => {
    const s = field([[5, 8, true], [4, 8, true], [6, 8, true]]);
    expect(sees(s, { x: 5, y: 4 }, { x: 5, y: 12 })).toBe(false);
    expect(sees(field([[5, 8, true]]), { x: 5, y: 7 }, { x: 5, y: 14 })).toBe(true);
    expect(sees(field([[5, 8, true]]), { x: 5, y: 14 }, { x: 5, y: 7 })).toBe(true);
  });
  it('no shot goes through a wall: only one side leans, and only round a real corner', () => {
    // Deep behind a long wall there is nowhere to lean.
    const wall = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((x): [number, number, boolean] => [x, 8, true]);
    expect(sees(field(wall), { x: 5, y: 7 }, { x: 5, y: 9 })).toBe(false);
    // Two walls that touch at a corner leave no gap.
    expect(sees(field([[5, 8, true], [6, 7, true]]), { x: 5, y: 7 }, { x: 6, y: 8 })).toBe(false);
    for (const map of MAPS) {
      let s = createGroundGame({ seed: 5, map });
      for (let i = 0; i < 400 && !s.over; i++) {
        const was = structuredClone(s);
        s = applyGround(s, groundDecide(s));
        // Cover a blast has just destroyed no longer stops what follows it.
        for (const e of s.log) if (e.type === 'blast') was.pieces = was.pieces.filter((p) => !e.broken.includes(p.id));
        else if (e.type === 'shot') {
          const a = e.units.find((u) => u.id === e.id)!, b = e.units.find((u) => u.id === e.target)!;
          expect(clear(was, e.from, e.to)).toBe(true);
          expect(same(e.from, a) || same(e.to, b)).toBe(true);
        }
      }
    }
  });
  it('a wall shields those behind it from a blast', () => {
    const s = field([[4, 8, true], [5, 8, true], [6, 8, true]]); put(s, 'e1', 5, 9);
    expect(inBlast(s, { x: 5, y: 7 }, 'grenade').map((u) => u.id)).not.toContain('e1');
    expect(inBlast(field(), { x: 5, y: 10 }, 'grenade').map((u) => u.id)).toContain('e1');
  });
  it('there are three actions: light guns fire for one, as often as there are actions, and heavy ones for two', () => {
    const s = field(); put(s, 'a4', 5, 4); unitOf(s, 'e1').hp = unitOf(s, 'e1').maxHp = 99;
    let f = s;
    for (let left = 2; left >= 0; left--) { f = applyGround(f, { type: 'shoot', unit: 'a4', target: 'e1' }); expect(unitOf(f, 'a4').ap).toBe(left); }
    expect(blocked(f, unitOf(f, 'a4'), 'shoot')).toBe('No actions left');
    put(s, 'a3', 5, 3);
    const long = applyGround(s, { type: 'shoot', unit: 'a3', target: 'e1' });
    expect(unitOf(long, 'a3').ap).toBe(1);
    expect(blocked(long, unitOf(long, 'a3'), 'shoot')).toBe('Needs 2 actions');
    expect(unitOf(applyGround(long, { type: 'move', unit: 'a3', to: { x: 6, y: 3 } }), 'a3')).toMatchObject({ x: 6, ap: 0 });
  });
  it('the long rifle hits far more often than a carbine at the same target', () => {
    const s = field([[5, 10, false]]); put(s, 'a3', 5, 3); put(s, 'a4', 5, 3);
    expect(shotAt(s, unitOf(s, 'a3'), unitOf(s, 'e1'))!.chance - shotAt(s, unitOf(s, 'a4'), unitOf(s, 'e1'))!.chance).toBeGreaterThanOrEqual(30);
  });
  it('a move costs an action for each stride, and run and gun gives one more', () => {
    const s = field(), go = (x: number, y: number) => unitOf(applyGround(s, { type: 'move', unit: 'a1', to: { x, y } }), 'a1').ap;
    expect([go(8, 5), go(16, 5), go(22, 5)]).toEqual([2, 1, 0]);
    const r = applyGround(s, { type: 'rungun', unit: 'a1' });
    expect(unitOf(r, 'a1').ap).toBe(4);
    expect(blocked(r, unitOf(r, 'a1'), 'rungun')).toMatch('Ready in');
    expect(() => applyGround(s, { type: 'move', unit: 'a1', to: { x: 5, y: 31 } })).toThrow('out of reach');
  });
  it('a finishing shot kills an enemy brought to a third of their health, for no action, if the sharpshooter can see them', () => {
    const s = field(); put(s, 'a3', 5, 3); Object.assign(unitOf(s, 'e1'), { hp: 5, maxHp: 9 });
    // The grenade does 3, which leaves 2 of 9.
    const f = applyGround(s, { type: 'grenade', unit: 'a1', at: { x: 5, y: 11 } });
    expect(f.log.find((e) => e.type === 'shot')).toMatchObject({ id: 'a3', target: 'e1', how: 'finish', damage: 2 });
    expect([unitOf(f, 'e1').status, unitOf(f, 'a3').ap, unitOf(f, 'a3').kills]).toEqual(['dead', 3, 1]);
    unitOf(s, 'e1').hp = 7;
    expect(kinds(applyGround(s, { type: 'grenade', unit: 'a1', at: { x: 5, y: 11 } }))).not.toContain('shot');
    unitOf(s, 'e1').hp = 5; s.pieces = [2, 3, 4, 5, 6, 7, 8].map((x, i) => ({ id: `w${i}`, x, y: 9, w: 1, h: 1, high: true, soft: false, look: 'wall' }));
    expect(kinds(applyGround(s, { type: 'grenade', unit: 'a1', at: { x: 5, y: 11 } }))).not.toContain('shot');
  });
  it('momentum: a kill on their own turn gives the assault an action back, once a turn', () => {
    let s = field(); for (const [id, x] of [['e1', 5], ['e2', 6]] as const) Object.assign(put(s, id, x, 7), { hp: 1, maxHp: 9 });
    unitOf(s, 'a3').perks = [];
    const kill = (id: string) => { for (let i = 0; i < 40 && unitOf(s, id).status === 'up'; i++) { const t = structuredClone(s); t.rng = i; const n = applyGround(t, { type: 'shoot', unit: 'a1', target: id }); if (unitOf(n, id).status === 'dead') s = n; } };
    kill('e1'); expect(unitOf(s, 'a1').ap).toBe(3); expect(kinds(s)).toContain('perk');
    kill('e2'); expect(unitOf(s, 'a1').ap).toBe(2);
  });
  it('covering fire: the heavy answers one shot at a teammate each round, but not one at themselves', () => {
    const s = field(); put(s, 'a2', 7, 5); s.turn = 'p2'; unitOf(s, 'e1').ap = 3; unitOf(s, 'e1').hp = unitOf(s, 'e1').maxHp = 90; unitOf(s, 'a1').hp = 90;
    const at = (n: GroundState) => n.log.filter((e) => e.type === 'shot').map((e) => (e.type === 'shot' ? `${e.id} ${e.how}` : ''));
    const one = applyGround(s, { type: 'shoot', unit: 'e1', target: 'a1' });
    expect(at(one)).toEqual(['e1 shot', 'a2 cover']);
    expect(at(applyGround(one, { type: 'shoot', unit: 'e1', target: 'a1' }))).toEqual(['e1 shot']);
    expect(at(applyGround(s, { type: 'shoot', unit: 'e1', target: 'a2' }))).toEqual(['e1 shot']);
    s.pieces = [5, 6, 7, 8, 9].map((x, i) => ({ id: `w${i}`, x, y: 6, w: 1, h: 1, high: true, soft: false, look: 'wall' }));
    put(s, 'a1', 2, 10); expect(at(applyGround(s, { type: 'shoot', unit: 'e1', target: 'a1' }))).toEqual(['e1 shot']);
    expect(unitOf(applyGround(applyGround(one, { type: 'endTurn' }), { type: 'endTurn' }), 'a2').spent).toEqual([]);
  });
  it('someone just revived is harder to hit until their next turn', () => {
    const s = field(); put(s, 'a4', 5, 4); Object.assign(put(s, 'a2', 6, 4), { status: 'down', hp: 0, bleed: 1 });
    let r = applyGround(s, { type: 'revive', unit: 'a4', target: 'a2' });
    const odds = (x: typeof r) => shotAt(x, unitOf(x, 'e1'), unitOf(x, 'a2'))!, plain = structuredClone(r); unitOf(plain, 'a2').low = false;
    expect(odds(r).why).toContainEqual(['Just revived', LOW]);
    expect(odds(r).chance).toBe(Math.max(1, plain && odds(plain).why.reduce((n, x) => n + x[1], 0) + LOW));
    expect(odds(r).crit).toBeLessThan(odds(plain).crit);
    r = applyGround(r, { type: 'endTurn' }); expect(unitOf(r, 'a2').low).toBe(true);
    r = applyGround(r, { type: 'endTurn' }); if (unitOf(r, 'a2').status === 'up') expect(unitOf(r, 'a2').low).toBe(false);
  });
  it('anyone revived has one action at once, and two when the medic does it', () => {
    const s = field(); put(s, 'a3', 6, 5); put(s, 'a4', 5, 4); Object.assign(put(s, 'a2', 6, 4), { status: 'down', hp: 0, bleed: 1 });
    expect(unitOf(applyGround(s, { type: 'revive', unit: 'a4', target: 'a2' }), 'a2')).toMatchObject({ status: 'up', ap: 2 });
    expect(unitOf(applyGround(s, { type: 'revive', unit: 'a3', target: 'a2' }), 'a2')).toMatchObject({ status: 'up', ap: 1 });
  });
  it('overwatch fires once at an enemy who moves in sight', () => {
    let s = field(); put(s, 'a2', 5, 4);
    s = applyGround(applyGround(s, { type: 'overwatch', unit: 'a2' }), { type: 'endTurn' });
    s = applyGround(s, { type: 'move', unit: 'e1', to: { x: 8, y: 11 } });
    expect(s.log.filter((e) => e.type === 'shot' && e.how === 'overwatch').length).toBe(1);
    expect(unitOf(s, 'a2').overwatch).toBe(false);
  });
  /** e1 moves through the sights of a1 and a2, until a seed where the first shot does what is wanted. */
  const watched = (hit: boolean, pieces: [number, number, boolean][] = [], more: (s: GroundState) => void = () => {}) => {
    for (let seed = 1; seed < 200; seed++) {
      let s = field(pieces, seed); put(s, 'a2', 6, 5); Object.assign(unitOf(s, 'e1'), { hp: 50, maxHp: 50 }); more(s);
      for (const id of ['a1', 'a2']) s = applyGround(s, { type: 'overwatch', unit: id });
      s = applyGround(applyGround(s, { type: 'endTurn' }), { type: 'move', unit: 'e1', to: { x: 12, y: 11 } });
      if ((s.log.find((e) => e.type === 'shot') as { hit: boolean }).hit === hit) return s;
    }
    throw new Error('never');
  };
  it('a hit from overwatch ends the turn of whoever was moving, and the others keep their shots', () => {
    const s = watched(true), e = unitOf(s, 'e1');
    expect(kinds(s)).toEqual(['move', 'shot', 'stopped']);
    expect(e).toMatchObject({ ap: 0, stopped: true, x: 6, y: 11 });
    expect(unitOf(s, 'a2').overwatch).toBe(true);
    expect(() => applyGround(s, { type: 'move', unit: 'e1', to: { x: 8, y: 11 } })).toThrow();
    const next = applyGround(applyGround(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect(unitOf(next, 'e1')).toMatchObject({ ap: 3, stopped: false });
  });
  it('they dive behind cover from the shooter, and no nearer', () => {
    const s = watched(true, [[7, 11, false], [7, 9, true]]), e = unitOf(s, 'e1'), to = s.log.at(-1)!;
    expect(to).toMatchObject({ type: 'move', scamper: true });
    const hit = s.log.find((x) => x.type === 'stopped')!.units.find((u) => u.id === 'e1')!, near = (t: { x: number; y: number }) => Math.min(...['a1', 'a2'].map((id) => Math.hypot(t.x - unitOf(s, id).x, t.y - unitOf(s, id).y)));
    expect(near(e)).toBeGreaterThanOrEqual(near(hit) - 0.01);
    expect(coverFrom(s, e, unitOf(s, 'a1'))).toBeGreaterThan(0);
  });
  it('a miss does not stop them', () => {
    const s = watched(false); expect(s.log.filter((e) => e.type === 'shot').length).toBe(2);
  });
  it('nobody is stopped on top of a comrade', () => {
    const s = watched(true, [], (x) => put(x, 'e2', 6, 11)), a = unitOf(s, 'e1'), b = unitOf(s, 'e2');
    expect(a.x === b.x && a.y === b.y).toBe(false); expect(a.ap).toBe(0);
  });
  it('overwatch aims better than a shot of their own would', () => {
    const s = field(), a = unitOf(s, 'a1'), b = unitOf(s, 'e1');
    expect(shotAt(s, a, b, { how: 'overwatch' })!.chance).toBe(Math.min(100, shotAt(s, a, b)!.chance + 10));
  });
  it('overwatch needs one action whatever the gun, and ends the turn', () => {
    for (const ap of [1, 3]) for (const id of ['a3', 'a4']) {
      const s = field(); unitOf(s, id).ap = ap;
      expect(unitOf(applyGround(s, { type: 'overwatch', unit: id }), id)).toMatchObject({ ap: 0, overwatch: true });
    }
  });
  it('the chance shown for a tile is the chance they get there', () => {
    const s = field(), to = { x: 6, y: 5 }; put(s, 'a3', 5, 4); put(s, 'a4', 3, 4);
    unitOf(s, 'a4').suppressedBy = 'e1'; unitOf(s, 'e1').status = 'up';
    const e = unitOf(s, 'e1'), m = unitOf(s, 'a3'), seen = shotFrom(s, m, to, e, 1)!;
    const after = applyGround(s, { type: 'move', unit: 'a3', to });
    expect(seen).toMatchObject({ how: 'shot', now: true, chance: shotAt(after, unitOf(after, 'a3'), unitOf(after, 'e1'))!.chance });
    // The long rifle needs two actions, so with one left it is the sidearm, and with none the rifle next turn.
    const near = { x: e.x, y: e.y - 3 };
    expect(shotFrom(s, m, near, e, 2)).toMatchObject({ how: 'sidearm', now: true });
    expect(shotFrom(s, m, near, e, 3)).toMatchObject({ how: 'shot', now: false });
    const free = structuredClone(s); unitOf(free, 'a4').suppressedBy = null;
    expect(shotFrom(s, unitOf(s, 'a4'), to, e, 1)!.chance).toBe(shotFrom(free, unitOf(free, 'a4'), to, e, 1)!.chance);
  });
  it('suppression lowers aim, and fires if the target moves', () => {
    let s = field(); put(s, 'a2', 5, 4);
    const before = shotAt(s, unitOf(s, 'e1'), unitOf(s, 'a2'))!.chance;
    s = applyGround(s, { type: 'suppress', unit: 'a2', target: 'e1' });
    expect(shotAt(s, unitOf(s, 'e1'), unitOf(s, 'a2'))!.chance).toBe(before - 30);
    s = applyGround(applyGround(s, { type: 'endTurn' }), { type: 'move', unit: 'e1', to: { x: 7, y: 11 } });
    expect(s.log[0]).toMatchObject({ type: 'shot', how: 'suppress' });
  });
  it('strikes hand to hand at someone right beside them, whatever cover they have', () => {
    const s = field([[5, 5, true]]); put(s, 'a3', 4, 4); put(s, 'e1', 5, 4); unitOf(s, 'a3').perks = []; unitOf(s, 'e1').hp = unitOf(s, 'e1').maxHp = 20;
    const o = shotAt(s, unitOf(s, 'a3'), unitOf(s, 'e1'), { how: 'melee' })!;
    expect(o).toMatchObject({ chance: 100, crit: 0, min: 5, max: 7 });
    const r = applyGround(s, { type: 'melee', unit: 'a3', target: 'e1' });
    expect(r.log[0]).toMatchObject({ type: 'shot', how: 'melee', hit: true }); expect(unitOf(r, 'a3').ap).toBe(2); expect(unitOf(r, 'e1').hp).toBeLessThanOrEqual(15);
    put(s, 'e1', 6, 4); expect(targetsOf(s, unitOf(s, 'a3'), 'melee')).toEqual([]);
    put(s, 'e1', 5, 4); s.turn = 'p2'; expect(blocked(s, unitOf(s, 'e1'), 'melee')).toBe('Not theirs');
  });
  it('the long rifle and the repeater are clumsy up close, and lighter guns are not', () => {
    const s = field(); const at = (id: string, d: number) => { put(s, 'e1', 5, 1 + d); put(s, id, 5, 1); const c = shotAt(s, unitOf(s, id), unitOf(s, 'e1'))!.chance; put(s, id, 9, 1); return c; };
    put(s, 'a1', 1, 1);
    for (const id of ['a2', 'a3']) { expect(at(id, 2)).toBeLessThan(at(id, 7) - 20); expect(at(id, 1)).toBeLessThan(at(id, 2)); }
    expect(at('a4', 2)).toBeGreaterThan(at('a4', 7));
  });
  it('explosives never miss and take soft cover with them', () => {
    let s = field([[5, 10, false]]); unitOf(s, 'a3').perks = [];
    s = applyGround(s, { type: 'grenade', unit: 'a1', at: { x: 5, y: 11 } });
    expect(unitOf(s, 'e1').hp).toBe(CLASSES.trooper.hp - 3);
    expect(s.pieces).toEqual([]);
    expect(() => applyGround(s, { type: 'grenade', unit: 'a4', at: { x: 5, y: 20 } })).toThrow('out of range');
  });
  it('anyone can revive a downed soldier before the next turn ends, with half their health; after that they are dead', () => {
    let s = field(); s.units = s.units.filter((u) => u.id !== 'e1');
    put(s, 'a2', 3, 1); Object.assign(unitOf(s, 'a2'), { status: 'down', hp: 0, bleed: 1 });
    expect(unitOf(applyGround(s, { type: 'endTurn' }), 'a2').status).toBe('dead');
    put(s, 'a1', 3, 2);
    s = applyGround(s, { type: 'revive', unit: 'a1', target: 'a2' });
    expect(unitOf(s, 'a2')).toMatchObject({ status: 'up', hp: Math.ceil(CLASSES.heavy.hp / 2), ap: 1, low: true });
    expect(unitOf(s, 'a1').ap).toBe(2);
    s = applyGround(applyGround(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect(unitOf(s, 'a2')).toMatchObject({ status: 'up', ap: 3 });
  });
  it('a downed soldier can be carried out', () => {
    let s = field(); s.map = { ...s.map, evac: [{ x: 2, y: 2 }] };
    put(s, 'a2', 3, 1); Object.assign(unitOf(s, 'a2'), { status: 'down', hp: 0, bleed: 1 });
    s = applyGround(s, { type: 'carry', unit: 'a4', target: 'a2' });
    s.fuse = 3; for (const u of s.units) if (u.side === 'p1' && u.id !== 'a4' && u.id !== 'a2') u.status = 'dead';
    s = applyGround(s, { type: 'move', unit: 'a4', to: { x: 2, y: 2 } });
    expect([unitOf(s, 'a4').status, unitOf(s, 'a2').status, s.over?.won]).toEqual(['out', 'out', true]);
  });
  it('a stim pack gives health back until they run out, and a recruit can bring more slots', () => {
    const s = field(); put(s, 'a4', 5, 4); unitOf(s, 'a1').hp = 1;
    const h = applyGround(s, { type: 'heal', unit: 'a4', target: 'a1' });
    expect([unitOf(h, 'a1').hp, unitOf(h, 'a4').uses.heal]).toEqual([5, 2]);
    expect(targetsOf(s, unitOf(s, 'a1'), 'heal').map((u) => u.id)).toContain('a1');
    expect(blocked(s, unitOf(s, 'a2'), 'heal')).toBe('Not theirs');
    const more = createGroundGame({ seed: 1, team: [{ cls: 'medic', name: 'X', uses: { grenade: 3 } }] });
    expect(more.units[0].uses).toEqual({ heal: 3, grenade: 3 });
  });
  it('a group that is found runs for cover and can be shot from then on', () => {
    const s = createGroundGame({ seed: 3 });
    put(s, 'a1', 12, 7);
    const pod = s.units.filter((u) => u.pod === 0);
    pod.forEach((u, i) => put(s, u.id, 11 + i * 2, 14));
    const n = applyGround(s, { type: 'move', unit: 'a1', to: { x: 12, y: 8 } });
    expect(kinds(n)).toContain('spotted');
    expect(pod.every((u) => unitOf(n, u.id).awake)).toBe(true);
    expect(targetsOf(n, unitOf(n, 'a1'), 'shoot').length).toBeGreaterThanOrEqual(0);
  });
  it('setting the charge and reaching the way out wins at once; being there without it does nothing', () => {
    const s = createGroundGame({ seed: 4 });
    s.units = s.units.filter((u) => u.id === 'a1' || u.id === 'e8');
    put(s, 'a1', 11, 27); put(s, 'e8', 1, 31); unitOf(s, 'e8').awake = true;
    let n = applyGround(s, { type: 'plant', unit: 'a1' });
    expect(n.fuse).toBe(6);
    put(n, 'a1', 19, 4);
    n = applyGround(n, { type: 'move', unit: 'a1', to: { x: 19, y: 3 } });
    expect(n.over).toMatchObject({ won: true });
    put(s, 'a1', 19, 4);
    const early = applyGround(s, { type: 'move', unit: 'a1', to: { x: 19, y: 3 } });
    expect([early.over, blocked(early, unitOf(early, 'a1'), 'evac')]).toEqual([null, 'Set the charge first']);
  });
  describe('getting the team out', () => {
    /** The charge is set; a1 is a step from the way out, a2 wherever he is put, and one enemy is far off. */
    const team = (x: number, y: number) => { const s = createGroundGame({ seed: 4 }); s.units = s.units.filter((u) => ['a1', 'a2', 'e8'].includes(u.id)); put(s, 'a1', 19, 4); put(s, 'a2', x, y); put(s, 'e8', 1, 31); s.fuse = 3; return s; };
    const go = (s: GroundState) => applyGround(s, { type: 'move', unit: 'a1', to: { x: 19, y: 3 } });
    it('waits for the last of them, who can still fight', () => {
      let s = go(team(20, 6));
      expect([s.over, unitOf(s, 'a1').status, blocked(s, unitOf(s, 'a1'), 'evac')]).toEqual([null, 'up', 'Wait for everyone']);
      s = applyGround(s, { type: 'move', unit: 'a2', to: { x: 20, y: 3 } });
      expect([s.over?.won, groundReport(s).soldiers.map((x) => x.home)]).toEqual([true, [true, true]]);
    });
    it('does not leave anyone down elsewhere unless told to, but takes one who lies there', () => {
      const hurt = (x: number, y: number) => { const s = team(x, y); Object.assign(unitOf(s, 'a2'), { status: 'down', hp: 0, bleed: 2 }); return go(s); };
      const s = hurt(12, 12);
      expect(s.over).toBeNull();
      const n = applyGround(s, { type: 'evac', unit: 'a1' });
      expect([n.over?.won, unitOf(n, 'a2').status]).toEqual([true, 'dead']);
      expect(groundReport(hurt(20, 2)).soldiers.map((x) => x.home)).toEqual([true, true]);
    });
    it('when it blows, those at the way out are clear and the rest are lost', () => {
      let s = go(team(5, 20)); s.fuse = 1;
      s = applyGround(s, { type: 'endTurn' });
      while (!s.over && s.turn === 'p2') s = applyGround(s, { type: 'endTurn' });
      expect([s.over?.won, unitOf(s, 'a1').status, unitOf(s, 'a2').status]).toEqual([true, 'out', 'dead']);
    });
  });
  it('the computer can play both sides to the end, the same each time from a seed', () => {
    const play = (seed: number) => { let s = createGroundGame({ seed }), n = 0; while (!s.over && n++ < 1500) s = applyGround(s, groundDecide(s)); return { s, n }; };
    const a = play(11);
    expect(a.s.over).not.toBeNull();
    expect(play(11).s).toEqual(a.s);
  }, 60000);
  it.each(MAPS)('the computer finishes a mission on $id', (map) => {
    let s = createGroundGame({ seed: 5, map }), n = 0;
    while (!s.over && n++ < 1500) s = applyGround(s, groundDecide(s, s.turn === 'p1' ? 0.6 : 0.8));
    expect(s.over).not.toBeNull();
  }, 60000);
});

describe('air strikes', () => {
  const SKY = { seed: 5, map: REACTOR, strikes: 1, team: SQUAD.filter((x) => x.cls !== 'medic') };
  const set = () => { const s = createGroundGame(SKY); s.pieces = []; const c = s.units.find((u) => u.cls === 'comms')!, e = s.units.filter((u) => u.side === 'p2'); Object.assign(c, { x: 5, y: 5 }); s.units = s.units.filter((u) => u.side === 'p1' || u === e[0] || u === e[1]); Object.assign(e[0], { x: 5, y: 12, awake: true }); Object.assign(e[1], { x: 15, y: 25 }); return { s, c, e: e[0] }; };
  it('lands when the turn ends, and spends the fighters and one action', () => {
    const { s, c, e } = set();
    let n = applyGround(s, { type: 'strike', unit: c.id, at: { x: 5, y: 12 } });
    expect([n.strikes, unitOf(n, c.id).ap, unitOf(n, e.id).hp]).toEqual([0, 2, e.maxHp]);
    expect(blocked(n, unitOf(n, c.id), 'strike')).toBe('No fighters overhead');
    n = applyGround(n, { type: 'endTurn' });
    expect(n.log.find((x) => x.type === 'blast')).toMatchObject({ how: 'strike', hits: [{ id: e.id, damage: STRIKE.damage }] });
    expect(n.incoming).toEqual([]);
  });
  it('covers exactly three by three, friends too', () => {
    const { s, e } = set(), f = s.units[0];
    Object.assign(f, { x: 6, y: 11 }); expect(inStrike(s, { x: 5, y: 12 }).map((u) => u.id).sort()).toEqual([f.id, e.id].sort());
    Object.assign(f, { x: 7, y: 12 }); expect(inStrike(s, { x: 5, y: 12 }).map((u) => u.id)).toEqual([e.id]);
  });
  it('gives the sharpshooter nothing to finish', () => {
    const { s, c, e } = set(), a = s.units.find((u) => u.cls === 'sharpshooter')!;
    Object.assign(a, { x: 4, y: 5 }); Object.assign(e, { hp: 5, maxHp: 9 });
    const n = applyGround(applyGround(s, { type: 'strike', unit: c.id, at: { x: 5, y: 12 } }), { type: 'endTurn' });
    expect(n.log.some((x) => x.type === 'shot' && x.how === 'finish')).toBe(false);
    expect(unitOf(n, e.id).hp).toBe(5 - STRIKE.damage);
  });
  it('is the comms specialist\'s alone, and no use inside a station', () => {
    const { s } = set();
    expect(blocked(s, s.units[0], 'strike')).toBe('Not theirs');
    const t = createGroundGame({ ...SKY, map: STATION });
    expect(blocked(t, t.units.find((u) => u.cls === 'comms')!, 'strike')).toBe('No strikes indoors');
  });
});

describe('taking a capital', () => {
  const at = () => { const s = createGroundGame({ seed: 5, map: REACTOR, goal: 'capital' }); s.units = s.units.filter((u) => u.side === 'p1'); const u = s.units[0]; Object.assign(u, { x: s.map.reactor.x + 1, y: s.map.reactor.y, hp: 99, maxHp: 99 }); return applyGround(s, { type: 'plant', unit: u.id }); };
  const round = (s: GroundState) => { let n = applyGround(s, { type: 'endTurn' }); const own = n.log; while (n.turn === 'p2' && !n.over) n = applyGround(n, { type: 'endTurn' }); return { n, own }; };
  it('is won by holding it, after a counterattack', () => {
    let s = at();
    expect(s.fuse).toBe(HOLD);
    const first = round(s); s = first.n;
    expect(first.own.some((e) => e.type === 'reinforced')).toBe(true);
    for (let i = 1; i < HOLD; i++) s = round(s).n;
    expect(s.over?.won).toBe(true);
    expect(groundReport(s).soldiers.every((x) => x.home)).toBe(true);
  });
  it('is lost again when nobody stays', () => {
    const s = at(); Object.assign(s.units[0], { x: 0, y: 0 });
    const { n } = round(s);
    expect([n.fuse, n.over]).toEqual([null, null]);
  });
});

describe('downs carried from earlier missions', () => {
  it('kills on the third', () => {
    const s = createGroundGame({ seed: 5, map: REACTOR, team: TEAM.map((t) => ({ ...t, downs: 2 })) });
    s.pieces = []; const a = s.units[0], c = s.units.find((u) => u.cls === 'heavy')!;
    Object.assign(a, { x: 10, y: 10, hp: 1 }); Object.assign(c, { x: 10, y: 12 });
    const n = applyGround(s, { type: 'grenade', unit: c.id, at: { x: 10, y: 10 } });
    expect(unitOf(n, a.id)).toMatchObject({ status: 'dead', downs: 3 });
    expect(groundReport(n).soldiers[0]).toMatchObject({ home: false, downs: 3 });
  });
  it('can be fought out without the player', () => {
    const r = autoGround(createGroundGame({ seed: 9, map: REACTOR, goal: 'capital', team: SQUAD.slice(0, 4) }));
    expect(r.soldiers).toHaveLength(4); expect(r.rounds).toBeGreaterThan(2);
  });
});

describe('training and kit', () => {
  const give = (s: GroundState, id: string, perk: (typeof unitOf extends (...a: never[]) => infer U ? U : never)['perks'][number]) => { unitOf(s, id).perks.push(perk); return s; };
  it('every role has two abilities to choose from, each described', () => {
    for (const [cls, two] of Object.entries(TRAINING)) for (const p of two!) { expect(PERKS[p].about).toBeTruthy(); expect(CLASSES[cls as 'heavy'].perks).not.toContain(p); }
  });
  it('kit adds health, grenades, stim packs, aim, damage and critical hits', () => {
    const s = createGroundGame({ seed: 1, team: [{ cls: 'heavy', name: 'A', perks: ['covering', 'tough'], gear: ['plates', 'scope'] }, { cls: 'comms', name: 'B', gear: ['stims', 'rounds'] }, { cls: 'assault', name: 'C', gear: ['pouch', 'trigger'] }] });
    const [a, b, c] = s.units;
    expect([a.hp, a.maxHp]).toEqual([CLASSES.heavy.hp + 5, CLASSES.heavy.hp + 5]);
    expect(b.uses.heal).toBe(2); expect(abilitiesOf(b)).toContain('heal');
    expect(c.uses).toMatchObject({ grenade: 2, heal: 1 });
    const f = field(), plain = shotAt(f, unitOf(f, 'a1'), unitOf(f, 'e1'))!;
    unitOf(f, 'a1').gear = ['scope']; expect(shotAt(f, unitOf(f, 'a1'), unitOf(f, 'e1'))!.chance).toBe(Math.min(100, plain.chance + GROUND_GEAR.scope.aim!));
    unitOf(f, 'a1').gear = ['rounds']; expect(shotAt(f, unitOf(f, 'a1'), unitOf(f, 'e1'))!.min).toBe(plain.min + 1);
    unitOf(f, 'a1').gear = ['trigger']; expect(shotAt(f, unitOf(f, 'a1'), unitOf(f, 'e1'))!.crit).toBe(Math.min(100, plain.crit + 15));
  });
  it('someone whose class has no stim packs can use those in their kit', () => {
    let s = field(); s.units = s.units.filter((u) => u.id !== 'e1');
    put(s, 'a2', 5, 6); Object.assign(unitOf(s, 'a2'), { gear: ['stims'], uses: { heal: 2 } }); unitOf(s, 'a1').hp = 1;
    s = applyGround(s, { type: 'heal', unit: 'a2', target: 'a1' });
    expect(unitOf(s, 'a1').hp).toBe(5); expect(unitOf(s, 'a2').uses.heal).toBe(1);
  });
  it('close quarters, shredder, steady aim, spotter, jammer and hard to pin change the shots they say', () => {
    const shot = (s: GroundState, a = 'a1', b = 'e1', how?: 'overwatch') => shotAt(s, unitOf(s, a), unitOf(s, b), { how })!;
    let s = field(); put(s, 'e1', 5, 8); const near = shot(s); expect(shot(give(s, 'a1', 'close')).max).toBe(near.max + 2); put(s, 'e1', 5, 11); expect(shot(s).max).toBe(near.max);
    s = field([[5, 10, false]]); const covered = shot(s); expect(covered.cover).toBe(1); expect(shot(give(s, 'a1', 'shredder')).chance).toBeGreaterThan(covered.chance);
    s = field(); const fresh = shot(s); give(s, 'a1', 'steady'); const steady = shot(s).chance; expect(steady).toBeGreaterThan(fresh.chance); unitOf(s, 'a1').ap = 2; expect(shot(s).chance).toBe(fresh.chance);
    s = field(); put(s, 'a2', 6, 5); give(s, 'a2', 'spotter'); expect(shot(s).chance).toBe(Math.min(100, fresh.chance + 10));
    s = field(); const foe = shot(s, 'e1', 'a1').chance, watch = shot(s, 'e1', 'a1', 'overwatch').chance; give(s, 'a1', 'elusive'); expect(shot(s, 'e1', 'a1').chance).toBe(foe); expect(shot(s, 'e1', 'a1', 'overwatch').chance).toBe(Math.max(1, watch - 30));
    s = field(); give(s, 'a1', 'jammer'); expect(shot(s, 'e1', 'a1').chance).toBe(foe - 10);
  });
  it('a guardian fires twice on overwatch, and a field medic heals more', () => {
    for (const perk of [false, true]) for (let seed = 1; seed < 12; seed++) {
      let s = field([], seed); s.units = s.units.filter((u) => ['a1', 'e1'].includes(u.id)); if (perk) give(s, 'a1', 'guardian');
      Object.assign(unitOf(s, 'e1'), { hp: 99, maxHp: 99 }); put(s, 'e1', 5, 9);
      s = applyGround(applyGround(s, { type: 'overwatch', unit: 'a1' }), { type: 'endTurn' });
      s = applyGround(s, { type: 'move', unit: 'e1', to: { x: 8, y: 9 } });
      // Once they are stopped, the second shot is kept for the next one.
      const shots = s.log.filter((e) => e.type === 'shot' && e.how === 'overwatch') as { hit: boolean }[];
      expect(shots).toHaveLength(perk && !shots[0].hit ? 2 : 1); expect(unitOf(s, 'a1').overwatch).toBe(perk && shots[0].hit);
    }
    let s = field(); s.units = s.units.filter((u) => u.id !== 'e1'); put(s, 'a4', 5, 6); give(s, 'a4', 'field'); Object.assign(unitOf(s, 'a1'), { hp: 1 });
    expect(unitOf(applyGround(s, { type: 'heal', unit: 'a4', target: 'a1' }), 'a1').hp).toBe(8);
  });
});

describe('high ground', () => {
  /** A 3 by 2 building at 5,7 with a ladder up its south side, and a low piece at its north-east corner. */
  const place = () => {
    const s = field(), p = (look: 'roof' | 'ladder' | 'barrier', x: number, y: number, w: number, h: number, more = {}): Piece => ({ id: `${look}${x}`, look, x, y, w, h, ...LOOKS[look], ...more });
    s.pieces = [p('roof', 5, 7, 3, 2), p('ladder', 6, 6, 1, 1, { up: 2 }), p('barrier', 7, 8, 1, 1, { on: true })];
    return s;
  };
  it('is climbed by its ladder and no other way, and has to be left by it too', () => {
    const s = place(); put(s, 'a1', 6, 4);
    const w = walk(s, unitOf(s, 'a1'), 4);
    expect([w.get(key({ x: 6, y: 6 }))!.cost, w.get(key({ x: 6, y: 7 }))!.cost, w.has(key({ x: 5, y: 7 }))]).toEqual([2, 4, false]);
    // Not from beside it, nor slantwise; and down it again.
    put(s, 'a1', 5, 6); const by = walk(s, unitOf(s, 'a1'), 3); expect([by.has(key({ x: 5, y: 7 })), by.get(key({ x: 6, y: 7 }))!.cost]).toEqual([false, 3]);
    put(s, 'a1', 6, 7); expect(walk(s, unitOf(s, 'a1'), 2).get(key({ x: 6, y: 6 }))!.cost).toBe(2);
    // Someone at the foot of it is behind the building, and blocks it for the enemy.
    expect(coverFrom(s, { x: 6, y: 6 }, { x: 6, y: 14 })).toBe(2);
    put(s, 'e1', 6, 6); expect(walk(s, unitOf(s, 'a1'), 9).has(key({ x: 6, y: 5 }))).toBe(false);
    put(s, 'a1', 4, 7); expect(walk(s, unitOf(s, 'a1'), 3).has(key({ x: 5, y: 7 }))).toBe(false);
    put(s, 'a1', 5, 8); expect(walk(s, unitOf(s, 'a1'), 2).has(key({ x: 5, y: 9 }))).toBe(false);
  });
  it('helps whoever is on it to hit, and its edge covers them from below', () => {
    const s = place(); put(s, 'a4', 6, 8); put(s, 'e1', 6, 14);
    const down = shotAt(s, unitOf(s, 'a4'), unitOf(s, 'e1'))!, up = shotAt(s, unitOf(s, 'e1'), unitOf(s, 'a4'))!;
    expect(down.why).toContainEqual(['High ground', HIGH_GROUND]); expect(down.flanked).toBe(true);
    expect([up.cover, up.flanked]).toEqual([1, false]); expect(up.why.map((x) => x[0])).not.toContain('High ground');
    // Two on the same roof are as good as each other.
    put(s, 'e1', 5, 7); expect(shotAt(s, unitOf(s, 'a4'), unitOf(s, 'e1'))!.why.map((x) => x[0])).not.toContain('High ground');
  });
  it('sees over a wall, unless whoever is below is close behind it; from the ground the building itself is one', () => {
    const s = place(), wall = (y: number): Piece => ({ id: 'w', look: 'wall', x: 3, y, w: 7, h: 1, ...LOOKS.wall });
    expect(sees(s, { x: 6, y: 3 }, { x: 6, y: 14 })).toBe(false);
    const roof = s.pieces; s.pieces = [...roof, wall(10)]; expect(sees(s, { x: 6, y: 8 }, { x: 6, y: 16 })).toBe(true); expect(sees(s, { x: 6, y: 16 }, { x: 6, y: 8 })).toBe(true);
    s.pieces = [...roof, wall(15)]; expect(sees(s, { x: 6, y: 8 }, { x: 6, y: 16 })).toBe(false);
  });
  it('is out of reach of a blade, a stim pack or a helping hand from the ground', () => {
    const s = place(); put(s, 'a4', 4, 8); put(s, 'e1', 5, 8);
    expect(targetsOf(s, unitOf(s, 'a4'), 'melee')).toEqual([]);
    put(s, 'e1', 5, 14); Object.assign(put(s, 'a2', 5, 8), { status: 'down', hp: 0, bleed: 2 }); expect(targetsOf(s, unitOf(s, 'a4'), 'revive')).toEqual([]);
    put(s, 'a4', 6, 8); expect(targetsOf(s, unitOf(s, 'a4'), 'revive')).toHaveLength(1);
  });
});
