/* Case « Inscription tardive » : fermée dès le début si décochée, anciens tournois inchangés. Lancer : node test/latereg.test.js */
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(__dirname + '/../app/app.js', 'utf8').split('\r').join('');
const pick = re => src.match(re)[0];
const ctx = { S: null };
vm.runInNewContext([pick(/function levelReachedAt.*/), pick(/function regStatus[\s\S]*?\n}/)].join('\n'), ctx);
const L = { type: 'level' }, P = { type: 'pause' };
const S = (settings, clock) => ({ settings, structure: [L, L, P, L, L], clock: { index: 0, elapsed: 0, ...clock } });

ctx.S = S({ lateReg: false, regUntil: 4 });
assert.strictEqual(ctx.regStatus(), null, 'avant le début : on peut s’inscrire');
ctx.S = S({ lateReg: false, regUntil: 4 }, { elapsed: 1000 });
assert.strictEqual(ctx.regStatus(), 'closed', 'sans inscription tardive : fermé dès que l’horloge tourne');
ctx.S = S({ lateReg: true, regUntil: 2 }, { index: 1, elapsed: 1000 });
assert.strictEqual(ctx.regStatus(), 'last', 'avec inscription tardive : comme avant');
ctx.S = S({ lateReg: true, regUntil: 0 }, { index: 4, elapsed: 1000 });
assert.strictEqual(ctx.regStatus(), null, 'niveau 0 : sans limite');
// un tournoi enregistré avant la case garde son inscription tardive
assert.ok(/s\.settings\.lateReg == null\) r\.settings\.lateReg = true/.test(src), 'normalize : anciens tournois');
console.log('latereg : OK');
