/* Test des ex aequo de saison : victoires et meilleure place, puis KO entre les joueurs à égalité, puis total de KO, sinon même rang.
   Lancer :  node test/standings.test.js   (rien à installer) */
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
vm.runInContext(src + '\n;globalThis.__t = { defaultState, seasonStandings, seasonLot, tieLines, writeIndex, tKey, metaOf, use: s => { S = s; } };', ctx);
const { defaultState, seasonStandings, seasonLot, tieLines, writeIndex, tKey, metaOf, use } = ctx.__t;

// Une manche : les noms dans l'ordre d'arrivée (1er d'abord), les KO en « qui>qui »
let n = 0;
function night(order, kos = []) {
  const t = defaultState(); t.id = 't' + ++n; t.seasonId = 's'; t.createdAt = n; t.clock.elapsed = 1000;
  t.entrants = order.map((name, i) => ({ id: name, pid: name, name, rebuys: 0, addons: 0, reentries: 0, eliminated: i > 0, elimOrder: i ? order.length - i : null, table: null, seat: null }));
  t.kos = kos.map(k => { const [by, victim] = k.split('>'); return { by, victim, type: 'elim', at: 0 }; });
  return t;
}
// Barème à zéro sauf la participation : tout le monde à égalité de points
function ranks(...nights) {
  Object.keys(mem).forEach(k => delete mem[k]);
  nights.forEach(t => { mem[tKey(t.id)] = JSON.stringify(t); });
  writeIndex(nights.map(metaOf));
  use(defaultState());
  return seasonStandings({ id: 's', scoring: { mode: 'custom', custom: '', participation: 1, ko: 0, itm: 0 } }).list;
}
const view = l => Array.from(l, p => `${p.rank}${p.tied ? '=' : ''} ${p.name}`);   // Array.from : tableau de ce côté-ci du bac à sable

// Chacun gagne une manche : mêmes points, victoires, meilleure place. Sans KO, même rang
assert.deepStrictEqual(view(ranks(night(['Bob', 'Ana']), night(['Ana', 'Bob']))), ['1= Ana', '1= Bob']);
// Les KO entre eux départagent (Bob a sorti Ana)
assert.deepStrictEqual(view(ranks(night(['Bob', 'Ana'], ['Bob>Ana']), night(['Ana', 'Bob']))), ['1 Bob', '2 Ana']);
// À trois : A sort B et C, B sort C. Solde A +2, B 0, C -2
const three = ranks(night(['C', 'A', 'B'], ['A>B']), night(['A', 'B', 'C'], ['A>C', 'B>C']), night(['B', 'C', 'A']));
assert.deepStrictEqual(view(three), ['1 A', '2 B', '3 C']);
// Soldes égaux entre eux : le total de KO (D n'est pas dans le groupe) départage
const total = ranks(night(['Bob', 'Ana', 'D'], ['Bob>D']), night(['Ana', 'Bob', 'D']));
assert.deepStrictEqual(view(total).slice(0, 2), ['1 Bob', '2 Ana']);
// Résultats suivants : Ana 1, 2, 2 ; Bob 1, 2, 3 ; C 1, 3, 3
const next = ranks(night(['Ana', 'Bob', 'C', 'D']), night(['Bob', 'Ana', 'C', 'D']), night(['C', 'Ana', 'Bob', 'D']));
assert.deepStrictEqual(view(next), ['1 Ana', '2 Bob', '3 C', '4 D']);
assert.deepStrictEqual(Array.from(tieLines(next, next[0])), ['Ana devant Bob : meilleur résultat suivant (2e contre 3e)']);
assert.strictEqual(tieLines(next, next[1]).length, 2, 'celui du milieu : face au précédent et au suivant');
// 1, 1, 3
const l = ranks(night(['Bob', 'Ana', 'D']), night(['Ana', 'Bob', 'D']));
assert.deepStrictEqual(view(l), ['1= Ana', '1= Bob', '3 D']);
// Lot : à départager sur les ex aequo, normal pour le 3e, rien au-delà
const pz = { places: 3, lots: ['Montre', 'Jetons', 'Casquette'] };
assert.deepStrictEqual(Array.from(l, p => seasonLot(p, pz)), ['à départager', 'à départager', 'Casquette']);
assert.strictEqual(seasonLot(l[2], { places: 2, lots: [] }), '');

console.log('OK : ex aequo de saison, KO entre joueurs, résultats suivants, explications, rangs 1, 1, 3 et lots à départager.');
