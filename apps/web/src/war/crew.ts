// Forces, Crew: your pilots and soldiers, one at a time (rules in rules.ts and the engine's roster, the 3D view in
// quarters.ts). The person is the menu: their slots are wired to them, and cards come up from below. Nothing here takes a turn.
import './shipyard.css';
import './crew.css';
import { MAX_INITIATIVE, TALENT_COST, UPGRADES, canFly, canLearnTalent, canPromote, freeTalentSlots, learnTalent, promote, promoteCost, talentOptions, type RosterPilot } from '@xw/engine';
import { CLASSES, GROUND_GEAR, MAX_DOWNS, PERKS, ROLES, TRAINING, type ClassId, type GearId, type GearSlot, type PerkId } from '@xw/ground';
import { portraitImg } from '../portraits';
import { soldierFace } from '../soldierFaces';
import { itemIcon } from '../upgradeIcons';
import { pilotBody, soldierBody } from './bodies';
import { quarters, type Cheer, type CrewSlot, type Person } from './quarters';
import { nextReady, pilotProgress, readyCrew, soldierProgress, type Progress } from './progress';
import * as W from './rules';
import type { War } from './rules';
import { alive, atRisk, canTrain, healthOf, MAX_SOLDIERS, roleName, TRAIN_XP, type Soldier } from './soldiers';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Icons for what soldiers learn and carry, 24 by 24. */
const GLYPH: Record<PerkId | GearId | 'initiative', string> = {
  momentum: '<path d="M4 7l5 5-5 5M11 7l5 5-5 5"/><path d="M20 6v12"/>', covering: '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/><path d="M8 12h8M13 9l3 3-3 3"/>', rally: '<path d="M12 20V9M7 13l5-5 5 5"/><path d="M5 4h14"/>', finisher: '<circle cx="12" cy="12" r="7"/><path d="M9 9l6 6M15 9l-6 6"/>',
  close: '<path d="M5 19 14 10M10 6l8 8M14 4l6 6"/><path d="M4 15l5 5"/>', elusive: '<path d="M4 7h9a4 4 0 0 1 0 8H8"/><path d="M11 12l-3 3 3 3"/>', shredder: '<path d="M4 5h16v5l-3 2 3 3v4H4v-4l3-3-3-2z"/><path d="M12 8v8"/>', tough: '<path d="M12 20s-8-5-8-11a4 4 0 0 1 8-1.500 4 4 0 0 1 8 1.500c0 6-8 11-8 11z"/><path d="M12 10v5M9.500 12.500h5"/>',
  field: '<path d="M9 4h6v5h5v6h-5v5H9v-5H4V9h5z"/>', guardian: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', steady: '<circle cx="12" cy="12" r="6"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>', spotter: '<circle cx="7" cy="15" r="4"/><circle cx="17" cy="15" r="4"/><path d="M4 13 7 5h2v8M20 13l-3-8h-2v8M11 14h2"/>',
  jammer: '<path d="M5 17a9 9 0 0 1 0-10M8 14.500a5 5 0 0 1 0-5M19 7a9 9 0 0 1 0 10M16 9.500a5 5 0 0 1 0 5"/><path d="M4 21 20 3"/>', beacon: '<path d="M12 3v9M8 8l4 4 4-4"/><circle cx="12" cy="17" r="4"/><path d="M4 17h2M18 17h2"/>',
  pouch: '<path d="M5 9h14v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM5 9l2-4h10l2 4"/><circle cx="12" cy="15" r="2.500"/>', stims: '<path d="M14 4l6 6M17 7l-9 9-4 1 1-4 9-9M11 7l6 6"/>', plates: '<path d="M6 4l6 2 6-2 2 6-3 10H7L4 10z"/><path d="M12 6v14M6 12h12"/>',
  scope: '<path d="M3 10h4v5H3zM7 8h10v9H7zM17 9h4v7h-4z"/><path d="M12 17v3"/>', rounds: '<path d="M6 20v-9c0-3 1-5 2-7 1 2 2 4 2 7v9zM14 20v-9c0-3 1-5 2-7 1 2 2 4 2 7v9z"/><path d="M6 16h4M14 16h4"/>', trigger: '<path d="M4 6h15v5h-7c0 4-3 5-6 5"/><path d="M12 11c0 2 1 3 3 3"/>', initiative: '<path d="M13 2 5 13h6l-1 9 9-12h-7z"/>',
};
const glyph = (id: keyof typeof GLYPH, size = 24) => `<svg class="ui-ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH[id]}</svg>`;
const SLOT: Record<CrewSlot, string> = { initiative: 'Initiative', 'talent-0': 'Talent', 'talent-1': 'Second talent', training: 'Training', pack: 'Pack', gun: 'Gun' };
const has = <T extends string>(k: string, p: T) => k.startsWith(`${p}:`);

/** The last person looked at, so coming back finds them again. */
let picked = '';
/** Someone was asked for by name, so Crew opens on them whoever else is ready. */
let asked = false;

/** Open Crew on someone: `p:` and a pilot's id, or `s:` and a soldier's. */
export const pickCrew = (key: string) => { picked = key; asked = true; };

export function openCrew(o: { get(): War; keep(w: War): void }) {
  const view = quarters(), ui = view.ui;
  let slot: CrewSlot | null = null, dir = 1, said = 0;

  const say = (text: string) => {
    const t = ui.querySelector<HTMLElement>('.sy-toast')!, mine = ++said;
    t.textContent = text; t.classList.add('on');
    setTimeout(() => { if (mine === said) ui.querySelector('.sy-toast')?.classList.remove('on'); }, 2200);
  };
  const pilots = (w: War) => w.pilots.filter((p) => p.status === 'active');
  const keysOf = (w: War) => [...pilots(w).map((p) => `p:${p.id}`), ...alive(w.soldiers).map((x) => `s:${x.id}`), 'join'];
  const pilotOf = (w: War, k: string) => (has(k, 'p') ? w.pilots.find((p) => p.id === k.slice(2)) : undefined);
  const soldierOf = (w: War, k: string) => (has(k, 's') ? w.soldiers.find((x) => x.id === k.slice(2)) : undefined);

  const chip = (k: CrewSlot, name: string | null, art: string, how: { can?: boolean; shut?: boolean; label?: string } = {}) =>
    `<button class="sy-chip${name ? ' filled' : ''}${how.can ? ' can' : ''}${how.shut ? ' shut' : ''}" data-slot="${k}">${name ? `<em class="cr-ic">${art}</em>` : `<i aria-hidden="true">${how.shut ? '·' : '+'}</i>`}<span><small>${SLOT[k]}</small><b>${name ?? how.label ?? 'Empty'}</b></span></button>`;
  const chips = (xs: string[]) => `<div class="sy-chips">${xs.join('')}</div>`;
  const card = (art: string, name: string, text: string, act: string, label: string, off = false, on = false) =>
    `<li class="sy-card${on ? ' on' : ''}"><div class="sy-art">${art}</div><b>${name}</b><p>${text}</p>${act ? `<button data-act="${act}" ${off ? 'disabled' : ''}>${label}</button>` : `<span class="cr-own">${label}</span>`}</li>`;
  const tray = (title: string, note: string, cards: string[]) =>
    `<section class="sy-tray" aria-label="${title}"><header><h2>${title}${note ? ` <small>${note}</small>` : ''}</h2>${slot ? '<button data-act="shut" aria-label="Close">×</button>' : ''}</header><ul class="sy-cards">${cards.join('')}</ul></section>`;
  const xpPrice = (xp: number, cost: number, verb: string) => (xp < cost ? `${cost} XP · ${cost - xp} short` : `${verb} · ${cost} XP`);
  const bar = (xp: number, of: number | null, what: string) => (of === null ? `<div class="cr-xp done"><span>${what}</span></div>`
    : `<div class="cr-xp${xp >= of ? ' full' : ''}"><i style="width:${Math.min(100, (100 * xp) / of)}%"></i><span>${xp >= of ? `${xp} XP: ${what} now` : `${xp} of ${of} XP to ${what}`}</span></div>`);

  /** Why a slot can't be opened, or null. */
  const shut = (w: War, k: CrewSlot): string | null => {
    if (w.result) return 'The war is over.';
    const p = pilotOf(w, picked);
    if (p && k === 'talent-0' && !p.talents[0] && p.initiative < 3) return 'Opens at initiative 3.';
    if (p && k === 'talent-1' && !p.talents[1] && p.initiative < 5) return 'Opens at initiative 5.';
    return (k === 'pack' || k === 'gun') && W.waitsFor(w) ? `The stores are closed until ${W.waitsFor(w)}.` : null;
  };

  function pilotView(w: War, p: RosterPilot) {
    const next = p.initiative + 1, top = p.initiative >= MAX_INITIATIVE, out = canFly(p, w.turn) ? '' : `In the med bay: back in ${count(Math.max(1, (p.injuredUntil ?? 0) - w.turn), 'turn')}`;
    let under: string, topRow = '', body = '';
    if (slot === 'initiative') {
      under = tray('Initiative', 'Higher moves later and shoots first', [card(`<em>${p.initiative}<small>now</small></em>${top ? '' : `<em class="cr-to">${next}<small>next</small></em>`}`, top ? 'As sharp as they come' : `Initiative ${next}`,
        top ? 'Nobody shoots before this pilot.' : next === 3 ? 'Also opens a talent.' : next === 5 ? 'Also opens a second talent.' : 'Shoots before more of the enemy, and sees more of them move first.', 'promote', top ? 'At the top' : xpPrice(p.xp, promoteCost(p), 'Promote'), !canPromote(p))]);
    } else if (slot) {
      const own = p.talents[slot === 'talent-0' ? 0 : 1];
      under = own ? tray(SLOT[slot], 'Learned for good', [card(itemIcon(own, 40), esc(UPGRADES[own]?.name ?? own), esc(UPGRADES[own]?.text ?? ''), '', 'Theirs', false, true)])
        : tray(SLOT[slot], 'Pick one, for good', talentOptions(p).map((t) => card(itemIcon(t, 40), esc(UPGRADES[t].name), esc(UPGRADES[t].text ?? ''), `learn-${t}`, xpPrice(p.xp, TALENT_COST, 'Learn'), !canLearnTalent(p, t))));
    } else {
      const talent = (k: 'talent-0' | 'talent-1', i: number) => { const id = p.talents[i], no = !id && !!shut(w, k); return chip(k, id ? esc(UPGRADES[id]?.name ?? id) : null, id ? itemIcon(id, 22) : '', { shut: no, can: !id && !no && canLearnTalent(p), label: no ? `At initiative ${i ? 5 : 3}` : undefined }); };
      topRow = chips([chip('initiative', String(p.initiative), glyph('initiative', 22), { can: canPromote(p) })]);
      under = chips([talent('talent-0', 0), talent('talent-1', 1)]);
      const learn = freeTalentSlots(p) > 0 && talentOptions(p).length > 0;
      body = learn && (top || p.xp < promoteCost(p) || TALENT_COST <= promoteCost(p)) ? bar(p.xp, TALENT_COST, 'learn a talent') : top ? bar(p.xp, null, 'Fully trained') : bar(p.xp, promoteCost(p), `reach initiative ${next}`);
    }
    return { topRow, under, body, title: `${p.officer ? '★ ' : ''}${esc(p.name)}`, sub: out ? `<span class="cr-warn">${out}</span>` : `Pilot · ${count(p.kills, 'kill')} · ${count(p.missions, 'mission')}` };
  }

  function soldierView(w: War, x: Soldier) {
    const own = CLASSES[x.cls].perks, two = TRAINING[x.cls] ?? [];
    let under: string, topRow = '', body = '';
    if (slot === 'training') {
      under = tray('Training', x.trained ? 'Learned for good' : 'Pick one of two, for good', [
        ...two.filter((k) => !x.trained || x.trained === k).map((k) => card(glyph(k, 40), PERKS[k].name, PERKS[k].about, x.trained ? '' : `train-${k}`, x.trained ? 'Trained' : xpPrice(x.xp, TRAIN_XP, 'Learn'), !canTrain(x, k), x.trained === k)),
        ...own.map((k) => card(glyph(k, 40), PERKS[k].name, PERKS[k].about, '', `Every ${roleName(x).toLowerCase()} has it`)),
      ]);
    } else if (slot === 'pack' || slot === 'gun') {
      const on = x.gear?.[slot];
      under = tray(SLOT[slot], slot === 'gun' ? CLASSES[x.cls].weapon.name : 'Room for one', Object.values(GROUND_GEAR).filter((g) => g.slot === slot).map((g) => {
        const c = W.kitCost(w, g.id);
        return card(glyph(g.id, 40), g.name, g.about, g.id === on ? 'off' : `gear-${g.id}`, g.id === on ? 'Take off' : c > w.supplies ? `${c} supplies · ${c - w.supplies} short` : c ? `Give · ${c}` : 'Give · free', g.id !== on && c > w.supplies, g.id === on);
      }));
    } else {
      const kit = (k: GearSlot) => { const id = x.gear?.[k], no = !!shut(w, k); return chip(k, id ? GROUND_GEAR[id].name : null, id ? glyph(id, 22) : '', { shut: no, can: !id && !no && Object.values(GROUND_GEAR).some((g) => g.slot === k && W.kitCost(w, g.id) <= w.supplies) }); };
      topRow = chips([chip('training', x.trained ? PERKS[x.trained].name : null, x.trained ? glyph(x.trained, 22) : '', { can: canTrain(x), label: canTrain(x) ? 'Choose one' : 'Not yet' })]);
      under = chips([kit('gun'), kit('pack')]);
      body = x.trained ? '' : bar(x.xp, TRAIN_XP, 'learn an ability');
      if (x.bed === null && x.downs) body += `<div class="sy-hull"><span class="${atRisk(x) ? 'cr-warn' : ''}">Down ${x.downs} of ${MAX_DOWNS}${atRisk(x) ? ': once more kills them' : ''}</span><button data-act="treat" ${W.canTreat(w, x.id) ? '' : 'disabled'}>${W.freeBeds(w) ? `Treat · ${count(x.downs, 'turn')}` : 'No bed free'}</button></div>`;
    }
    return { topRow, under, body, title: esc(x.name), sub: x.bed !== null ? `<span class="cr-warn">In the med bay: back in ${count(x.bed - w.turn, 'turn')}</span>` : `${roleName(x)} · ${healthOf(x)} health · ${count(x.kills, 'kill')} · ${count(x.missions, 'mission')}` };
  }

  function joinView(w: War) {
    const n = alive(w.soldiers).length, cost = W.price(w, { kind: 'soldier', cls: 'assault' });
    const why = cost !== null ? '' : W.waitsFor(w) ? `Waiting until ${W.waitsFor(w)}` : n >= MAX_SOLDIERS ? 'The quarters are full' : w.result ? 'The war is over' : 'Bring your main fleet home to Haven to recruit';
    return { topRow: '', body: '', title: '', sub: '',
      under: `<section class="sy-tray" aria-label="Recruit a soldier"><header><h2>Recruit a soldier <small>${why || `${n} of ${MAX_SOLDIERS} soldiers aboard`}</small></h2></header><ul class="sy-cards">${ROLES.map((c) => { const d = CLASSES[c]; return card(`<em data-role="${c}">${d.hp}<small>health</small></em><em>${d.aim}<small>aim</small></em><em>${d.move}<small>stride</small></em>`, d.name, d.blurb, `hire-${c}`, cost === null ? 'Not now' : cost > w.supplies ? `${cost} supplies · ${cost - w.supplies} short` : `Recruit · ${cost}`, cost === null || cost > w.supplies); }).join('')}</ul></section>` };
  }

  const faces = (w: War) => {
    // Under each face: how close they are to an upgrade.
    const one = (key: string, img: string, name: string, p: Progress) => {
      const can = p.ready && !w.result, say = can ? 'Upgrade' : p.need === null ? 'Done' : `${p.xp}/${p.need}`;
      return `<button data-who="${key}" class="${can ? 'ready' : ''}" aria-label="${esc(name)}, ${can ? 'ready to upgrade' : p.need === null ? 'fully trained' : `${p.xp} of ${p.need} XP to an upgrade`}" ${key === picked ? 'aria-current="true"' : ''}>${img}<span class="cr-mini"><i style="width:${p.need === null ? 0 : Math.min(100, (100 * p.xp) / p.need)}%"></i></span><small>${say}</small></button>`;
    };
    return `<nav class="cr-faces cr-crew" aria-label="Crew">${pilots(w).map((p) => one(`p:${p.id}`, portraitImg(p, 44, canFly(p, w.turn) ? undefined : 'injured'), p.name, pilotProgress(p))).join('')}<s aria-hidden="true"></s>${alive(w.soldiers).map((x) => one(`s:${x.id}`, soldierFace(x, 44, x.bed !== null || atRisk(x) ? 'injured' : undefined), x.name, soldierProgress(x))).join('')}<button data-who="join" class="cr-add" aria-label="Recruit a soldier" ${picked === 'join' ? 'aria-current="true"' : ''}>+</button></nav>`;
  };
  /** Straight to the next one with an upgrade waiting, who may be off the end of the row. */
  const jump = (w: War) => {
    const all = readyCrew(w), to = nextReady(all, keysOf(w), picked), n = all.length, here = all.some((x) => x.key === picked);
    return to ? `<button class="cr-next" data-act="ready" aria-label="${here ? `${n - 1} more` : n} ready to upgrade. Next: ${esc(to.name)}"><b>${here ? `${n - 1} more` : n} ready<i> to upgrade</i></b><span><em>${esc(to.name.split(' ')[0])} </em>›</span></button>` : '';
  };
  /** The role being looked at among the recruits. */
  let trying: ClassId = 'assault';
  const person = (w: War): Person => {
    const p = pilotOf(w, picked), x = soldierOf(w, picked);
    if (p) return { key: picked, ...pilotBody(p), hurt: !canFly(p, w.turn) };
    return x ? { key: picked, ...soldierBody(x), hurt: x.bed !== null } : { key: `join:${trying}`, female: ROLES.indexOf(trying) % 2 === 1, cls: trying };
  };

  function draw() {
    const w = o.get(), keys = keysOf(w);
    if (!keys.includes(picked)) { picked = keys[0]; slot = null; }
    const p = pilotOf(w, picked), x = soldierOf(w, picked), v = p ? pilotView(w, p) : x ? soldierView(w, x) : joinView(w);
    const fresh = ui.dataset.open !== `${picked}/${slot}`, cards = ui.querySelector('.sy-cards')?.scrollLeft ?? 0, strip = ui.querySelector('.cr-faces')?.scrollLeft;
    const plate = slot || !v.title ? '' : `<div class="sy-plate"><button data-act="prev" aria-label="Previous">‹</button><div><h1>${v.title}</h1><p>${v.sub}</p>${v.body}</div><button data-act="next" aria-label="Next">›</button></div>`;
    ui.innerHTML = `<div class="sy-top">${v.topRow}</div><div class="sy-under${fresh ? ' fresh' : ''}"><p class="sy-toast${slot || !v.title ? ' in' : ''}" role="status"></p>${v.under}${plate}${slot ? '' : jump(w) + faces(w)}</div>`;
    ui.dataset.open = `${picked}/${slot}`;
    if (!fresh) ui.querySelector('.sy-cards')?.scrollTo({ left: cards });
    const row = ui.querySelector<HTMLElement>('.cr-faces'), on = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && on) { if (strip !== undefined) row.scrollLeft = strip; row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2, behavior: strip === undefined ? 'auto' : 'smooth' }); }
    view.show(person(w), slot, dir);

    ui.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) => { b.onclick = () => { const k = b.dataset.slot as CrewSlot, why = shut(o.get(), k); if (why) return say(why); slot = k; draw(); ui.querySelector<HTMLElement>('[data-act=shut]')?.focus({ preventScroll: true }); }; });
    ui.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { b.onclick = () => act(b.dataset.act!); });
    // The recruit on the platform is the card in front, or the one pointed at.
    const list = picked === 'join' ? ui.querySelector<HTMLElement>('.sy-cards') : null, roles = Array.from(ui.querySelectorAll<HTMLElement>('[data-role]'));
    if (list) {
      const mark = () => roles.forEach((r) => r.closest('.sy-card')!.classList.toggle('try', r.dataset.role === trying));
      const look = (c: ClassId) => { if (c === trying || picked !== 'join') return; dir = ROLES.indexOf(c) > ROLES.indexOf(trying) ? 1 : -1; trying = c; mark(); view.show(person(o.get()), null, dir); };
      mark();
      roles.forEach((r) => { r.closest<HTMLElement>('.sy-card')!.onclick = () => look(r.dataset.role as ClassId); });
      let wait = 0;
      list.onscroll = () => { clearTimeout(wait); wait = window.setTimeout(() => {
        const room = list.scrollWidth - list.clientWidth, k = room > 0 ? list.scrollLeft / room : 0;
        if (list.isConnected && room > 40) look(ROLES[Math.round(k * (ROLES.length - 1))]);
      }, 110); };
    }
    ui.querySelectorAll<HTMLButtonElement>('[data-who]').forEach((b) => { b.onclick = () => go(b.dataset.who!); });
    const plateEl = ui.querySelector<HTMLElement>('.sy-plate');
    if (plateEl) { let x0: number | null = null; plateEl.onpointerdown = (e) => { x0 = e.clientX; }; plateEl.onpointerup = (e) => { const d = x0 === null ? 0 : e.clientX - x0; x0 = null; if (Math.abs(d) > 40) step(d < 0 ? 1 : -1); }; }
  }
  const go = (key: string) => { if (key === picked) return; const keys = keysOf(o.get()); dir = keys.indexOf(key) > keys.indexOf(picked) ? 1 : -1; picked = key; slot = null; draw(); };
  const step = (d: number) => { const keys = keysOf(o.get()); picked = keys[(keys.indexOf(picked) + d + keys.length) % keys.length]; dir = d; slot = null; draw(); };

  function act(a: string) {
    if (a === 'prev' || a === 'next') return step(a === 'next' ? 1 : -1);
    if (a === 'ready') { const to = nextReady(readyCrew(o.get()), keysOf(o.get()), picked); return to ? go(to.key) : undefined; }
    if (a === 'shut') { const was = slot; slot = null; draw(); ui.querySelector<HTMLElement>(`[data-slot="${was}"]`)?.focus({ preventScroll: true }); return; }
    const w = o.get(), id = picked.slice(2), arg = a.slice(a.indexOf('-') + 1);
    let n = w, text = '', cheer: Cheer = 'train';
    if (a === 'promote') { const r = promote(w.pilots, id); if (r !== w.pilots) n = { ...w, pilots: r }; text = `Initiative ${r.find((p) => p.id === id)!.initiative}`; }
    else if (a.startsWith('learn-')) { const r = learnTalent(w.pilots, id, arg); if (r !== w.pilots) n = { ...w, pilots: r }; text = `${UPGRADES[arg].name} learned`; }
    else if (a.startsWith('train-')) { n = W.trainSoldier(w, id, arg as PerkId); text = `${PERKS[arg as PerkId].name} learned`; }
    else if (a.startsWith('gear-')) { n = W.equip(w, id, slot as GearSlot, arg as GearId); text = `${GROUND_GEAR[arg as GearId].name} fitted`; cheer = slot === 'gun' ? 'gun' : arg === 'pouch' ? 'pack-pouch' : 'pack'; }
    else if (a === 'off') { n = W.equip(w, id, slot as GearSlot, null); text = 'Back in the stores'; }
    else if (a === 'treat') { n = W.treat(w, id); text = 'Off to the med bay'; }
    else if (a.startsWith('hire-')) { n = W.buy(w, { kind: 'soldier', cls: arg as ClassId }); cheer = 'join'; }
    if (n === w) return;
    o.keep(n);
    if (cheer === 'join') { const x = n.soldiers[n.soldiers.length - 1]; picked = `s:${x.id}`; dir = 1; text = `${x.name} has joined`; }
    draw();
    const spent = w.supplies - n.supplies;
    if (a !== 'off' && a !== 'treat' && cheer !== 'join') view.cheer(cheer);
    say(`${text}${spent ? ` · ${spent} ${spent === 1 ? 'supply' : 'supplies'}` : ''}`);
    navigator.vibrate?.(15);
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && slot) act('shut');
    else if (!slot && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) step(e.key === 'ArrowRight' ? 1 : -1);
  };
  addEventListener('keydown', key);
  view.onFlick = step;
  delete ui.dataset.open;
  // It opens on someone with an upgrade waiting, if anyone has.
  const waiting = readyCrew(o.get());
  if (!asked && waiting.length && !waiting.some((x) => x.key === picked)) picked = waiting[0].key;
  asked = false;
  draw();
  view.open();
  return { close: () => { removeEventListener('keydown', key); view.close(); } };
}
