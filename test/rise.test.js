/* Générateur manuel : montée des blindes au choix. Lancer : node test/rise.test.js */
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(__dirname + '/../app/app.js', 'utf8').split('\r').join('');
const pick = re => src.match(re)[0];
const code = [pick(/const BASE_LEVELS = [\s\S]*?\];/), pick(/const NICE = [\s\S]*?\];/), pick(/const LADDER = [\s\S]*?\];/),
  src.slice(src.indexOf('function niceRound'), src.indexOf('function generateStructure')),
  pick(/function generateStructure[\s\S]*?\n}/),
  pick(/function nearestNice[\s\S]*?\n}/)].join('\n');
const gen = vm.runInNewContext(code + '\ngenerateStructure', { uid: () => 'x' });
const sbs = rise => [...gen({ sbStart: 25, minutes: 20, levels: 20, breakEvery: 0, rise }, false)].map(l => l.sb);

assert.deepStrictEqual(sbs(0), sbs(undefined), 'sans réglage : progression standard inchangée');
for (const r of [5, 25, 50, 100]) { const s = sbs(r); assert.ok(s[0] === 25 && s.every((v, i) => !i || v > s[i - 1]), 'toujours croissant ' + r); }
assert.ok(sbs(50)[8] > sbs(25)[8], 'une hausse plus forte monte plus vite');
// jetons : un niveau en double est retiré, les durées ne s'additionnent pas
const fit = vm.runInNewContext(pick(/const roundChip = .*/) + '\n' + pick(/function fitStructureToChips[\s\S]*?\n}/) + '\nfitStructureToChips', {});
const fitted = fit([[25, 50], [50, 100], [100, 200], [200, 400]].map(([sb, bb]) => ({ type: 'level', min: 12, sb, bb, ante: 0 })), 100);
assert.deepStrictEqual([...fitted].map(l => [l.sb, l.min]), [[100, 12], [200, 12]]);
console.log('rise : OK');
