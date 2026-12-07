/* Non-régression des bugs du 05/12/2026 : deal sur l'écran de fin, manche reprise, ordre des manches.
   Lancer :  node test/bugs.test.js */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
let src = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
src = src.slice(0, src.lastIndexOf('(function init() {'));
const stub = () => new Proxy(function () { }, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub() });
const mem = {};
const ctx = {
  localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } },
  document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() { }, createElement: stub, body: stub(), documentElement: stub() },
  location: { search: '', href: 'http://localhost/' }, navigator: { language: 'fr-FR' }, speechSynthesis: undefined,
  setTimeout, clearTimeout, setInterval: () => 0, console, Intl, Date, Math, JSON, URLSearchParams, URL, Blob,
};
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(src + `
;globalThis.__t = { defaultState, endResult, shareExtraLines, splitName, ptsTxt, shortName, playedBefore, roundSource, roundName, roundNo, set: s => { S = s; ghost = false; },
  seed: list => { localStorage.setItem(KEY_INDEX, JSON.stringify(list)); } };`, ctx);
const t = ctx.__t;

// 9 joueurs, 3 places payées, deal à 4 : le 4e payé par le deal doit apparaître
const s = t.defaultState();
s.entrants = Array.from({ length: 9 }, (_, i) => ({ id: 'p' + i, name: 'J' + i, rebuys: 0, addons: 0, eliminated: i > 0, elimOrder: i > 0 ? 9 - i : null }));
Object.assign(s.payout, { places: 3, percents: [50, 30, 20], buyin: 25 });
s.deal = { amounts: { p0: 7900, p1: 6400, p2: 4700, p3: 3400 }, ended: true };
t.set(s);
assert.strictEqual(t.endResult().places.map(x => x.name).join(), 'J0,J1,J2,J3');

// image de partage : en saison le 4e payé et les bounties y figurent ; hors saison le 4e est déjà dans la liste
const r = { rank: {}, places: [1, 2, 3, 4].map(p => ({ place: p, name: 'J' + p, gain: '10 €' })), bounties: [{ name: 'Zed', gain: '5 €' }] };
assert(/J4 10 €[\s\S]*Zed 5 €/.test(t.shareExtraLines(r).join('\n')));
assert(!/J4/.test(t.shareExtraLines({ ...r, rank: null }).join()));

// noms longs : coupe seulement aux espaces et traits d'union ; « 1 pt » au singulier
assert.strictEqual(t.splitName('Jean-Christophe Dubois').join('|'), 'Jean-Christophe|Dubois');
assert.strictEqual(t.splitName('Maximilienne-Roselyne').join('|'), 'Maximilienne-|Roselyne');
assert.strictEqual(t.splitName('Anthony').join('|'), 'Anthony');
assert.strictEqual(t.shortName('Maximilienne-Roselyne'), 'Maximilienne-Roselyne');
assert.strictEqual(t.ptsTxt(1) + ',' + t.ptsTxt(8), '1 pt,8 pts');

// ordre des manches : la date prévue prime sur la date de création
assert(t.playedBefore({ seasonDate: '2026-12-01', createdAt: 9 }, { seasonDate: '2026-12-08', createdAt: 1 }));
assert(t.playedBefore({ seasonDate: '2026-12-01', createdAt: 1 }, { seasonDate: '2026-12-01', createdAt: 2 }));

// manche sans manche type : la dernière de la saison, pas le tournoi ouvert d'une autre saison
const other = { ...t.defaultState(), id: 'deep', seasonId: 'B', createdAt: 3 }, mine = { id: 'turbo', seasonId: 'A', createdAt: 2 };
t.seed([{ id: 'deep', seasonId: 'B', createdAt: 3 }, mine]);
mem['chipclock.t.turbo'] = JSON.stringify({ ...t.defaultState(), ...mine });
t.set(other);
const got = t.roundSource({ id: 'A', groupId: '' });
assert.strictEqual(got && got.id, 'turbo');

// numéro de manche : les tournois jamais commencés ne comptent pas
const idx = [{ id: 'a', seasonId: 'A', createdAt: 1, status: 'done' }, { id: 'b', seasonId: 'A', createdAt: 2, status: 'new' }, { id: 'c', seasonId: 'A', createdAt: 3, status: 'live' }];
assert.strictEqual([t.roundNo({ id: 'A' }, 'c', idx), t.roundNo({ id: 'A' }, '', idx)].join(), '2,3');
// date hors calendrier : pas de numéro ; deux saisons en cours : le nom de la saison distingue les manches
const turbo = { id: 'A', name: 'Turbo', schedule: { weekday: 2, start: '2026-12-08' } };
assert(/^Turbo · [^M]/.test(t.roundName(turbo)));
assert(/^Manche 1 · /.test(t.roundName(turbo, { n: 1, date: '2026-12-08' })));
mem['chipclock.seasons.v1'] = JSON.stringify([turbo, { id: 'B', name: 'Deep' }]);
assert(/^Turbo · Manche 1 · /.test(t.roundName(turbo, { n: 1, date: '2026-12-08' })));
// appareil vide qui reçoit un tournoi du compte : il n'est plus « fantôme »
vm.runInContext(`activate = (s, k, g) => { S = s; ghost = g; }; showTab = () => { }; ghost = true;
  localStorage.setItem('chipclock.current.v2', 'turbo'); applyRemote(); globalThis.__g = [ghost, S.id];`, ctx);
assert.strictEqual(ctx.__g.join(), 'false,turbo');
console.log('OK');
