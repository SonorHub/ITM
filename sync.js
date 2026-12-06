/* ITM : sauvegarde en ligne facultative (Supabase), chargée après app.js.
   Sans compte, rien ne change : tout reste dans le navigateur. Connecté, chaque « case » du stockage (un tournoi, les joueurs, les saisons,
   les groupes, les modèles) est envoyée en ligne toute seule, et reprise toute seule sur un autre appareil.
   Règle par case, avec le dernier état commun (« base ») : seul l'appareil a changé → envoi ; seule la copie en ligne a changé → reprise ;
   les deux ont changé → on demande laquelle garder (jamais de fusion automatique). */

/* ---- Partie pure (testée dans test/sync.test.js) ---- */
const canon = v => (v === null || typeof v !== 'object') ? JSON.stringify(v)
  : Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';   // jsonb ne garde pas l'ordre des clés
function hash(s) {   // cyrb53 : empreinte courte, suffisante pour comparer deux copies
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/* l = empreinte locale, c = en ligne, b = dernier état commun ; 'ø' = absent */
const decide = (l, c, b) => l === c ? 'same' : l === b ? 'down' : c === b ? 'up' : 'clash';
/* Un tournoi se compare en deux parties : l'horloge et tout le reste. Une horloge qui tourne ne compte pas comme un changement
   (elle avance seule) : seuls ses gestes comptent (pause, reprise, niveau, temps ajouté). v = le temps restant en pause ; en marche, l'heure de fin du niveau moins la durée des niveaux joués :
   cette valeur ne bouge pas quand l'horloge passe seule au niveau suivant (sinon ce passage effacerait une pause faite ailleurs au même moment). */
const restOf = v => { if (!v || typeof v !== 'object' || !('clock' in v)) return v; const r = { ...v }; delete r.clock; return r; };
const clockSum = v => { const c = v && v.clock; if (!c || typeof c !== 'object') return null;
  if (!c.running) return { i: c.index, run: false, v: c.remaining };
  return { i: -1, run: true, v: (v.structure || []).slice(0, c.index + 1).reduce((t, it) => t - it.min * 60000, (c.savedAt || 0) + c.remaining) }; };
const sameClock = (a, b) => a === b || (!!a && !!b && a.i === b.i && a.run === b.run && Math.abs(a.v - b.v) <= 2000);
/* Les deux appareils ont agi sur l'horloge en même temps : le dernier geste fait ici l'emporte (on ne va pas te demander de choisir en pleine partie) */
const decideClock = (l, c, b) => sameClock(l, c) ? 'same' : sameClock(l, b) ? 'down' : 'up';
/* Résumé d'une version face à l'autre, pour choisir en connaissance de cause (une ligne par différence) */
const nameList = a => a.slice(0, 6).join(', ') + (a.length > 6 ? T(` et ${a.length - 6} de plus`, ` and ${a.length - 6} more`, ` y ${a.length - 6} más`) : '');
function sideLines(v, o) {
  if (v == null) return [T('Supprimé', 'Deleted', 'Eliminado')];
  const out = [], add = (label, a) => { if (a.length) out.push(label + ' ' + nameList(a)); };
  if (Array.isArray(v.entrants)) {
    const id = e => e.pid || e.id, oe = (o && o.entrants) || [], find = e => oe.find(x => id(x) === id(e)), buys = e => (e.rebuys || 0) + (e.addons || 0) + (e.reentries || 0);
    const n = v.entrants.length, a = v.entrants.filter(e => !e.eliminated).length;
    out.push(T(`Inscrits : ${n}, encore en jeu : ${a}`, `Registered: ${n}, still in: ${a}`, `Inscritos: ${n}, en juego: ${a}`));
    if (!o) return out;
    add(T('Inscrits seulement ici :', 'Registered only here:', 'Inscritos solo aquí:'), v.entrants.filter(e => !find(e)).map(e => e.name));
    add(T('Éliminés seulement ici :', 'Eliminated only here:', 'Eliminados solo aquí:'), v.entrants.filter(e => e.eliminated && !(find(e) || {}).eliminated).map(e => e.name));
    add(T('Recaves, add-ons ou re-entries en plus :', 'Extra rebuys, add-ons or re-entries:', 'Recompras, add-ons o re-entries de más:'), v.entrants.filter(e => find(e) && buys(e) > buys(find(e))).map(e => e.name));
  } else if (Array.isArray(v)) {
    const ol = Array.isArray(o) ? o : [], find = x => ol.find(y => y.id === x.id);
    out.push(T(`Nombre : ${v.length}`, `Count: ${v.length}`, `Cantidad: ${v.length}`));
    if (!o) return out;
    add(T('Seulement ici :', 'Only here:', 'Solo aquí:'), v.filter(x => !find(x)).map(x => x.name));
    add(T('Différents :', 'Different:', 'Distintos:'), v.filter(x => find(x) && canon(find(x)) !== canon(x)).map(x => x.name));
  } else out.push(String(v));
  return out;
}
/* Parties d'un tournoi qui diffèrent en dehors des joueurs */
function otherDiffs(l, c) {
  if (!l || !c || !Array.isArray(l.entrants) || !Array.isArray(c.entrants)) return [];
  const id = e => e.pid || e.id, moved = l.entrants.some(e => { const o = c.entrants.find(x => id(x) === id(e)); return o && !e.eliminated && !o.eliminated && (e.table !== o.table || e.seat !== o.seat); });
  const d = k => canon(l[k] === undefined ? null : l[k]) !== canon(c[k] === undefined ? null : c[k]);
  return [[d('name'), T('nom', 'name', 'nombre')], [d('structure'), T('niveaux', 'levels', 'niveles')], [d('settings') || d('table'), T('réglages', 'settings', 'ajustes')],
    [d('payout') || d('deal'), T('gains', 'payouts', 'premios')], [moved, T('places à table', 'seats', 'asientos')], [d('seasonId'), T('saison', 'season', 'temporada')]].filter(x => x[0]).map(x => x[1]);
}
if (typeof module !== 'undefined') module.exports = { sideLines, otherDiffs, canon, hash, decide, restOf, clockSum, sameClock, decideClock };

(function () {
  if (typeof DISPLAY === 'undefined' || DISPLAY) return;   // la fenêtre TV ne fait que lire
  const API = 'https://hemycqbmejwcfvpiksxo.supabase.co', PUB = 'sb_publishable_KbKhzoEO4yxkLFktB4PTjQ_4i8mfgYj';   // clé publique : faite pour être dans la page
  const LIB = 'lib/supabase.js?v=2.120.0';   // copie de @supabase/supabase-js (licence MIT) : aucun appel à un site tiers
  const SYNCED = /^chipclock\.(t\..+|players\.v1|seasons\.v1|groups\.v1|templates\.v1|groupMain)$/, GM = 'chipclock.groupMain';
  const KEY_BASE = 'chipclock.sync.base2', ABSENT = 'ø';
  const raw = k => localStorage.getItem(k);
  const keysNow = () => { const o = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (SYNCED.test(k)) o.push(k); } return o; };
  const toVal = (k, r) => { if (k === GM) return r; try { return JSON.parse(r); } catch (e) { return r; } };
  const toRaw = (k, v) => k === GM ? v : JSON.stringify(v);
  const hOf = v => v == null ? ABSENT : hash(canon(restOf(v)));   // sans l'horloge, dont l'heure d'enregistrement change à chaque ouverture
  const locVal = k => { const r = raw(k); return r == null ? null : toVal(k, r); };
  const isT = k => k.startsWith('chipclock.t.');
  const changed = k => hOf(locVal(k)) !== (base.h[k] || ABSENT) || (isT(k) && !sameClock(clockSum(locVal(k)), base.c[k] || null));

  let sb = null, user = null, status = 'off', errText = '', base = { u: '', h: {}, c: {} };
  let clash = new Map();           // cases à trancher : clé → valeur en ligne
  let live = false, heard = false, again = false, lastPass = 0, soon = 0;   // sonnette (Realtime) : ligne ouverte, déjà entendue ; passage à refaire ; dernier passage réussi
  const touched = new Set();       // cases écrites par l'appli, à envoyer tout de suite
  let busy = false, cloudH = {}, cloudC = {}, seen = {};   // empreinte et date de chaque case en ligne
  const pend = new Map();          // reprises en attente (horloge en marche, saisie en cours) : clé → valeur en ligne
  const $s = () => document.getElementById('syncBox');

  /* ---------- Affichage ---------- */
  const LBL = {
    ok: T('Sauvegardé en ligne', 'Saved online', 'Guardado en línea'),
    pending: T('Envoi en cours…', 'Sending…', 'Enviando…'),
    offline: T('Hors connexion : envoi dès que le réseau revient', 'Offline: will send when the network is back', 'Sin conexión: se enviará al volver la red'),
    error: T('Envoi impossible, nouvel essai automatique', 'Could not send, retrying automatically', 'No se pudo enviar, se reintentará'),
    hold: T('Mise à jour en ligne en attente : elle s’applique dès que vous ne saisissez plus rien', 'Online update waiting: it applies as soon as you stop typing', 'Actualización en línea en espera: se aplica en cuanto deje de escribir'),
    conflict: T('Deux versions différentes : à vous de choisir', 'Two different versions: your choice', 'Dos versiones distintas: usted elige'),
  };
  const labelOf = (k, cv) => k.startsWith('chipclock.t.') ? T('Tournoi', 'Tournament', 'Torneo') + ' « ' + (((toVal(k, raw(k) || 'null') || cv || {}).name) || '?') + ' »'
    : { 'chipclock.players.v1': T('Joueurs', 'Players', 'Jugadores'), 'chipclock.seasons.v1': T('Saisons', 'Seasons', 'Temporadas'), 'chipclock.groups.v1': T('Groupes', 'Groups', 'Grupos'),
        'chipclock.templates.v1': T('Modèles', 'Templates', 'Plantillas'), [GM]: T('Nom du groupe principal', 'Main group name', 'Nombre del grupo principal') }[k] || k;
  function setStatus(s, e) { status = s; errText = e || ''; render(); }
  /* Conflit : bouton rouge dans la barre du haut, sur tous les onglets, tant que le choix n'est pas fait ; il ouvre la comparaison */
  let cmp = null;
  function clashHtml() {
    return [...clash].map(([k, cv]) => {
      const lv = locVal(k), od = otherDiffs(lv, cv), at = seen[k] ? new Date(seen[k]).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      const side = (title, lines, s, btn) => `<div class="clash-side"><h4>${title}</h4><ul>${lines.map(x => `<li>${esc(x)}</li>`).join('')}</ul><button type="button" class="btn" data-clash="${s}" data-k="${esc(k)}">${btn}</button></div>`;
      return `<section class="clash-item"><p><b>${esc(labelOf(k, cv))}</b></p><div class="clash-cols">
        ${side(T('Cet appareil', 'This device', 'Este dispositivo'), sideLines(lv, cv), 'local', T('Garder cet appareil', 'Keep this device', 'Quedarse con este dispositivo'))}
        ${side(T('Votre compte', 'Your account', 'Su cuenta') + (at ? ` (${at})` : ''), sideLines(cv, lv), 'cloud', T('Garder mon compte', 'Keep my account', 'Quedarse con mi cuenta'))}</div>
        ${od.length ? `<p class="help">${T('Diffèrent aussi :', 'Also different:', 'También distintos:')} ${esc(od.join(', '))}</p>` : ''}</section>`;
    }).join('');
  }
  function openClash() {
    cmp = qqModal('clash-box', `<h3>${T('Deux versions différentes', 'Two different versions', 'Dos versiones distintas')}</h3>
      <p class="help">${T('Cet appareil et votre compte ont été modifiés chacun de leur côté. Rien n’est effacé tant que vous n’avez pas choisi.', 'This device and your account were each changed separately. Nothing is erased until you choose.', 'Este dispositivo y su cuenta se modificaron por separado. No se borra nada hasta que elija.')}</p>
      <div id="clashBody"></div><div class="modal-actions"><button type="button" class="btn ghost" data-close>${T('Plus tard', 'Later', 'Más tarde')}</button></div>`);
    renderClash();
  }
  function renderClash() {
    const set = document.getElementById('btnSettings'); if (!set) return;
    let b = document.getElementById('clashBtn');
    if (!b) { b = document.createElement('button'); b.id = 'clashBtn'; b.type = 'button'; b.className = 'btn clash-btn'; b.title = LBL.conflict; b.setAttribute('aria-label', LBL.conflict); b.innerHTML = `<b>!</b><span class="lbl"> ${T('Deux versions', 'Two versions', 'Dos versiones')}</span>`; set.before(b); }
    b.hidden = !clash.size;
    const body = document.getElementById('clashBody'); if (!body) return;
    if (!clash.size) return void cmp.close();
    const h = clashHtml(); if (body._h !== h) { body._h = h; body.innerHTML = h; }   // l'autre appareil peut continuer à changer pendant qu'on compare
  }
  function render() {
    renderClash();
    const box = $s(); if (!box) return;
    const h = `<h4>${T('Compte et sauvegarde en ligne', 'Account and online backup', 'Cuenta y copia en línea')}</h4>`;
    if (!user) {
      box.innerHTML = h + `<p class="help">${T('Facultatif. Connectez-vous avec votre e-mail : vos tournois, joueurs et saisons se sauvegardent tout seuls et se retrouvent sur vos autres appareils. Sans compte, tout reste dans ce navigateur.', 'Optional. Sign in with your email: your tournaments, players and seasons are saved automatically and follow you to your other devices. Without an account, everything stays in this browser.', 'Opcional. Inicie sesión con su correo: sus torneos, jugadores y temporadas se guardan solos y le siguen en sus otros dispositivos. Sin cuenta, todo se queda en este navegador.')}</p>
        <div class="set-btns"><input type="email" id="syncMail" placeholder="${T('votre adresse e-mail', 'your email address', 'su correo electrónico')}" autocomplete="email"><button class="btn" id="syncSend">${T('Recevoir le lien de connexion', 'Get the sign-in link', 'Recibir el enlace de acceso')}</button></div>
        <p class="help" id="syncMsg">${esc(errText)}</p>`;
      return;
    }
    const ch = [...clash].map(([k, v]) => `<li>${esc(labelOf(k, v))}</li>`).join('');
    box.innerHTML = h + `<p><span class="sync-dot sync-${status}"></span><b>${LBL[status] || ''}</b></p>
      <p class="help">${esc(user.email || '')}${errText ? ' · ' + esc(errText) : ''}</p>
      ${pend.size ? `<p class="help">${T('En attente de reprise :', 'Waiting to be applied:', 'En espera de aplicarse:')} ${[...pend].map(([k, v]) => esc(labelOf(k, v))).join(', ')}</p>` : ''}
      ${clash.size ? `<p class="help">${T('Ces éléments existent en deux versions différentes (cet appareil et votre compte) :', 'These items exist in two different versions (this device and your account):', 'Estos elementos existen en dos versiones distintas (este dispositivo y su cuenta):')}</p><ul class="help">${ch}</ul>
        <div class="set-btns"><button class="btn" id="syncCompare">${T('Comparer et choisir', 'Compare and choose', 'Comparar y elegir')}</button></div>` : ''}
      <div class="set-btns"><button class="btn" id="syncOut">${T('Se déconnecter', 'Sign out', 'Cerrar sesión')}</button></div>`;
  }

  /* ---------- Connexion ---------- */
  const loadLib = () => new Promise((ok, ko) => {
    if (window.supabase) return ok();
    const s = document.createElement('script'); s.src = LIB; s.onload = ok; s.onerror = () => ko(new Error('lib'));
    document.head.appendChild(s);
  });
  async function start() {
    if (sb) return sb;
    await loadLib();
    sb = window.supabase.createClient(API, PUB, { realtime: { worker: true } });   // worker : la ligne tient aussi quand la page est en arrière-plan
    sb.auth.onAuthStateChange((_e, s) => {
      if (s && (!user || user.id !== s.user.id)) { user = s.user; pass(true); listen(); }
      else if (!s && user) { user = null; live = heard = false; sb.removeAllChannels(); clash.clear(); pend.clear(); cloudH = {}; cloudC = {}; seen = {}; localStorage.removeItem(KEY_BASE); setStatus('off'); }
    });
    return sb;
  }
  /* Sonnette : le serveur prévient dès qu'une case change, et on fait un passage normal. Un message peut se perdre : le passage régulier reste en secours.
     heard : tant qu'aucun message n'est arrivé (table pas déclarée dans Supabase), on garde le passage toutes les 4 s. */
  async function listen() {
    try {
      live = heard = false; await sb.removeAllChannels(); await sb.realtime.setAuth(); if (!user) return;
      sb.channel('donnees').on('postgres_changes', { event: '*', schema: 'public', table: 'donnees', filter: 'user_id=eq.' + user.id }, p => {
        heard = true; const n = p.new || {};
        if (!n.cle || Date.parse(n.modifie_le) !== seen[n.cle]) tick(true);   // sinon : l'écho de notre propre envoi
      }).subscribe(s => { live = s === 'SUBSCRIBED'; if (live) tick(true); });   // ligne (r)ouverte : on rattrape ce qui a pu se perdre
    } catch (e) { live = false; }
  }
  async function sendLink() {
    const mail = ($('#syncMail').value || '').trim(), msg = $('#syncMsg');
    if (!/^\S+@\S+\.\S+$/.test(mail)) { msg.textContent = T('Adresse e-mail incomplète.', 'Incomplete email address.', 'Correo incompleto.'); return; }
    msg.textContent = T('Envoi du lien…', 'Sending the link…', 'Enviando el enlace…');
    try {
      await start();
      const { error } = await sb.auth.signInWithOtp({ email: mail, options: { emailRedirectTo: location.origin + location.pathname } });
      msg.textContent = error ? error.message : T('Lien envoyé : ouvrez votre boîte mail, puis le lien dans CE navigateur.', 'Link sent: open your mailbox, then the link in THIS browser.', 'Enlace enviado: abra su correo y el enlace en ESTE navegador.');
    } catch (e) { msg.textContent = T('Connexion à Internet nécessaire.', 'An Internet connection is needed.', 'Se necesita conexión a Internet.'); }
  }

  /* ---------- Envoi et reprise ---------- */
  function loadBase() {
    let b; try { b = JSON.parse(raw(KEY_BASE)); } catch (e) { }
    return b && b.u === user.id && b.h ? { c: {}, ...b } : { u: user.id, h: {}, c: {} };
  }
  const saveBase = () => { try { localStorage.setItem(KEY_BASE, JSON.stringify(base)); } catch (e) { } };
  const setBase = (k, v) => { if (v == null) { delete base.h[k]; delete base.c[k]; } else { base.h[k] = hOf(v); const c = clockSum(v); if (c) base.c[k] = c; else delete base.c[k]; } };
  async function push(keys) {
    const snap = new Map(keys.map(k => [k, raw(k)])), at = new Date().toISOString();
    const rows = keys.map(k => ({ user_id: user.id, cle: k, valeur: snap.get(k) == null ? null : toVal(k, snap.get(k)), modifie_le: at }));
    const chunks = []; let cur = [], n = 0;   // paquets d'environ 400 Ko
    rows.forEach(r => { const s = JSON.stringify(r.valeur).length; if (cur.length && n + s > 400000) { chunks.push(cur); cur = []; n = 0; } cur.push(r); n += s; });
    if (cur.length) chunks.push(cur);
    for (const c of chunks) { const { error } = await sb.from('donnees').upsert(c, { onConflict: 'user_id,cle' }); if (error) throw error; }
    rows.forEach(r => { seen[r.cle] = Date.parse(at); if (r.valeur == null) delete cloudH[r.cle]; else cloudH[r.cle] = hOf(r.valeur); cloudC[r.cle] = clockSum(r.valeur); setBase(r.cle, r.valeur); });
    saveBase();
  }
  /* Écrit les valeurs reprises dans le stockage (null = supprimer) puis met l'écran à jour SANS recharger la page : l'horloge peut tourner */
  function applyLocal(items) {
    items.forEach(([k, v]) => { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, toRaw(k, v)); setBase(k, v); });
    saveBase();
    if (!items.some(([k]) => isT(k))) { if (typeof applyRemote === 'function') applyRemote(); return; }
    localStorage.removeItem('chipclock.index.v2');   // l'index des tournois est refait à partir des tournois présents
    const cur = raw('chipclock.current.v2');
    if (!cur || raw('chipclock.t.' + cur) == null) {
      const sv = k => ((locVal(k) || {}).clock || {}).savedAt || 0;
      const t = keysNow().filter(isT).sort((a, b) => sv(b) - sv(a))[0];
      if (t) localStorage.setItem('chipclock.current.v2', t.slice(12)); else localStorage.removeItem('chipclock.current.v2');
    }
    if (typeof rebuildIndex === 'function') rebuildIndex();
    if (typeof applyRemote === 'function') applyRemote(); else location.reload();
  }
  /* Une saisie en cours ou une fenêtre ouverte ne doivent pas être bousculées ; l'horloge, elle, peut tourner */
  const calm = () => {
    const a = document.activeElement || {};
    if (document.querySelector('.modal-ov')) return false;
    return !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || '') || /^(checkbox|radio)$/.test(a.type || '')
      || /search/.test(a.className || '') || (a.id === 'regName' && !a.value);   // curseur resté dans une recherche ou dans « Nom du joueur » vide : rien à perdre
  };
  /* L'horloge reçue s'applique même pendant une saisie : une pause ne doit jamais attendre. Faux si le niveau n'existe pas encore ici */
  function applyClock(k, lv, clock) {
    if (lv.structure && clock.index >= lv.structure.length) return false;
    if (typeof applyRemoteClock !== 'function' || !applyRemoteClock(k.slice(12), clock)) localStorage.setItem(k, toRaw(k, { ...lv, clock }));
    base.c[k] = clockSum({ ...lv, clock });
    return true;
  }
  const failStatus = e => setStatus(navigator.onLine ? 'error' : 'offline', navigator.onLine ? (e && e.message) || '' : '');
  /* Un passage : on regarde ce qui a changé en ligne (liste légère : clé + date), on ne télécharge que ces cases, puis case par case :
     envoi, reprise, ou choix à faire. Un tournoi se traite en deux parties (reste / horloge) : si chaque appareil a changé une partie, les deux se combinent.
     full = tout revérifier (connexion, démarrage). */
  async function pass(full) {
    if (busy) { again = true; return; } busy = true;
    try {
      const { data: list, error } = await sb.from('donnees').select('cle,modifie_le'); if (error) throw error;
      const ts = r => Date.parse(r.modifie_le), fetchK = list.filter(r => SYNCED.test(r.cle) && (full || ts(r) !== seen[r.cle])).map(r => r.cle), vals = new Map();
      if (full) { base = loadBase(); clash.clear(); pend.clear(); cloudH = {}; cloudC = {}; seen = {}; }
      if (fetchK.length) {
        const q = sb.from('donnees').select('cle,valeur,modifie_le'), { data, error: e2 } = await (full ? q : q.in('cle', fetchK)); if (e2) throw e2;
        data.filter(r => SYNCED.test(r.cle)).forEach(r => { vals.set(r.cle, r.valeur); cloudH[r.cle] = hOf(r.valeur); cloudC[r.cle] = clockSum(r.valeur); seen[r.cle] = ts(r); });
      }
      const prevClash = clash.size, ok = calm(), up = [], apply = [], clockUp = [];
      const cand = new Set([...fetchK, ...keysNow(), ...Object.keys(base.h), ...pend.keys(), ...clash.keys()].filter(k => SYNCED.test(k) && (full || fetchK.includes(k) || pend.has(k) || clash.has(k) || changed(k))));
      cand.forEach(k => {
        const lv = locVal(k), l = hOf(lv), c = cloudH[k] || ABSENT, r = decide(l, c, base.h[k] || ABSENT);
        const v = vals.has(k) ? vals.get(k) : pend.has(k) ? pend.get(k) : clash.get(k);   // valeur en ligne
        if (r === 'clash' && v === undefined) { delete seen[k]; return; }   // valeur pas encore reçue : au prochain passage
        pend.delete(k); clash.delete(k);
        if (r === 'clash') {
          clash.set(k, v);
          if (isT(k) && lv && v && base.c[k]) {   // le choix attend, mais l'horloge reste commune aux deux appareils
            const q = decideClock(clockSum(lv), cloudC[k], base.c[k]);
            if (q === 'down') applyClock(k, lv, v.clock);
            else if (q === 'up' && lv.clock.index < (v.structure || [1]).length) clockUp.push([k, { ...v, clock: lv.clock }]);
          }
          return;
        }
        const both = lv != null && c !== ABSENT, cr = both && isT(k) ? decideClock(clockSum(lv), cloudC[k], base.c[k] || null) : 'same';
        if (r === 'same' && cr === 'same') return void setBase(k, lv);
        const down = r === 'down' || cr === 'down', upl = r === 'up' || cr === 'up';
        if (down && v === undefined) { delete seen[k]; return; }
        const merged = !both ? (r === 'down' ? v : lv) : !isT(k) ? (r === 'down' ? v : lv) : { ...restOf(r === 'down' ? v : lv), clock: (cr === 'down' ? v : lv).clock };
        if (down && !ok) {   // saisie en cours : on retient (et on n'envoie pas par-dessus), sauf l'horloge
          const done = cr === 'down' && applyClock(k, lv, v.clock);
          if (r === 'down' || !done) pend.set(k, v);
          return;
        }
        if (down) apply.push([k, merged]);
        if (upl) up.push(k);
      });
      if (apply.length) applyLocal(apply);
      if (up.length) { setStatus('pending'); await push(up); }
      for (const [k, v] of clockUp) {   // version en ligne inchangée, seule son horloge suit ; base.h n'est pas touchée : le conflit reste à trancher
        const at = new Date().toISOString(), { error: e3 } = await sb.from('donnees').upsert([{ user_id: user.id, cle: k, valeur: v, modifie_le: at }], { onConflict: 'user_id,cle' }); if (e3) throw e3;
        seen[k] = Date.parse(at); clash.set(k, v); cloudC[k] = clockSum(v); base.c[k] = clockSum(v);
      }
      saveBase(); lastPass = Date.now();
      setStatus(clash.size ? 'conflict' : pend.size ? 'hold' : 'ok');
      if (clash.size > prevClash) toast(T('Sauvegarde en ligne : un choix est à faire (bouton rouge en haut)', 'Online backup: a choice is needed (red button at the top)', 'Copia en línea: hay que elegir (botón rojo arriba)'));
    } catch (e) { lastPass = 0; failStatus(e); }
    busy = false;
    if (again) { again = false; tick(true); }
  }
  const toSend = k => !clash.has(k) ? changed(k) : isT(k) && !!base.c[k] && raw(k) != null && !sameClock(clockSum(locVal(k)), base.c[k]);   // en conflit : seule l'horloge part
  const dirty = () => [...new Set([...keysNow(), ...Object.keys(base.h)])].some(toSend);
  /* Appelée par store() dans app.js à chaque enregistrement : un geste part tout de suite, sans attendre le passage régulier */
  window.syncStored = k => {
    if (!user || !SYNCED.test(k)) return;
    touched.add(k);
    if (!soon) soon = setTimeout(() => { soon = 0; const ks = [...touched]; touched.clear(); if (ks.some(x => !pend.has(x) && toSend(x))) tick(true); }, 250);
  };
  async function tick(now) {   // toutes les 4 s : ce qui a changé ici part en ligne, et on regarde ce qui a changé en ligne (toutes les 20 s si la sonnette marche)
    if (!user) return;
    if (!navigator.onLine) { lastPass = 0; if (status !== 'offline') setStatus('offline'); return; }
    if (now !== true && (busy || (live && heard && Date.now() - lastPass < 20000 && !pend.size && !dirty()))) return;
    await pass(false);
  }
  async function choose(side, k) {
    const keep = side === 'local';
    const ok = await qqDialog({
      msg: keep ? T('Garder les données de cet appareil ?', 'Keep this device’s data?', '¿Quedarse con los datos de este dispositivo?') + '\n' + T('La version de votre compte sera remplacée.', 'The account version will be replaced.', 'La versión de su cuenta será reemplazada.')
        : T('Garder les données de votre compte ?', 'Keep your account’s data?', '¿Quedarse con los datos de su cuenta?') + '\n' + T('La version de cet appareil sera remplacée. Exportez d’abord (Réglages, Tout exporter) si vous voulez la garder.', 'This device’s version will be replaced. Export first (Settings, Export all) if you want to keep it.', 'La versión de este dispositivo será reemplazada. Exporte antes (Ajustes, Exportar todo) si quiere conservarla.'),
      ok: keep ? T('Garder cet appareil', 'Keep this device', 'Quedarse con este dispositivo') : T('Garder mon compte', 'Keep my account', 'Quedarse con mi cuenta'), danger: true });
    if (!ok || !clash.has(k)) return;   // réglé entre-temps
    const v = clash.get(k), after = () => setStatus(clash.size ? 'conflict' : pend.size ? 'hold' : 'ok');
    clash.delete(k);
    if (keep) { busy = true; setStatus('pending'); try { await push([k]); after(); } catch (e) { clash.set(k, v); setStatus('error', (e && e.message) || ''); } busy = false; }
    else { applyLocal([[k, v]]); after(); }
  }

  /* ---------- Démarrage ---------- */
  document.addEventListener('click', e => {
    const id = e.target.id, c = e.target.closest && e.target.closest('[data-clash], #clashBtn, #syncCompare');
    if (c) return void (c.dataset.clash ? choose(c.dataset.clash, c.dataset.k) : openClash());
    if (id === 'syncSend') sendLink();
    else if (id === 'syncOut') sb && sb.auth.signOut();
  });
  const begin = () => start().catch(() => setStatus('offline'));
  window.addEventListener('online', () => { if (!sb) begin(); else tick(true); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && user) tick(true); });
  setInterval(tick, 4000);
  const bad = /error_description=([^&]+)/.exec(location.hash);   // lien du mail périmé ou déjà utilisé : on le dit
  if (bad) { errText = T('Lien de connexion périmé ou déjà utilisé : demandez-en un nouveau.', 'Sign-in link expired or already used: request a new one.', 'Enlace caducado o ya usado: pida uno nuevo.'); history.replaceState(null, '', location.pathname + location.search); }
  render();
  // Connexion déjà faite (jeton gardé par la bibliothèque) ou retour du lien reçu par mail : on charge la bibliothèque. Sinon, rien n'est téléchargé.
  if (Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k)) || /access_token|error_description/.test(location.hash)) begin();
})();
