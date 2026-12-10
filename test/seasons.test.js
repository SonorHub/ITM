/* Page Saisons : la saison la plus proche en grand avec son tableau, puis les autres en cours, à venir et terminées.
   Lancer :  node test/seasons.test.js   (rien à installer) */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

let src = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
src = src.slice(0, src.lastIndexOf('(function init() {'));
src = src.replace('const askConfirm = ', 'let askConfirm = ');   // pour répondre « oui » à la place de l'organisateur
const stub = () => new Proxy(function () { }, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub() });
const mem = {}, els = { '#groupChips': {}, '#seasonSections': {}, '#btnSeasonNew': {}, '#seasonOther': {} };
const ctx = {
  localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } },
  document: { querySelector: q => els[q] || null, querySelectorAll: () => [], getElementById: () => null, addEventListener() { }, createElement: stub, body: stub(), documentElement: stub() },
  location: { search: '', href: 'http://localhost/' }, navigator: { language: 'fr-FR' }, speechSynthesis: undefined,
  setTimeout, clearTimeout, setInterval: () => 0, console, Intl, Date, Math, JSON, URLSearchParams, URL, Blob,
};
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__t = { defaultState, renderSeasonList, writeSeasons, writeIndex, tKey, metaOf, readSeasons, seasonTick, seasonPageHtml, seasonStandings, rangeRounds, bindCalDrag, miniCals, otherNights, startSeasonNow, shownNights, cfgDatesHtml, calEffects, followingShifts, latestSeason, returnShifts, withSkips, toggleSkip };', ctx);
const { defaultState, renderSeasonList, writeSeasons, writeIndex, tKey, metaOf, readSeasons, seasonTick, seasonPageHtml, seasonStandings, rangeRounds, bindCalDrag, miniCals, otherNights, startSeasonNow, shownNights, cfgDatesHtml, calEffects, followingShifts, latestSeason, returnShifts, withSkips, toggleSkip } = ctx.__t;

const list = [];
// Manche terminée : names dans l'ordre d'arrivée
const round = (seasonId, day, names) => {
  const t = defaultState(); t.id = t.name = seasonId + day; t.seasonId = seasonId; t.seasonDate = day;
  t.entrants = names.map((name, i) => ({ id: name, name, rebuys: 0, addons: 0, reentries: 0, eliminated: i > 0, out: i ? names.length - i : 0 }));
  mem[tKey(t.id)] = JSON.stringify(t); list.push(metaOf(t));
};
const season = (id, over) => ({ id, name: id, createdAt: 1, ...over });
const show = seasons => { writeSeasons(seasons); writeIndex(list); renderSeasonList(); return els['#seasonSections'].innerHTML; };
const count = (h, w) => h.split(w).length - 1;

assert.ok(show([]).includes('Aucune saison') && els['#btnSeasonNew'].hidden, 'club vide');

for (let i = 1; i <= 8; i++) round('longue', `2026-0${i}-10`, ['Ana', 'Bob', 'Cat', 'Dan']);
round('finie', '2025-03-01', ['Eve', 'Fay']);
const h = show([
  season('longue', { prizes: { planned: 10, places: 2, lots: ['Mallette', 'Cartes'] }, scoring: { bestN: 3 } }),
  season('plus-tard', { upcoming: true, schedule: { weekday: 2, start: '2099-01-06' } }),
  season('finie', { closed: true }),
]);
assert.ok(h.includes('8 manches jouées sur 10') && h.includes('Lancer la manche 9'));
assert.strictEqual(count(h, '<th class="rd'), 6, 'six manches au plus');
assert.ok(h.includes('Manches 5 à 10 affichées, sur 10') && h.includes('Seuls les 3 meilleurs') && h.includes('class="rd hors"'));
assert.ok(h.includes('<small>Mallette</small>') && h.includes('class="coupe"') && h.includes('d’un lot'), 'lots et filet');
assert.ok(h.indexOf('À venir') < h.indexOf('Terminées') && h.includes('<b>Eve</b>'));
assert.strictEqual(count(h, 'btn primary'), 1, 'un seul bouton doré');
assert.strictEqual(els['#btnSeasonNew'].className, 'btn ghost');
assert.ok(els['#seasonOther'].innerHTML.includes('année 2025'), 'année jouée, pas année de création');

// Manche en trop, et ex aequo parfaits sur une place à lot
round('trop', '2026-01-01', ['Ana', 'Bob']); round('trop', '2026-01-08', ['Bob', 'Ana']); round('trop', '2026-01-15', ['Cat', 'Dan']);
const t = show([season('trop', { keepOpen: true, prizes: { planned: 2, places: 2, lots: ['A', 'B'] } })]);
assert.ok(t.includes('3 manches jouées, 2 prévues') && t.includes('Lancer la manche 4') && t.includes('à départager'));

// Sans nombre de manches ni manche jouée
const v = show([season('neuve', {})]);
assert.ok(v.includes('0 manche jouée.') && v.includes('après la première manche') && !v.includes('class="s-rail'));
// Manche en cours, commencée à une date déjà passée : on la reprend, sa colonne garde sa date
round('direct', '2026-01-01', ['Ana', 'Bob']);
const d = defaultState(); d.id = d.name = 'live'; d.seasonId = 'direct'; d.seasonDate = '2026-01-08'; d.clock.elapsed = 1000;
d.entrants = ['Ana', 'Bob'].map(name => ({ id: name, name, rebuys: 0, addons: 0, reentries: 0 }));
mem[tKey(d.id)] = JSON.stringify(d); list.push(metaOf(d));
const l = show([season('direct', { prizes: { planned: 3 } })]);
assert.ok(l.includes('Manche en cours') && l.includes('Reprendre la manche 2') && l.includes('8 janv.<small>en cours'));

// La saison remplacée va au bout de son calendrier ; calendrier passé, une manche jamais jouée ne la retient pas
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv'); };
const cal = start => ({ weekday: new Date(start + 'T12:00').getDay(), start, skipped: [] });
const pair = old => {
  writeSeasons([season('vieille', old), season('neuve2', { upcoming: true, follows: 'vieille', schedule: cal(day(0)) })]);
  writeIndex(list); seasonTick(false); return readSeasons();
};
let [a, b] = pair({ schedule: cal(day(-7)), prizes: { planned: 4 } });
assert.ok(!a.closed && a.replaced && !b.upcoming, 'il lui reste des dates : elle continue');
writeSeasons([{ ...a, schedule: cal(day(-70)) }, b]); seasonTick(false);
assert.ok(readSeasons()[0].closed, 'calendrier passé : elle se termine');
assert.ok(pair({ schedule: cal(day(-70)), prizes: { planned: 4 } })[0].closed, 'plus de date : terminée comme avant');
assert.ok(pair({})[0].closed, 'sans calendrier : terminée comme avant');

// Page d'une saison
const page = (s, others = [], narrow = false) => { writeSeasons([s, ...others]); writeIndex(list); return seasonPageHtml(s, seasonStandings(s), narrow); };
const cur = page(season('longue', { schedule: cal(day(0)), prizes: { planned: 20, places: 2, lots: ['Mallette', 'Cartes'] } }), [season('autre', { schedule: cal(day(7)), prizes: { planned: 2 } })]);
assert.strictEqual((cur.head + cur.body).split('btn primary').length - 1, 1, 'un seul bouton doré');
assert.strictEqual(count(cur.body, '<th class="rd'), 20, 'toutes les manches');
assert.ok(cur.head.includes('Lancer la manche') && cur.body.includes('class="defile"') && cur.body.includes('2 manches tombent') && cur.body.includes('Mallette'));
assert.ok(!page(season('longue', { schedule: cal(day(0)), prizes: { planned: 20 } }), [season('finie2', { closed: true, schedule: cal(day(7)), prizes: { planned: 2 } })]).body.includes('s-alerte'), 'saison terminée : pas d’alerte');
const soon2 = start => page(season('s', { upcoming: true, schedule: cal(start), prizes: { planned: 3 } }), [season('Toast', { schedule: cal(day(0)), prizes: { planned: 3 } })]).body;
assert.ok(soon2(day(7)).includes('continue jusqu') && !soon2(day(70)).includes('continue jusqu'), 'chevauchement seulement');
assert.ok(page({ id: 'all', virtual: true, name: 'Depuis toujours', match: () => true }).head.includes('data-sp="share"'), 'partage depuis toujours');
const end = page(season('finie', { closed: true }));
assert.ok(end.head.includes('class="s-champ"') && end.head.includes('remporte la saison') && end.head.includes('Partager le classement'));
// Glissé sur le calendrier : une manche par semaine, les dates sautées ne comptent pas
assert.strictEqual(rangeRounds('2027-01-05', '2027-03-23'), 12);
assert.strictEqual(rangeRounds('2027-01-05', '2027-01-22', ['2027-01-12']), 2);
assert.strictEqual(miniCals('2027-01', [], otherNights('', '')).split('class="mcal-grid"').length - 1, 6, 'six mois');

// Le geste : appui sur un jour, déplacement, relâchement
const doc = {}; let over = null, got = null, down = null;
ctx.document.addEventListener = (k, fn) => { doc[k] = fn; }; ctx.document.removeEventListener = k => { delete doc[k]; };
ctx.document.elementFromPoint = () => over;
const cell = day => { const c = { dataset: { calday: day }, drag: false, closest: () => c, classList: { toggle: (n, on) => { c.drag = on; } } }; return c; };
const cells = ['2027-01-05', '2027-01-07', '2027-01-19'].map(cell);
bindCalDrag({ addEventListener: (k, fn) => { down = fn; }, querySelectorAll: () => cells, contains: () => true }, (a, b) => { got = [a, b]; });
const drag = (from, to, pointerType = 'mouse') => {
  got = null; down({ target: cells[from], pointerType, button: 0, preventDefault() { } });
  if (!doc.pointerup) return got;
  over = cells[to]; doc.pointermove({}); const lit = cells.filter(c => c.drag).length; doc.pointerup();
  assert.ok(cells.every(c => !c.drag) && !doc.pointermove && !doc.pointerup, 'rien ne reste accroché');
  return got && [...got, lit];
};
assert.deepStrictEqual(drag(0, 2), ['2027-01-05', '2027-01-19', 2]);
assert.deepStrictEqual(drag(2, 0), ['2027-01-05', '2027-01-19', 2], 'à l’envers');
assert.strictEqual(drag(0, 1), null, 'moins d’une semaine : rien');
assert.strictEqual(drag(0, 2, 'touch'), null, 'au doigt : on fait défiler');

// Configuration : dates cliquables, « pas jouée », et avertissements avant de changer le calendrier
writeIndex(list);
const cfg = season('c', { schedule: { ...cal(day(-14)), skipped: [day(0)] }, prizes: { planned: 3 } }), dates = shownNights(cfg), chips = cfgDatesHtml(dates, []);
assert.strictEqual(dates.length, 4, 'une date sautée : même nombre de manches, une semaine de plus');
assert.ok(count(chips, 'pas jouée</small>') === 2 && chips.includes('Remettre') && chips.includes('>dernière<'));
assert.strictEqual(count(miniCals(day(-14).slice(0, 7), dates, otherNights('', '')), 'mcal-d mine first missed'), 1);
assert.strictEqual(shownNights(season('c', { schedule: cal(day(0)) })).length, 1, 'sans nombre : pas de dates inventées');
const next = (start, planned) => ({ ...cfg, schedule: cal(start), prizes: { planned } });
assert.ok(calEffects({ ...cfg, upcoming: true }, next(day(-7), 3)).starts && !calEffects(cfg, next(day(7), 3)).text);
const played = { ...cfg, id: 'longue' };   // 8 manches jouées
assert.ok(calEffects(played, { ...next(day(7), 8), id: 'longue' }).ends && !calEffects(played, { ...next(day(7), 12), id: 'longue' }).ends);

// Saisons enchaînées : une date sautée rattrape la suite, jusqu'à la première semaine libre
const tue = (id, start, over) => season(id, { schedule: { weekday: 2, start, skipped: [] }, prizes: { planned: 12 }, upcoming: true, ...over });
const winter = tue('Hiver', '2027-01-05', { upcoming: false });
const chain = [winter, tue('Printemps', '2027-03-30'), tue('Été', '2027-06-22'), tue('Automne', '2027-09-21'), tue('Turbo', '2027-01-05')];
const skipped = { ...winter, schedule: { ...winter.schedule, skipped: ['2027-02-02'] } };
writeIndex([]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(followingShifts(winter, skipped, chain).map(m => [m.name, m.first, m.last]))),
  [['Printemps', '2027-04-06', '2027-06-22'], ['Été', '2027-06-29', '2027-09-14']], 'Automne : une semaine libre la protège ; Turbo est en parallèle');
assert.strictEqual(followingShifts(winter, winter, chain).length, 0);
// Date remise : les saisons décalées reviennent, sauf si elles ont commencé entre-temps
const moved = [tue('Printemps', '2027-04-06'), tue('Été', '2027-06-29')];
assert.deepStrictEqual(JSON.parse(JSON.stringify(returnShifts(winter, ['Printemps', 'Été'], moved).map(m => [m.name, m.first]))), [['Printemps', '2027-03-30'], ['Été', '2027-06-22']]);
assert.strictEqual(returnShifts(winter, ['Printemps'], [{ ...moved[0], upcoming: false }]).length, 0);
const sat = season('Samedi', { schedule: { weekday: 6, start: '2027-01-09', skipped: [] }, prizes: { planned: 3 } });
assert.strictEqual(latestSeason('', 6, [...chain, sat]).name, 'Samedi', 'chaque jour a sa suite');
assert.strictEqual(latestSeason('', '', chain.slice(0, 3)).name, 'Été', 'l’assistant propose la suite de la plus avancée');

// « Démarrer maintenant » suit la même règle que le démarrage automatique
(async () => {
  vm.runInContext('askConfirm = async () => true; renderSeason = renderTournamentSeason = toast = () => { };', ctx);
  const start = async old => {
    writeSeasons([season('vieille', old), season('neuve3', { upcoming: true, follows: 'vieille', schedule: cal(day(30)) })]);
    writeIndex(list); await startSeasonNow('neuve3'); return readSeasons();
  };
  const [x, y] = await start({ schedule: cal(day(-7)), prizes: { planned: 4 } });
  assert.ok(!x.closed && x.replaced && !y.upcoming, 'il lui reste des dates');
  assert.ok((await start({}))[0].closed, 'sans calendrier : terminée');
  // Fermeture du bar (brouillon puis une seule fenêtre) : 4 mardis sautés, 2 manches retirées, la suite décalée de 2 semaines
  const ete = tue('Été27', '2027-06-01', { upcoming: false }), rentree = tue('Rentrée27', '2027-08-24'), shut = ['2027-07-13', '2027-07-20', '2027-07-27', '2027-08-03'];
  writeIndex([]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(followingShifts(ete, withSkips(ete, shut, 2), [ete, rentree]).map(m => [m.first, m.last]))), [['2027-09-07', '2027-11-23']]);
  assert.strictEqual(followingShifts(ete, withSkips(ete, shut, 4), [ete, rentree]).length, 0, '4 manches retirées : la suite ne bouge pas');
  // Le premier clic qui déborde ouvre le brouillon : rien n'est enregistré
  vm.runInContext('currentSeasonId = "Été27"; chooseModal = (t, s, o, cb) => cb(o[0].id);', ctx);
  const draft = () => JSON.parse(JSON.stringify(vm.runInContext('skipDraft', ctx)));
  writeSeasons([ete, rentree]);
  toggleSkip('2027-07-13'); toggleSkip('2027-07-20'); toggleSkip('2027-07-27'); toggleSkip('2027-07-20');
  assert.deepStrictEqual(draft(), { sid: 'Été27', days: ['2027-07-13', '2027-07-27'] });
  assert.deepStrictEqual(readSeasons()[0].schedule.skipped, [], 'brouillon pas enregistré');
  vm.runInContext('skipDraft = null', ctx);
  // Remettre une date de la fermeture : d'abord les deux manches retirées, puis la suite ramenée d'une semaine
  const keep = { closure: shut, fewer: 2, ids: ['Rentrée27'] };
  writeSeasons([{ ...ete, schedule: { ...ete.schedule, skipped: shut, memo: Object.fromEntries(shut.map(d => [d, keep])) }, prizes: { planned: 10 } }, tue('Rentrée27', '2027-09-07')]);
  toggleSkip('2027-07-20');
  let [e1, r1] = readSeasons();
  assert.ok(e1.prizes.planned === 11 && e1.schedule.memo['2027-07-13'].fewer === 1 && !e1.schedule.memo['2027-07-20'] && r1.schedule.start === '2027-09-07');
  toggleSkip('2027-08-03'); toggleSkip('2027-07-13');
  [e1, r1] = readSeasons();
  assert.ok(e1.prizes.planned === 12 && r1.schedule.start === '2027-08-31', 'une manche rendue, puis la suite ramenée');
  assert.strictEqual(draft(), null);
  console.log('seasons : OK');
})().catch(e => { console.error(e); process.exit(1); });

