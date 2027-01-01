// The battle results screen: a banner, everyone who fought with what they earned (3D in parade.ts), and a card for each thing the
// battle leaves to do, which opens the place for it. What to show is worked out in debrief.ts.
import './shipyard.css';
import './map.css';
import './debrief.css';
import { portraitImg } from '../portraits';
import { soldierFace } from '../soldierFaces';
import { pilotBody, soldierBody } from './bodies';
import type { Fighter, Gain, Hull, Results } from './debrief';
import { parade } from './parade';
import { hullPips } from './shipyard';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pct = (n: number, of: number) => Math.max(0, Math.min(100, (100 * n) / of));

const xpBar = (p: Fighter) => (p.need && p.fate !== 'lost' && p.fate !== 'captured' ? `<span class="db-xp${p.ready ? ' full' : ''}" role="img" aria-label="${p.to} of ${p.need} XP"><i style="--a:${pct(p.from, p.need)}%;--b:${pct(p.to, p.need)}%"></i></span>` : '');
const earned = (p: Fighter) => (p.note ? `<em class="${p.fate === 'hurt' || p.fate === 'down' ? 'warn' : 'bad'}">${p.note}</em>` : p.ready ? '<em class="gold">Can train</em>' : p.xp ? `<em>+${p.xp} XP</em>` : '<em>Unhurt</em>');
const face = (p: Fighter, size: number) => { const state = p.fate === 'hurt' || p.fate === 'down' ? 'injured' as const : p.fate === 'home' ? undefined : p.fate; return p.pilot ? portraitImg(p.pilot, size, state) : soldierFace(p.soldier!, size, state); };

function fighterCol(p: Fighter, best: boolean, kills: boolean) {
  return `<li class="db-col ${p.fate}"><b>${best ? '<u title="Most kills">★</u>' : ''}${esc(p.name.split(' ')[0])}</b>${kills ? `<small>${p.kills ? `${p.kills} kill${p.kills > 1 ? 's' : ''}` : '–'}</small>` : ''}${xpBar(p)}${earned(p)}</li>`;
}
const hullCol = (s: Hull) => `<li class="db-col ${s.lost ? 'lost' : ''}"><b>${esc(s.name.replace(/ (Corvette|Frigate|Cruiser)/, ''))}</b>${s.lost ? '' : hullPips(s.hull, s.of)}<em class="${s.lost ? 'bad' : s.hull < s.was ? 'warn' : ''}">${s.lost ? 'Lost' : s.hull < s.was ? `−${s.was - s.hull} hull` : 'No damage'}</em></li>`;

export function openDebrief(r: Results, o: { on: string; done(): void; go(x: NonNullable<Gain['go']>): void }) {
  const view = parade(), ui = view.ui, fleet = r.ships.length > 0;
  const top = Math.max(0, ...r.fighters.map((p) => p.kills)), best = top > 0 ? r.fighters.find((p) => p.kills === top) : undefined, kills = top > 0;
  const cards = r.gains.map((g, i) => `<li class="sy-card db-card ${g.kind}"><small>${g.tag}</small><b>${esc(g.title)}</b><p>${esc(g.text)}</p>${g.label ? `<button data-go="${i}">${esc(g.label)}</button>` : ''}</li>`);
  const report = `<li class="sy-card db-card db-report"><small>Report</small><ul class="mp-scroll" tabindex="0">${r.report.map((l) => `<li class="${l.good === undefined ? '' : l.good ? 'good' : 'bad'}">${esc(l.text)}</li>`).join('')}</ul></li>`;
  const led = fleet && r.fighters.length ? `<ul class="db-led" aria-label="Pilots who led squadrons">${r.fighters.map((p) => `<li class="${p.fate}">${face(p, 34)}<span><b>${esc(p.name.split(' ')[0])}</b>${xpBar(p)}${earned(p)}</span></li>`).join('')}</ul>` : '';
  ui.innerHTML = `<div class="sy-top db-top ${r.won ? 'won' : 'lost'}" role="status"><p>${esc(r.place)}</p><h1>${r.won ? 'Victory' : 'Defeat'}</h1><h2>${esc(r.headline)}</h2>${r.next ? `<p class="db-next">${esc(r.next)}</p>` : ''}</div>
    <div class="sy-under db-under"><ul class="db-row" aria-label="${fleet ? 'Your ships' : 'Who fought'}">${fleet ? r.ships.map(hullCol).join('') : r.fighters.map((p) => fighterCol(p, p === best, kills)).join('')}</ul>
      <div class="db-body">${r.tally.length ? `<ul class="db-tally">${r.tally.map((x) => `<li class="${x.good === false ? 'bad' : 'good'}">${esc(x.text)}</li>`).join('')}</ul>` : ''}${led}<ul class="sy-cards">${cards.join('')}${report}</ul></div>
      <div class="db-go"><button class="mp-main" data-done>${o.on}</button></div></div>`;
  view.onSkip = () => view.root.classList.add('db-now');
  view.root.classList.toggle('db-now', calm());
  ui.querySelector<HTMLButtonElement>('[data-done]')!.onclick = () => o.done();
  ui.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => { b.onclick = () => o.go(r.gains[Number(b.dataset.go)].go!); });
  view.show(fleet ? r.ships.map((s) => ({ ship: s.typeId, gone: s.lost, hurt: s.hull * 2 <= s.of, glad: false }))
    : r.fighters.map((p) => ({ look: p.pilot ? pilotBody(p.pilot) : soldierBody(p.soldier!), gone: p.fate === 'lost' || p.fate === 'captured', hurt: p.fate === 'hurt' || p.fate === 'down', glad: p.ready || p === best })), r.won);
  view.open();
  ui.querySelector<HTMLButtonElement>('[data-done]')!.focus({ preventScroll: true });
  return view;
}
