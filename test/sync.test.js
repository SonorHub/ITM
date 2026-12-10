// Règle de reprise/envoi par case, et comparaison indépendante de l'ordre des clés (jsonb)
const assert = require('assert'), { canon, hash, decide, clockSum, decideClock, sideLines, otherDiffs } = require('../app/sync.js');
assert.strictEqual(hash(canon({ a: 1, b: [1, { y: 2, x: 3 }] })), hash(canon({ b: [1, { x: 3, y: 2 }], a: 1 })));
assert.notStrictEqual(hash(canon({ a: 1 })), hash(canon({ a: 2 })));
const A = 'ø';
// local, en ligne, base : (nouveau local, ancien en ligne=base) → envoi
assert.strictEqual(decide('L2', 'L1', 'L1'), 'up');         // j'ai modifié, en ligne inchangé
assert.strictEqual(decide('L1', 'C2', 'L1'), 'down');       // en ligne modifié ailleurs
assert.strictEqual(decide('L2', 'C2', 'L1'), 'clash');      // les deux ont changé
assert.strictEqual(decide('L1', 'L1', 'L0'), 'same');
assert.strictEqual(decide('L1', A, A), 'up');               // nouveau tournoi ici
assert.strictEqual(decide(A, 'C1', A), 'down');             // nouveau tournoi venu d'ailleurs
assert.strictEqual(decide(A, 'C1', 'C1'), 'up');            // supprimé ici → suppression envoyée
assert.strictEqual(decide('L1', 'L2', A), 'clash');         // premier appareil connecté, deux versions
// horloge : passer seule au niveau suivant n'est pas un geste ; une pause faite ailleurs au même moment l'emporte
const st = [{ min: 10 }, { min: 20 }], ck = (index, running, remaining, savedAt) => clockSum({ structure: st, clock: { index, running, remaining, savedAt } });
const b0 = ck(0, true, 60000, 0), rolled = ck(1, true, 1199000, 61000), paused = ck(0, false, 1000, 59000);
assert.strictEqual(decideClock(rolled, b0, b0), 'same');
assert.strictEqual(decideClock(rolled, paused, b0), 'down');
assert.strictEqual(decideClock(ck(1, true, 1200000, 30000), b0, b0), 'up');   // « niveau suivant » à la main : un geste
// résumé d'un conflit
global.T = fr => fr;
const e = (id, o) => ({ id, pid: 'p' + id, name: 'J' + id, rebuys: 0, eliminated: false, ...o }), v1 = { entrants: [e(1, { eliminated: true }), e(2), e(3)] }, v2 = { entrants: [e(1), e(2, { rebuys: 1 })], name: 'x' };
assert.deepStrictEqual(sideLines(v1, v2), ['Inscrits : 3, encore en jeu : 2', 'Inscrits seulement ici : J3', 'Éliminés seulement ici : J1']);
assert.deepStrictEqual(sideLines(v2, v1), ['Inscrits : 2, encore en jeu : 2', 'Recaves, add-ons ou re-entries en plus : J2']);
assert.deepStrictEqual(sideLines(null, v1), ['Supprimé']); assert.ok(otherDiffs(v1, v2).includes('nom')); assert.deepStrictEqual(otherDiffs(null, v1), []);
assert.deepStrictEqual(sideLines([{ id: 1, name: 'A' }], [{ id: 2, name: 'B' }]), ['Nombre : 1', 'Seulement ici : A']);
console.log('sync : OK');
