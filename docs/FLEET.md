# Fleet battles: plan

Status: steps 0–3 and most of step 4 (damage cards, obstacles, deployment, upgrades and commanders) are built (see **As
built**): a playable fleet battle with command dials, squadrons, damage cards, obstacles and deployment on the
start menu, against the AI or a friend on the same device. The fleet layer is a **new engine** (`packages/fleet`) for capital-ship
battles with Armada-style rules. It ships first as a **stand-alone mode** (Fleet battle on the start menu) to prove
the rules and the feel. After that it gets combined with the squadron game in missions and the campaign
(`docs/MISSIONS.md`, **Layers**).

Decisions so far:
- **Built for a screen, not a tabletop port.** Keep the rules that make fleet battles distinct: hull zones, the
  command dial stack, slow ships committed to a speed, defense tokens, alternating activations. The screen does
  the measuring, bookkeeping and suggestions; rules that only exist because of physical components are dropped.
- **Armada scale on the fleet table**: a 3'×6' table, Armada-sized bases, its range and distance rulers.
  Fighters are tokens at the same exaggerated scale, as in Armada.
- **A capital ship in a squadron battle is to scale with the fighters**: huge, a moving piece of terrain
  hundreds of mm long on the 3'×3' table (see **Capital ships in squadron battles**). It's the same ship
  definition with a different geometry scale; it isn't the fleet-table token.
- **Movement uses the jointed tool**: the ruler is drawn on the table and each joint is bent from the panel.
  (Dots for every end pose came first; they hid why moves were limited and were hard to hit on a phone.)
- **Shared code**: the seeded RNG, geometry, obstacles and the engine contract move into `packages/core`; dice
  faces, combat, movement and phases are the fleet engine's own.
- **Original content**: our own factions (Coalition, Syndicate), ship classes, upgrades and names, with the
  rules adapted, the same way the squadron game treats X-Wing.

## Scale and table

> The tabletop sizes below were the starting point. **As built: open space** replaces them.

| | Value |
|---|---|
| Table | 1829 × 914 mm (6'×3'), the long edges are the players' home edges |
| Small / medium / large base | 43 × 71 / 63 × 102 / 77 × 129 mm |
| Squadron token | 35 mm round base |
| Range (attacks) | Close 0–123 mm, medium 123–187 mm, long 187–305 mm |
| Distance (squadrons) | Bands 1–5 at 83, 122, 186, 236, 305 mm |
| Speed segment | 70 mm per speed (the tool's joint length) |
| Yaw click | 22.5° |
| Rounds | 6 |

All lengths are starting values from the physical rulers, kept in one table in `content.ts` and tuned in play
(as the squadron game did with its range bands). Coordinates follow `docs/DESIGN.md` (**Coordinate
conventions**), with the board 1829 mm wide.

## Round structure

1. **Command**: each ship secretly sets a command dial (see **Commands**). Simultaneous; hidden from the
   opponent by `viewFor`.
2. **Ship**: players alternate, one ship each, starting with the player who has initiative. Once one player
   has no ships left to activate, the other activates the rest. A ship's activation:
   1. **Reveal** the top dial: spend it now, or bank it as a token.
   2. **Attack**: up to two attacks, each from a different hull zone.
   3. **Maneuver**: move at its current speed (the maneuver ruler).
3. **Squadron** (build step 3): players alternate, activating two squadrons at a time; each squadron moves *or*
   attacks. Squadrons activated earlier by a Squadron command sit this phase out.
4. **Status**: exhausted defense tokens are readied. The first player keeps the initiative all battle.

After round 6, or when one fleet has no ships left, the battle ends: **fleet points destroyed**, plus objective
points once objectives exist (step 4). House rule: a ship that has lost at least half its hull gives up half its
points (rounded down), as the squadron game scores damaged ships. Equal scores are a draw. (With only
destroyed ships counting, most AI-vs-AI test battles ended level, and "the second player wins ties" decided
nearly all of them.)

## Ships

```ts
interface FleetShipDef {
  id: string; name: string; faction: Faction; size: 'small' | 'medium' | 'large';
  points: number;
  hull: number;
  command: number;          // dial stack depth (1-4)
  squadron: number;         // squadrons a Squadron command activates
  engineering: number;      // repair points
  speedChart: number[][];   // speedChart[speed - 1][joint] = max yaw clicks at that joint; length = max speed
  zones: Record<Zone, { shields: number; dice: DicePool }>;   // Zone = 'front' | 'left' | 'right' | 'rear'
  antiSquadron: DicePool;   // e.g. { blue: 1 }
  defense: DefenseToken[];  // e.g. ['brace', 'redirect', 'evade']
  arcs: ArcLines;           // where the zone boundaries cross the base (per ship class)
  model: string;            // library model id, e.g. 'cruiser-2'
}
type DicePool = { red?: number; blue?: number; black?: number };
```

First content: three hulls per faction (a small fast corvette, a medium frigate, a large cruiser) using
the ten library models. Stats are placeholders for a balance pass, done by simulation as for upgrades.

## Movement

- A ship has a **speed** from 0 to its chart's maximum, and must move its full speed each activation. Speed
  changes only through Navigate.
- A move at speed *s* is a path of *s* segments joined end to end. At each joint the ship may turn up to the
  chart's clicks (`speedChart[s-1][j]`), left or right, each joint on its own (S-curves are legal). The ship ends
  at the end of the last segment, facing along it, so the swept path is well defined.
- **The maneuver ruler**: the tool is drawn on the table from the bow, one segment per point of speed, with
  numbered joints and faint lines showing how far each joint may bend (the speed chart, plus Navigate's extra
  click on one joint). The panel has speed **− / +** (only shown with Navigate; otherwise the heading just says the speed), one **◀ ▶** control per joint with
  its clicks and range pips (amber pips are Navigate's extra click), a **Quick turn** slider that runs through
  every distinct end pose at this speed from hard left to hard right, **Suggested**, and **Set move**. The blue
  ghost and its path follow every change; the ruler and ghost turn red for a move that ends off the table or
  runs into a ship. Joint controls only allow legal bends (`legalManeuver`). Nothing on the table is a button.
- **Overlaps**: if the final position overlaps another ship, the move is shortened a speed at a time until it
  doesn't. The ship and the ship it hit each take 1 face-down damage. Squadrons in the way are moved aside
  automatically (the engine picks the nearest free spot; the tabletop has the opponent place them).
- **Off the table**: a ship that would end even partly off the table is destroyed. The ruler and ghost turn
  red for those moves.
- **Obstacles** (step 4): asteroids deal a face-down damage card, debris 2 damage to shields or hull, and a
  station repairs. Same obstacle shapes and code as the squadron game, at fleet size.

## Attacks

**Hull zones and arcs**: each ship's base is split into four zones by two lines across it (per class). A zone
attacks into its own arc and is attacked through it.

**Measuring** (the screen does all of it):
- A zone can target an enemy zone that is inside its arc and in range. Range is measured between the closest
  points of the two zones, inside the attacker's arc.
- Line of sight runs between the zones' targeting points. If it crosses an obstacle or another ship, the attack
  is **obstructed**: one fewer die.
- The range sets which dice roll:
  - **long**: red only;
  - **medium**: red and blue;
  - **close**: red, blue and black.

**Dice** (eight faces each, a face table passed to the shared roller):

| Die | Faces |
|---|---|
| Red | blank ×2, hit ×2, crit ×2, accuracy, double hit |
| Blue | hit ×4, crit ×2, accuracy ×2 |
| Black | blank ×2, hit ×4, hit + crit ×2 |

**Sequence**:
1. **Declare**: the attacking zone, the target ship and its zone, with the odds shown, as in the fighter game.
2. **Roll** the pool.
3. **Modify**: Concentrate Fire (add a die from the pool by dial, or reroll one by token), then upgrades
   (step 4).
4. **Accuracies**: each accuracy result locks one of the defender's defense tokens for this attack. The
   attacker picks; the default suggestion is the token that would save the most damage.
5. **Defend**: the defender spends any ready or exhausted tokens that aren't locked, at most one of each type:
   - **Brace**: the total damage is halved, rounded up.
   - **Redirect**: choose an adjacent zone. Damage can go to its shields instead, up to all of them.
   - **Evade**: at long range cancel a die, at medium reroll a die, at close no effect.
   - **Scatter** (squadrons, step 3): cancel every die.
   - **Contain**: the critical effect doesn't apply.

   A ready token becomes exhausted; spending an exhausted token discards it. The defender gets a prompt with a
   suggested set and **Best defense** (the AI side and auto-defend use the same suggestion). Every token (and
   order chip) explains itself in the squadron game's help popup: hold it with a finger, or rest the mouse on it.
6. **Damage**: hits and crits each deal 1, a double hit 2. Damage goes to the target zone's shields first, then
   the hull (redirected damage goes to the chosen zone's shields). A ship is destroyed when its damage reaches
   its hull value.
7. **Critical**: with at least one crit and hull damage, the first damage card is dealt face up. Until damage
   cards exist (step 4), all hull damage is plain damage.

**Against squadrons** (step 3): a ship zone rolls its anti-squadron pool at close range only. After the
attack, it may attack another squadron in the same arc and range, each squadron once.

## Commands

Four commands: **Navigate**, **Squadron**, **Concentrate Fire**, **Repair**.

- **The stack**: a ship holds as many face-down dials as its command value. Round 1 sets the whole stack.
  After that, each round adds one dial at the bottom, and the top one is revealed when the ship activates. A
  big ship (command 3–4) commits rounds ahead; a corvette (command 1) decides every round.
- **Dial or token**: at reveal, the dial can be **spent** (full effect, now) or **banked** as a token (weaker,
  usable later). A ship holds at most as many tokens as its command value, one of each type. Spending a dial
  and a matching token together gives both effects.

| Command | Dial | Token |
|---|---|---|
| Navigate | Change speed by 1, and +1 yaw click at one joint, this activation | Change speed by 1 |
| Squadron | Activate up to *squadron value* squadrons now: each moves and attacks (step 3) | Activate 1 |
| Concentrate Fire | +1 die of a colour already in range, on one attack | Reroll 1 die |
| Repair | Engineering points equal to the engineering value | Half, rounded up |

Repair points:

| Cost | Effect |
|---|---|
| 1 point | Move 1 shield to an adjacent zone (not above its maximum) |
| 2 points | Recover 1 shield in any zone |
| 3 points | Repair 1 hull damage (or discard a damage card, step 4) |

Repair is spent in a small panel with a suggested plan (recover the most damaged zone facing the enemy first).

**Screen help for the stack**: the ship card shows the stack as a queue (only to its owner). Round 2 onward
asks only for the new bottom dial, defaulting to the last one set. A one-tap **Same for all** covers the common
case. Simultaneous planning, the hot-seat hand-over screen and online play reuse the squadron game's
`planning` decision.

## Squadrons (build step 3)

- **Tokens**, not fighters: speed, hull, defense tokens, an anti-squadron pool (vs squadrons) and a battery pool
  (vs ships), plus keywords. Later, the campaign builds squadron tokens from roster fighters.
- **Move**: anywhere within distance = speed. The screen shows the reachable disc; tap or drag to place.
- **Engaged**: an enemy squadron at distance 1 engages it. An engaged squadron can't move, and can attack only
  squadrons engaging it (not ships). **Heavy** squadrons don't engage.
- **Attack**: at distance 1, against a squadron (anti-squadron pool) or a ship zone (battery pool). Hits on
  ships count; crits only with **Bomber**.
- **Keywords, first set**:

| Keyword | Effect |
|---|---|
| Bomber | Crits count against ships, and the critical effect applies |
| Escort | Engaged enemies must attack an Escort first |
| Swarm | Reroll 1 die when another friendly squadron is engaged with the target |
| Counter N | After being attacked by a squadron, attack it back with N blue dice |
| Rogue | Moves and attacks in the same Squadron-phase activation |
| Heavy | Doesn't engage |

## What changes for the screen

| Tabletop | Here |
|---|---|
| Rulers, maneuver tool, arc lines on bases | Measured by the engine; arcs, ranges and targetable zones drawn on demand; the maneuver ruler drawn for moves |
| Choosing tool clicks by hand | ◀ ▶ per joint and a Quick turn slider; only legal bends allowed |
| Physical dials and tokens | Stack queue on the ship card, "same as last" default |
| Defender decides tokens with dice on the table | A prompt with a suggested set and **Best defense**; the AI and auto-defend use the same function |
| Engineering-point bookkeeping | A repair panel with a suggested plan |
| Opponent places overlapped squadrons | The engine places them at the nearest free spot |
| Remembering exhausted / locked tokens | Shown on the ship card and in the attack prompt |

Kept on purpose: hidden simultaneous command dials, alternating activation, a ship's committed speed, and the
attacker's and defender's real choices (zone, target, accuracy locks, tokens), each with a suggestion that a
player can override.

## Engine

### `packages/core` (refactor, step 0)
Moved out of `packages/engine` unchanged, and re-exported from it so nothing else changes:
- `rng.ts`;
- `geometry.ts`;
- obstacle shapes and placement;
- a generic `roll(state, faces, n)` dice roller;
- the engine-contract types (`Decision` shape, the log and `viewFor` conventions).

The squadron engine keeps its own dice faces, combat and maneuvers.

### `packages/fleet`
Same contract as the squadron engine:

```ts
createFleetGame(setup) -> FleetState        // JSON, RNG as one integer
apply(state, command) -> FleetState         // pure; throws on illegal commands
state.pending: FleetDecision                // commandDials | activate | reveal | attack | defend | repair | maneuver | squadron
state.log: FleetEvent[]                     // moved (swept path), attack (dice by colour, locks, tokens spent, damage per zone), destroyed, ...
viewFor(state, player)                      // hides the opponent's dial stacks and the RNG
```

- **Commands**: `setDials`, `activate` (pick the ship to activate), `reveal` (spend or bank), `attack`,
  `defend`, `repair`, `maneuver`, and later `squadron`.
- **Files**: `content.ts` (hulls, dice, rulers), `geometry.ts` (zones, arcs, the maneuver tool), `combat.ts`,
  `commands.ts`, `game.ts` (phases), `ai.ts`, `fleet.ts` (fleet building and points).
- **Effects as data**: upgrades and commanders use the squadron engine's pattern (step 4): a fleet effect kind
  list of its own, interpreted in one place, with no checks by id in the rules.

### AI
- **Commands**: plan the stack from a forecast. Navigate when the current speed won't bring a good zone to
  bear next round, Concentrate Fire when targets are likely, Repair when a facing zone is down. Bank tokens
  when the dial isn't needed this activation.
- **Activation order**: activate the ship with the best shot now, or hold a ship that would rather move after
  the enemy (the "last activation" play).
- **Attacks**: choose zone pairs by expected damage, preferring zones whose shields are already down.
- **Maneuver**: score each dot by the next round's arcs (own guns on target, own weak zones away from enemy
  arcs), collisions and the table edge, using the same simulate-and-score approach as `ai.ts`.
- **Defense**: the shared suggestion function.

### Tests
- Measuring: arcs, zone-to-zone range, obstruction.
- Dice: face distributions.
- Movement: every chart entry gives legal poses, overlaps shorten the move.
- Commands: the stack, tokens, limits.
- Each defense token.
- Whole battles played AI-vs-AI to an end, with seeded replays (same seed and commands, same events).

## Client

- **A Fleet battle entry** on the start menu, with a fleet builder (points budget, pick hulls; upgrades in
  step 4) and Quick fleet battle.
- **The table**: 6'×3' with a camera that frames the long table in landscape and follows the active ship on
  phones. The library models are scaled to their bases.
- **Ship cards**: shields per zone (four pips around a hull silhouette), hull, speed, the dial stack and tokens,
  and defense tokens (ready, exhausted, discarded).
- **Phases**: the command stack screen, an activation picker, the reveal prompt (spend or bank), attack
  targeting (tap a zone, then a target zone; odds shown), the defend and repair prompts, and maneuver dots.
- **VFX**: turbolaser bolts by die colour, shield flares on the zone hit, hull sparks; reuse `docs/VFX.md`.
- **Online and hot seat**: the same plumbing as the squadron game. Only the command phase needs the hand-over
  screen.

## Capital ships in squadron battles

When a capital ship appears in a squadron battle (a strike on a corvette, escorting a frigate, a carrier's
deck), it's **to scale with the fighters**. A fighter base of 40 mm stands for roughly a 12 m starfighter, so
a corvette is roughly 400–500 mm long and a cruiser fills much of the 3'×3' table.

Rules there are the squadron game's, extended:
- The ship's hull zones become separately targetable sections with their own shields.
- Turrets and subsystems (shield generator, hangar, bridge) are targets with their own hull.
- It moves on a scripted course and fires its turrets by script or a simple AI.

It reuses the fleet definition's identity, zone layout and model, scaled up. Fleet dice and fleet movement are
not used. Its scale on the fighter table is an open question (true to scale may be too big to play around),
so it gets a scale factor in content.

## As built (steps 0 and 1)

- **`packages/core`**: `rng.ts`, `geometry.ts` (moved from the squadron engine, which re-exports them) and
  `dice.ts` (`roll(state, faces, n)`). Obstacles stay in the squadron engine until the fleet game uses them
  (step 4).
- **`packages/fleet`**:
  - `content.ts`: the table, rulers, bases, dice faces and six hulls. Coalition: Lancer Corvette, Warden
    Frigate, Bastion Cruiser (long-range, shielded). Syndicate: Cutter Raider, Marauder Gunship, Tyrant
    Dreadnought (tough brawlers with black dice).
  - `geometry.ts`: base and zone polygons (the base split by the arc lines through its centre), arcs as
    wedges from the centre, zone-to-zone measuring, line of sight (blocked by the defender's other zones,
    obstructed by third ships), and the maneuver tool (`toolPath`).
  - `combat.ts`: attack options, rolling, accuracies, `resolveDefense` (Evade, then Brace, then Redirect), and
    `suggestDefense` / `suggestLocks`.
  - `game.ts`: setup and deployment, alternating activation, `maneuverOptions` (speed ±1 free, the step 1
    stand-in for Navigate), overlaps and leaving the table, the status phase, scoring, `apply` and `viewFor`.
  - `ai.ts`: activates the ship with the best shots, fires the best pair of attacks, and scores each move by its
    guns on targets next round, enemy guns on its weak zones, edge room and closing the distance.
- **Rules settled while building**: obstruction removes the least valuable die (red, then blue, then
  black); Redirect puts as much damage as it can on the adjacent zone's shields; Contain is left out until
  damage cards exist; colliding ships each take 1 hull damage (a face-down card).
- **Balance**: `npx vite-node packages/fleet/scripts/balance.ts -- 12` plays AI against AI across faction
  matchups from both seats. After tuning firepower, the Lancer's hull, the Tyrant's tokens and the Marauder's
  cost, the factions win about equally, and small ships are destroyed in about half of their battles, big
  ones in about one in six.
- **Client** (`apps/web/src/fleet/`):
  - `fleetUi.ts`: the fleet builder (points budget, hulls per side, random fleet; remembered), and the battle.
    The battle's panel has activate, attack (zones grouped, dice and expected damage shown, the AI's choice
    preselected, Fire to confirm), accuracy locks, defend (tokens, the Evade die, the Redirect zone, a damage
    preview, Best defense), and move (dots, the suggested move preselected, warnings for collisions and
    leaving the table). It also has a ship card (shields and dice per zone, hull, speed, tokens), a log,
    banners and the end screen.
  - `fleetScene.ts`: its own Three.js view of the 6'×3' table. It draws the library models on bases with zone
    lines, shield badges per zone, name plates with hull pips and speed, arcs banded by range, target zones,
    lines of sight, the maneuver ruler with a ghost and its path, impacts and explosions. Shots use the squadron game's weapon
    effects (`apps/web/src/shotFx.ts`, scaled up 2.6×): red dice fire turbolasers (lasers in the side's colour),
    blue dice ion arcs, black dice missiles; a ship's fire at squadrons and fighters' attacks are lasers, and
    bombers attacking a ship launch torpedoes.
    **Shield bubbles (prototype)**: each ship has an ellipsoid energy shell cut into one slice per hull zone
    (its arc). Slices only show while aimed at (a strong pulse: red for the target, team colour for the zone
    firing) or while one flares from shield damage. Shield counts float just outside the bubble; the ones on the
    far side of a ship hide unless the camera looks down from above. Damage looks as in the squadron game: a
    shield hit flares on that zone's slice where the shot struck (facing the attacker) with a ring rippling out
    and sparks; a hull hit throws sparks and a flash on top of the hull and jolts the model; a destroyed unit
    goes up in secondary blasts (ships), a core blast with fire, smoke, a ring, debris and a shockwave, and
    leaves wreckage that tumbles onto the table and fades. Bases are hidden by default; ☰ Menu → **Bases** shows them.
    The squadron `BattleScene` pauses while a fleet battle is open.
- **Tests** (`packages/fleet/test/fleet.test.ts`): zones split the base and the targeting points lie inside them,
  arcs and line of sight, range dice, obstruction, die faces, the tool, maneuver options, overlaps, leaving the
  table, each defense token and the suggestion, token states and locks, alternating activation, AI battles to
  a result, and seeded replays.

## As built (step 2): command dials

- **Engine** (`commands.ts`, `game.ts`): each round starts with a **command phase** (`commands` decision,
  simultaneous: every player with ships sends `setDials`). Round 1 fills each ship's stack to its command
  value; later rounds add one dial at the bottom. `viewFor` hides an opponent's dials.
- **Reveal**: activating pops the top dial (`reveal` decision): spend it or bank it as a command token. A dial
  that can't be banked (a token of that kind already held, or no room under the command value) is spent
  without asking.
- **Navigate** is now the only way to change speed: the dial gives ±1 and +1 click at one joint (never past
  2), the token ±1, and both ±2. The maneuver command carries `useToken`.
- **Concentrate Fire**: the attack command carries `concentrate` (a colour already in the pool) to spend the
  dial; after the roll a held token gives a `reroll` decision, before accuracies lock tokens.
- **Repair** comes right after the reveal (`repair` decision) when the Repair dial was spent or a Repair
  token is held: points from the dial and, if wanted, the token (half, rounded up). 1 point moves a shield to
  an adjacent zone, 2 recover a shield, 3 repair a hull damage. `suggestRepair` fixes hull when it's cheap
  enough, else the shields of zones facing the most enemies.
- **AI**:
  - **Dials**: `chooseDial` plans Navigate when the ship's course runs toward an edge, Repair when it's
    hurt, otherwise Concentrate Fire once the enemy is close.
  - **Reveal**: it banks Concentrate Fire with nothing to shoot and Repair with nothing to fix.
  - **Navigate token**: it spends one only when that clearly improves its move.
  - **Edges**: with speed locked, the AI first lost ships off the table, because big ships need three moves
    to turn away from an edge. So its move scoring now checks that the ship can keep flying on the table
    for the rounds left (up to three), using the Navigate dials it has queued (`staysOnTable`,
    `futureNavs`). In the balance run no ship is lost off the table, and the factions stay even.
- **Client**:
  - **Command phase**: player-facing text calls dials **orders**. The panel shows one ship at a time ("Orders
    for Bastion Cruiser, ship 1 of 2"): the camera glides to it and rings it, a line says how many rounds it plans
    ahead (and which orders it already has), and each new round gets three named buttons with the chosen order's
    effect under them. Back, Next ship, Done: start the round, and Use suggestions for all. (The first design, all
    ships and rounds on one screen with icon-only buttons, confused testers.) With two players a hand-over screen
    comes before each player's orders.
  - **Reveal**: "Bastion Cruiser's order: Concentrate Fire". Carry it out now, or save it as a token, with what
    each does and why the suggestion picks it.
  - **Repair**: a points budget, the token toggle, buttons for each possible fix, the plan, and Suggested.
  - **Reroll**: tap a die.
  - **Attack**: a Concentrate Fire colour choice.
  - **Move**: a Navigate token toggle that redraws the dots.
  - **Ship card**: shows the stack (only to its owner) and the tokens.
  - **Log and banners**: for reveals, repairs and rerolls.

## As built: bigger ships, camera and table sizes

- **Story lengths**: every hull carries `lengthM`, its true length in metres (`FleetShipDef.lengthM`, and
  `ShipType.lengthM` in the squadron engine): fighters 9–16 m, freighters 30–60 m, corvettes 140–150 m,
  frigates 280–300 m, the Bastion 650 m and the Tyrant 800 m. This story scale is the reference for how the two
  games relate (for a capital ship set piece in a squadron battle, a corvette at true scale is about 70 cm on the
  squadron table; frigates and up only fit in part). `apps/web/lineup.html?mode=table|story` shows every hull side
  by side.
- **Models overhang their bases**, like tabletop miniatures, with sizes drawn from the story lengths and squeezed
  to fit the table (`modelLength` in `fleetScene.ts`: 142 mm × (length / 150 m)^0.7). A corvette is about 2× its
  base, the Bastion about 3.5× and the Tyrant about 4×. The Tyrant is about 3.2 corvettes long, where the true
  ratio is 5.3. The rules still measure from the bases,
  drawn underneath with their zone lines and shield badges. Models float clear of the table, and shots,
  impacts, explosions and tapping follow the bigger models. The engine glow is toned down on capital ships.
- **Camera**: a low default angle. Follow mode (the default, remembered) glides close to each ship as it
  activates, films each attack from beside and behind the attacker looking past it at the target, and glides
  back after the damage. The command phase shows the whole table. **Overview / Follow** in the top bar switches
  modes. Moves are slower and the ships lean into turns.
- **Table size** (fleet builder): 6'×3', 4'×3' or 3'×3' (`TABLE_SIZES`). `FleetState.table` drives deployment
  (ships closer together on narrow tables), leaving the table, and the AI's edge checks. In the balance run
  no ship leaves the table on any size.

## As built (step 3): squadrons

- **Content** (`content.ts`, `SQUADRONS`): three squadron types a side, drawn as three of the squadron game's
  fighters in a V over a 35 mm round base.

  | Faction | Squadron | Speed | Keywords | Role |
  |---|---|---|---|---|
  | Coalition | Kestrel | 3 | Escort | Escort fighters |
  | Coalition | Javelin | 5 | | Fast interceptors |
  | Coalition | Anvil | 3 | Bomber, Heavy | Bombers |
  | Syndicate | Wasp Swarm | 4 | Swarm | Cheap interceptors |
  | Syndicate | Corsair | 4 | Rogue | Raiders |
  | Syndicate | Hammer | 2 | Bomber, Heavy | Bombers |

  Each has hull, guns against squadrons and against ships, and Brace or Scatter. Ships gained anti-squadron
  guns (`FleetShipDef.antiSquadron`).
- **Rules** (`squadrons.ts`, `game.ts`):
  - **Distances**: distance bands 1–5 (83–305 mm, base to base). A squadron moves anywhere within its speed's
    band, clear of ships and squadrons.
  - **Engagement**: an enemy squadron at distance 1, unless Heavy, engages it. An engaged squadron can't move
    and may attack only the squadrons engaging it, and only Escorts if any of them is one.
  - **Squadron attacks**: at distance 1, a squadron (anti-squadron guns) or a ship's hull zone (battery, line
    of sight as for ships). Without Bomber, critical hits do no damage to ships
    (`AttackInProgress.weakCrits`).
  - **Ship attacks on squadrons**: anti-squadron guns from a zone that hasn't fired, by the normal range
    rules. This replaces the plan's "close range only".
  - **Squadron defense**: no shields, all damage goes on the hull. Scatter cancels the whole attack; Brace
    and Evade as for ships. Swarm fires a missed shot again by itself.
  - **Squadron phase**: after the ships. Players alternate, two squadrons each, first player first. Each
    squadron moves or attacks (Rogue both).
  - **Squadron order**: carried out right after the reveal (and repair), before the ship's attacks. It
    activates up to the ship's squadron value of unactivated friendly squadrons within close–medium range;
    a Squadron token adds one. Each moves and attacks in either order, and then sits out the squadron phase.
  - **Ships end on squadrons**: the squadrons are pushed to the nearest free spot (`displaceSquadrons`).
  - **End of battle**: a battle still ends when a side has no ships. Destroyed squadrons score their points.
  - **Left out for now**: Counter (it needs a reply attack in the middle of another), and a ship's extra
    squadron targets from one zone.
- **AI**:
  - **Attacks**: squadrons attack when worthwhile, preferring kills and bombers among squadrons and damage
    through the shields on ships.
  - **Movement**: they score spots in their reach. Fighters close on enemy squadrons (bombers first), bombers
    go for weak ship zones and keep clear of fighters.
  - **Orders**: ships plan the Squadron order when their wing is near and the enemy is close, and send the
    squadron with the best attack or the most to gain.
  - **Simulation**: in 18 test battles, squadrons made about 12 attacks a game and ships ordered 6 squadron
    activations a game. Bombers reached ships only now and then, because enemy fighters tie them up. That
    needs tuning; the Syndicate's cheap Wasps currently give it the edge in squadron-heavy games (12–6).
- **Client**:
  - **Fleet builder**: squadrons are part of each fleet, with a Squadrons section and Random fleet spending
    about a quarter of the points on them.
  - **Squadron order panel**: lists the squadrons in reach, ringed on the table.
  - **Squadron phase panel**: lists your squadrons, with what engagement means.
  - **Squadron panel**: the move disc on the table (tap a spot inside it, then Move here), attacks with odds
    ("likely 1–3 damage · 40% to destroy it"), and Done.
  - **Ship attacks**: ship attack lists include squadrons.
  - **Defend and lock-on**: work for squadrons.
  - **Table and card**: squadron cards (guns, keywords explained, tokens), squadron moves animated, a
    SQUADRONS banner, and the Squadron order is offered in the orders panel only to fleets with squadrons.

## As built (step 4a and 4b): damage cards, obstacles, deployment

- **Damage cards** (`damage.ts`, `DAMAGE_CARDS`):
  - **The deck**: 27 cards, shuffled from the seed and hidden by `viewFor`.
  - **Dealing**: every point of hull damage to a ship deals a card (`FleetShip.cards`; `damage` counts them).
    When an attack with a critical hit gets damage through (and isn't from a squadron without Bomber), the
    first card is face up, unless the defender spends **Contain**.
  - **The nine cards**:

    | Card | Effect |
    |---|---|
    | Damaged Engines | Top speed −1 (`shipTopSpeed`) |
    | Damaged Battery | The struck zone fires one gun fewer (`zoneDice`) |
    | Shield Failure | Every zone loses a shield, once |
    | Comms Noise | Orders can't be saved as tokens (`canBank`) |
    | Hull Fire | One more damage at the end of the round, then out |
    | Damaged Repair Bay | Engineering halved |
    | Jammed Controls | A ready defense token is exhausted, once |
    | Targeting Glitch | Its lock-ons do nothing |
    | Structural Damage | One more card |

  - **Repairing**: repairing hull removes a card, face-up ones first. Squadrons don't take cards.
- **Obstacles** (`obstacles.ts`):
  - **Placement**: a random set from the seed, kept between the deployment zones and 100 mm apart. On a 6'
    table: three asteroid fields, two debris fields and a station; four obstacles on smaller tables.
  - **Effects**: a ship that ends its move on one is affected. An asteroid deals a damage card; debris deals
    2 damage to the zone with the most shields (shields first); the station removes a damage card, or else
    recovers a shield.
  - **Obstruction**: obstacles obstruct attacks like ships do. Squadrons fly over them unaffected.
  - **AI**: steers off rocks and debris, and onto the station when it's hurt.
- **Deployment**: `FleetSetup.deploy` starts the battle with a `deploy` phase.
  - **Order**: players alternate one unit at a time, ships first, then squadrons.
  - **Placement**: each unit goes anywhere wholly inside its zone (300 mm from its edge), clear of obstacles
    and units. Ships also choose a starting speed.
  - **Auto**: `autoDeploy` places the rest of a player's units at their line-up spots, or the nearest legal
    ones. The AI places one at a time the same way.
- **Balance**: damage cards tilted battles toward the Syndicate's close-range brawlers.
  - **Changes**: the Bastion got Contain back, and both escorts now cost 42.
  - **Result**: overall even again (12–13, with 11 draws).
  - **Still open**: the draws are nearly all the flagship duel (Bastion and Lancer against Tyrant and Cutter),
    where neither flagship dies in six rounds. Objectives (4c) should break those ties.
- **Client**:
  - **Fleet builder**: Obstacles and "Place my own ships" options, both on by default.
  - **Obstacles on the table**: the fighter game's rock and debris art, and a station model.
  - **Deployment**: a lit zone band and a hologram following the pointer (red base outline where it can't go).
    Tap to choose a spot, pick a starting speed, then Deploy here, or place all automatically.
  - **Damage**: CRITICAL banners and log lines for face-up cards; a ⚠ count on the ship's label; cards listed
    on the ship card. The defend preview warns when a card will land face up, and Contain explains what it
    stops.
  - **Log**: lines for fires and obstacle effects.

## As built (step 4): upgrades and commanders

- **Data**: `packages/fleet/src/gear.ts` has 17 upgrades in five slots (officer, gun crew, weapon, hangar, systems)
  and three commanders a side. Each hull has its own slots, one upgrade per slot.
- **Effects**: gear only lists effects (stats, shields, extra guns, missed shots fired again, Navigate, tokens,
  triggers). `effects.ts` is the only place that reads them; no rule checks for an item by id.
- **Commanders**: aboard a flagship you choose. They help every ship in the fleet until the flagship is lost, and
  their points and its upgrades' count with their ship. They never change hull or shields, which would be messy to
  lose mid-battle.
- **Orders and tokens**: Veteran Helm, Hangar Crews and Okoro's extra squadron work on a carried-out order, not a token.
- **Missed shots fired again** happen automatically and are part of the odds shown.
- **AI**: it uses gear through the same helpers. It needs a clearly better move (`NAVIGATE_MARGIN`) before it spends
  a Navigate token or gear's extra speed; without that, simulation showed it was worse off for having them.
- **Balance**: `scripts/gear.ts` measures one item at a time: the change in points margin with and without it.
  Fleets with 50 points of random gear, no squadrons, 600 AI battles: Coalition 381, Syndicate 204, 15 draws. The
  same battles without gear: 272, 162, 166 draws.
  - **Still open**: Admiral Voss is strong for the AI even at 28 points; Veteran Helm and Signals Officer do little for it.
- **Client**: slots and commander in the fleet builder (`fleetChoice.ts` holds the saved setup), random fleets with
  gear, chips on the ship card and in the orders and move panels, gear named in odds and the log, and banners.
  Icons are in `gearIcons.ts`. The Fleet Academy has no gear.

## As built: open space

At tabletop scale the fleets were about 100 mm apart by the end of round 2, with models up to 460 mm long: too
cramped to read or plan. This is a video game, so the battle no longer keeps tabletop measurements.

- **Battlefield** (`TABLE_SIZES`): Close quarters 2400×2000, Open space 3200×2600 (default), Deep space 4000×2800.
  Battles last 8 rounds.
- **Ranges** doubled (close 246, medium 374, long 610); a point of speed is 105 (was 70).
- **Hull footprints** (`FleetShipDef.footprint`) replace the bases: rules, collisions and models share one size.
  The largest ships are drawn smaller. Ships move about their middle.
- **Retreat**: a ship whose middle leaves the field is out of the battle, for half its points. A commander aboard is lost.
- **AI**: each ship closes to the range where its guns do best (`preferredRange`) and avoids crowding other hulls.
- **View**: no board, only space. The edge shows only when a planned move ends near it or beyond it.
- **Tactical map** (top bar): straight down, with hull outlines, everywhere each enemy could end its next move,
  and the chosen ship's ranges and arcs, measured from its hull zones as the rules do.
- **Balance**: the Cutter has hull 6 and one more shield at the front and sides, for the longer approach.
  AI battles are close to even overall, but single matchups and field sizes still lean either way.

## As built: original capital ship models

Every hull has an original model. The library models are only a fallback, for one that fails to load.

- **Lancer** (Coalition: bright, smooth, flush plates, blue light): a drooped lance prow over an open jaw with the spinal
  gun, a wasp-waisted body, two blade-tipped sponsons that carry the broadside turrets and swell into engine nacelles, a
  conning tower and twin canted sails.
- **Cutter** (Syndicate: bare gunmetal, thick lapped scales, amber light): a stag beetle. Two hooked, toothed claws round a
  maw of three cannon, a humped back tapering to one huge engine between two small ones, a bridge set off-centre.
- **Warden** (Coalition, a carrier): a gatehouse. Two tall axe-bowed hulls side by side, an open flight deck running the
  whole way between them, and the bridge arched over it. Lit broadside galleries in the outer flanks. It shares the
  Lancer's kit and scale.
- **Marauder** (Syndicate): a war hammer. A slab of armour as wide as the ship with three great cannon in its face and a
  ram beneath; a spine in banded armour, fire showing between the bands, turning a six-shot missile revolver; a flared
  stern. It shares the Cutter's kit and scale.
- **Bastion** (Coalition flagship): a star fort. A barbed spearhead of a bow with the long siege guns, a slim keep running
  through a great launch ring, arrowhead gun platforms round the ring, a two-tier citadel with spires, shield projector
  domes. It shares the Lancer's and Warden's kits and scale.
- **Tyrant** (Syndicate flagship): an armoured leviathan. A great horned head with three tiers of cannon in its toothed jaws, a
  broad body under two lapped shells, a heavy stern with five engines, the bridge off-centre on the head.
  It shares the Cutter's and Marauder's kits and scale.
- **Bays**: the Warden and every flagship has a bay fighters can really fly through, sized for the squadron fighters as
  fleet battles draw them (about 11 mm long and wide). No model fighters are parked in them: they never match the real ones.
  The Bastion's bay is its launch ring: the two wells between ring and keep are open top to bottom under an energy field.
  The Tyrant's is the lit slot between its shells and its lower hull: straight through from side to side, in three openings. The Warden's is about 23 mm wide and 13 mm high under the bridge: in at the stern,
  out at the bow.
- **Launching**: squadrons fly out of the nearest friendly carrier's bay to where the rules put them, at the start of the battle or
  as each is placed. It's only for show: no rules, and a fleet without a bay just starts on the table. The Warden's leave over
  the bow in single file, the Bastion's rise through a well's energy field, the Tyrant's go three abreast out of the side.
  The opening launch is filmed from beside the first player's carrier (not on the tactical map), can be skipped, and is left
  out for players who ask for reduced motion. The lanes are in `apps/web/src/fleet/launch.ts`, measured on the models: if a
  bay changes, they must too. The flying is `launchSquadron` in `fleetScene.ts`.
- **The guns follow the rules**: the big mounts are where each hull's dice are.
- **Source**: `apps/web/src/assets/<ship>/`: `<ship>_hull.py` (Blender: hull, armour plates, fittings) and
  `<ship>_kit.sculta` (guns, engines, sensors). Rebuild commands are at the top of each `_hull.py`. The sculpting tools
  they share are in `apps/web/scripts/ship_sculpt.py`.
- **Loading**: `loadFleetModel` (`shipAsset.ts`) uses a hull's own model if it has one (`fleetModels`), else the library's.
- **Weight**: with textures, the Lancer is about 54k triangles and 3.4 MB, the Cutter 37k and 2.8 MB,
  the Warden 72k and 3.9 MB, the Marauder 41k and 3.0 MB, the Bastion 100k and 5.2 MB, the Tyrant 78k and 4.7 MB. Not yet tried on a
  phone.

### The squadron ships, in the same style

The squadron game's seven ships (also the fleet battle's fighters) are made the same way: plates over a dark hull, bare
machinery in the gaps, swept fins.

- **Coalition look** (silver, team colour in blocks, blue light): Kestrel, Javelin, Anvil, Wayfarer, Medevac Tender.
- **Syndicate look** (lapped gunmetal scales, honed silver points, amber slits): Wasp, Bulwark.
- **One scale**: all are modelled at about 3.2 game units to a model unit, so plates, guns and engines match from ship to
  ship. They share `kestrel/fighter_kit.sculta` (cannon, torpedo, intake, bomb, turret), with the Lancer's or the Cutter's kit.
- **Baked lengths are unchanged**, so sizes in play and the launch lanes are too.
- **Swivelling turrets** (Anvil, Wayfarer): `put(..., turret=True)` names the parts `turret_*`, which the game turns with the arc.
- `panel` in `ship_sculpt.py` sets the size of the fine panel lines: about 2 on these, or they turn to brickwork.

## Fleet Academy (the tutorial)

The fleet battle's flight school (`apps/web/src/fleet/academy.ts`), reached from the top of the Fleet battle
screen. It has six lessons, one idea each:

| # | Lesson | Teaches |
|---|---|---|
| 1 | Hull zones and firing | Activating, zones, shields, ranges. The enemy is a drone that never fires |
| 2 | Speed and turning | The dots, speed, Navigate, the edge. The drone crosses ahead of you |
| 3 | Orders | The orders panel, reveal, Concentrate Fire, Repair, tokens |
| 4 | Taking fire | Defense tokens, lock-ons, critical damage. Survive four rounds against a Tyrant |
| 5 | Squadrons | Squadron phase, engagement, bombers, the Squadron order |
| 6 | Full battle | Deployment, obstacles, everything, on a 4'×3' table |

- **A lesson** is data: a fixed set-up (fleets, placements, starting speeds, table, rounds), the enemy (a
  drone or the AI), a goal (destroy, survive or win on points), and coach tips keyed to the first time a
  decision or event comes up (`CoachOn`).
- **Orders before lesson 3**: lessons 1 and 2 give and carry out the player's orders for them
  (`autoOrders`).
- **Coach cards** queue when several trigger at once.
- **Debrief**: Next lesson, Try again, or back to the list. Completed lessons are remembered
  (`xw-fleet-academy`).
- **Tuning**: in simulation the AI playing your side meets each goal at these rates.

  | Lesson | AI meets the goal |
  |---|---|
  | 1 Hull zones and firing | 12 of 12 |
  | 2 Speed and turning | 6 of 12 |
  | 3 Orders | 12 of 12 |
  | 4 Taking fire | 12 of 12 |
  | 5 Squadrons | 8 of 12 |
  | 6 Full battle | 8 of 12 |

  Lesson 2's drone starts slow and crosses ahead; lesson 5 is won on points against a Cutter, not by
  sinking a Marauder.

## Build steps

0. **Core split** (built): `packages/core` with the RNG, geometry, obstacles, roller and contract types; the squadron
   engine re-exports them and its tests pass unchanged.
1. **Ships only, playable** (built):
   - hulls, zones and shields; the three dice; Brace, Redirect and Evade;
   - speed and clicks with dots, overlaps;
   - two attacks per activation, alternating activation, 6 rounds, points win;
   - no command dials: speed changes by ±1 freely, once per activation, as a stand-in for Navigate;
   - a basic AI, the client table, ship cards and prompts, three hulls a side;
   - AI-vs-AI test battles.
2. **Commands** (built): the dial stack, spend or bank, tokens, the four commands (Squadron does nothing until
   step 3), the repair panel, and the AI planning dials.
3. **Squadrons** (built, Counter left for later): tokens, engagement, the Squadron phase and command, Scatter, the first keywords, and the AI
   for them.
4. **Depth** (4a damage cards, 4b obstacles and deployment, and upgrades and commanders built):
   - damage cards;
   - upgrades and commanders through effects as data;
   - a fleet builder with points;
   - obstacles and deployment;
   - objectives (a first three: an assault, a defense, a navigation one);
   - online play.
5. **Linking layers**: capital ships in squadron battles, then fleet ↔ squadron outcomes in missions and the
   campaign (`docs/MISSIONS.md`).

## Open questions

- Speed chart values and the yaw click size for our hulls, and whether the dots stay readable with 4 joints
  of options (fall back to the tool UI if not).
- Defense prompt pacing in fast games: always ask, or auto-defend by default with a setting?
- Fleet points budget for the first quick battle (two or three ships a side).
- Capital-ship scale factor on the squadron table.
