# Plan: ground battles join the war

Status: steps 1 and 3 are built. Of step 2, Breakthrough is built; Reactor drop, Hot landing and Jailbreak (as a chain) are not. Neither is Blackreef's anti-air gun. `docs/WAR.md` and `docs/GROUND.md` describe the game as it is now; move rules there as they are built.

**Goal:** taking a world needs all three forces. The fleet controls the space around it, the squadron controls its skies, and
soldiers take its capital.

Rules marked **(user)** were asked for or agreed outright. The rest were proposed in the same discussion without objection: change them if
testing says so. Numbers are starting points to tune.

## Leaders
- Three leaders **(user)**, each with one order per turn **(user)**. This replaces the war's single big action (`acted`), because three stages
  per world would not fit in 14 turns.
- They give orders from the bridge and don't fight, so they can't be hurt or captured **(user)**.
- Any battle can be auto-resolved, since a turn can mean three. Ground battles need this added (`groundDecide` plays both sides).

| Leader | Commands | Orders |
|---|---|---|
| Admiral | Fleets | Attack, blockade, bombard |
| Ace | Pilots and squadrons | Win the skies, spy, sabotage, escort |
| General | Soldiers | Take the capital, raid, rescue |

"Ace" now means the leader. Rename today's aces (pilots of initiative 4+, `ACE` / `isAce`) to "veterans".

## Taking a world
1. **Space:** beat their fleet. You hold orbit while a fleet stays there.
2. **Skies:** the squadron destroys the air defenses. You hold the skies while you hold orbit.
3. **Capital:** four soldiers take the command center. Win and the world is yours.

- All three are needed, in this order **(user)**.
- Progress carries over between turns. Losing orbit also loses the skies.
- Failing a stage costs only that stage, but the garrison gets stronger.
- Kessa Depot is small and teaches the steps, Marrow Gate is standard, Blackreef is hardest.
- Troop companies become garrisons that hold captured worlds. They replace the landing odds.

## Chained missions
Two missions back to back **(user)**. A chain uses both leaders' orders, and the second battle starts at once. If the first fails, the second
doesn't happen. If only the second fails, what the first won is kept.

| Chain | First | Then | Reward |
|---|---|---|---|
| Reactor drop **(user)** | Squadron escorts a freighter down | Soldiers destroy the reactor | Skies are easier to win |
| Breakthrough **(user)** | Fleet drives out their fleet | Squadron hits the defenses | Space and skies in one turn |
| Hot landing | Squadron wins the skies | Soldiers assault the capital | No time for them to reinforce |
| Jailbreak | Squadron clears the guards | Soldiers free the prisoners | Captured pilots return |

The first result carries into the second: a damaged freighter means less gear, a clean win means surprise.

## Soldiers and the hospital
- Six to start: one of each role and a second assault. Send four. They earn XP, promotions and gear.
- One hospital for pilots and soldiers **(user)**. Three beds; treatment takes one turn per down and resets the count to zero.
- Downs carry over between missions. The third before treatment is permanent death **(user)**.
- A downed soldier not revived by the end of your next turn still dies **(user)**.
- Someone with two downs can be sent, after a warning.

## New role: comms specialist (user)
| | |
|---|---|
| Health | 7 |
| Aim and movement | Average (about 70 and 6) |
| Gun | Standard rifle: one action, range 16, 3–5 damage (`W.rifle`, in `content.ts` but unused) |
| Carries | One grenade |
| Special ability | Air strike. Only this role has it **(user)** |
| Look | Radio backpack with a tall antenna, and their own color |

## Air strikes (user)
- **Calling it:** one action, from the radial menu, marks a 3×3 area the comms specialist can see. The area shows before confirming.
- **When it hits:** at the end of your turn, before the enemy acts.
- **What it does:** hits harder than a grenade (3), never misses, destroys soft cover, and hurts your own soldiers too.
- **Look:** the fighters that won the skies fly in low and fire on the spot, with the pilot's name on screen.
- The sharpshooter's finishing shot doesn't trigger on the strike itself.
- No strikes while the comms specialist is down, or if they weren't brought.
- No strikes on soldiers under a roof or aboard a station.
- Blackreef has an anti-air gun that blocks strikes until soldiers destroy it. Add this after the basic strike works.
- No enemy air strikes for now.

| Skies | Strikes |
|---|---|
| Won | 1 |
| Won without losing a fighter | 2 |
| Not held (such as early raids) | 0 |

## Build order
1. Leaders, three stages, soldier roster with the comms specialist, hospital, air strikes.
2. Chained missions. **Breakthrough built**: see `docs/WAR.md`. The others can use the same `chain` in the war's state.
3. Promotions and gear. **Built**, with Jammer and Beacon for comms: see `docs/WAR.md` and `docs/GROUND.md`. The class abilities not picked earlier become choices (Close quarters, Hard to pin, Shredder, Unbreakable, Field medic,
   Guardian, Steady aim, Spotter), with extra grenade slots, stim packs and better guns.

## Testing
- Rebalance the war by simulation after each step. Targets in `docs/WAR.md`: about 75% (Easy), 55% (Normal) and 40% (Difficult) won.
- Simulate capital fights with and without the comms specialist. Tune the strike, damage first, until both squads are reasonable choices.

## Settled before building
- Wars already saved (`xw-war`, version 4) start again: the rules change too much to convert them fairly.
- Capitals have their own goal, taking and holding the command center, not the reactor again.
- Quick battle lets you pick four soldiers from the five roles, with air strikes available.
- Blockade: a fleet holding orbit stops the enemy sending more soldiers to that world.
