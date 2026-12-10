/* Color-up notés dans les pauses. Lancer : node test/colorup.test.js */
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(__dirname + '/../app/app.js', 'utf8');
const code = src.slice(src.indexOf('function colorUpNotes'), src.indexOf('function writeColorUps'));
const colorUpNotes = vm.runInNewContext(code + ' colorUpNotes', { T: fr => fr, fmtChips: String, Map });

const L = id => ({ id, type: 'level' }), P = (id, note) => ({ id, type: 'pause', note });
const s = [L('l1'), P('p0'), L('l2'), L('l3'), P('p1', 'Pizzas'), L('l4'), P('p2', 'Color-up : retirer les 5 (échange contre des 25)'), L('l5')];
const r = colorUpNotes(s, [{ d: 25, to: 100, level: 3, after: 'l2' }, { d: 100, to: 500, level: 6, after: 'l5' }]);
assert.strictEqual(r.notes.get('p1'), 'Pizzas · Color-up : retirer les 25 (échange contre des 100)', 'première pause après le dernier niveau utile, note gardée');
assert.strictEqual(r.notes.get('p2'), '', 'ancien color-up retiré');
assert.ok(!r.notes.has('p0'), 'jamais une pause plus tôt');
assert.strictEqual(r.missed.length, 1, 'aucune pause après : signalé');
assert.strictEqual(r.written, 1);

s[4].note = r.notes.get('p1'); s[6].note = '';
assert.strictEqual(colorUpNotes(s, [{ d: 25, to: 100, level: 3, after: 'l2' }]).notes.size, 0, 'second clic : rien ne double');

s[4].note = 'x'.repeat(60);
const long = colorUpNotes(s, [{ d: 25, to: 100, level: 3, after: 'l2' }]);
assert.strictEqual(long.tooLong.length, 1, 'note limitée à 80 caractères'); assert.strictEqual(long.notes.size, 0);
console.log('colorup : OK');
