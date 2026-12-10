/* Test du Bilan d'un joueur : un freeroll ne coûte rien, même avec le buy-in caché (10 par défaut) ; un tournoi avec argent compte la mise
   Lancer :  node test/bilan.test.js   (rien à installer) */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
let src = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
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
vm.runInContext(src + '\n;globalThis.__t = { playerStats, sortClubRows, defaultState, use: s => { S = s; } };', ctx);
const { playerStats, sortClubRows, defaultState, use } = ctx.__t;
use(defaultState());

// Deux joueurs, tournoi terminé : Ana a gagné, Ben est sorti en premier
function fini(freeroll) {
  const t = defaultState();
  t.payout.freeroll = freeroll; t.payout.buyin = 10;
  t.entrants = [{ id: 'a', name: 'Ana', rebuys: 0, addons: 0 }, { id: 'b', name: 'Ben', rebuys: 0, addons: 0, eliminated: true, elimOrder: 1 }];
  return t;
}
let st = playerStats('ben', '', [fini(true)]);
assert.strictEqual(st.played, 1);
assert.strictEqual(st.spent, 0, 'freeroll : rien misé malgré le buy-in caché');
st = playerStats('ben', '', [fini(false)]);
assert.strictEqual(st.spent, 1000, 'tournoi avec argent : 10 € misés');
st = playerStats('ana', '', [fini(true), fini(false)]);
assert.strictEqual(st.spent, 1000, 'un freeroll et un tournoi avec argent : seul le second compte');

// « Payé » : places payées sur les seuls tournois où l'on pouvait gagner quelque chose
function quatre(freeroll, lots) {   // Ana 1re, Ben 2e (ou 4e)
  const t = defaultState();
  t.payout.freeroll = freeroll; t.payout.buyin = 10; t.payout.places = 3; if (lots) t.payout.lots = lots;
  t.entrants = [{ id: 'a', name: 'Ana', rebuys: 0, addons: 0 }, { id: 'b', name: 'Ben', rebuys: 0, addons: 0, eliminated: true, elimOrder: 3 },
    { id: 'c', name: 'Cid', rebuys: 0, addons: 0, eliminated: true, elimOrder: 1 }, { id: 'd', name: 'Dan', rebuys: 0, addons: 0, eliminated: true, elimOrder: 2 }];
  return t;
}
const sans = quatre(true), avec = quatre(true, ['Trophée', '', '']), argent = quatre(false);
st = playerStats('ben', '', [argent, sans, sans, sans, sans]);   // 1 tournoi avec argent payé, 4 tournois sans lot de manche
assert.strictEqual([st.played, st.itm, st.withPrize].join(), '5,1,1', 'les tournois sans lot de manche ne comptent pas');
st = playerStats('ben', '', [argent, avec]);   // lot écrit pour le 1er, Ben 2e : compté, non payé
assert.strictEqual([st.played, st.itm, st.withPrize].join(), '2,1,2', 'un lot écrit rend le tournoi comptable');
const rows = [['x', sans], ['y', argent]].map(([n, t]) => ({ p: { name: n }, st: playerStats('ben', '', [t]) }));
assert.strictEqual(sortClubRows(rows, 'pay', -1)[1].p.name, 'x', 'sans tournoi à gains : en bas du tri');
const par = [['x', sans], ['y', argent]].map(([n, t]) => ({ p: { name: n }, st: playerStats('ben', '', [t]) }));
assert.strictEqual(sortClubRows(par, 'itm', -1)[0].p.name, 'y', 'tri par nombre de places payées');
console.log('bilan : ok');
