/* Test de l'accueil et de Joueurs et tables : heure d'un tournoi pas ouvert, étape de la soirée, sièges, recherche et noms écrits sans danger.
   Lancer :  node test/home.test.js   (rien à installer) */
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
vm.runInContext(src + '\n;globalThis.__t = { defaultState, clockAt, playersPhase, planSpots, clubList, PV, use: (s, db) => { S = s; DB = db; } };', ctx);
const { defaultState, clockAt, playersPhase, planSpots, clubList, PV, use } = ctx.__t;
const MIN = 60000, now = 1e12;

// Un tournoi lancé puis quitté continue de tourner ; en pause, il ne bouge pas
const structure = [{ type: 'level', sb: 1, bb: 2, min: 10 }, { type: 'pause', min: 5 }, { type: 'level', sb: 2, bb: 4, min: 10 }];
const at = (running, ago) => clockAt({ structure, clock: { index: 0, remaining: 4 * MIN, running, savedAt: now - ago } }, now);
assert.strictEqual(at(false, 60 * MIN).left, 4 * MIN);
assert.strictEqual(at(true, MIN).left, 3 * MIN);
assert.strictEqual(at(true, MIN).toBreak, 3 * MIN);
assert.strictEqual(at(true, 6 * MIN).it.type, 'pause');
assert.strictEqual(at(true, 6 * MIN).left, 3 * MIN);
assert.strictEqual(at(true, 10 * MIN).level, 2);
assert.strictEqual(at(true, 600 * MIN).left, 0, 'structure finie : zéro, jamais négatif');

// Étapes de la soirée
const player = (id, more) => ({ id, pid: 'p' + id, name: 'Joueur ' + id, rebuys: 0, addons: 0, reentries: 0, eliminated: false, elimOrder: null, table: null, seat: null, ...more });
const s = defaultState(); use(s, []);
assert.strictEqual(playersPhase(), 'insc');
s.entrants = [player('a'), player('b'), player('c')];
assert.strictEqual(playersPhase(), 'insc');
s.entrants.forEach((e, i) => { e.table = 1; e.seat = i + 1; });
assert.strictEqual(playersPhase(), 'places');
s.clock.elapsed = 1000;
assert.strictEqual(playersPhase(), 'jeu');
Object.assign(s.entrants[0], { eliminated: true, elimOrder: 1 }); Object.assign(s.entrants[1], { eliminated: true, elimOrder: 2 });
assert.strictEqual(playersPhase(), 'fini');

// Autant de sièges que de places, tous à des endroits différents, dans le cadre du dessin (1500 sur 900)
for (let n = 2; n <= 12; n++) {
  const l = planSpots(n);
  assert.strictEqual(l.length, n, n + ' places');
  assert.strictEqual(new Set(l.map(String)).size, n, n + ' places, deux au même endroit');
  assert(l.every(([x, y]) => Math.abs(x) < 750 && Math.abs(y) < 450), n + ' places, hors du dessin');
}

// Liste du club : sans accents, nom exact en premier, déjà inscrit absent, nom jamais lu comme du code
use(s, [{ id: '1', name: 'Zoé Lambert' }, { id: '2', name: 'Alizoé' }, { id: '3', name: '<img src=x>' }, { id: 'pa', name: 'Joueur a' }, { id: '4', name: 'Zoé' }]);
const names = q => { PV.q = q; return [...clubList().matchAll(/<b>(.*?)<\/b>/g)].map(m => m[1]); };
assert.deepStrictEqual(names('zoe'), ['Zoé Lambert', 'Alizoé', 'Zoé', 'zoe']);
assert.deepStrictEqual(names('zoé'), ['Zoé', 'Zoé Lambert', 'Alizoé']);
assert.deepStrictEqual(names('joueur a'), []);
assert(!names('').includes('Joueur a'));
assert(!clubList().includes('<img'));
PV.q = '<b>x'; assert(!clubList().includes('<b><b>'));

console.log('OK : accueil, étapes de la soirée, sièges de 2 à 12, recherche et noms.');
