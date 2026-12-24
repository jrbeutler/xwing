# War map (demo)

A short war that joins the fleet and squadron games. It tests one question: is choosing what to attack, and how much
to prepare, fun? It is separate from the campaign and saves under its own key (`xw-war`).

- `apps/web/src/war/rules.ts`: all the rules, pure functions on a `War`. Numbers to tune are here.
- `apps/web/src/war/warUi.ts`: the map screen.
- `apps/web/src/war/auto.ts`: auto-resolve, where the AI plays both sides of the real battle.
- `fightWarBattle` in `fleet/fleetUi.ts` and `showWar` in `main.ts` run the battles and hand back the results.

## Rules
- Five systems. Take Blackreef by the end of turn 10 (`LAST_TURN`) to win. Losing Haven loses the war.
- One action a turn: move, hold, attack, strike the relays, or raid the way station. Spending supplies takes no time.
- **Alert** (Unaware, Normal, Warned, Fortified) sets the size of a system's defense and who places ships first.
  It settles back after two quiet turns.
- **A, fleet attack:** win and the troops land, by the odds shown. Lose and the alert rises. Damage and losses carry over.
- **B, relay strike (squadron):** a win stops raiders next door from reinforcing. The alert falls if every fighter came
  home, and rises if one was lost or the strike failed.
- **C, way station raid (troops):** settled by the odds shown until there is a ground game. Success adds 35% to the landing.
- B and C can each be tried once per system.
- **Raiders** head for Haven, avoiding your fleet where they can. Your fleet defends where it is; the squadron can defend
  another system, then rests a turn; Haven has a home guard. A drawn battle goes to the defender.

Not in the demo: named pilots, story, and playable ground battles.
