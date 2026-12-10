/* Test de la table de l'accueil qui tourne : écrans choisis, statistiques sautées sans données, podium avec ex aequo, silence avant la révélation du champion.
   Lancer :  node test/hometable.test.js   (rien à installer) */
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
vm.runInContext(src + '\n;globalThis.__t = { homeStatList, homeFelt, defaultState, use: s => { S = s; } };', ctx);
const { homeStatList, homeFelt, defaultState, use } = ctx.__t;
use(defaultState());

const P = (key, name, o) => ({ key, name, points: 0, wins: 0, kos: 0, rank: 1, history: [], ...o });
const T = (id, n) => ({ id, entrants: Array.from({ length: n }, () => ({})) });
const win = (p, ...ids) => ids.forEach(id => p.history.push({ tid: id, place: 1 }));
const titles = l => l.map(x => x[0]);

// Série : deux victoires de suite d'Amandine à la fin ; interrompue, elle n'apparaît pas
const am = P('a', 'Amandine', { wins: 2 }), ju = P('j', 'Justine', { wins: 1 });
win(am, 't2', 't3'); win(ju, 't1');
const done = [T('t1', 10), T('t2', 12), T('t3', 14)];
let st = homeStatList({ list: [am, ju], done });
assert(titles(st).includes('Série en cours'));
assert(st.find(x => x[0] === 'Série en cours')[2].startsWith('2 victoires'));
assert(titles(st).includes('Le plus de victoires'), '2 victoires : affiché');
assert(!titles(st).includes('Le plus de KO'), 'aucun KO : sauté');
assert.strictEqual(JSON.stringify(st.find(x => x[0] === 'Affluence moyenne').slice(1)), JSON.stringify(['12 joueurs', 'par manche, 14 au record']));
const am2 = P('a', 'Amandine', { wins: 1 }), ju2 = P('j', 'Justine', { wins: 2 });
win(am2, 't3'); win(ju2, 't1', 't2');
st = homeStatList({ list: [am2, ju2], done });
assert(!titles(st).includes('Série en cours'), 'une seule victoire de suite : pas de série');

// KO : plus de deux joueurs à égalité, pas de gagnant
const k = n => P(n, n, { kos: 3 });
assert(!titles(homeStatList({ list: [k('A'), k('B'), k('C')], done })).includes('Le plus de KO'));
assert(titles(homeStatList({ list: [k('A'), P('B', 'B', { kos: 1 })], done })).includes('Le plus de KO'));
// Un seul tournoi joué : pas d'affluence
assert(!titles(homeStatList({ list: [am], done: [T('t1', 9)] })).includes('Affluence moyenne'));

// Nom écrit sans danger
const evil = P('e', '<img src=x>', { kos: 4 });
assert(!JSON.stringify(homeStatList({ list: [evil], done })).includes('<img'));

// Écrans : manche prévue d'abord, puis vainqueur, podium, statistique ; sans saison, juste l'écran donné
const next = ['Dans 3 jours', '20 h', 'Manche 5'], lw = ['Dernier vainqueur', 'Amandine', 'Manche 4'];
const r = { s: { id: 'x', name: 'Fin Décembre', closed: false }, st: { list: [{ ...am, rank: 1, points: 16 }, { ...ju, rank: 1, points: 16 }, P('z', 'Arnaud', { rank: 3, points: 14 })], done } };
let h = homeFelt(next, lw, r);
const order = [...h.matchAll(/<div class="sl[^"]*">.*?<span>(.*?)<\/span>/g)].map(m => m[1]);
assert.strictEqual(order.slice(0, 2).join('|'), 'Dans 3 jours|Dernier vainqueur');
assert(h.includes('class="sl on"') && h.indexOf('class="sl on"') < h.indexOf('Dernier vainqueur'));
assert(h.includes('Podium de Fin Décembre') && h.includes('<i>1</i><b>Amandine') && h.includes('<i>1</i><b>Justine') && h.includes('<i>3</i><b>Arnaud'), 'ex aequo : 1, 1, 3');
assert(h.includes('sl sl-stat') && h.includes('a-dots'));
// Sans tournoi prévu, le premier écran est déjà le dernier vainqueur : pas de doublon
h = homeFelt(lw, lw, r);
assert.strictEqual((h.match(/Dernier vainqueur/g) || []).length, 1);
// Saison close : titre final. Sans saison ou sans manche jouée : pas de podium. Un seul écran : pas de points.
assert(homeFelt(lw, lw, { ...r, s: { ...r.s, closed: true } }).includes('Podium final de Fin Décembre'));
h = homeFelt(lw, lw, null);
assert(!h.includes('Podium') && !h.includes('a-dots'));
assert(!homeFelt(lw, lw, { ...r, st: { ...r.st, done: [] } }).includes('Podium'));
assert.strictEqual(homeFelt(null, null, null), '');
console.log('hometable OK');
