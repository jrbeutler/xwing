# Ground missions

Four soldiers sabotage a reactor or take a capital, against eight or nine enemies in three groups. On the menu under **Quick battle**, and
the third step to taking a world in the war (`docs/WAR.md`), which passes `openGround` a `GroundBattle`. It replaced a squad-against-squad version that alternated squads and rolled volleys of dice.

- `packages/ground`: the rules and the computer opponent, no graphics. Plain state with its own random seed;
  `applyGround(state, command)` returns the new state, with what happened in `log` (each event carries the units as they stood).
  `groundDecide` plays either side. `content.ts` has every number, the classes and the maps.
- `apps/web/src/ground/`: `groundUi.ts` (controls, and showing events in order), `groundScene.ts` (3D view), `battlefield.ts`
  (terrain and cover, with `battlefield*.ts` for each theme), `trooper.ts` and `soldierAsset.ts` (soldiers, guns and
  clips made in Blender by `tools/characters/soldier/`; look at them on `/soldier-viewer.html`). `present()` in `groundUi.ts` awaits one
  `GroundScene` method for each action (`heal`, `plant`, `lift`, `suppress`...), each about 0.7-1.5 s; enemies out of sight skip it.
  Feet are held where they were put down, and step, in `Body.walk` (`trooper.ts`), so new stances need no footwork.

Soldiers hidden by scenery show through it as a flat tint (`ghost` in `trooper.ts`): scenery draws first, then the tint, then soldiers
(`renderOrder` 0, 1, 2).

## Controls
- Pick the place first: one card per map in `MAPS`, or a random one. "Try again" and "Start again" keep it; "Another place" goes back to the cards.
- A soldier's choices are a ring around them (`radial*.ts`). It opens on selecting them; tap them, their button or the ring's centre to close or reopen it.
  Tap a wedge, or press, slide to it and let go. Dimmed ones say why. At most eight show.
- Move tints and outlines where they can go by what it takes: blue one action, yellow two, violet three (white four, with run and gun). The tile pointed at says so too (tap a tile, then confirm; a mouse click goes at once). It also shows the chance to hit each enemy in view from there (`shotFrom`), faded when there would be too few actions left to fire this turn. The gun aims at the best target; step through the rest with the arrows.
- Keys: 1-4 soldiers; M move, F fire, P sidearm, K melee, R revive, O overwatch, H hunker, N run & gun, U suppress, G grenade, T rocket, E heal, C charge, Y carry, X leave now;
  Tab or arrows for the next; Enter confirms; Escape goes back a step.
- A new ability needs a line in `ITEMS` (`radialItems.ts`) and an icon. If it is aimed or thrown, add it to `AIMED` or `THROWN` there too.
- The view stays with the soldier the player chose, even when they are spent or a new round starts. Only the player moves on to another.

## Rules
- Your whole team acts, then the enemy's. Three actions each (`ACTIONS`), in any order; a move costs one per stride. No ammo and no limit on
  attacks: a gun fires as often as there are actions for its `cost`. The long rifle and the repeater cost two and add to aim (+30, +15).
  Overwatch needs one whatever the gun; overwatch, hunkering and suppressing use up what is left. Run and gun gives an extra action.
- Hit chance: aim, range by weapon, half cover −25, full cover −45, hunkered in cover −25 more. Cover counts only on the side the
  fire comes from (`coverFrom`). No cover: +12 to be hit and +50 to be critically hit.
- High pieces block sight, shots and blasts. A soldier at the end of one can lean a tile out, but only one side of a shot may lean (`line`).
  The `shot` event says where each leans to, and the view draws it from there, so no shot is seen to cross a wall. Enemies out of sight are hidden, and groups don't act until found (`wake`).
- Up close the long rifle and the repeater are clumsy (`CLUMSY`): under 6 and 5 tiles they lose 14 and 12 to hit for each tile closer.
- Melee (`BLADE`): any of your soldiers, one action, against an enemy right beside them (not through a wall). Aim +20, 5-7 damage, never critical. Cover, range and
  suppression don't count. `melee` is offered on the ring only when there is someone to strike, and isn't in a class's `abilities`. Enemies don't have it.
- Health is set so that one ordinary hit takes about a third of a soldier's health and a critical one over half. Before, a revived soldier went down again at once 59% of the time.
- A hit from overwatch stops whoever was moving (`dive`): their turn is over, and they throw themselves behind the best cover within `DIVE` steps, never nearer to
  the other side, or drop where they are. Anyone else watching keeps their shot for the next one. A miss doesn't stop them. It is the same for both sides.
- Overwatch (+10 aim, `WATCH`: they spent their turn on it; no criticals), suppression (−30 aim, and a shot if the target moves), grenades and rockets (never miss, destroy soft cover).
- At 0 HP a soldier is down and must be revived before the end of your next turn, or dies. Anyone beside them can do it for one action: they
  get up with half their health and one action (`rally`: two), and until your next turn they are 15% harder to hit and rarely hit critically (`LOW`). They can be carried out instead. A blow 5 past 0 kills outright.
- Stim packs (`heal`, +4) are in a class's `uses`: the medic has 3, the assault 1. Everyone has one grenade. `Recruit.uses` in
  `createGroundGame` replaces these for one soldier, which is where upgrades will add slots.
- Special abilities that need no order are `perks`, described in `PERKS`; `spent` holds those used up until the side's next turn.
  - `momentum` (assault): a kill on their own turn gives back one action, once a turn. A kill the sharpshooter finishes is not theirs.
  - `covering` (heavy): when an enemy in sight shoots at a teammate, hit or miss, they fire back once a round, at −15: unlike overwatch, it costs them nothing.
  - `rally` (medic): anyone they revive gets two actions at once, not one.
  - `finisher` (sharpshooter): any enemy brought to a third of their health (`FINISH`) within range and sight is shot dead, whoever hurt them.
  - A new one needs a `PerkId`, a line in `PERKS` and its effect in `game.ts`.
  - Trained in the war, one of two for each role (`TRAINING`, numbers in `TRAINED`): `close`, `elusive`, `shredder`, `tough`, `steady`, `spotter`, `field`, `guardian`, `jammer`, `beacon`.
    `Recruit.perks` replaces the class's own, so pass those too.
- Kit (`GROUND_GEAR`, `Recruit.gear`): more health, grenades, stim packs, aim, damage or critical hits. Any class can use what its kit gives (`abilitiesOf`).
  Measured before health was raised, on 90 capital fights each, computer on both sides, one strike: 71% won with nothing, 69-82% with any one ability or one piece for all four,
  94% with an ability each, plates and heavy rounds for all. The margin is about 10 points.
- Comms specialist: a plain rifle, and the only one who can call an air strike.
- Air strike (`STRIKE`): one action marks 3×3 tiles they can see. It lands when the turn ends, never misses, does 4 damage to everyone there, yours
  too, and destroys soft cover. None under a roof or aboard a station (`canStrikeHere`), or with the comms specialist down.
- Goals (`Goal`): `sabotage`, or `capital`: take the command console, then keep someone within 4 tiles of it for `HOLD` rounds.
- `Recruit.downs` carries over between missions in the war; at `MAX_DOWNS` (3) going down is death at once.
- `createGroundGame`'s `extra` adds or removes enemies: the war sets it from the garrison.
- Getting out (`leaving`, `atExit`): once the charge is set, the mission is won the moment everyone still alive is at the way out. Until then those who got there stay and
  fight. Someone carried there, or lying there, counts. If someone is down elsewhere, the rest can wait, fetch them or leave without them (`evac`, one order for the whole team).
  When the charge blows, whoever is at the way out is clear and the rest are lost. Giving up is Withdraw, in the menu.
- The charge blows after 6 rounds. More enemies land from round 9, every 3 rounds.

## Maps
Every mission has a new layout. `makeMap(id, seed)` in `generate.ts` makes one for a place; the same place and seed always give the
same map, so a war mission is the same map whether it is played or left to the computer. The picker shows the real maps on offer.
Win rates are the computer playing both sides over many layouts, the team at care 0.6. Single layouts vary: of 39 tried, 7 games each,
the hardest was won 3 times and none was hopeless.

| Place | Size | What stays the same | Wins |
|---|---|---|---|
| Dust moon (`reactor`) | 23-26×30-33 | An open yard of crates and tanks, then a walled hall with two or three front doors and one each side. | ~84% |
| Ice outpost (`ice`) | 25-28×29-32 | Long lanes, scarce cover, solid ice and habitats. No raiders. | ~82% |
| Jungle ruin (`jungle`) | 21-24×27-30 | Trunks and thickets cut sight (thickets can be blown open), a broken temple. | ~87% |
| Space station (`station`) | 24×30-32 | Rooms and doorways, one long cross corridor before or after them. Leave by the docking bay, east or west. | ~84% |

- Each place has a recipe. Chance decides the landing, the objective, the way out, the rooms, doors and cover, where enemy groups
  wait and walk, and where more of them land. The fighters are the same as on the place's hand-made map in `MAPS`, in new groups, and
  the captain's group always guards the objective.
- `attempt` throws a layout away if anything can't be reached, if fewer than three separate ways lead to the objective or from it to
  the way out, if either walk is much shorter or longer than usual, or if an enemy is in sight of the landing. After 80 failures it
  falls back to the hand-made map (the tests check that this does not happen).

### High ground
- A `roof` is a building to stand on, and a `ladder` is the only way up or down. It takes no room: it stands on the open tile at its foot, and
  `up` says which side of that tile the building is. Going up or down costs two steps (`CLIMB`), straight on only (`climbs` in `grid.ts`).
  Roofs of more than six tiles have two. An enemy at the foot or the top blocks it. Anyone can climb, even carrying someone.
- A piece with `on` stands on a roof. `lift` in `grid.ts` gives a tile's height: 0 the ground, 1 a roof.
- From a roof: +15 to hit anyone below (`HIGH_GROUND`), and its edge is half cover against them. Sight passes over walls and other
  buildings, except for whoever is close behind one. Tanks block it.
- From the ground a building is a wall: high cover, and it blocks sight. Melee, healing, reviving and carrying need both to be at
  the same height (`level`).
- Nearly every layout has one or two. Enemy groups sometimes have a roof on their beat, and the computer climbs when it pays.
- The climb has no clip: `Body.climb` (`trooper.ts`) puts hands and feet on the rungs from how high the body is, so it works both ways and at any
  speed. `GroundScene.move` splits a path into runs and climbs. The ladder's measures are `RUNGS` (`battlefieldKit.ts`). See it with `__sv.line('climb')`
  on `/soldier-viewer.html`.
- In the view, `spot` and `floorAt` (`battlefield.ts`) give the height of a tile or a point. Use them for anything put on the field.

### The places in detail
Every place can be drawn two ways. **Graphics** in the mission's menu chooses, and the choice is kept on the device:
- **Simple**: plain shapes (`battlefieldDust.ts`, `battlefieldIce.ts`, `battlefieldJungle.ts`, `battlefieldStation.ts`).
- **Detailed**: scanned surfaces and modelled pieces. Phones and tablets start here.
- **Full**: soft shade where things meet and finer shadows too. Everything else starts here.

A graphics card that can't keep up (under 24 frames a second) loses the soft shade, then sharpness, until it can.

- `battlefield{Dust,Ice,Jungle,Station}Fine.ts` are the places themselves. Each exports `FINE`: a `Place` like any other, the files it needs, and the
  colour of the dust that settles on soldiers there. `loadDetail` in `battlefield.ts` loads one only when it is wanted. If it can't be loaded, the
  plain one is drawn.
- What they share: `battlefieldMade.ts` has the man-made pieces (`yard`: walls, crates, machines, buildings), `battlefieldRocks.ts` the scanned rocks.
- `battlefieldScans.ts` loads the assets and has the materials. `surface` is for nearly everything: a scan, a colour, how worn, rusty and dusty it is,
  and what lies on top of it (snow, moss). `leafy` is for leaves, and `worldly` for ground laid by where it is in the world. `put` stands a modelled
  piece somewhere. Textures are laid as the models expect, with the top of the picture first. Pieces that share a material must have the same
  attributes, or they can't be merged.
- `film.ts` has the soft shade (`ContactShade`) and the grading. A place asks for them, and for film-like exposure, with `film` in its `setting`; `env`
  is the sky its light comes from.
- Assets are in `apps/web/src/assets/battlefield/`: what all the places share at the top, and a folder for each. To download, the shared ones are 2.9 MB,
  the rocks (dust moon, ice) 1.8, the dust moon 2.1, ice 2.1, the jungle 6.6 and the station 0.9.
- `tools/ground/fetch.py` downloads the scans, all from [Poly Haven](https://polyhaven.com) and CC0, and packs them; name places to do only those.
  `kit.py`, `kit_ice.py`, `kit_jungle.py` and `kit_station.py` model the pieces in Blender, with what they share in `shape.py`. `planet.py` paints the
  world under the station.
- The soldiers wear detailed finishes too (`soldierFine.ts`, a further 0.6 MB, loaded with the place): folded cloth, webbing, leather, and
  chipped paint with the dust of the place on it. `dressSoldiers` in `soldierAsset.ts` chooses what soldiers made from then on wear, and
  `dressFor` in `battlefield.ts` calls it for each battle. On Simple, the same models have the plain finishes.
  `/soldier-viewer.html?fine` shows them up close. `tools/characters/soldier` makes the folds and fetches the scans.

### Adding a place
1. Write a `GroundMap` in `content.ts` and add it to `MAPS`. A new theme also needs a recipe in `RECIPES` (`generate.ts`). Make pieces with `layer()`; `LOOKS` decides whether a look is high
   or soft. `y` 0 is the player's edge.
2. Keep `evac` a rectangle made with `zone` (the view and the computer rely on that order), and leave the tile just below
   `reactor` free (the computer walks to it).
3. Start positions must be out of sight of every pod. The tests check this and the rest for every map.
4. Balance it by letting `groundDecide` play a few hundred seeds. Small changes matter: low cover mostly helps the defenders.
5. A new look needs an entry in `Look` (`types.ts`), `LOOKS`, and a dresser. A dresser is also told its piece and map, so walls can join up. A new theme needs a `Theme` and a `Place`
   (`battlefieldKit.ts`) listed in `PLACES` in `battlefield.ts`. Soft pieces keep their own meshes so they can shatter;
   all else is merged by material.
