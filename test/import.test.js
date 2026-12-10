/* Non-régression de l'import (09/12/2026) : un fichier importé deux fois ne compte qu'une manche ;
   un joueur déjà connu sous le même nom garde son id dans les tournois importés.
   Lancer :  node test/import.test.js */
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
vm.runInContext(src + `
;renderLobby = () => { }; renderPlayers = () => { }; toast = () => { }; ghost = true;   // ghost : save() n'écrit rien
globalThis.__t = { defaultState, importData, seasonStandings, writeIndex, tKey, metaOf, readIndex,
  use: s => { S = s; }, setDB: l => { DB = l; }, getDB: () => DB };`, ctx);
const t = ctx.__t;

// Une manche terminée : les noms dans l'ordre d'arrivée, chacun avec l'id donné par pids
let n = 0;
function night(id, order, pids) {
  const s = t.defaultState(); s.id = id; s.seasonId = 's'; s.createdAt = ++n; s.clock.elapsed = 1000;
  s.entrants = order.map((name, i) => ({ id: name, pid: pids[name], name, rebuys: 0, addons: 0, reentries: 0, eliminated: i > 0, elimOrder: i ? order.length - i : null, table: null, seat: null }));
  return s;
}
const season = { id: 's', scoring: { mode: 'custom', custom: '', participation: 1, ko: 0, itm: 0 } };
const standings = () => { t.use(t.defaultState()); return Array.from(t.seasonStandings(season).list); };
const file = (...ts) => ({ app: 'ITM', version: 3, type: 'backup', tournaments: ts, players: [] });

// Cet appareil : Bruno (id B1) et Ana ont déjà joué la manche m1
Object.keys(mem).forEach(k => delete mem[k]);
const m1 = night('m1', ['Ana', 'Bruno'], { Ana: 'A1', Bruno: 'B1' });
mem[t.tKey('m1')] = JSON.stringify(m1);
t.writeIndex([t.metaOf(m1)]);
t.setDB([{ id: 'A1', name: 'Ana' }, { id: 'B1', name: 'Bruno' }]);

// Fichier venu d'un autre appareil : manche m2, où Bruno s'appelle B-autre et Ana A-autre
const m2 = night('m2', ['Bruno', 'Ana'], { Bruno: 'B-autre', Ana: 'A-autre' });
t.importData(file(m2));
t.importData(file(m2));   // le même fichier une deuxième fois

// 1. Une seule manche en plus (pas de copie « (importé) »)
const ix = t.readIndex();
assert.strictEqual(ix.length, 2, 'importer deux fois doit donner une seule manche, pas ' + ix.length);
assert(!ix.some(m => /importé/.test(m.name)), 'aucune copie « (importé) »');

// 2. Bruno reste un seul joueur, avec deux manches jouées (m1 et m2), de même pour Ana
const st = standings();
assert.strictEqual(st.length, 2, 'deux joueurs au classement, pas ' + st.map(p => p.name).join());
assert(st.every(p => p.played === 2), 'chacun a joué 2 manches : ' + st.map(p => p.name + ' ' + p.played).join());
assert.strictEqual(st.find(p => p.name === 'Bruno').points, 2, 'Bruno : 1 point de participation par manche');
// ... et la liste mémorisée n'a pas de doublon
assert.deepStrictEqual(t.getDB().map(p => p.name).sort(), ['Ana', 'Bruno']);

// 3. Un tournoi déjà présent n'est pas remplacé : la version de l'appareil reste
const m1b = night('m1', ['Bruno', 'Ana'], { Bruno: 'B1', Ana: 'A1' });
t.importData(file(m1b));
assert.strictEqual(JSON.parse(mem[t.tKey('m1')]).entrants[0].name, 'Ana');

console.log('import : OK');
