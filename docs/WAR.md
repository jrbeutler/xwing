# War map (demo)

A short war that joins the fleet, squadron and ground games. It is separate from the campaign and saves under its own key (`xw-war`).
What comes next is in `docs/WAR_PLAN.md`.

- `apps/web/src/war/rules.ts`: all the rules, pure functions on a `War`. Numbers to tune are here.
- `apps/web/src/war/soldiers.ts`: the soldiers, who goes by default, and what a mission does to them.
- `apps/web/src/war/warUi.ts`: runs the war's places and gives the orders.
- `apps/web/src/war/bridgeUi.ts`, `bridge.css`: the bridge's controls, and the end of the war. `briefing.ts`: what each person there says.
- `apps/web/src/war/mapUi.ts`, `map.css`: the map's controls.
- `apps/web/src/war/advice.ts`: the best order for each leader this turn.
- `apps/web/src/war/shipyard.ts`, `dock.ts`: Forces, Ships. The controls, and the 3D dock behind them.
- `apps/web/src/war/warMap.ts`: the hologram map. It draws a `MapView` and knows no rules.
- `apps/web/src/war/auto.ts`: auto-resolve, where the AI plays both sides of the real battle.
- `apps/web/src/war/debrief.ts`, `debriefUi.ts`, `debrief.css`, `parade.ts`: the battle results: what to show, the page, and the 3D line-up.
- `fightWarBattle` in `fleet/fleetUi.ts` and `showWar` in `main.ts` run the battles and hand back the results.

## Places
- `apps/web/src/shell.ts`, `shell.css`: the command bar, the fade between places (`travel`), and the look every menu and panel shares.
  It runs along the top, or the bottom of a phone. The campaign's command ship uses it too (Missions, Hangar, Pilots, Med bay).
- The war's places are Bridge, Map and Forces, switched by `goTo` in `warUi.ts`. Forces is everything you own, under four tabs (`showSub`):
  Ships (`shipyard` in the code), Fighters (`hangar`), Crew and Med bay. It reopens on the tab last used. A war opens on the bridge; a battle returns to the map, after its results.
- **Bridge**: the room fills the screen, round the map's hologram and in the map's own scene, so bridge to map is one camera move (`WarMap.look`). Five people stand
  in it: Admiral (fleets), Ace (fighters, pilots), General (soldiers), Engineer (ships) and Medic. A tag over each head counts what they have for you. Tap one and the camera
  goes to them: what they say, a button that opens it, and the rest of their list; a flick brings the next. The first thing to do is always on a button under the room.
  The table opens the map, the window shows your fleets, and the log is on a console. The lights pulse red while raiders are attacking.
- **How the bridge is drawn**: `bridge.ts` is the people, the cameras and what is outside. The room is either its own plain boxes (Simple) or `bridgeFine.ts`
  (Detailed and Full), loaded only when wanted; until it is in, only space shows, and if it fails the plain one is used. Its pieces come from `tools/ground/kit_bridge.py`
  -> `assets/bridge/kit.glb`, in the battlefields' scanned paint. The General wears the detailed armour.
- **The crew up close**: `war/people.ts` hands out the plain models (Simple, or if the others fail to load) or the detailed ones of `crewFine.ts` (Detailed and Full) to the bridge, Crew, Med bay and battle results.
  Those are built by `tools/characters/fullbody/fine.py` -> `assets/crew/fine/`, one model and three pictures each; the lean faces, and the portraits', come from `tools/characters/portraits/lean.py`. Eyes blink, mouths move with talk, and eyes are shut in bed.
- **The med bay** is `ward.ts` with its plain room, or `wardFine.ts` and `tools/ground/kit_med.py` -> `assets/med/kit.glb`. A view is made again when Graphics has changed since (`perDetail`).
  Full adds soft shade in corners (`ContactShade`). The setting (`graphics.ts`) is the one ground battles use; the war's menu has it too. `WarMap.rest` frees the graphics
  card when a battle starts.
- **Worlds**: every planet in the game is a `Planet` (`planet.ts`), at every setting: one map of land and one of cloud (`tools/ground/worlds.py` -> `assets/space`),
  coloured by `WORLDS`, one for each system of the war. Only the station battlefield's world has its own picture.
- `war/attention.ts`: what needs the player, which place deals with it and who reports it. The bar counts it. `briefing.ts` joins it to `advice.ts`, by person.
- **Map**: the hologram fills the screen, upright on a tall one (home at the bottom, the front at the top). `WarMap.clear` tells it what the controls cover,
  and it centres on the rest. Three levels, each one tap in and × (or empty space) out: every world, with a button for each leader's best order; one world
  (`focus`), with its three steps and a card for each thing to do; one order, with what winning and losing bring, who goes, and a start button.
  A raid on one of your worlds opens its order straight away.
- **Best orders** (`advise`): marked on the leaders' buttons, the worlds and the cards. It uses only what the player can see. With every battle
  auto-resolved and simple shopping (repairs, a commander, squadrons, then ships), following it won 7 of 10 wars on Easy, 20 of 40 on Normal and
  6 of 10 on Difficult. Reactor raids are not suggested: they cost soldiers and won no more wars.
- A hologram always means the star map. In Ships the chosen ship slides out of its berth: drag to turn it, swipe its name for the next. Its slots are buttons
  wired to the hull, their upgrades come up as cards, and what is fitted shows as a module on the hull (`MOUNTS`; models: `tools/attachments`).
  A ship away from Haven can be looked at but not changed. One being built is plated
  as far as the work has reached, with bare frames beyond.
- **Battle results** (`debriefUi.ts`): after every battle, played or auto-resolved. Who fought walks out and lines up, each over a column with their kills, experience and
  what became of them; whoever was lost leaves a red light. A fleet shows its ships, with the pilots who led squadrons below. Then a card for each thing it leaves to do
  (train someone, fit a new part, treat, repair, free the captured), which opens the place for it, on that person if there is one. A tap skips the walk.
  `results(before, after, fought)` compares the two wars, so it decides nothing. It is not saved: a reload goes on without it.
- **Crew** (`crew.ts`, 3D view in `quarters.ts`): one pilot or soldier at a time on a platform, laid out like Ships. A flick, the arrows or the row of faces brings
  the next; a slower drag turns them. Under each face is a bar with
  their experience toward the next upgrade, and a green "Upgrade" once they have it (`progress.ts`). Crew opens on someone who is ready, unless a card asked for someone else, and a button jumps to the next. Kit shows on the body (`ground/kit.ts`; models: `tools/attachments`), here and in battle. A pilot's suit and skin follow
  their portrait (`pilotLooks.ts`). Recruits can be looked over before hiring. The campaign keeps its own list (`crewRoom` in `campaign.ts`).
- **Fighters** (`fighters.ts`, 3D view in `flightline.ts`): one fighter at a time on a launch pad, laid out like Crew. Gear shows on the hull, and a slot marked
  "Spare ready" has a part for it in the armory. The last stop is the shop, where each hull can be looked over before buying.
- **Med bay** (`med.ts`, 3D view in `ward.ts`): three healing beds, with whoever is in them. Those who need treatment are cards below, the worst first; treated, they
  walk in and lie down. A bed can be looked at from close by. The wall names the lost, and a captured pilot's card leads to where they are held.
  More beds appear when more than three are hurt at once. The campaign keeps its own med bay (`medBay` in `campaign.ts`).
- The four 3D views share `stage3d.ts`: renderer, slot lines, turning by hand, and centring on what the controls leave free.
- One place per job: orders and battles on the map, ships, repairs and recruiting in Ships, fighters and their gear in Fighters, training in Crew.

## Rules
- **Levels** (`LEVELS`, chosen when a war starts): Easy, Normal and Difficult differ in supplies, income, when the second raiding group
  forms and when enemy ships are refitted. The simulated player won 80%, 53% and 41% of 160 wars each (half with raids, spying and
  sabotage, half without; margin about 8 points). Targets are 75, 55 and 40. Re-measure after changing any war rule.
- Five systems. Take Blackreef by the end of turn 14 (`LAST_TURN`) to win. Losing Haven loses the war.
- **Leaders** (`LEADERS`, `used`): the Admiral, the Ace and the General each give one order a turn: an attack, a squadron mission, a ground
  mission. Every fleet can also move one system (`move`); a fleet moves or attacks, not both. `endTurn` then moves the raiders.
  Spending supplies and arranging fleets take no time.
- **Taking a world** takes three steps, each at least a turn after the last:
  1. Space: win the fleet battle, or move in if nobody guards it. You hold its orbit (`holdsOrbit`) while a fleet stays there.
  2. Skies (`skies`): the squadron destroys the air defenses. Losing orbit loses them. Won: 1 air strike; won without a loss: 2.
  3. Capital (`groundFight`): up to four soldiers take the command center, on the map in `GROUND`. A company stays to hold the world.
  Failing step 2 or 3 adds a company to the garrison. The garrison sets how many enemies the capital has (`extra`; 4 is usual).
- **Breakthrough** (`breakthroughProblem`, `Plan.chain`, `War.chain`): steps 1 and 2 in one turn, for the orders of both the Admiral and the Ace. Win the fleet
  battle and the squadron goes for the skies at once: nothing else can be done until it has flown or is called off (`callOff`). Lose no ship and the air defenses are a fighter
  short (`skyGuard`), on top of what a reactor raid takes. Lose the fleet battle and both orders are spent; lose only the skies and the orbit is kept.
  Pilots shot down leading squadrons can't fly the second battle.
  Auto-resolved on Normal with simple shopping, a player who used it whenever an attack was advised won 14 of 35 wars, against 7 of 32 without (margin about 22 points,
  so not settled). `advise` doesn't suggest it yet, and the levels' win rates have not been measured again.
- **Blockade**: every `GROWTH` turns each enemy world gains a company, unless your fleet is in its orbit. A fleet over Blackreef also stops new raiders forming.
- **Reactor raid**: once per world, before its skies are won. Winning leaves the air defenses a fighter short (`dark`).
- **Soldiers**: six to start (one of each role, a second assault), up to eight. Lost ones are replaced up to four. 
  6 XP (`TRAIN_XP`) buys one of their role's two abilities for good (`TRAINING`), and supplies buy kit: one thing in the pack, one on the gun (`GROUND_GEAR`, `equip`).
  Kit taken off goes to the stores; it is lost with a soldier who dies.
  They share the pilots' Crew screen and the med bay. Portraits: `soldierFaces.ts`.
- **Hospital**: three beds, shared with injured pilots. The third time a soldier goes down without treatment kills them; treatment takes a turn
  for each time down and resets the count. Someone put to bed can be called back the same turn (`discharge`), as hurt as they were.
- **Fleets** (`Fleet`): up to three, of up to five ships and four squadrons. They split, swap and merge where they meet (`transfer`, `merge`);
  joining ships that have moved uses up the fleet's move. Fleets next to the same target can attack together, up to five ships in all.
  The command ship is with the main fleet (`main`): pilots, fighters and soldiers travel with it, so missions, raids and assaults start
  there. If that fleet is lost, the command ship gets away to the nearest other one.
- **Alert** (Unaware, Normal, Warned, Fortified) sets the size of a system's defense and who places ships first.
  It settles back after two quiet turns.
- **Intel** (`intelOf`): nothing is known of a system until you are next door (capital ships, number of squadrons, alert).
  A spy flight shows everything for four turns. The Relay tracks the raiders.
- **Attack plan** (`Plan`): which ships and squadrons go, and the approach: straight in, a feint
  (a ship left behind draws the raiders off and takes 1 damage) or a bombardment (win and the garrison loses a company, but you place first).
- **Missions** (each once per system, except the jailbreak): spy flight (reaches two systems; intel, they place
  first), sabotage (the biggest ship starts at half hull), relay strike (raiders next door can't reinforce; alert falls),
  jailbreak (frees captured pilots). Failing, or leaving a pilot behind, raises the alert.
- **Pilots:** the campaign's roster code, with the turn as its mission index. The Medevac flies every mission. Rescued pilots
  sit out a turn; captured ones are held at the system for five turns, and are freed by a jailbreak or by taking it.
  The player picks each mission's crew and ships (`Crew`), or takes the suggestion.
- **Squadron leaders** (`leadersOf`): pilots lead squadrons in fleet battles, chosen in the attack plan (the best by default, and
  always in defense). They live aboard the command ship, so only where the main fleet fights, and not while resting. A leader adds
  1 hull; a veteran (initiative 4+, `VETERAN`) also a shot in each attack. They earn 2 XP, +1 for a win and +1 per kill. If the squadron
  is destroyed, its leader is picked up and sits out a turn when the battle was won, and is captured when it wasn't (`leadersHome`).
- **Fighters' gear** (`FIGHTERS`, `GEAR`): `outfit` fills or swaps a slot in one go, using a spare if there is one and buying it if not; what comes off goes
  to the armory. While raiders attack only spares can be fitted. None of it takes a turn. A fighter shot down is lost with its gear; Haven keeps the hangar at four or more
  with plain Kestrels. The requisition limit rises at turn 10.
- **Shipyard** (`shipyard.ts`, 3D view in `dock.ts`): two slips at Haven (`BUILD`). A finished ship joins a spare fleet there or starts
  one (`launch`), and waits on its slip if there is no room. Refits use the fleet game's own slots and upgrades (`refit`): a third of their points in supplies, only for ships
  at Haven, and what is taken off is kept in `stores`. One commander leads (`assign`): a quarter of their points to join, free to
  move after that. A lost ship takes its upgrades with it; its commander escapes to Haven and needs a new ship.
- **Supplies**: `income` is the level's (3 to 5 a turn) plus what the systems you hold pay (`pays`: Depot 2, Gate 1). Winning a mission pays a fixed reward
  (`rewardOf`): supplies, fighter gear, or a capital ship upgrade. Each enemy capital ship destroyed is salvaged (`SALVAGE`), win or lose.
- **Convoy raid**: destroy two freighters next door for 8 supplies. One runs every three turns (`CONVOY_EVERY`).
- **Enemy refits** (the level's `refits`; Difficult's here): from turn 5 their ships carry one upgrade each and Baron Krell leads Blackreef's fleet; from turn 9, two upgrades.
  Ships called out by an alert carry none. Spies show what is fitted.
- **Raiders** head for Haven, avoiding your fleets where they can. A second group forms on the level's `secondRaid` turn, and lost
  groups return after three turns. Attacks are answered one at a time. Fleets defend where they are; the squadron can defend
  another system, then rests a turn; Haven has a home guard, which turns out if fewer than three ships are there. A drawn battle goes to the defender.

Not in yet: story, the other chained missions (`docs/WAR_PLAN.md`).
