/* Lots habituels d'une saison écrits après la création d'une manche : la manche les prend, sauf si elle a les siens ou si elle est finie.
   Lancer :  node test/lots.test.js   (rien à installer) */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

let src = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
src = src.slice(0, src.lastIndexOf('(function init() {'));
const stub = () => new Proxy(function () { }, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub() });
const ctx = {
  localStorage: { getItem: () => null, setItem() { }, removeItem() { } },
  document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() { }, createElement: stub, body: stub(), documentElement: stub() },
  location: { search: '', href: 'http://localhost/' }, navigator: { language: 'fr-FR' }, speechSynthesis: undefined,
  setTimeout, clearTimeout, setInterval: () => 0, console, Intl, Date, Math, JSON, URLSearchParams, URL, Blob,
};
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__t = { defaultState, takeNightLots };', ctx);
const { defaultState, takeNightLots } = ctx.__t;

const night = (lots, free = true) => { const t = defaultState(); Object.assign(t.payout, { freeroll: free, places: 3, lots }); return t; };
const usual = { places: 3, lots: ['Casque', 'Bouteille', ''] };

let t = night([]);
assert(takeNightLots(t, usual), 'manche sans lots');
assert.strictEqual(t.payout.lots[1], 'Bouteille');

t = night(['Vélo']);
assert(!takeNightLots(t, usual), 'ses propres lots restent');
assert.strictEqual(t.payout.lots[0], 'Vélo');

t = night([...usual.lots]);
assert(takeNightLots(t, { places: 2, lots: ['Console', ''] }, usual), 'anciens lots habituels : ils suivent');
assert.strictEqual(t.payout.places, 2);

t = night([]);
t.entrants = [{ id: 'a' }, { id: 'b', eliminated: true }];
assert(!takeNightLots(t, usual), 'tournoi terminé intact');
assert(!takeNightLots(night([], false), usual), 'tournoi avec argent intact');
console.log('OK : lots habituels de saison');
