# Ground missions (first try-out)

Four soldiers sabotage a reactor and get out, against eight enemies in three groups. On the menu under **Quick battle**. It is not
joined to the war yet. It replaced a squad-against-squad version that alternated squads and rolled volleys of dice.

- `packages/ground`: the rules and the computer opponent, no graphics. Plain state with its own random seed;
  `applyGround(state, command)` returns the new state, with what happened in `log` (each event carries the units as they stood).
  `groundDecide` plays either side. `content.ts` has every number, the classes and the maps.
- `apps/web/src/ground/`: `groundUi.ts` (controls, and showing events in order), `groundScene.ts` (3D view), `battlefield.ts`
  (terrain and cover, with `battlefield*.ts` for each theme), `trooper.ts` and `soldierAsset.ts` (soldiers, guns and
  clips made in Blender by `tools/characters/soldier/`; look at them on `/soldier-viewer.html`). `present()` in `groundUi.ts` awaits one
  `GroundScene` method for each action (`reload`, `heal`, `plant`, `lift`, `suppress`...), each about 0.7-1.5 s; enemies out of sight skip it.
  Feet are held where they were put down, and step, in `Body.walk` (`trooper.ts`), so new stances need no footwork.

Soldiers hidden by scenery show through it as a flat tint (`ghost` in `trooper.ts`): scenery draws first, then the tint, then soldiers
(`renderOrder` 0, 1, 2).

## Controls
- Pick the place first: one card per map in `MAPS`, or a random one. "Try again" and "Start again" keep it; "Another place" goes back to the cards.
- A soldier's choices are a ring around them (`radial*.ts`). It opens on selecting them; tap them, their button or the ring's centre to close or reopen it.
  Tap a wedge, or press, slide to it and let go. Dimmed ones say why. At most eight show; an empty gun's place goes to Reload.
- Move outlines where they can go (tap a tile, then confirm; a mouse click goes at once). The gun aims at the best target; step through the rest with the arrows.
- Keys: 1-4 soldiers; M move, F fire, P sidearm, R reload, O overwatch, H hunker, N run & gun, U suppress, G grenade, T rocket, E heal, C charge, Y carry, X get out;
  Tab or arrows for the next; Enter confirms; Escape goes back a step.
- A new ability needs a line in `ITEMS` (`radialItems.ts`) and an icon. If it is aimed or thrown, add it to `AIMED` or `THROWN` there too.
- The view stays with the soldier the player chose, even when they are spent or a new round starts. Only the player moves on to another.

## Rules
- Your whole team acts, then the enemy's. Two actions each; a dash costs both. An attack costs one, once a turn, so a soldier can fire and then move;
  the long rifle costs both, and overwatch, hunkering and suppressing end the turn.
- Hit chance: aim, range by weapon, half cover −25, full cover −45, hunkered in cover −25 more. Cover counts only on the side the
  fire comes from (`coverFrom`). No cover: +12 to be hit and +50 to be critically hit.
- High pieces block sight, shots and blasts. A soldier at the end of one can lean a tile out, but only one side of a shot may lean (`line`).
  The `shot` event says where each leans to, and the view draws it from there, so no shot is seen to cross a wall. Enemies out of sight are hidden, and groups don't act until found (`wake`).
- Overwatch, suppression (−30 aim, and a shot if the target moves), grenades and rockets (never miss, destroy soft cover).
- At 0 HP a soldier bleeds out in 3 rounds unless the medic treats them; anyone can carry them. A blow 5 past 0 kills outright.
- The charge blows after 6 rounds. More enemies land from round 9, every 3 rounds.

## Maps
`MAPS` in `content.ts`, in the order offered. Win rates are the computer playing both sides, the team at care 0.6.

| Map | Size | How it plays | Wins |
|---|---|---|---|
| Dust moon (`reactor`) | 24×32 | An open yard of crates and tanks, then a walled hall. | ~44% |
| Ice outpost (`ice`) | 26×31 | Long lanes, scarce cover, solid ice and habitats. No raiders. | ~61% |
| Jungle ruin (`jungle`) | 22×28 | Trunks and thickets cut sight (thickets can be blown open), three trails north, a broken temple. | ~50% |
| Space station (`station`) | 24×30 | Rooms and doorways, one long cross corridor, at least two ways past every wall. Leave by the docking bay. | ~52% |

### Adding one
1. Write a `GroundMap` in `content.ts` and add it to `MAPS`. Make pieces with `layer()`; `LOOKS` decides whether a look is high
   or soft. `y` 0 is the player's edge.
2. Keep `evac` a rectangle made with `zone` (the view and the computer rely on that order), and leave the tile just below
   `reactor` free (the computer walks to it).
3. Start positions must be out of sight of every pod. The tests check this and the rest for every map.
4. Balance it by letting `groundDecide` play a few hundred seeds. Small changes matter: low cover mostly helps the defenders.
5. A new look needs an entry in `Look` (`types.ts`), `LOOKS`, and a dresser. A dresser is also told its piece and map, so walls can join up. A new theme needs a `Theme` and a `Place`
   (`battlefieldKit.ts`) listed in `PLACES` in `battlefield.ts`. Soft pieces keep their own meshes so they can shatter;
   all else is merged by material.
