/* Horloge et écran TV : ordre des sièges autour de la table, traits de l'anneau, noms abrégés.
   Lancer :  node test/board.test.js */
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
vm.runInContext(src + ';globalThis.__t = { seatSpots, ringState, nameInitial };', ctx);
const { seatSpots, ringState, nameInitial } = ctx.__t, same = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));

// Croupier en bas au milieu : siège 1 en bas à gauche, dernier en bas à droite, sens des aiguilles d'une montre
for (let cap = 2; cap <= 12; cap++) {
  const p = seatSpots(cap), first = p[0], last = p[cap - 1];
  assert.strictEqual(p.length, cap);
  assert(first[0] < 0 && first[1] > 0 && last[0] > 0 && last[1] > 0, `table de ${cap} : siège 1 à gauche, dernier à droite`);
  const turn = p.map(([x, y]) => (Math.atan2(y, x) - Math.PI / 2 + 4 * Math.PI) % (2 * Math.PI));   // angle parcouru depuis le croupier
  turn.forEach((a, i) => assert(!i || a > turn[i - 1], `table de ${cap} : siège ${i + 1} mal placé`));
  p.forEach((a, i) => p.slice(i + 1).forEach(b => assert(Math.abs(a[0] - b[0]) >= 228 || Math.abs(a[1] - b[1]) >= 60, `table de ${cap} : plaques superposées`)));
}

// Anneau : 10 s, 30 s ou 1 min par trait selon la durée ; la dernière minute d'un niveau compte les secondes
const min = 60000;
same(ringState(12 * min, 7 * min + 18000, true), { n: 72, major: 6, left: 44 });
same(ringState(30 * min, 30 * min, true), { n: 60, major: 10, left: 60 });
same(ringState(90 * min, 45 * min, true), { n: 90, major: 5, left: 45 });
same(ringState(12 * min, 42000, true), { n: 60, major: 5, left: 42 });
same(ringState(10 * min, 42000, false), { n: 60, major: 6, left: 5 });   // pause : pas de compte des secondes
assert.strictEqual(ringState(12 * min, 0, true).left, 0);

// « Prénom X. », sauf si deux joueurs donnent la même chose
assert.strictEqual(nameInitial('Karim Haddad'), 'Karim H.');
assert.strictEqual(nameInitial('Vince'), 'Vince');
assert.strictEqual(nameInitial('Karim Haddad', ['Karim Haddad', 'Karim Hamel']), 'Karim Haddad');
console.log('board : OK');
