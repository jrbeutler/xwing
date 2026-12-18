# The long campaign: three acts, thirty operations

The campaign after flight school runs in **three acts**. An act is not a fixed list of operations: it is a
**goal**. The squadron starts Act I with four bare Kestrels and must **earn** every ship and every piece of gear
by winning missions. Once it holds everything on the act's **checklist**, the act's finale opens. How many
missions that takes depends on how well the squadron flies. The campaign's other job is to **teach the whole
game**: every ship and every piece of gear arrives through the story, as a mission's reward, with a coach tip the
first time it flies.

## How an act plays: a goal, not a schedule

- **Nothing is handed out.** There is no gear at the start of an operation. A won mission's reward goes into the
  armory as spares; a lost mission earns nothing.
- **The checklist** (`ACT1_GOAL`) is what the squadron must hold before the finale: ships of a hull, and units of
  gear fitted or spare. It counts what the squadron holds *now*: a ship shot down takes its gear with it, and can
  take a tick off the list.
- **Missions can require gear** (`requires`: upgrade ids, or `ship:<hull>`). Ironjaw needs Proton Torpedoes (lasers
  won't crack it) and Hull Plating; Picket Line needs Concussion Missiles. A locked mission shows on the board under
  **Not yet**, with what it needs: something to aim for.
- **The board is built from where the squadron stands.** The act's written missions are grouped in **chapters**
  (the old operations 1-9). A chapter's missions come up from the stage before it to the stage after (the stage is
  the number of missions flown), and pass once the act moves on. A board offers three missions: story missions
  that earlier results set up and missions the squadron's gear has just unlocked first, then those whose reward
  fills a gap on the checklist, then the newest. Each written mission is flown at most once.
- **Second chances.** When an item on the checklist has no written mission left that could earn it (flown and
  lost, or its chapter long past), the board offers a **generated mission** for it (`generatedMission`: a raid,
  escort, defence, strike or search from the mission templates). So does a board that would otherwise offer fewer
  than two missions. Losses cost time, ships and spares, but never lock the act.
- **The finale** leads the board once the checklist is done, beside two other missions (the player may take one
  more job first). There is **no deadline**: threat keeps rising with every mission flown, so a long act is a
  harder one.
- **Coach tips** come the first time a piece of gear flies (`introduced` in the save), not when it arrives.

(How missions, boards, flags, the roster, ejection and the medic work is in `MISSIONS.md`. This file is the plan
for the long campaign and its gear.)

## The squadron's ships and gear

- **The hangar** holds the squadron's ships. Each is an individual airframe with a name, a hull and a loadout.
  The squadron starts with four Kestrels. The story adds ships: Javelins on loan, a captured Wasp, Anvil
  bombers, a Bulwark gunship, a Wayfarer freighter.
- **Who flies what**: before each mission the player picks the pilots for its seats and the ship each one
  flies. Roster pilots are fighter pilots; flying a bomber or freighter costs **1 initiative** (the skirmish
  off-class rule) until they cross-train (Act II). Story pilots fly their own pilot card and keep its ability.
- **The armory**: gear is **limited**. The squadron holds units of each item, and each unit goes on one ship at
  a time; the rest wait in the armory as spares. All of it is **earned**: see above.
- **Mission rewards**: most missions pay out on a win: spares salvaged, captured or given in thanks (two
  Proton Torpedoes from Ironjaw's magazine, Hull Plating from the ore hauler's shipwrights, Javelins lent by the
  traders). The board shows what each mission's win brings, and the debrief says what arrived. Rewards wait in the
  armory for the player to fit, and the first mission that flies an item opens with a coach tip on how it works.
- **Fitting** happens in the hangar between missions: a spare unit in a free slot, within the ship's
  **requisition limit** (the item's points, as in the squad builder): 12 points a small ship in Act I, 16 in
  Act II, 20 in Act III; medium ships +4. This keeps choices real: a Kestrel carries torpedoes and a droid, or
  armour and a cannon, not everything at once.
- **Losses**: a ship destroyed in battle is gone, **with the gear fitted to it**; only spares and gear on ships
  that came home remain. If the hangar runs short of ships for a mission's seats, standard Kestrels
  arrive, like replacement pilots. Special hulls (bombers, the gunship, the freighter) only come from the
  story, so losing one hurts.
- **Threat** also reads the squadron's gear: every 10 points of fitted gear among the ships flying adds to the
  experience the Syndicate answers.

## Act I: The Outer Reach

The raiders on the supply lanes, and Syl Ketch. Gear for the two fighters the squadron flies: modifications,
missiles, torpedoes, droids, sensors and cannons. The act ends in the Showdown at the outpost.

**The checklist** before the Showdown: 2 Javelin interceptors, 2 Hull Plating, 2 Shield Boosters, Concussion
Missiles, Proton Torpedoes, an Autocannon and an Ion Cannon.

| Ch | Title | Missions: what a win earns (and what flying it needs) |
|---|---|---|
| 1 | First Command | Supply Run: 2 Hull Plating · Raider Hunt: 2 Shield Boosters · Listening Post: the depot's location |
| 2 | Pressure | Sweep the Lanes: **2 Javelins** · Hold the Relay: Shield Booster · Depot Strike (after Listening Post): 2 Concussion Missiles · Take It Back (after a lost Supply Run): Shield Booster, Hull Plating |
| 3 | Long Reach | Ore Hauler: Hull Plating, 2 Concussion Missiles · Picket Line (**needs Concussion Missiles**): Concussion Missiles · Second Look (after a lost Listening Post) |
| 4 | Heavy Metal | Breakwater: 2 Proton Torpedoes · Ironjaw (**needs Proton Torpedoes, Hull Plating**): 2 Proton Torpedoes · Embers (after the depot's bombers escaped): Proton Torpedoes |
| 5 | Ghost Signals | Ghost Signal: Targeting Computer · Echo Patrol: Nav Droid · Night Convoy: 2 Shield Boosters |
| 6 | The Scrapyard | Salvage Rights: a **Wasp**, Rocket Pods · Junk Run: Collision Scanner, Nav Droid · The Cutter (**needs Proton Torpedoes**): 2 Rocket Pods |
| 7 | Counterstrike | Run the Blockade (**needs a Javelin**): 2 Autocannons · Downed Pilot: Kord, her Kestrel, Patch Droid · The Syndicate Ace (after setbacks): Targeting Computer |
| 8 | Static | In the Storm: Ion Cannon · Jammer (**needs an Ion Cannon**): Targeting Computer · Diplomatic Pouch: 2 Shield Boosters |
| 9 | Last Lines | Spoiling Attack (**needs Proton Torpedoes**): 2 Proton Torpedoes · Early Warning: Repair Droid · Hold the Line: 2 Concussion Missiles, Proton Torpedoes |
| — | Showdown | Final Assault or Defend the Outpost, once the checklist is done |

A squadron that wins everything it aims for reaches the Showdown in about ten missions; losses add generated
missions until the checklist is done. Story pilots: **Ilse Kord** (Downed Pilot).

## Act II: Into Syndicate Space (operations 11-20)

(Planned before the goal-driven acts. When Acts II and III are built, each "Arrives" item becomes a mission's
reward and a line on the act's checklist, as in Act I; the operations become chapters.)

Taking the fight to the Syndicate's depots and shipping. Bombers and ordnance that drops, then a gunship with a
crew. Pilots can **cross-train** in the hangar (XP) to fly bombers or freighters without the initiative cost.

| Op | Title | Arrives | Teaches |
|---|---|---|---|
| 11 | Prize Crew | **2 Anvil bombers**, **Proton Bomb** | Bombers; dropping bombs in the System phase |
| 12 | Cold Iron | **Ion Torpedoes**, **Ion Bomb** | Ion ordnance |
| 13 | Minefield | **Proximity Mine** | Mines: area denial |
| 14 | Schoolhouse | Cross-training; **Payload Expert**, **Ordnance Specialist** talents | Specialties |
| 15 | Big Iron | **Bulwark gunship**, **Dorsal Turret**, **Tactical Officer** | Medium ships; turrets; crew (Coordinate) |
| 16 | Broadside | **Heavy Laser Cannon**, **Gunnery Chief** | Bullseye; gunners |
| 17 | Field Hospital | **Combat Medic**, **Fire-Control System** | Crew abilities; keeping locks |
| 18 | Turncoat | **Ion Cannon Turret**; **Drav Okono** defects if the informant arc went well | Ion turrets; a freighter ace |
| 19 | Hold the Gate | **Second Gunner** | Firing twice |
| 20 | The Depot Station | (everything so far) | The Act II finale: assault the depot |

Story pilots: **Bram Holloway** (bomber ace, op 11 or 12), **Drav Okono** (op 18, branch).

## Act III: Endgame (operations 21-30)

The Syndicate's base and Mara Venn. The freighter arrives, the last gear, and missions that combine everything:
escorts with bomber strikes, defences with mines, multi-objective set pieces.

| Op | Title | Arrives | Teaches |
|---|---|---|---|
| 21 | Fast Mover | **Wayfarer freighter**, **Intelligence Agent** | A crew-heavy ship; peeking at dials |
| 22 | Signal Fires | **Signal Jammer**, **Steady Gunner** talents (freighter) | Jam |
| 23 | Wren | **Wren Tal** joins (Javelin ace) if found | A second ace |
| 24 | Grand Larceny | (combined) | Escort a bomber strike |
| 25 | Kira | **Kira Solace** joins (branch) | Outmaneuver |
| 26 | Burning Bridges | (combined) | Defend with mines and turrets |
| 27 | Tessa's Run | **Tessa Varn** joins (freighter ace, branch) | Freighter abilities |
| 28 | The Long Night | (combined) | A two-objective set piece |
| 29 | Ketch's Last Stand | (combined) | The final duel, if Ketch lives |
| 30 | The Syndicate Base | everything | The finale against Mara Venn |

## Pacing

- **Replacements** join at initiative 1 in Act I, 2 in Act II, 3 in Act III.
- **Threat**: one level per three missions flown (was two), plus the crew's experience and gear.
- **XP** stays at about 4 a mission: a pilot who survives the whole campaign reaches initiative 6 late in Act III.

## Building it

1. **Systems** (done with Act I): the hangar and armory, rewards from outcomes (nothing handed out), the act's
   checklist, gear-locked missions, boards built from the stage with generated missions as second chances,
   fitting with requisition limits, choosing each pilot's ship, losing ships, replacement Kestrels, coach tips
   for new gear, the off-class rule for roster pilots, gear in threat; limited gear (units and spares) and
   mission rewards.
2. **Act I** (done): nine chapters and the Showdown, as above.
3. **Act II**: cross-training, the bomber and gunship arcs, Bram Holloway and Drav Okono.
4. **Act III**: the freighter, the last aces, the combined missions and the finale.
