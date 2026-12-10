/* Voix en mode automatique : la table finale est annoncée, alors qu'il ne reste qu'une table après le déplacement.
   Lancer :  node test/voice.test.js   (rien à installer) */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

let src = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
src = src.slice(0, src.lastIndexOf('(function init() {'));
const stub = () => new Proxy(function () { }, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub() });
const mem = {}, said = [];
const ctx = {
  localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } },
  document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() { }, createElement: stub, body: stub(), documentElement: stub() },
  location: { search: '', href: 'http://localhost/' }, navigator: { language: 'fr-FR' },
  speechSynthesis: { getVoices: () => [], speak: u => said.push(u.text), cancel() { } }, SpeechSynthesisUtterance: function (text) { this.text = text; },
  setTimeout, clearTimeout, setInterval: () => 0, console, Intl, Date, Math, JSON, URLSearchParams, URL, Blob,
};
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(src, ctx);
const run = code => vm.runInContext(code, ctx);

run(`S = defaultState(); S.clock.running = true;
  S.entrants = ['Ana', 'Bob'].map((name, i) => ({ id: name, name, rebuys: 0, addons: 0, reentries: 0, table: 1, seat: i + 1 }));`);
run(`announceMoves([{ name: 'Ana', table: 1, seat: 1 }], [2])`);
assert.ok(said.length === 1 && said[0].startsWith('Table 2 cassée. Ana'), 'table finale annoncée');
run(`announceMoves([{ name: 'Ana', table: 1, seat: 2 }])`);
assert.strictEqual(said.length, 1, 'simple changement de siège à une table : silence');
run(`voiceMode = 'off'; announceMoves([{ name: 'Ana', table: 1, seat: 1 }], [2])`);
assert.strictEqual(said.length, 1, 'voix coupée : silence');
console.log('voice : OK');
