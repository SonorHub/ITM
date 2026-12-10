// Scénarios de sync.js avec une fausse base en ligne et un faux navigateur : envoi, reprise en direct, suppression, deux versions, horloge
const assert = require('assert'), vm = require('vm'), fs = require('fs');
(async () => {
  const store = new Map(), rows = [], pushes = [], ls = {
    getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k),
    get length() { return store.size; }, key: i => [...store.keys()][i] };
  const doc = { _h: {}, visibilityState: 'visible', activeElement: { tagName: 'BODY' }, getElementById: () => null, querySelector: () => null, addEventListener: (n, f) => doc._h[n] = f, head: { appendChild() {} } };
  let intervalFn, bell, line, lists = 0, authCb, applied = 0;
  let ahead = 0, rpcErr = null, gone = false, outs = 0; const rpcs = [];   // ahead = avance du serveur sur cet appareil
  const win = { supabase: { createClient: () => ({
      from: () => { let cols, inK; const o = { select(c) { cols = c; if (c === 'cle,modifie_le') lists++; return o; }, in(_c, k) { inK = k; return o; },
        then(res) { res({ data: rows.filter(r => !inK || inK.includes(r.cle)).map(r => Object.fromEntries(cols.split(',').map(c => [c, r[c]]))), error: null }); },
        upsert(rs) { rs.forEach(n => { pushes.push(n.cle); const i = rows.findIndex(r => r.cle === n.cle); if (i < 0) rows.push({ ...n }); else rows[i] = { ...n }; }); return Promise.resolve({ error: null }); } }; return o; },
      rpc: async f => { rpcs.push(f); if (f === 'supprimer_compte' && !rpcErr) rows.length = 0; return rpcErr ? { data: null, error: rpcErr } : { data: new Date(Date.now() + ahead).toISOString(), error: null }; },
      removeAllChannels: async () => {}, realtime: { setAuth: async () => {} },
      channel: () => { const c = { on(_t, _f, cb) { bell = cb; return c; }, subscribe(cb) { line = cb; cb('SUBSCRIBED'); return c; } }; return c; },
      auth: { onAuthStateChange: f => { authCb = f; }, signOut: async () => { outs++; authCb('SIGNED_OUT', null); }, getUser: async () => ({ error: gone ? { status: 403 } : null }) } }) },
    addEventListener: (n, f) => { win._h[n] = f; }, removeEventListener() {}, _h: {} };
  let jump = 0;   // l'heure de l'appareil change de jump ms
  const ctx = { DISPLAY: false, S: { clock: {} }, T: fr => fr, toast() {}, esc: s => s, $: () => ({}), qqDialog: async () => true, localStorage: ls,
    applyRemote: () => applied++, rebuildIndex() {},
    document: doc, window: win, navigator: { onLine: true }, location: { hash: '', search: '', pathname: '/', origin: 'http://x', reload() { throw new Error('rechargement interdit'); } },
    history: { replaceState() {} }, setInterval: f => { intervalFn = f; }, setTimeout, JSON, Date, performance: { now: () => performance.now() - jump }, Object, Map, Set, Promise, Math, console, module: undefined };
  ls.setItem('sb-x-auth-token', '{}');   // jeton présent : sync.js démarre tout de suite
  vm.runInNewContext(fs.readFileSync(__dirname + '/../app/sync.js', 'utf8'), ctx);
  const wait = () => new Promise(r => setTimeout(r, 20)), flush = async () => { for (let i = 0; i < 6; i++) await wait(); };
  const K = 'chipclock.t.a', cloud = () => rows.find(r => r.cle === K), mine = () => JSON.parse(ls.getItem(K));
  const clk = (o = {}) => ({ index: 0, running: false, remaining: 600000, savedAt: 1, elapsed: 0, ...o });
  const T = (name, players, clock) => ({ name, players, clock });
  let dt = 0; const other = (v) => { const r = { user_id: 'u', cle: K, valeur: v, modifie_le: new Date(Date.now() + (dt += 5000)).toISOString() }; const i = rows.findIndex(x => x.cle === K); if (i < 0) rows.push(r); else rows[i] = r; };
  const set = v => ls.setItem(K, JSON.stringify(v));
  const tick = async () => { doc._h.visibilitychange(); await flush(); };   // retour sur l'onglet = vérification immédiate
  const nPush = () => pushes.length;

  // A. connexion avec un tournoi local, rien en ligne → envoyé
  set(T('t', [], clk())); ls.setItem('chipclock.current.v2', 'a');
  win._h.online(); await flush();   // le réseau « revient » : sync.js démarre
  authCb('SIGNED_IN', { user: { id: 'u', email: 'a@b.c' } }); await flush();
  assert.deepStrictEqual(cloud().valeur.players, [], 'A : envoi à la connexion');

  // B. modifié ailleurs pendant une saisie → retenu ; saisie finie → repris, sans rechargement
  other(T('t', ['Claude'], clk())); doc.activeElement = { tagName: 'INPUT' }; await tick();
  assert.strictEqual(applied, 0, 'B : rien pendant la saisie'); assert.deepStrictEqual(mine().players, []);
  doc.activeElement = { tagName: 'BODY' }; await tick();
  assert.deepStrictEqual(mine().players, ['Claude'], 'B : repris en direct'); assert.ok(applied >= 1);

  // C. horloge qui tourne ici : elle avance seule, rien n'est envoyé ; un joueur ajouté ailleurs arrive quand même, sans toucher à l'horloge d'ici
  set(T('t', ['Claude'], clk({ running: true, remaining: 500000, savedAt: 1000000 }))); await tick();   // geste « lancer l'horloge » : envoyé
  const after = nPush();
  set(T('t', ['Claude'], clk({ running: true, remaining: 490000, savedAt: 1010000, elapsed: 10000 }))); await tick(); await tick();
  assert.strictEqual(nPush(), after, 'C : une horloge qui avance seule n\'envoie rien');
  other(T('t', ['Claude', 'Jo'], cloud().valeur.clock)); applied = 0; await tick();
  assert.deepStrictEqual(mine().players, ['Claude', 'Jo'], 'C : joueur reçu horloge en marche');
  assert.strictEqual(mine().clock.running, true); assert.strictEqual(mine().clock.remaining, 490000, 'C : horloge d\'ici intacte'); assert.ok(applied >= 1);

  // D. mise en pause depuis l'autre appareil → reprise en direct
  other(T('t', ['Claude', 'Jo'], clk({ running: false, remaining: 480000, savedAt: 1020000, elapsed: 20000 }))); await tick();
  assert.strictEqual(mine().clock.running, false, 'D : pause reçue');

  // E. un joueur ajouté ici, l'horloge relancée ailleurs : les deux se combinent
  set(T('t', ['Claude', 'Jo', 'Lu'], mine().clock)); other(T('t', ['Claude', 'Jo'], clk({ running: true, remaining: 470000, savedAt: 1030000 })));
  await tick(); await tick();
  assert.deepStrictEqual(mine().players, ['Claude', 'Jo', 'Lu'], 'E : mon joueur gardé'); assert.strictEqual(mine().clock.running, true, 'E : horloge de l\'autre reprise');
  assert.deepStrictEqual(cloud().valeur.players, ['Claude', 'Jo', 'Lu'], 'E : combinaison envoyée'); assert.strictEqual(cloud().valeur.clock.running, true);

  // F. même liste de joueurs modifiée des deux côtés → on demande, rien n'est écrasé
  set(T('t', ['Claude', 'Jo', 'Lu', 'Mo'], mine().clock)); other(T('t', ['Claude', 'Jo', 'Lu', 'Zoé'], cloud().valeur.clock));
  await tick(); await tick();
  assert.deepStrictEqual(mine().players, ['Claude', 'Jo', 'Lu', 'Mo'], 'F : copie locale gardée'); assert.deepStrictEqual(cloud().valeur.players, ['Claude', 'Jo', 'Lu', 'Zoé'], 'F : copie en ligne gardée');
  // résolution : garder cet appareil (on rejoue le clic via le gestionnaire du document)
  // d'abord : pendant le conflit, l'horloge reste commune dans les deux sens, et le conflit reste entier
  set(T('t', mine().players, clk({ remaining: 111000 }))); await tick(); await tick();
  assert.strictEqual(cloud().valeur.clock.remaining, 111000, 'F : mon geste d\'horloge part'); assert.deepStrictEqual(cloud().valeur.players, ['Claude', 'Jo', 'Lu', 'Zoé'], 'F : le reste en ligne intact');
  other(T('t', cloud().valeur.players, clk({ remaining: 99000 }))); await tick(); await tick();
  assert.strictEqual(mine().clock.remaining, 99000, 'F : horloge reçue'); assert.deepStrictEqual(mine().players, ['Claude', 'Jo', 'Lu', 'Mo'], 'F : joueurs d\'ici intacts');
  const click = side => doc._h.click({ target: { id: '', closest: () => ({ dataset: { clash: side, k: K } }) } });
  click('local'); await flush();
  assert.deepStrictEqual(cloud().valeur.players, ['Claude', 'Jo', 'Lu', 'Mo'], 'F : choix appliqué');

  // H. pendant une saisie : la pause venue d'ailleurs s'applique tout de suite, les joueurs attendent la fin de la saisie
  set(T('t', ['Claude'], clk({ running: true, remaining: 400000, savedAt: 2000000 }))); await tick();
  doc.activeElement = { tagName: 'INPUT', id: 'regName', value: 'Te' };
  other(T('t', ['Claude', 'Jo'], clk({ remaining: 390000 }))); await tick();
  assert.strictEqual(mine().clock.running, false, 'H : pause reçue pendant la saisie'); assert.deepStrictEqual(mine().players, ['Claude'], 'H : joueurs retenus');
  const h = nPush(); await tick(); assert.strictEqual(nPush(), h, 'H : rien renvoyé par-dessus');
  doc.activeElement.value = ''; await tick();   // curseur resté dans le champ vide : ce n'est plus une saisie
  assert.deepStrictEqual(mine().players, ['Claude', 'Jo'], 'H : joueurs reçus, champ vide'); assert.strictEqual(mine().clock.running, false);
  doc.activeElement = { tagName: 'BODY' };

  // G. suppression ici → ligne « supprimé » ; puis suppression venue d'ailleurs → supprimée ici
  ls.removeItem(K); await tick(); assert.strictEqual(cloud().valeur, null, 'G : suppression envoyée');
  set(T('t2', [], clk())); await tick(); assert.strictEqual(cloud().valeur.name, 't2');
  other(null); applied = 0; await tick();
  assert.strictEqual(ls.getItem(K), null, 'G : suppression reprise'); assert.ok(applied >= 1);

  // I. sonnette : un changement ailleurs arrive sans attendre ; l'écho de mon envoi et le passage régulier ne demandent rien ; un geste ici part tout de suite
  set(T('t3', [], clk())); await tick();
  let n = lists; intervalFn(); await flush(); assert.strictEqual(lists, n + 1, 'I : sonnette jamais entendue, passage toutes les 4 s');
  bell({ new: cloud() }); await flush(); assert.strictEqual(lists, n + 1, 'I : écho ignoré');
  intervalFn(); await flush(); assert.strictEqual(lists, n + 1, 'I : sonnette active, passage espacé');
  other(T('t3', ['Zoé'], clk())); bell({ new: cloud() }); await flush(); assert.deepStrictEqual(mine().players, ['Zoé'], 'I : reçu par la sonnette');
  set(T('t3', ['Zoé', 'Mo'], clk())); win.syncStored(K); await new Promise(r => setTimeout(r, 350)); await flush();
  assert.deepStrictEqual(cloud().valeur.players, ['Zoé', 'Mo'], 'I : envoi immédiat');
  line('CHANNEL_ERROR'); n = lists; intervalFn(); await flush(); assert.strictEqual(lists, n + 1, 'I : ligne coupée, retour aux 4 s');
  ls.removeItem(K); line('SUBSCRIBED'); await flush(); assert.strictEqual(cloud().valeur, null, 'I : rattrapage à la réouverture');

  // J. l'heure de l'appareil retarde de 60 s sur le serveur : même fin de niveau pour tous, rien n'est renvoyé en boucle
  ahead = 60000; jump = 5000; const t0 = Date.now();
  set(T('t4', [], clk({ running: true, remaining: 300000, savedAt: t0 }))); await tick();
  assert.ok(Math.abs(cloud().valeur.clock.savedAt - (t0 + 60000)) < 300, 'J : envoyé à l\'heure du serveur'); assert.strictEqual(mine().clock.savedAt, t0, 'J : rien ne bouge ici');
  let p = nPush(); await tick(); assert.strictEqual(nPush(), p, 'J : pas de renvoi en boucle');
  other(T('t4', [], clk({ running: true, remaining: 200000, savedAt: t0 + 60000 }))); await tick();
  assert.ok(Math.abs(mine().clock.savedAt - t0) < 300, 'J : reçu à l\'heure de l\'appareil'); assert.strictEqual(mine().clock.remaining, 200000);
  // l'heure de l'appareil est corrigée pendant que l'horloge tourne : nouvelle mesure, la copie en ligne fait foi
  ahead = 0; jump = 65000; p = nPush(); await tick();
  assert.ok(Math.abs(mine().clock.savedAt - (t0 + 60000)) < 300, 'J : recalé après changement d\'heure'); assert.strictEqual(nPush(), p, 'J : rien d\'envoyé à tort');

  // K. premier passage raté (réseau) : pas de faux conflit ni de mémoire perdue au passage suivant
  const base = () => JSON.parse(ls.getItem('chipclock.sync.base2')); rpcErr = { message: 'réseau' }; jump = 130000; await tick();
  rpcErr = null; await tick(); assert.strictEqual(base().u, 'u', 'K : mémoire du compte gardée');
  // fonction absente de Supabase : on continue sans correction
  rpcErr = { code: 'PGRST202' }; jump = 200000; set(T('t5', [], clk())); await tick(); assert.strictEqual(cloud().valeur.name, 't5', 'K : envoi sans correction'); rpcErr = null;

  // L. compte supprimé depuis un autre appareil : déconnecté, rien n'est effacé ici
  const kept = ls.getItem(K), saved = rows.splice(0); await tick(); assert.strictEqual(outs, 0, 'L : en ligne vide mais compte valide, on reste connecté');
  gone = true; await tick(); assert.strictEqual(outs, 1, 'L : déconnecté'); assert.strictEqual(ls.getItem(K), kept, 'L : données gardées'); assert.ok(saved.length);

  // M. « Supprimer mon compte » : refus de la base → on reste connecté ; accepté → copie en ligne effacée, données d'ici gardées
  gone = false; rpcErr = { message: 'réseau' }; jump = 300000; authCb('SIGNED_IN', { user: { id: 'u2', email: 'a@b.c' } }); await flush(); rpcErr = null; await tick();
  assert.strictEqual(base().u, 'u2', 'M : connexion ratée puis réussie, mémoire au bon compte'); assert.ok(cloud(), 'M : envoyé au nouveau compte');
  const press = async () => { doc._h.click({ target: { id: 'syncDelete', closest: () => null } }); await flush(); };
  ctx.qqDialog = async () => false; await press(); assert.ok(!rpcs.includes('supprimer_compte'), 'M : annulé');
  ctx.qqDialog = async () => true; rpcErr = { message: 'réseau' }; const held = rows.slice(); await press(); assert.strictEqual(outs, 1, 'M : échec, on reste connecté'); rows.push(...held.filter(r => !rows.includes(r))); rpcErr = null; await press();
  assert.ok(rpcs.includes('supprimer_compte')); assert.strictEqual(outs, 2); assert.strictEqual(rows.length, 0); assert.strictEqual(ls.getItem(K), kept, 'M : données de l\'appareil gardées');
  p = nPush(); await tick(); assert.strictEqual(nPush(), p, 'M : plus rien n\'est envoyé');
  // N. 200 joueurs : envoyés d'un bloc, reçus tels quels pendant que le curseur est dans le champ « Nom ou pseudo » vide
  const P = 'chipclock.players.v1', list = Array.from({ length: 200 }, (_, i) => ({ id: 'p' + i, name: 'Joueur numéro ' + i }));
  authCb('SIGNED_IN', { user: { id: 'u3', email: 'a@b.c' } }); ls.setItem(P, JSON.stringify(list)); await flush(); await tick();
  const row = () => rows.find(r => r.cle === P); assert.strictEqual(row().valeur.length, 200, 'N : 200 joueurs envoyés');
  p = nPush(); await tick(); assert.strictEqual(nPush(), p, 'N : pas de renvoi en boucle');
  row().valeur = [...list, { id: 'z', name: 'Zoé' }]; row().modifie_le = new Date(Date.now() + 999000).toISOString();
  doc.activeElement = { tagName: 'INPUT', id: 'cpName', value: '' }; await tick();
  assert.strictEqual(JSON.parse(ls.getItem(P)).length, 201, 'N : reçu'); doc.activeElement = { tagName: 'BODY' };
  console.log('sync-pass : OK');
})().catch(e => { console.error(e); process.exit(1); });
