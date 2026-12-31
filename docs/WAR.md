# War map (demo)

A short war that joins the fleet and squadron games. It tests one question: is choosing what to attack, and how much
to prepare, fun? It is separate from the campaign and saves under its own key (`xw-war`).

- `apps/web/src/war/rules.ts`: all the rules, pure functions on a `War`. Numbers to tune are here.
- `apps/web/src/war/warUi.ts`: the panels (system, attack plan, pilots).
- `apps/web/src/war/warMap.ts`: the hologram map. It draws a `MapView` and knows no rules.
- `apps/web/src/war/auto.ts`: auto-resolve, where the AI plays both sides of the real battle.
- `fightWarBattle` in `fleet/fleetUi.ts` and `showWar` in `main.ts` run the battles and hand back the results.

## Places
- `apps/web/src/shell.ts`, `shell.css`: the command bar, the fade between places (`travel`), and the look every menu and panel shares.
  It runs along the top, or the bottom of a phone. The campaign's command ship uses it too (Missions, Hangar, Pilots, Med bay).
- The war's places are Bridge, Map, Hangar, Pilots and Shipyard, switched by `goTo` in `warUi.ts`. A war opens on the bridge; a battle returns to the map.
- `war/bridge.ts` is the room round the map's hologram, in the map's own scene, so bridge to map is one camera move (`WarMap.look`).
  Hangar and Pilots are likewise one scene.
- `war/attention.ts`: what needs the player and which place deals with it. The bridge lists it and the bar counts it.
- A hologram always means the star map. In the shipyard a ship in dock is solid, a ship away leaves its berth empty, and one being built is plated
  as far as the work has reached, with bare frames beyond.
- One place per job: orders and battles on the map, fighters and gear in the hangar, training in Pilots, ships, repairs and recruiting in the shipyard.

## Rules
- **Levels** (`LEVELS`, chosen when a war starts): Easy, Normal and Difficult differ in supplies, income, when the second raiding group
  forms and when enemy ships are refitted. The simulated player won 77%, 57% and 43% of 400 wars each (half with spying and sabotage, half
  without; margin about 5 points). Targets are 75, 55 and 40. Re-measure after changing any war rule. Wars saved before levels are Difficult.
- Five systems. Take Blackreef by the end of turn 14 (`LAST_TURN`) to win. Losing Haven loses the war.
- **Turns**: every fleet can move one system (`move`), and there is one big action (`acted`): an attack, a landing, a mission or a way
  station raid. A fleet moves or attacks, not both. `endTurn` then moves the raiders. Spending supplies and arranging fleets take no time.
- **Fleets** (`Fleet`): up to three, of up to five ships and four squadrons. They split, swap and merge where they meet (`transfer`, `merge`);
  joining ships that have moved uses up the fleet's move. Fleets next to the same target can attack together, up to five ships in all.
  The command ship is with the main fleet (`main`): pilots, fighters and troops travel with it, so missions, raids and landings start
  there. If that fleet is lost, the command ship gets away to the nearest other one.
- **Alert** (Unaware, Normal, Warned, Fortified) sets the size of a system's defense and who places ships first.
  It settles back after two quiet turns.
- **Intel** (`intelOf`): nothing is known of a system until you are next door (capital ships, number of squadrons, alert).
  A spy flight shows everything for four turns. The Relay tracks the raiders.
- **Attack plan** (`Plan`): which ships and squadrons go, how many companies land, and the approach: straight in, a feint
  (a ship left behind draws the raiders off and takes 1 damage) or a bombardment (+20% landing, you place first).
  Win and the troops land by the odds shown; a failed landing costs a third of them.
- **Missions** (each once per system, except the jailbreak): spy flight (reaches two systems; intel, +20% landing, they place
  first), sabotage (the biggest ship starts at half hull), relay strike (raiders next door can't reinforce; alert falls),
  jailbreak (frees captured pilots). Failing, or leaving a pilot behind, raises the alert.
- **Way station raid (troops):** settled by the odds shown until there is a ground game. Success adds 35% to the landing.
- **Pilots:** the campaign's roster code, with the turn as its mission index. The Medevac flies every mission. Rescued pilots
  sit out a turn; captured ones are held at the system for five turns, and are freed by a jailbreak or by taking it.
  The player picks each mission's crew and ships (`Crew`), or takes the suggestion.
- **Squadron leaders** (`leadersOf`): pilots lead squadrons in fleet battles, chosen in the attack plan (the best by default, and
  always in defense). They live aboard the command ship, so only where the main fleet fights, and not while resting. A leader adds
  1 hull; an ace (initiative 4+, `ACE`) also a shot in each attack. They earn 2 XP, +1 for a win and +1 per kill. If the squadron
  is destroyed, its leader is picked up and sits out a turn when the battle was won, and is captured when it wasn't (`leadersHome`).
- **Ship bay** (`openWarDeck` in `campaign.ts`): the campaign's command ship, showing the war's squadron through the `Home` interface.
  Fit gear at the pads, spend experience in the crew quarters, and buy fighters and gear from the quartermaster (`FIGHTERS`, `GEAR`)
  in the command center. None of it takes a turn. A fighter shot down is lost with its gear; Haven keeps the hangar at four or more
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

Not in the demo: story, and playable ground battles.
