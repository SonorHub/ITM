/* Test de l'écran de fin : le dernier soir de la saison, rien ne doit désigner le champion ; sans lots de soirée, les points prennent leur place.
   Lancer :  node test/fin.test.js   (rien à installer) */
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
vm.runInContext(src + '\n;globalThis.__t = { defaultState, endResult, winnerLine, seasonChampHtml, seasonRankHtml, seasonImage, extraRound, shareExtraLines, writeIndex, tKey, metaOf, use: s => { S = s; } };', ctx);
const { defaultState, endResult, winnerLine, seasonChampHtml, seasonRankHtml, seasonImage, extraRound, shareExtraLines, writeIndex, tKey, metaOf, use } = ctx.__t;

let n = 0;
function night(order) {
  const t = defaultState(); t.id = 't' + ++n; t.seasonId = 's'; t.createdAt = n; t.clock.elapsed = 1000; t.payout.freeroll = true;
  t.entrants = order.map((name, i) => ({ id: name, pid: name, name, rebuys: 0, addons: 0, reentries: 0, eliminated: i > 0, elimOrder: i ? order.length - i : null, table: null, seat: null }));
  return t;
}
// Trois manches, D remonte à la dernière
function result(planned) {
  Object.keys(mem).forEach(k => delete mem[k]); n = 0;
  const all = [night(['A', 'B', 'C', 'D']), night(['A', 'B', 'C', 'D']), night(['D', 'C', 'B', 'A'])];
  all.forEach(t => { mem[tKey(t.id)] = JSON.stringify(t); });
  writeIndex(all.map(metaOf));
  mem['chipclock.seasons.v1'] = JSON.stringify([{ id: 's', name: 'S', scoring: { mode: 'custom', custom: '30,6,3,0', participation: 0, ko: 0, itm: 0 }, prizes: { planned, places: 1, lots: ['Coupe'] } }]);
  use(all[2]);
  return endResult();
}

const open = result(8), last = result(3);
assert.strictEqual(open.rank.final, false); assert.strictEqual(last.rank.final, true);
assert.strictEqual(open.rank.round, 3);
assert.deepStrictEqual(Array.from(open.places, p => p.gain), ['+30 pts', '+6 pts', '+3 pts'], 'sans lots de soirée : les points');
assert.ok(/de la saison/.test(winnerLine(open.rank, true)));
assert.strictEqual(winnerLine(last.rank, true), '', 'dernier soir, sans lots : ni rang ni répétition des points');
assert.strictEqual(winnerLine(last.rank, false), '+30 pts ce soir');
assert.ok(open.stats.some(s => /remontée|chute/.test(s.label)));
assert.ok(!last.stats.some(s => /remontée|chute/.test(s.label)), 'dernier soir : ni remontée ni chute');
assert.strictEqual(shareExtraLines(last).length, 0);

const champ = seasonChampHtml(last.rank);
assert.ok(/Champion de la saison/.test(champ) && champ.includes('Coupe') && champ.includes('60 pts, 2 victoires'), 'champion : lot, points et victoires');
const exAequoHtml = seasonChampHtml({ name: 'S', rows: ['A', 'B'].map(name => ({ name, pos: 1, tied: true, points: 5, wins: 1, lot: 'Lot à départager' })) });
assert.ok(/Champions de la saison, ex aequo/.test(exAequoHtml) && exAequoHtml.includes('5 pts chacun') && !exAequoHtml.includes('ch-next'));

const rounds = ['done', 'live', 'new'].map(status => ({ seasonId: 's', status }));
const plan = planned => extraRound({ id: 's', prizes: { planned } }, rounds);
assert.deepStrictEqual([plan(0), plan(3), plan(2), plan(1)], [0, 0, 3, 3], 'manche en trop : demandée dès que les manches prévues sont jouées ou en cours');

const finalHtml = seasonRankHtml(last.rank);
assert.ok(['A', 'B', 'C', 'D'].every(name => finalHtml.includes(`<b>${name}</b>`)) && finalHtml.includes('Coupe'), 'classement final : tous les joueurs et les lots');
const img = seasonImage(last.rank);
assert.strictEqual(img.rows.length, 4); assert.deepStrictEqual(Array.from(img.next, p => p.name), ['D', 'B']);
assert.ok(img.felt.some(l => l[0] === 'A') && img.felt.some(l => l[0] === 'Coupe'), 'image de saison : champion et lot');

console.log('OK : points à la place des lots, dernier soir sans rang, remontée ni chute ; écran du champion.');
