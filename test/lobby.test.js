/* Page Tournois : le tournoi en cours en tête, puis les prêts à jouer, puis un journal par mois daté du jour joué.
   Lancer :  node test/lobby.test.js   (rien à installer) */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

let src = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
src = src.slice(0, src.lastIndexOf('(function init() {'));
const stub = () => new Proxy(function () { }, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub() });
const mem = {}, els = { '#lobbySearch': { value: '' }, '#lobbyList': {} };
const ctx = {
  localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } },
  document: { querySelector: q => els[q] || null, querySelectorAll: () => [], getElementById: () => null, addEventListener() { }, createElement: stub, body: stub(), documentElement: stub() },
  location: { search: '', href: 'http://localhost/' }, navigator: { language: 'fr-FR' }, speechSynthesis: undefined,
  setTimeout, clearTimeout, setInterval: () => 0, console, Intl, Date, Math, JSON, URLSearchParams, URL, Blob,
};
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__t = { defaultState, renderLobby, writeIndex, tKey, metaOf };', ctx);
const { defaultState, renderLobby, writeIndex, tKey, metaOf } = ctx.__t;

const make = (id, day, names, over) => {
  const t = defaultState(); t.id = t.name = id; t.seasonDate = day;
  t.entrants = names.map((name, i) => ({ id: name, name, rebuys: 0, addons: 0, reentries: 0, eliminated: over && i > 0 }));
  mem[tKey(id)] = JSON.stringify(t);
  return t;
};
const live = make('encours', '2027-01-03', ['Ana', 'Bob']); live.clock.elapsed = 1000; mem[tKey(live.id)] = JSON.stringify(live);
const list = [live, make('pret', '2027-01-10', [], false), make('vieux', '2026-11-28', ['Samson', 'Jeff'], true), make('recent', '2026-12-29', ['Justine', 'Bruno'], true)];
writeIndex(list.map(metaOf));

const html = q => { els['#lobbySearch'].value = q; renderLobby(); return els['#lobbyList'].innerHTML; };
const order = (h, ...words) => words.map(w => h.indexOf(w)).every((p, i, a) => p >= 0 && (!i || p > a[i - 1]));

const all = html('');
assert.ok(order(all, 'Reprendre le tournoi', 'Prêts à jouer', 'Décembre 2026', '>recent<', 'Novembre 2026', '>vieux<'), 'ordre des blocs et des mois');
assert.strictEqual(all.split('btn primary').length - 1, 1, 'un seul bouton doré');
const found = html('samson');
assert.ok(found.includes('>vieux<') && !found.includes('>recent<') && !found.includes('Prêts à jouer'), 'recherche par vainqueur');
assert.ok(html('zzz').includes('Aucun tournoi ne correspond'));
console.log('lobby : OK');
