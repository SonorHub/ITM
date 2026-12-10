/* Test des gains : quel que soit le nombre de joueurs, de places payées ou le pas d'arrondi,
   la somme des gains doit être EXACTEMENT égale au prizepool, et personne ne touche plus que la place au-dessus.
   Lancer :  node test/gains.test.js   (rien à installer) */
const fs = require('fs'), path = require('path'), vm = require('vm');

// On charge app.js sans l'interface : tout sauf le démarrage, avec un faux navigateur minimal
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
vm.runInContext(src + '\n;globalThis.__t = { defaultState, normalize, payoutCalc, presetPercents };', ctx);
const { defaultState, payoutCalc, presetPercents } = ctx.__t;

let checks = 0, fails = 0;
const fail = msg => { fails++; if (fails <= 15) console.log('ÉCHEC : ' + msg); };
for (const players of [2, 3, 7, 9, 10, 13, 25, 37, 54, 81, 100]) {
  for (const places of [1, 2, 3, 4, 5, 7, 9, 12]) {
    // plus de places payées que de joueurs : la part des places vides est répartie, la somme tombe quand même juste
    for (const buyin of [5, 10, 12.5, 20, 33]) {
      for (const rounded of [false, true]) {
        for (const roundStep of [1, 5, 10]) {
          const s = defaultState();
          s.entrants = Array.from({ length: players }, (_, i) => ({ id: 'p' + i, name: 'J' + i, rebuys: i % 3 === 0 ? 1 : 0, addons: 0 }));
          s.settings.rebuysOn = true;
          Object.assign(s.payout, { places, buyin, rebuyCost: buyin, percents: presetPercents(places), rounded, roundStep, fee: players % 2 ? 1 : 0 });
          const c = payoutCalc(s), total = c.final.reduce((a, b) => a + b, 0);
          const label = `${players} joueurs, ${places} places, ${buyin} €, arrondi ${rounded ? roundStep + ' €' : 'non'}`;
          checks++;
          if (c.sumPct === 100 && total !== c.P) fail(`${label} : gains ${total / 100} € ≠ prizepool ${c.P / 100} €`);
          if (c.final.some(x => x < 0 || !Number.isInteger(x))) fail(`${label} : gain négatif ou pas en centimes (${c.final})`);
          if (c.final.some((x, i) => i > 0 && x > c.final[i - 1])) fail(`${label} : une place touche plus que celle du dessus (${c.final})`);
        }
      }
    }
  }
}
console.log(fails ? `${fails} problème(s) sur ${checks} cas` : `OK : ${checks} cas vérifiés, les gains tombent toujours juste`);
process.exit(fails ? 1 : 0);
