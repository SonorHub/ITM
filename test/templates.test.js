/* Écran Modèles : contenu d'une ligne (modèle ITM et modèle enregistré), nom échappé.
   Lancer :  node test/templates.test.js */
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
vm.runInContext(src + ';globalThis.__t = { tplLine, tplRow, tplNameFor, BUILTIN_TEMPLATES };', ctx);
const { tplLine, tplRow, tplNameFor, BUILTIN_TEMPLATES } = ctx.__t;

BUILTIN_TEMPLATES.forEach(b => { const x = tplLine({ spec: b }); assert(x.fmt && x.stack && x.players && x.dur && x.min > 0, b.key); });
assert.strictEqual(tplLine({ spec: BUILTIN_TEMPLATES.find(b => b.key === 'recaves') }).fmt, 'Rebuy + addon');

const mine = { id: 'a', name: '<img src=x>', updatedAt: Date.now(), data: {
  settings: { startStack: 8000, rebuysOn: true }, payout: { places: 1 },
  structure: [{ type: 'level', min: 15 }, { type: 'pause', min: 10 }, { type: 'level', min: 15 }] } };
const x = tplLine(mine);
assert.deepStrictEqual([x.fmt, x.players, x.dur, x.min], ['Rebuy', '—', '0 h 40', 15]);
assert(x.desc.startsWith('1 place payée'));
assert(!tplRow(mine).includes('<img'), 'nom non échappé');
assert.strictEqual(tplLine({ ...mine, data: { ...mine.data, dur: '4 h 30' } }).dur, '4 h 30', 'une copie garde la durée de l’original');
const o = { name: 'Club Freezeout 20K', rebuy: false, reentry: false, addon: false };
assert.strictEqual(tplNameFor(o, o), 'Club Freezeout 20K');
assert.strictEqual(tplNameFor(o, { ...o, rebuy: true, addon: true }), 'Club Rebuy 20K');
assert.strictEqual(tplNameFor(o, { ...o, reentry: true }), 'Club Re-entry 20K');
assert.strictEqual(tplNameFor({ ...o, name: 'Rebuy 10K', rebuy: true }, o), 'Freezeout 10K');
console.log('OK modèles');
