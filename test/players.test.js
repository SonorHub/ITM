/* Lecture d'une liste de joueurs (collée ou CSV) et doublons. Lancer : node test/players.test.js */
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(__dirname + '/../app/app.js', 'utf8');
const part = src.slice(src.indexOf('const cleanName'), src.indexOf('function addPlayers'));
const code = part + src.slice(src.indexOf('function decodeText'), src.indexOf('function exportPlayers'));
const t = vm.runInNewContext(code + '\n({ parseNames, planImport, decodeText, csvName })', { DB: [], TextDecoder });
const names = (x, file) => [...t.parseNames(x, file).names];

assert.deepStrictEqual(names('Paul\r\n\r\n  Marie   Curie \nDupont, Jean'), ['Paul', 'Marie Curie', 'Dupont, Jean'], 'liste collée');
assert.deepStrictEqual(names('Prénom;Nom;E-mail\nJean;Dupont;j@x.fr\nAnne;;a@x.fr', true), ['Jean Dupont', 'Anne'], 'colonnes prénom et nom, e-mail ignoré');
assert.deepStrictEqual(names('Name,Nickname\n"Smith, Bo",Bobby\nAl,', true), ['Bobby', 'Al'], 'pseudo prioritaire, guillemets');
assert.deepStrictEqual(names('Rang;Joueur;Points\n1;Léa;40', true), ['Léa'], 'colonne Joueur');
assert.deepStrictEqual(names('Max\tmax@x.fr'), ['Max'], 'collé depuis un tableur');
const r = t.parseNames('Zoé\npaul@x.fr\n06 12 34 56 78');
assert.strictEqual(r.skipped, 2, 'e-mail et téléphone écartés'); assert.deepStrictEqual([...r.names], ['Zoé']);

const p = t.planImport(['paul', 'Hélène', 'Helene', 'HÉLÈNE'], [{ name: 'Paul' }]);
assert.deepStrictEqual([...p.add], ['Hélène', 'Helene']); assert.deepStrictEqual([...p.dup], ['paul', 'HÉLÈNE']);

const long = 'Jean-Christophe Dupont-Martin';
const q = t.planImport([long, 'Maximilien de la Tour', 'Maximilien de la Tourelle'], [{ name: long }]);
assert.deepStrictEqual([...q.add], ['Maximilien de la Tou'], 'nouveau nom coupé à 20 ; nom long déjà connu non recréé');
assert.strictEqual(q.dup.length, 2); assert.strictEqual(q.cut, 1);

assert.strictEqual(t.decodeText(Uint8Array.from([72, 233])), 'Hé', 'CSV Excel ancien codage');
const odd = ['=1+1', 'Le "Roi"', 'A;B', '@max'];
assert.deepStrictEqual(names(['Nom', ...odd.map(t.csvName)].join('\r\n'), true), odd, 'export puis import : noms identiques');
assert.strictEqual(t.csvName('=1+1')[0], "'", 'pas de formule Excel');
const utf16 = vm.runInNewContext(src.match(/const utf16 = .*/)[0] + ' utf16', { Uint16Array, String });
const back = 'Nom\r\nAdèle 🂡';
assert.strictEqual(t.decodeText(utf16(back).buffer), back, 'fichier exporté relu à l’identique');
// Tri de la page Joueurs : qui n'a rien terminé reste en bas, dans les deux sens
const sortClubRows = vm.runInNewContext(src.slice(src.indexOf('function sortClubRows'), src.indexOf('const clubProfileScope')) + 'sortClubRows', {});
const row = (name, played, sumPlace, wins = 0) => ({ p: { name }, st: { played, sumPlace, wins } });
const order = (key, dir) => sortClubRows([row('Zoé', 0, 0), row('Bob', 2, 10), row('Ana', 2, 4, 1)], key, dir).map(r => r.p.name).join();
assert.strictEqual(order('avg', 1), 'Ana,Bob,Zoé');
assert.strictEqual(order('avg', -1), 'Bob,Ana,Zoé');
assert.strictEqual(order('played', -1), 'Ana,Bob,Zoé', 'à égalité, les victoires');
assert.strictEqual(order('name', -1), 'Zoé,Bob,Ana');
console.log('players : OK');
