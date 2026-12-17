// Act I's new operations (docs/CAMPAIGN.md): the ones between the original arc's set pieces, each bringing new
// gear for the squadron's fighters. Built from the mission templates; the story is written here. campaign.ts
// puts them in order with the hand-built operations.
import type { Operation } from './campaign';
import { units } from './hangar';
import { defend, escort, hunt, recon, strike } from './templates';

const K = 'kestrel', J = 'javelin';

/** Op 3: missiles for the Javelins. Open space, so the long shots count. */
export const OP3: Operation = {
  id: 'op-3', number: 3, title: 'Long Reach',
  intro: 'The raiders have learned to keep their distance, {officer}. So have we: the quartermaster found missile racks for the Javelins.',
  grant: { upgrades: units('concussion-missiles', 2), note: 'Two Concussion Missile racks are fitted to your Javelins. Lock a target first, then fire them at range 2-4, even beyond the reach of your lasers; each launcher holds 3.' },
  missions: [
    hunt({
      id: 'op3-pickets', number: 3, title: 'Picket Line', difficulty: 2, seed: 3301,
      summary: 'Knock out a line of raider pickets watching the lanes from open space.',
      stakes: 'Blind their pickets and the raiders lose sight of our convoys.',
      intro: 'Three pickets sit in open space where nothing can sneak up on them. Nothing needs to: lock on and fire from range.',
      briefing: ['Destroy the three pickets. There is little cover out here: lock on early and use your missiles at range 2-4, before your lasers can reach.'],
      hulls: [K, J], enemy: ['wasp', 'wasp', 'javelin'], obstacles: { asteroid: 1 },
      outcome: {
        win: { grant: { upgrades: ['concussion-missiles'], note: 'A picket\'s missile rack, still loaded.' }, flags: ['pickets-down'], text: 'The pickets are gone. For a while the raiders will not see us coming.' },
        loss: { flags: [], text: 'The pickets saw us off. They will be watching for missiles now.' },
      },
    }),
    escort({
      id: 'op3-ore', number: 3, title: 'Ore Hauler', difficulty: 2, seed: 3302, cargo: 'the hauler Tenacity',
      summary: 'Bring an ore hauler through a lane two raiders are watching.',
      stakes: 'The ore buys the outpost new hull plates.',
      intro: 'Tenacity is slow, loud and full of ore. Raiders will hear her coming. Meet them before they reach her.',
      hulls: [K, J], enemy: ['wasp', 'wasp'],
      outcome: {
        win: { grant: { upgrades: ['hull-plating'], note: 'The shipwrights turned some of the ore into a set of Hull Plating for you.' }, flags: ['ore-delivered'], text: 'Tenacity made port. The outpost\'s shipwrights have their ore.' },
        loss: { flags: [], text: 'Tenacity is gone, and her ore with her.' },
      },
    }),
    recon({
      id: 'op3-sweep', number: 3, title: 'Second Look', difficulty: 2, seed: 3303, needsAny: ['blind'],
      summary: 'Try the listening buoys again, further out this time.',
      stakes: 'Another chance to learn what the raiders are planning.',
      intro: 'The first buoys gave us nothing. There are older ones further out. Go and listen.',
      hulls: [J, K], enemy: ['wasp', 'wasp'],
      outcome: {
        win: { flags: ['ironjaw-route'], text: 'The old buoys caught Syndicate traffic: a gunship called Ironjaw, and the route it will take.' },
        loss: { flags: [], text: 'Static and nothing else.' },
      },
    }),
  ],
};

/** Op 4: torpedoes for the Kestrels, against something big. */
export const OP4: Operation = {
  id: 'op-4', number: 4, title: 'Heavy Metal',
  intro: 'The Syndicate has brought a gunship into the Reach, {officer}. Lasers will not crack it. Torpedoes will.',
  grant: { upgrades: units('proton-torpedoes', 2), note: 'Two Proton Torpedo launchers are fitted to your Kestrels. Lock on, then fire at range 3-4, beyond the reach of your lasers: 4 dice, and one hit always becomes a crit. Two shots each.' },
  missions: [
    strike({
      id: 'op4-ironjaw', number: 4, title: 'Ironjaw', difficulty: 2, seed: 3401, target: { hull: 'bulwark', name: 'Ironjaw' },
      summary: 'Sink the raider gunship Ironjaw before it reaches the lanes.',
      stakes: 'Ironjaw could escort a dozen raids.',
      intro: 'Ironjaw is a Bulwark with a lot of armour and a short temper. Two Wasps fly with it.',
      briefing: ['Destroy Ironjaw. Get a lock and put torpedoes into it: its hull is thick and its shields are up.'],
      hulls: [K, K, J], enemy: ['wasp', 'wasp'],
      extras: [{ any: ['ironjaw-route'], note: 'You know Ironjaw\'s route: you catch it with only one escort.', fewerEnemies: 1 }],
      outcome: {
        win: { grant: { upgrades: units('proton-torpedoes', 2), note: 'Ironjaw\'s magazine: two torpedo launchers.' }, flags: ['ironjaw-down'], text: 'Ironjaw broke in half. The raiders have lost their heavy hitter.' },
        loss: { flags: ['ironjaw-loose'], text: 'Ironjaw limped away. It will be back, patched and angry.' },
      },
    }),
    defend({
      id: 'op4-breakwater', number: 4, title: 'Breakwater', difficulty: 2, seed: 3402, rounds: 6,
      summary: 'Hold a mining station\'s approach while its crews evacuate.',
      stakes: 'Forty miners and their families.',
      intro: 'The miners need six rounds to get their shuttles out. Raiders are already on the way.',
      hulls: [K, K, J], enemy: ['wasp', 'javelin', 'wasp', 'javelin'], obstacles: { asteroid: 3, debris: 1 },
      extras: [{ any: ['pickets-down'], note: 'Without their pickets the raiders come in one ship short.', fewerEnemies: 1 }],
      outcome: {
        win: { grant: { upgrades: ['shield-booster'], note: 'The miners\' thanks: a Shield Booster.' }, flags: ['miners-saved'], text: 'The shuttles got out. Some of those miners can fly, and they want to help.' },
        loss: { flags: [], text: 'The station fell before the last shuttle cleared. We did what we could.' },
      },
    }),
    strike({
      id: 'op4-embers', number: 4, title: 'Embers', difficulty: 3, seed: 3403, needsAny: ['bombers-loose'], target: { hull: 'anvil', name: 'Bomber' },
      summary: 'Catch the bombers that escaped the depot strike before they can be used.',
      stakes: 'Those bombers are meant for the outpost.',
      intro: 'The bombers we missed are refuelling in the open. One of them is leading; get it and the rest will scatter.',
      hulls: [K, K, J], enemy: ['wasp', 'anvil'],
      outcome: {
        win: { grant: { upgrades: ['proton-torpedoes'], note: 'One of the bombers\' torpedo launchers, intact.' }, flags: ['bombers-caught'], text: 'The lead bomber is down and the others fled. The outpost can breathe.' },
        loss: { flags: [], text: 'The bombers got away again.' },
      },
    }),
  ],
};

/** Op 5: sensors and droids. Ghost signals in a gas cloud. */
export const OP5: Operation = {
  id: 'op-5', number: 5, title: 'Ghost Signals',
  intro: 'Something is broadcasting from inside the gas clouds, {officer}, and it is not ours. The engineers have new kit for the hunt.',
  grant: {
    upgrades: ['targeting-computer', ...units('nav-droid', 2)],
    note: 'A Targeting Computer (Javelins) adds the Calculate action: a token that turns one close call into a hit or an evade. Two Nav Droids (Kestrels and Javelins): each makes red banks and turns white.',
  },
  missions: [
    recon({
      id: 'op5-ghost', number: 5, title: 'Ghost Signal', difficulty: 2, seed: 3501, buoys: 4,
      summary: 'Trace a mystery signal through four relay buoys.',
      stakes: 'Find out who is listening to us.',
      intro: 'Four buoys are passing the signal along. Fly through each in turn and we can trace it to the source.',
      hulls: [J, K, K], enemy: ['javelin', 'wasp'], obstacles: { gas: 2, asteroid: 1 },
      outcome: {
        win: { grant: { upgrades: ['targeting-computer'], note: 'The ghost was a drone. Its Targeting Computer is yours.' }, flags: ['ghost-traced'], text: 'The signal leads to a Syndicate spy satellite. Now we know how they always find our convoys.' },
        loss: { flags: [], text: 'The trail went cold in the clouds.' },
      },
    }),
    hunt({
      id: 'op5-echo', number: 5, title: 'Echo Patrol', difficulty: 2, seed: 3502,
      summary: 'Flush a raider patrol out of the gas clouds.',
      stakes: 'They have been ambushing our scouts from in there.',
      intro: 'Three raiders hide in the gas and pounce on anything that passes. Go in and calculate your shots.',
      hulls: [K, J, K], enemy: ['javelin', 'wasp', 'javelin'], obstacles: { gas: 2, debris: 1 },
      outcome: {
        win: { grant: { upgrades: ['nav-droid'], note: 'A Nav Droid from a raider wreck, its memory wiped clean.' }, flags: ['clouds-clear'], text: 'The clouds are clear. Our scouts can fly again.' },
        loss: { flags: [], text: 'The raiders still own the clouds.' },
      },
    }),
    escort({
      id: 'op5-convoy', number: 5, title: 'Night Convoy', difficulty: 1, seed: 3503, cargo: 'the medical ship Mercy',
      summary: 'See a medical ship safely through the rocks.',
      stakes: 'Medicine for three outposts.',
      intro: 'Mercy runs without lights. The raiders have learned her route anyway. Keep them off her.',
      hulls: [K, J], enemy: ['wasp', 'wasp'], obstacles: { asteroid: 4 },
      outcome: {
        win: { grant: { upgrades: units('shield-booster', 2), note: 'Mercy\'s captain shared her spares: two Shield Boosters.' }, flags: ['mercy-safe'], text: 'Mercy made all three stops. People out here will remember who kept her safe.' },
        loss: { flags: [], text: 'Mercy was lost with all aboard.' },
      },
    }),
  ],
};

/** Op 6: the scrapyard. Rocket pods and collision scanners among the wrecks; a Wasp to salvage. */
export const OP6: Operation = {
  id: 'op-6', number: 6, title: 'The Scrapyard',
  intro: 'There is an old battlefield at the edge of the Reach, {officer}, all wrecks and debris. The raiders strip it for parts. So can we.',
  grant: {
    upgrades: [...units('rocket-pods', 2), 'collision-scanner'],
    note: 'Two Rocket Pods (Javelins) fire 4 dice at point-blank range (0-1) with no lock needed. A Collision Scanner (Javelins) means touching an obstacle never costs you your action.',
  },
  missions: [
    defend({
      id: 'op6-salvage', number: 6, title: 'Salvage Rights', difficulty: 2, seed: 3601, rounds: 6,
      summary: 'Guard a salvage crew while they recover an intact Wasp interceptor.',
      stakes: 'A Wasp of our own.',
      intro: 'Our salvagers found a Wasp with its engines still good. They need six rounds to tow it out. The raiders want it back.',
      hulls: [K, J, J], enemy: ['wasp', 'javelin', 'wasp'], obstacles: { debris: 3, asteroid: 1 },
      outcome: {
        win: {
          flags: ['wasp-salvaged'], text: 'The salvagers got the Wasp home and the mechanics have it flying. It is in your hangar.',
          grant: { upgrades: ['rocket-pods'], ships: [{ hull: 'wasp', name: 'Salvaged Wasp' }], note: 'A salvaged Wasp interceptor joins your hangar, and the salvagers found a set of Rocket Pods.' },
        },
        loss: { flags: [], text: 'The raiders drove the salvagers off. The Wasp is theirs again.' },
      },
    }),
    escort({
      id: 'op6-junk', number: 6, title: 'Junk Run', difficulty: 2, seed: 3602, cargo: 'the tug Old Bones',
      summary: 'Get a salvage tug through the wreck field with its load.',
      stakes: 'Spare parts for every fighter in the squadron.',
      intro: 'Old Bones is towing enough parts to keep us flying for months. Raiders are waiting in the wreckage.',
      hulls: [J, K], enemy: ['wasp', 'javelin'], obstacles: { debris: 3, asteroid: 2 },
      extras: [{ any: ['ghost-traced'], note: 'With their spy satellite found, the raiders don\'t know Old Bones\' route: one hunter fewer.', fewerEnemies: 1 }],
      outcome: {
        win: { grant: { upgrades: ['collision-scanner', 'nav-droid'], note: 'The junk run\'s best finds: a Collision Scanner and a Nav Droid.' }, flags: ['parts-stocked'], text: 'Old Bones made it. The mechanics are very happy with you.' },
        loss: { flags: [], text: 'Old Bones went down in the wrecks.' },
      },
    }),
    strike({
      id: 'op6-cutter', number: 6, title: 'The Cutter', difficulty: 2, seed: 3603, target: { hull: 'wayfarer', name: 'Scrap cutter' },
      summary: 'Destroy the raiders\' scrap cutter, the ship that strips the wrecks.',
      stakes: 'No cutter, no free parts for the Syndicate.',
      intro: 'The cutter is a converted freighter, slow and well armoured. Two Javelins watch over it.',
      hulls: [K, J, K], enemy: ['javelin', 'javelin'], obstacles: { debris: 2, asteroid: 2 },
      outcome: {
        win: { grant: { upgrades: units('rocket-pods', 2), note: 'The Cutter\'s rocket pods, cut out of the wreck.' }, flags: ['cutter-down'], text: 'The cutter is scrap itself now. The raiders will have to pay for their parts.' },
        loss: { flags: [], text: 'The cutter is still working the wrecks.' },
      },
    }),
  ],
};

/** Op 8: ion weapons, in an ion storm. */
export const OP8: Operation = {
  id: 'op-8', number: 8, title: 'Static',
  intro: 'An ion storm is rolling through the Reach, {officer}, and the Syndicate is using it for cover. We have ion cannons of our own now.',
  grant: {
    upgrades: units('ion-cannon', 2),
    note: 'Two Ion Cannons (Kestrels) fire at range 1-3. A hit deals 1 damage and the rest become ion tokens: an ionized ship can only fly a slow straight and loses its action.',
  },
  missions: [
    hunt({
      id: 'op8-storm', number: 8, title: 'In the Storm', difficulty: 2, seed: 3801,
      summary: 'Hunt raiders hiding in an ion storm.',
      stakes: 'They strike from the storm and vanish back into it.',
      intro: 'Four raiders are using the storm. Ion them, pin them down, finish them.',
      hulls: [K, K, J], enemy: ['wasp', 'javelin', 'wasp', 'javelin'], obstacles: { gas: 3 },
      extras: [{ any: ['clouds-clear'], note: 'You cleared the gas clouds once already: one raider fewer dares the storm.', fewerEnemies: 1 }],
      outcome: {
        win: { grant: { upgrades: ['ion-cannon'], note: 'An Ion Cannon salvaged from a raider caught in the storm.' }, flags: ['storm-clear'], text: 'The storm is just weather again.' },
        loss: { flags: [], text: 'The raiders still hide in the storm.' },
      },
    }),
    strike({
      id: 'op8-jammer', number: 8, title: 'Jammer', difficulty: 2, seed: 3802, target: { hull: 'bulwark', name: 'Jammer ship' },
      summary: 'Destroy the ship jamming the outpost\'s sensors.',
      stakes: 'Our long-range sensors back.',
      intro: 'A gunship full of jammers is blinding the outpost. It is well protected. Use the ion cannons to stop its escorts.',
      hulls: [K, J, K], enemy: ['wasp', 'javelin'],
      outcome: {
        win: { grant: { upgrades: ['targeting-computer'], note: 'The jammer\'s own Targeting Computer, now on our side.' }, flags: ['sensors-back'], text: 'The jammer is gone and the outpost can see again.' },
        loss: { flags: [], text: 'The jammer is still out there.' },
      },
    }),
    escort({
      id: 'op8-shuttle', number: 8, title: 'Diplomatic Pouch', difficulty: 2, seed: 3803, cargo: 'the courier Swift',
      summary: 'Escort a courier carrying the stations\' alliance treaty.',
      stakes: 'The stations stand together, or fall one at a time.',
      intro: 'Swift carries the treaty signed by every station in the Reach. The Syndicate would very much like it to disappear.',
      hulls: [K, J], enemy: ['javelin', 'wasp', 'wasp'], obstacles: { gas: 1, asteroid: 2 },
      outcome: {
        win: { grant: { upgrades: units('shield-booster', 2), note: 'The envoys\' gift: two Shield Boosters.' }, flags: ['treaty-signed', 'warned'], text: 'The treaty is delivered. The stations will stand with us in the fight to come.' },
        loss: { flags: [], text: 'Swift is gone. The stations will each fight alone.' },
      },
    }),
  ],
};

/** Op 9: the last preparations before the Showdown. */
export const OP9: Operation = {
  id: 'op-9', number: 9, title: 'Last Lines',
  intro: 'The Syndicate is massing for one big push on the outpost, {officer}. We have time for one more job before it comes. Make it count.',
  grant: {
    upgrades: ['repair-droid', ...units('stealth-coating', 2)],
    note: 'A Repair Droid (Kestrels, Javelins) recovers a shield in the End phase, twice a battle. Two Stealth Coatings (any ship): each gives 1 extra dodge until you first take damage.',
  },
  missions: [
    strike({
      id: 'op9-spoil', number: 9, title: 'Spoiling Attack', difficulty: 3, seed: 3901, target: { hull: 'anvil', name: 'Lead bomber' },
      summary: 'Hit the raiders\' strike group while it forms up.',
      stakes: 'Every ship we kill now is one fewer at the outpost.',
      intro: 'Their bombers are forming up with an escort. Kill the lead bomber and the rest of the group goes home.',
      hulls: [K, K, J], enemy: ['wasp', 'javelin', 'wasp'],
      outcome: {
        win: { grant: { upgrades: units('proton-torpedoes', 2), note: 'Torpedoes meant for the outpost: two launchers, now ours.' }, flags: ['raid-spoiled'], text: 'The strike group scattered. They will come at the outpost with fewer ships.' },
        loss: { flags: [], text: 'The strike group is intact and on its way.' },
      },
    }),
    recon({
      id: 'op9-warning', number: 9, title: 'Early Warning', difficulty: 2, seed: 3902, buoys: 3,
      summary: 'Plant sensor buoys along the raiders\' approach.',
      stakes: 'See them coming and choose where to fight.',
      intro: 'Drop three buoys on their approach route. Fly through each spot to plant it.',
      hulls: [J, J, K], enemy: ['wasp', 'wasp'],
      outcome: {
        win: { grant: { upgrades: ['repair-droid'], note: 'The picket station\'s Repair Droid volunteered.' }, flags: ['early-warning'], text: 'The buoys are in. When the raiders come, we will know where.' },
        loss: { flags: [], text: 'The raiders swept the buoys away. We will be fighting blind.' },
      },
    }),
    defend({
      id: 'op9-line', number: 9, title: 'Hold the Line', difficulty: 3, seed: 3903, rounds: 7,
      summary: 'Hold a refuelling depot against a probing attack.',
      stakes: 'Fuel for the whole squadron.',
      intro: 'They are testing our lines. Hold the depot for seven rounds and they will think twice.',
      hulls: [K, J, K], enemy: ['wasp', 'javelin', 'wasp', 'javelin'],
      extras: [{ any: ['sensors-back'], note: 'The outpost\'s sensors are back: you see the probe coming and meet it one ship short.', fewerEnemies: 1 }],
      outcome: {
        win: { grant: { upgrades: [...units('concussion-missiles', 2), 'proton-torpedoes'], note: 'The depot\'s ordnance: two missile racks and a torpedo launcher.' }, flags: ['depot-held'], text: 'The probe failed. The squadron goes into the final fight with full tanks.' },
        loss: { flags: [], text: 'The depot burned. We will be short of fuel.' },
      },
    }),
  ],
};
