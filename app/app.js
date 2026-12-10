'use strict';
/* ITM (Instant Tournament Manager) — gestion de tournoi de poker.
   (Les clés de stockage gardent le préfixe historique « chipclock. » pour ne perdre aucune donnée.)
   100 % local : tout est sauvegardé dans le navigateur (localStorage). */

/* =========================================================
   Utilitaires
   ========================================================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 0) => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : d; };
const pad = n => String(n).padStart(2, '0');
const sum = a => a.reduce((x, y) => x + y, 0);

/* Langues : ITM sera trilingue (français, anglais, espagnol).
   Pour l'instant l'interface est en français ; LANG ne change pas encore.
   RÈGLE : tout NOUVEAU texte affiché passe par T(fr, en, es), traduit dès son écriture.
   Exemple : T('Main terminée', 'Hand finished', 'Mano terminada')
   Les anciens textes seront convertis lors du passage au mode trilingue. */
const LANG = 'fr';
const T = (fr, en, es) => (LANG === 'en' ? en : LANG === 'es' ? es : fr) || fr;
const LOCALE = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES' }[LANG];   // dates et nombres (à utiliser dans le nouveau code)

const fmtChips = n => Math.round(n).toLocaleString('fr-FR');
function fmtBlind(n) {
  if (n >= 1e6 && n % 1e5 === 0) return (n / 1e6).toLocaleString('fr-FR') + 'M';
  if (n >= 10000 && n % 1000 === 0) return n / 1000 + 'K';
  return fmtChips(n);
}
function fmtMoney(cents) {
  const v = cents / 100;
  const dec = Math.round(cents) % 100 !== 0;
  return v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: dec ? 2 : 0, maximumFractionDigits: 2 });
}
function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${pad(m)}:${pad(x)}`;
}
const fmtHM = min => `${Math.floor(min / 60)}h${pad(Math.round(min % 60))}`;

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
let toastTimer;
function toast(msg, undo) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show'); t.classList.toggle('act', !!undo);
  const hide = () => { t.classList.remove('show', 'act'); const b = $('button', t); if (b) b.remove(); };
  if (undo) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'link-btn'; b.textContent = 'Annuler';
    b.onclick = () => { hide(); undo(); };
    t.append(b);
  }
  clearTimeout(toastTimer); toastTimer = setTimeout(hide, undo ? 7000 : 2600);
}

/* =========================================================
   Données de référence
   ========================================================= */
const BASE_LEVELS = [[25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [250, 500], [300, 600], [400, 800], [500, 1000],
  [600, 1200], [800, 1600], [1000, 2000], [1200, 2400], [1500, 3000], [2000, 4000], [2500, 5000], [3000, 6000], [4000, 8000], [5000, 10000],
  [6000, 12000], [8000, 16000], [10000, 20000], [12000, 24000], [15000, 30000], [20000, 40000], [25000, 50000], [30000, 60000]];
const NICE = [5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 400, 500, 600, 700, 800, 1000, 1200, 1500, 2000, 2500,
  3000, 4000, 5000, 6000, 8000, 10000, 12000, 15000, 20000, 25000, 30000, 40000, 50000, 60000, 80000, 100000];
const PRESETS = {
  1: [100], 2: [65, 35], 3: [50, 30, 20], 4: [40, 30, 20, 10], 5: [38, 25, 17, 12, 8], 6: [35, 23, 16, 11, 8, 7],
  7: [32, 21, 15, 11, 8, 7, 6], 8: [30, 20, 14, 10, 8, 7, 6, 5], 9: [29, 19, 13, 10, 8, 7, 5.5, 4.5, 4],
  10: [28, 18, 13, 9.5, 7.5, 6.5, 5.5, 4.5, 4, 3.5],
};
function presetPercents(n) {
  if (PRESETS[n]) return [...PRESETS[n]];
  const w = Array.from({ length: n }, (_, i) => 1 / Math.pow(i + 1, 0.85));
  const tot = sum(w);
  const p = w.map(x => Math.round((x / tot) * 1000) / 10);
  p[0] = Math.round((p[0] + 100 - sum(p)) * 10) / 10;
  return p;
}
/* ---------- Mallette de l'organisateur ----------
   Si les valeurs des jetons sont indiquées (« Jetons à prévoir »), toutes les blindes doivent être des multiples du plus petit jeton :
   avec des jetons de 50, 100, 200…, une blinde de 75 est impossible à payer. */
function minChip() { try { const d = String((JSON.parse(localStorage.getItem('chipclock.chips') || '{}')).denoms || '').split(/[^\d]+/).map(Number).filter(n => n > 0); return d.length ? Math.min(...d) : 0; } catch (e) { return 0; } }
const roundChip = (v, m) => m ? Math.max(m, Math.round(v / m) * m) : v;
const fitsChips = (it, m) => !m || it.type !== 'level' || (it.sb % m === 0 && it.bb % m === 0 && (it.ante || 0) % m === 0);
/* Adapte une structure à la mallette : blindes arrondies au multiple du plus petit jeton (grosse blinde = 2 × petite si c'était le cas).
   Un niveau qui retombe sur les mêmes blindes que le précédent (ex. 25/50 → 50/100, déjà là) est retiré :
   les durées ne s'additionnent pas (un niveau de 36 min surprend), le tournoi raccourcit et on le dit. */
function fitStructureToChips(structure, m) {
  if (!m) return structure;
  const out = [];
  let last = null;
  structure.forEach(it => {
    if (it.type !== 'level') { out.push(it); return; }
    const sb = roundChip(it.sb, m);
    const bb = it.bb === it.sb * 2 ? sb * 2 : Math.max(sb + m, roundChip(it.bb, m));
    const ante = !it.ante ? 0 : it.ante === it.bb ? bb : roundChip(it.ante, m);
    if (last && sb <= last.sb) { if (ante > last.ante) last.ante = ante; return; }
    last = { ...it, sb, bb, ante }; out.push(last);
  });
  // pas deux pauses d'affilée ni de pause tout au début après une fusion
  return out.filter((it, i) => it.type !== 'pause' || (i > 0 && out[i - 1].type !== 'pause'));
}
function niceRound(x) { const mag = Math.pow(10, Math.floor(Math.log10(x)) - 1); return Math.round(x / mag) * mag; }
function nextBlind(sb) { return NICE.find(v => v > sb) || niceRound(sb * 1.25); }

function generateStructure(g, antes, anteFrom = 1) {
  const factor = g.sbStart / 25, out = [], rise = Math.min(100, g.rise || 0) / 100;   // 0 = progression standard
  let prev = 0;
  for (let i = 0; i < g.levels; i++) {
    let sb, bb;
    if (rise > 0) {   // hausse choisie : calculée depuis le départ (les arrondis ne s'accumulent pas), toujours croissante
      const raw = g.sbStart * Math.pow(1 + rise, i);
      sb = !i ? g.sbStart : raw < 5 ? Math.round(raw) : nearestNice(raw);
      if (sb <= prev) sb = nextBlind(prev);
      bb = sb * 2;
    } else if (i < BASE_LEVELS.length) { sb = Math.max(1, Math.round(BASE_LEVELS[i][0] * factor)); bb = Math.max(2, Math.round(BASE_LEVELS[i][1] * factor)); }
    else { sb = niceRound(prev * 1.25); bb = sb * 2; }
    prev = sb;
    out.push({ id: uid(), type: 'level', min: g.minutes, sb, bb, ante: antes && i + 1 >= anteFrom ? bb : 0 });
    if (g.breakEvery > 0 && (i + 1) % g.breakEvery === 0 && i < g.levels - 1) out.push({ id: uid(), type: 'pause', min: g.breakMin });
  }
  return out;
}

/* =========================================================
   Assistant de structure : à partir du nombre de joueurs et de la durée maximale
   Le rythme a son sens « poker » (validé par Fiffou) : il fixe la DURÉE DES NIVEAUX et le tapis de départ,
   les sauts de blindes s'adaptent pour finir dans le temps imparti.
   - Turbo : niveaux de 12 min, ~50 grosses blindes au départ, pause de 5 min environ toutes les heures
   - Normal : niveaux de 20 min, ~100 BB, pause de 10 min toutes les heures
   - Profond : niveaux de 30 min, ~150 BB, pause de 10 min toutes les 1 h 30
   - blinde finale : grosse blinde ≈ jetons en jeu / 15 (Turbo), / 20 (Normal), / 25 (Profond)
   - si les sauts dépassent le seuil du rythme (×1,6 / ×1,5 / ×1,4), l'assistant le dit et propose une durée ou un rythme qui tient
   ========================================================= */
const PACES = {
  turbo: { minutes: 12, depth: 50, ratio: 1.45, max: 1.6, endDiv: 15, breakEvery: 60, breakMin: 5, label: 'Turbo' },
  normal: { minutes: 20, depth: 100, ratio: 1.35, max: 1.5, endDiv: 20, breakEvery: 60, breakMin: 10, label: 'Normal' },
  deep: { minutes: 30, depth: 150, ratio: 1.28, max: 1.4, endDiv: 25, breakEvery: 90, breakMin: 10, label: 'Profond' },
};
const PACE_ORDER = ['turbo', 'normal', 'deep'];
/* Échelle des petites blindes « classiques » (celles qu'on voit dans les vrais tournois) */
const LADDER = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000, 2500, 3000, 4000,
  5000, 6000, 8000, 10000, 12000, 15000, 20000, 25000, 30000, 40000, 50000, 60000, 80000, 100000];
function nearestNice(x) {
  if (x > LADDER[LADDER.length - 1] * 1.2) return niceRound(x);
  let best = LADDER[0];
  for (const v of LADDER) if (Math.abs(Math.log(v / x)) < Math.abs(Math.log(best / x))) best = v;
  return best;
}
function planStructure(o, st) {
  const key = PACES[o.pace] ? o.pace : 'normal', p = PACES[key], RESERVE = 2;
  const players = Math.max(2, Math.round(o.players)), total = Math.max(30, o.hours * 60);
  const chips = players * st.startStack
    + (st.rebuysOn ? Math.round(players * 0.5) * st.rebuyChips : 0)      // estimation : une recave pour 2 joueurs
    + (st.addonsOn ? Math.round(players * 0.8) * st.addonChips : 0);     // et 8 addons sur 10
  const m = minChip();   // plus petit jeton de la mallette (0 = inconnu)
  const d = p.minutes, be = Math.max(1, Math.round(p.breakEvery / d));   // niveaux entre deux pauses
  const dur = L => L * d + Math.floor((L - 1) / be) * p.breakMin;
  const sb0 = roundChip(Math.max(1, nearestNice(st.startStack / p.depth / 2)), m);
  const growth = Math.max(2, chips / p.endDiv / (sb0 * 2));            // de la grosse blinde de départ à la grosse blinde finale
  let L = 1; while (L < 120 && dur(L + 1) <= total) L++;
  L = Math.max(3, L);
  const r = Math.pow(growth, 1 / (L - 1));
  // Blindes régulières : à chaque niveau, la valeur « classique » la plus proche de la cible, sans à-coups (pas de ×2 suivi d'un ×1,1)
  const sbs = []; let prev = 0;
  for (let i = 0; i < L + RESERVE; i++) {
    const target = sb0 * Math.pow(r, i);
    if (i === 0) { prev = sb0; sbs.push(sb0); continue; }
    let cands = LADDER.filter(v => v > prev && v <= prev * 2.5);
    if (target > LADDER[LADDER.length - 1]) cands = [niceRound(target), niceRound(prev * r)].filter(v => v > prev);
    if (m) cands = cands.filter(v => v % m === 0);
    if (!cands.length) cands = [roundChip(Math.max(prev + (m || 1), target), m)];
    let best = cands[0], score = Infinity;
    cands.forEach(v => { const sc = Math.abs(Math.log(v / target)) + 0.6 * Math.abs(Math.log(v / prev) - Math.log(r)); if (sc < score) { score = sc; best = v; } });
    prev = best; sbs.push(best);
  }
  const out = [];
  sbs.forEach((sb, i) => {
    const bb = sb * 2;
    out.push({ id: uid(), type: 'level', min: d, sb, bb, ante: st.antes && i + 1 >= (st.anteFrom || 1) ? bb : 0 });
    if ((i + 1) % be === 0 && i < sbs.length - 1) out.push({ id: uid(), type: 'pause', min: p.breakMin });
  });
  const jumps = sbs.slice(1, L).map((v, i) => v / sbs[i]), maxJump = jumps.length ? Math.max(...jumps) : 1;
  const tooShort = r > p.max, tooLong = r < 1.15;
  // Propositions chiffrées : la durée qui rend ce rythme tenable (ou qui évite de finir trop tôt), et un autre rythme
  const levelsFor = ratio => Math.max(3, Math.ceil(1 + Math.log(growth) / Math.log(ratio)));
  const toHours = min => Math.ceil(min / 30) / 2;
  let fixHours = 0, fixPace = '';
  if (tooShort) {
    fixHours = toHours(dur(levelsFor(p.max * 0.97)));
    fixPace = PACE_ORDER.slice(0, PACE_ORDER.indexOf(key)).reverse().find(k => !planStructure({ ...o, pace: k }, st).tooShort) || '';
  } else if (tooLong) {
    fixHours = toHours(dur(levelsFor(p.ratio)));
    fixPace = PACE_ORDER[PACE_ORDER.indexOf(key) + 1] || '';
  }
  return { structure: out, players, chips, sb0, depth: Math.round(st.startStack / (sb0 * 2)), levels: L, minutes: d,
    breakEvery: be, breakMin: p.breakMin, breaks: Math.floor((L - 1) / be), end: dur(L), endBlind: sbs[L - 1], reserve: RESERVE, pace: p.label,
    ratio: r, maxJump, tooShort, tooLong, fixHours, fixPace, maxRatio: p.max };
}

/* ---------- Fenêtres ITM à la place de celles du navigateur (confirm / prompt / alert) ----------
   Première ligne du message = titre, le reste = texte. Entrée valide, Échap annule. Renvoient une promesse. */
function qqDialog({ msg, input = false, def = '', ok, cancel = true, danger = false }) {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'modal-ov qq-dialog';
    const parts = String(msg).split('\n'), title = parts[0], rest = parts.slice(1).join('\n').trim();
    ov.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true"><h3>${esc(title)}</h3>${rest ? `<p class="qd-body">${esc(rest).replace(/\n/g, '<br>')}</p>` : ''}
      ${input ? '<input type="text" class="qd-input" maxlength="80">' : ''}
      <div class="modal-actions">${cancel ? `<button type="button" class="btn ghost" data-qd="0">${T('Annuler', 'Cancel', 'Cancelar')}</button>` : ''}
        <button type="button" class="btn primary${danger ? ' qd-danger' : ''}" data-qd="1">${esc(ok || 'OK')}</button></div></div>`;
    const inp = ov.querySelector('.qd-input'); if (inp) inp.value = def;
    const done = v => { ov.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const yes = () => done(input ? inp.value : true), no = () => done(input ? null : false);
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel ? no() : yes(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const f = document.activeElement; if (f && f.dataset && f.dataset.qd === '0') no(); else yes(); }
      else if (e.target !== inp) e.stopPropagation();   // pas de raccourci (espace = pause…) pendant la question
    };
    ov.addEventListener('click', e => { const b = e.target.closest('[data-qd]'); if (b) return b.dataset.qd === '1' ? yes() : no(); if (e.target === ov && cancel) no(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(ov);
    if (inp) { inp.focus(); inp.select(); } else ov.querySelector('[data-qd="1"]').focus();
  });
}
const askConfirm = msg => { const m = /^(Supprimer|Retirer|Désinscrire|Delete|Remove|Unregister|Eliminar|Quitar)/.exec(String(msg).trim()); return qqDialog({ msg, danger: !!m, ok: m ? T('Oui, ', 'Yes, ', 'Sí, ') + m[1].toLowerCase() : T('Confirmer', 'Confirm', 'Confirmar') }); };
const askText = (msg, def = '') => qqDialog({ msg, input: true, def, ok: T('Valider', 'OK', 'Aceptar') });
const askAlert = msg => qqDialog({ msg, cancel: false, ok: T('Compris', 'Got it', 'Entendido') });

/* =========================================================
   État & persistance
   ========================================================= */
const KEY_DB = 'chipclock.players.v1';

/* Tournoi « de base » (validé par Fiffou) : manche entre amis, 8 joueurs, 4 h 30, rythme Normal (niveaux de 20 min),
   tapis de 10 000 (≈ 100 grosses blindes), freezeout, payout 50/30/20. La structure vient de l'assistant
   (blindes régulières, payables avec la mallette si elle est indiquée) ; calculée une fois puis gardée en mémoire. */
const BASE_ASSIST = { players: 8, hours: 4.5, pace: 'normal' };
let baseCache = null;
function baseStructure(settings) {
  const key = minChip();
  if (!baseCache || baseCache.key !== key) baseCache = { key, plan: planStructure(BASE_ASSIST, settings) };
  return { plan: baseCache.plan, structure: baseCache.plan.structure.map(it => ({ ...it, id: uid() })) };
}
function defaultState() {
  const settings = { startStack: 10000, rebuyChips: 10000, addonChips: 10000, antes: false, anteFrom: 5, rebuysOn: false, addonsOn: false, rebuyUntil: 0, lateReg: false, regUntil: 0, reentryOn: false, reentryMax: 1, addonMax: 1, assist: { ...BASE_ASSIST } };
  const { plan, structure } = baseStructure(settings);
  settings.gen = { sbStart: plan.sb0, minutes: plan.minutes, levels: plan.levels + plan.reserve, breakEvery: plan.breakEvery, breakMin: plan.breakMin };
  return {
    id: uid(),
    createdAt: Date.now(),
    name: `Tournoi du ${new Date().toLocaleDateString('fr-FR')}`,
    settings,
    structure,
    table: { maxPlayers: 0, perTable: 9, finalTable: 9 },   // maxPlayers 0 = sans limite
    entrants: [],
    elimSeq: 0,
    payout: { places: 3, buyin: 10, rebuyCost: 10, addonCost: 10, added: 0, fee: 0, override: '', percents: [50, 30, 20], roundStep: 5, rounded: false,
      bountyMode: 'none', bounty: 5, freeroll: false, lots: [] },
    clock: { index: 0, remaining: structure[0].min * 60000, running: false, elapsed: 0, savedAt: Date.now() },
    sound: true,
    lastMoves: [],
    deal: null,       // deal enregistré : { at, method: 'icm' | 'chop', amounts: { idJoueur: centimes } }
    kos: [],          // journal des éliminations (bounty) : { victim, by, type: 'elim' | 'rebuy', at }
    seasonId: '',     // saison à laquelle le tournoi compte
    templateId: '',   // modèle dont il est issu
  };
}
/* Complète un tournoi enregistré avec les champs par défaut (compatibilité entre versions) */
function normalize(s) {
  const d = defaultState();
  const r = {
    ...d, ...s,
    settings: { ...d.settings, ...s.settings, gen: { ...d.settings.gen, ...(s.settings && s.settings.gen) } },
    table: { ...d.table, ...s.table }, payout: { ...d.payout, ...s.payout }, clock: { ...d.clock, ...s.clock },
  };
  // Anciens tournois : les antes commençaient au niveau 1
  if (!s.settings || s.settings.anteFrom == null) r.settings.anteFrom = 1;
  if (!s.settings || s.settings.lateReg == null) r.settings.lateReg = true;   // avant la case « Inscription tardive » : toujours permise
  if (!Array.isArray(r.structure)) r.structure = d.structure;
  if (!Array.isArray(r.entrants)) r.entrants = [];
  if (!Array.isArray(r.kos)) r.kos = [];
  return r;
}

/* Plusieurs tournois : un index (résumés) + une entrée par tournoi */
const KEY_INDEX = 'chipclock.index.v2';
const KEY_CURRENT = 'chipclock.current.v2';
const tKey = id => 'chipclock.t.' + id;
const clone = o => JSON.parse(JSON.stringify(o));

/* Écrit dans le stockage du navigateur ; s'il est plein, on le dit (sinon des joueurs ou des points de saison seraient perdus sans prévenir) */
function store(key, value) {
  try { localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); if (window.syncStored) syncStored(key); return true; }
  catch (e) { toast(T('Stockage du navigateur plein : exportez puis supprimez d\'anciens tournois', 'Browser storage is full: export, then delete old tournaments', 'Almacenamiento del navegador lleno: exporte y luego elimine torneos antiguos')); return false; }
}
function readIndex() { try { return JSON.parse(localStorage.getItem(KEY_INDEX)) || []; } catch (e) { return []; } }
function writeIndex(ix) { store(KEY_INDEX, ix); }
function readTournament(id) {
  try { const raw = localStorage.getItem(tKey(id)); return raw ? normalize(JSON.parse(raw)) : null; } catch (e) { return null; }
}
function metaOf(s) {
  const act = s.entrants.filter(e => !e.eliminated);
  const winner = act.length === 1 && s.entrants.length > 1 ? act[0].name : null;
  let level = 0, onBreak = false;
  s.structure.forEach((it, i) => { if (i <= s.clock.index && it.type === 'level') level++; if (i === s.clock.index) onBreak = it.type === 'pause'; });
  const started = s.clock.elapsed > 0 || s.entrants.some(e => e.eliminated);
  return {
    id: s.id, name: s.name, createdAt: s.createdAt, updatedAt: Date.now(),
    entries: s.entrants.length, active: act.length, winner, level, onBreak, running: !!s.clock.running,
    status: winner ? 'done' : started ? 'live' : 'new',
    pool: stats(s).pool, freeroll: isFreeroll(s), places: prizePlaces(s),
    seasonId: s.seasonId || '', seasonDate: s.seasonDate || '', groupId: s.groupId || '',
  };
}
function writeTournament(s) {
  if (store(tKey(s.id), s)) writeIndex([metaOf(s), ...readIndex().filter(m => m.id !== s.id)]);
}

function load() {
  let s = null;
  const id = localStorage.getItem(KEY_CURRENT);
  if (id) s = readTournament(id);
  if (!s) { const ix = readIndex().sort((a, b) => b.updatedAt - a.updatedAt); if (ix.length) s = readTournament(ix[0].id); }
  if (!s) { ghost = true; return freshState(); }
  return s;
}
/* « Tournoi fantôme » : aucun tournoi enregistré (première visite, ou dernier tournoi supprimé).
   On garde un tournoi par défaut en mémoire pour que l'appli fonctionne, mais il n'est enregistré
   que si l'organisateur l'ouvre vraiment (Nouveau tournoi, onglet Horloge…). */
let ghost = false;
let S = load();
/* Une fois : les manches de saison créées quand elles s'appelaient « Soirée N · date » deviennent « Manche N · date ».
   Seulement ce nom automatique, sur un tournoi de saison daté : un nom écrit à la main n'est jamais touché.
   Écriture directe (sans changer la date de mise à jour) pour ne pas modifier l'ordre des listes. */
function renameNights() {
  if (DISPLAY) return;
  try { if (localStorage.getItem('chipclock.mig.manche')) return; } catch (e) { return; }
  const auto = /^Soirée (\d+ · )/, ix = readIndex();
  ix.forEach(m => {
    if (!auto.test(m.name || '')) return;
    const t = m.id === S.id ? S : readTournament(m.id);
    if (!t || !t.seasonId || !t.seasonDate || !auto.test(t.name)) return;
    t.name = m.name = t.name.replace(auto, 'Manche $1');
    if (t !== S || !ghost) store(tKey(t.id), t);
  });
  writeIndex(ix);
  store('chipclock.mig.manche', '1');
}
/* Index absent (données reprises du compte en ligne par sync.js) : on le refait à partir des tournois présents */
function rebuildIndex() {
  if (DISPLAY || localStorage.getItem(KEY_INDEX)) return;
  const ix = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i), t = k.startsWith('chipclock.t.') && readTournament(k.slice(12));
    if (t) ix.push({ ...metaOf(t), updatedAt: t.clock.savedAt || t.createdAt });
  }
  if (ix.length) writeIndex(ix);
}
let DB = (() => { try { return JSON.parse(localStorage.getItem(KEY_DB)) || []; } catch (e) { return []; } })();
let lastSave = 0;
function save() {
  if (DISPLAY || ghost) return; // la fenêtre TV ne fait que lire ; le tournoi fantôme n'est pas enregistré
  S.clock.savedAt = Date.now();
  if (S.autoName) {
    const n = autoName(S), el = $('#tournamentName');
    if (n !== S.name) { S.name = n; if (el && document.activeElement !== el) el.value = n; }
  }
  writeTournament(S);
  try { localStorage.setItem(KEY_CURRENT, S.id); } catch (e) { }
  lastSave = Date.now();
}
function saveDB() { if (!DISPLAY) store(KEY_DB, DB); }

/* =========================================================
   Calculs
   ========================================================= */
/* Toutes ces fonctions travaillent sur le tournoi courant par défaut, ou sur un autre (classement de saison) */
const active = (s = S) => s.entrants.filter(e => !e.eliminated);
const seatingExists = () => S.entrants.some(e => !e.eliminated && e.table);

function levelNumbers() { let n = 0; return S.structure.map(it => (it.type === 'level' ? ++n : null)); }
/* Numéro du dernier niveau atteint à la ligne idx (une pause compte comme le niveau qui la précède) */
function levelReachedAt(idx) { let n = 0; for (let i = 0; i <= idx && i < S.structure.length; i++) if (S.structure[i].type === 'level') n++; return n; }
/* Fin des recaves : 'open' (avant), 'last' (dernier niveau, pause qui suit comprise), 'closed' (après), null (sans limite) */
function rebuyStatus(idx = S.clock.index) {
  const u = S.settings.rebuyUntil;
  if (!S.settings.rebuysOn || !u) return null;
  const lv = levelReachedAt(idx);
  return lv < u ? 'open' : lv === u ? 'last' : 'closed';
}
/* Fin des inscriptions (late reg) : même logique que les recaves, sur le niveau settings.regUntil (0 = sans limite).
   Sans inscription tardive : fermées dès que l'horloge a démarré. */
function regStatus(idx = S.clock.index) {
  if (S.settings.lateReg === false) return S.clock.elapsed > 0 || idx > 0 ? 'closed' : null;
  const u = Math.round(+S.settings.regUntil || 0);
  if (!u) return null;
  const lv = levelReachedAt(idx);
  return lv < u ? 'open' : lv === u ? 'last' : 'closed';
}
/* Temps restant avant la clôture : fin du niveau regUntil, pause qui suit comprise */
function regMsLeft() {
  const st = regStatus(); if (st !== 'open' && st !== 'last') return null;
  const u = Math.round(+S.settings.regUntil || 0);
  let ms = S.clock.remaining;
  for (let j = S.clock.index + 1; j < S.structure.length; j++) {
    if (S.structure[j].type === 'level' && levelReachedAt(j) > u) break;
    ms += itemMs(S.structure[j]);
  }
  return ms;
}
/* Gain d'un joueur : le montant du deal s'il y en a un, sinon celui de sa place */
function prizeOf(e, place, fin, s = S) {
  if (s.deal && s.deal.amounts && s.deal.amounts[e.id] != null) return s.deal.amounts[e.id];
  return place && place <= fin.length ? fin[place - 1] : 0;
}

function placesMap(s = S) {
  const N = s.entrants.length, res = {};
  s.entrants.filter(e => e.eliminated).sort((a, b) => a.elimOrder - b.elimOrder).forEach((e, k) => { res[e.id] = N - k; });
  const act = active(s);
  if (act.length === 1 && N > 1) res[act[0].id] = 1;
  return res;
}
const isFinished = (s = S) => active(s).length === 1 && s.entrants.length > 1;
const bountyOn = (s = S) => !isFreeroll(s) && (s.payout.bountyMode === 'ko' || s.payout.bountyMode === 'pko');

/* Type de club (réglage global, choisi au premier lancement) :
   'money' = club avec argent (buy-in, prizepool…) ; 'free' = club à lots (sans argent) : uniquement des freerolls avec lots,
   l'argent disparaît de toute l'appli. Rien n'est effacé quand on change : on masque seulement. */
let clubMode = (() => { try { return localStorage.getItem('chipclock.clubMode') || ''; } catch (e) { return ''; } })();
const freeClub = () => clubMode === 'free';
function setClubMode(m) {
  clubMode = m === 'free' ? 'free' : 'money';
  try { localStorage.setItem('chipclock.clubMode', clubMode); } catch (e) { }
  if (freeClub() && S && !S.payout.freeroll) { S.payout.freeroll = true; save(); }
  applyFormat(); populateBinds(); renderPayoutTable(); refreshData(); renderStructure();
  if (typeof renderLobby === 'function' && activeTab === 'lobby') renderLobby();
  if (activeTab === 'saison') renderSeason();
  const sel = document.getElementById('clubModeSel'); if (sel) sel.value = clubMode;
}
/* Freeroll : tournoi gratuit (bars, associations) où l'on gagne des lots saisis par l'organisateur, pas d'argent */
const isFreeroll = (s = S) => freeClub() || !!(s && s.payout && s.payout.freeroll);
const lotOf = (s, place) => String(((s.payout && s.payout.lots) || [])[place - 1] || '').trim();
/* Freeroll sans aucun lot de manche (lots seulement en fin de saison) : ni bulle, ni main par main, ni « dans les lots » */
/* Freeroll : places récompensées = jusqu'au dernier lot écrit (une place sans lot ne déclenche pas la bulle) */
const lastLot = s => { let n = 0; for (let i = 1; i <= (s.payout.places || 0); i++) if (lotOf(s, i)) n = i; return n; };
const nightLots = (s = S) => !(s.payout && s.payout.freeroll) || lastLot(s) > 0;   // drapeau du tournoi lui-même : un ancien tournoi avec argent garde ses places payées
const prizePlaces = (s = S) => !(s.payout && s.payout.freeroll) ? s.payout.places : lastLot(s);
function stats(s = S) {
  const e = s.entrants, p = s.payout, st = s.settings;
  const entries = e.length, reentries = sum(e.map(x => x.reentries || 0)), paid = entries + reentries;   // paid : entrées payées (re-entries comprises)
  const rebuys = st.rebuysOn === false ? 0 : sum(e.map(x => x.rebuys)), addons = st.addonsOn === false ? 0 : sum(e.map(x => x.addons));
  if (isFreeroll(s)) return { entries, reentries, paid, rebuys, addons, active: active(s).length, pool: 0, fees: 0, bounties: 0, forced: false,
    chips: paid * st.startStack + rebuys * st.rebuyChips + addons * st.addonChips };
  const gross = paid * p.buyin + rebuys * p.rebuyCost + addons * p.addonCost;
  const fees = paid * p.fee;
  const bounties = bountyOn(s) ? (paid + rebuys) * p.bounty : 0;
  let pool = gross - fees - bounties + p.added, forced = false;
  if (String(p.override).trim() !== '' && isFinite(num(p.override, NaN))) { pool = num(p.override); forced = true; }
  const chips = paid * st.startStack + rebuys * st.rebuyChips + addons * st.addonChips;
  return { entries, reentries, paid, rebuys, addons, active: active(s).length, pool: Math.max(0, pool), fees, bounties, forced, chips };
}

/* Bounties : on rejoue le journal des éliminations (S.kos) pour connaître les primes de chacun.
   KO classique : l'éliminateur gagne la prime fixe. PKO : il gagne la moitié de la tête, l'autre moitié s'ajoute à sa propre tête. */
function bountyState(s = S) {
  const B = s.payout.bounty, pko = s.payout.bountyMode === 'pko';
  const head = {}, cash = {}, kos = {};
  s.entrants.forEach(e => { head[e.id] = B; cash[e.id] = 0; kos[e.id] = 0; });
  let unassigned = 0;
  (s.kos || []).forEach(ev => {
    if (ev.type === 'reentry') { head[ev.victim] = B; return; }   // nouvelle entrée : tête neuve, rien à payer
    const h = head[ev.victim] != null ? head[ev.victim] : B;
    const won = pko ? h / 2 : B;
    if (ev.by && cash[ev.by] != null) { cash[ev.by] += won; kos[ev.by]++; if (pko) head[ev.by] += h / 2; }
    else unassigned += pko ? h : B;
    head[ev.victim] = ev.type === 'rebuy' ? B : 0;
  });
  // Tournoi terminé sur un deal : chaque joueur du deal récupère sa propre tête
  if (s.deal && s.deal.ended) (s.deal.endedIds || []).forEach(id => { if (head[id]) { cash[id] += head[id]; head[id] = 0; } });
  // Le vainqueur récupère sa propre tête
  if (isFinished(s)) { const w = active(s)[0]; cash[w.id] += head[w.id]; head[w.id] = 0; }
  return { head, cash, kos, unassigned };
}

/* Arrondi des gains : chaque gain au multiple de `step`, la somme reste EXACTEMENT égale au prizepool.
   Le reste (toujours positif, plus petit que le pas) va au 1er : il touche donc toujours au moins autant que le 2e. Tout en centimes. */
function roundAmounts(raw, P, step) {
  const r = raw.map(x => Math.floor(x / step + 1e-9) * step);   // on arrondit d'abord tout le monde vers le bas…
  let diff = P - sum(r), guard = 2000;
  while (diff >= step && guard--) {               // …puis on rend un pas à ceux qui ont perdu le plus à l'arrondi
    let best = 0, bv = -Infinity;
    raw.forEach((x, i) => { const v = x - r[i]; if (v > bv + 1e-9) { bv = v; best = i; } });
    r[best] += step; diff -= step;
  }
  const desc = raw.every((x, i) => i === 0 || x <= raw[i - 1] + 1e-9);
  if (desc) r.sort((a, b) => b - a);
  r[0] += diff;
  return { amounts: r, remainder: diff };
}

function payoutCalc(s = S) {
  const st = stats(s);
  const P = Math.round(st.pool * 100);
  const pct = s.payout.percents;
  const sumPct = Math.round(sum(pct) * 1000) / 1000;
  /* Moins d'inscrits que de places payées : on ne paie que les places qui ont un joueur, la part des autres est répartie (sinon l'argent disparaît) */
  const n = s.entrants.length, head = pct.slice(0, n), hs = sum(head);
  const eff = sumPct === 100 && n >= 1 && n < pct.length && hs > 0 ? [...head.map(x => (x * 100) / hs), ...pct.slice(n).map(() => 0)] : pct;
  const raw = eff.map(x => (P * x) / 100);
  let exact = raw.map(x => Math.round(x));
  if (sumPct === 100 && exact.length) exact[0] += P - sum(exact);
  let rounded = null, remainder = 0;
  if (s.payout.rounded && sumPct === 100 && P > 0) ({ amounts: rounded, remainder } = roundAmounts(raw, P, Math.round(s.payout.roundStep * 100)));
  return { st, P, pct, sumPct, raw, exact, rounded, remainder, final: rounded || exact };
}

/* =========================================================
   Horloge
   ========================================================= */
/* Fenêtre « Écran TV » : même page avec ?tv — affichage seul, synchronisé, sans son ni sauvegarde */
const DISPLAY = new URLSearchParams(location.search).has('tv');

let silent = DISPLAY, lastTick = Date.now(), renderedIndex = -1;
const cur = () => S.structure[S.clock.index];
const itemMs = it => (it ? it.min * 60000 : 0);

/* Les sons sont programmés à l'avance (voir scheduleClockSounds) : ils tombent pile même si l'onglet est
   en arrière-plan. Ici on ne gère que l'avancement du temps et l'annonce vocale. */
function advanceBy(dt) {
  if (!S.structure.length) return;
  S.clock.elapsed += dt;
  S.clock.remaining -= dt;
  while (S.clock.remaining <= 0) {
    if (S.clock.index >= S.structure.length - 1) {
      if (DISPLAY) { S.clock.remaining = 0; break; }   // la TV attend le niveau que l'organisateur ajoute
      // Fin de la structure : on ajoute un niveau dans la même progression, le tournoi continue
      S.structure.push(newLevelAfter(S.structure.length - 1));
      if (!silent) { renderStructure(); scheduleClockSounds(); toast(T('Fin de la structure : un niveau a été ajouté', 'End of the structure: a level was added', 'Fin de la estructura: se añadió un nivel')); }
    }
    const carry = S.clock.remaining;
    S.clock.index++;
    S.clock.remaining = itemMs(cur()) + carry;
    if (!silent) { announceLevel(); save(); }
  }
}
/* Nombres en toutes lettres pour la voix.
   Beaucoup de voix lisent « 500 » comme « cinq cents » en prononçant le mot anglais « cents ».
   On écrit donc « cent » avec une orthographe phonétique (« sans », qui se prononce pareil) :
   ce texte n'est jamais affiché, il est seulement lu à voix haute. */
const FR_UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const FR_TENS = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
function frBelow100(n) {
  if (n < 17) return FR_UNITS[n];
  if (n < 20) return 'dix-' + FR_UNITS[n - 10];
  const t = Math.floor(n / 10), u = n % 10;
  if (t === 7 || t === 9) {                       // 70-79 et 90-99 : soixante-dix…, quatre-vingt-dix…
    if (t === 7 && u === 1) return 'soixante et onze';
    return FR_TENS[t] + '-' + frBelow100(10 + u);
  }
  if (u === 0) return FR_TENS[t];
  if (u === 1 && t < 8) return FR_TENS[t] + ' et un';
  return FR_TENS[t] + '-' + FR_UNITS[u];
}
function frBelow1000(n) {
  const h = Math.floor(n / 100), r = n % 100;
  const hs = h === 0 ? '' : h === 1 ? 'sans' : FR_UNITS[h] + ' sans';
  return [hs, r ? frBelow100(r) : ''].filter(Boolean).join(' ');
}
function sayNumber(n) {
  n = Math.round(Math.abs(n));
  if (n === 0) return 'zéro';
  const parts = [];
  const mil = Math.floor(n / 1e6), th = Math.floor((n % 1e6) / 1000), r = n % 1000;
  if (mil) parts.push(mil === 1 ? 'un million' : frBelow1000(mil) + ' millions');
  if (th) parts.push(th === 1 ? 'mille' : frBelow1000(th) + ' mille');
  if (r) parts.push(frBelow1000(r));
  return parts.join(' ');
}
/* Texte libre (note de pause) : les nombres sont dits en toutes lettres */
const sayText = t => String(t).replace(/\d+/g, m => sayNumber(+m));
function levelSpeech(n, sb, bb, ante) {
  return `Niveau ${sayNumber(n)}. Blindes ${sayNumber(sb)}, ${sayNumber(bb)}.` + (ante ? ` Big blind ante ${sayNumber(ante)}.` : '');
}
function announceLevel() {
  const it = cur(); if (!it) return;
  let txt;
  if (it.type === 'pause') txt = `Pause de ${sayNumber(it.min)} minutes.` + (it.note ? ' ' + sayText(it.note) + '.' : '');
  else txt = levelSpeech(levelNumbers()[S.clock.index], it.sb, it.bb, S.settings.antes ? it.ante : 0);
  const rs = rebuyStatus(), was = rebuyStatus(S.clock.index - 1);
  if (rs === 'closed' && was === 'last') txt += ' Fin des recaves.';
  else if (rs === 'last' && was === 'open') txt += ' Dernier niveau de recave.';
  levelVoice = setTimeout(() => speak(txt), 1400);
}
let levelVoice = 0;
/* Une pause faite ailleurs juste avant la fin du niveau ramène au niveau d'avant : on n'annonce pas les blindes */
function hushLevel(was) { if (S.clock.index < was) { clearTimeout(levelVoice); if ('speechSynthesis' in window) speechSynthesis.cancel(); } }
function goTo(index) {
  if (index < 0 || index >= S.structure.length) return;
  checkpoint(index > S.clock.index ? 'Niveau suivant' : index < S.clock.index ? 'Niveau précédent' : 'Redémarrage du niveau', 'clock');
  S.clock.index = index;
  S.clock.remaining = itemMs(cur());
  save(); renderBoard(); renderStructure(); renderClock(); scheduleClockSounds();
}
function toggleRun() {
  if (!S.structure.length) return;
  if (!S.clock.running && isFinished()) return toast(T('Tournoi terminé', 'Tournament over', 'Torneo terminado'));
  if (!S.clock.running && S.clock.remaining <= 0) {   // bloqué à 00:00 en fin de structure (anciennes versions) : on ajoute un niveau et on repart
    S.structure.push(newLevelAfter(S.structure.length - 1));
    S.clock.index = S.structure.length - 1; S.clock.remaining = itemMs(cur());
    renderStructure(); renderBoard(); announceLevel();
  }
  S.clock.running = !S.clock.running;
  lastTick = Date.now();
  ensureAudio();
  save(); renderClock(); scheduleClockSounds(); updateWakeLock();
}
function addTime(ms) {
  checkpoint(ms > 0 ? 'Ajout d\'une minute' : 'Retrait d\'une minute', 'clock');
  S.clock.remaining = Math.max(1000, S.clock.remaining + ms); save(); renderClock(); scheduleClockSounds();
}

/* Empêche l'écran de se mettre en veille (horloge en marche, écran Horloge affiché, ou fenêtre TV) */
let wakeLock = null;
async function updateWakeLock() {
  const want = DISPLAY || S.clock.running || activeTab === 'tournoi';
  try {
    if (want && !wakeLock && document.visibilityState === 'visible' && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
  } catch (e) { /* refusé (batterie faible, navigateur non compatible…) */ }
}

/* Annonce vocale (synthèse vocale du navigateur), désactivable */
/* Trois réglages : 'auto' (par défaut), 'on' (toujours), 'off' (jamais).
   Auto : la voix ne parle qu'à partir de 2 tables. À une seule table tout le monde voit l'écran, la voix ferait doublon ;
   dans une salle à plusieurs tables, la moitié des joueurs tournent le dos à la TV. (Retour de la soirée test à 8.) */
let voiceMode = (() => { try { const v = localStorage.getItem('chipclock.voice'); return v === 'on' || v === 'off' ? v : 'auto'; } catch (e) { return 'auto'; } })();
function tablesInPlay() {
  const act = active(), seated = new Set(act.filter(e => e.table).map(e => e.table));
  return seated.size || Math.ceil(act.length / (S.table.perTable || 9));
}
const voiceOn = () => voiceMode === 'on' || (voiceMode === 'auto' && tablesInPlay() >= 2);
/* Les voix dépendent du navigateur et du système. On choisit automatiquement la plus naturelle :
   voix « Natural / Online » (Edge), puis « Google » (Chrome), puis les voix « Premium / Enhanced » (Mac). */
function voiceScore(v) {
  let s = 0;
  if (/natural|neural|online/i.test(v.name)) s += 100;
  if (/google/i.test(v.name)) s += 60;
  if (/premium|enhanced|amélioré/i.test(v.name)) s += 40;
  if (/fr-FR/i.test(v.lang)) s += 5;
  return s;
}
function frenchVoices() {
  if (!('speechSynthesis' in window)) return [];
  return speechSynthesis.getVoices().filter(v => /^fr/i.test(v.lang)).sort((a, b) => voiceScore(b) - voiceScore(a) || a.name.localeCompare(b.name));
}
function chosenVoice() {
  const list = frenchVoices();
  let saved = ''; try { saved = localStorage.getItem('chipclock.voiceName') || ''; } catch (e) { }
  return list.find(v => v.name === saved) || list[0] || null;
}
function speak(text, force = false, tone = null) {   // tone { rate, pitch } : voix plus posée et plus haute pour les grands moments (selon la voix du système, l'effet est plus ou moins marqué)
  if ((!voiceOn() && !force) || DISPLAY || !('speechSynthesis' in window)) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR';
    const v = chosenVoice();
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = tone ? tone.rate : 1;
    if (tone) u.pitch = tone.pitch;
    speechSynthesis.speak(u);
  } catch (e) { }
}
function renderVoiceSelect() {
  const sel = $('#voiceSelect'); if (!sel) return;
  const list = frenchVoices(), cur = chosenVoice();
  sel.innerHTML = list.length
    ? list.map(v => `<option value="${esc(v.name)}" ${cur && v.name === cur.name ? 'selected' : ''}>${esc(v.name.replace(/^Microsoft\s+/i, ''))}${voiceScore(v) >= 60 ? ' ★' : ''}</option>`).join('')
    : '<option value="">Aucune voix française trouvée</option>';
  const best = list[0];
  $('#voiceHint').textContent = !list.length ? 'Votre navigateur ne propose pas de voix française.'
    : voiceScore(best) >= 60 ? 'Les voix marquées ★ sont les plus naturelles.'
    : 'Seules des voix basiques sont disponibles dans ce navigateur. Pour des voix naturelles, ouvrez ITM dans Microsoft Edge (voix « Natural ») ou Google Chrome (voix « Google français »).';
}

function msToNextBreak() {
  const it = cur();
  if (!it) return null;
  if (it.type === 'pause') return 0;
  let ms = S.clock.remaining;
  for (let i = S.clock.index + 1; i < S.structure.length; i++) {
    if (S.structure[i].type === 'pause') return ms;
    ms += itemMs(S.structure[i]);
  }
  return null;
}

let lastSchedule = 0;
let regPrev = null;   // dernier temps restant d'inscription vu (annonces « plus que 5 minutes » et « fin des inscriptions »)
function checkRegAnnounce() {
  const left = regMsLeft(), st = regStatus();
  if (S.clock.running && regPrev != null) {
    if (regPrev > 5 * 60000 && left != null && left <= 5 * 60000) {
      speak(T('Plus que cinq minutes pour s\'inscrire.', 'Five minutes left to register.', 'Quedan cinco minutos para inscribirse.'));
      toast(T('⏳ Plus que 5 minutes pour s\'inscrire', '⏳ 5 minutes left to register', '⏳ Quedan 5 minutos para inscribirse'));
    }
    if (st === 'closed') {
      speak(T('Fin des inscriptions.', 'Registration is closed.', 'Fin de las inscripciones.'));
      toast(T('Fin des inscriptions', 'Registration closed', 'Fin de las inscripciones'));
    }
  }
  regPrev = left;
}
/* Annonces (règles de la maison, message du jour, sponsor) : une par une, à tour de rôle avec le nom du tournoi sur
   l'horloge et avec les derniers éliminés en bas de la TV. Le tour dépend de l'heure. Pendant une pause, sa note
   (color-up) reste affichée ; pendant le main par main, les annonces s'effacent. */
const annData = () => { try { return { text: '', every: 12, ...JSON.parse(localStorage.getItem('chipclock.ann') || '{}') }; } catch (e) { return { text: '', every: 12 }; } };
function annNow(alone = false) {   // alone : rien d'autre à montrer, pas de tour vide
  const it = cur();
  if (S.h4h && S.h4h.on) return '';
  if (it && it.type === 'pause' && it.note && !isFinished()) return it.note;
  const a = annData(), lines = String(a.text || '').split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const turns = alone ? lines : ['', ...lines];
  return turns[Math.floor(Date.now() / (Math.max(4, +a.every || 12) * 1000)) % turns.length];
}
function replayIn(el) { el.classList.remove('ann-in'); void el.offsetWidth; el.classList.add('ann-in'); }
function renderTicker() {
  const el = $('#ticker'), t = annNow();
  if (put(el, esc(t))) { el.hidden = !t; replayIn(t ? el : $('#infoTitle')); }
}
/* Après un déplacement validé : « Bruno → table 3, siège 1 » sur l'horloge et l'écran TV pendant 1 minute,
   et à voix haute si l'annonce vocale est activée (le joueur se déplace de lui-même). */
const MOVE_NOTICE_MS = 60000;
const brokenTxt = b => b.length > 1 ? T(`Tables ${b.join(' et ')} cassées`, `Tables ${b.join(' and ')} broken`, `Mesas ${b.join(' y ')} rotas`) : T(`Table ${b[0]} cassée`, `Table ${b[0]} broken`, `Mesa ${b[0]} rota`);
function announceMoves(items, broken = []) {
  if (playersPhase() !== 'jeu') return;   // avant le départ, personne n'est encore assis : ni voix ni bandeau
  S.moveNotice = { at: Date.now(), items, broken };
  const say = items.map(m => T(`${m.name}, table ${m.table}, siège ${m.seat}.`, `${m.name}, table ${m.table}, seat ${m.seat}.`, `${m.name}, mesa ${m.table}, asiento ${m.seat}.`)).join(' ');
  const head = broken.length ? `${brokenTxt(broken)}. ` : '';
  speak(head + say, broken.length > 0 && voiceMode !== 'off');   // table finale : plus qu'une table après coup, il faut quand même le dire
}
function movesNow() { const n = S.moveNotice; return n && n.items && n.items.length && Date.now() - n.at < MOVE_NOTICE_MS ? n : null; }
const seatTxt = m => T(`table ${m.table}, siège ${m.seat}`, `table ${m.table}, seat ${m.seat}`, `mesa ${m.table}, asiento ${m.seat}`);
function renderMoveNotice() {
  const el = $('#moveNotice'), n = movesNow();
  if (put(el, n ? n.items.map(m => `<span><b>${esc(m.name)}</b> → ${seatTxt(m)}</span>`).join('') : '')) { el.hidden = !n; replayIn(el); }
}
function tick() {
  const now = Date.now();
  if (S.clock.running) advanceBy(now - lastTick);
  lastTick = now;
  renderClock();
  if (activeTab === 'home') renderHomeClock();
  if (!DISPLAY) { renderTicker(); renderMoveNotice(); }
  checkRegAnnounce();
  if (S.clock.running && now - lastSave > 2000) save();
  if (S.clock.running && now - lastSchedule > 30000) scheduleClockSounds();  // recale régulièrement
}

/* Son (Web Audio, aucun fichier nécessaire) */
let actx = null;
function ensureAudio() {
  if (DISPLAY) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume().then(scheduleClockSounds).catch(() => { });
  } catch (e) { }
}
/* Joue une suite de notes : [fréquence, début (s), durée (s), forme d'onde, volume], éventuellement dans `delay` secondes.
   Renvoie le groupe de notes programmées (pour pouvoir l'annuler). */
function playNotes(notes, delay = 0) {
  if (!S.sound || DISPLAY) return null;
  ensureAudio();
  if (!actx) return null;
  const t0 = actx.currentTime + 0.02 + Math.max(0, delay);
  const group = { start: t0, oscs: [] };
  notes.forEach(([freq, start, dur, type = 'sine', vol = 0.35]) => {
    const o = actx.createOscillator(), g = actx.createGain();
    const t = t0 + start;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(actx.destination);
    o.start(t); o.stop(t + dur + 0.05);
    group.oscs.push(o);
  });
  return group;
}
function beep(freq = 880, dur = 0.15, times = 1) {
  playNotes(Array.from({ length: times }, (_, i) => [freq, i * (dur + 0.12), dur]));
}
/* ----- Sons « cinéma » (choisis à l'écoute le 10/12, docs/maquette/sons.html et bulle.html) -----
   Chaque son est une petite partition programmée à l'avance sur l'horloge de la carte son ; les sources sont rangées dans
   `fxRec` pour pouvoir annuler les sons de l'horloge quand on la modifie. Aucun fichier : tout est fabriqué ici. */
let fxBus = null, fxRec = null;
function fxNodes() {
  if (fxBus && fxBus.ctx === actx) return fxBus;
  const comp = actx.createDynamicsCompressor(), out = actx.createGain(), room = actx.createConvolver(), wet = actx.createGain();
  const n = Math.floor(actx.sampleRate * 2.8), buf = actx.createBuffer(2, n, actx.sampleRate);   // salle imitée par du bruit qui s'éteint
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3; }
  room.buffer = buf; wet.gain.value = .4; out.gain.value = .8;
  room.connect(wet); wet.connect(comp); out.connect(comp); comp.connect(actx.destination);
  return fxBus = { ctx: actx, out, room };
}
function fxOut(src, node, t, dur, room = 1) {
  const b = fxNodes(); node.connect(b.out);
  if (room) { const r = actx.createGain(); r.gain.value = room; node.connect(r); r.connect(b.room); }
  src.start(t); src.stop(t + dur + .1); if (fxRec) fxRec.push(src);
}
const fxEnv = (g, t, a, peak, dur) => { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + dur); };
function fxOsc(type, f, t, dur, peak, a = .01, f2) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + Math.max(a, dur * .5));
  fxEnv(g, t, a, peak, dur); o.connect(g); fxOut(o, g, t, dur);
}
function fxNoise(t, dur, peak, type, f, f2, a = .005) {
  const len = Math.ceil(actx.sampleRate * (dur + .1)), buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = actx.createBufferSource(), fl = actx.createBiquadFilter(), g = actx.createGain();
  s.buffer = buf; fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + a);
  fxEnv(g, t, a, peak, dur); s.connect(fl).connect(g); fxOut(s, g, t, dur);
}
function fxSweep(t, dur, peak, f, f2, from, to, type = 'bandpass') {   // souffle qui traverse l'écran de gauche à droite
  const len = Math.ceil(actx.sampleRate * (dur + .1)), buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = actx.createBufferSource(), fl = actx.createBiquadFilter(), g = actx.createGain(), pn = actx.createStereoPanner();
  s.buffer = buf; fl.type = type; fl.Q.value = 2; fl.frequency.setValueAtTime(f, t); fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + dur * .45); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  pn.pan.setValueAtTime(from, t); pn.pan.linearRampToValueAtTime(to, t + dur);
  s.connect(fl).connect(g).connect(pn); fxOut(s, pn, t, dur);
}
/* Une note faite de plusieurs partiels : [rapport de fréquence, volume relatif, durée relative] */
function fxTone(t, f, dur, { type = 'sine', vol = .3, a = .01, partials = [[1, 1, 1]], rev = .25, glide = 0 } = {}) {
  partials.forEach(([r, g, d]) => {
    const o = actx.createOscillator(), e = actx.createGain(), end = t + dur * d;
    o.type = type; o.frequency.setValueAtTime(f * r, t); if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, glide * r), end);
    e.gain.setValueAtTime(.0001, t); e.gain.exponentialRampToValueAtTime(Math.max(.0002, vol * g), t + a); e.gain.exponentialRampToValueAtTime(.0001, end);
    o.connect(e); fxOut(o, e, t, dur * d, rev * .8);
  });
}
const FX_BELL = [[1, 1, 1], [2.76, .5, .6], [5.4, .25, .4], [8.93, .12, .25]];
const fxBell = (t, f, dur = 1.6, vol = .3, rev = .35) => fxTone(t, f, dur, { vol, a: .003, partials: FX_BELL, rev });
const fxMarimba = (t, f, vol = .35, dur = .5) => fxTone(t, f, dur, { vol, a: .002, partials: [[1, 1, 1], [4, .35, .25], [10, .1, .1]], rev: .15 });
const fxGong = (t, f, dur = 4, vol = .3) => fxTone(t, f, dur, { vol, a: .01, partials: [[1, 1, 1], [1.504, .6, .9], [2, .5, .8], [2.74, .4, .6], [4.1, .2, .4]], rev: .4 });
const fxHarpe = (t, f, vol = .3) => fxTone(t, f, 1.4, { vol, a: .004, partials: [[1, 1, 1], [2, .4, .5], [3, .2, .3]], rev: .4 });
function fxBrass(t, notes, dur, peak) {   // accord de cuivres : deux scies légèrement désaccordées par note, filtre qui s'ouvre
  notes.forEach(f => [-8, 8].forEach(c => {
    const o = actx.createOscillator(), fl = actx.createBiquadFilter(), g = actx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = c;
    fl.type = 'lowpass'; fl.frequency.setValueAtTime(220, t); fl.frequency.exponentialRampToValueAtTime(2800, t + .12); fl.frequency.exponentialRampToValueAtTime(700, t + dur);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + .05); g.gain.setValueAtTime(peak, t + dur * .55); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(fl).connect(g); fxOut(o, g, t, dur);
  }));
}
const fxPad = (t, notes, dur, peak, type = 'triangle', a = 1) => notes.forEach(f => fxOsc(type, f, t, dur, peak, a));   // accord tenu
const fxHit = (t, f, v) => { fxOsc('sawtooth', f, t, .3, .07, .004); fxOsc('sine', 60, t, .25, v, .002, 40); };   // coup sec : un son aigu et un coup grave
const fxBoom = (t, notes) => {   // l'impact : coup très grave, souffle, cuivres graves
  fxOsc('sine', 48, t, 4.2, .9, .004, 28); fxOsc('sine', 96, t, 1.4, .5, .004, 40); fxNoise(t, .6, .5, 'lowpass', 900);
  fxBrass(t, notes, 3.4, .05); fxNoise(t, 2.8, .14, 'highpass', 6000);
};
/* Lance une partition `build(t)` dans `delay` secondes ; renvoie le groupe de sources (annulable). Rien si le son est coupé, sur la TV,
   ou si le navigateur n'a pas encore autorisé le son (un son qui partirait en retard ne serait plus calé sur l'image). */
function fxPlay(build, delay = 0) {
  if (!S.sound || DISPLAY) return null;
  ensureAudio();
  if (!actx || actx.state !== 'running') return null;
  const group = { start: actx.currentTime + .02 + Math.max(0, delay), oscs: [] };
  fxRec = group.oscs; try { build(group.start); } finally { fxRec = null; }
  return group;
}
const SFX = {
  // Plus qu'une minute : « sonar », un ping avec un long écho, deux fois
  oneMinute: d => fxPlay(t => [0, 1.2].forEach(x => {
    fxTone(t + x, 880, 1.2, { vol: .3, a: .004, partials: [[1, 1, 1], [2, .25, .5]], rev: .7 });
    fxTone(t + x + .38, 880, 1, { vol: .12, a: .004, rev: .7 }); fxTone(t + x + .76, 880, .9, { vol: .05, a: .004, rev: .7 });
  }), d),
  // Compte à rebours : marimba, une octave plus haut et plus long sur le « 1 »
  countdown: (n, d) => fxPlay(t => n === 1 ? fxMarimba(t, 1760, .4, .9) : fxMarimba(t, 880, .3, .25), d),
  // Nouveau niveau : un coup de gong profond, puis un scintillement de cloches qui monte
  newLevel: d => fxPlay(t => { fxGong(t, 110, 3.5, .35); [1046.5, 1318.5, 1568, 2093].forEach((f, i) => fxBell(t + .35 + i * .12, f, 1.4, .16, .5)); }, d),
  // Pause : cascade de harpe qui descend
  pause: d => fxPlay(t => [880, 784, 659.3, 587.3, 523.3, 440, 392].forEach((f, i) => fxHarpe(t + i * .17, f, .26)), d),
  // La bulle éclate : t = début de l'effet ; l'impact tombe 1 s après (montée de l'anneau)
  burst: d => fxPlay(t => {
    const I = t + 1, LET = [.12, .2, .36, .44];   // les lettres I, T, M, ! apparaissent juste après l'impact
    [0, .25, .45, .6, .72, .82, .9, .96].forEach((x, i) => fxOsc('sine', 62, t + x, .3, .12 + i * .07, .004, 38));   // battements qui accélèrent
    fxNoise(t, 1.03, .3, 'lowpass', 150, 3500, 1); fxOsc('sawtooth', 55, t, 1.03, .04, 1, 220);
    fxBoom(I, [73.4, 110, 146.8, 220]);
    [293.7, 370, 440, 587.3].forEach((f, i) => fxHit(I + LET[i], f, .3));
    fxNoise(I + .5, .35, .3, 'bandpass', 6000); fxBell(I + .5, 1318.5, 1.2, .1);   // l'écusson se pose
    fxPad(I + .3, [146.8, 220, 293.7, 370], 6.4, .035, 'sawtooth');
    fxSweep(I + .4, 1.3, .12, 400, 5000, -.9, .9, 'lowpass'); fxSweep(I + 3, 1.3, .07, 400, 5000, -.9, .9, 'lowpass');   // les deux reflets
    [0, 1, 2, 3, 4].forEach(i => fxOsc('square', 700 * (1 - i * .07), I + 6.02 + i * .08, .35, .06, .004));   // les chiffres reviennent
    fxOsc('sine', 55, I + 6.2, 2.4, .3, .5);
  }, d),
  // Vainqueur du tournoi : t = arrivée de l'écran. 3e à 1 s, 2e à 1,8 s, le nom à 2,8 s, le lot à 3,3 s, le classement à 3,7 s
  win: d => fxPlay(t => {
    fxHit(t + 1, 293.7, .3); fxHit(t + 1.8, 370, .4);
    fxNoise(t + 2.25, .58, .3, 'lowpass', 200, 4000, .55); fxOsc('sawtooth', 73.4, t + 2.25, .58, .04, .55, 293.7);   // le nom monte
    fxBoom(t + 2.8, [73.4, 110, 146.8, 220, 293.7]);
    fxBell(t + 3.3, 1318.5, 1.4, .1); fxBell(t + 3.38, 1760, 1.4, .08);
    fxSweep(t + 3.3, 1, .08, 400, 5000, -.9, .9, 'lowpass');
    fxPad(t + 2.9, [146.8, 220, 293.7, 370], 3.4, .035, 'sawtooth', .8);
    fxBell(t + 4.2, 587.3, 2.4, .1);
  }, d),
  // Champion de la saison : t = arrivée de l'écran (8 s). Table qui grandit 0 à 1 s, 3e à 1,4 s, 2e à 2,5 s, néons de 3,7 à 6,4 s,
  // projecteurs de 3,6 à 6,5 s, nom à 6,2 s (scintille, puis s'impose à 6,5 s), lot à 7,1 s
  champ: d => fxPlay(t => {
    fxNoise(t, 1, .3, 'lowpass', 120, 2500, 1); fxOsc('sawtooth', 55, t, 1, .04, 1, 220); fxOsc('sine', 70, t + 1, 1.6, .45, .01, 40);
    fxBell(t + .85, 1318.5, 1.4, .08);
    fxHit(t + 1.4, 293.7, .3); fxHit(t + 2.5, 370, .4);
    fxOsc('triangle', 110, t + 3, 3.5, .07, 3.3, 440);   // un grondement monte pendant que les néons s'allument
    for (let k = 0; k < 10; k++) {
      const n = t + 3.7 + k * .22;   // chaque néon s'allume avec son petit scintillement
      fxNoise(n + .06, .05, .14, 'bandpass', 4500, 0, .002); fxNoise(n + .2, .07, .18, 'bandpass', 4500, 0, .002); fxNoise(n + .26, .04, .08, 'bandpass', 4500, 0, .002);
      fxOsc('sine', 1800 + k * 90, n + .2, .18, .05, .002);
    }
    fxSweep(t + 3.1, 3.4, .1, 300, 6000, -.9, .9, 'lowpass');
    fxPad(t + 3.9, [146.8, 220, 293.7, 370], 2.4, .03, 'sawtooth', 2.2);
    fxOsc('sine', 60, t + 6.1, .5, .4, .004, 40);
    const N = t + 6.2;
    fxNoise(N + .08, .06, .2, 'bandpass', 4500, 0, .002); fxNoise(N + .16, .05, .14, 'bandpass', 4500, 0, .002);
    fxBoom(N + .28, [73.4, 110, 146.8, 220, 293.7]);
    fxBell(t + 7.1, 1318.5, 1.6, .1); fxBell(t + 7.2, 1760, 1.6, .08); fxSweep(t + 7.1, .8, .06, 400, 5000, -.9, .9, 'lowpass');
  }, d),
};

/* Programme à l'avance tous les sons de l'heure à venir, à l'horloge interne de la carte son.
   Recalculé à chaque action sur l'horloge et toutes les 30 s. */
let scheduledGroups = [];
function cancelScheduledSounds() {
  if (!actx) { scheduledGroups = []; return; }
  const now = actx.currentTime;
  scheduledGroups = scheduledGroups.filter(g => {
    if (g.start > now + 0.05) { g.oscs.forEach(o => { try { o.stop(0); o.disconnect(); } catch (e) { } }); return false; }
    return g.start > now - 5; // garde les sons en cours de lecture
  });
}
function scheduleClockSounds() {
  lastSchedule = Date.now();
  if (DISPLAY) return;
  cancelScheduledSounds();
  if (!S.sound || !S.clock.running || !S.structure.length || !actx || actx.state !== 'running') return;
  const HORIZON = 60 * 60000, ev = [];
  const itemEvents = (it, endIn) => {
    if (it.type === 'level' && endIn - 60000 > 0 && itemMs(it) > 60000) ev.push([endIn - 60000, d => SFX.oneMinute(d)]);
    for (let s = 5; s >= 1; s--) if (endIn - s * 1000 > 0) ev.push([endIn - s * 1000, d => SFX.countdown(s, d)]);
  };
  let t = S.clock.remaining;
  itemEvents(cur(), t);
  let k = S.clock.index + 1;
  for (; k < S.structure.length && t < HORIZON; k++) {
    const it = S.structure[k];
    ev.push([t, it.type === 'pause' ? (d => SFX.pause(d)) : (d => SFX.newLevel(d))]);
    t += itemMs(it);
    itemEvents(it, t);
  }
  if (k >= S.structure.length && t < HORIZON) ev.push([t, d => SFX.newLevel(d)]);   // un niveau sera ajouté en fin de structure
  ev.forEach(([ms, fn]) => { const g = fn(ms / 1000); if (g) scheduledGroups.push(g); });
}

/* =========================================================
   Rendu : onglet Tournoi
   ========================================================= */
/* Réécrit un élément seulement si son contenu change (l'horloge repasse ici quatre fois par seconde) */
function put(el, html) { if (el._html === html) return false; el._html = html; el.innerHTML = html; return true; }
/* Rétrécit un texte (variable --f de sa taille) jusqu'à tenir dans la largeur, sans passer sous la part « min » de sa taille */
function fitText(el, width, min) {
  el.style.setProperty('--f', 1);
  if (width && el.scrollWidth > width) el.style.setProperty('--f', Math.max(min, Math.floor(width / (el.scrollWidth + 3) * 100) / 100));
  return el.scrollWidth <= width + 1;
}
const fitFelt = (el, width, min) => fitText(el, width * $('#clockPanel').clientWidth / 1260, min);   // largeur en unités de la table (1260 de large)
/* Les mesures faites avant l'arrivée des polices, ou onglet caché, sont à refaire */
function refitBoard() { $$('#board *, #tvStage *').forEach(el => { delete el._html; delete el._key; }); renderBoard(); renderClock(); }
const fmtMin = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)}`;

/* Anneau de la table : un trait par tranche de temps, éteints dans le sens des aiguilles d'une montre.
   Jusqu'à 20 min : petit trait = 10 s, grand = 1 min ; au-delà 30 s et 5 min, puis 1 min et 5 min (niveaux de plus de 40 min).
   Dernière minute d'un niveau : l'anneau se remplit et compte les secondes. */
function ringState(totalMs, leftMs, isLevel) {
  const d = Math.round(totalMs / 1000), s = Math.max(0, Math.ceil(leftMs / 1000)), last = isLevel && s <= 60;
  const u = last ? 1 : d > 2400 ? 60 : d > 1200 ? 30 : 10, n = last ? 60 : Math.max(1, Math.round(d / u));
  return { n, major: last ? 5 : u === 10 ? 6 : u === 30 ? 10 : 5, left: Math.min(n, Math.ceil(s / u)) };
}
const renderRing = it => drawRing($('#ringTicks'), ringState(itemMs(it), S.clock.remaining, !!it && it.type === 'level'));
/* Traits de l'anneau dans g (horloge, TV et accueil) ; le tracé vient toujours de celui de l'horloge */
function drawRing(g, r) {
  if (g._ring !== `${r.n}/${r.major}`) {
    const p = $('#ring'), L = p.getTotalLength();
    g.innerHTML = Array.from({ length: r.n }, (_, i) => {
      const at = L * i / r.n, a = p.getPointAtLength(at), b = p.getPointAtLength((at + 1) % L);
      const q = Math.hypot(b.x - a.x, b.y - a.y) || 1, big = !i || (r.n - i) % r.major === 0, h = (big ? 16 : 7) / q, x = -(b.y - a.y) * h, y = (b.x - a.x) * h;
      return `<line class="tick" style="--i:${i}" stroke-width="${big ? 8 : 4}" x1="${a.x - x}" y1="${a.y - y}" x2="${a.x + x}" y2="${a.y + y}"/>`;
    }).join('');
    g._ring = `${r.n}/${r.major}`; g._left = null;
  }
  if (g._left === r.left) return;
  g._left = r.left;
  [...g.children].forEach((t, i) => t.classList.toggle('on', i >= r.n - r.left));
}

const PLAY_ICO = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>', PAUSE_ICO = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" stroke-width="4"/></svg>';
function renderClock() {
  const it = cur();
  const rem = S.clock.remaining;
  const now = new Date(), hm = `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
  const nb = msToNextBreak();
  const fin = isFinished();
  if (activeTab === 'tournoi') {
    // Toujours en minutes, même au-delà d'une heure (89:59) ; chaque chiffre a sa case : rien ne bouge d'une seconde à l'autre
    const s = Math.max(0, Math.ceil(rem / 1000)), txt = it ? `${pad(Math.floor(s / 60))}:${pad(s % 60)}` : '--:--';
    if (!burstLock && put($('#clock'), [...txt].map(c => `<i${c === ':' ? ' class="d"' : ''}>${c}</i>`).join(''))) $('#clock').classList.toggle('long', txt.length > 5);
    renderRing(it);
    renderFelt(it, fin);
    $('#clockPanel').classList.toggle('paused', !S.clock.running);
  }
  if (DISPLAY) { put($('#tvTime'), hm); renderTvLive(nb, fin); }
  else {
    if (activeTab === 'tournoi' && S.bubbleAt && Date.now() - S.bubbleAt < 15000 && bubbleFx()) playBurst();   // l'horloge sert de TV : même effet que sur la fenêtre TV
    put($('#elapsed'), fmtMin(Math.floor(S.clock.elapsed / 60000)));
    put($('#nowClock'), hm);
    put($('#nextBreak'), fin || nb === null ? '—' : nb === 0 ? T('en cours', 'now', 'ahora') : fmtMin(Math.ceil(nb / 60000)));
    put($('#infoMore'), moreTxt(fin));
  }
  if (put($('#btnPlay'), S.clock.running ? PAUSE_ICO : PLAY_ICO)) $('#btnPlay').setAttribute('aria-label', S.clock.running ? T('Mettre en pause', 'Pause', 'Pausar') : T('Lancer', 'Start', 'Iniciar'));
  $('#btnPlay').disabled = fin && !S.clock.running;
  $('#btnSound').classList.toggle('muted-off', !S.sound);
  $('#btnVoice').classList.toggle('muted-off', !voiceOn());
  // Mini-horloge des autres onglets du tournoi, et du club tant qu'un tournoi est commencé et pas fini
  document.body.classList.toggle('club-live', !DISPLAY && !fin && (S.clock.elapsed > 0 || S.entrants.some(e => e.eliminated)));
  const mc = $('#miniClock');
  if (mc) {
    const lv = it && it.type === 'level' ? levelReachedAt(S.clock.index) : 0;
    $('#mcLevel').textContent = !it ? '—' : it.type === 'pause' ? 'Pause' : `Niv. ${lv}`;
    $('#mcTime').textContent = it ? fmtTime(rem) : '--:--';
    $('#mcBlinds').textContent = it && it.type === 'level' ? `${fmtBlind(it.sb)} / ${fmtBlind(it.bb)}` : '';
    mc.classList.toggle('warn', !!it && it.type === 'level' && rem <= 60000 && rem > 0 && S.clock.running);
    mc.classList.toggle('paused', !S.clock.running);
    mc.classList.toggle('brk', !!it && it.type === 'pause');
    $('#mcPlay').textContent = S.clock.running ? '⏸' : '▶';
  }
  if (activeTab === 'joueurs' && PV.key !== playersPhase() + S.clock.index) renderPlayers();   // horloge lancée, ou niveau suivant (fin des inscriptions)
  if (renderedIndex !== S.clock.index) { renderBoard(); if (activeTab === 'structure') renderStructure(); }
}

function blindsAt(index) {
  for (let i = index; i >= 0; i--) if (S.structure[i] && S.structure[i].type === 'level') return S.structure[i];
  return S.structure.find(x => x.type === 'level');
}
function nextLevelAfter(index) {
  for (let i = index + 1; i < S.structure.length; i++) if (S.structure[i].type === 'level') return { it: S.structure[i], i };
  return null;
}
const blindTxt = it => `${fmtBlind(it.sb)} / ${fmtBlind(it.bb)}${S.settings.antes && it.ante ? ` <small>BB ante ${fmtBlind(it.ante)}</small>` : ''}`;

/* Textes posés sur le tapis, communs à l'horloge et à la TV */
function renderFelt(it, fin) {
  const h = S.h4h && !fin ? S.h4h : null, on = h && h.on, brk = !!it && it.type === 'pause', ln = levelNumbers(), i = S.clock.index;
  const after = nextLevelAfter(i), nxt = S.structure[i + 1], lvl = brk ? (after ? after.it : blindsAt(i)) : it;   // en pause : les blindes de la reprise
  const inMoney = isFreeroll() ? T('dans les lots', 'in the prizes', 'en los premios') : T('dans l’argent', 'in the money', 'en dinero'), won = inMoney[0].toUpperCase() + inMoney.slice(1);
  const just = h && !on && h.itmAt && Date.now() - h.itmAt < 12000;
  const bub = DISPLAY && !fin && !on && (burstLock || bubbleFx() && bubbleAway() === 0);   // TV : « C'est la bulle » en grand, gardé pendant la montée de l'éclatement
  const label = fin ? T('Tournoi terminé', 'Tournament over', 'Torneo terminado') : on && h.burst ? T('La bulle a éclaté', 'The bubble has burst', 'Se rompió la burbuja')
    : on ? T('Main par main', 'Hand for hand', 'Mano por mano') : just ? T(`${won} !`, `${won}!`, `¡${won}!`) : bub ? T('C’est la bulle', 'On the bubble', 'En la burbuja')
    : !it ? '—' : (brk ? T('Pause', 'Break', 'Pausa') : T(`Niveau ${ln[i]}`, `Level ${ln[i]}`, `Nivel ${ln[i]}`)) + (S.clock.running ? '' : T(', en attente', ', on hold', ', en espera'));
  const w = fin && active()[0], n = active().length;
  const next = fin ? `<b>${esc(w ? shortName(w.name) : '')}</b><br>${T('remporte le tournoi !', 'wins the tournament!', '¡gana el torneo!')}${S.deal && S.deal.ended ? ` <small>${T('deal', 'deal', 'trato')}</small>` : ''}`
    : on && h.burst ? T(`${n} joueurs ${inMoney}`, `${n} players ${inMoney}`, `${n} jugadores ${inMoney}`)
    : on ? `${brk ? T('Pause', 'Break', 'Pausa') : T(`Niveau ${ln[i]}`, `Level ${ln[i]}`, `Nivel ${ln[i]}`)}, ${T(`<b>−${h.min} min</b> par tour`, `<b>−${h.min} min</b> per round`, `<b>−${h.min} min</b> por ronda`)}`
    : brk && after ? T(`à la reprise, niveau ${ln[after.i]}`, `then level ${ln[after.i]}`, `después, nivel ${ln[after.i]}`)
    : nxt && nxt.type === 'pause' ? T(`Ensuite <b>pause de ${nxt.min} min</b>`, `Next <b>${nxt.min} min break</b>`, `Después <b>pausa de ${nxt.min} min</b>`)
    : nxt ? `${T('Ensuite', 'Next', 'Después')} <b>${fmtBlind(nxt.sb)} / ${fmtBlind(nxt.bb)}</b>` : T('Dernier niveau', 'Last level', 'Último nivel');
  const lab = $('#levelLabel'), strong = !!(fin || on || just || bub), ante = !fin && S.settings.antes && lvl && lvl.ante ? `BB Ante ${fmtBlind(lvl.ante)}` : '';
  $('#clockPanel').classList.toggle('done', fin);
  if (put(lab, label)) { lab.classList.toggle('strong', strong); fitFelt(lab, 860, .65); }
  if (put($('#blinds'), lvl ? `${fmtBlind(lvl.sb)}<i>/</i>${fmtBlind(lvl.bb)}` : '—')) fitFelt($('#blinds'), 960, .55);
  if (put($('#curAnte'), ante)) $('#curAnte').hidden = !ante;
  if (put($('#nextLevel'), next)) fitFelt($('#nextLevel'), fin ? 960 : 800, fin ? .5 : .6);
}

/* Ligne discrète sous les chiffres de l'organisateur : inscriptions, recaves, re-entries, addons */
function moreTxt(fin) {
  if (fin) return '';
  const st = stats(), left = regMsLeft(), rs = rebuyStatus(), it = cur(), out = [];
  if (regStatus() === 'closed') out.push(T('Inscriptions terminées', 'Registration closed', 'Inscripciones cerradas'));
  else if (left) out.push(T(`Inscriptions encore ${fmtMin(Math.ceil(left / 60000))}`, `Registration ${fmtMin(Math.ceil(left / 60000))} left`, `Inscripciones ${fmtMin(Math.ceil(left / 60000))} más`));
  if (rs === 'open') out.push(T(`Recaves jusqu’au niveau ${S.settings.rebuyUntil}`, `Rebuys until level ${S.settings.rebuyUntil}`, `Recompras hasta el nivel ${S.settings.rebuyUntil}`));
  else if (rs === 'last') out.push(`<b>${it && it.type === 'pause' ? T('Dernières recaves pendant la pause', 'Last rebuys during the break', 'Últimas recompras en la pausa') : T('Dernier niveau de recave', 'Last rebuy level', 'Último nivel de recompra')}</b>`);
  else if (rs === 'closed') out.push(T('Recaves terminées', 'Rebuys closed', 'Recompras cerradas'));
  if (S.settings.rebuysOn && st.rebuys) out.push(T(`${st.rebuys} recave${st.rebuys > 1 ? 's' : ''}`, `${st.rebuys} rebuy${st.rebuys > 1 ? 's' : ''}`, `${st.rebuys} recompra${st.rebuys > 1 ? 's' : ''}`));
  if (st.reentries) out.push(T(`${st.reentries} re-entr${st.reentries > 1 ? 'ies' : 'y'}`, `${st.reentries} re-entr${st.reentries > 1 ? 'ies' : 'y'}`, `${st.reentries} re-entr${st.reentries > 1 ? 'ies' : 'y'}`));
  if (S.settings.addonsOn && st.addons) out.push(T(`${st.addons} addon${st.addons > 1 ? 's' : ''}`, `${st.addons} add-on${st.addons > 1 ? 's' : ''}`, `${st.addons} addon${st.addons > 1 ? 's' : ''}`));
  return out.map(x => `<span>${x}</span>`).join('');
}
const avgBB = st => { const l = blindsAt(S.clock.index); return l && l.bb && st.active ? `${Math.round(st.chips / st.active / l.bb)} BB` : ''; };

function renderBoard() {
  renderedIndex = S.clock.index;
  renderBoardSeats();
  renderEndScreen();
  if (DISPLAY) { put($('#tvName'), esc(S.name)); fitText($('#tvName'), $('#tvName').clientWidth, .7); renderTvRight(); return; }
  renderBalanceBar();
  const ln = levelNumbers(), st = stats();
  $('#infoTitle').textContent = S.name;
  $('#infoPlayers').textContent = st.active;
  $('#infoEntries').textContent = T(`sur ${st.entries}`, `of ${st.entries}`, `de ${st.entries}`);
  $('#infoAvg').textContent = st.active ? fmtChips(st.chips / st.active) : '—';
  $('#infoAvgBB').textContent = avgBB(st);

  // Niveaux : la liste s'ouvre sur le niveau en cours, les précédents sont au-dessus
  const bs = $('#boardStruct');
  bs.innerHTML = S.structure.map((x, i) => {
    const cls = i < S.clock.index ? 'past' : i === S.clock.index ? 'current' : '';
    if (x.type === 'pause') return `<div class="lvl-row brk ${cls}"><span class="n"></span><span class="t">${x.min} min</span><span class="b">Pause${x.note ? ` <small>${esc(x.note)}</small>` : ''}</span></div>`;
    return `<div class="lvl-row ${cls}"><span class="n">${ln[i]}</span><span class="t">${x.min} min</span><span class="b">${blindTxt(x)}</span></div>`;
  }).join('') || '<div class="empty">Aucun niveau</div>';
  const curRow = bs.querySelector('.current');
  if (curRow) bs.scrollTop = Math.max(0, curRow.offsetTop - bs.offsetTop);

  renderBoardPayouts();
  renderBoardRank();
  renderH4h();
}

/* Places autour de la table, en unités de la table (1260 x 819, centre à 0,0), de la place 1 à la dernière.
   Croupier en bas au milieu (espace laissé vide), siège 1 à sa gauche, donc en bas à gauche à l'écran, puis dans le sens
   des aiguilles d'une montre. Deux plaques dans chaque arrondi, le reste en haut et en bas, sans couvrir l'anneau. */
function seatSpots(cap) {
  if (cap < 4) return [[-621, 257], ...(cap === 3 ? [[0, -392]] : []), [621, 257]];
  const low = cap > 11 ? [190, 440] : cap > 7 ? [190] : [], top = cap - 4 - 2 * low.length, gap = top > 4 ? 245 : top > 3 ? 260 : 333;
  return [...low.map(x => [-x, 392]), [-621, 257], [-621, -257], ...Array.from({ length: top }, (_, i) => [(i - (top - 1) / 2) * gap, -392]), [621, -257], [621, 257], ...low.slice().reverse().map(x => [x, 392])];
}
/* « Karim Haddad » → « Karim H. » ; le nom entier si un autre joueur donnerait la même chose */
function nameInitial(n, all = []) {
  const f = x => { const m = x.trim().split(/\s+/); return m.length < 2 ? x : `${m[0]} ${[...m[1]][0]}.`; }, s = f(n);
  return all.filter(x => f(x) === s).length > 1 ? n : s;
}
/* Quand tout le monde est à une seule table, chaque joueur a sa plaque autour du bois */
function renderBoardSeats() {
  const g = tableGroups(), nums = Object.keys(g), one = nums.length === 1 && !isFinished(), players = one ? g[nums[0]] : [];
  const spots = one ? seatSpots(Math.max(capFor(1), ...players.map(p => p.seat))) : [], names = players.map(p => p.name);
  $('#clockPanel').classList.toggle('final', one);
  $('#tvStage').classList.toggle('final', one);
  put($('#boardSeats'), players.filter(p => spots[p.seat - 1]).map(p => { const [x, y] = spots[p.seat - 1]; return `<div class="b-seat" style="left:${((630 + x) / 12.6).toFixed(2)}%;top:${((409.5 + y) / 8.19).toFixed(2)}%" title="${esc(p.name)}"><b>${p.seat}</b><span>${esc(nameInitial(p.name, names))}</span></div>`; }).join(''));
}

/* ---------- La bulle sur la TV : montée en tension puis éclatement (maquettes docs/maquette/bulle*.html, variante D) ---------- */
const KEY_BUBBLE_FX = 'chipclock.bubbleFx', KEY_TV_BUBBLES = DISPLAY ? 'itm.tvBubbles' : 'itm.orgBubbles';   // mémoire propre à chaque écran
// Éliminations avant la bulle : 0 = c'est la bulle, -1 = pas de bulle ou passée
const bubbleAway = () => { const n = prizePlaces(); return n > 0 && S.entrants.length > n ? active().length - n - 1 : -1; };
const bubbleFx = () => localStorage.getItem(KEY_BUBBLE_FX) !== '0' && prizePlaces() > 1;
let burstLock = false;   // les chiffres de l'horloge sont pris par l'éclatement
function playBurst() {
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(KEY_TV_BUBBLES)) || []; } catch (e) { }
  if (seen.includes(S.id)) return;   // une seule fois par tournoi, même après Annuler (mémoire propre à la TV)
  try { localStorage.setItem(KEY_TV_BUBBLES, JSON.stringify([...seen, S.id].slice(-30))); } catch (e) { }
  const cells = [...$('#clock').children];
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || cells.length !== 5) return;
  const T8 = 8000, FORT = 1000, p = $('#clockPanel'), lab = $('#levelLabel'), bl = $('#blinds'), nx = $('#nextLevel'), ph = $('#dPhrase'), ecu = $('#dEcu'), voile = $(DISPLAY ? '#dVoile' : '#oVoile'), fx = $(DISPLAY ? '#fxB' : '#fxWin'), k = DISPLAY ? 1 : p.clientWidth / 1260;   // k : taille de la table par rapport à la TV
  if (!DISPLAY) { const w = innerWidth, h = innerHeight, r = fx.firstElementChild; fx.setAttribute('viewBox', `0 0 ${w} ${h}`); [['x', 8], ['y', 8], ['width', w - 16], ['height', h - 16]].forEach(([n, v]) => r.setAttribute(n, v)); p.classList.add('fx'); }
  const anim = (el, kf, o) => el.animate(kf, { fill: 'both', ...o }), out = [{ opacity: 1 }, { opacity: 0 }], inn = [{ opacity: 0 }, { opacity: 1 }];
  const W = { I: '.42em', T: '.66em', M: '1em', '!': '.4em' }, pos = 'translate(-50%, -50%)';
  const time = () => { const s = Math.max(0, Math.ceil(S.clock.remaining / 1000)); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const flip = (i, ch, or, at) => setTimeout(() => {
    const c = cells[i];
    c.animate([{ transform: 'rotateX(0)' }, { transform: 'rotateX(90deg)' }], { duration: 120, easing: 'ease-in' }).onfinish = () => {
      c.textContent = or ? ch : time()[i];
      c.classList.toggle('or', or); c.classList.toggle('vide', or && ch === '');
      c.style.width = or ? W[ch] || '' : '';
      c.animate([{ transform: 'rotateX(-90deg)' }, { transform: 'none' }], { duration: 150, easing: 'ease-out' });
    };
  }, at);
  const reflet = delay => anim($(DISPLAY ? '#reflet i' : '#oReflet i'), [{ opacity: 1, transform: `translateX(${-400 * k}px) skewX(-18deg)` }, { opacity: 1, transform: `translateX(${1500 * k}px) skewX(-18deg)` }], { duration: 1300, delay, easing: 'ease-in-out' });
  ph.textContent = isFreeroll() ? T('Tous dans les lots', 'All in the prizes', 'Todos en los premios') : T('Tous dans l’argent', 'All in the money', 'Todos en dinero');
  burstLock = true; renderClock(); SFX.burst();   // le son démarre avec l'anneau
  p.classList.add('remplit');
  anim(fx, [{ opacity: 1 }, { opacity: 1 }], { duration: 10 });
  anim(fx.firstElementChild, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: FORT, easing: 'cubic-bezier(.5,0,.5,1)' });
  setTimeout(() => {
    anim(voile, inn, { duration: 450 });
    ['I', 'T', '', 'M', '!'].forEach((ch, i) => flip(i, ch, true, i * 80));
    [lab, bl, nx].forEach(el => anim(el, out, { duration: 220 }));
    anim(ecu, [{ opacity: 0, transform: pos + ' scale(.6)' }, { opacity: 1, transform: pos }], { duration: 450, delay: 120, easing: 'cubic-bezier(.2,.9,.3,1.25)' });
    anim(ph, [{ opacity: 0, transform: pos + ' scale(.92)' }, { opacity: 1, transform: pos }], { duration: 450, delay: 380, easing: 'ease-out' });
    reflet(400);
    setTimeout(() => reflet(0), T8 / 2 - FORT);
  }, FORT);
  setTimeout(() => { p.classList.remove('remplit'); cells.forEach((c, i) => flip(i, '', false, i * 80)); }, T8 - 1100);
  setTimeout(() => {
    burstLock = false; renderClock();   // la bulle est passée : le titre redevient le niveau
    [ecu, ph].forEach(el => anim(el, [{ opacity: 1, transform: pos }, { opacity: 0, transform: pos + ' scale(.85)' }], { duration: 300 }));
    [lab, bl, nx].forEach(el => anim(el, inn, { duration: 300, delay: 250 }));
    anim(voile, out, { duration: 700 }); anim(fx, out, { duration: 700 });
    setTimeout(() => p.classList.remove('fx'), 700);
  }, T8 - 800);
}

/* ---------- Écran TV (?tv) : ce qui entoure la table. Tailles en pixels d'un écran 1920 x 1080 ---------- */
/* Places au départ : affichées tant que l'horloge n'a jamais été lancée */
const tvPlanOn = () => !S.clock.running && !S.clock.elapsed && seatingExists() && active().length === S.entrants.length;
const TV_PAGE_MS = 10000;   // au-delà de dix tables, ou de huit déplacements : par pages
// Pages égales : 12 tables en 6 et 6, pas 10 et 2
const tvPage = (list, size) => { const pages = Math.ceil(list.length / size) || 1, per = Math.ceil(list.length / pages); return list.slice(Math.floor(Date.now() / TV_PAGE_MS) % pages * per).slice(0, per); };
function renderTvLive(nb, fin) {
  const st = stats(), it = cur(), h = S.h4h && S.h4h.on && !fin ? S.h4h : null, mv = movesNow(), list = mv && mv.items.length > 2, plan = tvPlanOn(), stage = $('#tvStage');
  stage.classList.toggle('plan', plan);
  if (S.bubbleAt && Date.now() - S.bubbleAt < 15000 && bubbleFx()) playBurst();
  if (plan) return renderTvPlan();

  // À gauche : les chiffres, ou la liste des joueurs à déplacer pendant une minute
  const L = $('#tvLeft'), facts = [], rs = rebuyStatus();
  {
    const left = regMsLeft(), away = bubbleAway(), e = !fin && left == null && bubbleFx() && away >= 0 && away <= 4 ? away : -1;
    stage.classList.toggle('mise', e >= 0);
    if (e >= 0) stage.dataset.e = e; else delete stage.dataset.e;
    facts.push([T('Joueurs', 'Players', 'Jugadores'), `${st.active}<small> ${T('sur', 'of', 'de')} ${st.entries}</small>`,
      fin ? '' : left != null ? T(`Inscriptions ${fmtMin(Math.ceil(left / 60000))}`, `Registration ${fmtMin(Math.ceil(left / 60000))}`, `Inscripción ${fmtMin(Math.ceil(left / 60000))}`)
        : away === 0 ? T('C’est la bulle', 'On the bubble', 'En la burbuja') : away > 0 && away <= 5 ? T(`${away} avant la bulle`, `${away} to the bubble`, `${away} para la burbuja`) : '', false,
      e >= 0 ? `<div class="reserve">${[0, 1, 2, 3].map(k => `<i${k < e ? ' class="on"' : ''}></i>`).join('')}</div>` : '']);
  }
  const fact = f => `<div class="fact${f[3] ? ' hot' : ''}"><span>${f[0]}</span><b>${f[1]}</b>${f[2] ? `<small>${f[2]}</small>` : ''}${f[4] || ''}</div>`;
  if (!list) {
    if (st.active) facts.push([T('Tapis moyen', 'Average stack', 'Stack medio'), fmtChips(st.chips / st.active), avgBB(st)]);
    if (nb && !fin) facts.push([T('Pause dans', 'Break in', 'Pausa en'), fmtMin(Math.ceil(nb / 60000)), '']);
    if (S.settings.rebuysOn && rs !== 'closed' && !fin) facts.push([T('Recaves', 'Rebuys', 'Recompras'), st.rebuys,
      rs === 'open' ? T(`jusqu’au niveau ${S.settings.rebuyUntil}`, `until level ${S.settings.rebuyUntil}`, `hasta el nivel ${S.settings.rebuyUntil}`)
        : rs === 'last' ? (it && it.type === 'pause' ? T('fin après la pause !', 'last call!', '¡hasta el final de la pausa!') : T('dernier niveau !', 'last level!', '¡último nivel!')) : '', rs === 'last']);
    if (bountyOn() && !fin && st.active) {
      if (S.payout.bountyMode === 'pko') {
        const head = bountyState().head, top = active().reduce((a, b) => head[b.id] > head[a.id] ? b : a);
        facts.push([T('Plus gros bounty', 'Biggest bounty', 'Mayor bounty'), fmtMoney(Math.round(head[top.id] * 100)), esc(top.name)]);
      } else facts.push(['Bounty', fmtMoney(Math.round(S.payout.bounty * 100)), T('par tête', 'per player', 'por jugador')]);
    }
  }
  const page = list ? tvPage(mv.items, 6) : [], broken = list && mv.broken && mv.broken.length ? mv.broken : null, one = broken && Object.keys(tableGroups()).length === 1;
  if (put(L, list
    ? `${fact(facts[0])}<h3>${one ? T('Table finale', 'Final table', 'Mesa final') : broken ? brokenTxt(broken) : T('Changez de place', 'Change seats', 'Cambien de sitio')}</h3><ol>${page.map(m => `<li>${esc(m.name)}<span>${one ? T(`siège ${m.seat}`, `seat ${m.seat}`, `asiento ${m.seat}`) : seatTxt(m)}</span></li>`).join('')}</ol>`
    : facts.map(fact).join(''))) {
    L.classList.toggle('moves', !!list);
    L.classList.toggle('tight', list ? page.length > 4 : facts.length > 4);
    $$('.fact > b, .fact > small, h3, li', L).forEach(x => fitText(x, x.clientWidth, x.tagName === 'B' ? .44 : .8));
  }

  // En bas : déplacement, note de pause, tables du main par main, annonces ou derniers éliminés
  const pm = placesMap(), kos = bountyOn() ? bountyState().kos : {};
  const out = S.entrants.filter(e => e.eliminated).sort((a, b) => pm[a.id] - pm[b.id]).slice(0, 3);
  const urgent = mv && !list, note = urgent ? mv.items.map(m => `${m.name} → ${seatTxt(m)}`).join(T(' ; ', '; ', '; ')) : annNow(!out.length), N = $('#tvNote'), O = $('#tvOut');
  if (put(N, esc(note)) || N.classList.contains('urgent') !== !!urgent) {
    N.hidden = !note; O.hidden = !!note;
    N.classList.toggle('urgent', !!urgent); N.style.fontSize = '';
    if (urgent) { let f = 50; while (N.scrollWidth > 1824 && --f >= 26) N.style.fontSize = f + 'px'; }
    else for (let f = 46; note && N.scrollHeight > 116 && f >= 24; f--) N.style.fontSize = f + 'px';
    replayIn(note ? N : O);
  }
  const tables = h && !h.burst ? Object.keys(tableGroups()).map(Number).sort((a, b) => a - b) : [];
  const lines = tables.length > 1
    ? [`<span>${T('Main en cours', 'Hand in play', 'Mano en juego')}</span>` + tables.map(t => `<div class="${h.done[t] ? 'done' : 'busy'}">${T('Table', 'Table', 'Mesa')} ${t}${h.done[t] ? ' ✓' : tables.length > 5 ? '' : T(' joue encore', ' still playing', ' sigue jugando')}</div>`).join('')]
    : out.map((_, k) => out.slice(0, out.length - k)).map(l => `<span>${l.length > 1 ? T('Derniers éliminés', 'Last out', 'Últimos eliminados') : T('Dernier éliminé', 'Last out', 'Último eliminado')}</span>`
      + l.map(e => `<div><span>${ordinal(pm[e.id])}</span> ${esc(e.name)}${kos[e.id] ? ` <span>${kos[e.id]} KO</span>` : ''}</div>`).join(''));
  const key = lines.join('|') + O.hidden;   // autant de noms entiers qu'il en tient
  if (O._key !== key) { O._key = key; if (!lines.length) put(O, ''); for (const l of lines) { put(O, l); if (O.hidden || fitText(O, O.clientWidth, tables.length > 1 ? .5 : .85)) break; } }
}
function renderTvPlan() {
  const g = tableGroups(), all = Object.keys(g).map(Number).sort((a, b) => a - b), nums = tvPage(all, 10), n = nums.length, cols = n > 5 ? Math.ceil(n / 2) : n;
  const seats = Math.max(...active().map(e => e.seat || 0)), size = Math.min(n <= 2 ? 58 : n === 3 ? 50 : n <= 5 ? 36 : 30, Math.floor((850 / Math.ceil(n / cols) - 18) / (seats * 1.32 + 1.8)));
  const el = $('#tvPlan');
  el.style.cssText = `grid-template-columns:repeat(${cols},minmax(0,1fr));font-size:${size}px;margin:0 ${n === 1 ? 600 : n === 2 ? 200 : 0}px`;
  put(el, nums.map(t => `<section><h3>${T('Table', 'Table', 'Mesa')} ${t}</h3>${g[t].slice().sort((a, b) => a.seat - b.seat).map(e => `<p><span>${e.seat}</span>${esc(e.name)}</p>`).join('')}</section>`).join(''));
  const l = blindsAt(S.clock.index);
  put($('#tvStart'), l ? T(`Premier niveau <b>${fmtBlind(l.sb)} / ${fmtBlind(l.bb)}</b>, ${l.min} minutes`, `First level <b>${fmtBlind(l.sb)} / ${fmtBlind(l.bb)}</b>, ${l.min} minutes`, `Primer nivel <b>${fmtBlind(l.sb)} / ${fmtBlind(l.bb)}</b>, ${l.min} minutos`) : '');
}
/* À droite : les niveaux à venir, puis les lots, les gains, le deal ou la saison. On raccourcit jusqu'à tenir au-dessus du bas de l'écran */
function renderTvRight() {
  const el = $('#tvRight'), up = S.structure.slice(S.clock.index + 1, S.clock.index + 6), ids = new Set(S.entrants.map(e => e.pid || e.name.toLowerCase()));
  let title = '', rows = [], cls = '', lots = false;
  if (!nightLots()) {   // pas de lot ce soir : les premiers de la saison, en gris ceux qui ne jouent pas
    const bsn = boardSeason();
    if (bsn) { const l = seasonStandings(bsn.season).list.slice(0, 7), names = l.map(x => x.name); title = esc(bsn.season.name); cls = 'names'; rows = l.map(x => `<li class="${ids.has(x.key) ? '' : 'away'}"><span>${x.rank}</span><em>${esc(nameInitial(x.name, names))}</em>${x.points}</li>`); }
  } else if (isFreeroll()) {
    title = T('Lots', 'Prizes', 'Premios'); lots = true;
    for (let p = 1; p <= prizePlaces(); p++) if (lotOf(S, p)) rows.push(`<li><span>${ordinal(p)}</span><div>${esc(lotOf(S, p))}</div></li>`);
  } else {
    const c = payoutCalc(), deal = S.deal ? Object.entries(S.deal.amounts).sort((a, b) => b[1] - a[1]) : [], fin = c.final.slice(deal.length);
    title = deal.length ? `Deal ${DEAL_NAMES[S.deal.method] || ''}` : `Prizepool ${fmtMoney(c.P)}`; cls = deal.length ? 'names' : '';
    const who = deal.map(([id]) => (S.entrants.find(e => e.id === id) || { name: '?' }).name);
    rows = deal.map((d, i) => `<li><em>${esc(nameInitial(who[i], who))}</em>${fmtMoney(d[1])}</li>`);
    const single = deal.length + fin.length <= 6 ? fin.length : Math.max(0, 3 - deal.length), from = deal.length + single + 1, to = c.final.length;
    fin.slice(0, single).forEach((x, i) => rows.push(`<li class="gain"><span>${ordinal(deal.length + i + 1)}</span>${fmtMoney(x)}</li>`));
    if (to === from) rows.push(`<li class="gain"><span>${ordinal(to)}</span>${fmtMoney(c.final[to - 1])}</li>`);
    else if (to > from) { const a = c.final[from - 1], b = c.final[to - 1]; rows.push(`<li class="gain range"><span>${T(`${ordinal(from)} à ${ordinal(to)}`, `${ordinal(from)} to ${ordinal(to)}`, `${ordinal(from)} a ${ordinal(to)}`)}</span>${a === b ? fmtMoney(a) : T(`de ${fmtMoney(a).replace(/\s*€$/, '')} à ${fmtMoney(b)}`, `${fmtMoney(a)} to ${fmtMoney(b)}`, `de ${fmtMoney(a)} a ${fmtMoney(b)}`)}</li>`); }
  }
  const key = JSON.stringify([up.map(x => [x.type, x.sb, x.bb, S.settings.antes && !!x.ante]), title, rows, $('#tvStage').className]);
  if (el._key === key) return;
  el._key = key;
  const draw = (nl, nr, small) => {
    const more = rows.length - nr;
    put(el, `${up.length ? `<h3>${T('Niveaux à venir', 'Next levels', 'Próximos niveles')}</h3><ol>${up.slice(0, nl).map(x => x.type === 'pause' ? `<li class="brk">${T('Pause', 'Break', 'Pausa')}</li>` : `<li>${fmtBlind(x.sb)} / ${fmtBlind(x.bb)}${S.settings.antes && x.ante ? ' <small>ante</small>' : ''}</li>`).join('')}</ol>` : ''}
      ${rows.length ? `<h3>${title}</h3><ol class="${lots ? 'lots' : ''} ${small ? 'small' : ''} ${cls}">${rows.slice(0, nr).join('')}${more > 0 ? `<li class="brk">${lots ? T(`et ${more} autre${more > 1 ? 's' : ''} lot${more > 1 ? 's' : ''}`, `and ${more} more`, `y ${more} más`) : T(`et ${more} de plus`, `and ${more} more`, `y ${more} más`)}</li>` : ''}</ol>` : ''}`);
    $$('h3, ol:first-of-type li', el).forEach(x => fitText(x, x.clientWidth, .75));
    const z = el.lastElementChild;
    return !z || el.offsetTop + z.offsetTop + z.offsetHeight <= 948;
  };
  let nl = 5, nr = rows.length, ok = draw(nl, nr, false);
  if (!ok) while (!(ok = draw(nl, nr, true)) && nl > 2) nl--;
  while (!ok && nr > 1) ok = draw(nl, --nr, true);
}

/* Saison du tournoi affiché, et numéro de cette manche dans la saison (« 5 », ou « 5/12 » si le nombre de manches est prévu) */
function boardSeason() {
  const season = S.seasonId && readSeasons().find(x => x.id === S.seasonId);
  if (!season) return null;
  // Même numéro que le calendrier de la saison (« Manche 5 · mar. 2 févr. ») ; sans calendrier, l'ordre des tournois
  const dates = seasonDates(season), entry = dates.find(x => x.t && x.t.id === S.id);
  const n = entry ? entry.n : dates.length ? 0 : roundNo(season, S.id), planned = seasonPrizes(season).planned;
  return { season, night: n ? (planned ? `${n}/${planned}` : String(n)) : '' };
}
function renderBoardPayouts() {
  const c = payoutCalc(), act = active().length, n = isFreeroll() ? prizePlaces() : S.payout.places;
  const pm = placesMap();
  if (!nightLots()) {   // freeroll sans lot pour cette manche : on joue pour la saison, on montre donc son classement
    const bsn = boardSeason(), list = bsn ? seasonStandings(bsn.season).list.slice(0, 10) : [];
    const here = new Set(S.entrants.map(e => e.pid || e.name.toLowerCase()));
    $('#boardPayoutsH').textContent = list.length ? bsn.season.name : T('Lots', 'Prizes', 'Premios');
    $('#boardPayouts').innerHTML = list.length
      ? list.map(x =>
        `<div class="pay-row season${here.has(x.key) ? '' : ' away'}"><span class="p">${ordinal(x.rank)}</span><span class="w">${esc(x.name)}</span><span class="a">${x.points}</span></div>`).join('')
      : `<div class="empty">${T('Pas de lot pour cette manche : on joue pour le classement de saison', 'No prizes this round: playing for the season standings', 'Sin premios en esta jornada: se juega por la clasificación de temporada')}</div>`;
    return;
  }
  $('#boardPayoutsH').textContent = isFreeroll() ? T('Lots', 'Prizes', 'Premios') : `Prizepool ${fmtMoney(c.P)}`;
  const byPlace = {};
  S.entrants.forEach(e => { if (pm[e.id]) byPlace[pm[e.id]] = e.name; });
  let banner = '';
  if (S.entrants.length > n) {
    if (act === n + 1) banner = '<div class="bubble hot">BULLE !</div>';
    else if (act <= n && act > 1) banner = `<div class="bubble itm">${isFreeroll() ? T('Dans les lots', 'In the prizes', 'En los premios') : 'Dans l\'argent'}</div>`;
    else if (act > n + 1) banner = `<div class="bubble cold">Encore ${act - n - 1} élimination${act - n - 1 > 1 ? 's' : ''} avant la bulle</div>`;
  }
  // Avec un deal : les joueurs du deal (montants fixes), puis les places déjà payées avant le deal
  const deal = S.deal ? Object.entries(S.deal.amounts) : null;
  const dealRows = deal ? `<div class="rank-sub">Deal ${DEAL_NAMES[S.deal.method] || ''}</div>` + deal.sort((a, b) => b[1] - a[1]).map(([id, cents]) => {
    const e = S.entrants.find(x => x.id === id);
    return `<div class="pay-row taken deal"><span class="p">${e && pm[id] ? pm[id] + (pm[id] > 1 ? 'e' : 'er') : '—'}</span><span class="w">${e ? esc(e.name) : '?'}</span><span class="a">${fmtMoney(cents)}</span></div>`;
  }).join('') : '';
  if (isFreeroll()) {
    const lots = Array.from({ length: n }, (_, i) => i + 1).map(pl => {
      const who = byPlace[pl], lot = lotOf(S, pl);
      return `<div class="pay-row lot ${who ? 'taken' : ''}"><span class="p">${pl}${pl > 1 ? 'e' : 'er'}</span><span class="w">${who ? esc(who) : ''}</span><span class="a">${lot ? esc(lot) : T('Lot à définir', 'Prize to set', 'Premio por definir')}</span></div>`;
    }).join('');
    $('#boardPayouts').innerHTML = banner + (lots || `<div class="empty">${T('Aucun lot', 'No prize', 'Ningún premio')}</div>`);
    return;
  }
  const rows = dealRows + c.final.map((cents, i) => {
    if (deal && i < deal.length) return '';
    const who = byPlace[i + 1];
    return `<div class="pay-row ${who ? 'taken' : ''}"><span class="p">${i + 1}${i ? 'e' : 'er'}</span><span class="w">${who ? esc(who) : ''}</span><span class="a">${fmtMoney(cents)}</span></div>`;
  }).join('');
  $('#boardPayouts').innerHTML = banner + (rows || '<div class="empty">Aucune place payée</div>');
}

/* Défilement automatique de la liste des joueurs quand l'horloge est en plein écran :
   pause 8 s en haut (les dernières éliminations), descente lente, pause 4 s en bas, remontée lente…
   Retour en haut à chaque nouvelle élimination. Pause tant que la souris est sur le bloc. */
const RANK_SCROLL = { speed: 28, topPause: 8000, bottomPause: 4000 };   // vitesse en pixels par seconde
const rankScroll = { phase: 'top', until: 0, pos: 0, last: 0, outCount: -1, hover: false };
function rankAutoScroll() {
  const el = $('#boardRank'); if (!el) return;
  const now = Date.now(), dt = Math.min(200, now - (rankScroll.last || now)); rankScroll.last = now;
  const b = document.body, on = b.classList.contains('fs') && b.classList.contains('on-board');
  const max = el.scrollHeight - el.clientHeight;
  const outCount = el.querySelectorAll('.rank-pane[data-p="out"] .rank-row').length;
  if (outCount !== rankScroll.outCount) {   // nouvelle élimination : on remonte montrer le dernier sorti
    const grew = rankScroll.outCount >= 0 && outCount > rankScroll.outCount;
    rankScroll.outCount = outCount;
    if (grew && on) { rankScroll.phase = 'top'; rankScroll.until = now + RANK_SCROLL.topPause; rankScroll.pos = 0; el.scrollTop = 0; }
  }
  if (!on || max <= 4 || rankScroll.hover) { rankScroll.pos = el.scrollTop; rankScroll.until = Math.max(rankScroll.until, now + 1500); return; }
  const r = rankScroll;
  if (r.phase === 'top' || r.phase === 'bottom') {
    if (!r.until) r.until = now + (r.phase === 'top' ? RANK_SCROLL.topPause : RANK_SCROLL.bottomPause);
    if (now >= r.until) { r.phase = r.phase === 'top' ? 'down' : 'up'; r.until = 0; }
    return;
  }
  const step = RANK_SCROLL.speed * dt / 1000;
  if (r.phase === 'down') { r.pos = Math.min(max, r.pos + step); if (r.pos >= max) { r.phase = 'bottom'; r.until = now + RANK_SCROLL.bottomPause; } }
  else { r.pos = Math.max(0, r.pos - step); if (r.pos <= 0) { r.phase = 'top'; r.until = now + RANK_SCROLL.topPause; } }
  el.scrollTop = r.pos;
}
let rankTab = 'in';   // onglet du bloc Classement de l'horloge : « En jeu » ou « Éliminés »
function renderBoardRank() {
  const pm = placesMap(), fin = payoutCalc().final;
  const act = active().slice().sort((a, b) => (a.table || 99) - (b.table || 99) || (a.seat || 0) - (b.seat || 0) || a.name.localeCompare(b.name, 'fr'));
  const out = S.entrants.filter(e => pm[e.id]).sort((a, b) => pm[a.id] - pm[b.id]);
  const bs = bountyOn() ? bountyState() : null, pko = S.payout.bountyMode === 'pko';
  const gain = (p, e) => {
    if (isFreeroll()) { const lot = p <= S.payout.places ? lotOf(S, p) : ''; return lot ? `<span class="g lot">${esc(lot)}</span>` : '<span></span>'; }
    const prize = prizeOf(e, p, fin), bc = bs ? Math.round(bs.cash[e.id] * 100) : 0;
    const total = prize + bc;
    return total ? `<span class="g">${fmtMoney(total)}${bc ? `<small> dont ${fmtMoney(bc)} de bounty</small>` : ''}</span>` : '<span></span>';
  };
  const winner = act.length === 1 && S.entrants.length > 1;

  const tag = e => {
    const parts = [];
    if (S.deal && S.deal.amounts[e.id] != null) parts.push(`deal ${fmtMoney(S.deal.amounts[e.id])}`);
    if (!bs) return parts.length ? ` <small class="bty">${parts.join(' · ')}</small>` : '';
    if (pko) parts.push(`bounty ${fmtMoney(Math.round(bs.head[e.id] * 100))}`);
    if (bs.kos[e.id]) parts.push(`${bs.kos[e.id]} KO`);
    return parts.length ? ` <small class="bty">${parts.join(' · ')}</small>` : '';
  };
  // « En jeu » : une liste rangée par table (siège, nom, ✕) au lieu des pastilles en vrac
  const byTable = {};
  act.forEach(e => { (byTable[e.table || 0] = byTable[e.table || 0] || []).push(e); });
  const tables = Object.keys(byTable).map(Number).sort((x, y) => (x || 999) - (y || 999));
  const apRow = e => `<div class="ap-row"><span class="ap-seat">${e.seat || '–'}</span><span class="ap-name"><span data-profile="${esc(playerKey(e))}">${esc(e.name)}</span>${tag(e)}</span><button class="x" data-act="elim" data-id="${e.id}" title="${T('Éliminer', 'Eliminate', 'Eliminar')}" aria-label="${T(`Éliminer ${esc(e.name)}`, `Eliminate ${esc(e.name)}`, `Eliminar a ${esc(e.name)}`)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg></button></div>`;
  const inHtml = tables.map(t => (tables.length > 1 || t
    ? `<div class="ap-table"><span>${t ? T(`Table ${t}`, `Table ${t}`, `Mesa ${t}`) : T('Sans place', 'No seat', 'Sin asiento')}</span><small>${byTable[t].length}</small></div>` : '')
    + byTable[t].map(apRow).join('')).join('');
  const outHtml = out.map(e => `
    <div class="rank-row ${pm[e.id] === 1 ? 'winner' : ''}"><span class="pl">${pm[e.id]}</span>
      <span class="n"><span data-profile="${esc(playerKey(e))}">${esc(e.name)}</span>${bs && bs.kos[e.id] ? ` <small class="bty">${bs.kos[e.id]} KO</small>` : ''}</span>${gain(pm[e.id], e)}</div>`).join('');

  const tab = winner || !act.length ? 'out' : rankTab;
  $('#rankTabs').innerHTML = !S.entrants.length ? '' : `${winner ? '' : `<button type="button" data-rtab="in" aria-pressed="${tab === 'in'}">${T('En jeu', 'In play', 'En juego')}, ${act.length}</button>`}<button type="button" data-rtab="out" aria-pressed="${tab === 'out'}">${winner ? T('Classement final', 'Final standings', 'Clasificación final') : `${T('Éliminés', 'Eliminated', 'Eliminados')}, ${out.length}`}</button>`;
  $('#boardRank').innerHTML = S.entrants.length ? `
    <div class="rank-pane" data-p="in"${tab === 'in' ? '' : ' hidden'}>${inHtml}</div>
    <div class="rank-pane" data-p="out"${tab === 'out' ? '' : ' hidden'}>${outHtml || `<div class="empty">${T('Aucune élimination', 'No eliminations yet', 'Ninguna eliminación')}</div>`}</div>`
    : `<div class="empty">${T('Inscrivez des joueurs dans l\'onglet « Joueurs &amp; tables »', 'Register players in the “Players &amp; tables” tab', 'Inscribe jugadores en la pestaña «Jugadores y mesas»')}</div>`;
}

/* =========================================================
   Rendu : onglet Structure
   ========================================================= */
function renderStructure() {
  const ln = levelNumbers(), antes = S.settings.antes, mc = minChip();
  const bads = S.structure.filter(it => !fitsChips(it, mc));
  $('#chipWarn').innerHTML = bads.length ? `<div class="notice warn chip-warn"><span>⚠ ${T(`${bads.length} niveau${bads.length > 1 ? 'x' : ''} impossible${bads.length > 1 ? 's' : ''} à payer avec vos jetons (plus petit : ${fmtChips(mc)})`, `${bads.length} level${bads.length > 1 ? 's' : ''} can’t be paid with your chips (smallest: ${fmtChips(mc)})`, `${bads.length} nivel${bads.length > 1 ? 'es' : ''} imposible${bads.length > 1 ? 's' : ''} de pagar con tus fichas (la más pequeña: ${fmtChips(mc)})`)} : ${bads.slice(0, 4).map(it => `${fmtChips(it.sb)}/${fmtChips(it.bb)}`).join(', ')}${bads.length > 4 ? '…' : ''}</span>
    <button type="button" class="btn small-btn primary" id="btnFitChips">${CHIP_ICO} ${T('Adapter la structure à mes jetons', 'Fit the structure to my chips', 'Adaptar la estructura a mis fichas')}</button></div>` : '';
  $('#structTable').classList.toggle('no-ante', !antes);
  let t = 0;
  const last = S.structure.length - 1;
  const acts = i => `
    <button class="ibtn go" data-sact="go" title="Démarrer l'horloge à cette ligne">▶</button>
    <button class="ibtn" data-sact="up" title="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
    <button class="ibtn" data-sact="down" title="Descendre" ${i === last ? 'disabled' : ''}>↓</button>
    <button class="ibtn" data-sact="insLevel" title="Insérer un niveau en dessous">＋</button>
    <button class="ibtn" data-sact="insPause" title="Insérer une pause en dessous">‖</button>
    <button class="ibtn danger" data-sact="del" title="Supprimer cette ligne">✕</button>`;
  $('#structBody').innerHTML = S.structure.map((it, i) => {
    const start = t; t += it.min;
    const curCls = i === S.clock.index ? ' current' : '';
    const minIn = `<input type="number" min="1" step="1" data-sfield="min" value="${it.min}">`;
    if (it.type === 'pause') {
      return `<tr class="pause-row${curCls}" data-id="${it.id}"><td class="num">‖</td><td>${minIn}</td>
        <td colspan="${antes ? 3 : 2}" class="pause-label"><input type="text" class="pause-note" data-sfield="note" maxlength="80" value="${esc(it.note || '')}" placeholder="Pause — note facultative (ex. retrait des jetons de 25)"></td><td class="start">${fmtHM(start)}</td><td class="acts">${acts(i)}</td></tr>`;
    }
    const bad = !fitsChips(it, mc);
    return `<tr class="${curCls}${bad ? ' chip-bad' : ''}" data-id="${it.id}" ${bad ? `title="${esc(T(`Impossible à payer avec vos jetons (plus petit : ${fmtChips(mc)})`, `Can’t be paid with your chips (smallest: ${fmtChips(mc)})`, `No se puede pagar con tus fichas (la más pequeña: ${fmtChips(mc)})`))}"` : ''}><td class="num">${bad ? '⚠' : ln[i]}</td><td>${minIn}</td>
      <td><input type="number" min="0" data-sfield="sb" value="${it.sb}"></td>
      <td><input type="number" min="0" data-sfield="bb" value="${it.bb}"></td>
      <td class="col-ante"><input type="number" min="0" data-sfield="ante" value="${it.ante || 0}"></td>
      <td class="start">${fmtHM(start)}</td><td class="acts">${acts(i)}</td></tr>`;
  }).join('') || `<tr><td colspan="7" class="empty">Structure vide — ajoutez un niveau.</td></tr>`;
  updateStructSummary();
}
function updateStructSummary() {
  let t = 0;
  const starts = $$('#structBody td.start');
  S.structure.forEach((it, i) => { if (starts[i]) starts[i].textContent = fmtHM(t); t += it.min; });
  const lv = S.structure.filter(x => x.type === 'level').length, pz = S.structure.length - lv;
  $('#structSummary').textContent = `${lv} niveaux · ${pz} pause${pz > 1 ? 's' : ''} · durée totale ${fmtHM(t)}`;
  renderFormatSummary();
}

/* Assistant : réglages (mémorisés dans le tournoi) et aperçu en direct */
function assistOpts() {
  const a = S.settings.assist || {};
  return { players: expectedPlayers(), hours: a.hours > 0 ? a.hours : 4, pace: a.pace || 'normal' };
}
const fmtHours = h => { const H = Math.floor(h), M = Math.round((h - H) * 60); return M ? `${H} h ${String(M).padStart(2, '0')}` : `${H} h`; };
const fmtRatio = r => r.toFixed(2).replace(/0$/, '').replace('.', ',');
function renderAssist(fillInputs = true) {
  const o = assistOpts();
  if (fillInputs) { $('#asPlayers').value = o.players; $('#asHours').value = o.hours; $('#asPace').value = o.pace; }
  const p = planStructure(o, S.settings);
  const seq = p.structure.filter(x => x.type === 'level').map(x => fmtBlind(x.sb)).slice(0, p.levels);
  $('#assistPreview').innerHTML = `
    <div><b>${p.levels} niveaux de ${p.minutes} min</b>${p.breaks ? ` · ${p.breaks} pause${p.breaks > 1 ? 's' : ''} de ${p.breakMin} min` : ''} · fin estimée vers <b>${fmtHM(p.end)}</b></div>
    <div>Départ <b>${fmtBlind(p.sb0)} / ${fmtBlind(p.sb0 * 2)}</b> (${p.depth} grosses blindes par joueur) → fin vers <b>${fmtBlind(p.endBlind)} / ${fmtBlind(p.endBlind * 2)}</b></div>
    <div class="assist-seq">${seq.join(' · ')}</div>
    ${p.tooShort ? `<div class="assist-warn">⚠ ${T(`Avec ${p.players} joueurs et ${fmtHours(o.hours)}, un tournoi ${p.pace} demanderait des sauts de blindes de ×${fmtRatio(p.ratio)} par niveau : trop violent (au-delà de ×${fmtRatio(p.maxRatio)}).`, `With ${p.players} players and ${fmtHours(o.hours)}, a ${p.pace} tournament would need blind jumps of ×${fmtRatio(p.ratio)} per level: too steep (over ×${fmtRatio(p.maxRatio)}).`, `Con ${p.players} jugadores y ${fmtHours(o.hours)}, un torneo ${p.pace} necesitaría saltos de ×${fmtRatio(p.ratio)} por nivel: demasiado (más de ×${fmtRatio(p.maxRatio)}).`)}
      <div class="assist-fix">${p.fixHours ? `<button type="button" class="btn small-btn" data-asfix="hours" data-v="${p.fixHours}">⏱ ${T(`Passer à ${fmtHours(p.fixHours)}`, `Switch to ${fmtHours(p.fixHours)}`, `Pasar a ${fmtHours(p.fixHours)}`)}</button>` : ''}
        ${p.fixPace ? `<button type="button" class="btn small-btn" data-asfix="pace" data-v="${p.fixPace}">${T(`Choisir ${PACES[p.fixPace].label}`, `Choose ${PACES[p.fixPace].label}`, `Elegir ${PACES[p.fixPace].label}`)}</button>` : ''}</div></div>` : ''}
    ${p.tooLong ? `<div class="assist-warn">⚠ ${T(`Avec ${p.players} joueurs, ${fmtHours(o.hours)} c'est long pour un tournoi ${p.pace} : il finira sans doute avant (sauts de seulement ×${fmtRatio(p.ratio)}).`, `With ${p.players} players, ${fmtHours(o.hours)} is long for a ${p.pace} tournament: it will probably end earlier.`, `Con ${p.players} jugadores, ${fmtHours(o.hours)} es largo para un torneo ${p.pace}: probablemente terminará antes.`)}
      <div class="assist-fix">${p.fixHours && p.fixHours < o.hours ? `<button type="button" class="btn small-btn" data-asfix="hours" data-v="${p.fixHours}">⏱ ${T(`Réduire à ${fmtHours(p.fixHours)}`, `Reduce to ${fmtHours(p.fixHours)}`, `Reducir a ${fmtHours(p.fixHours)}`)}</button>` : ''}
        ${p.fixPace ? `<button type="button" class="btn small-btn" data-asfix="pace" data-v="${p.fixPace}">${T(`Choisir ${PACES[p.fixPace].label}`, `Choose ${PACES[p.fixPace].label}`, `Elegir ${PACES[p.fixPace].label}`)}</button>` : ''}</div></div>` : ''}
    ${S.settings.antes || S.settings.rebuysOn || S.settings.addonsOn ? `<div class="muted">${[S.settings.antes ? T('BB Ante : une ante par table, payée par la grosse blinde', 'BB Ante: one ante per table, paid by the big blind', 'BB Ante: una ante por mesa, pagada por la ciega grande') : '', S.settings.rebuysOn ? T('on compte 1 recave pour 2 joueurs', 'we count 1 rebuy per 2 players', 'contamos 1 recompra por cada 2 jugadores') : '', S.settings.addonsOn ? T('8 addons sur 10 joueurs', '8 add-ons per 10 players', '8 addons por cada 10 jugadores') : ''].filter(Boolean).join(' · ')}</div>` : ''}
    ${minChip() ? `<div class="muted">${CHIP_ICO} ${T(`Blindes payables avec vos jetons (plus petit : ${fmtChips(minChip())})`, `Blinds payable with your chips (smallest: ${fmtChips(minChip())})`, `Ciegas pagables con tus fichas (la más pequeña: ${fmtChips(minChip())})`)}</div>` : ''}
    <div class="muted">+ ${p.reserve} niveaux de réserve au cas où · ${fmtChips(p.chips)} jetons en jeu${S.settings.rebuysOn || S.settings.addonsOn ? ' (recaves/addons estimés)' : ''}</div>`;
}

function mutateStructure(fn, label = 'Modification de la structure') {
  checkpoint(label);
  S.settings.structDone = true;
  const curId = cur() && cur().id;
  fn();
  const idx = S.structure.findIndex(x => x.id === curId);
  if (idx < 0) {
    S.clock.index = Math.max(0, Math.min(S.clock.index, S.structure.length - 1));
    S.clock.remaining = itemMs(cur());
  } else S.clock.index = idx;
  save(); renderStructure(); renderBoard(); renderClock(); scheduleClockSounds();
}
function newLevelAfter(i) {
  let prev = null;
  for (let k = Math.min(i, S.structure.length - 1); k >= 0; k--) if (S.structure[k].type === 'level') { prev = S.structure[k]; break; }
  const m = minChip();
  let sb = roundChip(prev ? nextBlind(prev.sb) : S.settings.gen.sbStart, m);
  if (m && prev && sb <= prev.sb) sb = prev.sb + m;
  return { id: uid(), type: 'level', min: prev ? prev.min : S.settings.gen.minutes, sb, bb: sb * 2, ante: S.settings.antes && (prev ? prev.ante > 0 : S.settings.anteFrom <= 1) ? sb * 2 : 0 };
}
/* Applique « antes à partir du niveau N » : rien avant, et une ante (= grosse blinde) ensuite si elle manque */
function applyAnteFrom() {
  const from = Math.max(1, Math.round(S.settings.anteFrom || 1)), ln = levelNumbers();
  S.structure.forEach((it, i) => {
    if (it.type !== 'level') return;
    if (ln[i] < from) it.ante = 0;
    else if (!it.ante) it.ante = it.bb;
  });
}
const newPause = () => ({ id: uid(), type: 'pause', min: S.settings.gen.breakMin || 10 });

/* =========================================================
   Rendu : onglet Joueurs
   ========================================================= */
/* Joueurs ayant déjà joué dans un groupe (gardé en mémoire tant que la liste des tournois ne change pas) */
let groupPidsCache = { key: '', set: new Set() };
function groupPids(g) {
  const idx = readIndex().filter(m => inGroup(m, g) && m.id !== S.id), key = g + '|' + idx.map(m => m.id + m.entries).join(',');
  if (groupPidsCache.key !== key) groupPidsCache = { key, set: new Set(idx.flatMap(m => { const t = readTournament(m.id); return t ? t.entrants.map(e => e.pid) : []; })) };
  return groupPidsCache.set;
}
/* Trois moments : 'insc' (inscriptions), 'places' (tirées, horloge pas lancée), 'jeu', puis 'fini'. Une partie lancée sans tirage est 'jeu' */
function playersPhase() {
  if (isFinished()) return 'fini';
  if (S.clock.running || S.clock.elapsed > 0 || S.entrants.some(e => e.eliminated)) return 'jeu';
  return seatingExists() ? 'places' : 'insc';
}
/* Ce que l'organisateur a choisi sur cet écran (rien d'enregistré). tel : onglet des inscriptions sur téléphone ; late : inscrire après la clôture */
const PV = { id: '', view: 'tables', tel: 'club', q: '', find: '', late: false, moves: '', key: '' };
const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();   // « zoe » trouve « Zoé »
const nPlayers = n => T(`${n} joueur${n > 1 ? 's' : ''}`, `${n} player${n > 1 ? 's' : ''}`, `${n} jugador${n > 1 ? 'es' : ''}`);
const manageBtn = e => `<button type="button" class="t-m" data-p="menu" data-id="${e.id}" aria-label="${esc(T(`Autres actions pour ${e.name}`, `More actions for ${e.name}`, `Más acciones para ${e.name}`))}">···</button>`;
const elimBtn = e => playersPhase() === 'jeu' ? `<button type="button" class="btn ghost" data-p="elim" data-id="${e.id}">${T('Éliminer', 'Eliminate', 'Eliminar')}</button>` : '';
const backBtns = e => (canReenter(e) ? `<button type="button" class="btn ghost re" data-p="reentry" data-id="${e.id}" title="${T('Nouvelle entrée payante : tapis neuf, nouvelle place', 'New paid entry: fresh stack, new seat', 'Nueva entrada pagada: stack nuevo, nuevo asiento')}">Re-entry</button>` : '')
  + `<button type="button" class="btn ghost" data-p="unelim" data-id="${e.id}" title="${T('Annule une élimination enregistrée par erreur', 'Undo an elimination recorded by mistake', 'Anula una eliminación registrada por error')}">${T('Annuler l’élimination', 'Undo elimination', 'Anular eliminación')}</button>`;
const stepper = (act, v, id = '') => `<span class="t-cpt"><button type="button" data-p="${act}-" data-id="${id}" aria-label="${T('Moins', 'Less', 'Menos')}">−</button><b>${v}</b><button type="button" data-p="${act}+" data-id="${id}" aria-label="${T('Plus', 'More', 'Más')}">+</button></span>`;
/* Recaves, addons, re-entries et KO d'un joueur, en toutes lettres */
function playerExtras(e, bs) {
  const s = (n, w) => (n ? `${n} ${w}${n > 1 ? 's' : ''}` : '');
  return [S.settings.rebuysOn && s(e.rebuys, T('recave', 'rebuy', 'recompra')), S.settings.addonsOn && s(e.addons, 'addon'), e.reentries ? `${e.reentries} re-entry` : '', bs && bs.kos[e.id] ? `${bs.kos[e.id]} KO` : ''].filter(Boolean).join(', ');
}

/* Joueurs du club pas encore inscrits (ceux du groupe d'abord) ; un nom inconnu se crée d'un clic */
function clubList() {
  const inIds = new Set(S.entrants.map(e => e.pid)), q = PV.q.trim().replace(/\s+/g, ' '), f = fold(q), known = DB.find(p => p.name.toLowerCase() === q.toLowerCase());
  let list = DB.filter(p => !inIds.has(p.id) && fold(p.name).includes(f)), sep = -1;
  if (hasGroups()) {
    const mine = groupPids(S.groupId || ''), a = list.filter(p => mine.has(p.id));
    if (a.length && a.length < list.length) { sep = a.length; list = [...a, ...list.filter(p => !mine.has(p.id))]; }
  }
  if (known && list.includes(known)) { sep = -1; list = [known, ...list.filter(p => p !== known)]; }   // nom exact : c'est lui qu'Entrée inscrit
  return list.map((p, i) => (i === sep ? `<p class="t-sep">${T('Autres joueurs', 'Other players', 'Otros jugadores')}</p>` : '')
      + `<button type="button" class="t-add" data-p="reg" data-id="${p.id}"><b>${esc(p.name)}</b><span>${T('Inscrire', 'Register', 'Inscribir')}</span></button>`).join('')
    + (q && !known ? `<button type="button" class="t-add neuf" data-p="new"><b>${esc(q)}</b><span>${T('Nouveau joueur', 'New player', 'Nuevo jugador')}</span></button>` : '')
    + (list.length || (q && !known) ? '' : `<p class="m-vide">${q ? T('Déjà inscrit.', 'Already registered.', 'Ya inscrito.') : DB.length ? T('Tous les joueurs du club sont inscrits.', 'All club players are registered.', 'Todos los jugadores del club están inscritos.') : T('Tapez un premier nom : ITM le retient pour les prochaines fois.', 'Type a first name: ITM remembers it for next time.', 'Escriba un primer nombre: ITM lo recuerda para la próxima vez.')}</p>`);
}
function playersSide(phase) {
  const label = T('Chercher ou ajouter un joueur', 'Find or add a player', 'Buscar o añadir un jugador');
  const field = `<input id="pSearch" placeholder="${label}" aria-label="${label}" autocomplete="off" maxlength="${NAME_MAX}" value="${esc(PV.q)}">`;
  if (phase !== 'jeu') return `<div class="t-reg"><h2 class="pc">${T('Joueurs du club', 'Club players', 'Jugadores del club')}</h2><h2 class="retard">${T('Un joueur en plus', 'One more player', 'Un jugador más')}</h2>${field}<div class="t-club" id="pClub">${clubList()}</div></div>`;
  const reg = regStatus(), rb = rebuyStatus(), closed = reg === 'closed' && !PV.late, until = n => T(`jusqu’au niveau ${n}`, `until level ${n}`, `hasta el nivel ${n}`);
  const same = reg && rb && S.settings.lateReg !== false && +S.settings.regUntil === +S.settings.rebuyUntil;
  const info = [reg === 'closed' ? (same ? T('Inscriptions et recaves terminées', 'Registration and rebuys closed', 'Inscripciones y recompras cerradas') : T('Inscriptions terminées', 'Registration closed', 'Inscripciones cerradas'))
      : reg ? `${same ? T('Inscriptions et recaves', 'Registration and rebuys', 'Inscripciones y recompras') : T('Inscriptions', 'Registration', 'Inscripciones')} ${until(S.settings.regUntil)}` : T('Inscriptions ouvertes', 'Registration open', 'Inscripciones abiertas'),
    same || !rb ? '' : rb === 'closed' ? T('recaves terminées', 'rebuys closed', 'recompras cerradas') : `${T('recaves', 'rebuys', 'recompras')} ${until(S.settings.rebuyUntil)}`].filter(Boolean).join(', ');
  const pm = placesMap(), out = S.entrants.filter(e => e.eliminated).sort((a, b) => pm[a.id] - pm[b.id]), box = $('.t-out'), open = box ? box.open : innerWidth > 1100;
  // Re-entry refusée : écrite dans la liste (une seule fois si c'est la même raison pour tous)
  const why = e => (reentryOpen(e) && reentryBlock(e) ? `${T('Re-entry fermée', 'Re-entry closed', 'Re-entry cerrada')} : ${reentryBlock(e)}` : '');
  const all = out.length && out.every(e => why(e) === why(out[0])) ? why(out[0]) : '';
  return `<div class="t-reg ${closed ? 'clos' : ''}"><p>${info}</p>${closed ? `<button type="button" class="m-lien" data-p="late">${T('Inscrire quand même', 'Register anyway', 'Inscribir de todos modos')}</button>` : `${field}<div class="t-club" id="pClub">${PV.q ? clubList() : ''}</div>`}</div>
    <details class="t-out" ${open ? 'open' : ''}><summary>${T('Éliminés', 'Eliminated', 'Eliminados')} <span>${out.length}</span></summary>${all ? `<p class="m-vide">${all}</p>` : ''}${out.map(e => `<div class="t-l ${canReenter(e) ? 'deux' : ''}"><span class="t-n">${ordinal(pm[e.id])}</span><button type="button" class="t-q" data-p="menu" data-id="${e.id}"><b>${esc(e.name)}</b>${!all && why(e) ? `<small>${why(e)}</small>` : ''}</button>${backBtns(e)}</div>`).join('') || `<p class="m-vide">${T('Personne pour l’instant.', 'Nobody yet.', 'Nadie por ahora.')}</p>`}</details>`;
}
/* Sièges autour de la table (dessin de 1500 x 900, centre à 0,0), dans le même ordre que l'horloge : croupier en bas, siège 1 à sa gauche.
   Plaques plus écartées que sur la TV : ici la table est petite et le nom doit rester lisible */
function planSpots(c) {
  if (c < 4) return [[-590, 200], ...(c > 2 ? [[0, -390]] : []), [590, 200]];
  const low = c > 11 ? [190, 510] : c > 7 ? [235] : [], top = c - 4 - 2 * low.length, gap = top > 4 ? 1180 / (top - 1) : top > 3 ? 322 : 350;
  return [...low.map(x => [-x, 390]), [-590, 180], [-590, -180], ...Array.from({ length: top }, (_, i) => [(i - (top - 1) / 2) * gap, -390]), [590, -180], [590, 180], ...low.slice().reverse().map(x => [x, 390])];
}
const playerLine = (e, n, bs) => `<div class="t-l"><span class="t-n">${n}</span><button type="button" class="t-q" data-p="menu" data-id="${e.id}"><b>${esc(e.name)}</b>${playerExtras(e, bs) ? `<small>${playerExtras(e, bs)}</small>` : ''}</button>${elimBtn(e)}${manageBtn(e)}</div>`;
const plateTag = e => [S.settings.rebuysOn && e.rebuys ? `R${e.rebuys}` : '', S.settings.addonsOn && e.addons ? `A${e.addons > 1 ? e.addons : ''}` : ''].filter(Boolean).join(' ');
function tablesPlan(bs) {
  const g = tableGroups(), nums = Object.keys(g).map(Number).sort((a, b) => a - b);
  return `<div class="t-plans n${Math.min(nums.length, 3)}">${nums.map(t => {
    const l = g[t].slice().sort((a, b) => a.seat - b.seat), names = l.map(e => e.name), title = T(`Table ${t}`, `Table ${t}`, `Mesa ${t}`);
    return `<section class="t-un"><h3>${title}<span>${nPlayers(l.length)}</span></h3>
      <div class="t-plan">${tableSvg()}<div class="t-nom"><b>${title}</b><span>${nPlayers(l.length)}</span></div>${planSpots(Math.max(capFor(nums.length), ...l.map(e => e.seat))).map(([x, y], i) => {
        const e = l.find(z => z.seat === i + 1), at = `style="left:${((750 + x) / 15).toFixed(2)}%;top:${((450 + y) / 9).toFixed(2)}%"`, more = e && playerExtras(e, bs);
        return e ? `<button type="button" class="t-s" ${at} data-p="menu" data-id="${e.id}" title="${esc(e.name)}${more ? ' : ' + more : ''}" aria-label="${T('Siège', 'Seat', 'Asiento')} ${e.seat}, ${esc(e.name)}"><i>${e.seat}</i><span>${esc(nameInitial(e.name, names))}</span>${plateTag(e) ? `<sup>${plateTag(e)}</sup>` : ''}</button>`
          : `<span class="t-s libre" ${at}><i>${i + 1}</i></span>`;
      }).join('')}</div>
      <div class="t-liste">${l.map(e => playerLine(e, e.seat, bs)).join('')}</div></section>`;
  }).join('')}</div>`;
}
function namesRows(bs) {
  const f = fold(PV.find.trim()), rb = S.settings.rebuysOn, ad = S.settings.addonsOn, l = active().filter(e => fold(e.name).includes(f)).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const row = e => {
    const more = playerExtras(e, bs);
    return `<div class="t-r"><button type="button" class="t-q" data-p="menu" data-id="${e.id}"><b>${esc(e.name)}</b></button><span class="t-pl">${e.table ? cap(seatTxt(e)) : T('Sans place', 'No seat', 'Sin asiento')}${more ? `<small>, ${more}</small>` : ''}</span>
      ${rb ? stepper('rebuy', e.rebuys, e.id) : ''}${ad ? stepper('addon', e.addons, e.id) : ''}${bs ? `<span class="t-b">${bs.kos[e.id] ? `${bs.kos[e.id]} KO, ${fmtMoney(Math.round(bs.cash[e.id] * 100))}` : ''}</span>` : ''}<span class="t-fin">${elimBtn(e)}${manageBtn(e)}</span></div>`;
  };
  return `<div class="t-r t-tete"><span>${T('Joueur', 'Player', 'Jugador')}</span><span>${T('Place', 'Seat', 'Asiento')}</span>${rb ? `<span>${T('Recaves', 'Rebuys', 'Recompras')}</span>` : ''}${ad ? '<span>Addons</span>' : ''}${bs ? '<span>Bounty</span>' : ''}<span></span></div>`
    + (l.map(row).join('') || `<p class="m-vide">${T('Aucun joueur à ce nom.', 'No player with that name.', 'Ningún jugador con ese nombre.')}</p>`);
}
function namesList(bs) {
  const label = T('Chercher un joueur', 'Find a player', 'Buscar un jugador'), cols = `minmax(140px, 1fr) 160px ${S.settings.rebuysOn ? '110px ' : ''}${S.settings.addonsOn ? '110px ' : ''}${bs ? '120px ' : ''}170px`;
  return `<input id="pFind" class="t-ql" placeholder="${label}" aria-label="${label}" autocomplete="off" value="${esc(PV.find)}"><div class="t-az" id="pNames" style="--cols:${cols}">${namesRows(bs)}</div>`;
}
function playersMain(phase) {
  const act = active(), n = act.length, total = S.entrants.length, bs = bountyOn() ? bountyState() : null, seated = seatingExists();
  if (phase === 'fini') {
    const pm = placesMap();
    return `<header class="t-tete1"><div><h2>${esc(T(`${act[0].name} remporte le tournoi`, `${act[0].name} wins the tournament`, `${act[0].name} gana el torneo`))}</h2><p>${T('Tournoi terminé. Une élimination par erreur ? Annulez-la.', 'Tournament over. Eliminated someone by mistake? Undo it.', 'Torneo terminado. ¿Una eliminación por error? Anúlela.')}</p></div>
      <div class="t-act"><button type="button" class="btn primary t-go" data-p="result">${T('Voir le résultat', 'See the result', 'Ver el resultado')}</button></div></header>
      <div class="t-ins">${S.entrants.slice().sort((a, b) => pm[a.id] - pm[b.id]).map(e => `<div class="t-l"><span class="t-n">${ordinal(pm[e.id])}</span><button type="button" class="t-q" data-p="menu" data-id="${e.id}"><b>${esc(e.name)}</b></button>${e.eliminated ? backBtns(e) : ''}</div>`).join('')}</div>`;
  }
  if (phase === 'insc') {
    const t = targetTables(n), sizes = [...new Set([Math.floor(n / t), Math.ceil(n / t)])].join(T(' ou ', ' or ', ' o '));
    const step = (k, txt) => `<span class="t-stp">${txt}${stepper(k, S.table[k])}</span>`;
    return `<header class="t-tete1"><div><h2>${n ? T(`${n} inscrit${n > 1 ? 's' : ''}`, `${n} registered`, `${n} inscrito${n > 1 ? 's' : ''}`) : T('Aucun inscrit', 'Nobody registered', 'Ningún inscrito')}${S.table.maxPlayers ? ` <small>${T('sur', 'of', 'de')} ${S.table.maxPlayers} ${T('maximum', 'maximum', 'máximo')}</small>` : ''}</h2>
      <p>${n > 1 ? T(`Cela fera ${t} table${t > 1 ? 's' : ''} de ${sizes} joueurs.`, `That makes ${t} table${t > 1 ? 's' : ''} of ${sizes} players.`, `Serán ${t} mesa${t > 1 ? 's' : ''} de ${sizes} jugadores.`) : T('Choisissez les joueurs dans la liste du club, ou tapez un nom.', 'Pick players from the club list, or type a name.', 'Elija jugadores de la lista del club, o escriba un nombre.')}</p></div>
      <div class="t-act">${step('perTable', T('Places par table', 'Seats per table', 'Asientos por mesa'))}${step('finalTable', T('Table finale', 'Final table', 'Mesa final'))}<button type="button" class="btn primary t-go" data-p="draw" ${n > 1 ? '' : 'disabled'}>${T('Tirer les places au sort', 'Draw the seats', 'Sortear los asientos')}</button></div></header>
      <div class="t-ins">${S.entrants.map((e, i) => `<div class="t-l"><span class="t-n">${i + 1}</span><button type="button" class="t-q" data-p="menu" data-id="${e.id}"><b>${esc(e.name)}</b></button><button type="button" class="t-m" data-p="unreg" data-id="${e.id}" aria-label="${esc(T(`Désinscrire ${e.name}`, `Unregister ${e.name}`, `Dar de baja a ${e.name}`))}" title="${T('Désinscrire', 'Unregister', 'Dar de baja')}">✕</button></div>`).join('')}</div>`;
  }
  const nt = Object.keys(tableGroups()).length, lost = seated ? act.filter(e => !e.table) : [], view = seated ? PV.view : 'list', moves = (S.lastMoves || []).join('\n');
  const tabs = seated ? `<div class="m-ong" role="group" aria-label="${T('Affichage', 'View', 'Vista')}">${[['tables', T('Par table', 'By table', 'Por mesa')], ['list', T('Par nom', 'By name', 'Por nombre')]].map(([k, t]) => `<button type="button" data-p="view" data-id="${k}" aria-pressed="${view === k}">${t}</button>`).join('')}</div>`
    : `<button type="button" class="btn ghost" data-p="draw" ${n > 1 ? '' : 'disabled'}>${T('Tirer les places au sort', 'Draw the seats', 'Sortear los asientos')}</button>`;
  const opt = T('Options des tables', 'Table options', 'Opciones de mesas'), box = $('.t-moves'), open = moves !== PV.moves ? !!movesNow() : box && box.open;   // de nouveaux déplacements s'ouvrent tout seuls
  PV.moves = moves;
  return `<header class="t-tete1"><div><h2>${phase === 'places' ? `${nPlayers(n)}, ${nt} ${T('table', 'table', 'mesa')}${nt > 1 ? 's' : ''}` : `${n} ${T('en jeu', 'in play', 'en juego')} <small>${T('sur', 'of', 'de')} ${total}</small>`}</h2>${phase === 'places' ? `<p>${T('Les places restent affichées sur la télé jusqu’au lancement de l’horloge.', 'Seats stay on the TV until the clock starts.', 'Los asientos siguen en la tele hasta iniciar el reloj.')}</p>` : ''}</div>
    <div class="t-act">${tabs}${phase === 'places' ? `<button type="button" class="btn ghost" data-p="draw">${T('Refaire le tirage', 'Redraw', 'Repetir el sorteo')}</button><button type="button" class="btn primary t-go" data-p="clock">${T('Aller à l’horloge', 'Go to the clock', 'Ir al reloj')}</button>` : ''}<button type="button" class="t-m" data-p="tables" aria-label="${opt}" title="${opt}">···</button></div></header>
    ${lost.length ? `<div class="t-perdus"><h3>${T('Sans place', 'No seat', 'Sin asiento')}, ${lost.length}<button type="button" class="btn ghost" data-p="seat">${T('Donner une place', 'Give a seat', 'Dar un asiento')}</button></h3>${view === 'tables' ? lost.map(e => playerLine(e, '–', bs)).join('') : ''}</div>` : ''}
    ${moves ? `<details class="t-moves" ${open ? 'open' : ''}><summary>${T('Derniers déplacements', 'Latest moves', 'Últimos cambios')} <span>${S.lastMoves.length}</span></summary>${S.lastMoves.map(m => `<p>${esc(m)}</p>`).join('')}</details>` : ''}
    ${view === 'tables' ? tablesPlan(bs) : namesList(bs)}`;
}
// Un joueur est à la fois dans le dessin des tables et dans la liste, l'un des deux étant masqué selon l'écran
const shown = sel => $$(sel, $('#players')).find(x => x.offsetParent);
function renderPlayers() {
  renderBalanceBar();
  if (PV.id !== S.id) Object.assign(PV, { id: S.id, tel: 'club', q: '', find: '', late: false, moves: (S.lastMoves || []).join('\n') });
  if (activeTab !== 'joueurs') return;
  const el = $('#players'), phase = playersPhase(), cols = ['.t-corps', '.t-cote'], y = cols.map(c => ($(c, el) || {}).scrollTop || 0);
  PV.key = phase + S.clock.index;
  // Tout l'écran est réécrit : on garde le défilement, et le champ ou le bouton où l'on était
  const f = el.contains(document.activeElement) ? document.activeElement : null, caret = f && f.matches('input') ? [f.selectionStart, f.selectionEnd] : null;
  const sel = !f ? '' : f.id ? '#' + f.id : f.dataset.p ? `[data-p="${f.dataset.p}"]` + (f.dataset.id ? `[data-id="${f.dataset.id}"]` : '') : '';
  el.className = `players-page ${phase} tel-${PV.tel}`;
  el.innerHTML = (phase === 'insc' ? `<div class="m-ong t-tel">${[['club', T('Joueurs du club', 'Club players', 'Jugadores del club')], ['ins', `${T('Inscrits', 'Registered', 'Inscritos')}, ${S.entrants.length}`]].map(([k, t]) => `<button type="button" data-p="tel" data-id="${k}" aria-pressed="${PV.tel === k}">${t}</button>`).join('')}</div>` : '')
    + (phase === 'fini' ? '' : `<aside class="t-cote">${playersSide(phase)}</aside>`) + `<div class="t-corps">${playersMain(phase)}</div>`;
  const back = sel && shown(sel);
  if (back) { back.focus({ preventScroll: true }); if (caret) back.setSelectionRange(...caret); }
  cols.forEach((c, i) => { if ($(c, el)) $(c, el).scrollTop = y[i]; });
}

/* Petit menu d'un joueur ou des tables : sous le bouton sur ordinateur, en bas de l'écran sur téléphone */
let menuFrom = '';
function playerMenuHtml(e) {
  const pm = placesMap(), phase = playersPhase(), btn = (act, txt, cls = '') => `<button type="button" class="${cls}" data-p="${act}" data-id="${e.id}">${txt}</button>`;
  const where = e.eliminated || phase === 'fini' ? T(`${ordinal(pm[e.id])} place`, `${ordinal(pm[e.id])} place`, `${ordinal(pm[e.id])} puesto`) : e.table ? cap(seatTxt(e)) : phase === 'insc' ? `${T('Inscription n°', 'Entry no.', 'Inscripción n.º')} ${S.entrants.indexOf(e) + 1}` : T('Sans place', 'No seat', 'Sin asiento');
  const count = (on, act, txt, v) => (on && !e.eliminated ? `<div class="m-c"><span>${txt}</span>${stepper(act, v, e.id)}</div>` : '');
  return `<h3>${esc(e.name)}</h3><p>${where}</p>${count(S.settings.rebuysOn, 'rebuy', T('Recaves', 'Rebuys', 'Recompras'), e.rebuys)}${count(S.settings.addonsOn, 'addon', 'Addons', e.addons)}
    ${e.eliminated ? (!reentryOpen(e) ? '' : reentryBlock(e) ? `<p>${T('Re-entry fermée', 'Re-entry closed', 'Re-entry cerrada')} : ${reentryBlock(e)}</p>` : btn('reentry', 'Re-entry', 'fort')) + btn('unelim', T('Annuler l’élimination', 'Undo elimination', 'Anular eliminación')) : phase === 'jeu' ? btn('elim', T('Éliminer', 'Eliminate', 'Eliminar'), 'fort') : ''}
    ${!e.eliminated && e.table && phase !== 'fini' ? btn('moveseat', T('Changer de place', 'Change seat', 'Cambiar de asiento')) : ''}
    ${btn('profile', T('Voir sa fiche', 'See profile', 'Ver su ficha'))}${btn('unreg', T('Désinscrire', 'Unregister', 'Dar de baja'))}`;
}
const tablesMenuHtml = () => `<h3>${T('Tables', 'Tables', 'Mesas')}</h3><div class="m-c"><span>${T('Places par table', 'Seats per table', 'Asientos por mesa')}</span>${stepper('perTable', S.table.perTable)}</div><div class="m-c"><span>${T('Table finale', 'Final table', 'Mesa final')}</span>${stepper('finalTable', S.table.finalTable)}</div>
  ${seatingExists() ? `<button type="button" data-p="balance">${T('Équilibrer les tables', 'Balance the tables', 'Equilibrar las mesas')}</button><button type="button" data-p="draw">${T('Refaire tout le tirage', 'Redraw every seat', 'Repetir todo el sorteo')}</button>` : ''}`;
function openPlayerMenu(b, html) {
  const m = $('#playerMenu');
  menuFrom = `[data-p="${b.dataset.p}"]` + (b.dataset.id ? `[data-id="${b.dataset.id}"]` : '');
  m.innerHTML = html; m.hidden = $('#playerVeil').hidden = false; m.style.left = m.style.top = '';
  if (innerWidth > 760) {
    const r = b.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  }
  $('button', m).focus({ preventScroll: true });
}
function closePlayerMenu() {
  if ($('#playerMenu').hidden) return;
  $('#playerMenu').hidden = $('#playerVeil').hidden = true;
  const b = shown(menuFrom); if (b) b.focus({ preventScroll: true });
}
async function playersClick(ev) {
  const b = ev.target.closest('[data-p]'); if (!b) return;
  const act = b.dataset.p, id = b.dataset.id, ent = S.entrants.find(x => x.id === id), inMenu = $('#playerMenu').contains(b);
  if (act === 'menu') return ent && openPlayerMenu(b, playerMenuHtml(ent));
  if (act === 'tables') return openPlayerMenu(b, tablesMenuHtml());
  // Les compteurs laissent le menu ouvert, sauf s'ils posent une question
  const count = /^(rebuy|addon|perTable|finalTable)([+-])$/.exec(act);
  if (count) {
    const what = count[1], up = count[2] === '+';
    if (!ent && (what === 'rebuy' || what === 'addon')) return;
    if (what === 'rebuy' && up) { if (bountyOn() || rebuyStatus() === 'closed') closePlayerMenu(); await requestRebuy(ent); }
    else {
      if (what === 'rebuy') { if (!ent.rebuys) return; checkpoint(`Retrait d'une recave (${ent.name})`); ent.rebuys--; removeLastKo(ent.id, 'rebuy'); }
      else if (what === 'addon') {
        if (!up && !ent.addons) return;
        const max = S.settings.addonMax == null ? 1 : S.settings.addonMax;   // 0 = sans limite
        if (up && max && ent.addons >= max) return toast(T(`${ent.name} a déjà ses addons (maximum ${max}, réglable dans Structure)`, `${ent.name} already has the maximum add-ons (${max}, see Structure)`, `${ent.name} ya tiene el máximo de addons (${max}, ver Estructura)`));
        checkpoint(up ? `Addon de ${ent.name}` : `Retrait d'un addon (${ent.name})`); ent.addons += up ? 1 : -1;
      }
      else { const v = Math.max(2, Math.min(12, S.table[what] + (up ? 1 : -1))); if (v === S.table[what]) return; checkpoint(T('Places par table', 'Seats per table', 'Asientos por mesa')); S.table[what] = v; }
      save(); refreshData();
    }
    const m = $('#playerMenu');
    if (inMenu && !m.hidden) { m.innerHTML = ent ? playerMenuHtml(ent) : tablesMenuHtml(); $(`[data-p="${act}"]`, m).focus({ preventScroll: true }); }
    return;
  }
  closePlayerMenu();
  switch (act) {
    case 'view': PV.view = id; return renderPlayers();
    case 'tel': PV.tel = id; return renderPlayers();
    case 'late': PV.late = true; renderPlayers(); return $('#pSearch').focus();
    case 'clock': return showTab('tournoi');
    case 'result': setEndHidden(false); return showTab('tournoi');
    case 'profile': return ent && openPlayerProfile(playerKey(ent));
    case 'moveseat': return ent && openSeatPicker(ent);
    case 'balance': return balanceTables();
    case 'draw':
      if (seatingExists() && !await askConfirm(T('Refaire un tirage au sort complet ? Tous les joueurs changeront de place.', 'Redraw every seat? All players will move.', '¿Repetir todo el sorteo? Todos los jugadores cambiarán de asiento.'))) return;
      generateSeating(); return window.scrollTo(0, 0);
    case 'seat': checkpoint(T('Places données', 'Seats given', 'Asientos dados')); active().filter(e => !e.table).forEach(seatPlayer); break;
    case 'reg': case 'new': {
      const name = PV.q, p = DB.find(x => x.id === id), typed = !!name && matchMedia('(pointer: fine)').matches;
      PV.q = '';
      const before = S.entrants.length;
      if (act === 'new') await registerByName(name); else if (p) await register(p);
      if (S.entrants.length > before) PV.late = false;   // inscriptions closes : un retardataire à la fois
      renderPlayers();   // même si la confirmation a été refusée, la recherche repart vide
      if (typed && $('#pSearch')) $('#pSearch').focus();
      return;
    }
    case 'elim': return ent && requestEliminate(ent);
    case 'reentry': return ent && requestReentry(ent);
    case 'unelim':   // l'ordre des éliminations est conservé ; on retire juste ce joueur de la liste
      if (!ent) return;
      checkpoint(`Annulation de l’élimination de ${ent.name}`);
      ent.eliminated = false; ent.elimOrder = null;
      removeLastKo(ent.id, 'elim');
      if (seatingExists()) seatPlayer(ent);
      toast(T(`${ent.name} de retour en jeu${ent.table ? ` → Table ${ent.table}, siège ${ent.seat}` : ''}`, `${ent.name} back in${ent.table ? ` → Table ${ent.table}, seat ${ent.seat}` : ''}`, `${ent.name} de vuelta${ent.table ? ` → Mesa ${ent.table}, asiento ${ent.seat}` : ''}`));
      break;
    case 'unreg':
      if (!ent || !await askConfirm(T(`Désinscrire ${ent.name} de ce tournoi ?`, `Unregister ${ent.name} from this tournament?`, `¿Dar de baja a ${ent.name} de este torneo?`))) return;
      checkpoint(`Désinscription de ${ent.name}`);
      S.entrants = S.entrants.filter(x => x !== ent);
      S.kos = S.kos.filter(k => k.victim !== ent.id).map(k => (k.by === ent.id ? { ...k, by: null } : k));
      break;
  }
  save(); refreshData();
}
function bindPlayers() {
  $$('#players, #playerMenu').forEach(el => el.addEventListener('click', playersClick));
  $('#playerVeil').addEventListener('click', closePlayerMenu);
  $('#players').addEventListener('input', e => {
    if (e.target.id === 'pSearch') { PV.q = e.target.value; $('#pClub').innerHTML = playersPhase() === 'jeu' && !PV.q ? '' : clubList(); }
    if (e.target.id === 'pFind') { PV.find = e.target.value; $('#pNames').innerHTML = namesRows(bountyOn() ? bountyState() : null); }
  });
  $('#players').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.id !== 'pSearch' || !PV.q.trim()) return;
    e.preventDefault();   // sinon la même touche appuie aussitôt sur OK dans la confirmation qui s'ouvre
    const b = $('#pClub button'); if (b) b.click();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#playerMenu').hidden) { e.stopPropagation(); closePlayerMenu(); } }, true);
}

function capFor(nTables) { return nTables <= 1 ? Math.max(S.table.perTable, S.table.finalTable) : S.table.perTable; }
function targetTables(n) { return n <= S.table.finalTable ? 1 : Math.ceil(n / S.table.perTable); }
function tableGroups() {
  const g = {};
  active().forEach(e => { if (e.table) (g[e.table] = g[e.table] || []).push(e); });
  return g;
}
function freeSeats(t, cap) {
  const used = new Set(active().filter(e => e.table === t).map(e => e.seat));
  const f = [];
  for (let s = 1; s <= cap; s++) if (!used.has(s)) f.push(s);
  return f;
}
const pickRandom = a => a[Math.floor(Math.random() * a.length)];

function generateSeating() {
  const act = shuffle(active());
  if (!act.length) return toast('Aucun joueur en jeu');
  checkpoint('Tirage au sort des places');
  const nT = targetTables(act.length), cap = capFor(nT);
  const buckets = Array.from({ length: nT }, () => []);
  act.forEach((e, k) => buckets[k % nT].push(e));
  buckets.forEach((b, i) => {
    const seats = shuffle(Array.from({ length: cap }, (_, s) => s + 1));
    b.forEach((e, k) => { e.table = i + 1; e.seat = seats[k]; });
  });
  S.lastMoves = [];
  save(); renderPlayers(); renderBoard();
  toast(`Placement généré : ${act.length} joueurs sur ${nT} table${nT > 1 ? 's' : ''}`);
}

/* Place un joueur (inscription tardive / réintégration) à la table la moins remplie */
function seatPlayer(e) {
  const g = tableGroups(), nums = Object.keys(g).map(Number);
  if (!nums.length) { e.table = 1; e.seat = pickRandom(freeSeats(1, capFor(1))); return; }
  const cap = capFor(nums.length);
  const candidates = nums.filter(t => freeSeats(t, cap).length).sort((a, b) => g[a].length - g[b].length || a - b);
  if (candidates.length) { e.table = candidates[0]; e.seat = pickRandom(freeSeats(candidates[0], cap)); }
  else { const t = Math.max(...nums) + 1; e.table = t; e.seat = pickRandom(freeSeats(t, S.table.perTable)); }
}

function balanceTables() {
  const act = active();
  if (!act.length) return toast('Aucun joueur en jeu');
  if (!seatingExists()) return generateSeating();
  checkpoint('Rééquilibrage des tables');
  const moves = [];
  const where = e => (e.table ? `Table ${e.table} siège ${e.seat}` : 'sans place');
  const notice = [];
  const move = (e, from, t, cap) => {
    e.table = t; e.seat = pickRandom(freeSeats(t, cap));
    moves.push(`${e.name} : ${from} → Table ${t} siège ${e.seat}`);
    notice.push({ name: e.name, table: t, seat: e.seat });
  };
  const target = targetTables(act.length);
  let g = tableGroups();
  const nums = Object.keys(g).map(Number);
  // Tables à casser : les moins remplies (à égalité, les numéros les plus hauts)
  const order = nums.slice().sort((a, b) => g[a].length - g[b].length || b - a);
  const toBreak = order.slice(0, Math.max(0, nums.length - target));
  const keep = nums.filter(n => !toBreak.includes(n)).sort((a, b) => a - b);
  const cap = capFor(keep.length);
  const count = t => active().filter(e => e.table === t).length;
  const pickDest = () => keep.filter(t => freeSeats(t, cap).length).sort((a, b) => count(a) - count(b) || a - b)[0];

  // Joueurs à replacer : ceux des tables cassées + ceux sans place
  const toMove = shuffle(act.filter(e => !e.table || toBreak.includes(e.table)));
  const froms = new Map(toMove.map(e => [e, where(e)]));
  toMove.forEach(e => { e.table = null; e.seat = null; });
  toMove.forEach(e => { const d = pickDest(); if (d) move(e, froms.get(e), d, cap); });
  // Écart max d'un joueur entre les tables
  for (let guard = 0; guard < 200; guard++) {
    const sorted = keep.slice().sort((a, b) => count(b) - count(a));
    const big = sorted[0], small = sorted[sorted.length - 1];
    if (count(big) - count(small) <= 1) break;
    const e = pickRandom(active().filter(x => x.table === big));
    const from = where(e);
    e.table = null; e.seat = null; // libère le siège avant de calculer les places libres
    move(e, from, small, cap);
  }
  S.lastMoves = moves;
  if (notice.length) announceMoves(notice, toBreak);
  save(); renderPlayers(); renderBoard();
  toast(moves.length ? `${moves.length} déplacement${moves.length > 1 ? 's' : ''}` : 'Les tables sont déjà équilibrées');
}

/* ---------- Conseil de rééquilibrage (règles validées par Fiffou, TDA) ----------
   - casser une table dès que les joueurs restants tiennent sur une table de moins (prioritaire, même en main par main) ;
   - déplacer 1 joueur quand l'écart atteint 3 (ou 2 quand il ne reste que 2 tables) ;
   - rien pendant le main par main, sauf une table à casser. */
function balanceGap(nTables) { return nTables <= 2 ? 2 : 3; }
function balanceAdvice() {
  const act = active();
  if (act.length < 2) return null;
  const g = tableGroups(), nums = Object.keys(g).map(Number);
  if (nums.length < 2) return null;
  const target = targetTables(act.length);
  if (nums.length > target) {
    const order = nums.slice().sort((a, b) => g[a].length - g[b].length || b - a);
    return { kind: 'break', table: order[0], final: target === 1, sig: `break:${order[0]}:${act.length}` };
  }
  if (S.h4h && S.h4h.on) return null;
  const sorted = nums.slice().sort((a, b) => g[b].length - g[a].length || a - b);
  const from = sorted[0], to = sorted[sorted.length - 1];
  if (g[from].length - g[to].length < balanceGap(nums.length)) return null;
  const seat = freeSeats(to, capFor(nums.length))[0];
  if (!seat) return null;
  return { kind: 'move', from, to, seat, sig: `move:${from}:${to}:${act.length}` };
}
let balanceSnooze = '';   // « Plus tard » : masqué jusqu'au prochain changement (élimination, inscription…)
let balanceShown = '';   // conseil déjà affiché : le bandeau ne pulse qu'à son apparition
function renderBalanceBar() {
  const els = $$('#balanceBar, #boardAdvice, #playersAdvice');   // bandeau des autres onglets ; sur l'horloge, à la place du titre ; en haut de Joueurs et tables
  const a = balanceAdvice();
  if (!a || a.sig === balanceSnooze) { balanceShown = ''; els.forEach(el => { el.hidden = true; el.innerHTML = ''; el.classList.remove('bb-new'); }); return; }
  const txt = a.kind === 'break'
    ? (a.final ? T(`Table finale : réunissez tout le monde (la table ${a.table} est cassée)`, `Final table: bring everyone together (table ${a.table} breaks)`, `Mesa final: reúna a todos (se rompe la mesa ${a.table})`)
               : T(`Table ${a.table} à casser : ses joueurs vont sur les places libres`, `Break table ${a.table}: its players go to the empty seats`, `Romper la mesa ${a.table}: sus jugadores van a los asientos libres`))
    : T(`Déplacer 1 joueur : Table ${a.from} → Table ${a.to}, siège ${a.seat}`, `Move 1 player: Table ${a.from} → Table ${a.to}, seat ${a.seat}`, `Mover 1 jugador: Mesa ${a.from} → Mesa ${a.to}, asiento ${a.seat}`);
  const go = a.kind === 'break' ? T('Répartir les joueurs', 'Reseat the players', 'Repartir a los jugadores') : T('Choisir le joueur', 'Pick the player', 'Elegir al jugador');
  const html = `<span class="bb-ico">⚖</span><span class="bb-txt">${esc(txt)}</span>
    <button type="button" class="btn primary small-btn" data-bb="go">${go}</button>
    <button type="button" class="btn ghost small-btn" data-bb="later">${T('Plus tard', 'Later', 'Más tarde')}</button>`;
  els.forEach(el => { el.innerHTML = html; el.hidden = false; });
  const what = a.sig.slice(0, a.sig.lastIndexOf(':'));   // sans le nombre de joueurs : une élimination ailleurs ne relance pas
  if (what === balanceShown) return;
  balanceShown = what;
  els.forEach(el => el.classList.add('bb-new'));
  setTimeout(() => els.forEach(el => el.classList.remove('bb-new')), 2500);   // retirée : changer d'onglet ne rejoue pas
}
function movePlayer(e, to, seat) {
  checkpoint(T('Déplacement de joueur', 'Player move', 'Cambio de jugador'));
  const other = active().find(x => x !== e && x.table === to && x.seat === seat);   // siège pris : ils échangent
  const moved = other ? [[e, to, seat], [other, e.table, e.seat]] : [[e, to, seat]];
  S.lastMoves = moved.map(([p, t, n]) => `${p.name} : Table ${p.table} siège ${p.seat} → Table ${t} siège ${n}`);
  moved.forEach(([p, t, n]) => { p.table = t; p.seat = n; });
  announceMoves(moved.map(([p]) => ({ name: p.name, table: p.table, seat: p.seat })));
  save(); renderPlayers(); renderBoard();
  toast(`✔ ${moved.map(([p]) => `${p.name} → ${seatTxt(p)}`).join(' · ')}`);
}
/* « Changer de place » : une table puis un siège */
function openSeatPicker(e) {
  const g = tableGroups(), nums = Object.keys(g).map(Number).sort((a, b) => a - b);
  let t = e.table;
  const { ov, close } = qqModal('bb-pick', ''), box = $('.modal', ov);
  const draw = () => {
    const cap = Math.max(capFor(nums.length), ...g[t].map(x => x.seat));
    box.innerHTML = `<h3>${esc(T(`Changer ${e.name} de place`, `Move ${e.name}`, `Cambiar de asiento a ${e.name}`))}</h3>
      <p class="muted">${T('Aujourd’hui', 'Now', 'Ahora')} : ${seatTxt(e)}. ${T('Un siège occupé : les deux joueurs échangent.', 'Taken seat: the two players swap.', 'Asiento ocupado: los dos jugadores se intercambian.')}</p>
      ${nums.length > 1 ? `<div class="m-ong seat-tabs">${nums.map(n => `<button type="button" data-st="${n}" aria-pressed="${n === t}">Table ${n}</button>`).join('')}</div>` : ''}
      <div class="bb-list">${Array.from({ length: cap }, (_, i) => {
        const x = g[t].find(y => y.seat === i + 1);
        return `<button type="button" class="bb-player" data-seat="${i + 1}" ${x === e ? 'disabled' : ''}><span class="ap-seat">${i + 1}</span>${x ? `<span class="bb-n">${esc(x.name)}</span>` : `<em>${T('Libre', 'Free', 'Libre')}</em>`}</button>`;
      }).join('')}</div>
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>${T('Annuler', 'Cancel', 'Cancelar')}</button></div>`;
  };
  ov.addEventListener('click', ev => {
    const tab = ev.target.closest('[data-st]'), b = ev.target.closest('[data-seat]');
    if (tab) { t = +tab.dataset.st; draw(); return $(`[data-st="${t}"]`, box).focus(); }
    if (b) { close(); movePlayer(e, t, +b.dataset.seat); }
  });
  draw();
}
function openBalanceAction() {
  const a = balanceAdvice(); if (!a) return renderBalanceBar();
  if (a.kind === 'break') {
    balanceTables();
    const m = S.lastMoves || [];
    if (m.length) askAlert(T('Qui va où', 'Who goes where', 'Quién va adónde') + '\n' + m.join('\n'));
    return;
  }
  const players = active().filter(e => e.table === a.from).sort((x, y) => (x.seat || 0) - (y.seat || 0));
  const { ov, close } = qqModal('bb-pick', `<h3>⚖ ${T(`Table ${a.from} → Table ${a.to}, siège ${a.seat}`, `Table ${a.from} → Table ${a.to}, seat ${a.seat}`, `Mesa ${a.from} → Mesa ${a.to}, asiento ${a.seat}`)}</h3>
    <p class="muted">${T('Touchez le joueur qui sera <b>grosse blinde au prochain coup</b> : c’est lui qui se déplace (règle officielle).', 'Tap the player who will be <b>big blind next hand</b>: that player moves (official rule).', 'Toque al jugador que será <b>ciega grande en la próxima mano</b>: es quien se cambia (regla oficial).')}</p>
    <div class="bb-list">${players.map(e => `<button type="button" class="bb-player" data-bbp="${e.id}"><span class="ap-seat">${e.seat || '–'}</span><span class="bb-n">${esc(e.name)}</span></button>`).join('')}</div>
    <div class="modal-actions"><button type="button" class="btn ghost" data-close>${T('Annuler', 'Cancel', 'Cancelar')}</button><button type="button" class="btn" data-bbrand>${T('Au hasard', 'Random', 'Al azar')}</button></div>`);
  ov.addEventListener('click', ev => {
    const b = ev.target.closest('[data-bbp]'), r = ev.target.closest('[data-bbrand]');
    if (!b && !r) return;
    const e = b ? players.find(x => x.id === b.dataset.bbp) : pickRandom(players);
    if (!e) return;
    close(); movePlayer(e, a.to, a.seat);
  });
}

/* =========================================================
   Annuler / Rétablir (Ctrl+Z / Ctrl+Y)
   Chaque action enregistre une photo de l'état juste avant.
   kind 'data'  : on restaure les données mais pas l'horloge (annuler une élimination ne fait pas reculer le temps)
   kind 'clock' : on restaure seulement l'horloge (niveau suivant par erreur…), en tenant compte du temps écoulé depuis
   kind 'all'   : tout (génération de structure)
   ========================================================= */
const undoStack = [], redoStack = [];
function checkpoint(label, kind = 'data') {
  if (DISPLAY) return;
  undoStack.push({ label, kind, snap: JSON.stringify(S), at: Date.now() });
  if (undoStack.length > 80) undoStack.shift();
  redoStack.length = 0;
  updateUndoUI();
}
function restoreFrom(entry) {
  const snap = normalize(JSON.parse(entry.snap));
  let next;
  if (entry.kind === 'clock') { next = normalize(clone(S)); next.clock = snap.clock; next.clock.savedAt = entry.at; }
  else if (entry.kind === 'all') { next = snap; next.clock.savedAt = entry.at; }
  else {
    next = snap; next.clock = clone(S.clock); next.clock.savedAt = Date.now();
    if (next.clock.index >= next.structure.length) { next.clock.index = Math.max(0, next.structure.length - 1); next.clock.remaining = itemMs(next.structure[next.clock.index]); }
  }
  activate(next, true);
}
function undo() {
  const e = undoStack.pop();
  if (!e) return toast('Rien à annuler');
  redoStack.push({ label: e.label, kind: e.kind, snap: JSON.stringify(S), at: Date.now() });
  restoreFrom(e); updateUndoUI();
  toast(`Annulé : ${e.label}`);
}
function redo() {
  const e = redoStack.pop();
  if (!e) return toast('Rien à rétablir');
  undoStack.push({ label: e.label, kind: e.kind, snap: JSON.stringify(S), at: Date.now() });
  restoreFrom(e); updateUndoUI();
  toast(`Rétabli : ${e.label}`);
}
function updateUndoUI() {
  const u = $('#btnUndo'), r = $('#btnRedo');
  if (!u) return;
  const lu = undoStack[undoStack.length - 1], lr = redoStack[redoStack.length - 1];
  u.disabled = !lu; r.disabled = !lr;
  u.title = lu ? `Annuler : ${lu.label} (Ctrl+Z)` : 'Rien à annuler';
  r.title = lr ? `Rétablir : ${lr.label} (Ctrl+Y)` : 'Rien à rétablir';
}
/* Pour les champs de saisie : une seule photo par champ modifié (au premier caractère tapé) */
let pendingInputCk = null;
function inputCheckpoint(el) {
  if (pendingInputCk !== el) return;
  pendingInputCk = null;
  const lab = el.closest('label'), row = el.closest('.fmt-row');
  let txt = lab ? lab.childNodes[0].textContent.trim() : '';
  if (row) txt = row.querySelector('.fmt-name b').textContent + (txt ? ` (${txt.toLowerCase()})` : '');
  if (!txt) txt = el.dataset.sfield ? 'structure des blindes' : el.dataset.pct !== undefined ? 'répartition des gains' : 'réglage';
  checkpoint(`Modification : ${txt}`);
}

/* Fenêtre de choix d'un joueur (« Qui l'a éliminé ? ») : par table, la sienne affichée, les autres repliées */
function pickGroups(list) {
  const by = {}; list.forEach(c => (by[c.table || 0] = by[c.table || 0] || []).push(c));
  return Object.keys(by).map(Number).sort((a, b) => (a || 99) - (b || 99)).map(t => `${t ? `<div class="pick-sep">${T(`Table ${t}`, `Table ${t}`, `Mesa ${t}`)}</div>` : ''}<div class="pick-grid">${by[t].map(c => `<button type="button" class="btn pick" data-pick="${c.id}" title="${esc(c.name)}">${esc(c.name)}</button>`).join('')}</div>`).join('');
}
function pickPlayer(title, sub, candidates, cb, { none, rebuy, skipBox } = {}) {
  const ov = document.createElement('div');
  ov.className = 'modal-ov';
  const near = candidates.filter(c => !c.other), far = candidates.filter(c => c.other), folded = near.length && far.length;
  ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h3>${esc(title)}</h3><p class="muted">${sub}</p>
    ${pickGroups(folded ? near : candidates) || `<p class="muted">${T('Aucun autre joueur en jeu', 'No other player in', 'Ningún otro jugador en juego')}</p>`}
    ${folded ? `<details class="pick-more"><summary>${T('Autres tables', 'Other tables', 'Otras mesas')}</summary>${pickGroups(far)}</details>` : ''}
    ${skipBox ? `<label class="pick-skip"><input type="checkbox" data-skipbox> ${T('Ne plus demander (se change dans ⚙ Réglages)', 'Don’t ask again (change in ⚙ Settings)', 'No volver a preguntar (se cambia en ⚙ Ajustes)')}</label>` : ''}
    <div class="modal-actions">${rebuy ? `<button type="button" class="btn" data-rebuy>${T('Il recave (reste en jeu)', 'Rebuys (stays in)', 'Recompra (sigue en juego)')}</button>` : ''}<button type="button" class="btn" data-pick="">${none || T('Sans préciser', 'Skip', 'Sin precisar')}</button><button type="button" class="btn ghost" data-cancel>${T('Annuler', 'Cancel', 'Cancelar')}</button></div></div>`;
  const close = overlayClose(ov);
  ov.addEventListener('click', e => {
    if (e.target === ov || e.target.closest('[data-cancel]')) return close();
    if (e.target.closest('[data-rebuy]')) { close(); return rebuy(); }
    const b = e.target.closest('[data-pick]'); if (!b) return;
    if (skipBox && ov.querySelector('[data-skipbox]').checked) store(KEY_ASK_KILLER, '0');
    close(); cb(b.dataset.pick || null);
  });
  document.body.appendChild(ov);
}
function eliminatorCandidates(victim) {
  return active().filter(x => x.id !== victim.id)
    .sort((a, b) => (a.table === victim.table ? 0 : 1) - (b.table === victim.table ? 0 : 1) || a.name.localeCompare(b.name, 'fr'))
    .map(x => ({ id: x.id, name: x.name, table: x.table, other: !!(victim.table && x.table && x.table !== victim.table) }));
}
/* Élimination : on demande qui a éliminé le joueur (bounty, points par KO, statistiques).
   Sans bounty ni points par KO, l'organisateur peut ne plus le demander (⚙ Réglages) : les KO ne comptent alors ni dans les fiches ni pour départager */
const KEY_ASK_KILLER = 'chipclock.askKiller';
const koPoints = () => { const se = S.seasonId && readSeasons().find(x => x.id === S.seasonId); return !!(se && se.scoring && se.scoring.ko); };
const mustAskKiller = () => bountyOn() || koPoints() || localStorage.getItem(KEY_ASK_KILLER) !== '0';
function requestEliminate(e) {
  if (active().length < 2) return toast(`${e.name} est le dernier joueur en jeu : c'est le vainqueur`);
  if (!mustAskKiller()) return eliminate(e, null);
  pickPlayer(T(`Qui a éliminé ${e.name} ?`, `Who eliminated ${e.name}?`, `¿Quién eliminó a ${e.name}?`),
    bountyOn() ? T('Le bounty sera attribué à ce joueur.', 'This player gets the bounty.', 'Este jugador se lleva el bounty.') : T('Sert aux statistiques', 'Used for statistics', 'Sirve para las estadísticas'),
    eliminatorCandidates(e), by => eliminate(e, by),
    { none: T('Éliminer sans préciser', 'Eliminate without saying', 'Eliminar sin precisar'), rebuy: S.settings.rebuysOn && rebuyStatus() !== 'closed' ? () => requestRebuy(e) : null, skipBox: !bountyOn() && !koPoints() });
}
async function requestRebuy(e) {
  if (rebuyStatus() === 'closed' && !await askConfirm(`Les recaves sont terminées (jusqu'au niveau ${S.settings.rebuyUntil}).\n\nEnregistrer quand même une recave pour ${e.name} ?`)) return;
  const apply = by => {
    checkpoint(`Recave de ${e.name}`);
    e.rebuys++;
    if (bountyOn()) S.kos.push({ victim: e.id, by, type: 'rebuy', at: Date.now() });
    save(); refreshData();
    toast(T(`Recave de ${e.name}`, `${e.name} rebought`, `Recompra de ${e.name}`));
  };
  if (!bountyOn()) return apply(null);
  pickPlayer(`Qui a sorti ${e.name} ?`, 'Recave : le bounty de sa tête est attribué, puis il repart avec une nouvelle tête.', eliminatorCandidates(e), apply);
}
/* Re-entry : un joueur éliminé repaie une entrée et revient avec un tapis neuf, à une nouvelle place (table la moins remplie).
   Seulement tant que les inscriptions sont ouvertes, jamais à la bulle ni dans les places payées, ni en main par main. */
const reentryOpen = e => !!(S.settings.reentryOn && e.eliminated && !isFinished());   // la question se pose
/* Pourquoi elle est refusée ('' = permise) */
function reentryBlock(e) {
  const max = S.settings.reentryMax == null ? 1 : S.settings.reentryMax;
  if (max && (e.reentries || 0) >= max) return T(`maximum atteint (${max} par joueur)`, `maximum reached (${max} per player)`, `máximo alcanzado (${max} por jugador)`);
  if (regStatus() === 'closed') return T('inscriptions terminées (Structure → Inscription tardive)', 'registration closed (Structure → Late registration)', 'inscripciones cerradas (Estructura → Inscripción tardía)');
  const n = prizePlaces();
  if ((S.h4h && S.h4h.on) || (n > 0 && active().length <= n + 1)) return T('la bulle est atteinte', 'the bubble is reached', 'se ha llegado a la burbuja');   // bulle atteinte : plus d'entrée
  return '';
}
const canReenter = e => reentryOpen(e) && !reentryBlock(e);
async function requestReentry(e) {
  if (!canReenter(e)) return;
  const price = isFreeroll() ? '' : T(` : encaisser ${fmtMoney(Math.round(S.payout.buyin * 100))}`, `: collect ${fmtMoney(Math.round(S.payout.buyin * 100))}`, `: cobrar ${fmtMoney(Math.round(S.payout.buyin * 100))}`);
  if (!await askConfirm(T(`Re-entry de ${e.name}${price}.

Il repart avec un tapis neuf de ${fmtChips(S.settings.startStack)}, à une nouvelle place.`, `Re-entry for ${e.name}${price}.

Fresh stack of ${fmtChips(S.settings.startStack)}, new seat.`, `Re-entry de ${e.name}${price}.

Vuelve con un stack nuevo de ${fmtChips(S.settings.startStack)}, en un nuevo asiento.`))) return;
  checkpoint(`Re-entry de ${e.name}`);
  e.reentries = (e.reentries || 0) + 1;
  e.eliminated = false; e.elimOrder = null;   // sa place finale sera celle de sa dernière élimination
  S.kos.push({ victim: e.id, by: null, type: 'reentry', at: Date.now() });
  if (seatingExists()) seatPlayer(e);
  save(); refreshData();
  toast(T(`↻ Re-entry de ${e.name}${e.table ? ` → Table ${e.table}, siège ${e.seat}` : ''}`, `↻ ${e.name} re-entered${e.table ? ` → Table ${e.table}, seat ${e.seat}` : ''}`, `↻ Re-entry de ${e.name}${e.table ? ` → Mesa ${e.table}, asiento ${e.seat}` : ''}`));
}
function removeLastKo(victimId, type) {
  for (let i = S.kos.length - 1; i >= 0; i--) if (S.kos[i].victim === victimId && S.kos[i].type === type) { S.kos.splice(i, 1); return; }
}

/* Inscriptions */
function registerByName(name) {
  name = name.trim().replace(/\s+/g, ' ');
  if (!name) return;
  let p = DB.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!p) { p = { id: uid(), name }; DB.push(p); DB.sort((a, b) => a.name.localeCompare(b.name, 'fr')); saveDB(); }
  return register(p);
}
async function register(p) {
  if (S.entrants.some(e => e.pid === p.id)) return toast(`${p.name} est déjà inscrit`);
  const why = S.settings.lateReg === false ? T('pas d’inscription tardive', 'no late registration', 'sin inscripción tardía') : T(`fin du niveau ${S.settings.regUntil}`, `end of level ${S.settings.regUntil}`, `fin del nivel ${S.settings.regUntil}`);
  if (regStatus() === 'closed' && !await askConfirm(T(`Les inscriptions sont terminées (${why}).\n\nInscrire ${p.name} quand même ?`, `Registration is closed (${why}).\n\nRegister ${p.name} anyway?`, `Las inscripciones están cerradas (${why}).\n\n¿Inscribir a ${p.name} de todos modos?`))) return;
  // Limite de joueurs (0 = sans limite) : on ne demande qu'une fois, puis la limite est levée pour ce tournoi
  if (S.table.maxPlayers && S.entrants.length >= S.table.maxPlayers) {
    if (!await askConfirm(T(`Le maximum de ${S.table.maxPlayers} joueurs est atteint.

Inscrire ${p.name} quand même ? La limite sera retirée pour ce tournoi (vous pourrez la remettre dans Structure → Entrée).`, `The maximum of ${S.table.maxPlayers} players is reached.

Register ${p.name} anyway? The limit will be removed for this tournament.`, `Se alcanzó el máximo de ${S.table.maxPlayers} jugadores.

¿Inscribir a ${p.name} de todos modos? Se quitará el límite para este torneo.`))) return;
    S.table.maxPlayers = 0; populateBinds();
  }
  checkpoint(`Inscription de ${p.name}`);
  const e = { id: uid(), pid: p.id, name: p.name, rebuys: 0, addons: 0, reentries: 0, eliminated: false, elimOrder: null, table: null, seat: null };
  S.entrants.push(e);
  let msg = `${p.name} inscrit`;
  if (seatingExists()) { seatPlayer(e); msg += ` → Table ${e.table}, siège ${e.seat}`; }
  save(); refreshData(); toast(msg);
}
/* Renommer / fusionner un joueur mémorisé.
   Le changement s'applique à tous les tournois enregistrés (et donc au classement de saison). */
const isPlayer = (e, p) => e.pid === p.id || (!e.pid && e.name.toLowerCase() === p.name.toLowerCase());
function allTournaments() {   // le tournoi ouvert + tous les autres
  return [S, ...readIndex().filter(m => m.id !== S.id).map(m => readTournament(m.id)).filter(Boolean)];
}
function storeQuietly(t) {    // enregistre sans changer la date « modifié » ni l'ordre de Mes tournois
  if (t === S) return save();
  if (store(tKey(t.id), t)) writeIndex(readIndex().map(m => (m.id === t.id ? { ...metaOf(t), updatedAt: m.updatedAt } : m)));   // stockage plein : store() le dit
}
async function renamePlayer(p) {
  const input = await askText(`Nouveau nom pour « ${p.name} » :\n\n(Si vous tapez le nom d'un autre joueur enregistré, ITM propose de fusionner les deux.)`, p.name);
  if (input == null) return;
  const name = input.trim().replace(/\s+/g, ' ');
  if (!name || name === p.name) return;
  const other = DB.find(x => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase());
  if (other) return mergePlayers(p, other);
  if ([...name].length > NAME_MAX) return askAlert(`Nom trop long
${NAME_MAX} caractères au maximum.`);
  const old = { ...p };
  allTournaments().forEach(t => {
    let changed = false;
    t.entrants.forEach(e => { if (isPlayer(e, old)) { e.pid = p.id; e.name = name; changed = true; } });
    if (changed) storeQuietly(t);
  });
  p.name = name;
  DB.sort((a, b) => a.name.localeCompare(b.name, 'fr')); saveDB();
  undoStack.length = 0; redoStack.length = 0; updateUndoUI();
  refreshData();
  toast(`« ${old.name} » renommé en « ${name} »`);
}
async function mergePlayers(from, into) {
  const list = allTournaments();
  const clash = list.filter(t => t.entrants.some(e => isPlayer(e, from)) && t.entrants.some(e => isPlayer(e, into)));
  if (clash.length) {
    await askAlert(`Impossible de fusionner : « ${from.name} » et « ${into.name} » sont inscrits tous les deux dans ${clash.length > 1 ? 'ces tournois' : 'ce tournoi'} :\n\n${clash.map(t => '• ' + t.name).join('\n')}\n\nCe sont donc deux personnes différentes (ou désinscrivez le doublon d'abord).`);
    return;
  }
  const n = list.filter(t => t.entrants.some(e => isPlayer(e, from))).length;
  if (!await askConfirm(`Fusionner « ${from.name} » avec « ${into.name} » ?\n\n${n ? `Ses ${n} tournoi${n > 1 ? 's' : ''} et ses points de saison passeront` : 'Il passera'} sous le nom « ${into.name} », et « ${from.name} » disparaîtra de la liste.\n\nCette action ne peut pas être annulée.`)) return;
  list.forEach(t => {
    let changed = false;
    t.entrants.forEach(e => { if (isPlayer(e, from)) { e.pid = into.id; e.name = into.name; changed = true; } });
    if (changed) storeQuietly(t);
  });
  DB = DB.filter(x => x.id !== from.id); saveDB();
  undoStack.length = 0; redoStack.length = 0; updateUndoUI();   // l'historique contiendrait l'ancien joueur
  refreshData();
  toast(`« ${from.name} » fusionné avec « ${into.name} »`);
}

function eliminate(e, by = null) {
  if (e.eliminated || active().length < 2) return;   // jamais 0 joueur en jeu : le dernier est le vainqueur
  checkpoint(`Élimination de ${e.name}`);
  const fromTable = e.table, was = active().length, n = prizePlaces();
  e.eliminated = true; e.elimOrder = ++S.elimSeq; e.table = null; e.seat = null;
  // La bulle éclate : la TV joue l'effet si la marque a moins de 15 s (voir playBurst)
  if (nightLots() && n > 1 && S.entrants.length > n && was > n && was - 1 <= n && was - 1 >= 2 && !S.deal) S.bubbleAt = Date.now();
  // Main par main : on note la main jouée, pour repérer deux joueurs sautés sur la même main
  const h = S.h4h && S.h4h.on ? S.h4h : null;
  if (h) { e.h4hHand = `${h.sid || 0}:${h.hands}`; e.h4hTable = fromTable; }
  S.kos.push({ victim: e.id, by, type: 'elim', at: Date.now() });   // toujours noté (bounty et statistiques)
  const pm = placesMap(), act = active();
  save(); refreshData();
  const killer = by && S.entrants.find(x => x.id === by);
  if (act.length === 1 && S.entrants.length > 1) { S.clock.running = false; save(); renderClock(); updateWakeLock(); toast(`${act[0].name} remporte le tournoi !`); const win = act[0].name; setTimeout(() => { if (isFinished()) speak(`${win} remporte le tournoi !`); }, 3100); setTimeout(seasonTick, 3500); }   // la voix suit l'apparition du nom à l'écran (2,8 s) : sans ce délai elle le dit avant qu'on le voie
  else toast(T(`${e.name} éliminé — ${pm[e.id]}e place${killer ? ` · KO par ${killer.name}` : ''}`, `${e.name} eliminated — place ${pm[e.id]}${killer ? ` · KO by ${killer.name}` : ''}`, `${e.name} eliminado — puesto ${pm[e.id]}${killer ? ` · KO de ${killer.name}` : ''}`));
  // La bulle vient d'éclater pendant le main par main : l'horloge reste arrêtée le temps de régler la main
  // (un autre joueur a pu sauter sur la même main) ; l'organisateur relance avec « Reprendre l'horloge »
  if (h && !h.burst && nightLots() && act.length <= prizePlaces() && act.length > 1) {
    S.h4h = { ...S.h4h, burst: true }; save(); renderBoard();
    speak(isFreeroll() ? T('Fin de la bulle. Tous les joueurs restants ont gagné un lot.', 'The bubble has burst. All remaining players win a prize.', 'Se rompió la burbuja. Todos los jugadores restantes ganan un premio.') : "Fin de la bulle. Tous les joueurs restants sont dans l'argent.");
  }
  if (h) {
    const same = S.entrants.filter(x => x.eliminated && x.id !== e.id && x.h4hHand === e.h4hHand);
    if (same.length) askSameHand(e, same);
  }
}
/* Deux joueurs (ou plus) sautés pendant le même tour de main par main.
   Règle retenue (version simple) : celui qui avait le plus de jetons au début de la main finit devant,
   qu'ils soient à la même table ou non. On demande d'abord si c'était bien la même main. */
function askSameHand(e, others) {
  const group = [...others, e];
  const names = others.map(x => x.name).join(', ');
  const ov = document.createElement('div');
  ov.className = 'modal-ov';
  const close = overlayClose(ov);
  const ranked = [];   // du plus gros au plus petit tapis de début de main
  const draw = () => {
    const left = group.filter(x => !ranked.includes(x));
    const step = ranked.length
      ? `<p>Ensuite, qui avait le plus de jetons parmi les joueurs restants ?</p>`
      : `<p><b>${esc(names)}</b> ${others.length > 1 ? 'ont' : 'a'} déjà sauté pendant ce tour. Si <b>${esc(e.name)}</b> a sauté sur la <b>même main</b>, qui avait le plus de jetons <b>au début de la main</b> ?</p>`;
    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h3>Même main ?</h3>${step}
      <p class="muted">Celui qui avait le plus gros tapis au début de la main finit devant.</p>
      <div class="pick-grid">${left.map(c => `<button class="btn pick" data-sh="${c.id}" title="${esc(c.name)}">${esc(c.name)}${c.h4hTable ? ` <small>T${c.h4hTable}</small>` : ''}</button>`).join('')}</div>
      <div class="modal-actions">${ranked.length ? '' : '<button class="btn ghost" data-sh-no>Non, ce n’était pas la même main</button>'}</div></div>`;
  };
  ov.addEventListener('click', ev => {
    if (ev.target.closest('[data-sh-no]')) { delete e.h4hHand; save(); return close(); }
    const b = ev.target.closest('[data-sh]'); if (!b) return;
    ranked.push(group.find(x => x.id === b.dataset.sh));
    const left = group.filter(x => !ranked.includes(x));
    if (left.length > 1) return draw();
    ranked.push(left[0]);
    close(); applySameHand(ranked);
  });
  draw();
  document.body.appendChild(ov);
}
function applySameHand(ranked) {
  checkpoint('Départage : même main');
  // le plus gros tapis reçoit le plus grand numéro d'élimination, donc la meilleure place
  const orders = ranked.map(x => x.elimOrder).sort((a, b) => b - a);
  ranked.forEach((x, i) => { x.elimOrder = orders[i]; });
  save(); refreshData();
  const pm = placesMap();
  toast(`Même main : ${ranked.map(x => `${x.name} ${ordinal(pm[x.id])}`).join(' · ')}`);
}

/* =========================================================
   Main par main (à la bulle)
   - l'horloge est en pause ; on retire X min (réglage 1/2/3, 1 par défaut) à chaque TOUR complet,
     c'est-à-dire quand toutes les tables ont fini leur main ; jamais plus que le temps restant du niveau
   - dès que la bulle éclate, on sort du mode et le décompte repart normalement
   ========================================================= */
const h4hPref = () => { try { return [1, 2, 3].includes(+localStorage.getItem('chipclock.h4hMin')) ? +localStorage.getItem('chipclock.h4hMin') : 1; } catch (e) { return 1; } };
const isBubble = () => { const n = prizePlaces(); return n > 0 && S.entrants.length > n && active().length === n + 1; };
/* Le temps retiré se choisit au lancement ; le dernier choix est proposé */
function askH4h() {
  openBox('#h4hDlg');
  $$('[data-h4m]').forEach(b => b.classList.toggle('primary', +b.dataset.h4m === h4hPref()));
  $(`[data-h4m="${h4hPref()}"]`).focus();
}
function startH4h() {
  if (S.h4h && S.h4h.on) return;
  checkpoint('Main par main', 'all');
  S.h4h = { on: true, sid: Date.now(), hands: 0, done: {}, min: h4hPref(), wasRunning: S.clock.running };
  S.clock.running = false;
  save(); renderClock(); renderBoard(); scheduleClockSounds(); updateWakeLock();
  speak(`Main par main. Moins ${sayNumber(S.h4h.min)} minute${S.h4h.min > 1 ? 's' : ''} à chaque tour.`);
  toast(`Main par main : −${S.h4h.min} min à chaque tour`);
}
function stopH4h() {
  if (!S.h4h || !S.h4h.on) return;
  checkpoint('Fin du main par main', 'all');
  const resume = S.h4h.wasRunning;
  S.h4h = { ...S.h4h, on: false };
  if (resume) { S.clock.running = true; lastTick = Date.now(); }
  save(); renderClock(); renderBoard(); scheduleClockSounds(); updateWakeLock();
  toast('Main par main terminé');
}
function endH4hInMoney() {
  checkpoint("Fin de la bulle", 'all');
  S.h4h = { ...S.h4h, on: false, burst: false, itmAt: Date.now() };
  S.clock.running = true; lastTick = Date.now();
  save(); renderClock(); renderBoard(); scheduleClockSounds(); updateWakeLock();
  toast(isFreeroll() ? T('Dans les lots ! L\'horloge repart.', 'In the prizes! The clock restarts.', '¡En los premios! El reloj sigue.') : "Dans l'argent ! L'horloge repart.");
}
/* Un tour complet de main par main est joué : on retire le temps une seule fois */
function nextH4hRound() {
  const h = S.h4h; if (!h || !h.on) return;
  checkpoint('Main par main : tour suivant', 'all');
  const min = h.min || 1;
  S.clock.remaining = Math.max(1000, S.clock.remaining - min * 60000);   // ne déborde jamais sur le niveau suivant
  S.h4h = { ...h, hands: h.hands + 1, done: {} };
  save(); renderClock(); renderBoard();
  toast(`Tour ${S.h4h.hands} terminé : −${min} min`);
}
function toggleH4hTable(t) {
  const h = S.h4h; if (!h || !h.on) return;
  const done = { ...h.done, [t]: !h.done[t] };
  const tables = Object.keys(tableGroups());
  S.h4h = { ...h, done };
  if (tables.length && tables.every(x => done[x])) return nextH4hRound();
  save(); renderBoard();
}
/* ---------- Écran de fin de tournoi : podium, places payées, classement de la saison, Partager ---------- */
const ordinal = n => T(n === 1 ? '1er' : `${n}e`, n + ((n % 100 > 10 && n % 100 < 14) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'), `${n}º`);
// shortcut: l'ordre des manches vient de la date prévue (sinon de création) ; noter l'heure de fin si des manches se jouent dans le désordre
const nightKey = t => `${t.seasonDate || isoDay(new Date(t.createdAt))} ${String(t.createdAt).padStart(15, '0')}`;
const playedBefore = (a, b) => nightKey(a) < nightKey(b);
function endResult() {
  const pm = placesMap(), fin = payoutCalc().final, bs = bountyOn() ? bountyState() : null, fr = isFreeroll();
  const gain = (e, p) => fr ? (nightLots() && lotOf(S, p) ? lotOf(S, p) : '')
    : (v => v ? fmtMoney(v) : '')(prizeOf(e, p, fin) + (bs ? Math.round(bs.cash[e.id] * 100) : 0));
  const inDeal = e => !!(S.deal && S.deal.amounts[e.id] != null);   // payé par le deal, même hors des places payées prévues
  const all = S.entrants.filter(e => pm[e.id]).sort((a, b) => pm[a.id] - pm[b.id])
    .map(e => ({ key: e.pid || e.name.toLowerCase(), name: e.name, place: pm[e.id], gain: gain(e, pm[e.id]), paid: pm[e.id] <= Math.max(3, prizePlaces()) || inDeal(e) }));
  const places = all.filter(p => p.paid);
  const season = S.seasonId && readSeasons().find(x => x.id === S.seasonId);
  let rank = null;
  if (season) {
    const upTo = m => m.seasonId === season.id && (m.id === S.id || playedBefore(m, S));   // classement arrêté à cette manche, même rouverte plus tard
    const { list, done } = seasonStandings({ ...season, match: upTo }), pz = seasonPrizes(season);
    const before = seasonStandings({ ...season, match: m => m.id !== S.id && upTo(m) }).list;   // classement d'avant ce tournoi, pour les flèches
    const prev = {}; before.forEach(p => { prev[p.key] = p.rank; });
    const all = list.map(p => {
      const h = p.history.find(x => x.tid === S.id);
      const lot = p.tied && p.rank <= pz.places ? T('Lot à départager', 'Prize to be decided', 'Premio por desempatar') : seasonLot(p, pz);
      return { key: p.key, name: p.name, pos: p.rank, tied: p.tied, points: p.points, wins: p.wins, lot, tonight: h ? h.pts : null, move: prev[p.key] == null ? 'new' : prev[p.key] - p.rank };
    });
    const w = S.entrants.find(e => pm[e.id] === 1), wk = w && (w.pid || w.name.toLowerCase());
    const climb = before.length ? all.filter(x => x.tonight != null && x.move !== 'new' && x.move >= 2).sort((a, b) => b.move - a.move)[0] : null;
    const fall = before.length ? all.filter(x => x.tonight != null && x.move !== 'new' && x.move <= -2).sort((a, b) => a.move - b.move)[0] : null;
    // final : dernière manche prévue. La soirée ne montre alors ni classement, ni rang, ni remontée ou chute : le champion se découvre au clic
    const dts = seasonDates(season), en = dts.find(x => x.t && x.t.id === S.id);   // même numéro que le nom du tournoi et le calendrier
    rank = { final: !!(pz.planned && done.length >= pz.planned && list.length), name: season.name, round: en && en.n ? en.n : dts.length ? done.length : roundNo(season, S.id), first: !before.length, rows: all, winner: all.find(x => x.key === wk) || null, climb, fall };
  }
  // Pas de lots de soirée : ce qu'on gagne, ce sont les points
  const secs = fr && !(nightLots() && prizePlaces());
  if (secs && rank) places.forEach(p => { const x = rank.rows.find(y => y.key === p.key); p.gain = x && x.tonight != null ? '+' + ptsTxt(x.tonight) : ''; });
  // Statistiques de la soirée : le plus de KO (éliminations seulement), la plus belle remontée au classement de saison
  const stats = [], kos = {};
  (S.kos || []).filter(k => k.type === 'elim' && k.by).forEach(k => { kos[k.by] = (kos[k.by] || 0) + 1; });
  const topKo = Math.max(0, ...Object.values(kos));
  if (topKo >= 2) {
    const who = S.entrants.filter(e => kos[e.id] === topKo).map(e => e.name);
    if (who.length <= 2) stats.push({ label: T('Plus de KO', 'Most knockouts', 'Más eliminaciones'), value: `${who.join(T(' et ', ' and ', ' y '))} (${topKo})` });
  }
  if (rank && !rank.final && rank.climb) stats.push({ label: T('Plus belle remontée', 'Biggest climb', 'Mayor remontada'), value: `${rank.climb.name} ▲${rank.climb.move}` });
  if (rank && !rank.final && rank.fall) stats.push({ label: T('Plus grosse chute', 'Biggest drop', 'Mayor caída'), value: `${rank.fall.name} ▼${-rank.fall.move}` });
  // Bounties gagnés hors des places affichées : à ne pas oublier de payer
  const bounties = !bs ? [] : S.entrants.filter(e => bs.cash[e.id] > 0 && !places.some(p => p.name === e.name))
    .map(e => ({ name: e.name, gain: fmtMoney(Math.round(bs.cash[e.id] * 100)) }));
  return { winner: places[0] ? places[0].name : '', places, all, rank, stats, bounties, secs };
}
/* « +16 pts ce soir, 3e de la saison (▲13) » ; le dernier soir, seulement les points */
const tonightTxt = p => p.tonight == null ? '' : T(`+${ptsTxt(p.tonight)} ce soir`, `+${ptsTxt(p.tonight)} tonight`, `+${ptsTxt(p.tonight)} hoy`);
function winnerLine(k, secs) {
  const wr = k.winner;
  const wMove = k.first ? '' : wr.move === 'new' ? ` (${T('nouveau', 'new', 'nuevo')})` : wr.move > 0 ? ` (▲${wr.move})` : wr.move < 0 ? ` (▼${-wr.move})` : '';
  const pos = k.final ? '' : T(`${ordinal(wr.pos)}${exAequo(wr)} de la saison${wMove}`, `${ordinal(wr.pos)}${exAequo(wr)} in the season${wMove}`, `${ordinal(wr.pos)}${exAequo(wr)} de la temporada${wMove}`);
  return [secs ? '' : tonightTxt(wr), pos].filter(Boolean).join(', ');
}
let endHtml = '', endView = '';
/* id du tournoi vu en cours de jeu sur cet appareil : un tournoi déjà terminé qu'on ouvre ou qu'on reçoit par la synchro n'a pas de fanfare */
let endLiveId = null;
function renderEndScreen() {
  const el = $('#endScreen'); if (!el) return;
  if (!isFinished() && (S.endHidden || S.endChamp || S.endTab)) { S.endHidden = S.endChamp = false; S.endTab = ''; save(); }   // joueur réintégré : l'écran de fin se rouvrira à la prochaine fin
  const show = isFinished() && (DISPLAY || !S.endHidden);   // « Fermer » ne concerne que l'organisateur, la TV garde le résultat
  el.hidden = !show;
  if (!show) { el.innerHTML = endHtml = endView = ''; if (!isFinished()) endLiveId = S.id; return; }
  loadShareLogo();   // prêt avant le clic sur Partager
  const r = endResult(), k = r.rank;
  // Dernière manche : soirée, puis champion (S.endChamp vrai), puis classement final ('rank'). Toujours au clic de l'organisateur, la TV suit
  const view = !(k && k.final && S.endChamp) ? 'night' : S.endChamp === 'rank' ? 'rank' : 'champ';
  const html = view === 'night' ? nightHtml(r) : view === 'champ' ? seasonChampHtml(k) : seasonRankHtml(k);
  if (endHtml !== html) {   // même contenu : on ne touche à rien, sinon l'animation d'entrée se rejouerait
    const had = el.contains(document.activeElement);
    el.innerHTML = endHtml = html;
    // Onglet, nom corrigé, classement ou retour du classement au champion : pas de nouvelle arrivée
    if (view === endView || view === 'rank' || endView === 'rank') el.firstElementChild.classList.add('fixe');
    else if (view === 'champ') {
      const live = !!endView || endLiveId === S.id;
      if (live) SFX.champ();   // l'animation d'arrivée se joue : le son est calé dessus (pas pour un tournoi déjà terminé qu'on ouvre)
      // Voix 1,3 s après l'impact du nom (6,2 s, impact à 6,5 s ; réglé à l'oreille) ; plus posée et plus haute que les annonces ordinaires
      const names = k.rows.filter(p => p.pos === 1).map(p => shortName(p.name)), many = names.length > 1;
      const who = many ? names.slice(0, -1).join(', ') + T(' et ', ' and ', ' y ') + names[names.length - 1] : names[0];
      setTimeout(() => { if (live && isFinished() && endView === 'champ' && !S.endHidden) speak(many ? T(`${who} remportent la saison !`, `${who} win the season!`, `¡${who} ganan la temporada!`) : T(`${who} remporte la saison !`, `${who} wins the season!`, `¡${who} gana la temporada!`), false, { rate: 0.9, pitch: 1.15 }); }, 7800);
    } else if (endView || endLiveId === S.id) SFX.win();
    if (had) { const b = el.querySelector('[aria-pressed=true], .btn'); if (b) b.focus(); }
    endView = view;
    if (document.fonts) document.fonts.ready.then(fitEndScreen);
  }
  fitEndScreen();
}
const esMots = s => esc(s).replace(/ (€|pts?\b)/g, '\u00a0$1').split(' ').map(x => `<span class="mot">${x}</span>`).join(' ');   // jamais de coupure au trait d'union
const esName = n => esc(shortName(n));
const esMove = m => m === 'new' ? `<span class="es-mv new">${T('nouveau', 'new', 'nuevo')}</span>` : m > 0 ? `<span class="es-mv up">▲${m}</span>` : m < 0 ? `<span class="es-mv down">▼${-m}</span>` : '<span class="es-mv">=</span>';
const esBtn = (es, txt, cls = '') => `<button type="button" class="btn ${cls}" data-es="${es}">${txt}</button>`;
/* Un seul bouton évident au centre (la suite), les autres en retrait à droite, les statistiques à gauche */
const esActions = (next, others, left = '') => `<div class="es-actions"><span class="ch-stats">${left}</span>${DISPLAY ? '' : `${next}<span class="es-others">${others}</span>`}</div>`;
const ES_MAX = 12;   // au-delà, illisible sur une télé : la suite se lit sur l'ordinateur ou le téléphone
const ES_RING = 'M600 66H810A324 324 0 0 1 810 714H390A324 324 0 0 1 390 66Z';
const ES_RAIL = '<svg viewBox="0 0 1200 780" aria-hidden="true"><defs><linearGradient id="esWood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a4e31"/><stop offset=".45" stop-color="#573520"/><stop offset="1" stop-color="#361f12"/></linearGradient><radialGradient id="esFelt" cx=".5" cy=".42" r=".72"><stop offset="0" style="stop-color:var(--felt-hi)"/><stop offset=".6" style="stop-color:var(--felt)"/><stop offset="1" style="stop-color:var(--felt-2)"/></radialGradient></defs>'
  + '<rect width="1200" height="780" rx="390" fill="url(#esWood)"/><rect x="1.5" y="1.5" width="1197" height="777" rx="388" fill="none" stroke="#9a6a48" stroke-opacity=".55" stroke-width="2"/><rect x="36" y="36" width="1128" height="708" rx="354" fill="#000" fill-opacity=".6"/><rect x="40" y="40" width="1120" height="700" rx="350" fill="url(#esFelt)" stroke="#c79f5c" stroke-width="3"/><g class="es-ticks"></g><path class="es-ring" fill="none" d="' + ES_RING + '"/></svg>';
const endHead = k => [k ? T(`Manche ${k.round}`, `Round ${k.round}`, `Jornada ${k.round}`) : S.name,
  !k ? T(`${S.entrants.length} joueurs`, `${S.entrants.length} players`, `${S.entrants.length} jugadores`) : k.final ? T('Dernière manche de la saison', 'Last round of the season', 'Última jornada de la temporada') : k.name];
/* La soirée : le gagnant sur la table, 2e et 3e dessous, à droite le classement de la saison ou les autres lots */
function nightHtml(r) {
  const k = r.rank, live = k && !k.final, money = !isFreeroll(), reste = (live ? r.places : r.all).slice(3), tabs = live && reste.length > 3, tab = tabs && S.endTab !== 'rank' ? 'lots' : 'rank';
  const others = !live && reste.some(x => !x.paid) ? T('Classement', 'Standings', 'Clasificación') : money ? T('Les autres gains', 'Other payouts', 'Los otros premios') : T('Les autres lots', 'Other prizes', 'Los otros premios');
  const h2 = t => t ? `<h2>${t}</h2>` : '';
  const lotList = title => {
    const n = DISPLAY ? Math.max(0, reste.length - ES_MAX) : 0;   // l'ordinateur et le téléphone font défiler
    return `${h2(title)}<ul class="es-rank ch-ll">${reste.slice(0, reste.length - n).map(x => `<li><span class="es-rk">${x.place}</span><b>${esName(x.name)}</b><em>${esMots(x.gain)}</em></li>`).join('')}</ul>${n ? `<div class="ch-plus">${reste.some(x => !x.paid) ? T(`et ${n} autre${n > 1 ? 's joueurs' : ' joueur'}`, `and ${n} more player${n > 1 ? 's' : ''}`, `y ${n} jugador${n > 1 ? 'es' : ''} más`) : T(`et ${n} autre${n > 1 ? 's lots' : ' lot'}`, `and ${n} more`, `y ${n} más`)}</div>` : ''}`;
  };
  const standings = title => {
    const n = k.rows.length - ES_MAX;
    return `${h2(title)}<ul class="es-rank"><li class="es-hd"><span>${T('ce soir', 'tonight', 'hoy')}</span><span>${T('points', 'points', 'puntos')}</span></li>${k.rows.slice(0, ES_MAX).map(x => `<li><span class="es-rk">${x.pos}</span>${k.first ? '<span></span>' : esMove(x.move)}<b>${esName(x.name)}</b><span class="es-pts">${x.points}</span><small>${x.tonight != null ? '+' + x.tonight : ''}</small></li>`).join('')}</ul>
      ${n > 0 ? `<div class="ch-plus">${T(`et ${n} autre${n > 1 ? 's joueurs' : ' joueur'}`, `and ${n} more player${n > 1 ? 's' : ''}`, `y ${n} jugador${n > 1 ? 'es' : ''} más`)}</div>` : ''}${DISPLAY ? '' : esBtn('rank', T('Classement complet', 'Full standings', 'Clasificación completa'), 'ghost')}`;
  };
  const head = live ? `${T('Classement', 'Standings', 'Clasificación')}, ${esc(k.name)}` : '';
  const tabBtn = (v, t) => `<button type="button" data-es="tab-${v}" aria-pressed="${tab === v}">${t}</button>`;
  let right = tabs ? (DISPLAY ? '' : `<div class="ch-tabs">${tabBtn('lots', others)}${tabBtn('rank', T('Classement', 'Standings', 'Clasificación'))}</div>`) + (tab === 'lots' ? lotList(DISPLAY ? others : '') : standings(DISPLAY ? head : ''))
    : live ? standings(head) : reste.length ? lotList(others) : '';
  if (r.bounties.length) right += `<div class="ch-bt">${T('Bounties à régler aussi', 'Bounties also to pay', 'Bounties también por pagar')} : ${r.bounties.map(x => `${esName(x.name)} <b>${esc(x.gain)}</b>`).join(', ')}</div>`;
  const cls = (!right ? ' sans-rang' : money ? ' argent' : reste.length && (tabs ? tab === 'lots' : !live) ? ' lots' : '') + (live && reste.length && !tabs ? ' suite' : '') + (DISPLAY ? ' tv' : '');
  const first = r.places[0] || { name: r.winner, gain: '' }, next = r.places.slice(1, 3), pts = k && k.winner ? winnerLine(k, r.secs) : '';
  const deal = S.deal && S.deal.ended;
  const [title, sub] = endHead(k).map(esc);
  const stats = r.stats.map(x => esc(`${x.label} : ${x.value}`)).join('. ');
  const share = T('Partager', 'Share', 'Compartir'), close = esBtn('close', T('Fermer', 'Close', 'Cerrar'), 'ghost');
  const suite = k && k.final ? esBtn('champ', T('Champion de la saison', 'Season champion', 'Campeón de la temporada') + ' →', 'primary es-next') : esBtn('share', share, 'primary es-next');
  const retrait = (k && k.final ? esBtn('share', share, 'ghost') : '') + close;
  return `<div class="ch${cls}">
    <header class="ch-hd"><img src="itm.svg?v=3" alt="ITM"><h1>${title}</h1><span>${sub}</span></header>
    <div class="ch-main"><div class="ch-in"><div class="rail">${ES_RAIL}<div class="ch-felt"><div class="ch-names"><div><b>${esMots(shortName(first.name))}</b></div></div>
      <div class="ch-t">${T('remporte le tournoi', 'wins the tournament', 'gana el torneo')}${deal ? ' ' + T('après un deal', 'after a deal', 'tras un trato') : ''}</div>
      ${first.gain ? `<div class="ch-lot">${esMots(first.gain)}</div>` : ''}${pts ? `<div class="ch-pts">${esc(pts)}</div>` : ''}</div></div>
      ${next.length ? `<div class="ch-next${next.length < 2 ? ' un' : ''}">${next.map((p, i) => `<div class="r${i + 2}"><i>${p.place}</i><div><b>${esName(p.name)}</b>${p.gain ? `<em>${esMots(p.gain)}</em>` : ''}</div></div>`).join('')}</div>` : ''}
      ${live && !tabs && reste.length ? `<div class="ch-suite">${reste.map(p => `<div><i>${p.place}</i><b>${esName(p.name)}</b><em>${esMots(p.gain)}</em></div>`).join('')}</div>` : ''}</div></div>
    ${right ? `<section class="ch-rank">${right}</section>` : ''}
    ${esActions(suite, retrait, stats)}</div>`;
}
/* La saison : la table remplit l'écran. Arrivée d'environ 8 secondes réglée dans styles.css */
function seasonChampHtml(k) {
  const un = k.rows.filter(p => p.pos === 1), next = k.rows.filter(p => p.pos === 2 || p.pos === 3), w = un[0], pts = ptsTxt(w.points);
  const detail = un.length > 1 ? T(`${pts} chacun`, `${pts} each`, `${pts} cada uno`) : w.wins > 1 ? `${pts}, ${w.wins} ${T('victoires', 'wins', 'victorias')}` : pts;
  return `<div class="sc"><div class="sc-table"><svg class="sc-bois" aria-hidden="true"></svg><div class="sc-lueur"></div>
    <div class="sc-faisceaux" aria-hidden="true">${'<i></i>'.repeat(6)}</div><div class="sc-halo"></div><svg class="sc-neons" aria-hidden="true"></svg>
    <div class="sc-in"><h1>${esc(k.name)}</h1><div class="sc-un"><div class="sc-t">${un.length > 1 ? T('Champions de la saison, ex aequo', 'Season champions (tied)', 'Campeones de la temporada (empate)') : T('Champion de la saison', 'Season champion', 'Campeón de la temporada')}</div>
      <div class="sc-noms">${un.map(p => `<b>${esMots(shortName(p.name))}</b>`).join('')}</div>
      <div class="sc-gain">${w.lot ? `<em>${esMots(w.lot)}</em>` : ''}<small>${detail}</small></div></div>
      ${next.length ? `<div class="ch-next${next.length < 2 ? ' un' : ''}">${next.map((p, i) => `<div class="r${i ? 3 : 2}"><i>${p.pos}</i><div><b>${esName(p.name)}</b>${p.lot ? `<em>${esMots(p.lot)}</em>` : ''}<small>${ptsTxt(p.points)}${p.tied ? T(', ex aequo', ', tied', ', empate') : ''}</small></div></div>`).join('')}</div>` : ''}</div></div>
    ${DISPLAY ? '' : esActions(esBtn('final', T('Classement final', 'Final standings', 'Clasificación final') + ' →', 'primary es-next'),
    esBtn('share', T('Partager', 'Share', 'Compartir'), 'ghost') + esBtn('night', T('Revoir la soirée', 'Tonight’s result', 'Resultado de la noche'), 'ghost') + esBtn('close', T('Fermer', 'Close', 'Cerrar'), 'ghost'))}</div>`;
}
const ES_FINAL_MAX = 24;   // sur la TV, deux colonnes de 12 au plus ; au-delà, l'ordinateur et le téléphone font défiler une seule colonne, dans l'ordre
function seasonRankHtml(k) {
  const rows = DISPLAY ? k.rows.slice(0, ES_FINAL_MAX) : k.rows, plus = k.rows.length - rows.length, two = rows.length > 12 && rows.length <= ES_FINAL_MAX, half = Math.ceil(rows.length / 2);
  const li = p => `<li><i>${p.pos}</i>${two ? '' : k.first ? '<span></span>' : esMove(p.move)}<b>${esName(p.name)}</b><em>${p.lot ? esMots(p.lot) : ''}</em>${two ? '' : `<small>${p.tonight != null ? '+' + p.tonight : ''}</small>`}<strong>${p.points}</strong></li>`;
  const list = l => `<ul><li class="t">${two ? '' : `<small>${T('ce soir', 'tonight', 'hoy')}</small>`}<strong>${T('points', 'points', 'puntos')}</strong></li>${l.map(li).join('')}</ul>`;
  return `<div class="sc liste"><div class="sc-table"><svg class="sc-bois" aria-hidden="true"></svg><div class="sc-lueur"></div><svg class="sc-neons" aria-hidden="true"></svg>
    <div class="sc-in"><h1>${esc(k.name)}, ${T('classement final', 'final standings', 'clasificación final')}</h1>
      <div class="sc-listes${two ? ' deux' : ''}${k.rows.some(p => p.lot) ? '' : ' sanslot'}">${two ? list(rows.slice(0, half)) + list(rows.slice(half)) : list(rows)}</div>
      ${plus ? `<div class="ch-plus">${T(`et ${plus} autre${plus > 1 ? 's joueurs' : ' joueur'}`, `and ${plus} more player${plus > 1 ? 's' : ''}`, `y ${plus} jugador${plus > 1 ? 'es' : ''} más`)}</div>` : ''}</div></div>
    ${DISPLAY ? '' : esActions(esBtn('share', T('Partager', 'Share', 'Compartir'), 'primary es-next'),
    esBtn('rank', T('Voir la saison', 'View season', 'Ver temporada'), 'ghost') + esBtn('champ', T('Revoir le champion', 'Back to the champion', 'Volver al campeón'), 'ghost') + esBtn('close', T('Fermer', 'Close', 'Cerrar'), 'ghost'))}</div>`;
}
/* Sur la TV personne ne fait défiler : chaque écran de fin s'ajuste à la taille de la fenêtre */
function fitEndScreen() {
  const el = $('#endScreen'), root = el && el.firstElementChild; if (!root || !root.clientWidth) return;
  if (root.classList.contains('ch')) fitNight(root); else fitChamp(root);
}
const esPx = e => parseFloat(getComputedStyle(e).fontSize);
/* Un nom trop large rétrécit, lui seul */
const esShrink = (root, sel) => root.querySelectorAll(sel).forEach(b => { b.style.fontSize = ''; let z = esPx(b); while (b.scrollWidth > b.clientWidth + 1 && z > 9) b.style.fontSize = (z -= 1) + 'px'; });
/* Anneau éteint de la table : 120 traits, un gros sur cinq (x1, y1, x2, y2, épaisseur) */
const ringTicks = ring => { const L = ring.getTotalLength(); return Array.from({ length: 120 }, (_, i) => {
  const a = ring.getPointAtLength(i / 120 * L), b = ring.getPointAtLength((i / 120 * L + 1) % L), dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, h = i % 5 ? 7 : 12;
  return [a.x - dy / d * h, a.y + dx / d * h, a.x + dy / d * h, a.y - dx / d * h, i % 5 ? 3 : 5];
}); };
/* Nom du gagnant sur deux lignes au plus, lot sur deux lignes, liste de droite entière sans défiler */
function fitNight(root) {
  const g = root.querySelector('.es-ticks');
  if (!g.firstChild) g.innerHTML = ringTicks(root.querySelector('.es-ring')).map(([x1, y1, x2, y2, w]) => `<line class="tick" stroke-width="${w}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`).join('');
  const q = s => root.querySelector(s), box = q('.ch-names'), bs = [...box.querySelectorAll('b')], felt = q('.ch-felt'), lot = q('.ch-lot'), trop = () => felt.scrollHeight > felt.clientHeight;
  let s = 250, l = 56;
  do box.style.setProperty('--s', s); while (bs.some(b => b.scrollWidth > b.clientWidth + 1 || b.offsetHeight > esPx(b) * 2.3 || (b.offsetHeight > esPx(b) * 1.3 && s > 130)) && (s -= 4) > 30);
  if (lot) do lot.style.setProperty('--l', l); while ((trop() || lot.offsetHeight > esPx(lot) * 2.6) && (l -= 2) > 34);
  while (trop() && (s -= 4) > 60) box.style.setProperty('--s', s);
  esShrink(root, '.ch-next b, .ch-suite b, .ch-rank li b');
  const r = q('.ch-rank');
  if (r && innerWidth > 760) {
    const trop2 = () => r.offsetHeight > q('.ch-main').clientHeight; let f = 2.35;
    r.classList.remove('defile'); do r.style.setProperty('--fs', f); while (trop2() && (f -= .05) > 1.9);
    r.classList.toggle('defile', trop2());
  }
}
/* Champion : table dessinée aux dimensions de l'écran, néons sur son pourtour, nom ajusté, six projecteurs braqués dessus */
function fitChamp(root) {
  const q = s => root.querySelector(s), table = q('.sc-table'), W = table.clientWidth, H = table.clientHeight, size = `${W}x${H}`;
  const fit = size + (document.fonts ? document.fonts.status : '');
  if (root.dataset.fit === fit) return;   // redessiner relancerait l'arrivée
  const redraw = root.dataset.size !== size;
  if (redraw && root.dataset.size) root.classList.add('fixe');   // fenêtre redimensionnée : pas de nouvelle arrivée
  root.dataset.fit = fit; root.dataset.size = size;
  const large = innerWidth > 760, u = large ? H / 1080 : W / 620, R = (large ? 250 : 130) * u, B = 38 * u, d = B + 30 * u, r = R - d;
  table.style.setProperty('--r', R - B + 'px'); table.style.setProperty('--b', B + 'px'); table.style.setProperty('--e', 6 * u + 'px');
  // Néons : le long du pourtour, un gros trait sur cinq ; le bout intérieur des gros sert de départ aux projecteurs
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', `M${W / 2} ${H - d}H${d + r}A${r} ${r} 0 0 1 ${d} ${H - d - r}V${d + r}A${r} ${r} 0 0 1 ${d + r} ${d}H${W - d - r}A${r} ${r} 0 0 1 ${W - d} ${d + r}V${H - d - r}A${r} ${r} 0 0 1 ${W - d - r} ${H - d}Z`);
  const L = path.getTotalLength(), N = Math.round(L / (36 * u) / 10) * 10, gros = [], loin = p => Math.hypot(p.x - W / 2, p.y - H / 2);
  let neons = '';
  for (let i = 0; i < N; i++) {
    const g = i % 5 === 0, a = path.getPointAtLength(i / N * L), b = path.getPointAtLength((i / N * L + 1) % L), dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1, l = (g ? 15 : 9) * u;
    const ends = [1, -1].map(k => ({ x: a.x - k * dy / n * l, y: a.y + k * dx / n * l })), line = `x1="${ends[0].x}" y1="${ends[0].y}" x2="${ends[1].x}" y2="${ends[1].y}" stroke-width="${(g ? 6 : 4) * u}"`;
    if (g) gros.push(loin(ends[0]) < loin(ends[1]) ? ends[0] : ends[1]);
    neons += `<line class="eteint" ${line}/><g style="--d:${Math.min(i, N - i) / (N / 2)}"><ellipse cx="${a.x}" cy="${a.y}" rx="${(g ? 34 : 22) * u}" ry="${(g ? 44 : 28) * u}" transform="rotate(${Math.atan2(dy, dx) * 180 / Math.PI} ${a.x} ${a.y})" fill="url(#scNeon)"/><line ${line} stroke="#ffedc4"/></g>`;
  }
  if (redraw) {
    const rect = (m, rx, x) => `<rect x="${m}" y="${m}" width="${W - 2 * m}" height="${H - 2 * m}" rx="${rx}" ${x}/>`;
    q('.sc-bois').setAttribute('viewBox', `0 0 ${W} ${H}`); q('.sc-neons').setAttribute('viewBox', `0 0 ${W} ${H}`);
    q('.sc-bois').innerHTML = '<defs><linearGradient id="scWood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a4e31"/><stop offset=".45" stop-color="#573520"/><stop offset="1" stop-color="#361f12"/></linearGradient><radialGradient id="scFelt" cx=".5" cy=".42" r=".72"><stop offset="0" style="stop-color:var(--felt)"/><stop offset=".55" style="stop-color:var(--felt-2)"/><stop offset="1" style="stop-color:color-mix(in srgb, var(--felt-2) 62%, #000)"/></radialGradient></defs>'
      + rect(0, R, 'fill="url(#scWood)"') + rect(1, R, 'fill="none" stroke="#9a6a48" stroke-opacity=".55" stroke-width="2"') + rect(B - 4 * u, R - B + 4 * u, 'fill="#000" fill-opacity=".6"') + rect(B, R - B, `fill="url(#scFelt)" stroke="#c79f5c" stroke-width="${3 * u}"`);
    q('.sc-neons').innerHTML = `<defs><radialGradient id="scNeon"><stop offset="0" stop-color="#ffc869" stop-opacity=".62"/><stop offset=".35" stop-color="#f2a848" stop-opacity=".26"/><stop offset="1" stop-color="#e08a30" stop-opacity="0"/></radialGradient></defs>${neons}`;
  }
  const standings = q('.sc-listes');
  if (standings) {
    const zone = q('.sc-in'), min = standings.querySelectorAll('li:not(.t)').length > ES_FINAL_MAX ? 2.2 : 1.5;   // longue liste : elle défile plutôt que de devenir minuscule
    if (large) { let f = 2.5; do standings.style.setProperty('--fs', f); while (zone.scrollHeight > zone.clientHeight + 1 && (f -= .05) > min); }
    return esShrink(root, '.sc-listes b');
  }
  // Nom : le plus grand possible, deux lignes au plus (au-delà de trois ex aequo, on part de la taille à trois)
  const box = q('.sc-noms'), bs = [...box.children], z = q('.sc-in');
  const haut = () => [...z.children].reduce((n, e) => n + e.offsetHeight, 0) > z.clientHeight - 24 * u;
  let k = (large ? [0, 350, 250, 180] : [0, 190, 120, 90])[Math.min(3, bs.length)] * u;
  const lignes = b => b.offsetHeight / (k * 1.04);
  do box.style.fontSize = k + 'px'; while ((box.scrollWidth > box.clientWidth + 1 || bs.some(b => b.scrollWidth > b.clientWidth + 1 || lignes(b) > 2.2 || (lignes(b) > 1.3 && k > 190 * u)) || haut()) && (k -= 2) > 14);
  esShrink(root, '.ch-next b');
  // Projecteurs : ils partent du bord de la table et finissent tous sur le nom (s : la table peut être encore en train de grandir)
  const t = table.getBoundingClientRect(), m = box.getBoundingClientRect(), s = t.width / W || 1, cx = (m.left + m.width / 2 - t.left) / s, cy = (m.top + m.height / 2 - t.top) / s;
  table.style.setProperty('--cx', cx + 'px'); table.style.setProperty('--cy', cy + 'px');
  const depart = large ? [[.30, 1], [.70, 1], [0, .68], [1, .68], [.40, 1], [.60, 1]] : [[0, .66], [1, .66], [0, .52], [1, .52], [.12, 0], [.88, 0]];
  [...q('.sc-faisceaux').children].forEach((e, i) => {
    const X = Math.min(W - d, Math.max(d, depart[i][0] * W)), Y = Math.min(H - d, Math.max(d, depart[i][1] * H));
    const { x, y } = gros.reduce((best, p) => Math.hypot(p.x - X, p.y - Y) < Math.hypot(best.x - X, best.y - Y) ? p : best);
    const g = i % 2 ? 1 : -1, cote = i === 2 || i === 3, vise = cx + g * [.10, .10, .05, .05, .02, .02][i] * W, a = Math.atan2(cy - y, vise - x) * 180 / Math.PI, long = Math.hypot(cx - x, cy - y);
    e.style.cssText = `left:${x}px;top:${y}px;width:${long * 1.6}px;height:${long * .54}px;--a:${a}deg;--a1:${a + g * (cote ? -22 : 34)}deg;--a2:${a - g * (cote ? -12 : 26)}deg`;
  });
}
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', fitEndScreen);
function setEndHidden(v) { S.endHidden = v; save(); renderEndScreen(); renderH4h(); }
const shortName = n => n.length > 24 ? n.slice(0, 23) + '…' : n;   // pseudo entier : on rétrécit ou on passe à la ligne, « … » en dernier recours
const ptsTxt = n => `${n} ${Math.abs(n) < 2 ? 'pt' : 'pts'}`;
/* Copie d'itm.svg dans le code : un logo chargé depuis un fichier (appli ouverte en file://) interdirait d'exporter l'image de partage.
   Si le logo change, changer aussi cette copie. */
const SHARE_LOGO_SVG = '<svg width="260" height="100" xmlns="http://www.w3.org/2000/svg" viewBox="-3.5 -1.7 260 100"><path fill="#cda862" d="M18 6L82 6L90 14L90 22.4L56 22.4L56 24L54.4 24L54.4 89L56 89L56 90.6L44 90.6L44 89L45.6 89L45.6 24L44 24L44 22.4L10 22.4L10 14ZM10 25.6L23.4 25.6L23.4 72.06L10 60ZM90 25.6L76.6 25.6L76.6 72.06L90 60ZM27.47 25.6L40.8 25.6L40.8 27.2L42.4 27.2L42.4 45.25ZM72.53 25.6L59.2 25.6L59.2 27.2L57.6 27.2L57.6 45.25ZM26.6 29.75L42.4 50.54L42.4 85.8L40.8 85.8L40.8 87.72L26.6 74.94ZM73.4 29.75L57.6 50.54L57.6 85.8L59.2 85.8L59.2 87.72L73.4 74.94ZM122 27L131.5 27L131.5 69L122 69ZM146 27L180 27L180 36.5L167.75 36.5L167.75 69L158.25 69L158.25 36.5L146 36.5ZM195 69L195 27L205 27L219 49L233 27L243 27L243 69L233.5 69L233.5 44L222.5 61L215.5 61L204.5 44L204.5 69Z"/></svg>';
let shareLogo = null;
function loadShareLogo() {
  if (!shareLogo) { shareLogo = new Image(); shareLogo.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(SHARE_LOGO_SVG); }
  return shareLogo;
}
/* Lignes sous les stats de l'image : places 4+ (en saison, le classement prend leur cadre) et bounties à régler aussi */
function shareExtraLines(r) {
  const lines = [], add = (head, items) => { for (let i = 0; i < items.length; i += 3) lines.push((i ? '' : head) + items.slice(i, i + 3).join('  ·  ')); };
  if (r.rank && !r.rank.final) add('', r.places.slice(3).filter(p => p.gain).map(p => `${ordinal(p.place)} ${shortName(p.name)} ${p.gain}`));
  add(`${T('Bounties à régler aussi', 'Bounties also to pay', 'Bounties también por pagar')} : `, r.bounties.map(b => `${shortName(b.name)} ${b.gain}`));
  return lines;
}
/* Images de partage : chacune décrit son contenu, drawShareImage le dessine sur la table de l'écran de fin.
   felt : [texte, taille, couleur, graisse, interligne], les couleurs étant des variables du thème */
function nightImage(r) {
  const k = r.rank && !r.rank.final ? r.rank : null, [title, sub] = endHead(r.rank);
  const won = T('remporte le tournoi', 'wins the tournament', 'gana el torneo') + (S.deal && S.deal.ended ? ' ' + T('après un deal', 'after a deal', 'tras un trato') : '');
  const gain = r.places[0] ? r.places[0].gain : '', line = r.rank && r.rank.winner ? winnerLine(r.rank, r.secs) : '';
  return {
    title, sub, next: r.places.slice(1, 3),
    felt: [[shortName(r.winner), 150, '--text', 800, 1], [won, 42, '--text', 700, 1.8], gain && [gain, 52, '--good', 700, 1.5], line && [line, 32, '--text-2', 600, 1.7]].filter(Boolean),
    lines: [...shareExtraLines(r).map(t => [t, '--good', 700]), ...r.stats.map(s => [`${s.label} : ${s.value}`, '--muted', 600])],
    head: k ? `${T('Classement', 'Standings', 'Clasificación')}, ${k.name}` : isFreeroll() ? T('Les autres lots', 'Other prizes', 'Los otros premios') : T('Les autres gains', 'Other payouts', 'Los otros premios'),
    cols: k ? [T('ce soir', 'tonight', 'hoy'), T('Points', 'Points', 'Puntos')] : null,
    rows: k ? k.rows.slice(0, 10).map(p => ({ pos: p.pos, name: p.name, move: k.first ? undefined : p.move, mid: p.tonight != null ? '+' + p.tonight : '', end: String(p.points) }))
      : r.places.slice(3, 13).map(p => ({ pos: p.place, name: p.name, gain: p.gain })),
  };
}
function seasonImage(k) {
  const first = k.rows.filter(p => p.pos === 1), w = first[0], pts = ptsTxt(w.points), plus = k.rows.length - ES_FINAL_MAX;
  const detail = first.length > 1 ? T(`${pts} chacun`, `${pts} each`, `${pts} cada uno`) : w.wins > 1 ? `${pts}, ${w.wins} ${T('victoires', 'wins', 'victorias')}` : pts;
  return {
    title: k.name, sub: T('Saison terminée', 'Season over', 'Temporada terminada'),
    next: k.rows.filter(p => p.pos === 2 || p.pos === 3).slice(0, 2).map(p => ({ place: p.pos, name: p.name, gain: p.lot || ptsTxt(p.points) })),
    felt: [[first.length > 1 ? T('Champions de la saison, ex aequo', 'Season champions (tied)', 'Campeones de la temporada (empate)') : T('Champion de la saison', 'Season champion', 'Campeón de la temporada'), 42, '--text', 700, 1.2],
      ...first.map(p => [shortName(p.name), first.length > 1 ? 90 : 150, '#ffdf9c', 800, 1.15]), w.lot && [w.lot, 52, '--text', 700, 1.5], [detail, 32, '--text-2', 600, 1.7]].filter(Boolean),
    lines: plus > 0 ? [[T(`Les ${ES_FINAL_MAX} premiers sur ${k.rows.length} joueurs`, `Top ${ES_FINAL_MAX} of ${k.rows.length} players`, `Los ${ES_FINAL_MAX} primeros de ${k.rows.length}`), '--muted', 600]] : [],
    head: T('Classement final', 'Final standings', 'Clasificación final'), cols: ['', T('Points', 'Points', 'Puntos')],
    rows: k.rows.slice(0, ES_FINAL_MAX).map(p => ({ pos: p.pos, name: p.name, lot: p.lot, end: String(p.points) })),
  };
}
function drawShareImage(m, withLogo = true) {
  const { next, rows } = m;
  const W = 1080, TW = 940, TH = TW * 780 / 1200, TX = (W - TW) / 2, TY = 250, u = TW / 1200;
  const nextY = TY + TH + 50, statY = nextY + (next.length ? 150 : 20), listY = statY + m.lines.length * 40 + 40;
  const H = rows.length ? listY + 96 + rows.length * 46 : listY - 25;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), css = getComputedStyle(document.documentElement), v = n => css.getPropertyValue(n).trim(), color = n => n[0] === '#' ? n : v(n);
  const white = v('--text'), soft = v('--text-2'), muted = v('--muted'), good = v('--good'), gold = v('--accent-2'), num = v('--num'), ui = v('--ui');
  const font = (size, weight, f = ui) => { x.font = `${weight} ${size}px ${f}`; };
  // Texte réduit jusqu'à tenir dans la largeur donnée
  const text = (t, px, y, size, fill, { f = ui, max = 960, weight = 700, align = 'center' } = {}) => {
    do font(size, weight, f); while (x.measureText(t).width > max && --size > 12);
    x.fillStyle = fill; x.textAlign = align; x.fillText(t, px, y);
  };
  const radial = (cx, cy, r0, r1, stops) => { const g = x.createRadialGradient(cx, cy, r0, cx, cy, r1); stops.forEach(([at, stop]) => g.addColorStop(at, stop)); return g; };
  x.fillStyle = v('--bg'); x.fillRect(0, 0, W, H);
  x.globalAlpha = .6; x.fillStyle = radial(W / 2, TY + TH / 2, 80, 900, [[0, v('--felt-2')], [1, v('--bg')]]); x.fillRect(0, 0, W, H); x.globalAlpha = 1;
  const logo = loadShareLogo();
  if (withLogo && logo.complete && logo.naturalWidth) x.drawImage(logo, W / 2 - 100, 34, 200, 77);
  else text('ITM', W / 2, 105, 70, gold);
  text(m.title, W / 2, 178, 46, white);
  text(m.sub, W / 2, 222, 28, muted, { weight: 600 });
  // La table : bois, feutre, anneau éteint (chaque forme est un stade en retrait de d)
  const stadium = (d, fill) => { const rad = (390 - d) * u, cy = TY + TH / 2; x.beginPath(); x.arc(TX + TW - d * u - rad, cy, rad, -Math.PI / 2, Math.PI / 2); x.arc(TX + d * u + rad, cy, rad, Math.PI / 2, Math.PI * 1.5); x.closePath(); x.fillStyle = fill; x.fill(); };
  const wood = x.createLinearGradient(0, TY, 0, TY + TH); wood.addColorStop(0, '#7a4e31'); wood.addColorStop(.45, '#573520'); wood.addColorStop(1, '#361f12');
  stadium(0, wood); stadium(36, 'rgba(0,0,0,.6)');
  stadium(40, radial(W / 2, TY + TH * .42, 0, TW * .66, [[0, v('--felt-hi')], [.6, v('--felt')], [1, v('--felt-2')]]));
  x.strokeStyle = '#c79f5c'; x.lineWidth = 3 * u; x.stroke();
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'path'); ring.setAttribute('d', ES_RING);
  x.strokeStyle = document.documentElement.dataset.theme === 'emerald' ? '#2f8a5f' : '#7d3040'; x.lineCap = 'round';
  ringTicks(ring).forEach(([x1, y1, x2, y2, w]) => { x.lineWidth = w * u; x.beginPath(); x.moveTo(TX + x1 * u, TY + y1 * u); x.lineTo(TX + x2 * u, TY + y2 * u); x.stroke(); });
  // Sur le feutre, centré
  let y = TY + TH / 2 - m.felt.reduce((s, b) => s + b[1] * b[4], 0) / 2;
  m.felt.forEach(([t, size, fill, weight, lh]) => { y += size * lh; text(t, W / 2, y - size * (lh - 1) / 2 - size * .18, size, color(fill), { weight, max: 760 }); });
  // 2e et 3e calés sur les deux bords de la table ; seul, il est centré
  next.forEach((p, i) => {
    const name = shortName(p.name), wide = (t, size, weight) => { font(size, weight); return Math.min(350, x.measureText(t).width); };
    const w = 86 + Math.max(wide(name, 46, 800), p.gain ? wide(p.gain, 30, 600) : 0);
    const left = next.length < 2 ? (W - w) / 2 : i ? TX + TW - w : TX;
    text(String(p.place), left, nextY + 62, 96, soft, { f: num, align: 'left' });
    text(name, left + 86, nextY + (p.gain ? 30 : 52), 46, white, { weight: 800, align: 'left', max: 350 });
    if (p.gain) text(p.gain, left + 86, nextY + 74, 30, good, { weight: 600, align: 'left', max: 350 });
  });
  y = statY;
  m.lines.forEach(([t, fill, weight]) => { text(t, W / 2, y, 28, color(fill), { weight }); y += 40; });
  if (!rows.length) return c;
  const rule = ly => { x.fillStyle = 'rgba(255,255,255,.1)'; x.fillRect(TX, ly, TW, 2); };
  text(m.head, TX, listY, 34, white, { align: 'left', max: m.cols ? 640 : TW });
  if (m.cols) m.cols.forEach((t, i) => text(t, TX + TW - (i ? 6 : 180), listY, 22, muted, { align: 'right', weight: 600 }));
  rule(listY + 18);
  rows.forEach((p, i) => {
    const ry = listY + 56 + i * 46, arrow = p.move !== undefined, lots = p.lot !== undefined;
    text(String(p.pos), TX + 6, ry, 28, gold, { f: num, align: 'left', max: 60 });
    if (arrow) text(p.move === 'new' ? T('nouveau', 'new', 'nuevo') : p.move > 0 ? '▲' + p.move : p.move < 0 ? '▼' + -p.move : '=', TX + 74, ry, 22,
      p.move === 'new' ? gold : p.move > 0 ? '#7fdc8f' : p.move < 0 ? '#ff6b6b' : muted, { weight: 800, align: 'left', max: 70 });
    text(shortName(p.name), TX + (arrow ? 150 : 80), ry, 29, white, { align: 'left', max: lots ? 360 : p.end ? 500 : 420 });   // sans flèches, le nom se rapproche de la place
    if (p.lot) text(p.lot, TX + 460, ry, 25, good, { weight: 600, align: 'left', max: 360 });
    if (p.mid) text(p.mid, TX + TW - 180, ry, 24, muted, { weight: 600, align: 'right' });
    if (p.end) text(p.end, TX + TW - 6, ry, 29, white, { f: num, align: 'right' });
    if (p.gain) text(p.gain, TX + TW - 6, ry, 29, good, { align: 'right', max: 380 });
    rule(ry + 14);
  });
  return c;
}
function shareResult() {
  const r = endResult(), k = r.rank, season = k && k.final && S.endChamp;   // sur le champion ou le classement final : on partage la saison
  const title = season ? k.name : S.name;
  const lines = season ? [`${k.name}, ${T('classement final', 'final standings', 'clasificación final')}`, '', ...k.rows.map(p => `${p.pos}. ${p.name} · ${ptsTxt(p.points)}${p.lot ? ' · ' + p.lot : ''}`)]
    : [S.name, '', ...r.places.map(x => `${ordinal(x.place)} ${x.name}${x.gain ? ' · ' + x.gain : ''}`)];
  if (!season) {
    if (r.bounties.length) lines.push('', `${T('Bounties à régler aussi', 'Bounties also to pay', 'Bounties también por pagar')} : ${r.bounties.map(b => `${b.name} ${b.gain}`).join(', ')}`);
    if (r.stats.length) lines.push('', ...r.stats.map(x => `${x.label} : ${x.value}`));
    if (k && !k.final) {
      const all = k.rows, max = all.length <= 12 ? all.length : 10;
      lines.push('', `${T('Classement', 'Standings', 'Clasificación')} · ${k.name}`,
        ...all.slice(0, max).map(x => `${x.pos}. ${x.name}${exAequo(x)} · ${ptsTxt(x.points)}${x.tonight != null ? ` (+${x.tonight})` : ''}`),
        ...(all.length > max ? [T(`… et ${all.length - max} autres joueurs`, `… and ${all.length - max} more players`, `… y ${all.length - max} jugadores más`)] : []));
    }
  }
  const text = lines.join('\n'), filename = safeName(title) + '.png', image = season ? seasonImage(k) : nightImage(r);
  let file = null;
  try {   // toDataURL (immédiat) et non toBlob : le menu de partage exige de suivre le clic sans délai
    let url;
    try { url = drawShareImage(image).toDataURL('image/png'); }
    catch (e) { url = drawShareImage(image, false).toDataURL('image/png'); }   // navigateur qui refuse d'exporter un logo vectoriel : on l'écrit en lettres
    const bytes = Uint8Array.from(atob(url.split(',')[1]), ch => ch.charCodeAt(0));
    file = new File([bytes], filename, { type: 'image/png' });
  } catch (e) { console.error(e); }
  const copyAsText = () => copyText(text).then(ok => toast(!file ? (ok ? T('Résultat copié : collez-le dans WhatsApp', 'Result copied: paste it into WhatsApp', 'Resultado copiado: pégalo en WhatsApp') : T('Copie impossible sur cet appareil', 'Copy not possible on this device', 'No se puede copiar en este dispositivo'))
    : ok ? T('Image dans Téléchargements, texte copié', 'Image in Downloads, text copied', 'Imagen en Descargas, texto copiado') : T('Image dans Téléchargements', 'Image in Downloads', 'Imagen en Descargas')));
  const fallback = () => {
    if (!file) return copyAsText();
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    if (!navigator.clipboard || !navigator.clipboard.write || !window.ClipboardItem) return copyAsText();
    // L'image dans le presse-papiers : un Ctrl+V dans WhatsApp Web l'envoie
    navigator.clipboard.write([new ClipboardItem({ 'image/png': file })])
      .then(() => toast(T('Image copiée : Ctrl+V dans WhatsApp (elle est aussi dans Téléchargements)', 'Image copied: Ctrl+V in WhatsApp (also in Downloads)', 'Imagen copiada: Ctrl+V en WhatsApp (también en Descargas)')), copyAsText);
  };
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {   // téléphone : WhatsApp, SMS…
    const data = file && navigator.canShare && navigator.canShare({ files: [file] }) ? { files: [file], text } : null;
    if (data) return navigator.share(data).catch(e => { if (e.name !== 'AbortError') fallback(); });
  }
  fallback();
}

/* Messages de la bulle à l'organisateur, à la place du titre de l'horloge (les joueurs lisent la table et le bas de la TV) */
function renderH4h() {
  const el = $('#h4h'), h = S.h4h, fin = isFinished();
  $('#btnH4h').classList.toggle('on', !!(h && h.on && !fin));
  const btn = (act, txt, cls = '') => `<button type="button" class="btn ${cls}" data-h4="${act}">${txt}</button>`;
  let html = '';
  if (fin) {   // tournoi terminé (vainqueur ou deal) : plus de bulle, plus de « Reprendre l'horloge »
    if (S.endHidden) html = `<span>${T('Tournoi terminé', 'Tournament over', 'Torneo terminado')}</span>${btn('result', T('Voir le résultat', 'Show the result', 'Ver el resultado'))}`;
  } else if (h && h.on && h.burst) {
    html = `<span>${T('La bulle a éclaté. Un autre joueur a sauté sur cette main ? Éliminez-le d’abord', 'The bubble has burst. Another player out on this hand? Eliminate them first', 'Se rompió la burbuja. ¿Otro jugador cayó en esta mano? Elimínelo primero')}</span>${btn('itm', T('Reprendre l’horloge', 'Restart the clock', 'Reanudar el reloj'))}`;
  } else if (h && h.on) {
    const tables = Object.keys(tableGroups()).map(Number).sort((a, b) => a - b), many = tables.length > 1, n = h.hands + 1;
    html = `<span>${many ? T(`Tour ${n} : cochez les tables finies`, `Round ${n}: tick the tables that are done`, `Ronda ${n}: marque las mesas terminadas`) : T(`Main par main, tour ${n}`, `Hand for hand, round ${n}`, `Mano por mano, ronda ${n}`)}</span>`
      + (many ? tables.map(t => `<button type="button" class="btn ${h.done[t] ? 'done' : ''}" aria-pressed="${!!h.done[t]}" data-h4t="${t}">${T('Table', 'Table', 'Mesa')} ${t}${h.done[t] ? ' ✓' : ''}</button>`).join('')
        : btn('next', T(`Main terminée, −${h.min} min`, `Hand over, −${h.min} min`, `Mano terminada, −${h.min} min`)))
      + btn('stop', T('Arrêter', 'Stop', 'Detener'), 'ghost');
  } else if (isBubble() && Object.keys(tableGroups()).length > 1) {   // à une seule table, le main par main ne sert à rien
    html = `<span>${T('C’est la bulle', 'On the bubble', 'Es la burbuja')}</span>${btn('start', T('Passer en main par main', 'Go hand for hand', 'Pasar a mano por mano'))}`;
  }
  el.innerHTML = html; el.hidden = !html;
}

/* =========================================================
   Rendu : onglet Payouts
   ========================================================= */
function renderPayoutStats() {
  const st = stats();
  if (isFreeroll()) {
    $('#payoutStats').innerHTML = `
      <div class="stat main"><div class="k">${T('Freeroll', 'Freeroll', 'Freeroll')}</div><div class="v">${T('Lots', 'Prizes', 'Premios')}</div></div>
      <div class="stat"><div class="k">${T('Joueurs', 'Players', 'Jugadores')}</div><div class="v">${st.entries}</div></div>
      ${st.reentries ? `<div class="stat"><div class="k">Re-entries</div><div class="v">${st.reentries}</div></div>` : ''}
      ${S.settings.rebuysOn ? `<div class="stat"><div class="k">${T('Recaves', 'Rebuys', 'Recompras')}</div><div class="v">${st.rebuys}</div></div>` : ''}
      ${S.settings.addonsOn ? `<div class="stat"><div class="k">Addons</div><div class="v">${st.addons}</div></div>` : ''}`;
    renderPlacesHint(st.paid);
    return;
  }
  $('#payoutStats').innerHTML = `
    <div class="stat main"><div class="k">Prizepool${st.forced ? ' (forcé)' : ''}</div><div class="v">${fmtMoney(Math.round(st.pool * 100))}</div></div>
    <div class="stat"><div class="k">Joueurs</div><div class="v">${st.entries}</div></div>
    ${st.reentries ? `<div class="stat"><div class="k">Re-entries</div><div class="v">${st.reentries}</div></div>` : ''}
    ${S.settings.rebuysOn ? `<div class="stat"><div class="k">Recaves</div><div class="v">${st.rebuys}</div></div>` : ''}
    ${S.settings.addonsOn ? `<div class="stat"><div class="k">Addons</div><div class="v">${st.addons}</div></div>` : ''}
    <div class="stat"><div class="k">Frais</div><div class="v">${fmtMoney(Math.round(st.fees * 100))}</div></div>
    ${bountyOn() ? `<div class="stat"><div class="k">Bounties</div><div class="v">${fmtMoney(Math.round(st.bounties * 100))}</div></div>` : ''}`;
  if (bountyOn()) renderBountyTable();
  renderPlacesHint(st.paid);
}
/* Places payées conseillées : environ 15 % des inscrits */
const suggestedPlaces = n => n <= 3 ? 1 : n <= 7 ? 2 : n <= 15 ? 3 : Math.min(30, Math.max(3, Math.round(n * 0.15)));
function renderPlacesHint(n) {
  const el = $('#placesHint'); if (!el) return;
  if (n < 2) { el.innerHTML = ''; return; }
  const sug = suggestedPlaces(n), who = n > S.entrants.length ? 'entrées' : 'inscrits';   // re-entries comprises
  el.innerHTML = sug === S.payout.places
    ? `✓ ${sug} place${sug > 1 ? 's' : ''} payée${sug > 1 ? 's' : ''} : c'est l'usage pour ${n} ${who}.`
    : `Conseillé pour ${n} ${who} : <b>${sug} place${sug > 1 ? 's' : ''}</b>. <button class="btn small-btn" id="btnPlacesSug" data-n="${sug}">Appliquer</button>`;
}
function setPlaces(n) {
  n = Math.max(1, Math.min(50, Math.round(n)));
  $('#placesInput').value = n;
  if (n === S.payout.places) return;
  checkpoint('Nombre de places payées');
  S.payout.places = n; S.payout.percents = presetPercents(n);
  if (!Array.isArray(S.payout.lots)) S.payout.lots = [];
  save(); renderPayoutTable(); renderBoard();
}
/* Onglet Lots : à quelle saison compte ce tournoi, ses lots de fin de saison, et « lots habituels » de chaque manche */
function renderLotSeason() {
  const el = $('#lotSeason'); if (!el || !S) return;
  const x = readSeasons().find(y => y.id === S.seasonId);
  if (!x) {
    el.innerHTML = `<div class="ls-head">${T('Ce tournoi ne compte pour <b>aucune saison</b>.', 'This tournament counts for <b>no season</b>.', 'Este torneo no cuenta para <b>ninguna temporada</b>.')}</div>
      <button type="button" class="btn small-btn" data-ls="struct">${T('Choisir sa saison (Structure)', 'Choose its season (Structure)', 'Elegir su temporada (Estructura)')}</button>`;
    return;
  }
  const pz = seasonPrizes(x), cur = Array.from({ length: S.payout.places }, (_, i) => lotOf(S, i + 1));
  const nl = x.nightLots, same = nl && nl.places === S.payout.places && Array.from({ length: nl.places }, (_, i) => String(nl.lots[i] || '').trim()).join('|') === cur.join('|');
  const endLots = pz.places ? Array.from({ length: pz.places }, (_, i) => `<li><b>${i + 1}${i ? 'e' : 'er'}</b> ${esc((pz.lots[i] || '').trim() || T('lot à définir', 'prize to set', 'premio por definir'))}</li>`).join('') : '';
  el.innerHTML = `<div class="ls-head">${T('Saison', 'Season', 'Temporada')} : <b>${esc(x.name)}</b>${x.closed ? T(' (terminée)', ' (ended)', ' (terminada)') : ''}</div>
    <div class="ls-sub">${T('Lots de fin de saison', 'End-of-season prizes', 'Premios de fin de temporada')}</div>
    ${endLots ? `<ol class="ls-list">${endLots}</ol>` : `<p class="help">${T('Aucun pour l’instant.', 'None yet.', 'Ninguno por ahora.')}</p>`}
    <button type="button" class="btn small-btn" data-ls="season">${T('Régler dans Saisons', 'Set in Seasons', 'Ajustar en Temporadas')}</button>
    <div class="ls-sub">${T('Lots de chaque manche', 'Prizes for each round', 'Premios de cada jornada')}</div>
    ${same ? `<p class="help ls-ok">✓ ${T('Ce sont les lots habituels de la saison : chaque nouveau tournoi les reprend.', 'These are the season’s usual prizes: each new tournament uses them.', 'Son los premios habituales de la temporada: cada torneo nuevo los usa.')}</p>`
      : `<p class="help">${nl ? T('Ce tournoi a des lots différents des lots habituels de la saison.', 'This tournament has different prizes from the season’s usual ones.', 'Este torneo tiene premios distintos de los habituales.') : T('Le bar donne les mêmes lots à chaque manche ? Enregistrez-les : chaque nouveau tournoi de la saison les reprendra.', 'Same prizes every round? Save them: each new tournament of the season will use them.', '¿Los mismos premios cada jornada? Guárdalos: cada torneo nuevo de la temporada los usará.')}</p>
        <button type="button" class="btn small-btn" data-ls="save" ${x.closed ? 'disabled' : ''}>${T('Utiliser ces lots à chaque manche', 'Use these prizes every round', 'Usar estos premios cada jornada')}</button>`}`;
}
function renderPayoutTable() {
  const fr = isFreeroll();
  renderLotSeason();
  $('#placesLbl').textContent = fr ? T('Places récompensées', 'Prize places', 'Puestos premiados') : 'Places payées';
  // Freeroll : on garde ce titre (seule exception) pour ne pas confondre avec les lots de fin de saison
  $('#payTitle').innerHTML = `${T('Lots de la manche', 'Prizes for this round', 'Premios de la jornada')}<small>${T('Ce que gagnent les joueurs de ce tournoi', 'What the players of this tournament win', 'Lo que ganan los jugadores de este torneo')}</small>`;
  $('#payoutTable thead').innerHTML = fr ? `<tr><th>${T('Place', 'Place', 'Puesto')}</th><th>${T('Lot de la manche', 'Prize for this round', 'Premio de la jornada')}</th></tr>`
    : '<tr><th>Place</th><th>Pourcentage</th><th class="right">Gain exact</th><th class="right col-round">Gain arrondi</th></tr>';
  if (fr) {
    $('#payoutBody').innerHTML = Array.from({ length: S.payout.places }, (_, i) => `
      <tr><td class="num">${i + 1}${i ? 'e' : 'er'}</td>
        <td><input type="text" class="lot-input" maxlength="80" data-lot="${i}" value="${esc(lotOf(S, i + 1))}" placeholder="${esc(T('ex. casque audio, repas pour deux, une conso…', 'e.g. headphones, dinner for two, a drink…', 'p. ej. auriculares, cena para dos, una consumición…'))}"></td></tr>`).join('');
    $('#payoutFoot').innerHTML = ''; $('#payoutWarn').innerHTML = '';
    renderPayoutStats();
    return;
  }
  $('#payoutBody').innerHTML = S.payout.percents.map((p, i) => `
    <tr><td class="num">${i + 1}${i ? 'e' : 'er'}</td>
      <td><span class="pct-cell"><input type="number" min="0" max="100" step="0.5" data-pct="${i}" value="${p}"> %</span></td>
      <td class="money" data-exact="${i}"></td>
      <td class="money rounded col-round" data-round="${i}"></td></tr>`).join('');
  updatePayoutAmounts();
}
function updatePayoutAmounts() {
  if (isFreeroll()) { renderPayoutStats(); return; }
  const c = payoutCalc();
  renderPayoutStats();
  c.raw.forEach((x, i) => { const el = $(`[data-exact="${i}"]`); if (el) el.textContent = fmtMoney(Math.round(x)); });
  const showRound = !!c.rounded;
  $('#payoutTable').classList.toggle('no-round', !showRound);
  if (showRound) c.rounded.forEach((x, i) => {
    const el = $(`[data-round="${i}"]`);
    if (el) { const d = x - Math.round(c.raw[i]); el.innerHTML = `${fmtMoney(x)}<span class="delta">${d === 0 ? '' : (d > 0 ? '+' : '−') + fmtMoney(Math.abs(d))}</span>`; }
  });
  const okPct = c.sumPct === 100;
  $('#payoutFoot').innerHTML = `<tr><td>Total</td><td class="${okPct ? 'ok' : 'ko'}">${c.sumPct.toLocaleString('fr-FR')} %</td>
    <td class="money">${fmtMoney(Math.round(sum(c.raw)))}</td>
    <td class="money rounded col-round">${showRound ? fmtMoney(sum(c.rounded)) : ''}</td></tr>`;

  const warn = [];
  if (!okPct) warn.push(`<div class="notice warn">Le total des pourcentages fait ${c.sumPct.toLocaleString('fr-FR')} % au lieu de 100 % ${c.sumPct < 100 ? `(il manque ${(100 - c.sumPct).toLocaleString('fr-FR')} %)` : `(${(c.sumPct - 100).toLocaleString('fr-FR')} % de trop)`}.${S.payout.rounded ? ' L\'arrondi est désactivé tant que le total n\'est pas à 100 %.' : ''}</div>`);
  if (c.P === 0) warn.push(`<div class="notice">Prizepool à 0 € : inscrivez des joueurs ou remplissez « Prizepool forcé » pour simuler.</div>`);
  if (showRound && c.remainder !== 0) warn.push(`<div class="notice">Le prizepool n'est pas un multiple de ${S.payout.roundStep} € : le reste (${c.remainder > 0 ? '+' : '−'}${fmtMoney(Math.abs(c.remainder))}) est attribué au 1er pour respecter exactement le prizepool.</div>`);
  $('#payoutWarn').innerHTML = warn.join('');
  const b = $('#btnRound');
  b.textContent = S.payout.rounded ? 'Annuler l\'arrondi' : 'Arrondir';
  b.classList.toggle('primary', !S.payout.rounded);
  b.classList.toggle('on', S.payout.rounded);
}

/* =========================================================
   Mes tournois (plusieurs tournois enregistrés)
   ========================================================= */
function fmtAgo(ts) {
  const d = (Date.now() - ts) / 60000;
  if (d < 1) return 'à l\'instant';
  if (d < 60) return `il y a ${Math.floor(d)} min`;
  if (d < 24 * 60) return `il y a ${Math.floor(d / 60)} h`;
  return new Date(ts).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/* Rend actif un tournoi (sans sauvegarder l'ancien) */
function activate(s, keepHistory = false, asGhost = false) {
  if (!keepHistory && S && S.id !== s.id) { undoStack.length = 0; redoStack.length = 0; updateUndoUI(); }
  S = s; ghost = asGhost;
  lastTick = Date.now();
  if (S.clock.running) { silent = true; advanceBy(Date.now() - (S.clock.savedAt || Date.now())); silent = DISPLAY; }
  if (S.payout.percents.length !== S.payout.places) S.payout.percents = presetPercents(S.payout.places);
  renderedIndex = -1;
  save();
  populateBinds();
  refreshData(); renderStructure(); renderPayoutTable(); renderClock();
  scheduleClockSounds(); updateWakeLock();
}
function openTournament(s, stayInLobby = false) {
  // Sauvegarde le tournoi courant (sauf s'il vient d'être supprimé)
  if (S && S.id !== s.id && readIndex().some(m => m.id === S.id)) save();
  activate(s);
  showTab(stayInLobby ? 'lobby' : 'tournoi');
}
/* Nouveau tournoi : reprend le format, la structure et les gains d'un tournoi ou d'un modèle, sans joueurs ni horloge */
/* Un tournoi neuf part en freezeout : recaves, addon et bounty désactivés (on les active si besoin) */
function plainFormat(s) { s.settings.rebuysOn = false; s.settings.addonsOn = false; s.payout.bountyMode = 'none'; return s; }
function freshState() { return plainFormat(defaultState()); }   // déclarée en fonction : utilisée dès le chargement
/* keepFormat : garder recaves / addon / bounty tels quels (création depuis un modèle, duplication) */
/* Nom automatique d'un tournoi : son format (comme les modèles ITM, « Type + tapis ») et le jour en clair.
   Il suit les changements de format tant que l'organisateur ne l'a pas renommé (s.autoName). */
const dayLabel = (d = new Date()) => d.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'short' });
function formatName(s) {
  const st = s.settings, lv = s.structure.filter(x => x.type === 'level'), min = lv.length ? lv[0].min : 20;
  const type = isFreeroll(s) ? 'Freeroll' : bountyOn(s) ? (s.payout.bountyMode === 'pko' ? 'PKO' : 'Bounty KO')
    : st.rebuysOn ? 'Rebuy' : st.reentryOn ? 'Re-entry'
    : min <= 10 ? 'Turbo' : st.startStack >= 15000 || min >= 30 ? 'Deepstack' : 'Freezeout';
  const k = (st.startStack || 0) / 1000;
  return `${type} ${Number.isInteger(k) ? k : String(Math.round(k * 10) / 10).replace('.', ',')}K`;
}
const autoName = s => `${formatName(s)} · ${dayLabel(new Date(s.createdAt || Date.now()))}`;
function newTournament(from, name, extra = {}, keepFormat = false, after = () => { }) {
  const n = defaultState();
  if (from) {
    const d = defaultState();
    n.settings = { ...d.settings, ...clone(from.settings), gen: { ...d.settings.gen, ...clone((from.settings || {}).gen || {}) } };
    if (!from.settings || from.settings.anteFrom == null) n.settings.anteFrom = 1;   // ancien modèle : antes dès le niveau 1
    if (!from.settings || from.settings.lateReg == null) n.settings.lateReg = true;   // ancien modèle : inscription tardive permise
    n.structure = clone(from.structure).map(it => ({ ...it, id: uid() }));
    n.settings.structDone = true;   // structure reprise d'un tournoi ou d'un modèle : l'assistant reste replié
    n.table = { ...d.table, ...clone(from.table), maxPlayers: 0 };   // la limite de joueurs ne vaut que pour la soirée où on la règle : jamais recopiée
    n.payout = { ...d.payout, ...clone(from.payout), override: '' };
    n.sound = from.sound !== false;
    n.templateId = from.templateId || '';
    n.clock.remaining = itemMs(n.structure[0]);
  }
  n.groupId = extra.groupId != null ? extra.groupId : currentGroupId;
  seasonTick();
  n.seasonId = defaultSeasonId(n.groupId, from);
  Object.assign(n, extra);
  if (!keepFormat) plainFormat(n);
  if (freeClub()) { n.payout.freeroll = true; n.payout.bountyMode = 'none'; }
  const ss = n.seasonId && readSeasons().find(x => x.id === n.seasonId);
  if (ss && ss.nightLots && isFreeroll(n)) { n.payout.places = ss.nightLots.places; n.payout.lots = [...ss.nightLots.lots]; }   // lots habituels de la saison
  if (name) n.name = name; else { n.autoName = true; n.name = autoName(n); }
  const open = () => { openTournament(n); showTab('joueurs'); after(); };   // un tournoi neuf commence par les inscriptions
  const no = ss ? extraRound(ss) : 0;
  if (!no) return open();
  // Saison rouverte ou dernière manche en cours : sans question, on jouait « 4 / 2 » et chaque manche en trop passait pour la dernière
  const planned = seasonPrizes(ss).planned, nth = ordinal(no);
  qqDialog({ msg: T(`Ajouter une ${nth} manche à « ${ss.name} » ?

Les ${planned} manches prévues sont déjà jouées ou en cours. La saison passera à ${no} manches et se terminera après celle-ci.`,
    `Add a ${nth} round to “${ss.name}”?

The ${planned} planned rounds are already played or in progress. The season will have ${no} rounds and end after this one.`,
    `¿Añadir una ${nth} jornada a «${ss.name}»?

Las ${planned} jornadas previstas ya están jugadas o en curso. La temporada tendrá ${no} jornadas y terminará después de esta.`),
    ok: T('Ajouter la manche', 'Add the round', 'Añadir la jornada') }).then(ok => {
    if (!ok) return;
    const list = readSeasons(), s = list.find(x => x.id === ss.id);
    s.prizes.planned = no; delete s.keepOpen; writeSeasons(list);
    open();
  });
}

/* Fenêtre « Nouveau tournoi » : avec une saison en cours, d'abord « Saison » ou « Hors saison », puis le point de départ ;
   sans saison, directement le point de départ. « Partir d'un modèle » ouvre l'onglet Modèles, qui retient ce choix. */
const liveNames = g => activeSeasons(readSeasons(), g).map(x => x.name).join(', ');
const NEW_TITLE = () => T('Nouveau tournoi', 'New tournament', 'Nuevo torneo');
const startQuestion = () => T('À partir de quoi voulez-vous créer le tournoi ?', 'What should the tournament start from?', '¿A partir de qué quiere crear el torneo?');
const tplChoice = () => ({ id: '__tpl', label: T('Partir d’un modèle', 'Start from a template', 'Partir de una plantilla'), desc: T('Modèles ITM (Turbo, Deepstack, Bounty…) et vos modèles', 'ITM templates (Turbo, Deepstack, Bounty…) and yours', 'Plantillas ITM (Turbo, Deepstack, Bounty…) y las suyas') });
const groupLine = () => !hasGroups() ? '' : `<p><button type="button" class="btn small-btn" data-choice="__grp">${esc(T('Groupe', 'Group', 'Grupo'))} : ${esc(groupName(currentGroupId))} · ${esc(T('changer', 'change', 'cambiar'))}</button></p>`;
function chooseNewGroup() {
  chooseModal(NEW_TITLE(), T('Pour quel groupe ?', 'For which group?', '¿Para qué grupo?'),
    allGroupIds().map(x => { const n = liveNames(x); return { id: 'grp:' + x, label: `${groupName(x)}`, desc: n ? T(`En cours : ${n}`, `Current: ${n}`, `En curso: ${n}`) : T('Pas de saison en cours', 'No current season', 'Sin temporada en curso') }; }),
    r => { setCurrentGroup(r.slice(4)); chooseNewTournament(); }, { back: chooseNewTournament });
}
function chooseNewTournament() {
  const live = activeSeasons(readSeasons(), currentGroupId);
  if (!live.length) return chooseOffSeason();
  const ranked = T('Compte au classement', 'Counts for the ranking', 'Cuenta para la clasificación');
  const label = T('Saison', 'Season', 'Temporada');
  chooseModal(NEW_TITLE(), T('Ce tournoi compte-t-il dans une saison ?', 'Does this tournament count in a season?', '¿Este torneo cuenta para una temporada?'), [
    live.length > 1 ? { label, desc: ranked, sub: live.map(x => ({ id: 'season:' + x.id, label: x.name })) }
      : { id: 'season:' + live[0].id, label, desc: `${ranked} : ${live[0].name}` },
    { id: 'off', label: T('Hors saison', 'Off-season', 'Fuera de temporada'), desc: T('Ne compte pas au classement', 'Does not count for the ranking', 'No cuenta para la clasificación') },
  ], id => id === '__grp' ? chooseNewGroup() : id === 'off' ? chooseOffSeason() : chooseSeasonStart(id.slice(7)), { top: groupLine() });
}
const lastOfGroup = () => {
  const m = readIndex().filter(x => inGroup(x, currentGroupId)).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0))[0];
  return m ? (m.id === S.id && !ghost ? S : readTournament(m.id)) : null;
};
function chooseSeasonStart(seasonId) {
  const x = activeSeasons(readSeasons(), currentGroupId).find(y => y.id === seasonId);
  if (!x) return chooseNewTournament();
  const src = x.template ? null : roundSource(x);
  chooseModal(NEW_TITLE(), startQuestion(), [
    { id: 'round', label: `${T('Manche de', 'Round of', 'Jornada de')} « ${x.name} »`, desc: x.template ? tplSummary(x.template) : src ? T(`Reprend le format de « ${src.name} »`, `Reuses the format of “${src.name}”`, `Retoma el formato de «${src.name}»`) : T('Réglages par défaut', 'Default settings', 'Ajustes por defecto') },
    tplChoice(),
  ], id => {
    const entry = seasonDates(x).find(d => d.date === isoDay(new Date()) && !d.skipped && !d.t);
    if (id === 'round') return launchNight(x, entry);
    chooseTemplate({ seasonId: x.id, seasonDate: entry ? entry.date : '', groupId: x.groupId || '' }, T(` pour la saison « ${x.name} »`, ` for the season “${x.name}”`, ` para la temporada «${x.name}»`), () => chooseSeasonStart(x.id));
  }, { back: chooseNewTournament });
}
function chooseOffSeason() {
  const hasSeason = activeSeasons(readSeasons(), currentGroupId).length > 0, last = lastOfGroup();
  const off = { seasonId: '' };   // on retire la saison que newTournament met d'office
  chooseModal(NEW_TITLE(), startQuestion(), [
    { id: '__blank', label: T('Réglages par défaut', 'Default settings', 'Ajustes por defecto'), desc: T('Structure standard, sans recave ni modèle', 'Standard structure, no rebuy, no template', 'Estructura estándar, sin recompra ni plantilla') },
    tplChoice(),
    ...(last ? [{ id: '__same', label: T('Comme le dernier tournoi', 'Same as the last tournament', 'Como el último torneo'), desc: T(`Reprend « ${last.name} » sans les joueurs`, `Reuses “${last.name}” without the players`, `Retoma «${last.name}» sin los jugadores`) }] : []),
  ], id => {
    if (id === '__grp') return chooseNewGroup();
    if (id === '__tpl') return chooseTemplate(off, hasSeason ? T(' hors saison', ' off-season', ' fuera de temporada') : '', chooseOffSeason);
    newTournament(id === '__same' ? last : null, '', off);
    toast(T('Tournoi créé : inscrivez les joueurs', 'Tournament created: register the players', 'Torneo creado: inscribe a los jugadores'));
  }, hasSeason ? { back: chooseNewTournament } : { top: groupLine() });
}
/* Choix d'un modèle pendant une création : l'onglet Modèles garde le choix saison / hors saison jusqu'à ce qu'on le quitte */
let creating = null;   // { extra, what, back }
function chooseTemplate(extra, what, back) {
  creating = { extra, what, back };
  showTab('templates');
  window.scrollTo(0, 0);
  $('#tab-templates').classList.remove('open'); $('.tpl-main').scrollTop = 0;   // le bandeau doit se voir
}
function renderTplPick() {
  const el = $('#tplPick');
  el.hidden = !creating;
  $('#tab-templates').classList.toggle('picking', !!creating);
  el.innerHTML = !creating ? '' : `<b>${esc(T('Nouveau tournoi', 'New tournament', 'Nuevo torneo') + creating.what)} : ${esc(T('choisissez un modèle', 'choose a template', 'elige una plantilla'))}</b><span class="spacer"></span>
    <button type="button" class="btn small-btn" data-pick="back">← ${esc(T('Précédent', 'Back', 'Anterior'))}</button><button type="button" class="btn small-btn ghost" data-pick="cancel">${esc(T('Annuler', 'Cancel', 'Cancelar'))}</button>`;
}
function chooseModal(title, sub, options, cb, { back, cancel, top = '' } = {}) {
  const ov = document.createElement('div');
  ov.className = 'modal-ov';
  const btn = (o, attr = `data-choice="${esc(o.id)}"`, mark = '') => `<button class="btn choice" ${attr}><b>${esc(o.label)}${mark}</b><small>${esc(o.desc || '')}</small></button>`;
  // o.sub : le bouton déplie sa liste au lieu de fermer la fenêtre
  ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h3>${esc(title)}</h3><p class="muted">${esc(sub)}</p>${top}
    <div class="choice-list">${options.map(o => o.sub ? btn(o, 'data-unfold aria-expanded="false"', ' ▾') + `<div class="choice-list choice-sub" hidden>${o.sub.map(c => btn(c)).join('')}</div>` : btn(o)).join('')}</div>
    <div class="modal-actions">${back ? `<button class="btn ghost" data-back>← ${esc(T('Précédent', 'Back', 'Anterior'))}</button><span class="spacer"></span>` : ''}<button class="btn ghost" data-cancel>${esc(T('Annuler', 'Cancel', 'Cancelar'))}</button></div></div>`;
  const close = overlayClose(ov, () => dismiss());
  const dismiss = () => { close(); if (cancel) cancel(); };
  ov.addEventListener('click', e => {
    if (e.target === ov || e.target.closest('[data-cancel]')) return dismiss();
    if (e.target.closest('[data-back]')) { close(); return back(); }
    const u = e.target.closest('[data-unfold]');
    if (u) { const l = u.nextElementSibling; l.hidden = !l.hidden; return u.setAttribute('aria-expanded', !l.hidden); }
    const b = e.target.closest('[data-choice]'); if (!b) return;
    close(); cb(b.dataset.choice);
  });
  document.body.appendChild(ov);
}

/* =========================================================
   Modèles de tournoi (format + structure + tables + répartition des gains)
   ========================================================= */
const KEY_TEMPLATES = 'chipclock.templates.v1';
function readTemplates() { try { return JSON.parse(localStorage.getItem(KEY_TEMPLATES)) || []; } catch (e) { return []; } }
function writeTemplates(list) { if (!DISPLAY) store(KEY_TEMPLATES, list); }
function templateDataFrom(s) {
  const settings = clone(s.settings); delete settings.expected;   // propre à une soirée
  return { settings, structure: clone(s.structure), table: clone(s.table), payout: { ...clone(s.payout), override: '' }, sound: s.sound };
}
const tplSummary = d => tplParts(d).join(' · ');
function tplParts(d) {
  const lv = d.structure.filter(x => x.type === 'level').length, pz = d.structure.length - lv;
  const dur = sum(d.structure.map(x => x.min));
  const parts = [`${d.payout.freeroll ? T('Freeroll (lots)', 'Freeroll (prizes)', 'Freeroll (premios)') : fmtMoney(Math.round(d.payout.buyin * 100))} · ${fmtChips(d.settings.startStack)} jetons`, `${lv} niveaux, ${pz} pause${pz > 1 ? 's' : ''} (${d.dur ? T(`durée prévue ${d.dur}`, `planned ${d.dur}`, `duración prevista ${d.dur}`) : fmtHours(dur / 60)})`];
  const opts = [];
  if (d.settings.lateReg === false) opts.push(T('pas d’inscription tardive', 'no late registration', 'sin inscripción tardía'));
  else if (d.settings.regUntil) opts.push(T(`inscriptions jusqu'au niv. ${d.settings.regUntil}`, `registration until lvl ${d.settings.regUntil}`, `inscripciones hasta niv. ${d.settings.regUntil}`));
  if (d.settings.reentryOn) opts.push(d.settings.reentryMax ? `re-entry ×${d.settings.reentryMax}` : T('re-entry illimitée', 'unlimited re-entry', 're-entry ilimitada'));
  if (d.settings.rebuysOn) opts.push(d.settings.rebuyUntil ? `recaves jusqu'au niv. ${d.settings.rebuyUntil}` : 'recaves');
  if (d.settings.addonsOn) opts.push('addon');
  if (!d.payout.freeroll && d.payout.bountyMode === 'ko') opts.push('bounty KO');   // un freeroll n'a pas de prime
  if (!d.payout.freeroll && d.payout.bountyMode === 'pko') opts.push('bounty PKO');
  if (d.settings.antes) opts.push((d.settings.anteFrom || 1) > 1 ? `BB ante dès niv. ${d.settings.anteFrom}` : 'BB ante');
  parts.push(opts.length ? opts.join(', ') : 'freezeout');
  return parts;
}
async function applyTemplateHere(t) {
  if (!await askConfirm(`Appliquer le modèle « ${t.name} » à ce tournoi ?\n\nLe format, les niveaux et la répartition des gains seront remplacés. Les joueurs sont conservés. L'horloge revient au niveau 1.`)) return;
  checkpoint(`Application du modèle « ${t.name} »`, 'all');
  const d = clone(t.data), def = defaultState();
  S.settings = { ...def.settings, ...d.settings, gen: { ...def.settings.gen, ...(d.settings.gen || {}) } };
  if (d.settings.anteFrom == null) S.settings.anteFrom = 1;
  if (d.settings.lateReg == null) S.settings.lateReg = true;
  S.structure = d.structure.map(it => ({ ...it, id: uid() }));
  S.table = { ...def.table, ...d.table, maxPlayers: S.table.maxPlayers || 0 };   // un modèle ne change pas la limite de joueurs du tournoi
  S.payout = { ...def.payout, ...d.payout, override: S.payout.override };
  if (!S.settings.rebuysOn) { S.entrants.forEach(e => { e.rebuys = 0; }); S.kos = S.kos.filter(k => k.type !== 'rebuy'); }
  if (!S.settings.addonsOn) S.entrants.forEach(e => { e.addons = 0; });
  S.templateId = t.id;
  S.clock.index = 0; S.clock.remaining = itemMs(S.structure[0]); S.clock.running = false;
  activate(S, true);
  renderTemplates();
  toast(`Modèle « ${t.name} » appliqué à « ${S.name} »`);
}
const CHIP_ICO = '<svg class="ico-chips" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16.4v2.6a8 2.6 0 0 0 16 0V16.4z" fill="#611c2c"/><path d="M6.6 18.0v1.5M12 19.0v1.5M17.4 18.0v1.5" stroke="#f8f0ef" stroke-width="1.3"/><ellipse cx="12" cy="16.4" rx="8" ry="2.6" fill="#7a2637"/><ellipse cx="12" cy="16.4" rx="5" ry="1.5" fill="none" stroke="#e9b949" stroke-width=".9" stroke-dasharray="1.6 1.2"/><path d="M4 11.6v2.6a8 2.6 0 0 0 16 0V11.6z" fill="#b88624"/><path d="M6.6 13.2v1.5M12 14.2v1.5M17.4 13.2v1.5" stroke="#f8f0ef" stroke-width="1.3"/><ellipse cx="12" cy="11.6" rx="8" ry="2.6" fill="#e9b949"/><ellipse cx="12" cy="11.6" rx="5" ry="1.5" fill="none" stroke="#7a2637" stroke-width=".9" stroke-dasharray="1.6 1.2"/><path d="M4 6.8v2.6a8 2.6 0 0 0 16 0V6.8z" fill="#611c2c"/><path d="M6.6 8.4v1.5M12 9.4v1.5M17.4 8.4v1.5" stroke="#f8f0ef" stroke-width="1.3"/><ellipse cx="12" cy="6.8" rx="8" ry="2.6" fill="#7a2637"/><ellipse cx="12" cy="6.8" rx="5" ry="1.5" fill="none" stroke="#e9b949" stroke-width=".9" stroke-dasharray="1.6 1.2"/></svg>';   // trois jetons empilés
/* Générateur : mode Automatique ou Manuel, le dernier choix est retenu */
const genMode = () => { try { return localStorage.getItem('chipclock.genMode') === 'manual' ? 'manual' : 'auto'; } catch (e) { return 'auto'; } };
function setGenMode(mode) {
  try { localStorage.setItem('chipclock.genMode', mode); } catch (e) { }
  $('#assistBox').open = mode === 'auto';
  $('#genBox').open = mode === 'manual';
  $$('#genMode [data-gmode]').forEach(b => { b.classList.toggle('on', b.dataset.gmode === mode); b.setAttribute('aria-checked', b.dataset.gmode === mode); });
}
/* Fenêtres de l'onglet Structure (générateur, jetons) ; les raccourcis de l'horloge sont bloqués pendant ce temps */
function openBox(id) { const ov = $(id); ov.hidden = false; ov.querySelector('button, select, input').focus(); }
function setupStructBoxes() {
  $$('.st-box').forEach(ov => {
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) ov.hidden = true; });
    ov.addEventListener('keydown', e => { if (e.key === 'Escape') ov.hidden = true; e.stopPropagation(); });
  });
  $('#btnGen').addEventListener('click', () => { setGenMode(genMode()); renderAssist(); openBox('#genDlg'); });
  $('#btnChips').addEventListener('click', () => { renderChipPlan(); openBox('#chipDlg'); });
}
/* Textes de la page écrits avec leurs traductions (data-en, data-es) */
function translateMarked() { $$('[data-en]').forEach(el => { el.textContent = T(el.textContent, el.dataset.en, el.dataset.es); }); }
/* Explication en bulle « ⓘ » (au clic : marche aussi au doigt) */
function addTip(host, el, label = T('Explication', 'Explanation', 'Explicación')) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'info-i'; b.textContent = 'ⓘ'; b.title = label;
  b.setAttribute('aria-label', label);
  el.popover = 'auto'; el.classList.add('tip');
  b.popoverTargetElement = el;
  b.onclick = () => { const r = b.getBoundingClientRect(); el.style.left = Math.max(8, Math.min(r.left, innerWidth - 292)) + 'px'; el.style.top = r.bottom + 6 + 'px'; };
  host.append(b);
}
function setupFormatTips() {
  $$('.fmt-cards .fmt-name small:not(.keep)').forEach(el => addTip(el.parentElement.querySelector('b'), el));
  addTip($('.bounty-row .fmt-name b'), $('#bountyHelp'));
}
/* Joueurs attendus : suit les inscrits tant qu'il n'est pas saisi à la main (settings.expected = 0) */
function expectedPlayers() {
  const st = S.settings, n = S.entrants.length, a = (st.assist || {}).players;
  return st.expected >= 2 ? st.expected : n >= 2 ? n : a >= 2 ? a : 8;
}
function setExpected(value) {
  const v = Math.round(num(value, 0));
  S.settings.expected = v >= 2 ? v : 0;
  if (v >= 2) S.settings.assist = { ...assistOpts(), players: v };
  save(); renderFormatSummary();
}
/* Jeux de jetons proposés (validés par Fiffou) */
const CHIP_SETS = [['25, 100, 500, 1000, 5000', T('Tournoi 25', 'Tournament 25', 'Torneo 25')], ['50, 100, 500, 1000, 5000', T('Tournoi 50', 'Tournament 50', 'Torneo 50')],
  ['100, 500, 1000, 5000, 25000', T('Gros jetons 100', 'Big chips 100', 'Fichas grandes 100')], ['5, 25, 100, 500, 1000', T('Petits jetons 5', 'Small chips 5', 'Fichas pequeñas 5')],
  ['1, 5, 25, 100, 500', T('Mallette 1 à 500', 'Set 1 to 500', 'Maletín 1 a 500')]];
let chipCustom = false;
function syncChipSets() {
  const saved = parseDenoms(chipPrefs().denoms).join(', ');
  const val = chipCustom ? 'custom' : !saved ? '' : CHIP_SETS.some(x => x[0] === saved) ? saved : 'custom';
  const opts = [['', T('Automatique (selon les blindes)', 'Automatic (from the blinds)', 'Automático (según las ciegas)')],
    ...CHIP_SETS.map(([v, l]) => [v, `${l} : ${v.replace(/, /g, ' · ')}`]), ['custom', T('Personnalisé', 'Custom', 'Personalizado')]];
  $$('select.chip-set').forEach(sel => { sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join(''); sel.value = val; });
  $$('.chip-custom').forEach(el => { el.hidden = val !== 'custom'; });
  $$('input.chip-denoms').forEach(el => { if (document.activeElement !== el) el.value = saved; });
}
function saveDenoms(text) {
  saveChipPrefs({ denoms: parseDenoms(text).join(', ') });
  renderStructure(); renderAssist(false); renderChipPlan(); syncChipSets();
  const m = minChip(); if (m) toast(T(`Mallette enregistrée : les blindes proposées seront des multiples de ${fmtChips(m)}`, `Chip set saved: suggested blinds will be multiples of ${fmtChips(m)}`, `Maletín guardado: las ciegas propuestas serán múltiplos de ${fmtChips(m)}`));
}
function renderFormatSummary() {
  const se = S.seasonId && readSeasons().find(x => x.id === S.seasonId);
  const el = $('#fmtSummary');
  if (el) {
    const [entry, , opts] = tplParts(templateDataFrom(S));
    el.innerHTML = [...entry.split(' · '), `${expectedPlayers()} ${T('joueurs', 'players', 'jugadores')}`, ...opts.split(', '),
      se ? T(`compte pour « ${se.name} »`, `counts for “${se.name}”`, `cuenta para «${se.name}»`) : T('hors classement', 'not ranked', 'fuera de clasificación')]
      .map(x => `<span>${esc(x)}</span>`).join('');
  }
  if (document.activeElement !== $('#fmtExpected')) $('#fmtExpected').value = expectedPlayers();
  syncChipSets();
  if (!$('#chipDlg').hidden) renderChipPlan();   // tapis ou recaves modifiés : la fiche jetons suit
}

/* Liste des modèles (Club → Modèles) */
/* ---------- Modèles ITM « prêts à jouer » (chiffrés par Fiffou, 01/12/2026) ----------
   Livrés avec l'appli, affichés à part des modèles de l'organisateur (jamais enregistrés dans sa liste, sauf s'il les copie).
   Leur structure est calculée à la création par l'assistant (joueurs, durée, rythme) : elle suit donc la mallette.
   Seul l'hyper turbo a des niveaux fixés à la main (l'assistant ne descend pas sous 12 min). Frais d'organisation : 0 partout. */
const BUILTIN_TEMPLATES = [   // noms « de salle » validés par Fiffou (Type + tapis)
  { key: 'express', name: 'Turbo 5K', desc: 'Blindes rapides, niveaux de 12 min : un tournoi complet en 2 h. « Turbo » = les blindes montent vite.', range: '6–10', dur: '2 h',
    players: 8, hours: 2, pace: 'turbo', stack: 5000, buyin: 10, anteFrom: 5, regUntil: 3 },
  { key: 'amis', name: 'Freezeout 10K', desc: 'Le classique : une seule vie, plus de jetons = éliminé. « Freezeout » = pas de recave.', range: '6–12', dur: '4 h 30',
    players: 8, hours: 4.5, pace: 'normal', stack: 10000, buyin: 20, regUntil: 4 },
  { key: 'recaves', name: 'Rebuy 10K', desc: 'On peut racheter des jetons jusqu’au niveau 6, puis prendre un addon à la pause. « Rebuy » = recave.', range: '6–10', dur: '5 h',
    players: 8, hours: 5, pace: 'normal', stack: 10000, buyin: 20, rebuy: 10000, rebuyUntil: 6, addon: 10000, anteFrom: 7, regUntil: 6 },
  { key: 'ko', name: 'Bounty KO 5K', desc: 'Une prime de 5 € sur chaque tête : éliminer quelqu’un, c’est l’empocher. « KO » = knock-out.', range: '8–14', dur: '3 h', money: true,
    players: 10, hours: 3, pace: 'turbo', stack: 5000, buyin: 20, bounty: 5, anteFrom: 5, regUntil: 4 },
  { key: 'profond', name: 'Deepstack 15K', desc: '15 000 jetons, niveaux de 30 min : le temps de jouer, de bluffer, de revenir. Environ 8 h.', range: '6–12', dur: '8 h',
    players: 10, hours: 8, pace: 'deep', stack: 15000, buyin: 30, anteFrom: 7, regUntil: 4 },
  { key: 'club', name: 'Club Freezeout 20K', desc: 'Le tournoi régulier de club ou d’association : 15 à 30 joueurs, environ 5 h 30.', range: '15–30', dur: '5 h 30',
    players: 20, hours: 5.5, pace: 'normal', stack: 20000, buyin: 20, anteFrom: 6, regUntil: 4 },
  { key: 'main', name: 'Main Event 25K', desc: 'Le gros tournoi : 80 à 200 joueurs, une dizaine de tables, environ 7 h 30. 20 places payées.', range: '80–200', dur: '7 h 30',
    players: 150, hours: 7.5, pace: 'normal', stack: 25000, buyin: 50, anteFrom: 6, regUntil: 6, places: 20 },
  { key: 'bar', name: 'Freeroll Lots', desc: 'Entrée gratuite, on joue pour des lots, pas pour de l’argent : idéal pour un bar, 12 à 30 joueurs.', range: '12–30', dur: '3 h',
    players: 20, hours: 3, pace: 'turbo', stack: 5000, freeroll: true, regUntil: 4 },
  { key: 'hyper', name: 'Last Chance', desc: 'La toute dernière partie avant de rentrer : hyper turbo, niveaux de 8 min, environ 1 h.', range: '6–9', dur: '≈ 1 h',
    players: 8, stack: 3000, buyin: 10, anteFrom: 4, minutes: 8,
    levels: [[50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [300, 600], [400, 800], [600, 1200], [800, 1600], [1000, 2000]] },
];
/* Construit le contenu d'un modèle ITM (comme un modèle enregistré : format, niveaux, tables, payout) */
function builtinData(b) {
  const def = defaultState();
  const settings = { ...def.settings, startStack: b.stack, antes: !!b.anteFrom, anteFrom: b.anteFrom || 5,
    rebuysOn: !!b.rebuy, rebuyChips: b.rebuy || b.stack, rebuyUntil: b.rebuyUntil || 0, addonsOn: !!b.addon, addonChips: b.addon || b.stack,
    lateReg: b.lateReg == null ? !!b.regUntil : !!b.lateReg, regUntil: b.regUntil || 0, structDone: true, assist: { players: b.players, hours: b.hours || 1, pace: b.pace || 'turbo' } };
  let structure;
  if (b.levels) {
    structure = fitStructureToChips(b.levels.map(([sb, bb], i) => ({ id: uid(), type: 'level', min: b.minutes, sb, bb, ante: b.anteFrom && i + 1 >= b.anteFrom ? bb : 0 })), minChip());
    settings.gen = { sbStart: structure[0].sb, minutes: b.minutes, levels: structure.length, breakEvery: 0, breakMin: 10 };
  } else {
    const p = planStructure(settings.assist, settings);
    structure = p.structure;
    settings.gen = { sbStart: p.sb0, minutes: p.minutes, levels: p.levels + p.reserve, breakEvery: p.breakEvery, breakMin: p.breakMin };
  }
  const buyin = b.buyin || 0;
  const payout = { ...def.payout, buyin, rebuyCost: buyin, addonCost: buyin, fee: 0, added: 0, places: b.places || 3, percents: b.places ? presetPercents(b.places) : [50, 30, 20],
    freeroll: !!b.freeroll, lots: b.freeroll ? Array(b.places || 3).fill('') : [], bountyMode: b.bounty ? 'ko' : 'none', bounty: b.bounty || def.payout.bounty, override: '' };
  return { settings, structure, table: { ...def.table }, payout, sound: true };
}
/* Modèles ITM visibles : en club à lots, pas de chasse aux primes (il n'y a pas d'argent) et le bar passe en premier */
function builtinList() {
  const l = BUILTIN_TEMPLATES.filter(b => !(freeClub() && b.money));
  return freeClub() ? [...l.filter(b => b.freeroll), ...l.filter(b => !b.freeroll)] : l;
}
function builtinTemplate(id) {
  const b = BUILTIN_TEMPLATES.find(x => 'qq-' + x.key === id); if (!b) return null;
  return { id, name: b.name, builtin: true, spec: b, data: builtinData(b) };
}
/* ---------- Modèles : voir la structure avant de créer, puis créer avec quelques réglages ----------
   La liste à gauche, le modèle choisi à droite (sur téléphone : par-dessus la liste) avec tous ses niveaux.
   « Créer le tournoi » : nom, buy-in, joueurs attendus (les modèles ITM se recalculent), KO, recaves, addon, BB Ante,
   fin des inscriptions, frais (rake). Le tournoi créé s'ouvre sur Joueurs & tables, pour inscrire les joueurs. */
function tplDefaults(t) {
  const d = t.data, st = d.settings, py = d.payout;
  return { name: `${t.name} · ${dayLabel()}`, players: (t.spec && t.spec.players) || (st.assist && st.assist.players) || 8, hours: (t.spec && t.spec.hours) || 4,
    stack: st.startStack, pace: (t.spec && t.spec.pace) || 'normal',
    buyin: py.buyin || 0, ko: py.bountyMode && py.bountyMode !== 'none', bounty: py.bounty || 5, reentry: !!st.reentryOn, reentryMax: st.reentryMax == null ? 1 : st.reentryMax, rebuy: !!st.rebuysOn, rebuyChips: st.rebuyChips || st.startStack,
    rebuyUntil: st.rebuyUntil || 0, addon: !!st.addonsOn, addonChips: st.addonChips || st.startStack, antes: !!st.antes, anteFrom: st.anteFrom || 5,
    lateReg: st.lateReg !== false, regUntil: st.regUntil || 0, fee: py.fee || 0 };
}
/* Contenu du tournoi à créer, d'après le modèle et les réglages choisis */
function tplDataWith(t, o) {
  let d;
  if (t.spec && !t.spec.levels) {
    d = builtinData({ ...t.spec, stack: o.stack || t.spec.stack, pace: o.pace || t.spec.pace, players: Math.max(2, Math.round(o.players) || t.spec.players), hours: Math.max(1, Math.min(24, o.hours || t.spec.hours)), buyin: o.buyin, bounty: o.ko ? o.bounty : 0,
      rebuy: o.rebuy ? o.rebuyChips : 0, rebuyUntil: o.rebuyUntil, addon: o.addon ? o.addonChips : 0, anteFrom: o.antes ? Math.max(1, o.anteFrom) : 0,
      lateReg: o.lateReg, regUntil: o.regUntil, places: suggestedPlaces(Math.max(2, Math.round(o.players) || t.spec.players)) });
  } else {
    d = clone(t.data);
    Object.assign(d.settings, { rebuysOn: o.rebuy, rebuyChips: o.rebuyChips, rebuyUntil: o.rebuyUntil, addonsOn: o.addon, addonChips: o.addonChips,
      lateReg: o.lateReg, regUntil: o.regUntil, antes: o.antes, anteFrom: Math.max(1, o.anteFrom) });
    let n = 0;
    d.structure.forEach(it => { if (it.type !== 'level') return; n++; it.ante = o.antes && n >= o.anteFrom ? (it.ante || it.bb) : 0; });
  }
  Object.assign(d.settings, { reentryOn: o.reentry, reentryMax: o.reentryMax });
  Object.assign(d.payout, { buyin: o.buyin, rebuyCost: o.buyin, addonCost: o.buyin, bounty: o.bounty, fee: Math.max(0, o.fee || 0),
    bountyMode: o.ko ? (d.payout.bountyMode === 'pko' ? 'pko' : 'ko') : 'none' });
  return d;
}
/* Tableau des niveaux avec l'heure de passage */
function structureTable(d) {
  let t = 0, n = 0;
  const rows = d.structure.map(it => {
    const start = t; t += it.min;
    if (it.type === 'pause') return `<tr class="tv-pause"><td>—</td><td colspan="2">${T('Pause', 'Break', 'Pausa')}</td><td class="right">${it.min} min</td><td class="right">${fmtHM(start)}</td></tr>`;
    n++;
    return `<tr><td class="num">${n}</td><td class="right"><b>${fmtChips(it.sb)} / ${fmtChips(it.bb)}</b></td><td class="right">${it.ante ? fmtChips(it.ante) : '—'}</td><td class="right">${it.min} min</td><td class="right muted">${fmtHM(start)}</td></tr>`;
  }).join('');
  return `<div class="table-wrap tv-table"><table class="grid"><thead><tr><th>${T('Niv.', 'Lvl', 'Niv.')}</th><th class="right">${T('Blindes', 'Blinds', 'Ciegas')}</th><th class="right">${T('Ante', 'Ante', 'Ante')}</th><th class="right">${T('Durée', 'Length', 'Duración')}</th><th class="right">${T('Début', 'Start', 'Inicio')}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
/* Structure calculée par ITM : la durée annoncée est la fin estimée, les niveaux de réserve à part */
function plannedParts(d) {
  const p = planStructure(d.settings.assist, d.settings), parts = tplParts(d), end = fmtHours(p.end / 60);
  parts[1] = T(`${p.levels} niveaux, fin estimée en ${end} (+ ${p.reserve} de réserve)`, `${p.levels} levels, estimated end after ${end} (+ ${p.reserve} spare)`, `${p.levels} niveles, fin estimado en ${end} (+ ${p.reserve} de reserva)`);
  return parts;
}
/* Le nom proposé suit les règles : « Freezeout 10K » avec recaves devient « Rebuy 10K » */
const tplNameFor = (o, r) => ['rebuy', 'reentry', 'addon'].every(k => r[k] === o[k]) ? o.name
  : o.name.replace(/Freezeout|Rebuy/, r.rebuy ? 'Rebuy' : r.reentry ? 'Re-entry' : r.addon ? 'Addon' : 'Freezeout');
function tplFacts(t, d) {
  const lv = d.structure.filter(x => x.type === 'level'), dur = sum(d.structure.map(x => x.min));
  const b = t.spec;
  const facts = [[T('Tapis', 'Stack', 'Stack'), fmtChips(d.settings.startStack)], [T('Départ', 'Start', 'Inicio'), `${fmtChips(lv[0].sb)} / ${fmtChips(lv[0].bb)}`],
    [T('Joueurs', 'Players', 'Jugadores'), b ? b.range : String((d.settings.assist && d.settings.assist.players) || '—')],
    [T('Durée', 'Length', 'Duración'), b && !b.levels ? fmtHours(planStructure(d.settings.assist, d.settings).end / 60) : b ? b.dur : d.dur || fmtHours(dur / 60)], [T('Niveaux', 'Levels', 'Niveles'), `${lv.length} × ${lv[0].min} min`]];
  return `<div class="tv-facts">${facts.map(([k, v]) => `<span><small>${esc(k)}</small><b>${esc(v)}</b></span>`).join('')}</div>`;
}
/* Fermeture commune des fenêtres : renvoie close(), Échap appelle onEsc (close par défaut), onOther reçoit les autres touches */
function overlayClose(ov, onEsc, onOther) {
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); (onEsc || close)(); } else if (onOther) onOther(e); };
  document.addEventListener('keydown', onKey, true);
  return close;
}
function qqModal(cls, html) {
  const ov = document.createElement('div');
  ov.className = 'modal-ov qq-dialog';
  ov.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  const close = overlayClose(ov);
  ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) close(); });
  document.body.appendChild(ov);
  return { ov, close };
}
/* « Voir la structure » depuis la fenêtre de création : le modèle avec les réglages en cours */
function showTemplatePreview(t, d, create, okLabel = T('Créer', 'Create', 'Crear')) {
  const b = t.spec;
  const { ov, close } = qqModal('tpl-view', `<div class="tv-head"><h3>${esc(t.name)}</h3>${t.builtin ? '<span class="qq-badge">ITM</span>' : ''}<button class="ibtn" data-close title="${esc(T('Fermer', 'Close', 'Cerrar'))}">✕</button></div>
    ${b ? `<p class="tpl-desc">${esc(b.desc)}</p>` : ''}
    ${tplFacts(t, d)}
    <p class="muted tv-sum">${esc((b && !b.levels ? plannedParts(d).join(' · ') : tplSummary(d)).replace(/^[^·]*€ · /, ''))}</p>
    ${structureTable(d)}
    <div class="modal-actions"><button class="btn ghost" data-close>← ${T('Retour aux réglages', 'Back to settings', 'Volver a los ajustes')}</button><button class="btn primary" data-tvcreate>✓ ${esc(okLabel)}</button></div>`);
  ov.querySelector('[data-tvcreate]').addEventListener('click', () => { close(); create(); });
}
/* forSeason(d, t) : au lieu de créer un tournoi, rend le format choisi (réglage du format des manches d'une saison) */
function openCreateDialog(t, extra = creating ? creating.extra : {}, forSeason = null) {
  const okLabel = forSeason ? T('Enregistrer', 'Save', 'Guardar') : T('Créer', 'Create', 'Crear');
  const o = tplDefaults(t), b = t.spec, adaptive = b && !b.levels, scratch = b && b.scratch;
  const money = !freeClub() && !t.data.payout.freeroll;
  const num0 = v => Math.max(0, Math.round(num(v)));
  const { ov, close } = qqModal('tpl-create', `<div class="tv-head"><h3>${scratch ? T('Partir de zéro', 'Start from scratch', 'Empezar de cero') : forSeason ? T('Format des manches', 'Round format', 'Formato de las jornadas') : '＋ ' + T('Nouveau tournoi', 'New tournament', 'Nuevo torneo')}</h3><button class="ibtn" data-close title="${esc(T('Fermer', 'Close', 'Cerrar'))}">✕</button></div>
    <p class="muted">${scratch ? T('ITM calcule les blindes et les pauses pour vous.', 'ITM works out the blinds and breaks for you.', 'ITM calcula las ciegas y las pausas por ti.') : `${T('À partir du modèle', 'From the template', 'A partir de la plantilla')} <b>${esc(t.name)}</b>`}${forSeason ? (scratch ? '' : '.') + esc(T(' Aucun tournoi n’est créé : chaque manche de la saison reprendra ce format.', ' No tournament is created: each round of the season will use this format.', ' No se crea ningún torneo: cada jornada usará este formato.')) : ''}</p>
    <div class="form tc-form">
      <label class="tc-wide" ${forSeason ? 'hidden' : ''}>${T('Nom du tournoi', 'Tournament name', 'Nombre del torneo')}<input type="text" data-c="name" maxlength="80" value="${esc(o.name)}"></label>
      ${adaptive ? `<label>${forSeason ? T('Joueurs attendus par manche', 'Expected players per round', 'Jugadores previstos por jornada') : T('Joueurs attendus', 'Expected players', 'Jugadores previstos')}<input type="number" min="2" max="1000" data-c="players" value="${o.players}"></label>
      <label>${T('Durée de jeu (h)', 'Playing time (h)', 'Duración (h)')}<input type="number" min="1" max="24" step="0.5" data-c="hours" value="${o.hours}"></label>` : ''}
      ${scratch ? `<label>${T('Tapis de départ', 'Starting stack', 'Stack inicial')}<input type="number" min="100" step="500" data-c="stack" value="${o.stack}"></label>
      <label>${T('Rythme', 'Pace', 'Ritmo')}<select data-c="pace">${PACE_ORDER.map(k => `<option value="${k}" ${k === o.pace ? 'selected' : ''}>${PACES[k].label}</option>`).join('')}</select></label>` : ''}
      ${money ? `<label>${T('Buy-in (€)', 'Buy-in (€)', 'Buy-in (€)')}<input type="number" min="0" step="any" data-c="buyin" value="${o.buyin}"></label>` : ''}
    </div>
    <details class="tc-more"><summary>${T('Changer les règles', 'Change the rules', 'Cambiar las reglas')}</summary>
    <div class="tc-opts">
      <div class="tc-opt"><label class="tc-ck"><input type="checkbox" data-c="lateReg" ${o.lateReg ? 'checked' : ''}> <b>${T('Inscription tardive', 'Late registration', 'Inscripción tardía')}</b> <small>${T('on peut encore s’inscrire après le début', 'players can still register after the start', 'aún se puede inscribir tras el inicio')}</small></label><label class="tc-f" data-for="lateReg">${T('Jusqu’au niveau (0 = sans limite)', 'Until level (0 = no limit)', 'Hasta el nivel (0 = sin límite)')}<input type="number" min="0" data-c="regUntil" value="${o.regUntil}"></label></div>
      ${money ? `<div class="tc-opt"><label class="tc-ck"><input type="checkbox" data-c="ko" ${o.ko ? 'checked' : ''}> <b>Knockout</b> <small>${T('une prime sur chaque tête', 'a bounty on every head', 'una recompensa por cada cabeza')}</small></label><label class="tc-f" data-for="ko">${T('Prime (€)', 'Bounty (€)', 'Recompensa (€)')}<input type="number" min="0" step="any" data-c="bounty" value="${o.bounty}"></label></div>` : ''}
      <div class="tc-opt"><label class="tc-ck"><input type="checkbox" data-c="reentry" ${o.reentry ? 'checked' : ''}> <b>Re-entry</b> <small>${T('un joueur éliminé peut se réinscrire', 'an eliminated player can register again', 'un jugador eliminado puede volver a inscribirse')}</small></label><label class="tc-f" data-for="reentry">${T('Maximum par joueur (0 = sans limite)', 'Max per player (0 = unlimited)', 'Máximo por jugador (0 = sin límite)')}<input type="number" min="0" data-c="reentryMax" value="${o.reentryMax}"></label></div>
      <div class="tc-opt"><label class="tc-ck"><input type="checkbox" data-c="rebuy" ${o.rebuy ? 'checked' : ''}> <b>${T('Recaves', 'Rebuys', 'Recompras')}</b> <small>${T('racheter des jetons pendant les premiers niveaux', 'buy more chips during the first levels', 'comprar más fichas en los primeros niveles')}</small></label><label class="tc-f" data-for="rebuy">${T('Jetons', 'Chips', 'Fichas')}<input type="number" min="0" step="500" data-c="rebuyChips" value="${o.rebuyChips}"></label><label class="tc-f" data-for="rebuy">${T('Jusqu’au niveau', 'Until level', 'Hasta el nivel')}<input type="number" min="0" data-c="rebuyUntil" value="${o.rebuyUntil}"></label></div>
      <div class="tc-opt"><label class="tc-ck"><input type="checkbox" data-c="addon" ${o.addon ? 'checked' : ''}> <b>Addon</b> <small>${T('un dernier achat de jetons, à la pause', 'one last chip purchase, at the break', 'una última compra de fichas, en la pausa')}</small></label><label class="tc-f" data-for="addon">${T('Jetons', 'Chips', 'Fichas')}<input type="number" min="0" step="500" data-c="addonChips" value="${o.addonChips}"></label></div>
      <div class="tc-opt"><label class="tc-ck"><input type="checkbox" data-c="antes" ${o.antes ? 'checked' : ''}> <b>BB Ante</b> <small>${T('une ante par table, payée par la grosse blinde', 'one ante per table, paid by the big blind', 'una ante por mesa')}</small></label><label class="tc-f" data-for="antes">${T('À partir du niveau', 'From level', 'Desde el nivel')}<input type="number" min="1" data-c="anteFrom" value="${o.anteFrom}"></label></div>
      ${money ? `<div class="tc-opt"><label class="tc-f tc-fee">${T('Frais d’organisation, en € par entrée', 'Organiser fee, € per entry', 'Gastos de organización, € por entrada')}<input type="number" min="0" step="any" data-c="fee" value="${o.fee}"></label><small class="muted">${T('Gardés par l’organisateur, hors prizepool.', 'Kept by the organiser, outside the prize pool.', 'Para el organizador, fuera del bote.')}</small></div>` : ''}
    </div>
    </details>
    <div class="tc-sum" data-sum></div>
    ${scratch && forSeason ? `<p><button type="button" class="link-btn" data-manual>${T('Régler les blindes à la main', 'Set the blinds by hand', 'Ajustar las ciegas a mano')}</button></p>` : ''}
    <div class="modal-actions"><button class="btn ghost" data-close>${T('Annuler', 'Cancel', 'Cancelar')}</button><span class="spacer"></span>
      <button class="btn" data-tcview>${T('Voir la structure', 'View structure', 'Ver estructura')}</button>
      <button class="btn primary" data-tccreate>✓ ${esc(okLabel)}</button></div>`);
  const read = () => {
    const v = k => { const el = ov.querySelector(`[data-c="${k}"]`); return el ? (el.type === 'checkbox' ? el.checked : el.value) : undefined; };
    const r = { ...o };
    if (v('players') !== undefined) r.players = Math.min(1000, num0(v('players')));
    ['regUntil', 'reentryMax', 'rebuyChips', 'rebuyUntil', 'addonChips', 'anteFrom'].forEach(k => { if (v(k) !== undefined) r[k] = num0(v(k)); });
    if (v('stack') !== undefined) r.stack = Math.min(1e9, Math.max(100, num0(v('stack')) || o.stack));
    if (v('pace') !== undefined) r.pace = v('pace');
    ['buyin', 'bounty', 'fee', 'hours'].forEach(k => { if (v(k) !== undefined) r[k] = Math.max(0, num(v(k))); });
    ['ko', 'reentry', 'rebuy', 'addon', 'antes', 'lateReg'].forEach(k => { if (v(k) !== undefined) r[k] = v(k); });
    r.name = (v('name') || '').trim() || o.name;
    return r;
  };
  const nameInput = ov.querySelector('[data-c="name"]');
  let typed = false;   // un nom saisi à la main n'est plus touché
  nameInput.addEventListener('input', () => { typed = true; });
  const refresh = () => {
    if (!typed) nameInput.value = tplNameFor(o, read());
    const r = read(), d = tplDataWith(t, r);
    ov.querySelectorAll('[data-for]').forEach(el => { el.hidden = !r[el.dataset.for]; });
    const lv = d.structure.filter(x => x.type === 'level');
    let warn = '';
    if (adaptive) {
      const p = planStructure(d.settings.assist, d.settings);
      if (p.tooShort) warn = T(`⚠ Avec ${r.players} joueurs, ${fmtHours(r.hours)} c'est court pour ce modèle : les blindes sauteraient de ×${fmtRatio(p.ratio)} par niveau.`, `⚠ With ${r.players} players, ${fmtHours(r.hours)} is short for this template: blinds would jump ×${fmtRatio(p.ratio)} per level.`, `⚠ Con ${r.players} jugadores, ${fmtHours(r.hours)} es poco para esta plantilla: las ciegas subirían ×${fmtRatio(p.ratio)} por nivel.`)
        + (p.fixHours ? ` <button type="button" class="btn small-btn" data-fixh="${p.fixHours}">⏱ ${T(`Passer à ${fmtHours(p.fixHours)}`, `Switch to ${fmtHours(p.fixHours)}`, `Pasar a ${fmtHours(p.fixHours)}`)}</button>` : '');
      else if (p.tooLong) warn = T(`⚠ Avec ${r.players} joueurs, le tournoi finira sans doute avant ${fmtHours(r.hours)}.`, `⚠ With ${r.players} players, the tournament will probably end before ${fmtHours(r.hours)}.`, `⚠ Con ${r.players} jugadores, el torneo probablemente terminará antes de ${fmtHours(r.hours)}.`)
        + (p.fixHours && p.fixHours < r.hours ? ` <button type="button" class="btn small-btn" data-fixh="${p.fixHours}">⏱ ${T(`Réduire à ${fmtHours(p.fixHours)}`, `Reduce to ${fmtHours(p.fixHours)}`, `Reducir a ${fmtHours(p.fixHours)}`)}</button>` : '');
    }
    if (r.reentry && !r.lateReg) warn += `<div>⚠ ${T('Re-entry sans inscription tardive : personne ne pourra se réinscrire après le début.', 'Re-entry without late registration: nobody can re-enter after the start.', 'Re-entry sin inscripción tardía: nadie podrá volver a entrar tras el inicio.')}</div>`;
    if (r.rebuy && r.reentry) warn += `<div>⚠ ${T('Recaves et re-entry sont rarement combinées : vérifiez que c’est voulu.', 'Rebuys and re-entry are rarely combined: check this is intended.', 'Recompras y re-entry rara vez se combinan: comprueba que es intencionado.')}</div>`;
    ov.querySelector('[data-sum]').innerHTML = `<b>${esc(adaptive ? plannedParts(d).join(' · ') : tplSummary(d))}</b><br><span class="muted">${T('Départ', 'Start', 'Inicio')} ${fmtChips(lv[0].sb)} / ${fmtChips(lv[0].bb)} · ${d.payout.places} ${T('places payées', 'paid places', 'puestos pagados')}${adaptive ? ' · ' + T('structure recalculée pour ce nombre de joueurs', 'structure recalculated for this number of players', 'estructura recalculada para este número de jugadores') : ''}</span>${warn ? `<div class="assist-warn">${warn}</div>` : ''}`;
  };
  ov.addEventListener('input', refresh); ov.addEventListener('change', refresh);
  ov.addEventListener('click', e => { const f = e.target.closest('[data-fixh]'); if (!f) return; ov.querySelector('[data-c="hours"]').value = f.dataset.fixh; refresh(); });
  ov.querySelector('[data-tcview]').addEventListener('click', () => { const r = read(); showTemplatePreview({ ...t, name: r.name }, tplDataWith(t, r), create, okLabel); });
  const manual = ov.querySelector('[data-manual]');
  if (manual) manual.addEventListener('click', () => { close(); scratchFormat(forSeason, () => openCreateDialog(t, extra, forSeason)); });
  const create = () => {
    const r = read(), d = tplDataWith(t, r);
    close();
    if (adaptive && forSeason) d.dur =fmtHours(planStructure(d.settings.assist, d.settings).end / 60);   // fin estimée (sans les niveaux de réserve)
    if (forSeason) return forSeason(d, tplNameFor({ ...o, name: t.name }, r));
    newTournament({ ...d, templateId: t.builtin ? '' : t.id }, r.name, extra, true,
      () => toast(T(`« ${r.name} » créé : inscrivez les joueurs`, `“${r.name}” created: register the players`, `«${r.name}» creado: inscribe a los jugadores`)));
  };
  ov.querySelector('[data-tccreate]').addEventListener('click', create);
  refresh();
  setTimeout(() => { const f = ov.querySelector('[data-c="players"]') || ov.querySelector('[data-c="name"]'); if (f) { f.focus(); f.select && f.select(); } }, 30);
}
/* ---------- Format des manches d'une saison, choisi sans créer de tournoi ---------- */
/* « Régler les blindes à la main » (depuis « Partir de zéro ») : le générateur manuel, puis la fenêtre des règles. save(d, nom) reçoit le format. */
function scratchFormat(save, back) {
  const g0 = defaultState().settings.gen, field = (k, label, val, ph = '') => `<label>${label}<input type="number" min="0" step="any" data-g="${k}" value="${val}" placeholder="${ph}"></label>`;
  const { ov, close } = qqModal('tpl-create', `<div class="tv-head"><h3>${T('Partir de zéro', 'Start from scratch', 'Empezar de cero')}</h3><button class="ibtn" data-close title="${esc(T('Fermer', 'Close', 'Cerrar'))}">✕</button></div>
    <p class="muted">${T('Choisissez vous-même les blindes, la durée des niveaux et les pauses. Les recaves, l’ante et le buy-in se règlent à l’étape suivante.', 'Pick the blinds, level length and breaks yourself. Rebuys, ante and buy-in come next.', 'Elige tú las ciegas, la duración de los niveles y las pausas. Recompras, ante y buy-in vienen después.')}</p>
    <div class="form tc-form">
      ${field('stack', T('Tapis de départ', 'Starting stack', 'Stack inicial'), 10000)}
      ${field('sbStart', T('Petite blinde initiale', 'First small blind', 'Primera ciega pequeña'), g0.sbStart)}
      ${field('rise', T('Montée par niveau (%)', 'Rise per level (%)', 'Subida por nivel (%)'), '', T('standard', 'standard', 'estándar'))}
      ${field('minutes', T('Durée d’un niveau (min)', 'Level length (min)', 'Duración de un nivel (min)'), g0.minutes)}
      ${field('levels', T('Nombre de niveaux', 'Number of levels', 'Número de niveles'), g0.levels)}
      ${field('breakEvery', T('Pause tous les … niveaux (0 = aucune)', 'Break every … levels (0 = none)', 'Pausa cada … niveles (0 = ninguna)'), g0.breakEvery)}
      ${field('breakMin', T('Durée d’une pause (min)', 'Break length (min)', 'Duración de una pausa (min)'), g0.breakMin)}
    </div>
    <div data-sum></div>
    <div class="modal-actions"><button class="btn ghost" data-close>${T('Annuler', 'Cancel', 'Cancelar')}</button><span class="spacer"></span>${back ? `<button class="btn" data-back>← ${T('Retour', 'Back', 'Volver')}</button>` : ''}<button class="btn primary" data-next>${T('Suivant : les règles', 'Next: the rules', 'Siguiente: las reglas')}</button></div>`);
  const build = () => {
    const n = (k, lo, hi, dflt) => Math.min(hi, Math.max(lo, Math.round(num(ov.querySelector(`[data-g="${k}"]`).value)) || dflt));
    const g = { sbStart: n('sbStart', 1, 1e7, g0.sbStart), rise: n('rise', 0, 100, 0), minutes: n('minutes', 1, 600, g0.minutes), levels: n('levels', 1, 60, g0.levels), breakEvery: n('breakEvery', 0, 60, 0), breakMin: n('breakMin', 1, 120, g0.breakMin) };
    const stack = n('stack', 100, 1e9, 10000), def = defaultState();
    return { settings: { ...def.settings, startStack: stack, rebuyChips: stack, addonChips: stack, structDone: true, gen: g },
      structure: fitStructureToChips(generateStructure(g, false), minChip()), table: { ...def.table }, payout: { ...def.payout, lots: [], ...(freeClub() ? {} : { buyin: 20, rebuyCost: 20, addonCost: 20 }) }, sound: true };   // même buy-in que « Partir de zéro » automatique
  };
  const refresh = () => { ov.querySelector('[data-sum]').innerHTML = structureTable(build()); };
  ov.addEventListener('input', refresh);
  if (back) ov.querySelector('[data-back]').addEventListener('click', () => { close(); back(); });
  ov.querySelector('[data-next]').addEventListener('click', () => { const data = build(); close(); openCreateDialog({ id: '', name: T('Structure libre', 'Custom structure', 'Estructura libre'), data }, {}, save); });
  refresh();
}
/* Fenêtre « Format des manches » : modèles ITM, mes modèles, ou partir de zéro ; rien n'est créé, le format est gardé dans la saison */
function pickSeasonFormat() {
  const save = (d, name) => { updateSeason(s => { s.template = clone(d); s.templateName = name; delete s.templateId; }); toast(T('Format enregistré : chaque manche de la saison le reprendra', 'Format saved: each round of the season will use it', 'Formato guardado: cada jornada de la temporada lo usará')); };
  const mine = readTemplates().sort((x, y) => x.name.localeCompare(y.name, LOCALE));
  const options = [{ id: 'scratch', label: T('Partir de zéro', 'Start from scratch', 'Empezar de cero'), desc: T('Joueurs, durée, tapis et rythme : ITM calcule la structure.', 'Players, length, stack and pace: ITM works out the structure.', 'Jugadores, duración, stack y ritmo: ITM calcula la estructura.') },
    ...builtinList().map(b => ({ id: 'b:' + b.key, label: b.name, desc: `${b.range} ${T('joueurs', 'players', 'jugadores')}, ${b.dur}. ${b.desc}` })),
    ...(mine.length ? [{ id: 'mine', label: T('Mes modèles', 'My templates', 'Mis plantillas'), desc: String(mine.length), sub: mine.map(t => ({ id: 't:' + t.id, label: t.name, desc: tplLine(t).desc })) }] : [])];
  chooseModal(T('Format des manches', 'Round format', 'Formato de las jornadas'), T('Chaque manche de la saison démarrera avec cette structure. Aucun tournoi n’est créé maintenant.', 'Each round of the season will start with this structure. No tournament is created now.', 'Cada jornada de la temporada empezará con esta estructura. No se crea ningún torneo ahora.'), options, id => {
    if (id === 'scratch') {   // modèle ITM « vide » : joueurs, durée, tapis et rythme au choix, structure calculée
      const spec = { key: 'scratch', scratch: true, players: 10, hours: 4.5, pace: 'normal', stack: 10000, buyin: freeClub() ? 0 : 20, freeroll: freeClub(), lateReg: false, regUntil: 4 };
      return openCreateDialog({ id: '', name: T('Sur mesure', 'Custom', 'A medida'), builtin: true, spec, data: builtinData(spec) }, {}, save);
    }
    const t = id.startsWith('b:') ? builtinTemplate('qq-' + id.slice(2)) : readTemplates().find(x => 't:' + x.id === id);
    if (t) openCreateDialog(t, {}, save);
  });
}
/* ---------- Liste des modèles et modèle choisi ---------- */
let tplSel = '';
const tplFormat = (freeroll, rebuy, addon, ko, reentry) => freeroll ? T('Freeroll (lots)', 'Freeroll (prizes)', 'Freeroll (premios)')
  : rebuy ? (addon ? 'Rebuy + addon' : 'Rebuy') : ko ? 'Knockout' : reentry ? 'Re-entry' : 'Freezeout';
/* Contenu d'une ligne : modèle ITM d'après sa fiche (sans calculer sa structure), modèle enregistré d'après son contenu */
function tplLine(t) {
  const b = t.spec;
  if (b) return { fmt: tplFormat(b.freeroll, b.rebuy, b.addon, b.bounty), desc: b.desc, stack: b.stack, players: b.range, dur: b.dur, min: b.minutes || PACES[b.pace].minutes };
  const d = t.data, st = d.settings, py = d.payout, lv = d.structure.find(x => x.type === 'level'), n = py.places;
  return { fmt: tplFormat(py.freeroll, st.rebuysOn, st.addonsOn, py.bountyMode && py.bountyMode !== 'none', st.reentryOn),
    desc: `${n} ${n > 1 ? T('places payées', 'paid places', 'puestos pagados') : T('place payée', 'paid place', 'puesto pagado')} · ${T('modifié', 'updated', 'modificado')} ${fmtAgo(t.updatedAt)}`,
    stack: st.startStack, players: (st.assist && st.assist.players) || '—', dur: d.dur || fmtHours(sum(d.structure.map(x => x.min)) / 60), min: lv ? lv.min : 0 };
}
function tplRow(t) {
  const x = tplLine(t);
  return `<button type="button" class="tpl-line tpl-row" data-id="${esc(t.id)}" aria-pressed="${t.id === tplSel}">
    <span><b>${esc(t.name)}${t.id === S.templateId ? ` <i class="tpl-badge">${T('tournoi ouvert', 'open tournament', 'torneo abierto')}</i>` : ''}</b><small class="pc">${esc(x.desc)}</small><small class="tel">${esc(`${x.players} ${T('joueurs', 'players', 'jugadores')}, ${x.dur}, ${fmtChips(x.stack)} ${T('jetons', 'chips', 'fichas')}`)}</small></span>
    <span class="f">${esc(x.fmt)}</span><span class="n">${fmtChips(x.stack)}</span><span class="n">${esc(x.players)}</span><span class="n">${esc(x.dur)}</span><span class="n">${esc(x.min)} min</span></button>`;
}
function renderTplDetail() {
  const t = readTemplates().find(x => x.id === tplSel) || builtinTemplate(tplSel);
  if (!t) return;
  const d = t.data, st = d.settings;
  const text = t.builtin ? [t.spec.desc, st.regUntil ? T(`Inscriptions jusqu’au niveau ${st.regUntil}.`, `Registration until level ${st.regUntil}.`, `Inscripciones hasta el nivel ${st.regUntil}.`) : '',
    st.antes ? T(`BB Ante dès le niveau ${st.anteFrom || 1}.`, `BB ante from level ${st.anteFrom || 1}.`, `BB ante desde el nivel ${st.anteFrom || 1}.`) : ''].filter(Boolean).join(' ') : tplSummary(d);
  const link = (act, label) => `<button type="button" data-tpl="${act}">${esc(label)}</button>`;
  $('#tplDetail').innerHTML = `<button type="button" class="tpl-back" data-tpl="back">← ${T('Modèles', 'Templates', 'Plantillas')}</button>
    <h2>${esc(t.name)}</h2><p>${esc(text)}</p>
    <button type="button" class="btn primary tpl-go" data-tpl="quick">${T('Créer le tournoi', 'Create the tournament', 'Crear el torneo')}</button>
    ${t.spec && !t.spec.levels ? `<p class="muted tpl-hint">${esc(T(`Structure calculée pour ${t.spec.players} joueurs et ${fmtHours(t.spec.hours)}.`, `Structure planned for ${t.spec.players} players and ${fmtHours(t.spec.hours)}.`, `Estructura calculada para ${t.spec.players} jugadores y ${fmtHours(t.spec.hours)}.`))}</p>` : ''}
    <button type="button" class="btn ghost tpl-go" data-tpl="start">${T('Modifier avant de créer', 'Edit before creating', 'Editar antes de crear')}</button>
    <div class="tpl-links">${t.builtin ? link('copy', T('Copier dans mes modèles', 'Copy to my templates', 'Copiar a mis plantillas'))
      : link('rename', T('Renommer', 'Rename', 'Renombrar')) + link('del', T('Supprimer', 'Delete', 'Eliminar'))}${link('apply', T('Appliquer au tournoi ouvert', 'Apply to the open tournament', 'Aplicar al torneo abierto'))}</div>
    ${structureTable(d)}`;
}
function renderTemplates() {
  renderTplPick();
  const itm = builtinList().map(b => ({ id: 'qq-' + b.key, name: b.name, spec: b }));
  const mine = readTemplates().sort((a, b) => b.updatedAt - a.updatedAt);
  if (![...itm, ...mine].some(t => t.id === tplSel)) { tplSel = itm[0].id; $('#tab-templates').classList.remove('open'); }
  $('#tplBuiltin').innerHTML = itm.map(tplRow).join('');
  $('#tplList').innerHTML = mine.map(tplRow).join('') || `<div class="empty tpl-empty">Aucun modèle pour l'instant. Réglez un tournoi (Structure, Payout), puis cliquez sur <b>Enregistrer comme modèle</b> à côté de son nom.</div>`;
  renderTplDetail();
}
async function saveAsNewTemplate() {
  const name = await askText('Nom du modèle (ex. « Jeudi recave », « Freezeout rapide ») :', S.name.replace(/\s+—\s+\d{2}\/\d{2}\/\d{4}$/, ''));
  if (!name || !name.trim()) return;
  const list = readTemplates();
  const existing = list.find(t => t.name.toLowerCase() === name.trim().toLowerCase());
  if (existing && !await askConfirm(`Un modèle « ${existing.name} » existe déjà. Le remplacer ?`)) return;
  const now = Date.now();
  let t;
  if (existing) { t = existing; t.data = templateDataFrom(S); t.updatedAt = now; }
  else { t = { id: uid(), name: name.trim(), createdAt: now, updatedAt: now, data: templateDataFrom(S) }; list.push(t); }
  writeTemplates(list);
  S.templateId = t.id; save();
  toast(`Modèle « ${t.name} » enregistré — retrouvez-le dans Club → Modèles`);
}
function updateTemplate(t) {
  const list = readTemplates(), x = list.find(y => y.id === t.id); if (!x) return;
  x.data = templateDataFrom(S); x.updatedAt = Date.now(); writeTemplates(list);
  toast(`Modèle « ${x.name} » mis à jour`);
}
function bindTemplateEvents() {
  $('#btnTplSave').addEventListener('click', () => {
    const linked = readTemplates().find(t => t.id === S.templateId);
    if (!linked) return saveAsNewTemplate();
    chooseModal('Enregistrer comme modèle', `Ce tournoi vient du modèle « ${linked.name} ».`, [
      { id: 'update', label: `Mettre à jour « ${linked.name} »`, desc: 'Le modèle prend les réglages actuels de ce tournoi' },
      { id: 'new', label: 'Enregistrer comme nouveau modèle', desc: 'Le modèle d\'origine reste inchangé' },
    ], c => { if (c === 'update') updateTemplate(linked); else saveAsNewTemplate(); });
  });
  $('#tab-templates').addEventListener('keydown', e => { if (e.key === 'Escape') $('#tab-templates').classList.remove('open'); });
  $('#tab-templates').addEventListener('click', async e => {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const { back } = creating;
      creating = null; renderTemplates();
      return pick.dataset.pick === 'back' ? back() : undefined;
    }
    const tab = $('#tab-templates'), row = e.target.closest('.tpl-row');
    if (row) {
      tplSel = row.dataset.id;
      $$('.tpl-row').forEach(r => r.setAttribute('aria-pressed', r === row));
      renderTplDetail(); tab.classList.add('open');
      return $('.tpl-back').focus();   // caché sur ordinateur : sans effet
    }
    const b = e.target.closest('[data-tpl]'); if (!b) return;
    if (b.dataset.tpl === 'back') { tab.classList.remove('open'); return $('.tpl-row[aria-pressed="true"]').focus(); }
    const id = tplSel;
    const list = readTemplates(), t = list.find(x => x.id === id) || builtinTemplate(id); if (!t) return;
    if (t.builtin && !['quick', 'start', 'apply', 'copy', 'view'].includes(b.dataset.tpl)) return;   // un modèle ITM ne se renomme ni ne se supprime
    switch (b.dataset.tpl) {
      case 'copy': {
        const now = Date.now(), c = { id: uid(), name: `${t.name} (${T('ma version', 'my version', 'mi versión')})`, createdAt: now, updatedAt: now, data: t.builtin ? { ...t.data, dur: t.spec.dur } : t.data };
        writeTemplates([...list, c]); tplSel = c.id; renderTemplates();
        toast(T(`« ${t.name} » copié dans vos modèles : vous pouvez le modifier`, `“${t.name}” copied to your templates`, `«${t.name}» copiada a tus plantillas`));
        break;
      }
      case 'quick': {   // sans fenêtre de réglage : le modèle tel quel, puis Joueurs
        const o = tplDefaults(t), d = tplDataWith(t, o);
        newTournament({ ...d, templateId: t.builtin ? '' : t.id }, o.name, creating ? creating.extra : {}, true,
          () => toast(T(`« ${o.name} » créé : inscrivez les joueurs`, `“${o.name}” created: register the players`, `«${o.name}» creado: inscribe a los jugadores`)));
        break;
      }
      case 'start': openCreateDialog(t); break;
      case 'apply': applyTemplateHere(t); break;
      case 'rename': {
        const name = await askText('Nouveau nom du modèle :', t.name);
        if (name && name.trim()) { t.name = name.trim(); t.updatedAt = Date.now(); writeTemplates(list); renderTemplates(); }
        break;
      }
      case 'del':
        if (!await askConfirm(`Supprimer le modèle « ${t.name} » ?\nLes tournois déjà créés avec ce modèle ne sont pas touchés.`)) return;
        writeTemplates(list.filter(x => x.id !== id)); renderTemplates(); toast('Modèle supprimé'); break;
    }
  });
}
async function deleteTournament(id) {
  const m = readIndex().find(x => x.id === id);
  if (!m || !await askConfirm(`Supprimer définitivement « ${m.name} » ?\n\nCette action est irréversible. Exportez-le avant si vous voulez le garder.`)) return;
  try { localStorage.removeItem(tKey(id)); } catch (e) { }
  writeIndex(readIndex().filter(x => x.id !== id));
  if (id === S.id) {
    const rest = readIndex().sort((a, b) => b.updatedAt - a.updatedAt);
    const next = rest.length && readTournament(rest[0].id);
    if (next) openTournament(next, true);
    else { activate(freshState(), false, true); try { localStorage.removeItem(KEY_CURRENT); } catch (e) { } showTab('home'); }   // plus aucun tournoi : retour à l'accueil, sans en recréer un vide
  } else renderLobby();
  toast(`« ${m.name} » supprimé`);
}

function download(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const safeName = n => String(n).replace(/[\\/:*?"<>|]+/g, '-').trim() || 'tournoi';
function exportTournament(id) {
  if (id === S.id) save();
  const s = id === S.id ? S : readTournament(id);
  if (!s) return;
  download(`${safeName(s.name)}.itm.json`, { app: 'ITM', version: 2, type: 'tournament', exportedAt: new Date().toISOString(), tournament: s });
  toast('Tournoi exporté');
}
function exportAll() {
  save();
  const list = readIndex().map(m => readTournament(m.id)).filter(Boolean);
  download(`ITM-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`,
    { app: 'ITM', version: 3, type: 'backup', exportedAt: new Date().toISOString(), tournaments: list, players: DB, seasons: readSeasons(), templates: readTemplates(), groups: readGroups(), groupMain: mainGroupName() });
  toast(`${list.length} tournoi${list.length > 1 ? 's' : ''} et ${DB.length} joueur${DB.length > 1 ? 's' : ''} exportés`);
}
function importData(obj) {
  if (!obj || !['ITM', 'QQlock', 'ChipClock'].includes(obj.app)) throw new Error('format');
  // On n'importe que de vrais tournois (un objet avec une structure et une liste de joueurs), jamais un objet vide
  const isTournament = t => t && typeof t === 'object' && Array.isArray(t.structure) && t.structure.length && Array.isArray(t.entrants);
  const raw = Array.isArray(obj.tournaments) ? obj.tournaments : (obj.tournament ? [obj.tournament] : []);
  const list = raw.filter(isTournament);
  if (!list.length && !(Array.isArray(obj.players) && obj.players.length) && !Array.isArray(obj.templates) && !Array.isArray(obj.seasons) && !Array.isArray(obj.groups)) throw new Error('vide');
  save();
  // Un tournoi dont l'identifiant existe déjà sur l'appareil est ignoré : la version de l'appareil est gardée (sinon la manche compterait deux fois)
  const fresh = list.filter(t => !localStorage.getItem(tKey(t.id))).map(normalize), skipped = list.length - fresh.length;
  let added = 0;
  (obj.players || []).forEach(p => {
    if (p && p.name && !DB.some(x => x.name.toLowerCase() === p.name.toLowerCase())) { DB.push({ id: p.id || uid(), name: p.name }); added++; }
  });
  // Les inscrits des tournois importés rejoignent la liste mémorisée, et prennent l'id du joueur déjà connu sous le même nom
  fresh.forEach(s => s.entrants.forEach(e => {
    if (!e.name) return;
    let p = DB.find(x => x.name.toLowerCase() === e.name.toLowerCase());
    if (!p) { p = { id: e.pid || uid(), name: e.name }; DB.push(p); added++; }
    e.pid = p.id;
  }));
  fresh.forEach(s => { s.clock.running = false; writeTournament(s); });
  DB.sort((a, b) => a.name.localeCompare(b.name, 'fr')); saveDB();
  if (Array.isArray(obj.groups)) {
    const groups = readGroups();
    obj.groups.forEach(g => { if (g && g.id && g.name && !groups.some(x => x.id === g.id)) groups.push(g); });
    writeGroups(groups);
    if (obj.groupMain && !localStorage.getItem('chipclock.groupMain')) store('chipclock.groupMain', String(obj.groupMain).slice(0, 40));
  }
  if (Array.isArray(obj.seasons)) {
    const seasons = readSeasons();
    obj.seasons.forEach(s => { if (s && s.id && !seasons.some(x => x.id === s.id)) seasons.push(s); });
    writeSeasons(seasons);
  }
  if (Array.isArray(obj.templates)) {
    const tpls = readTemplates();
    obj.templates.forEach(t => { if (t && t.id && t.data && !tpls.some(x => x.id === t.id)) tpls.push(t); });
    writeTemplates(tpls);
  }
  renderLobby(); renderPlayers();
  toast(`${fresh.length} tournoi${fresh.length > 1 ? 's' : ''} importé${fresh.length > 1 ? 's' : ''}${skipped ? ` · ${skipped} déjà présent${skipped > 1 ? 's' : ''}` : ''}${added ? ` · ${added} joueur(s) ajouté(s)` : ''}`);
}

/* ---------- Accueil : en haut ce qui se passe (un seul bouton doré), à droite la table de l'horloge ; dessous le classement et les résultats ---------- */
let tableSvgId = 0;
/* La table (même bois, même feutre que l'horloge). Ses dégradés sont dans chaque dessin : ceux d'un onglet masqué ne s'affichent pas partout */
function tableSvg() {
  const g = ++tableSvgId;
  return `<svg viewBox="0 0 1200 780" aria-hidden="true"><defs><linearGradient id="w${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a4e31"/><stop offset=".45" stop-color="#573520"/><stop offset="1" stop-color="#361f12"/></linearGradient><radialGradient id="f${g}" cx=".5" cy=".42" r=".72"><stop offset="0" style="stop-color:var(--felt-hi)"/><stop offset=".6" style="stop-color:var(--felt)"/><stop offset="1" style="stop-color:var(--felt-2)"/></radialGradient></defs>
    <rect width="1200" height="780" rx="390" fill="url(#w${g})"/><rect x="36" y="36" width="1128" height="708" rx="354" fill="#000" fill-opacity=".6"/><rect x="40" y="40" width="1120" height="700" rx="350" fill="url(#f${g})" stroke="#c79f5c" stroke-width="3"/><g></g></svg>`;
}
const openedOr = id => (id === S.id && !ghost ? S : readTournament(id));
/* Où en est l'horloge d'un tournoi, même s'il n'est pas celui ouvert (elle a continué depuis son dernier enregistrement) */
function clockAt(t, now = Date.now()) {
  const c = t.clock, st = t.structure;
  let i = c.index, left = (c.remaining == null ? itemMs(st[i]) : c.remaining) - (t !== S && c.running ? Math.max(0, now - (c.savedAt || now)) : 0);
  while (left <= 0 && i < st.length - 1) left += itemMs(st[++i]);
  left = Math.max(0, left);
  const it = st[i], next = st.findIndex((x, k) => k > i && x.type === 'pause');
  return { it, left, level: st.slice(0, i + 1).filter(x => x.type === 'level').length, nextLevel: st.slice(i + 1).find(x => x.type === 'level'),
    toBreak: it && it.type === 'pause' ? 0 : next < 0 ? null : left + sum(st.slice(i + 1, next).map(itemMs)) };
}
const playedDay = m => m.seasonDate || isoDay(new Date(m.createdAt));
/* Nom sans la date que l'appli a mise à la fin : l'accueil l'écrit déjà à côté */
const undatedName = m => [fmtDay(playedDay(m), false), dayLabel(new Date(m.createdAt))].reduce((n, d) => (n.endsWith(' · ' + d) ? n.slice(0, -d.length - 3) : n), m.name);
const shortDay = k => dayDate(k).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
const roundWord = () => T('Manche', 'Round', 'Jornada');
const ofPlanned = s => { const n = seasonPrizes(s).planned; return n ? T(` sur ${n}`, ` of ${n}`, ` de ${n}`) : ''; };
function formatFacts(d) {
  if (!d) return [];
  const total = sum(d.structure.map(x => x.min)) / 60, h = ((d.settings.assist || {}).hours) || total;
  return [[T('Format', 'Format', 'Formato'), freeClub() || d.payout.freeroll ? 'Freeroll' : tplFormat(false, d.settings.rebuysOn, d.settings.addonsOn, d.payout.bountyMode && d.payout.bountyMode !== 'none', d.settings.reentryOn)],
    [T('Tapis', 'Stack', 'Stack'), fmtChips(d.settings.startStack)], [T('Durée prévue', 'Planned length', 'Duración prevista'), fmtHours(Math.min(h, total))]];
}

let homeLive = null;   // tournoi dont le chrono s'affiche sur l'accueil
let homeSeason = '';   // saison choisie dans le classement
function homeTournament(m, t) {
  const season = readSeasons().find(s => s.id === m.seasonId), day = fmtDay(playedDay(m));
  const name = undatedName(m), o = { title: season && name.startsWith(season.name + ' · ') ? name.slice(season.name.length + 3) : name, sub: season ? `${season.name}, ${day}` : cap(day), id: m.id };
  if (m.status === 'live') {
    const lot = lotOf(t, 1), third = isFreeroll(t) ? (lot ? [T('Premier lot', 'First prize', 'Primer premio'), esc(lot)] : null) : ['Prizepool', fmtMoney(Math.round(stats(t).pool * 100))];
    return { ...o, live: t, kicker: t.clock.running ? T('En cours', 'In progress', 'En curso') : T('Horloge arrêtée', 'Clock stopped', 'Reloj parado'),
      facts: [[T('Joueurs', 'Players', 'Jugadores'), `${m.active} <small>${T('sur', 'of', 'de')} ${m.entries}</small>`], [T('Pause dans', 'Break in', 'Pausa en'), '<span id="homeBreak"></span>'], ...(third ? [third] : [])],
      go: ['resume', T('Ouvrir l’horloge', 'Open the clock', 'Abrir el reloj')], go2: ['players', T('Joueurs et tables', 'Players and tables', 'Jugadores y mesas')] };
  }
  const time = fmtHour(((season || {}).schedule || {}).time), n = m.entries, today = playedDay(m) === isoDay(new Date()), regs = T(`${n} inscrit${n > 1 ? 's' : ''}`, `${n} registered`, `${n} inscrito${n > 1 ? 's' : ''}`);
  const seated = t.entrants.some(e => e.table);
  return { ...o, kicker: seated ? T('Prêt à commencer', 'Ready to start', 'Listo para empezar') : T('Inscriptions en cours', 'Registration open', 'Inscripciones abiertas'),
    facts: [[T('Inscrits', 'Registered', 'Inscritos'), n], ...formatFacts(t).slice(1)],
    felt: time ? [today ? T('Aujourd’hui', 'Today', 'Hoy') : cap(fmtDay(playedDay(m), false)), esc(time), regs] : [T('Inscrits', 'Registered', 'Inscritos'), n, ''],
    ...(seated ? { go: ['resume', T('Ouvrir l’horloge', 'Open the clock', 'Abrir el reloj')], go2: ['players', T('Joueurs et tables', 'Players and tables', 'Jugadores y mesas')] }
      : { go: ['players', n ? T('Continuer les inscriptions', 'Continue registration', 'Seguir con las inscripciones') : T('Inscrire les joueurs', 'Register the players', 'Inscribir a los jugadores')] }) };
}
function homeNight({ season, n }) {
  const days = Math.round((dayDate(n.date) - dayDate(isoDay(new Date()))) / 864e5), time = (season.schedule || {}).time || '', hour = fmtHour(time), round = `${roundWord()} ${n.n}`;
  const when = days > 1 ? T(`Dans ${days} jours`, `In ${days} days`, `Dentro de ${days} días`) : days ? T('Demain', 'Tomorrow', 'Mañana') : time >= '17' ? T('Ce soir', 'Tonight', 'Esta noche') : T('Aujourd’hui', 'Today', 'Hoy');
  return { kicker: days ? T('Prochaine manche', 'Next round', 'Próxima jornada') : when, title: days ? cap(fmtDay(n.date)) : round,
    sub: days ? `${season.name}, ${round.toLowerCase()}${ofPlanned(season)}` : `${season.name}, ${fmtDay(n.date)}`, facts: formatFacts(n.t ? openedOr(n.t.id) : season.template || roundSource(season)),
    felt: hour ? [when, esc(hour), round + ofPlanned(season)] : [round + ofPlanned(season), `<span class="nom">${when}</span>`, ''],
    ...(n.t ? { id: n.t.id, go: ['players', T('Inscrire les joueurs', 'Register the players', 'Inscribir a los jugadores')] } : { season: season.id, go: ['night', T('Préparer la manche', 'Prepare the round', 'Preparar la jornada')] }) };
}
/* La table de l'accueil : plusieurs écrans qui défilent. Le classement et les statistiques restent cachés entre la fin de la dernière manche et la révélation du champion */
let homeStats = [], homeStatI = 0, homeFeltTimer = 0;
const slideInner = ([a, b, c]) => `<span>${a}</span><b>${b}</b><span>${c}</span>`;
function homeStatList({ list, done }) {
  const out = [], and = T(' et ', ' and ', ' y '), nom = ps => { const t = ps.map(p => p.name).join(and); return `<span class="nom${t.length > 12 ? ' long' : ''}">${esc(t)}</span>`; };
  const best = k => { const m = Math.max(0, ...list.map(p => p[k])); const w = list.filter(p => p[k] === m); return m > 0 && w.length <= 2 ? { m, w } : null; };
  const win = done.map(t => (list.find(p => p.history.some(x => x.tid === t.id && x.place === 1)) || {}).key), end = win[win.length - 1];
  let k = 0; while (end && win[win.length - 1 - k] === end) k++;
  if (k >= 2) out.push([T('Série en cours', 'Current streak', 'Racha actual'), nom([list.find(p => p.key === end)]), T(`${k} victoires de suite`, `${k} wins in a row`, `${k} victorias seguidas`)]);
  const ko = best('kos'), w = best('wins');
  if (ko) out.push([T('Le plus de KO', 'Most KOs', 'Más KO'), nom(ko.w), T(`${ko.m} KO cette saison`, `${ko.m} KOs this season`, `${ko.m} KO esta temporada`)]);
  if (w && w.m >= 2) out.push([T('Le plus de victoires', 'Most wins', 'Más victorias'), nom(w.w), T(`${w.m} victoires cette saison`, `${w.m} wins this season`, `${w.m} victorias esta temporada`)]);
  if (done.length >= 2) { const n = done.map(t => t.entrants.length); out.push([T('Affluence moyenne', 'Average turnout', 'Asistencia media'), T(`${Math.round(n.reduce((a, b) => a + b, 0) / n.length)} joueurs`, `${Math.round(n.reduce((a, b) => a + b, 0) / n.length)} players`, `${Math.round(n.reduce((a, b) => a + b, 0) / n.length)} jugadores`), T(`par manche, ${Math.max(...n)} au record`, `per round, ${Math.max(...n)} at most`, `por jornada, ${Math.max(...n)} como máximo`)]); }
  return out;
}
function homeFelt(first, lw, r) {
  const slides = [first, first !== lw && lw].filter(Boolean).map(x => `<div class="sl">${slideInner(x)}</div>`);
  homeStats = [];
  if (r && !champSecret(r.s) && r.st.done.length) {
    const { list } = r.st, rows = list.filter(p => p.rank <= 3).slice(0, 3);
    if (rows.length > 1) slides.push(`<div class="sl pod"><span>${r.s.closed ? T('Podium final de ', 'Final podium of ', 'Podio final de ') : T('Podium de ', 'Podium of ', 'Podio de ')}${esc(r.s.name)}</span><ol>${rows.map(p => `<li><i>${p.rank}</i><b>${esc(p.name)}</b><em>${ptsTxt(p.points)}</em></li>`).join('')}</ol></div>`);
    homeStats = homeStatList(r.st);
    if (homeStats.length) slides.push(`<div class="sl sl-stat">${slideInner(homeStats[homeStatI % homeStats.length])}</div>`);
  }
  if (!slides.length) return '';
  slides[0] = slides[0].replace('class="sl', 'class="sl on');
  return slides.join('') + (slides.length > 1 ? `<div class="a-dots">${slides.map((_, k) => `<button type="button" aria-label="${T(`Écran ${k + 1} sur ${slides.length}`, `Screen ${k + 1} of ${slides.length}`, `Pantalla ${k + 1} de ${slides.length}`)}" aria-current="${k === 0}"></button>`).join('')}</div>` : '');
}
/* Défile toutes les 6 s ; s'arrête au survol, au toucher (12 s) et si les animations sont réduites (les points restent cliquables) */
function startHomeFelt() {
  clearInterval(homeFeltTimer);
  const el = $('#homeHero .a-felt'), sl = el ? [...el.querySelectorAll('.sl')] : [];
  if (sl.length < 2) return;
  const dots = [...el.querySelectorAll('.a-dots button')];
  let i = 0, hold = 0, over = false;
  const go = k => {
    if (k === 0 && i && homeStats.length) { homeStatI++; const st = el.querySelector(".sl-stat"); if (st) st.innerHTML = slideInner(homeStats[homeStatI % homeStats.length]); }   // une autre statistique à chaque tour
    i = k; sl.forEach((x, n) => x.classList.toggle('on', n === k)); dots.forEach((d, n) => d.setAttribute('aria-current', n === k));
  };
  const tbl = el.closest('.a-table');
  dots.forEach((d, n) => d.addEventListener('click', () => { hold = Date.now() + 12000; go(n); }));
  tbl.addEventListener('pointerenter', () => { over = true; }); tbl.addEventListener('pointerleave', () => { over = false; });
  tbl.addEventListener('pointerdown', () => { hold = Date.now() + 12000; });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) homeFeltTimer = setInterval(() => { if (!over && !document.hidden && Date.now() > hold && activeTab === 'home') go((i + 1) % sl.length); }, 6000);
}
function homeHtml(all) {
  const link = (act, txt, more = '') => `<button type="button" class="m-lien" data-home="${act}"${more}>${txt}</button>`;
  const page = (left, felt) => `<section class="a-haut"><div class="a-g">${left}</div><div class="a-table">${tableSvg()}<div class="a-felt">${felt}</div></div></section>`;
  const logo = '<img class="a-logo" src="itm.svg?v=3" alt="ITM">';
  if (!all.length && !clubMode) return page(`<h1>${T('Bienvenue sur ITM', 'Welcome to ITM', 'Bienvenido a ITM')}</h1><p class="a-d">${T('Quel genre de tournois organisez-vous ?', 'What kind of tournaments do you run?', '¿Qué tipo de torneos organiza?')}</p>
    <div class="a-choix"><button type="button" data-club="free"><b>${T('Tournois à lots', 'Prize tournaments', 'Torneos con premios')}</b><span>${T('Entrée gratuite, on joue des lots : bars, associations, ligues.', 'Free entry, played for prizes: bars, associations, leagues.', 'Entrada gratuita, se juegan premios: bares, asociaciones, ligas.')}</span></button>
    <button type="button" data-club="money"><b>${T('Tournois avec argent', 'Money tournaments', 'Torneos con dinero')}</b><span>${T('Buy-in, prizepool et gains : parties entre amis, clubs.', 'Buy-in, prize pool and payouts: home games, clubs.', 'Buy-in, bote y premios: partidas entre amigos, clubes.')}</span></button></div>
    <p class="a-petit">${T('Ce choix se change dans les Réglages.', 'You can change this in Settings.', 'Se puede cambiar en Ajustes.')} ${accountLink()}</p>`, logo);

  const res = all.find(m => m.status === 'live') || all.find(m => m.status === 'new' && m.entries > 0), t = res && openedOr(res.id);
  const seasons = readSeasons(), lives = allGroupIds().flatMap(g => activeSeasons(seasons, g));
  const byDate = l => l.filter(x => x.n).sort((a, b) => (a.n.date + ((a.season.schedule || {}).time || '')).localeCompare(b.n.date + ((b.season.schedule || {}).time || '')));
  const nights = byDate(lives.map(season => ({ season, n: nextNight(season, t ? res.id : '') })));
  if (!all.length && !nights.length) return page(`<h1>${T('Votre premier tournoi', 'Your first tournament', 'Su primer torneo')}</h1>
    <ol class="a-pas"><li><b>${T('Choisissez un format', 'Choose a format', 'Elija un formato')}</b><span>${T('ou gardez les réglages par défaut', 'or keep the default settings', 'o conserve los ajustes por defecto')}</span></li>
    <li><b>${T('Inscrivez les joueurs', 'Register the players', 'Inscriba a los jugadores')}</b><span>${T('ITM tire les places et retient les noms', 'ITM draws the seats and remembers the names', 'ITM sortea los asientos y recuerda los nombres')}</span></li>
    <li><b>${T('Lancez l’horloge', 'Start the clock', 'Inicie el reloj')}</b><span>${T('et affichez-la sur la télé', 'and show it on the TV', 'y muéstrelo en la tele')}</span></li></ol>
    <div class="a-act"><button type="button" class="btn primary" data-home="new">${NEW_TITLE()}</button></div>
    <p class="a-petit">${accountLink()}${T('Une sauvegarde ITM ?', 'An ITM backup?', '¿Una copia de ITM?')} ${link('import', T('Importer un fichier', 'Import a file', 'Importar un archivo'))}</p>`, logo);

  const done = all.filter(m => m.status === 'done').sort((a, b) => playedDay(b).localeCompare(playedDay(a)) || b.createdAt - a.createdAt), last = done[0];
  const lw = last && last.winner ? [T('Dernier vainqueur', 'Last winner', 'Último ganador'), `<span class="nom${last.winner.length > 12 ? ' long' : ''}">${esc(last.winner)}</span>`, esc(`${undatedName(last)}, ${shortDay(playedDay(last))}`)] : null;
  // Classement de chaque saison en cours (à défaut, de la dernière ouverte)
  const ranks = (lives.length ? lives : [seasons.find(s => s.id === currentSeasonId) || seasons[0]].filter(Boolean)).map(s => { const st = seasonStandings(s); return { s, st, list: st.list.slice(0, 7) }; }).filter(x => x.list.length);
  const r = ranks.find(x => x.s.id === homeSeason) || ranks[0], sName = s => (hasGroups() ? groupName(s.groupId || '') + ' · ' : '') + s.name + (s.closed ? `, ${T('terminée', 'ended', 'terminada')}` : '');
  const h = t ? homeTournament(res, t) : nights.length ? homeNight(nights[0])
    : { kicker: T('Aucun tournoi prévu', 'No tournament planned', 'Ningún torneo previsto'), title: T('On rejoue quand ?', 'When do we play next?', '¿Cuándo jugamos?'),
      sub: T('Partez d’un modèle, ou reprenez les réglages du dernier tournoi.', 'Start from a template, or reuse the last tournament’s settings.', 'Parta de una plantilla, o retome los ajustes del último torneo.'), facts: [], go: ['new', NEW_TITLE()],
      felt: lw };
  homeLive = h.live || null;
  const btn = ([act, txt], cls) => `<button type="button" class="btn ${cls}" data-home="${act}" data-id="${h.id || ''}" data-season="${h.season || ''}">${txt}</button>`;
  const top = page(`<p class="a-k">${h.kicker}</p><h1>${esc(h.title)}</h1><p class="a-d">${esc(h.sub)}</p>
    ${h.facts.length ? `<dl class="a-f">${h.facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
    <div class="a-act">${btn(h.go, 'primary')}${h.go2 ? btn(h.go2, 'ghost') : ''}</div>`, h.live ? '' : homeFelt(h.felt, lw, r) || logo);

  // À venir : les autres tournois pas terminés, puis la prochaine date de chaque saison
  const row = (attrs, a, b, c) => `<button type="button" class="a-l" ${attrs}><span>${esc(a)}</span><b>${esc(b)}</b><em>${esc(c)}</em></button>`;
  const coming = t || !nights.length ? nights : byDate([...nights.slice(1), { season: nights[0].season, n: nextNight(nights[0].season, '', nights[0].n.date) }]), today = isoDay(new Date());
  const others = all.filter(m => m.status !== 'done' && m !== res && !nights.some(x => x.n.t && x.n.t.id === m.id)).slice(0, 3);
  const next = others.map(m => row(`data-home="${m.status === 'new' ? 'players' : 'open'}" data-id="${m.id}"`, shortDay(playedDay(m)), undatedName(m), m.status === 'live' ? T('En cours', 'In progress', 'En curso') : T('Pas commencé', 'Not started', 'Sin empezar')))
    .concat(coming.map(({ season, n }) => row(n.t ? `data-home="${n.t.status === 'live' ? 'open' : 'players'}" data-id="${n.t.id}"` : `data-home="${n.date === today ? 'night' : 'season'}" data-id="${season.id}" data-season="${season.id}"`,
      shortDay(n.date), lives.length > 1 ? `${season.name}, ${roundWord().toLowerCase()} ${n.n}` : `${roundWord()} ${n.n}`, fmtHour((season.schedule || {}).time)))).join('');
  const results = done.slice(0, 4).map(m => row(`data-home="open" data-id="${m.id}"`, shortDay(playedDay(m)), undatedName(m), m.winner || '')).join('');
  const left = !r ? '' : `<section><header>${ranks.length > 1 ? `<div class="m-ong">${ranks.map(x => `<button type="button" data-home="rank" data-id="${x.s.id}" aria-pressed="${x === r}">${esc(sName(x.s))}</button>`).join('')}</div>` : `<h2>${esc(sName(r.s))}</h2>`}${link('season', T('Classement', 'Standings', 'Clasificación'), ` data-id="${r.s.id}"`)}</header>
    ${r.list.map(p => `<button type="button" class="a-l a-c" data-home="profile" data-id="${esc(p.key)}" data-season="${r.s.id}"><span>${p.rank}</span><b>${esc(p.name)}</b><em>${ptsTxt(p.points)}</em></button>`).join('')}</section>`;
  const right = next || results ? `<section>${next ? `<header><h2>${others.length ? T('En cours et à venir', 'In progress and upcoming', 'En curso y próximos') : T('À venir', 'Upcoming', 'Próximos')}</h2></header>${next}` : ''}
    ${results ? `<header class="${next ? 'a-sep' : ''}"><h2>${T('Derniers résultats', 'Latest results', 'Últimos resultados')}</h2>${link('all', T('Tous les tournois', 'All tournaments', 'Todos los torneos'))}</header>${results}` : ''}</section>` : '';
  return top + (left || right ? `<div class="a-bas">${left}${right}</div>` : '');
}
function renderHome() {
  seasonTick();
  homeLive = null;
  const el = $('#homeHero');
  el.innerHTML = homeHtml(readIndex().sort((a, b) => b.updatedAt - a.updatedAt));
  $('#btnNew').hidden = !!$('[data-home="new"], [data-club]', el);   // l'écran porte déjà ce bouton en grand
  renderHomeClock();
  startHomeFelt();
}
/* Le chrono de l'accueil, rafraîchi avec l'horloge */
function renderHomeClock() {
  if (!homeLive) return;
  const t = homeLive.id === S.id && !ghost ? S : homeLive;
  const c = clockAt(t), lv = c.it && c.it.type === 'level', b = lv ? c.it : c.nextLevel;
  put($('#homeHero .a-felt'), `<span>${lv ? `${T('Niveau', 'Level', 'Nivel')} ${c.level}` : T('Pause', 'Break', 'Pausa')}</span><b class="${t.clock.running ? '' : 'stop'}">${fmtTime(c.left)}</b><span>${b ? `<em>${fmtBlind(b.sb)} / ${fmtBlind(b.bb)}</em>` : ''}</span>`);
  put($('#homeBreak'), c.toBreak == null ? '—' : c.toBreak ? fmtMin(Math.ceil(c.toBreak / 60000)) : T('en cours', 'now', 'ahora'));
  drawRing($('#homeHero .a-table g'), ringState(itemMs(c.it), c.left, lv));
}

/* ---------- Ajouter, importer et exporter des joueurs (noms et pseudos uniquement) ---------- */
const cleanName = s => String(s).trim().replace(/\s+/g, ' ').slice(0, 80);
const NAME_MAX = 20;   // nouveaux pseudos seulement : les noms déjà enregistrés restent entiers
const shortPseudo = n => [...n].slice(0, NAME_MAX).join('').trim();
const notAName = s => /\S+@\S+\.\S+/.test(s) || /^\+?[\d .()-]{6,}$/.test(s);   // e-mail ou téléphone : jamais gardé
/* Une ligne CSV → ses cases (guillemets compris). Un retour à la ligne à l'intérieur d'une case n'est pas géré : un nom n'en contient pas */
function csvCells(line, sep) {
  const out = ['']; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' && (q || !out[out.length - 1])) { if (q && line[i + 1] === '"') { out[out.length - 1] += '"'; i++; } else q = !q; }
    else if (c === sep && !q) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map(x => x.trim());
}
/* Liste collée (un nom par ligne) ou fichier CSV → noms. Dans un tableau, seules les colonnes de nom sont lues */
function parseNames(text, isFile = false) {
  const lines = String(text).split(/\r\n?|\n/).filter(l => l.trim());
  const first = lines[0] || '';
  const sep = first.includes('\t') ? '\t' : first.includes(';') ? ';' : isFile && first.includes(',') ? ',' : '\n';
  const rows = lines.map(l => csvCells(l, sep));
  const head = (rows[0] || []).map(h => h.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
  const col = re => head.findIndex(h => re.test(h));
  const nick = col(/^(pseudo|surnom|nickname|apodo)$/), fn = col(/^(prenom|first ?name)$/), ln = col(/^(nom|nom de famille|last ?name|apellidos?|name|nombre)$/), who = col(/^(joueur|player|jugador|nom complet)$/);
  const headed = [nick, fn, ln, who].some(i => i >= 0);
  const names = []; let skipped = 0;
  (headed ? rows.slice(1) : rows).forEach(r => {
    const at = i => (i >= 0 && r[i]) || '';
    const raw = !headed ? r[0] : at(nick) || at(who) || [at(fn), at(ln)].filter(Boolean).join(' ');
    const n = cleanName(String(raw || '').replace(/^'(?=[=+\-@])/, ''));
    if (!n) return;
    if (notAName(n)) skipped++; else names.push(n);
  });
  return { names, skipped };
}
/* Doublon = même nom aux majuscules et espaces près (comme à l'inscription) */
function planImport(names, known = DB) {
  const seen = new Set(known.map(p => p.name.toLowerCase())), add = [], dup = [];
  let cut = 0;
  names.forEach(n => {
    // comparé entier d'abord : un joueur au nom long déjà enregistré n'est pas recréé en version courte
    const s = shortPseudo(n), k = s.toLowerCase();
    if (seen.has(n.toLowerCase()) || seen.has(k)) return dup.push(n);
    seen.add(k); add.push(s); if (s !== n) cut++;
  });
  return { add, dup, cut };
}
function addPlayers(names) {
  names.forEach(name => DB.push({ id: uid(), name }));
  DB.sort((a, b) => a.name.localeCompare(b.name, 'fr')); saveDB();
  clubPlayerGroup = 'all'; $('#cpName').value = '';   // sinon le nouveau venu resterait caché par un filtre
  renderClubPlayers(); renderPlayers();
}
/* Excel enregistre souvent les CSV dans l'ancien codage Windows : sans ceci les accents sont illisibles */
function decodeText(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);   // nos propres exports
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
/* Le « ' » empêche Excel d'exécuter un nom commençant par = + - @ comme une formule ; il est retiré à l'import */
const csvName = n => { const t = /^[=+\-@]/.test(n) ? "'" + n : n; return /[;,"]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
function exportPlayers() {
  if (!DB.length) return toast(T('Aucun joueur à exporter', 'No players to export', 'No hay jugadores para exportar'));
  downloadText(`${safeName(T('Joueurs', 'Players', 'Jugadores'))}.csv`, [T('Nom', 'Name', 'Nombre'), ...DB.map(p => csvName(p.name))].join('\r\n'));
  toast(T(`${DB.length} noms téléchargés : le fichier s’ouvre avec Excel`, `${DB.length} names downloaded: open the file with Excel`, `${DB.length} nombres descargados: abra el archivo con Excel`));
}
function openImport() {
  const { ov, close } = qqModal('import-box', `<h3>${T('Importer des joueurs', 'Import players', 'Importar jugadores')}</h3>
    <p class="help">${T('Collez un nom ou pseudo par ligne, ou choisissez un fichier CSV. Seuls les noms sont gardés.', 'Paste one name or nickname per line, or choose a CSV file. Only names are kept.', 'Pegue un nombre o apodo por línea, o elija un archivo CSV. Solo se guardan los nombres.')}</p>
    <textarea id="impText" rows="9" aria-label="${T('Noms, un par ligne', 'Names, one per line', 'Nombres, uno por línea')}"></textarea>
    <label class="btn small-btn imp-file">${T('Choisir un fichier CSV', 'Choose a CSV file', 'Elegir un archivo CSV')}<input type="file" accept=".csv,.txt,text/csv,text/plain" class="sr-only"></label>
    <p class="help" id="impInfo" aria-live="polite"></p>
    <div class="modal-actions"><button type="button" class="btn ghost" data-close>${T('Annuler', 'Cancel', 'Cancelar')}</button><button type="button" class="btn primary" id="impOk"></button></div>`);
  const area = $('#impText', ov), info = $('#impInfo', ov), ok = $('#impOk', ov);
  let plan = { add: [], dup: [] }, fileSkipped = 0, error = '';
  const update = () => {
    const r = parseNames(area.value), skipped = r.skipped + fileSkipped, n = (plan = planImport(r.names)).add.length, d = plan.dup.length;
    const list = plan.dup.slice(0, 10).join(', ') + (d > 10 ? '…' : '');
    info.textContent = error || [r.names.length ? T(`À ajouter : ${n}`, `To add: ${n}`, `Por añadir: ${n}`) : '',
      plan.cut ? T(`Noms raccourcis à ${NAME_MAX} caractères : ${plan.cut}`, `Names shortened to ${NAME_MAX} characters: ${plan.cut}`, `Nombres acortados a ${NAME_MAX} caracteres: ${plan.cut}`) : '',
      d ? T(`Doublons ignorés : ${d} (${list})`, `Duplicates skipped: ${d} (${list})`, `Duplicados ignorados: ${d} (${list})`) : '',
      skipped ? T(`Lignes ignorées (e-mail ou téléphone) : ${skipped}`, `Lines skipped (email or phone): ${skipped}`, `Líneas ignoradas (correo o teléfono): ${skipped}`) : ''].filter(Boolean).join(' · ');
    ok.textContent = T('Ajouter', 'Add', 'Añadir') + (n ? ` (${n})` : '');
    ok.disabled = !n;
  };
  area.addEventListener('input', () => { error = ''; fileSkipped = 0; update(); });
  $('input[type=file]', ov).addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    const text = f.size <= 1e6 ? decodeText(await f.arrayBuffer()) : '\0';
    e.target.value = '';
    if (text.includes('\0')) { error = T('Fichier illisible : enregistrez votre tableau au format CSV (moins de 1 Mo).', 'Unreadable file: save your sheet as CSV (under 1 MB).', 'Archivo ilegible: guarde su hoja en formato CSV (menos de 1 MB).'); return update(); }
    const r = parseNames(text, true);
    error = ''; fileSkipped = r.skipped; area.value = r.names.join('\n'); update();
  });
  ok.addEventListener('click', () => {
    const n = plan.add.length, d = plan.dup.length;
    addPlayers(plan.add); close();
    toast(T(`Joueurs ajoutés : ${n}${d ? `, doublons ignorés : ${d}` : ''}`, `Players added: ${n}${d ? `, duplicates skipped: ${d}` : ''}`, `Jugadores añadidos: ${n}${d ? `, duplicados ignorados: ${d}` : ''}`));
  });
  update(); area.focus();
}
function initClubPlayerTools() {
  const form = $('#cpAdd'); if (!form) return;
  const label = T('Chercher ou ajouter', 'Search or add', 'Buscar o añadir');
  form.innerHTML = `<input type="text" id="cpName" maxlength="${NAME_MAX}" autocomplete="off" placeholder="${label}" aria-label="${label}"><button class="btn ghost" id="cpAddBtn">${T('Ajouter', 'Add', 'Añadir')}</button>`;
  $('#cpName').addEventListener('input', renderClubPlayers);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('#cpName'), name = cleanName(inp.value); if (!name) return inp.focus();
    if (!planImport([name]).add.length) { inp.select(); return toast(T(`${name} est déjà dans la liste`, `${name} is already in the list`, `${name} ya está en la lista`)); }
    inp.value = ''; addPlayers([name]); inp.focus();
    toast(T(`${name} ajouté`, `${name} added`, `${name} añadido`));
  });
}
/* Menu « ⋯ » des listes du club : posé dans la page affichée, pour que ses clics arrivent à elle */
function openRowMenu(button, items) {
  const m = $('#rowMenu'), r = button.getBoundingClientRect();
  button.closest('.tab').append(m);
  m.innerHTML = items.map(([attrs, label], i) => `<button type="button" ${attrs} ${i ? '' : 'autofocus'}>${label}</button>`).join('');
  m.showPopover();
  m.style.left = Math.max(8, r.right - m.offsetWidth) + 'px';
  m.style.top = (r.bottom + m.offsetHeight + 8 > innerHeight ? r.top - m.offsetHeight - 4 : r.bottom + 4) + 'px';
}

/* Club : liste des joueurs enregistrés avec leur bilan */
let clubPlayerGroup = 'all';   // filtre de la page Joueurs quand il y a des groupes
const groupHelp = () => T('Un groupe est un cercle de joueurs qui a son propre classement, par exemple « Famille » et « Collègues ».\nVous choisissez le groupe d’une saison ou d’un tournoi (onglet Structure) : les joueurs qui y participent apparaissent alors dans ce groupe.',
  'A group is a circle of players with its own ranking, for example “Family” and “Colleagues”.\nYou choose the group of a season or a tournament (Structure tab): the players who take part then appear in that group.',
  'Un grupo es un círculo de jugadores con su propia clasificación, por ejemplo «Familia» y «Compañeros».\nElija el grupo de una temporada o de un torneo (pestaña Structure): los jugadores que participan aparecen entonces en ese grupo.');
let cpSort = { key: 'played', dir: -1 };
/* « Places payées » : nombre ; « % payé » : places payées sur les seuls tournois à gains ou à lots (comme la fiche joueur). Sans tournoi terminé, pas de moyenne, de taux ni de bilan : ces joueurs restent en bas dans les deux sens */
function sortClubRows(rows, key, dir) {
  const ratio = { avg: st => st.sumPlace / st.played, pay: st => (st.withPrize ? st.itm / st.withPrize : null), net: st => st.won - st.spent }[key];
  const val = ({ st }) => (!ratio ? st[key] : st.played ? ratio(st) : null);
  const byName = (a, b) => a.p.name.localeCompare(b.p.name, 'fr');
  return rows.sort((a, b) => {
    if (key === 'name') return byName(a, b) * dir;
    const x = val(a), y = val(b);
    return (x === null) - (y === null) || (x - y) * dir || b.st.wins - a.st.wins || byName(a, b);
  });
}
const clubProfileScope = () => (clubPlayerGroup === 'all' ? '' : 'g:' + clubPlayerGroup);
function renderClubPlayers() {
  const el = $('#clubPlayers'), inp = $('#cpName'); if (!el || !inp) return;
  const raw = cleanName(inp.value), q = raw.toLowerCase(), isNew = !!raw && !DB.some(p => p.name.toLowerCase() === q);
  $('#cpAddBtn').className = 'btn ' + (isNew ? 'primary' : 'ghost');   // doré seulement s'il y a quelqu'un à ajouter
  $('#cpCount').textContent = DB.length ? T(`${DB.length} joueur${DB.length > 1 ? 's' : ''} dans la liste. Cliquez sur un nom pour ouvrir sa fiche.`, `${DB.length} player${DB.length > 1 ? 's' : ''} in the list. Click a name to see their results.`, `Jugadores en la lista: ${DB.length}. Haga clic en un nombre para ver su ficha.`)
    : T('Aucun joueur dans la liste.', 'No players in the list.', 'Ningún jugador en la lista.');
  const list = allTournaments(), money = !freeClub();
  if (!hasGroups() || (clubPlayerGroup !== 'all' && !allGroupIds().includes(clubPlayerGroup))) clubPlayerGroup = 'all';
  const fg = clubPlayerGroup, chips = $('#cpGroups');
  chips.hidden = !hasGroups();
  chips.innerHTML = [['all', T('Tous', 'All', 'Todos')], ...allGroupIds().map(g => [g, groupName(g)])]
    .map(([g, l]) => `<button type="button" class="gchip ${g === fg ? 'on' : ''}" data-cpg="${g}">${esc(l)}</button>`).join('');
  if (!money && (cpSort.key === 'pay' || cpSort.key === 'itm' || cpSort.key === 'net')) cpSort = { key: 'played', dir: -1 };
  const rows = sortClubRows(DB.filter(p => !q || p.name.toLowerCase().includes(q)).map(p => ({ p, st: playerStats(p.id, clubProfileScope(), list) }))
    .filter(r => fg === 'all' || r.st.played || r.st.live), cpSort.key, cpSort.dir);
  if (!rows.length) {
    el.innerHTML = `<div class="lobby-empty">${isNew ? T(`Personne ne s’appelle « ${esc(raw)} ». Appuyez sur Ajouter pour l’inscrire dans la liste.`, `Nobody is called “${esc(raw)}”. Press Add to put them in the list.`, `Nadie se llama «${esc(raw)}». Pulse Añadir para ponerlo en la lista.`)
      : fg !== 'all' && !q ? T('Aucun joueur n’a encore joué dans ce groupe.<br>Un joueur apparaît ici dès qu’il participe à un tournoi de ce groupe. Les autres sont sous « Tous ».', 'No player has played in this group yet.<br>A player appears here after joining a tournament of this group. The others are under “All”.', 'Ningún jugador ha jugado aún en este grupo.<br>Un jugador aparece aquí cuando participa en un torneo del grupo. Los demás están en «Todos».')
        : DB.length ? 'Aucun joueur ne correspond à la recherche.' : T('Aucun joueur enregistré pour l’instant.<br>Tapez un nom ci-dessus, importez une liste (bouton ⋯), ou inscrivez des joueurs dans un tournoi.', 'No players yet.<br>Type a name above, import a list (⋯ button), or register players in a tournament.', 'Aún no hay jugadores.<br>Escriba un nombre arriba, importe una lista (botón ⋯) o inscriba jugadores en un torneo.')}</div>`;
    return;
  }
  const cols = [['name', 'Joueur', ''], ['played', 'Tournois', 'right'], ['wins', 'Victoires', 'right'], ['podiums', 'Podiums', 'right pc'],
    ...(money ? [['itm', 'Places payées', 'right pc'], ['pay', '% payé', 'right pc'], ['net', 'Bilan', 'right']] : []), ['avg', 'Place moyenne', 'right pc moy'], ['kos', 'KO', money ? 'right pc' : 'right']];
  const cell = (v, cls = '') => `<td class="n right ${v ? '' : 'z'} ${cls}">${v || '–'}</td>`;
  el.innerHTML = `<table class="club-list"><thead><tr>${cols.map(([k, l, c]) => `<th class="${c}" ${cpSort.key === k ? `aria-sort="${cpSort.dir < 0 ? 'descending' : 'ascending'}"` : ''}><button type="button" data-cpsort="${k}">${l}</button></th>`).join('')}
      <th class="right pc" title="La plus récente est à droite">5 dernières places</th><th></th></tr></thead><tbody>
    ${rows.map(({ p, st }) => {
      const net = st.won - st.spent;
      const last = st.history.slice(0, 5).reverse().map(x => `<i class="${x.place === 1 ? 'v' : x.place <= 3 ? 'p' : ''}">${x.place}</i>`).join('');
      return `<tr data-profile="${p.id}">
        <td><button type="button" class="nm" data-cp="open" data-id="${p.id}">${esc(p.name)}</button>${st.live ? ' <span class="muted">· en jeu</span>' : ''}${last ? `<small class="der tel" aria-label="Dernières places">${last}</small>` : ''}</td>
        ${cell(st.played)}${cell(st.wins)}${cell(st.podiums, 'pc')}
        ${money ? `${cell(st.itm, 'pc')}${st.withPrize ? `<td class="n right pc" title="${st.itm} sur ${st.withPrize} tournoi${st.withPrize > 1 ? 's' : ''} à gains">${Math.round((st.itm / st.withPrize) * 100)} %</td>` : cell('', 'pc')}<td class="n right ${net > 0 ? 'pos' : 'z'}">${st.played ? (net > 0 ? '+' : net < 0 ? '−' : '') + fmtMoney(Math.abs(net)) : '–'}</td>` : ''}
        ${cell(st.played ? (st.sumPlace / st.played).toFixed(1).replace('.', ',') : '', 'pc moy')}${cell(st.kos, money ? 'pc' : '')}
        <td class="der right pc">${last}</td>
        <td class="right"><button type="button" class="row-dots" data-cp="menu" data-id="${p.id}" aria-label="Actions sur ${esc(p.name)}">⋯</button></td></tr>`;
    }).join('')}</tbody></table>`;
}

const emptyState = (lines, button) => `<div class="lobby-empty">${lines.map(l => `<p>${l}</p>`).join('')}${button}</div>`;
const capFirst = s => s.charAt(0).toUpperCase() + s.slice(1);
function renderLobby() {
  const q = $('#lobbySearch').value.trim().toLowerCase();
  const all = readIndex().sort((a, b) => b.updatedAt - a.updatedAt);
  const seasonNames = Object.fromEntries(readSeasons().map(s => [s.id, s.name]));
  const seasonOf = m => seasonNames[m.seasonId] || '';
  const list = all.filter(m => !q || [m.name, seasonOf(m), m.winner || ''].join(' ').toLowerCase().includes(q));
  $('#lobbySearch').hidden = !all.length;
  if (!list.length) {
    $('#lobbyList').innerHTML = all.length ? '<div class="lobby-empty plain">Aucun tournoi ne correspond à la recherche.</div>'
      : emptyState([T('Aucun tournoi pour l’instant.', 'No tournament yet.', 'Ningún torneo por ahora.'),
        T('Un tournoi réunit l’horloge, les blindes, les joueurs, les tables et les gains.', 'A tournament brings together the clock, blinds, players, tables and prizes.', 'Un torneo reúne el reloj, las ciegas, los jugadores, las mesas y los premios.'),
        T('Il s’enregistre tout seul : vous le retrouverez ici, en cours puis terminé.', 'It saves itself: you will find it here, in progress and then finished.', 'Se guarda solo: lo encontrará aquí, en curso y después terminado.')],
        `<button type="button" class="btn primary" data-lnew>＋ ${T('Créer mon premier tournoi', 'Create my first tournament', 'Crear mi primer torneo')}</button>`);
    return;
  }
  const money = !freeClub();
  const prize = m => (m.freeroll ? 'Freeroll' : fmtMoney(Math.round((m.pool || 0) * 100)));
  const dots = m => `<button type="button" class="row-dots" data-lob="menu" aria-label="Actions sur ${esc(m.name)}">⋯</button>`;
  const live = list.filter(m => m.status === 'live').sort((a, b) => (b.id === S.id) - (a.id === S.id));   // le tournoi ouvert passe devant
  const ready = list.filter(m => m.status === 'new');
  const done = list.filter(m => m.status === 'done').sort((a, b) => playedDay(b).localeCompare(playedDay(a)) || b.createdAt - a.createdAt);
  // Le tournoi en cours, en grand
  const hero = m => {
    const t = m.id === S.id ? S : readTournament(m.id); if (!t) return '';
    const now = metaOf(t), it = t.structure[t.clock.index];
    const stat = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    return `<div data-id="${m.id}"><div class="une"><div><h3><button type="button" data-lob="open">${esc(undatedName(m))}</button></h3>
        <p>${esc(capFirst([seasonOf(m), fmtDay(playedDay(m))].filter(Boolean).join(', ')))}. Tournoi en cours.</p></div>
        <div class="go"><button type="button" class="btn primary" data-lob="open">Reprendre le tournoi</button>${dots(m)}</div></div>
      <dl class="une-chif">${now.entries ? stat('joueurs en jeu', `${now.active} <small>sur ${now.entries}</small>`) : ''}${!it ? '' : it.type === 'pause' ? stat('en ce moment', 'Pause') : stat('niveau ' + now.level, `${fmtChips(it.sb)} / ${fmtChips(it.bb)}`)}${money && !now.freeroll ? stat('prizepool', prize(now)) : ''}</dl></div>`;
  };
  const section = (title, items, sub, gold) => (items.length ? `<h3 class="club-sub">${title}</h3><table class="club-list"><tbody>${items.map((m, i) => `<tr data-id="${m.id}">
      <td><button type="button" class="nm" data-lob="open">${esc(m.name)}</button><small>${esc(capFirst([seasonOf(m), ...sub(m)].filter(Boolean).join(', ')))}</small></td>
      <td class="right go-cell"><button type="button" class="btn ${gold && !i ? 'primary' : ''}" data-lob="open">Ouvrir</button></td><td class="right">${dots(m)}</td></tr>`).join('')}</tbody></table>` : '');
  // Terminés : un journal par mois, daté du jour joué
  const journal = !done.length ? '' : `<table class="club-list journal"><thead class="pc"><tr><th>Joué le</th><th>Tournoi</th><th>Saison</th><th>Vainqueur</th><th class="right">Joueurs</th>${money ? '<th class="right">Prizepool</th>' : ''}<th></th></tr></thead>${
    [...new Set(done.map(m => playedDay(m).slice(0, 7)))].map(month => `<tbody><tr class="mois"><th colspan="${money ? 7 : 6}" scope="rowgroup">${capFirst(dayDate(month + '-01').toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' }))}</th></tr>${
      done.filter(m => playedDay(m).startsWith(month)).map(m => `<tr data-id="${m.id}">
        <td class="jour"><b>${dayDate(playedDay(m)).getDate()}</b>${dayDate(playedDay(m)).toLocaleDateString(LOCALE, { weekday: 'short' })}</td>
        <td><button type="button" class="nm" data-lob="open">${esc(undatedName(m))}</button><small class="tel">${esc([seasonOf(m), 'vainqueur : ' + m.winner].filter(Boolean).join(', '))}</small></td>
        <td class="muted pc">${esc(seasonOf(m)) || '–'}</td><td class="pc">${esc(m.winner)}</td><td class="n right pc">${m.entries}</td>${money ? `<td class="n right pc">${prize(m)}</td>` : ''}
        <td class="right">${dots(m)}</td></tr>`).join('')}</tbody>`).join('')}</table>`;
  $('#lobbyList').innerHTML = (live.length ? hero(live[0]) : '')
    + section('Aussi en cours', live.slice(1), m => [m.onBreak ? 'pause' : 'niveau ' + m.level, `${m.active} en jeu`])
    + section('Prêts à jouer', ready, m => ['pas commencé', m.entries ? `${m.entries} inscrit${m.entries > 1 ? 's' : ''}` : 'aucun inscrit'], !live.length)
    + journal;
}

/* =========================================================
   Écran TV séparé
   La fenêtre TV (?tv) lit le même stockage : chaque sauvegarde de l'admin
   déclenche un événement « storage » qui la met à jour instantanément.
   ========================================================= */
let tvWin = null;
function openTvWindow() {
  save();
  if (tvWin && !tvWin.closed) { tvWin.focus(); return toast('L\'écran TV est déjà ouvert'); }
  const url = location.href.split('?')[0].split('#')[0] + '?tv=1';
  tvWin = window.open(url, 'itm-tv', 'width=1280,height=760');
  if (!tvWin) return toast('Fenêtre bloquée : autorisez les fenêtres pop-up pour ce site');
  toast('Écran TV ouvert : glissez la fenêtre sur la télé, puis double-cliquez pour le plein écran');
}
function initDisplayMode() {
  document.body.classList.add('display');
  const stage = $('#tvStage'), fit = () => { const k = Math.min(innerWidth / 1920, innerHeight / 1080); stage.style.transform = `translate(${(innerWidth - 1920 * k) / 2}px, ${(innerHeight - 1080 * k) / 2}px) scale(${k})`; };
  $('#board').hidden = true; stage.hidden = false;
  stage.insertBefore($('#clockPanel'), $('#tvLeft'));
  fit(); window.addEventListener('resize', fit);
  showTab('tournoi');
  window.addEventListener('storage', e => {
    if (e.key === 'chipclock.theme') { applyTheme(e.newValue === 'emerald' ? 'emerald' : 'purple'); return; }
    const curId = localStorage.getItem(KEY_CURRENT);
    if (e.key !== KEY_CURRENT && e.key !== tKey(curId)) return;
    const s = readTournament(curId);
    if (!s) return;
    S = s;
    lastTick = Date.now();
    if (S.clock.running) advanceBy(Date.now() - (S.clock.savedAt || Date.now()));
    renderedIndex = -1;
    renderBoard(); renderClock();
  });
  // Plein écran au double-clic ; petit bouton qui apparaît quand on bouge la souris
  document.addEventListener('dblclick', toggleFullscreen);
  let t = null;
  document.addEventListener('mousemove', () => {
    document.body.classList.add('tv-show');
    clearTimeout(t); t = setTimeout(() => document.body.classList.remove('tv-show'), 2500);
  });
  $('#tvFull').addEventListener('click', toggleFullscreen);
}

/* ITM ouvert deux fois (deux onglets, ou l'appli installée + un onglet) : sans ceci, chaque onglet
   réenregistre sa propre version et efface ce que l'autre vient de faire (une élimination, une recave…).
   Règle : l'onglet où l'on travaille (celui qui a le focus) a la main ; l'autre reprend tout ce qui est enregistré. */
/* Remplace le tournoi en mémoire par celui qui vient d'être écrit dans le stockage (autre onglet, ou sauvegarde en ligne), sans recharger la page : l'horloge peut tourner */
function adoptStored(s) {
  const was = S.clock.index; S = s; lastTick = Date.now();
  if (S.clock.running) { silent = true; advanceBy(Math.max(0, Date.now() - (S.clock.savedAt || Date.now()))); silent = false; }   // max(0) : l'heure d'un autre appareil peut avoir quelques secondes d'avance
  hushLevel(was);
  undoStack.length = 0; redoStack.length = 0; updateUndoUI();   // une ancienne photo effacerait les changements reçus
  renderedIndex = -1;
  populateBinds(); refreshData(); renderStructure(); renderPayoutTable(); renderClock(); scheduleClockSounds();
}
/* Appelée par sync.js après avoir écrit des données reprises en ligne */
function applyRemote() {
  try { DB = JSON.parse(localStorage.getItem(KEY_DB)) || []; } catch (e) { DB = []; }
  const s = ghost ? null : readTournament(S.id);
  if (s) adoptStored(s); else { ghost = false; const n = load(); activate(n, false, ghost); if (!CLUB_TABS.includes(activeTab)) showTab('home'); }   // tournoi courant supprimé ailleurs, ou appareil vide : load() remet ghost s'il n'y a rien
  if (CLUB_TABS.includes(activeTab)) showTab(activeTab);
}
/* Appelée par sync.js pendant une saisie : seule l'horloge change, les champs à l'écran ne sont pas touchés. Faux si ce tournoi n'est pas celui ouvert */
function applyRemoteClock(id, clock) {
  if (ghost || S.id !== id) return false;
  const was = S.clock.index; S.clock = { ...clock }; lastTick = Date.now();
  if (S.clock.running) { silent = true; advanceBy(Math.max(0, Date.now() - (S.clock.savedAt || Date.now()))); silent = false; }
  hushLevel(was);
  undoStack.length = 0; redoStack.length = 0; updateUndoUI();
  save(); renderBoard(); renderClock(); scheduleClockSounds();
  return true;
}
function followOtherTabs() {
  window.addEventListener('storage', e => {
    if (document.hasFocus() || !e.newValue) return;
    if (e.key === KEY_DB) { try { DB = JSON.parse(e.newValue) || []; } catch (er) { } if (activeTab === 'club-players') renderClubPlayers(); return; }
    if (e.key !== tKey(S.id)) return;
    const s = readTournament(S.id); if (!s) return;
    adoptStored(s);
  });
}


/* =========================================================
   Bounty : champs, affichages
   ========================================================= */
function renderBountyFields() {
  const on = bountyOn();
  $$('.bounty-only').forEach(el => { el.hidden = !on; });
  document.body.classList.toggle('no-bounty', !on);
  const t = $('#bountyToggle'); if (t) t.checked = on;
  if (on) renderBountyTable();
}
function renderBountyTable() {
  const wrap = $('#bountyWrap');
  if (!wrap) return;
  if (!bountyOn()) { wrap.innerHTML = ''; return; }
  const bs = bountyState(), pko = S.payout.bountyMode === 'pko', st = stats();
  const rows = S.entrants.slice().sort((a, b) => bs.cash[b.id] - bs.cash[a.id] || bs.kos[b.id] - bs.kos[a.id]).map(e => `
    <tr class="${e.eliminated ? 'out' : ''}"><td><b>${esc(e.name)}</b></td><td class="right">${bs.kos[e.id]}</td>
      <td class="money">${fmtMoney(Math.round(bs.cash[e.id] * 100))}</td>
      ${pko ? `<td class="money">${e.eliminated ? '—' : fmtMoney(Math.round(bs.head[e.id] * 100))}</td>` : ''}</tr>`).join('');
  wrap.innerHTML = `
    <div class="toolbar section-gap"><h3 class="inline">Bounties</h3>
      <span class="muted">${pko ? 'Progressif (PKO)' : 'Classique (KO)'} · ${fmtMoney(Math.round(S.payout.bounty * 100))} par tête · total ${fmtMoney(Math.round(st.bounties * 100))}</span></div>
    ${S.entrants.length ? `<div class="table-wrap"><table class="grid payout-table"><thead><tr><th>Joueur</th><th class="right">KO</th><th class="right">Primes gagnées</th>${pko ? '<th class="right">Tête actuelle</th>' : ''}</tr></thead>
      <tbody>${rows}</tbody></table></div>` : '<div class="notice">Inscrivez des joueurs pour suivre les bounties.</div>'}
    ${bs.unassigned ? `<div class="notice">${fmtMoney(Math.round(bs.unassigned * 100))} de primes non attribuées (éliminations sans éliminateur indiqué).</div>` : ''}`;
}

/* =========================================================
   Calculateur de deal ICM (Malmuth-Harville)
   ========================================================= */
let icmStacks = {}, lastIcm = null;
function icm(stacks, prizes) {
  const n = stacks.length, memo = new Map();
  const pop = m => { let c = 0; while (m) { c += m & 1; m >>= 1; } return c; };
  function rec(mask) {
    if (memo.has(mask)) return memo.get(mask);
    const res = new Array(n).fill(0);
    const depth = n - pop(mask);
    if (mask && depth < prizes.length) {
      let tot = 0, cnt = 0;
      for (let i = 0; i < n; i++) if (mask & (1 << i)) { tot += stacks[i]; cnt++; }
      for (let i = 0; i < n; i++) {
        if (!(mask & (1 << i))) continue;
        const p = tot > 0 ? stacks[i] / tot : 1 / cnt;
        if (!p) continue;
        res[i] += p * prizes[depth];
        const sub = rec(mask & ~(1 << i));
        for (let j = 0; j < n; j++) res[j] += p * sub[j];
      }
    }
    memo.set(mask, res);
    return res;
  }
  return rec((1 << n) - 1);
}
function renderIcm() {
  const act = active();
  if (act.length < 2 || act.length > 18) {
    $('#icmBody').innerHTML = act.length < 2
      ? `<tr><td colspan="5" class="empty">Le calcul de deal est disponible quand il reste au moins 2 joueurs en jeu.</td></tr>`
      : `<tr><td colspan="5" class="empty">Il reste ${act.length} joueurs : l'ICM se calcule à partir de 18 joueurs restants.</td></tr>`;
    $('#icmFoot').innerHTML = ''; $('#icmInfo').textContent = '';
    lastIcm = null; renderDeal();
    return;
  }
  const tot = Math.round(stats().chips), base = Math.floor(tot / act.length);
  const def = i => base + (i < tot - base * act.length ? 1 : 0);   // le reste de la division va aux premiers : la somme tombe juste
  $('#icmBody').innerHTML = act.map((e, i) => `<tr><td><b>${esc(e.name)}</b></td>
    <td><input type="number" min="0" step="100" data-icm="${e.id}" value="${icmStacks[e.id] != null ? icmStacks[e.id] : def(i)}"></td>
    <td class="money rounded" data-icm-out="${e.id}"></td><td class="money" data-chop-out="${e.id}"></td>
    <td class="right"><span class="unit-in deal-in"><input type="number" min="0" step="any" data-deal-in="${e.id}"><i>€</i></span></td></tr>`).join('');
  act.forEach((e, i) => { if (icmStacks[e.id] == null) icmStacks[e.id] = def(i); });
  updateIcm();
}
function updateIcm() {
  const act = active();
  if (act.length < 2 || act.length > 18) return;
  const fin = payoutCalc().final;
  const prizes = Array.from({ length: act.length }, (_, i) => fin[i] || 0);   // gains restants, en centimes
  const total = sum(prizes);
  const stacks = act.map(e => icmStacks[e.id] || 0);
  const chipsTot = sum(stacks);
  let eq = icm(stacks, prizes);
  // Arrondi au même pas que les gains si l'arrondi est activé (somme conservée)
  if (S.payout.rounded && total > 0) eq = roundAmounts(eq, total, Math.round(S.payout.roundStep * 100)).amounts;
  else { eq = eq.map(Math.round); if (eq.length) { const iMax = eq.indexOf(Math.max(...eq)); eq[iMax] += total - sum(eq); } }
  const chopRaw = stacks.map(s => (chipsTot ? (total * s) / chipsTot : total / act.length));
  let chop;
  if (S.payout.rounded && total > 0) chop = roundAmounts(chopRaw, total, Math.round(S.payout.roundStep * 100)).amounts;
  else { chop = chopRaw.map(Math.round); if (chop.length) { const iMax = chop.indexOf(Math.max(...chop)); chop[iMax] += total - sum(chop); } }
  const ids = act.map(e => e.id);
  lastIcm = { ids, icm: eq, chop, total };
  act.forEach((e, i) => {
    $(`[data-icm-out="${e.id}"]`).textContent = fmtMoney(eq[i]);
    $(`[data-chop-out="${e.id}"]`).textContent = fmtMoney(chop[i]);
  });
  // Colonne Deal : suit l'ICM tant qu'on ne l'a pas modifiée à la main (ou si les joueurs restants changent)
  if (!dealTouched || dealIds !== ids.join()) {
    const rec = S.deal && S.deal.amounts;   // un deal déjà enregistré entre ces mêmes joueurs : on le réaffiche
    if (rec && ids.length === Object.keys(rec).length && ids.every(id => rec[id] != null)) {
      dealIn = { ...rec }; dealIds = ids.join(); dealTouched = true; writeDealInputs(); updateDealTotals();
    } else fillDeal('icm');
  } else { writeDealInputs(); updateDealTotals(); }
  const gains = prizes.filter(x => x > 0).length, expected = stats().chips;
  $('#icmInfo').textContent = `Partage des ${gains} gain${gains > 1 ? 's' : ''} restant${gains > 1 ? 's' : ''} (${fmtMoney(total)}). Saisissez les tapis réels de chaque joueur.`
    + (expected && chipsTot !== expected ? ` ⚠ Les tapis saisis font ${fmtChips(chipsTot)} jetons, il y en a ${fmtChips(expected)} en jeu.` : '');
}

/* Colonne « Deal » : montants négociés (en centimes) */
let dealIn = {}, dealTouched = false, dealIds = '';
function fillDeal(method) {
  if (!lastIcm) return;
  dealIn = {}; lastIcm.ids.forEach((id, i) => { dealIn[id] = lastIcm[method][i]; });
  dealIds = lastIcm.ids.join(); dealTouched = false;
  writeDealInputs(); updateDealTotals();
}
function writeDealInputs() {
  lastIcm.ids.forEach(id => { const el = $(`[data-deal-in="${id}"]`); if (el && el !== document.activeElement) el.value = (dealIn[id] || 0) / 100; });
}
function updateDealTotals() {
  if (!lastIcm) return;
  const chipsTot = sum(lastIcm.ids.map(id => icmStacks[id] || 0));
  const dealTot = sum(lastIcm.ids.map(id => dealIn[id] || 0)), diff = lastIcm.total - dealTot;
  $('#icmFoot').innerHTML = `<tr><td>Total</td><td class="chips-tot">${fmtChips(chipsTot)}</td><td class="money rounded">${fmtMoney(sum(lastIcm.icm))}</td>
    <td class="money">${fmtMoney(sum(lastIcm.chop))}</td><td class="money ${diff ? 'ko' : 'ok'}">${fmtMoney(dealTot)}</td></tr>`;
  renderDeal();
}
function dealMethod() {   // le deal correspond-il exactement à l'ICM ou au chip chop ?
  const same = m => lastIcm.ids.every((id, i) => dealIn[id] === lastIcm[m][i]);
  return same('icm') ? 'icm' : same('chop') ? 'chop' : 'custom';
}

/* Deal : les joueurs restants se partagent les gains (ICM ou chip chop).
   Une fois enregistré, chacun touche son montant du deal quelle que soit sa place finale
   (on peut finir le tournoi pour le titre et les points de saison). */
const DEAL_NAMES = { icm: 'ICM', chop: 'chip chop', custom: 'négocié' };
function renderDeal() {
  const wrap = $('#dealWrap'); if (!wrap) return;
  const name = id => { const e = S.entrants.find(x => x.id === id); return e ? e.name : '?'; };
  let html = '';
  if (S.deal) {
    const rows = Object.entries(S.deal.amounts).sort((a, b) => b[1] - a[1])
      .map(([id, c]) => `<span><b>${esc(name(id))}</b> ${fmtMoney(c)}</span>`).join('');
    const ended = S.deal.ended;
    html += `<div class="notice deal-notice"><b>Deal ${DEAL_NAMES[S.deal.method] || ''} enregistré</b> à ${new Date(S.deal.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.
      ${ended ? 'Le tournoi s\'est terminé sur ce deal : classement final selon les tapis.'
        : 'Le tournoi continue pour le titre et les points de saison. Chacun touche ce montant, quelle que soit sa place finale.'}
      <div class="deal-list">${rows}</div>
      ${ended || !S.deal.stacks ? '' : '<button class="btn small-btn primary" id="btnDealEnd">Terminer le tournoi (classement aux tapis)</button> '}
      <button class="btn small-btn" id="btnDealCancel">Annuler le deal</button></div>`;
  }
  if (lastIcm && lastIcm.total > 0) {
    const diff = lastIcm.total - sum(lastIcm.ids.map(id => dealIn[id] || 0));
    const status = diff === 0 ? `<span class="ok">✓ Le total fait bien ${fmtMoney(lastIcm.total)}</span>`
      : `<span class="ko">${diff > 0 ? `Il manque ${fmtMoney(diff)}` : `${fmtMoney(-diff)} de trop`} : le total doit faire ${fmtMoney(lastIcm.total)}</span>`;
    html += `<div class="deal-actions">
      <button class="btn small-btn" data-fill="icm">Remplir avec l'ICM</button>
      <button class="btn small-btn" data-fill="chop">Remplir avec le chip chop</button>
      <span class="deal-status">${status}</span>
      <div class="spacer"></div>
      <button class="btn primary" data-deal="record" ${diff ? 'disabled' : ''}>${S.deal ? 'Remplacer le deal' : 'Enregistrer le deal'}</button></div>`;
  }
  wrap.innerHTML = html;
}
async function recordDeal() {
  if (!lastIcm) return;
  if (sum(lastIcm.ids.map(id => dealIn[id] || 0)) !== lastIcm.total) return toast(`Le total du deal doit faire ${fmtMoney(lastIcm.total)}`);
  const method = dealMethod(), amounts = {};
  lastIcm.ids.forEach(id => { amounts[id] = dealIn[id] || 0; });
  const name = id => S.entrants.find(x => x.id === id).name;
  const lines = lastIcm.ids.map(id => `• ${name(id)} : ${fmtMoney(amounts[id])}`).join('\n');
  if (!await askConfirm(`Enregistrer ce deal (${DEAL_NAMES[method]}) ?\n\n${lines}\n\nCes montants remplacent les gains des places restantes.`)) return;
  checkpoint(`Deal ${DEAL_NAMES[method]}`);
  const stacks = {}; lastIcm.ids.forEach(id => { stacks[id] = icmStacks[id] || 0; });
  S.deal = { at: Date.now(), method, amounts, stacks };
  save(); refreshData(); renderDeal();
  // Que fait-on ensuite ? (le plus courant : le deal termine le tournoi)
  const order = lastIcm.ids.slice().sort((a, b) => stacks[b] - stacks[a]);
  const preview = order.map((id, i) => `${name(id)} ${i + 1}${i ? 'e' : 'er'}`).join(', ');
  chooseModal('Deal enregistré', 'Que fait-on maintenant ?', [
    { id: 'end', label: 'Terminer le tournoi', desc: `Classement selon les tapis : ${preview}` },
    { id: 'go', label: 'Continuer pour le titre', desc: 'Les joueurs finissent le tournoi pour le trophée et les points de saison ; l\'argent du deal ne change plus' },
  ], c => { if (c === 'end') endTournamentByDeal(); else toast('Deal enregistré : le tournoi continue pour le titre'); });
}

/* Fin du tournoi sur un deal : classement selon les tapis (on demande en cas d'égalité) */
function endTournamentByDeal() {
  const d = S.deal; if (!d || !d.stacks) return;
  const ids = active().map(e => e.id).filter(id => d.stacks[id] != null);
  const name = id => S.entrants.find(x => x.id === id).name;
  const groups = [];   // joueurs regroupés par tapis, du plus gros au plus petit
  ids.slice().sort((a, b) => d.stacks[b] - d.stacks[a]).forEach(id => {
    const g = groups[groups.length - 1];
    if (g && d.stacks[g[0]] === d.stacks[id]) g.push(id); else groups.push([id]);
  });
  const order = [];
  const next = () => {
    while (groups.length && groups[0].length === 1) order.push(groups.shift()[0]);
    if (!groups.length) return finish();
    const g = groups[0];
    chooseModal('Égalité de tapis', `${g.map(name).join(', ')} ont le même tapis (${fmtChips(d.stacks[g[0]])}). Qui est devant ?`,
      g.map(id => ({ id, label: name(id) })), pick => { order.push(pick); g.splice(g.indexOf(pick), 1); next(); });
  };
  const finish = () => {
    checkpoint('Fin du tournoi sur un deal');
    S.clock.running = false;
    // On élimine du dernier au 2e : le 1er reste seul en jeu
    order.slice(1).reverse().forEach(id => {
      const e = S.entrants.find(x => x.id === id);
      e.eliminated = true; e.elimOrder = ++S.elimSeq; e.table = null; e.seat = null;
    });
    d.ended = true; d.endedIds = order.slice(1);
    save(); refreshData(); renderDeal(); renderClock(); updateWakeLock(); scheduleClockSounds();
    toast(`Tournoi terminé : ${name(order[0])}`);
  };
  next();
}

/* =========================================================
   Classement de saison
   ========================================================= */
const KEY_SEASONS = 'chipclock.seasons.v1';
const F1 = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
function readSeasons() { try { return JSON.parse(localStorage.getItem(KEY_SEASONS)) || []; } catch (e) { return []; } }
function writeSeasons(list) { if (!DISPLAY) store(KEY_SEASONS, list); }
let seasonView = 'rank';                       // vue de la page d'une saison : classement, configuration ou tournois
let cfgView = 'season';                        // onglet de la configuration : season, nights, points, lots
let seasonSort = { key: 'rank', dir: 0 };      // tri des statistiques (dir 0 = sens naturel de la colonne)
let seasonTab = 'rank';                        // classement affiché : rank (points), places, rounds (téléphone), stats
let currentSeasonId = (() => { try { return localStorage.getItem('chipclock.season.current') || ''; } catch (e) { return ''; } })();
/* Page Saisons : d'abord la liste des saisons en cartes, puis la page d'une saison (seasonOpen) */
let seasonOpen = false;
let seasonListGroup = (() => { try { return localStorage.getItem('chipclock.season.filter') || 'all'; } catch (e) { return 'all'; } })();   // filtre de groupe de la liste ('all' = tous)
function setListGroup(g) { seasonListGroup = g; try { localStorage.setItem('chipclock.season.filter', g); } catch (e) { } }
function openSeasonPage(id, view = 'rank') {
  const s = readSeasons().find(x => x.id === id);
  if (!s && !virtualSeason(id)) { seasonOpen = false; return showTab('saison'); }
  if (s) setCurrentGroup(s.groupId || '');
  currentSeasonId = id; try { localStorage.setItem('chipclock.season.current', id); } catch (e) { }
  seasonOpen = true; seasonView = view; seasonTab = 'rank'; seasonSort = { key: 'rank', dir: 0 };
  showTab('saison'); window.scrollTo(0, 0);
}
/* Une seule saison « en cours » à la fois : la plus récente qui n'est pas terminée.
   Les nouveaux tournois la rejoignent automatiquement ; une saison terminée n'accepte plus de tournois. */
/* ---------- Groupes de joueurs (ex. « Famille », « Collègues ») ----------
   Chaque groupe a ses saisons (une seule en cours par groupe) et ses tournois ; tous les classements se filtrent par groupe.
   Le groupe '' est le groupe principal (les données d'avant les groupes). Sans autre groupe, rien n'apparaît. */
const KEY_GROUPS = 'chipclock.groups.v1';
function readGroups() { try { return JSON.parse(localStorage.getItem(KEY_GROUPS)) || []; } catch (e) { return []; } }
function writeGroups(list) { if (!DISPLAY) store(KEY_GROUPS, list); }
const hasGroups = () => readGroups().length > 0;
const mainGroupName = () => { try { return localStorage.getItem('chipclock.groupMain') || T('Principal', 'Main', 'Principal'); } catch (e) { return T('Principal', 'Main', 'Principal'); } };
const groupName = g => !g ? mainGroupName() : ((readGroups().find(x => x.id === g) || {}).name || mainGroupName());
const allGroupIds = () => ['', ...readGroups().map(x => x.id)];
const inGroup = (x, g) => (x.groupId || '') === (g || '');
let currentGroupId = (() => { try { const g = localStorage.getItem('chipclock.group.current') || ''; return g && !readGroups().some(x => x.id === g) ? '' : g; } catch (e) { return ''; } })();
function setCurrentGroup(g) { currentGroupId = g || ''; try { localStorage.setItem('chipclock.group.current', currentGroupId); } catch (e) { } }
/* Un groupe peut avoir plusieurs saisons en cours en même temps (ex. un bar : turbo du mardi et deepstack du samedi) */
function activeSeasons(list = readSeasons(), g = currentGroupId) { return list.filter(x => !x.closed && !x.upcoming && inGroup(x, g)).sort((a, b) => b.createdAt - a.createdAt); }
function activeSeason(list = readSeasons(), g = currentGroupId) { return activeSeasons(list, g)[0] || null; }
/* La saison qu'une saison à venir remplace : celle notée à sa création (follows, vide = en parallèle),
   ou pour les données d'avant, la seule saison en cours du groupe */
function predecessorOf(x, list) {
  if ('follows' in x) return list.find(y => y.id === x.follows && !y.closed && !y.upcoming) || null;
  const l = activeSeasons(list, x.groupId || ''); return l.length === 1 ? l[0] : null;
}
/* Saison d'office d'un nouveau tournoi : la seule saison en cours du groupe ; s'il y en a plusieurs, celle du tournoi
   de départ si elle est en cours, sinon aucune (l'organisateur choisit la manche dans la fenêtre « Nouveau tournoi ») */
function defaultSeasonId(g, from) {
  const l = activeSeasons(readSeasons(), g);
  if (l.length === 1) return l[0].id;
  return from && l.some(x => x.id === from.seasonId) ? from.seasonId : '';
}
const seasonLabel = x => x.name + (x.closed ? T(' (terminée)', ' (ended)', ' (terminada)') : x.upcoming ? T(' (à venir)', ' (upcoming)', ' (próxima)') : '');
const datesLeft = (x, idx = readIndex()) => !!seasonPrizes(x).planned && seasonDates(x, idx).some(e => !e.skipped && e.date >= isoDay(new Date()) && !(e.t && e.t.status === 'done'));
/* Saisons qui se terminent et commencent toutes seules :
   - une saison se termine quand tous ses tournois prévus sont joués (sauf si l'organisateur l'a rouverte ensuite : keepOpen) ;
   - une saison « à venir » démarre le jour de sa première manche. La saison qu'elle remplace se termine alors, sauf s'il lui
     reste des dates : elle va au bout de son calendrier (replaced), manche jamais jouée comprise. */
function seasonTick(announce = true) {
  if (DISPLAY) return;
  const list = readSeasons(); if (!list.length) return;
  const idx = readIndex(), today = isoDay(new Date()), msgs = [];
  let changed = false;
  const end = x => {
    x.closed = true; x.endedAt = Date.now(); changed = true;
    const c = x.id === S.seasonId && isFinished() ? '' : seasonLeaders(seasonStandings(x).list);   // tournoi fini à l'écran : le champion se découvre au clic
    msgs.push(c ? T(`« ${x.name} » est terminée : bravo ${c} !`, `“${x.name}” is over: well done ${c}!`, `«${x.name}» ha terminado: ¡enhorabuena ${c}!`)
      : T(`« ${x.name} » est terminée`, `“${x.name}” is over`, `«${x.name}» ha terminado`));
  };
  list.forEach(x => {
    if (x.closed || x.upcoming || x.keepOpen) return;
    const planned = seasonPrizes(x).planned; if (!planned) return;
    const mine = idx.filter(m => m.seasonId === x.id);
    if (!mine.some(m => m.status === 'live') && (mine.filter(m => m.status === 'done').length >= planned || (x.replaced && !datesLeft(x, idx)))) end(x);
  });
  list.filter(x => x.upcoming && !x.closed && validDay((x.schedule || {}).start) && x.schedule.start <= today)
    .sort((a, b) => a.schedule.start.localeCompare(b.schedule.start))
    .forEach(x => {
      const pr = predecessorOf(x, list), goesOn = !!pr && datesLeft(pr, idx);
      if (goesOn) { pr.replaced = true; delete pr.keepOpen; } else if (pr) end(pr);
      x.upcoming = false; x.createdAt = Math.max(...list.map(y => y.createdAt)) + 1; changed = true;
      msgs.push(goesOn ? `« ${x.name} » commence. « ${pr.name} » continue jusqu’à sa dernière manche.` : T(`« ${x.name} » commence : les nouveaux tournois la rejoignent`, `“${x.name}” begins: new tournaments join it`, `«${x.name}» empieza: los nuevos torneos se añaden a ella`));
    });
  if (!changed) return;
  writeSeasons(list);
  if (announce) msgs.forEach((m, i) => setTimeout(() => toast(m), i * 3500));
}
/* Démarre tout de suite une saison à venir ; la saison qu'elle remplace suit la même règle qu'au démarrage automatique */
async function startSeasonNow(id) {
  const list = readSeasons(), x = list.find(y => y.id === id); if (!x) return;
  const prev = predecessorOf(x, list), goesOn = !!prev && datesLeft(prev), more = goesOn ? `« ${prev.name} » continue jusqu’à sa dernière manche.` : '';
  if (!await askConfirm(goesOn ? `Démarrer « ${x.name} » maintenant ?\n\n${more}` : prev ? T(`Démarrer « ${x.name} » maintenant ?\n\n« ${prev.name} » sera terminée (vous pourrez la rouvrir).`, `Start “${x.name}” now?\n\n“${prev.name}” will be ended (you can reopen it).`, `¿Empezar «${x.name}» ahora?\n\n«${prev.name}» se terminará (podrás reabrirla).`)
    : T(`Démarrer « ${x.name} » maintenant ?`, `Start “${x.name}” now?`, `¿Empezar «${x.name}» ahora?`))) return;
  if (goesOn) { prev.replaced = true; delete prev.keepOpen; } else if (prev) { prev.closed = true; prev.endedAt = Date.now(); }
  x.upcoming = false; x.createdAt = Math.max(...list.map(y => y.createdAt)) + 1;
  writeSeasons(list); renderSeason(); renderTournamentSeason();
  toast(goesOn ? `« ${x.name} » a démarré. ${more}` : T(`« ${x.name} » a démarré : les nouveaux tournois la rejoignent`, `“${x.name}” has started: new tournaments join it`, `«${x.name}» ha empezado: los nuevos torneos se añaden a ella`));
}
/* Menu « Saison » dans la structure du tournoi : Aucune + saison en cours (+ la saison actuelle du tournoi si elle est terminée) */
function renderTournamentSeason() {
  renderLotSeason();
  const el = $('#tSeasonSel'); if (!el || !S) return;
  const gw = $('#tGroupWrap'), multi = hasGroups();
  if (gw) { gw.hidden = !multi; if (multi) { $('#tGroupSel').innerHTML = allGroupIds().map(g => `<option value="${g}">${esc(groupName(g))}</option>`).join(''); $('#tGroupSel').value = S.groupId || ''; } }
  const list = readSeasons().filter(x => inGroup(x, S.groupId));
  const opts = list.filter(x => !x.closed || x.id === S.seasonId).sort((a, b) => b.createdAt - a.createdAt);
  el.innerHTML = `<option value="">${T('Aucune (hors classement)', 'None (not ranked)', 'Ninguna (fuera de clasificación)')}</option>`
    + opts.map(x => `<option value="${x.id}" ${x.closed || x.upcoming ? 'disabled' : ''}>${esc(seasonLabel(x))}</option>`).join('');
  el.value = opts.some(x => x.id === S.seasonId) ? S.seasonId : '';
}
/* Classements « par année » et « tous les tournois » : vues en lecture seule, calculées sur tous les tournois terminés
   (avec ou sans saison), avec un barème unique et neutre : nombre de joueurs − place + 1 */
function virtualSeason(id) {
  const g = hasGroups() ? seasonListGroup : 'all', gm = t => g === 'all' || inGroup(t, g);
  const gl = g === 'all' ? '' : ` · ${groupName(g)}`;
  if (id === 'all') return { id, virtual: true, name: T('Depuis toujours', 'All time', 'Desde siempre') + gl, scoring: defaultScoring(), match: gm };
  const m = /^year:(\d{4})$/.exec(id || ''); if (!m) return null;
  const y = +m[1];
  return { id, virtual: true, name: T(`Année ${y}`, `Year ${y}`, `Año ${y}`) + gl, scoring: defaultScoring(), match: t => gm(t) && +playedDay(t).slice(0, 4) === y };
}
/* ---------- Calendrier de la saison et manche type ----------
   season.schedule = { weekday: 0-6 (getDay), time: 'HH:MM', start: 'AAAA-MM-JJ', skipped: ['AAAA-MM-JJ'] }
   season.template = format complet (comme un modèle) repris par chaque manche de la saison */
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayDate = k => new Date(k + 'T12:00:00');
/* Date « AAAA-MM-JJ » valide et raisonnable (une année tapée à 5 ou 6 chiffres ne doit jamais bloquer l'appli) */
const validDay = k => /^\d{4}-\d{2}-\d{2}$/.test(k || '') && !isNaN(dayDate(k).getTime()) && k >= '2000-01-01' && k <= '2100-12-31';
const fmtDay = (k, long = true) => dayDate(k).toLocaleDateString(LOCALE, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
function seasonDates(season, idx = readIndex()) {
  const sc = season.schedule;
  if (!sc || sc.weekday === '' || sc.weekday == null || !validDay(sc.start) || !(+sc.weekday >= 0 && +sc.weekday <= 6)) return [];
  const planned = seasonPrizes(season).planned || 12, skipped = new Set(sc.skipped || []);
  const byDay = {};
  idx.filter(m => m.seasonId === season.id).forEach(m => { const k = m.seasonDate || isoDay(new Date(m.createdAt)); (byDay[k] = byDay[k] || []).push(m); });
  const d = dayDate(sc.start); for (let i = 0; i < 7 && d.getDay() !== +sc.weekday; i++) d.setDate(d.getDate() + 1);
  const out = []; let n = 0;
  for (let guard = 0; n < planned && guard < 200; guard++, d.setDate(d.getDate() + 7)) {
    const k = isoDay(d), t = (byDay[k] || [])[0] || null, sk = skipped.has(k) && !t;
    out.push({ date: k, n: sk ? null : ++n, skipped: sk, t });
  }
  return out;
}
/* Prochaine manche : la première date à venir (aujourd'hui compris) qui n'est ni sautée ni terminée */
function nextNight(season, except = '', after = '') {   // except, after : tournoi ou date déjà affichés ailleurs
  const today = isoDay(new Date());
  return seasonDates(season).find(x => !x.skipped && x.date >= today && x.date > after && !(x.t && (x.t.status === 'done' || x.t.id === except))) || null;
}
/* Sans manche type : on reprend la dernière manche de cette saison (à défaut le dernier tournoi du groupe), jamais le tournoi simplement ouvert */
function roundSource(season) {
  const idx = readIndex().sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  const m = idx.find(x => x.seasonId === season.id) || idx.find(x => inGroup(x, season.groupId || ''));
  return m ? (m.id === S.id && !ghost ? S : readTournament(m.id)) : null;
}
/* Sans calendrier : les tournois créés mais jamais commencés ne comptent pas dans le numéro */
function roundNo(season, id = '', idx = readIndex()) {
  const list = idx.filter(m => m.seasonId === season.id).sort((a, b) => a.createdAt - b.createdAt);
  const at = list.findIndex(m => m.id === id);
  return list.slice(0, at < 0 ? list.length : at).filter(m => m.status !== 'new').length + 1;
}
/* Numéro seulement pour une date du calendrier (ou sans calendrier) ; nom de la saison s'il y en a plusieurs en cours */
function roundName(season, entry) {
  const night = `${T('Manche', 'Round', 'Jornada')} `;
  const base = entry ? `${night}${entry.n} · ${fmtDay(entry.date, false)}`
    : seasonDates(season).length ? `${season.name} · ${dayLabel()}` : `${night}${roundNo(season)} · ${dayLabel()}`;
  const several = readSeasons().filter(x => !x.closed && !x.upcoming).length > 1;
  return several && !base.startsWith(season.name + ' · ') ? `${season.name} · ${base}` : base;
}
/* Crée (ou rouvre) le tournoi d'une manche de la saison, avec la manche type */
function launchNight(season, entry) {
  if (entry && entry.t) { const s = entry.t.id === S.id && !ghost ? S : readTournament(entry.t.id); if (s) return openTournament(s); }
  const no = extraRound(season);
  if (no && !entry) entry = { n: no, date: isoDay(new Date()) };   // manche en plus du calendrier : numérotée à la suite
  const name = roundName(season, entry);
  const extra = { seasonId: season.id, seasonDate: entry ? entry.date : '', groupId: season.groupId || '' };
  const ready = () => toast(T(`${name} : prête, il n'y a plus qu'à inscrire les joueurs`, `${name}: ready, just register the players`, `${name}: lista, solo falta inscribir a los jugadores`));
  if (season.template) newTournament(clone(season.template), name, extra, true, ready);
  else newTournament(roundSource(season), name, extra, false, ready);
}
/* Résumé court du format de la saison, en 2 ou 3 lignes (HTML échappé) : nom et buy-in, tapis et rythme, options */
function formatLines(season) {
  const d = season.template, lv = d.structure.filter(x => x.type === 'level'), py = d.payout;
  const tpl = season.templateId && readTemplates().find(t => t.id === season.templateId);
  const name = season.templateName || (tpl && tpl.name) || T('Format enregistré', 'Saved format', 'Formato guardado');
  const dur = d.dur || fmtHours(sum(d.structure.map(x => x.min)) / 60), opts = tplParts(d)[2];
  const st = d.settings, kind = py.freeroll ? '' : tplFormat(false, st.rebuysOn, st.addonsOn, py.bountyMode && py.bountyMode !== 'none', st.reentryOn);
  return [`<b>${esc(name)}</b>${kind && !name.toLowerCase().includes(kind.toLowerCase()) ? ` · ${esc(kind)}` : ''} · ${py.freeroll ? T('freeroll (lots)', 'freeroll (prizes)', 'freeroll (premios)') : `buy-in ${esc(fmtMoney(Math.round(py.buyin * 100)))}`}`,
    esc(`${fmtChips(st.startStack)} ${T('jetons', 'chips', 'fichas')}${lv.length ? ` · ${T('niveaux de', 'levels of', 'niveles de')} ${lv[0].min} min` : ''} · ${T('environ', 'about', 'unas')} ${dur.replace(/ /g, ' ')}`),
    ...(opts === 'freezeout' ? [] : [esc(cap(opts))])];
}
/* Numéro de la manche en trop qu'on s'apprête à créer, 0 s'il reste de la place (les tournois jamais commencés ne comptent pas) */
function extraRound(season, idx = readIndex()) {
  const planned = seasonPrizes(season).planned, used = idx.filter(m => m.seasonId === season.id && m.status !== 'new').length;
  return planned && used >= planned ? used + 1 : 0;
}
const defaultScoring = () => ({ mode: 'linear', custom: '', participation: 0, ko: 0, itm: 0, bestN: 0 });
/* Récompenses de fin de saison : nombre de tournois prévus, places récompensées et leurs lots */
const seasonPrizes = s => ({ planned: 0, places: 0, lots: [], ...(s.prizes || {}) });

function basePoints(sc, place, N) {
  if (sc.mode === 'f1') return F1[place - 1] || 0;
  if (sc.mode === 'custom') { const l = String(sc.custom).split(/[;,\s]+/).filter(Boolean).map(Number); return l[place - 1] || 0; }
  return Math.max(0, N - place + 1);
}
/* Départage à égalité de points : le premier critère qui sépare deux joueurs. d < 0 : a devant ; why : l'explication, a devant b */
const vs = (x, y) => T(`${x} contre ${y}`, `${x} vs ${y}`, `${x} contra ${y}`);
const signed = n => (n > 0 ? '+' + n : String(n));
const firstGap = (a, b) => a.places.findIndex((x, i) => x !== b.places[i]);
const TIEBREAKS = [
  [(a, b) => b.wins - a.wins, (a, b) => T('plus de victoires', 'more wins', 'más victorias') + ` (${vs(a.wins, b.wins)})`],
  [(a, b) => a.best - b.best, (a, b) => T('meilleure place', 'better best place', 'mejor puesto') + ` (${vs(ordinal(a.best), ordinal(b.best))})`],
  [(a, b) => b.duel - a.duel, (a, b) => T('bilan des KO entre joueurs à égalité', 'knockout balance between the tied players', 'balance de KO entre los empatados') + ` (${vs(signed(a.duel), signed(b.duel))})`],
  [(a, b) => b.kos - a.kos, (a, b) => T('plus de KO au total', 'more knockouts overall', 'más KO en total') + ` (${vs(a.kos, b.kos)})`],
  // Résultats suivants : 2e meilleur, puis 3e… ; à résultats égaux, une manche de plus passe devant
  [(a, b) => { const i = firstGap(a, b); return i < 0 ? a.places.length - b.places.length ? 1 : 0 : i < b.places.length ? a.places[i] - b.places[i] : -1; },
    (a, b) => { const i = firstGap(a, b); return i >= 0 && i < b.places.length ? T('meilleur résultat suivant', 'better next result', 'mejor resultado siguiente') + ` (${vs(ordinal(a.places[i]), ordinal(b.places[i]))})` : T('une manche jouée de plus', 'one more round played', 'una jornada más jugada'); }],
];
function tieBreak(a, b) {
  for (const [cmp, why] of TIEBREAKS) { const d = cmp(a, b); if (d) return { d, why: () => why(a, b) }; }
  return null;
}
/* Pourquoi ce joueur est là, face à ses voisins au même nombre de points (list : le classement dans l'ordre) */
function tieLines(list, p) {
  const i = list.findIndex(x => x.key === p.key);
  return [[list[i - 1], list[i]], [list[i], list[i + 1]]].filter(([a, b]) => a && b && a.points === b.points).map(([a, b]) => {
    const r = tieBreak(a, b);
    return r ? T(`${a.name} devant ${b.name} : ${r.why()}`, `${a.name} ahead of ${b.name}: ${r.why()}`, `${a.name} por delante de ${b.name}: ${r.why()}`)
      : T(`${a.name} et ${b.name} ex aequo : tout est égal`, `${a.name} and ${b.name} tied: everything is equal`, `${a.name} y ${b.name} empatados: todo es igual`);
  });
}
/* Calcule le classement d'une saison à partir de tous ses tournois terminés */
function seasonStandings(season) {
  const sc = { ...defaultScoring(), ...season.scoring };
  const inSeason = season.match || (m => m.seasonId === season.id);
  const tournaments = readIndex().filter(inSeason).map(m => (m.id === S.id ? S : readTournament(m.id))).filter(Boolean)
    .sort((a, b) => a.createdAt - b.createdAt);
  const players = {};
  const done = tournaments.filter(t => isFinished(t));
  done.forEach(t => {
    const pm = placesMap(t), fin = payoutCalc(t).final, N = t.entrants.length;
    const bs = bountyOn(t) ? bountyState(t) : null;
    t.entrants.forEach(e => {
      const key = e.pid || e.name.toLowerCase();
      const p = players[key] = players[key] || { key, name: e.name, points: 0, played: 0, wins: 0, itm: 0, podiums: 0, gains: 0, kos: 0, best: Infinity, sumPlace: 0, history: [], on: {} };
      const place = pm[e.id];
      const kos = (t.kos || []).filter(k => k.by === e.id).length;   // KO comptés même sans bounty (« qui l'a éliminé ? » est toujours demandé)
      const prize = prizeOf(e, place, fin, t);
      const bountyCash = bs ? Math.round(bs.cash[e.id] * 100) : 0;
      const itm = place <= prizePlaces(t);
      const pts = basePoints(sc, place, N) + sc.participation + sc.ko * kos + (itm ? sc.itm : 0);
      p.name = e.name; p.points += pts; p.played++; p.kos += kos; p.gains += prize + bountyCash;
      if (place === 1) p.wins++;
      if (itm) p.itm++;
      p.best = Math.min(p.best, place); p.sumPlace += place;
      if (place <= 3) p.podiums++;
      p.history.push({ tid: t.id, tname: t.name, date: t.createdAt, place, N, pts, gains: prize + bountyCash, kos });
    });
    // Qui a sorti qui, pour départager les ex aequo (mêmes KO que la colonne KO)
    const keys = {}; t.entrants.forEach(e => { keys[e.id] = e.pid || e.name.toLowerCase(); });
    (t.kos || []).forEach(k => { const a = players[keys[k.by]], v = keys[k.victim]; if (a && v) a.on[v] = (a.on[v] || 0) + 1; });
  });
  // « Meilleurs N résultats » : seuls les N meilleurs scores de chaque joueur comptent (0 = tous)
  const bestN = Math.max(0, Math.round(+sc.bestN || 0));
  if (bestN) Object.values(players).forEach(p => {
    if (p.history.length <= bestN) return;
    const keep = new Set(p.history.slice().sort((a, b) => b.pts - a.pts || a.place - b.place).slice(0, bestN));
    p.history.forEach(x => { x.counted = keep.has(x); });
    p.allPoints = p.points;
    p.points = p.history.filter(x => x.counted).reduce((a, x) => a + x.pts, 0);
  });
  // À égalité de points : TIEBREAKS dans l'ordre. Le solde de KO ne compte qu'entre les joueurs à égalité de points, victoires et meilleure place
  const list = Object.values(players);
  const base = (a, b) => b.points - a.points || b.wins - a.wins || a.best - b.best;
  list.forEach(p => {
    p.places = p.history.map(x => x.place).sort((a, b) => a - b);
    p.duel = list.reduce((n, q) => (q !== p && !base(p, q) ? n + (p.on[q.key] || 0) - (q.on[p.key] || 0) : n), 0);
  });
  const cmp = (a, b) => b.points - a.points || (tieBreak(a, b) || { d: 0 }).d;
  list.sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name, 'fr'));   // l'alphabet ne sert qu'à l'ordre d'affichage
  list.forEach((p, i) => {
    p.tied = !!i && !cmp(list[i - 1], p);
    p.rank = p.tied ? list[i - 1].rank : i + 1;   // 1, 1, 3
    if (p.tied) list[i - 1].tied = true;
  });
  return { list, tournaments, done };
}
const exAequo = p => (p.tied ? T(' ex aequo', ' (tied)', ' (empate)') : '');
const seasonLeaders = list => list.filter(p => p.rank === 1).map(p => p.name).join(T(' et ', ' and ', ' y '));
/* Lot de fin de saison d'un joueur ; à égalité parfaite sur une place à lot, ITM ne choisit pas */
const seasonLot = (p, pz) => (p.rank > pz.places ? '' : p.tied ? T('à départager', 'to be decided', 'por desempatar') : (pz.lots[p.rank - 1] || '').trim());

/* Jour et heure des manches, en clair : « Le mardi · 20 h » */
const fmtHour = t => t ? t.replace(/^0/, '').replace(':00', ' h').replace(':', ' h ') : '';
function scheduleLabel(s) {
  const sc = s.schedule || {};
  if (sc.weekday == null || sc.weekday === '') return '';
  const d = new Date(2026, 0, 4 + +sc.weekday);   // le 4 janvier 2026 est un dimanche
  return T('Le ', 'Every ', 'Los ') + d.toLocaleDateString(LOCALE, { weekday: 'long' }) + (sc.time ? ' · ' + fmtHour(sc.time) : '');
}
/* ---------- Partager : Excel (CSV), texte à copier, impression ---------- */
/* UTF-16 + tabulations : Excel (2007 compris) l'ouvre d'un double-clic avec les accents et les colonnes. En UTF-8, « Adèle » y devenait « AdÃ¨le » */
const utf16 = text => { const s = String.fromCharCode(0xfeff) + text; return Uint16Array.from({ length: s.length }, (_, i) => s.charCodeAt(i)); };
function downloadText(filename, text) {
  const blob = new Blob([utf16(text)], { type: 'text/csv;charset=utf-16le' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function copyText(text) {
  const fallback = () => { const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { } t.remove(); return ok; };
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, fallback);
  return Promise.resolve(fallback());
}
function printHtml(title, body) {
  const w = window.open('', '_blank');
  if (!w) return toast(T('Autorisez les fenêtres pour ce site pour imprimer', 'Allow pop-ups for this site to print', 'Permite las ventanas emergentes para imprimir'));
  w.document.write(`<!doctype html><html lang="${document.documentElement.lang || 'fr'}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font-family:system-ui,'Segoe UI',sans-serif;margin:28px;color:#1b1b1b}h1{font-size:22px;margin:0 0 4px}.sub{color:#666;font-size:13px;margin:0 0 16px}
    table{border-collapse:collapse;width:100%;font-size:13px}th,td{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left}th{font-size:11px;text-transform:uppercase;color:#555}
    .r{text-align:right}.foot{margin-top:18px;color:#888;font-size:11px}</style></head><body>${body}
    <p class="foot">ITM · ${esc(new Date().toLocaleDateString(LOCALE))}</p><script>window.onload=function(){window.print()}<\/script></body></html>`);
  w.document.close();
}
function shareStandings(kind) {
  const season = readSeasons().find(x => x.id === currentSeasonId) || virtualSeason(currentSeasonId); if (!season) return;
  const { list, done } = seasonStandings(season), pz = seasonPrizes(season), money = !freeClub() && list.some(p => p.gains);
  if (!list.length) return toast(T('Pas encore de classement à partager', 'No standings to share yet', 'Aún no hay clasificación para compartir'));
  const avg = p => (p.sumPlace / p.played).toLocaleString(LOCALE, { maximumFractionDigits: 1 });
  const paidLbl = freeClub() ? T('Places récompensées', 'Prize places', 'Puestos premiados') : T('Places payées', 'Paid places', 'Puestos pagados');
  if (kind === 'csv') {
    const cell = v => { const t = String(v == null ? '' : v); return /[\t"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const head = [T('Rang', 'Rank', 'Puesto'), T('Joueur', 'Player', 'Jugador'), T('Points', 'Points', 'Puntos'), T('Tournois', 'Tournaments', 'Torneos'), T('Victoires', 'Wins', 'Victorias'), paidLbl,
      ...(money ? [T('Gains (€)', 'Winnings (€)', 'Ganancias (€)')] : []), 'KO', T('Meilleure place', 'Best place', 'Mejor puesto'), T('Place moyenne', 'Average place', 'Puesto medio'), ...(pz.places ? [T('Lot', 'Prize', 'Premio')] : [])];
    const rows = list.map(p => [p.rank + exAequo(p), p.name, p.points, p.played, p.wins, p.itm, ...(money ? [(p.gains / 100).toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })] : []), p.kos, p.best, avg(p), ...(pz.places ? [seasonLot(p, pz)] : [])]);
    downloadText(`${safeName(T('Classement', 'Standings', 'Clasificación') + ' ' + season.name)}.csv`, [head, ...rows].map(r => r.map(cell).join('\t')).join('\r\n'));
    return toast(T('Classement téléchargé : ouvrez-le avec Excel ou Google Sheets', 'Standings downloaded: open them with Excel or Google Sheets', 'Clasificación descargada: ábrela con Excel o Google Sheets'));
  }
  const medal = p => `${p.rank}.`;
  if (kind === 'copy') {
    const nx = !season.virtual && !season.closed && !season.upcoming ? nextNight(season) : null, top = list.slice(0, 10);
    const text = [`${season.name} — ${season.virtual ? `classement sur ${done.length} tournoi${done.length > 1 ? 's' : ''}` : T(`classement après ${done.length} manche${done.length > 1 ? 's' : ''}`, `standings after ${done.length} round${done.length > 1 ? 's' : ''}`, `clasificación tras ${done.length} jornada${done.length > 1 ? 's' : ''}`)}${season.closed ? ' · ' + T('saison terminée', 'season over', 'temporada terminada') : ''}`, '',
      ...top.map(p => `${medal(p)} ${p.name}${exAequo(p)} · ${p.points} pt${p.points > 1 ? 's' : ''}${seasonLot(p, pz) ? ` · ${seasonLot(p, pz)}` : ''}`),
      ...(list.length > top.length ? [T(`… et ${list.length - top.length} autres joueurs`, `… and ${list.length - top.length} more players`, `… y ${list.length - top.length} jugadores más`)] : []),
      ...(nx ? ['', `${T('Prochaine manche', 'Next round', 'Próxima jornada')} : ${fmtDay(nx.date)}${(season.schedule || {}).time ? ' · ' + fmtHour(season.schedule.time) : ''}`] : [])].join('\n');
    return copyText(text).then(ok => toast(ok ? T('Classement copié : collez-le dans WhatsApp (appui long → Coller)', 'Standings copied: paste them into WhatsApp', 'Clasificación copiada: pégala en WhatsApp') : T('Copie impossible sur cet appareil', 'Copy not possible on this device', 'No se puede copiar en este dispositivo')));
  }
  printHtml(season.name, `<h1>${esc(season.name)}</h1><p class="sub">${esc(season.virtual ? `${done.length} tournoi${done.length > 1 ? 's' : ''} · ${list.length} joueurs classés` : T(`${done.length} manche${done.length > 1 ? 's' : ''} · ${list.length} joueurs classés`, `${done.length} round${done.length > 1 ? 's' : ''} · ${list.length} ranked players`, `${done.length} jornada${done.length > 1 ? 's' : ''} · ${list.length} jugadores`))}</p>
    <table><thead><tr><th>#</th><th>${T('Joueur', 'Player', 'Jugador')}</th><th class="r">${T('Points', 'Points', 'Puntos')}</th><th class="r">${T('Tournois', 'Tournaments', 'Torneos')}</th><th class="r">${T('Victoires', 'Wins', 'Victorias')}</th><th class="r">${esc(paidLbl)}</th>${money ? `<th class="r">${T('Gains', 'Winnings', 'Ganancias')}</th>` : ''}<th class="r">KO</th>${pz.places ? `<th>${T('Lot', 'Prize', 'Premio')}</th>` : ''}</tr></thead>
    <tbody>${list.map(p => `<tr><td>${medal(p)}</td><td><b>${esc(p.name)}</b>${exAequo(p)}</td><td class="r"><b>${p.points}</b></td><td class="r">${p.played}</td><td class="r">${p.wins}</td><td class="r">${p.itm}</td>${money ? `<td class="r">${fmtMoney(p.gains)}</td>` : ''}<td class="r">${p.kos}</td>${pz.places ? `<td>${esc(seasonLot(p, pz))}</td>` : ''}</tr>`).join('')}</tbody></table>`);
}
/* ---------- Jetons à prévoir (Structure) ----------
   À partir du tapis, des recaves, de l'addon et des valeurs de jetons de l'organisateur :
   combien de jetons de chaque valeur par joueur, combien sortir au total, et quand retirer les petits (color-up). */
const chipPrefs = () => { try { return JSON.parse(localStorage.getItem('chipclock.chips') || '{}'); } catch (e) { return {}; } };
function saveChipPrefs(p) { try { localStorage.setItem('chipclock.chips', JSON.stringify({ ...chipPrefs(), ...p })); } catch (e) { } }
function defaultDenoms(sb) { return sb >= 100 ? [100, 500, 1000, 5000, 25000] : sb >= 25 ? [25, 100, 500, 1000, 5000] : sb >= 10 ? [5, 10, 25, 100, 500] : [1, 5, 25, 100, 500]; }
const parseDenoms = t => [...new Set(String(t || '').split(/[^\d]+/).map(Number).filter(n => n > 0))].sort((a, b) => a - b).slice(0, 8);
/* Répartition d'un tapis : quelques petits jetons pour les blindes, le gros de la valeur dans les jetons moyens et gros.
   style 'light' (par défaut, « moins de jetons ») : jetons jusqu'au tiers du tapis, 1 ou 2 gros jetons au plus ;
   style 'change' (« plus de petite monnaie ») : jetons jusqu'au quart du tapis seulement. */
function chipSplit(stack, denoms, sb, style = 'light') {
  if (!stack || !denoms.length) return null;
  const small = denoms.filter(d => d <= sb && sb % d === 0);
  const light = style !== 'change';
  let used = denoms.filter(d => d >= (small.length ? small[small.length - 1] : denoms[0]) && d <= stack / (light ? 3 : 4));
  if (!used.length) used = denoms.filter(d => d <= stack).slice(0, 1);
  if (!used.length || stack % used[0]) return null;
  const c = used.map(() => 0);
  let rem = stack;
  [0, 1].forEach(i => { if (i < used.length && used.length > 1) { const n = Math.min(8, Math.floor((rem - used[0]) / used[i])); c[i] = Math.max(0, n); rem -= c[i] * used[i]; } });
  for (let i = used.length - 1; i >= 2; i--) {   // des plus gros vers les moyens : 60 % de ce qui reste à chaque fois, le dernier prend le reste
    let n = i === 2 ? Math.floor(rem / used[i]) : Math.floor(rem * 0.6 / used[i]);
    if (light && i === used.length - 1 && used[i] > stack / 4) n = Math.min(2, n);   // un très gros jeton (plus du quart du tapis) : 1 ou 2 « de réserve »
    c[i] += n; rem -= n * used[i];
  }
  for (let i = Math.min(1, used.length - 1); i >= 0 && rem > 0; i--) { const n = Math.floor(rem / used[i]); c[i] += n; rem -= n * used[i]; }
  if (rem) return null;
  return used.map((d, i) => ({ d, n: c[i] })).filter(x => x.n > 0);
}
function renderChipPlan() {
  const box = $('#chipPlan'); if (!box || !S) return;
  const pr = chipPrefs(), lv = S.structure.filter(x => x.type === 'level'), sb = (lv[0] || {}).sb || 25;
  const denoms = parseDenoms(pr.denoms) .length ? parseDenoms(pr.denoms) : defaultDenoms(sb);
  const P = expectedPlayers();
  const R = S.settings.rebuysOn ? Math.max(0, Math.round(num($('#cpRebuys').value))) : 0;
  const A = S.settings.addonsOn ? Math.max(0, Math.round(num($('#cpAddons').value))) : 0;
  $('#cpChange').checked = pr.style === 'change';
  $$('input.chip-denoms').forEach(el => { el.placeholder = defaultDenoms(sb).join(', '); });
  const parts = [{ chips: S.settings.startStack, n: P, label: T('Tapis de départ', 'Starting stack', 'Stack inicial') },
    ...(R ? [{ chips: S.settings.rebuyChips, n: R, label: T('Recave', 'Rebuy', 'Recompra') }] : []),
    ...(A ? [{ chips: S.settings.addonChips, n: A, label: 'Addon' }] : [])].map(x => ({ ...x, split: chipSplit(x.chips, denoms, sb, pr.style) }));
  const bad = parts.find(x => !x.split);
  if (bad) { box.innerHTML = `<p class="notice warn">${T(`Impossible de composer ${fmtChips(bad.chips)} avec ces jetons : ajoutez une petite valeur (ex. ${Math.min(...denoms) >= 25 ? 25 : 5}) ou arrondissez le tapis.`, `Can’t make ${fmtChips(bad.chips)} with these chips: add a small value or round the stack.`, `No se puede formar ${fmtChips(bad.chips)} con estas fichas: añade un valor pequeño o redondea el stack.`)}</p>`; return; }
  const all = [...new Set(parts.flatMap(x => x.split.map(y => y.d)))].sort((a, b) => a - b);
  const have = pr.have || {};
  const tot = d => parts.reduce((s, x) => s + x.n * ((x.split.find(y => y.d === d) || {}).n || 0), 0);
  const per = (x, d) => (x.split.find(y => y.d === d) || {}).n || '';
  // Color-up : une petite valeur ne sert plus quand toutes les blindes suivantes sont des multiples de la valeur au-dessus
  const ups = [], upData = [];
  for (let i = 0; i < all.length - 1; i++) {
    const d2 = all[i + 1], ok = l => l.sb % d2 === 0 && l.bb % d2 === 0 && (l.ante || 0) % d2 === 0;
    let from = -1; for (let k = lv.length - 1; k >= 0 && ok(lv[k]); k--) from = k;
    if (from > 0) {
      upData.push({ d: all[i], to: d2, level: from + 1, after: lv[from - 1].id });
      ups.push(T(`les jetons de <b>${fmtChips(all[i])}</b> ne servent plus à partir du niveau ${from + 1}`, `<b>${fmtChips(all[i])}</b> chips are no longer needed from level ${from + 1}`, `las fichas de <b>${fmtChips(all[i])}</b> ya no sirven desde el nivel ${from + 1}`));
    }
  }
  box.innerHTML = `<div class="table-wrap"><table class="grid chip-table"><thead><tr><th>${T('Valeur', 'Value', 'Valor')}</th>${parts.map(x => `<th class="right">${esc(x.label)}<small>${fmtChips(x.chips)}</small></th>`).join('')}
      <th class="right">${T('Total à sortir', 'Total needed', 'Total necesario')}</th><th class="right">${T('Vous en avez', 'You have', 'Tienes')}</th></tr></thead>
    <tbody>${all.map(d => { const t = tot(d), h = +have[d] || 0; return `<tr><td><b>${fmtChips(d)}</b></td>${parts.map(x => `<td class="right">${per(x, d)}</td>`).join('')}
      <td class="right"><b>${t}</b></td><td class="right"><input type="number" min="0" class="cp-have" data-have="${d}" value="${h || ''}" placeholder="?">${h && h < t ? `<small class="cp-miss">${T(`manque ${t - h}`, `${t - h} short`, `faltan ${t - h}`)}</small>` : ''}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="help">${T(`Par joueur : ${parts[0].split.reduce((s, y) => s + y.n, 0)} jetons. Total pour ${P} joueurs${R ? `, ${R} recaves` : ''}${A ? `, ${A} addons` : ''} : ${all.reduce((s, d) => s + tot(d), 0)} jetons.`, `Per player: ${parts[0].split.reduce((s, y) => s + y.n, 0)} chips. Total for ${P} players${R ? `, ${R} rebuys` : ''}${A ? `, ${A} add-ons` : ''}: ${all.reduce((s, d) => s + tot(d), 0)} chips.`, `Por jugador: ${parts[0].split.reduce((s, y) => s + y.n, 0)} fichas. Total para ${P} jugadores${R ? `, ${R} recompras` : ''}${A ? `, ${A} addons` : ''}: ${all.reduce((s, d) => s + tot(d), 0)} fichas.`)}</p>
    ${ups.length ? `<p class="help">Color-up : ${ups.join(' ; ')}.</p><button type="button" class="btn small-btn primary" id="btnColorUp">${T('Noter les color-up dans les pauses', 'Write color-ups in the breaks', 'Anotar los color-up en las pausas')}</button> <p class="help" id="cuMsg" role="status"></p>` : ''}
    <button type="button" class="btn small-btn" id="btnChipPrint">${T('Imprimer la fiche', 'Print the sheet', 'Imprimir la hoja')}</button>`;
  box._ups = upData;
  box._print = () => printHtml(T('Jetons à prévoir', 'Chips needed', 'Fichas necesarias') + ' · ' + S.name, `<h1>${CHIP_ICO} ${esc(T('Jetons à prévoir', 'Chips needed', 'Fichas necesarias'))}</h1><p class="sub">${esc(S.name)} · ${P} ${T('joueurs', 'players', 'jugadores')}${R ? ` · ${R} ${T('recaves', 'rebuys', 'recompras')}` : ''}${A ? ` · ${A} addons` : ''}</p>
    <table><thead><tr><th>${T('Valeur', 'Value', 'Valor')}</th>${parts.map(x => `<th class="r">${esc(x.label)} (${fmtChips(x.chips)})</th>`).join('')}<th class="r">${T('Total à sortir', 'Total needed', 'Total necesario')}</th></tr></thead>
    <tbody>${all.map(d => `<tr><td><b>${fmtChips(d)}</b></td>${parts.map(x => `<td class="r">${per(x, d)}</td>`).join('')}<td class="r"><b>${tot(d)}</b></td></tr>`).join('')}</tbody></table>
    ${ups.length ? `<p>Color-up : ${ups.join(' ; ')}.</p>` : ''}`);
}
/* Color-up : note la première pause après le dernier niveau qui utilise le jeton. Ajoute à la note, remplace l'ancien color-up. */
function colorUpNotes(structure, ups) {
  const byPause = new Map(), missed = [];
  for (const u of ups) {
    const p = structure.slice(structure.findIndex(x => x.id === u.after) + 1).find(x => x.type === 'pause');
    if (!p) missed.push(u); else byPause.set(p.id, [...(byPause.get(p.id) || []), u]);
  }
  const notes = new Map(), tooLong = [];
  for (const p of structure.filter(x => x.type === 'pause')) {
    const own = String(p.note || '').replace(/(^| · )Color-up ?:[^·]*(?=$| · )/g, '').replace(/^ · /, '').trim();
    const list = byPause.get(p.id);
    let note = own;
    if (list) {
      const names = list.map(u => T(`les ${fmtChips(u.d)}`, `${fmtChips(u.d)}`, `las ${fmtChips(u.d)}`)).join(T(' et ', ' and ', ' y '));
      const to = fmtChips(Math.max(...list.map(u => u.to)));
      const text = T(`Color-up : retirer ${names} (échange contre des ${to})`, `Color-up: remove ${names} (swap for ${to})`, `Color-up: retirar ${names} (cambio por ${to})`);
      const full = own ? own + ' · ' + text : text;
      if (full.length > 80) tooLong.push(...list); else note = full;
    }
    if (note !== (p.note || '')) notes.set(p.id, note);
  }
  return { notes, written: ups.length - missed.length - tooLong.length, missed, tooLong };
}
function writeColorUps(ups) {
  const r = colorUpNotes(S.structure, ups);
  if (r.notes.size) mutateStructure(() => S.structure.forEach(x => { if (r.notes.has(x.id)) x.note = r.notes.get(x.id); }), T('Color-up notés dans les pauses', 'Color-ups written in the breaks', 'Color-up anotados en las pausas'));
  const msg = [r.written ? T('Pauses mises à jour.', 'Breaks updated.', 'Pausas actualizadas.') : '',
    ...r.missed.map(u => T(`Aucune pause après le niveau ${u.level - 1} pour les ${fmtChips(u.d)} : ajoutez-en une.`, `No break after level ${u.level - 1} for the ${fmtChips(u.d)}: add one.`, `No hay pausa tras el nivel ${u.level - 1} para las ${fmtChips(u.d)}: añade una.`)),
    ...r.tooLong.map(u => T(`Note trop longue pour les ${fmtChips(u.d)} : raccourcissez la note de la pause.`, `Note too long for the ${fmtChips(u.d)}: shorten the break note.`, `Nota demasiado larga para las ${fmtChips(u.d)}: acorta la nota de la pausa.`))];
  const el = $('#cuMsg'); if (el) el.textContent = msg.filter(Boolean).join(' ');
}
/* Colonnes du tableau d'une saison : les manches jouées (dans l'ordre joué), puis celles à venir */
function seasonSlots(s, done, live) {
  const planned = seasonPrizes(s).planned, today = isoDay(new Date());
  const past = [...done].sort((a, b) => playedDay(a).localeCompare(playedDay(b)) || a.createdAt - b.createdAt).map(t => ({ t, day: playedDay(t) }));
  let todo = seasonDates(s).filter(x => !x.skipped && x.date >= today && !(x.t && x.t.status === 'done')).map(x => ({ day: x.date, n: x.n }));
  if (live) todo = [{ day: playedDay(live), n: (seasonDates(s).find(x => x.date === playedDay(live)) || {}).n }, ...todo.filter(x => x.day > playedDay(live))];
  const left = planned ? Math.max(0, planned - past.length) : Math.min(1, todo.length);
  while (!seasonDates(s).length && todo.length < left) todo.push({ day: '' });   // avec un calendrier, ses dates suffisent
  return [...past, ...todo.slice(0, left)];
}
const ptsLong = n => `${n} point${Math.abs(n) < 2 ? '' : 's'}`;
/* L'en-tête est le calendrier, les lignes sont le classement ; le filet doré sépare les places à lot.
   full (page d'une saison) : toutes les manches et tous les joueurs ; { places : afficher les places, clash : dates partagées } */
const lotCount = pz => pz.lots.slice(0, pz.places).reduce((n, lot, i) => (String(lot || '').trim() ? i + 1 : n), 0);
const hasTies = list => list.some((p, i) => i && list[i - 1].points === p.points);
const cls = (...l) => l.filter(Boolean).join(' ');
function seasonBoard(s, { list, done }, live, full) {
  const pz = seasonPrizes(s), slots = seasonSlots(s, done, live), played = done.length, today = isoDay(new Date());
  const from = full ? 0 : Math.max(0, Math.min(played - 3, slots.length - 6)), cols = full ? slots : slots.slice(from, from + 6);   // six au plus : les dernières jouées et les suivantes
  const L = lotCount(pz), ega = !!full && hasTies(list);
  const der = i => full && i === played - 1 && 'der';   // au téléphone : seule colonne de manche affichée
  const head = cols.map((c, j) => {
    const i = from + j;
    if (c.t) {
      const winner = metaOf(c.t).winner;
      return `<th class="${cls('rd', 'fait', der(i))}" scope="col"><button type="button" data-round="${c.t.id}" title="${esc(`Manche ${i + 1}, gagnée par ${winner}`)}">${esc(shortDay(c.day))}<small>${esc(winner)}</small></button></th>`;
    }
    const double = full && full.clash.includes(c.day);
    const note = i === played ? (live ? 'en cours' : c.day === today ? 'ce soir' : 'prochaine') : double ? 'même jour' : (c.n || i + 1) === pz.planned ? 'dernière' : '&nbsp;';
    return `<th class="${cls('rd', i === played && 'proch', double && 'double')}" scope="col">${c.day ? esc(shortDay(c.day)) : `Manche ${i + 1}`}<small>${note}</small></th>`;
  }).join('');
  const max = Math.max(6, L + 2), shown = full ? list : list.filter((p, i) => i < max || p.rank === list[max - 1].rank);
  const under = L && !(full && s.closed) ? list.find(p => p.rank > L) : null, lastIn = under ? list[list.indexOf(under) - 1] : null;
  const rows = shown.map(p => {
    const lot = p.rank <= L, gap = p === under && lastIn ? lastIn.points - p.points : 0;
    const sub = (lot && seasonLot(p, pz)) || (p.tied ? 'ex aequo' : gap > 0 ? `à ${ptsLong(gap)} d’un lot` : '');
    const cells = cols.map((c, j) => {
      const h = c.t && p.history.find(x => x.tid === c.t.id);
      if (!h) return `<td class="${cls('rd', der(j))}">${c.t ? '–' : ''}</td>`;
      const kind = h.counted === false ? 'hors' : h.place === 1 ? 'gagne' : full && full.places && h.place <= 3 ? 'podium' : '';
      const title = h.counted === false ? 'Non compté dans le total' : full ? `${ordinal(h.place)} sur ${h.N}, ${ptsLong(h.pts)}` : '';
      return `<td class="${cls('rd', kind, der(j))}"${title ? ` title="${title}"` : ''}>${full && full.places ? ordinal(h.place) : h.pts}${full ? `<small class="tel">${ordinal(h.place)}</small>` : ''}</td>`;
    }).join('');
    return `<tr data-profile="${esc(p.key)}" data-season="${s.id}" class="${cls(lot && 'lot', p.rank === 1 && !(full && s.closed) && 'un', p === under && 'coupe')}"><td class="rg">${p.rank}</td>
      <td class="pl"><button type="button" class="nm" data-who="${esc(p.key)}" data-season="${s.id}">${esc(p.name)}</button>${sub ? `<small>${esc(sub)}</small>` : ''}</td>${cells}<td class="tot">${p.points}</td>${ega ? `<td class="ega" data-ega="${esc(p.key)}"></td>` : ''}</tr>`;
  }).join('') || `<tr data-sopen="${s.id}"><td class="muted" colspan="${cols.length + 3}">Le classement apparaît après la première manche terminée.</td></tr>`;
  const title = full ? `${list.length} joueur${list.length > 1 ? 's' : ''}` : L ? 'Classement et lots de fin de saison' : 'Classement';
  const table = `<table class="${cls('club-list', 's-board', full && 'full', ega && 'avec-ega')}"><thead><tr><th class="rg" scope="col"></th><th class="pl" scope="col">${title}</th>${head}<th class="tot" scope="col">Points</th>${ega ? '<th class="ega"></th>' : ''}</tr></thead><tbody>${rows}</tbody></table>`;
  if (full) return cols.length > 14 ? `<div class="defile" tabindex="0" role="region" aria-label="Points manche par manche, à faire défiler">${table}</div>` : table;
  const bestN = +(s.scoring || {}).bestN || 0;
  const notes = [cols.length < slots.length ? `Manches ${from + 1} à ${from + cols.length} affichées, sur ${slots.length}.` : '', bestN ? `Seuls les ${bestN} meilleurs résultats de chaque joueur comptent.` : ''].filter(Boolean).join(' ');
  return `${table}
    <div class="season-other"><button type="button" class="link-btn" data-sopen="${s.id}">${list.length > 1 ? `Voir la saison et les ${list.length} joueurs` : 'Voir la saison'}</button>${notes ? `<span class="muted">${notes}</span>` : ''}</div>`;
}
/* Où en est une saison en cours : la manche en cours, sinon la prochaine date ; n est son numéro */
function seasonNow(s, idx = readIndex()) {
  const live = idx.find(m => m.seasonId === s.id && m.status === 'live'), nx = live ? null : nextNight(s);
  return { live, n: nx ? nx.n : roundNo(s, live ? live.id : '', idx), day: live ? playedDay(live) : nx ? nx.date : '', verb: live ? 'Reprendre' : nx && nx.t ? 'Ouvrir' : 'Lancer' };
}
const inDays = d => { const n = Math.round((dayDate(d) - dayDate(isoDay(new Date()))) / 864e5); return n === 0 ? 'Aujourd’hui' : n === 1 ? 'Demain' : `Dans ${n} jours`; };
const manches = n => `${n} manche${n > 1 ? 's' : ''}`;
const playedCount = (k, planned) => !planned ? `${manches(k)} jouée${k > 1 ? 's' : ''}.` : k > planned ? `${manches(k)} jouées, ${planned} prévue${planned > 1 ? 's' : ''}.` : `${manches(k)} jouée${k > 1 ? 's' : ''} sur ${planned}.`;
/* Page Saisons : la saison dont la prochaine manche est la plus proche en grand, puis les autres en cours, à venir et terminées */
function renderSeasonList() {
  const multi = hasGroups();
  if (!multi && seasonListGroup !== 'all') setListGroup('all');
  if (multi && seasonListGroup !== 'all' && !allGroupIds().includes(seasonListGroup)) setListGroup('all');
  const fg = seasonListGroup, inF = x => fg === 'all' || inGroup(x, fg);
  const chips = $('#groupChips');
  chips.hidden = !multi;
  chips.innerHTML = multi ? [['all', 'Tous'], ...allGroupIds().map(g => [g, groupName(g)])]
    .map(([g, l]) => `<button type="button" class="gchip ${g === fg ? 'on' : ''}" data-gf="${g}">${esc(l)}</button>`).join('') : '';
  const seasons = readSeasons().filter(inF), idx = readIndex();
  const grp = x => (multi && fg === 'all' ? groupName(x.groupId) + ', ' : '');
  const when = x => { const w = scheduleLabel(x).replace(' · ', ' à '); return grp(x) ? grp(x) + w.charAt(0).toLowerCase() + w.slice(1) : w; };
  const cur = seasons.filter(x => !x.closed && !x.upcoming).map(s => {
    return { s, ...seasonNow(s, idx), ...seasonStandings(s) };
  }).sort((a, b) => (a.day || '9').localeCompare(b.day || '9') || b.s.createdAt - a.s.createdAt);
  const rail = (x, cls = '') => {
    const planned = seasonPrizes(x.s).planned;
    return planned ? `<div class="s-rail ${cls}" aria-hidden="true">${Array.from({ length: planned }, (_, i) => `<i class="${i < x.done.length ? 'fait' : i === x.done.length ? 'proch' : ''}"></i>`).join('')}</div>` : '';
  };
  const hero = x => {
    const { s, done, day, n, live } = x, planned = seasonPrizes(s).planned, k = done.length;
    const count = playedCount(k, planned);
    return `<div class="une"><div><small class="une-etat">En cours</small><h3><button type="button" data-sopen="${s.id}">${esc(s.name)}</button></h3><p>${esc([capFirst(when(s) || grp(s).slice(0, -2)), count].filter(Boolean).join('. '))}</p></div>
      <div class="go">${day ? `<span><b>${live ? 'Manche en cours' : inDays(day)}</b>${esc(fmtDay(day))}</span>` : ''}<button type="button" class="btn primary" data-snight="${s.id}">${x.verb} la manche ${n}</button></div>${rail(x, 'tel')}</div>${seasonBoard(s, x, live)}`;
  };
  const section = (title, rows, head = '') => (rows ? `<h3 class="club-sub">${title}</h3><table class="club-list">${head}<tbody>${rows}</tbody></table>` : '');
  const name = s => `<button type="button" class="nm" data-sopen="${s.id}">${esc(s.name)}</button>`;
  const others = cur.slice(1).map(x => {
    const { s, list, done, day, n } = x, planned = seasonPrizes(s).planned;
    const lead = list[0] ? `${seasonLeaders(list)}${exAequo(list[0])} en tête, ${ptsLong(list[0].points)}` : 'pas encore de classement';
    return `<tr data-sopen="${s.id}"><td>${name(s)}<small>${esc(capFirst(grp(s) + lead))}</small></td>
      <td class="pc">${rail(x)}<span class="muted">${planned ? `${done.length} sur ${manches(planned)}` : manches(done.length)}</span></td><td class="pc">${day ? esc(fmtDay(day)) : ''}</td>
      <td class="right go-cell"><button type="button" class="btn" data-snight="${s.id}">${x.verb}<span class="pc"> la manche ${n}</span></button></td></tr>`;
  }).join('');
  const start = s => (validDay((s.schedule || {}).start) ? s.schedule.start : '');
  const soon = seasons.filter(x => x.upcoming && !x.closed).sort((a, b) => (start(a) || '9').localeCompare(start(b) || '9')).map(s => {
    const planned = seasonPrizes(s).planned;
    return `<tr data-sopen="${s.id}"><td>${name(s)}<small>${esc(capFirst([when(s) || grp(s).slice(0, -2), planned ? manches(planned) : ''].filter(Boolean).join(', ')))}</small></td>
      <td class="right when">${start(s) ? `<span class="pc">Commence </span>${esc(fmtDay(start(s)))}<small>${inDays(start(s)).toLowerCase()}</small>` : 'Date de début à choisir'}</td></tr>`;
  }).join('');
  const dm = (k, year) => dayDate(k).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
  const ended = seasons.filter(x => x.closed).sort((a, b) => (b.endedAt || b.createdAt) - (a.endedAt || a.createdAt)).map(s => {
    const { list, done } = seasonStandings(s), days = done.map(playedDay).sort(), first = days[0], last = days[days.length - 1];
    const period = !first ? '–' : first === last ? dm(last, true) : `du ${dm(first, first.slice(0, 4) !== last.slice(0, 4))} au ${dm(last, true)}`;
    return `<tr data-sopen="${s.id}"><td>${name(s)}<small class="tel">${esc(grp(s))}${manches(done.length)}</small>${grp(s) ? `<small class="pc">${esc(groupName(s.groupId))}</small>` : ''}</td>
      <td class="muted pc">${esc(period)}</td><td class="n right pc">${done.length}</td><td><b>${list[0] ? esc(seasonLeaders(list)) : '–'}</b></td><td class="n right">${list[0] ? list[0].points : ''}</td></tr>`;
  }).join('');
  $('#seasonSections').innerHTML = !seasons.length ? emptyState(['Aucune saison pour l’instant.', 'Une saison, c’est un championnat sur plusieurs tournois, appelés manches.', 'Chaque manche terminée rapporte des points : le classement se calcule tout seul.'],
    '<button type="button" class="btn primary" data-snew>＋ Préparer une nouvelle saison</button>')
    : (cur.length ? hero(cur[0]) : '') + section('Aussi en cours', others) + section('À venir', soon)
    + section('Terminées', ended, '<thead><tr><th>Saison</th><th class="pc">Période</th><th class="right pc">Manches</th><th>Champion</th><th class="right">Points</th></tr></thead>');
  $('#btnSeasonNew').hidden = !seasons.length;   // sans saison, l'état vide dit tout
  $('#btnSeasonNew').className = 'btn ' + (cur.length ? 'ghost' : 'primary');   // un seul bouton doré par écran
  // Autres classements (lecture seule)
  const years = [...new Set(idx.filter(m => inF(m) && m.status === 'done').map(m => playedDay(m).slice(0, 4)))].sort().reverse();
  $('#seasonOther').innerHTML = years.length ? '<span class="muted">Toutes saisons confondues :</span>'
    + years.map(y => `<button type="button" class="link-btn" data-vopen="year:${y}">année ${y}</button>`).join('')
    + '<button type="button" class="link-btn" data-vopen="all">depuis toujours</button>' : '';
}
// Les dates d'une saison à montrer : sans nombre de manches, on n'en invente pas
function shownNights(s) {
  const d = seasonDates(s);
  return seasonPrizes(s).planned ? d : d.filter(e => !e.skipped).slice(0, 1);
}
/* Les dates de la configuration : comme sur la page de la saison, cliquables pour sauter ou remettre */
function cfgDatesHtml(dates, clashDays, lock = []) {   // lock : dates qu'on ne peut pas toucher (sautées avant le brouillon)
  const today = isoDay(new Date()), real = dates.filter(e => !e.skipped), done = e => !!e.t && e.t.status === 'done';
  const next = real.find(e => e.date >= today && !done(e));
  return dates.map(e => {
    const off = !!e.t || lock.includes(e.date), double = clashDays.includes(e.date), gesture = off ? '' : e.skipped ? 'Remettre' : 'Sauter', what = e.skipped ? 'sautée' : `manche ${e.n}`;
    const note = e.skipped ? '' : done(e) ? 'jouée' : e.t ? (e.t.status === 'live' ? 'en cours' : 'préparée') : e.date < today ? 'pas jouée' : double ? '⚠ même jour' : e.date === today ? 'ce soir' : e === real[real.length - 1] ? 'dernière' : '';
    return `<li class="${cls(e.skipped && 'non', done(e) && 'faite', e === next && 'proch', double && 'double')}"><button type="button" data-day="${e.date}" ${off ? 'disabled' : ''} aria-label="${esc([fmtDay(e.date), what, note, gesture && gesture + ' cette date'].filter(Boolean).join(', '))}"><time datetime="${e.date}">${esc(shortDay(e.date))}</time><small>${what}</small><small class="note">${note || '&nbsp;'}</small>${gesture ? `<small class="geste">${gesture}</small>` : ''}</button></li>`;
  }).join('');
}
// « 12 manches, du … au … »
function datesSum(s, dates) {
  const real = dates.filter(e => !e.skipped), start = (s.schedule || {}).start, day = real.length ? real[0].date : validDay(start) ? start : '';
  if (!day) return 'Aucune date pour l’instant';
  return seasonPrizes(s).planned && real.length ? `${manches(real.length)}, du ${fmtDay(day)} au ${fmtDay(real[real.length - 1].date)}` : `Première manche le ${fmtDay(day)}`;
}
function cfgSumHtml(s, dates) {
  const sum = datesSum(s, dates), done = readIndex().filter(m => m.seasonId === s.id && m.status === 'done').length;
  const skipped = dates.filter(e => e.skipped).map(e => e.date);
  const more = sum.startsWith('Aucune') ? 'Choisissez le jour et la date de la première manche.'
    : !seasonPrizes(s).planned ? 'Indiquez le nombre de manches pour voir toutes les dates. Sans nombre, la saison continue chaque semaine jusqu’à ce que vous la terminiez.'
    : [done && `${manches(done)} déjà jouée${done > 1 ? 's' : ''}.`, skipped.length && `Pas de manche ${skipped.length > 1 ? 'les' : 'le'} ${dayList(skipped)}.`].filter(Boolean).join(' ');
  return `<p class="cfg-bilan">${sum}${more ? `<small>${more}</small>` : ''}</p>`;
}
/* Ce qu'un nouveau calendrier entraîne : à dire avant de l'enregistrer */
function calEffects(s, next) {
  const planned = seasonPrizes(next).planned, mine = readIndex().filter(m => m.seasonId === s.id), done = mine.filter(m => m.status === 'done').length;
  const starts = !!s.upcoming && !s.closed && validDay((next.schedule || {}).start) && next.schedule.start <= isoDay(new Date());   // des dates passées la feraient démarrer tout de suite
  const full = !!planned && done >= planned;
  const ends = !s.closed && !s.upcoming && !s.keepOpen && !!planned && !mine.some(m => m.status === 'live') && (full || (!!s.replaced && !datesLeft(next)));
  const text = [mine.length && `Le calendrier actuel est remplacé, alors que ${!done ? 'la saison a déjà des tournois' : `${manches(done)} ${done > 1 ? 'sont déjà jouées' : 'est déjà jouée'}`}.`,
    ends && (full ? 'Autant ou plus ont été jouées : la saison se terminera.' : 'La saison se terminera.'), starts && 'La saison démarrera tout de suite.'].filter(Boolean).join(' ');
  return { ends, starts, text };
}
/* Change les dates de la saison ouverte, et la première manche des saisons décalées avec elle (moves).
   « Annuler » remet les calendriers et les nombres de manches (pas proposé si la saison vient de finir ou de démarrer : cela ne se défait pas ainsi) */
function changeDates(fn, message, undoable = true, moves = []) {
  const list = readSeasons(), s = list.find(x => x.id === currentSeasonId); if (!s) return;
  const touched = [s, ...moves.map(m => list.find(x => x.id === m.id))];
  const before = touched.map(x => ({ id: x.id, schedule: x.schedule && clone(x.schedule), planned: seasonPrizes(x).planned }));
  fn(s); moves.forEach((m, i) => { const x = touched[i + 1]; x.schedule = { ...x.schedule, start: m.start }; });
  writeSeasons(list); renderSeason();
  toast(message(), undoable ? () => {
    const now = readSeasons();
    before.forEach(b => { const x = now.find(y => y.id === b.id); if (x) { x.schedule = b.schedule; x.prizes = { ...seasonPrizes(x), planned: b.planned }; } });
    writeSeasons(now); renderSeason();
  } : null);
}
const roundDays = x => seasonDates(x).filter(e => !e.skipped).map(e => e.date);
/* Les saisons préparées à la suite (même groupe, même jour, pas commencées) que ce nouveau calendrier rattrape :
   chacune recule après la précédente, jusqu'à la première semaine libre */
function followingShifts(before, after, list = readSeasons()) {
  let oldLast = roundDays(before).pop(), newLast = roundDays(after).pop();
  if (!seasonPrizes(before).planned || !seasonPrizes(after).planned || !oldLast || !newLast) return [];
  const idx = readIndex(), moves = [];
  const next = list.filter(x => x.id !== before.id && x.upcoming && !x.closed && inGroup(x, before.groupId) && x.schedule && +x.schedule.weekday === +before.schedule.weekday && !idx.some(m => m.seasonId === x.id))
    .map(x => ({ x, days: roundDays(x) })).filter(o => o.days[0] > oldLast).sort((a, b) => a.days[0].localeCompare(b.days[0]));   // une saison en parallèle n'est pas « à la suite »
  for (const { x, days } of next) {
    if (days[0] <= oldLast) continue;
    if (days[0] > newLast) break;
    const d = dayDate(newLast); do { d.setDate(d.getDate() + 1); } while (d.getDay() !== +x.schedule.weekday);
    const planned = seasonPrizes(x).planned, moved = { ...x, schedule: { ...x.schedule, start: isoDay(d) } }, now = roundDays(moved);
    moves.push({ id: x.id, name: x.name, was: days[0], start: moved.schedule.start, first: now[0], last: planned ? now[now.length - 1] : '' });
    if (!planned) break;
    oldLast = days[days.length - 1]; newLast = now[now.length - 1];
  }
  return moves;
}
/* Date remise : les saisons décalées à cause d'elle (ids) peuvent revenir d'une semaine, tant qu'elles n'ont pas commencé */
function returnShifts(after, ids, list = readSeasons()) {
  const idx = readIndex(), today = isoDay(new Date()), moves = [];
  let prevLast = roundDays(after).pop();
  for (const id of ids) {
    const x = list.find(y => y.id === id);
    if (!x || !x.upcoming || x.closed || !x.schedule || idx.some(m => m.seasonId === id)) break;
    const d = dayDate(x.schedule.start); d.setDate(d.getDate() - 7);
    const moved = { ...x, schedule: { ...x.schedule, start: isoDay(d) } }, days = roundDays(moved);
    if (!days.length || days[0] <= prevLast || days[0] <= today) break;
    moves.push({ id, name: x.name, start: moved.schedule.start, first: days[0], last: seasonPrizes(x).planned ? days[days.length - 1] : '' });
    prevLast = days[days.length - 1];
  }
  return moves;
}
// Une ligne par saison ; au-delà de quatre, on résume
const shiftList = moves => { const one = m => `« ${m.name} » ${m.last ? `du ${dayMonth(m.first)} au ${dayMonth(m.last)}` : `à partir du ${dayMonth(m.first)}`}`, end = moves[moves.length - 1];
  return (moves.length > 4 ? [...moves.slice(0, 3).map(one), `et ${moves.length - 3} autres, jusqu’au ${dayMonth(end.last || end.first)}`] : moves.map(one)).join('\n'); };
const movedText = (moves, verb) => (!moves.length ? '' : moves.length > 1 ? ` ${moves.length} saisons ${verb}s.` : ` « ${moves[0].name} » ${verb}.`);
const biteTitle = (s, moves) => `«\u00a0${s.name}\u00a0» déborde sur «\u00a0${moves[0].name}\u00a0»`;
/* Nombre de manches, jour ou première date changés : on prévient si la saison finit ou démarre (warn),
   puis, si elle déborde sur la suivante, on demande quoi faire. Rien n'est enregistré avant la réponse */
async function editDates(fn, message, warn = true) {
  const s = readSeasons().find(x => x.id === currentSeasonId); if (!s) return;
  const next = clone(s); fn(next);
  const fx = calEffects(s, next), moves = followingShifts(s, next);
  if (warn && (fx.ends || fx.starts) && !await askConfirm(`Changer les dates de « ${s.name} » ?\n\n${fx.text}`)) return renderSeason();
  const save = mv => changeDates(fn, () => message() + movedText(mv, 'décalée'), !fx.ends && !fx.starts, mv);
  if (!moves.length) return save([]);
  chooseModal(biteTitle(s, moves), `« ${s.name} » finirait le ${dayMonth(roundDays(next).pop())}, alors que « ${moves[0].name} » commence le ${dayMonth(moves[0].was)}.`, [
    { id: 'shift', label: 'Décaler la suite', desc: shiftList(moves) },
    { id: 'leave', label: 'Laisser tel quel', desc: 'Les deux saisons se chevaucheront.' },
  ], id => save(id === 'shift' ? moves : []), { cancel: renderSeason });
}
/* Sauter ou remettre une date. Une date sautée qui fait déborder la saison sur la suivante ouvre un brouillon :
   les dates touchées ensuite ne sont enregistrées qu'à « Valider », qui pose une seule question pour toute la fermeture (closureWindow).
   Ce que la fermeture a coûté est retenu sur chacune de ses dates (schedule.memo) pour le rendre quand une date est remise */
let skipDraft = null;   // { sid, days } : dates sautées pas encore enregistrées
const withSkips = (s, days, fewer = 0) => {
  const x = clone(s); x.schedule = { ...x.schedule, skipped: [...new Set([...((x.schedule || {}).skipped || []), ...days])] };
  if (fewer) x.prizes = { ...seasonPrizes(x), planned: seasonPrizes(x).planned - fewer };
  return x;
};
const draftSeason = s => (skipDraft && skipDraft.sid === s.id && !s.virtual ? withSkips(s, skipDraft.days) : s);
function toggleSkip(day) {
  const s = readSeasons().find(x => x.id === currentSeasonId); if (!s) return;
  const refocus = () => { const b = $(`#spDates [data-day="${day}"]`); if (b) b.focus({ preventScroll: true }); };
  if (skipDraft && skipDraft.sid === s.id) {
    const d = new Set(skipDraft.days); d.has(day) ? d.delete(day) : d.add(day);
    skipDraft = d.size ? { sid: s.id, days: [...d].sort() } : null;
    renderSeason(); return refocus();
  }
  const was = ((s.schedule || {}).skipped || []).includes(day), planned = seasonPrizes(s).planned, memo = ((s.schedule || {}).memo || {})[day];
  const change = (x, more, spend) => {
    const sk = new Set((x.schedule || {}).skipped || []), m = { ...(x.schedule || {}).memo };
    sk.has(day) ? sk.delete(day) : sk.add(day);
    delete m[day];
    if (spend) spend.closure.forEach(d => { if (m[d] && m[d].closure) m[d] = { ...m[d], fewer: m[d].fewer - 1 }; });   // la manche rendue ne l'est qu'une fois
    x.schedule = { ...x.schedule, skipped: [...sk], memo: m };
    if (more) x.prizes = { ...seasonPrizes(x), planned: seasonPrizes(x).planned + more };
  };
  const lastDay = () => roundDays(readSeasons().find(x => x.id === s.id)).pop();
  const apply = ({ moves = [], more = 0, spend } = {}) => {
    changeDates(x => change(x, more, spend),
      () => `${dayMonth(day)} : date ${was ? 'remise' : 'sautée'}.${lastDay() ? ` La saison ${more ? `repasse à ${manches(planned + more)} et finit` : 'finit maintenant'} le ${dayMonth(lastDay())}.` : ''}${movedText(moves, was ? 'ramenée' : 'décalée')}`,
      true, moves);
    refocus();
  };
  if (was) {
    // Remettre une date d'une fermeture : d'abord les manches retirées, puis la suite ramenée
    if (memo && memo.closure ? memo.fewer > 0 : memo && memo.fewer === planned) return apply({ more: 1, spend: memo && memo.closure ? memo : null });   // memo.fewer === planned : ancien format, une date à la fois
    const x = clone(s); change(x, 0);
    const back = memo && memo.ids ? returnShifts(x, memo.ids) : [];
    if (!back.length) return apply();
    return chooseModal('Ramener la suite ?', `Les saisons suivantes avaient été décalées à cause de la date du ${dayMonth(day)}.`, [
      { id: 'back', label: 'Ramener la suite', desc: shiftList(back) },
      { id: 'leave', label: 'Garder une semaine libre', desc: 'Les saisons suivantes ne bougent pas.' },
    ], id => apply({ moves: id === 'back' ? back : [] }));
  }
  if (!followingShifts(s, withSkips(s, [day])).length) return apply();
  skipDraft = { sid: s.id, days: [day] };
  renderSeason(); refocus();
  const bar = $('#spDraft'), r = bar && bar.getBoundingClientRect();   // au téléphone, la barre peut être sous l'écran : on la montre
  if (r && (r.bottom > innerHeight || r.top < 0)) bar.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
}
// La barre du brouillon, sous les dates
function draftBarHtml(s) {
  const n = skipDraft.days.length, moves = followingShifts(s, withSkips(s, skipDraft.days));
  return `<p><b>${n} date${n > 1 ? 's sautées, pas encore enregistrées' : ' sautée, pas encore enregistrée'}.</b><small>${moves.length ? `Sans ${n > 1 ? 'ces dates' : 'cette date'}, « ${esc(s.name)} » déborderait sur « ${esc(moves[0].name)} ». Sautez les autres dates de la fermeture : à l’étape suivante, vous choisirez de retirer des manches ou de décaler la suite.` : 'La saison ne déborde plus sur la suivante.'}</small></p>
    <button type="button" class="btn ghost" data-draft="cancel">Annuler</button><button type="button" class="btn primary" data-draft="ok">${moves.length ? 'Choisir quoi faire' : 'Enregistrer'}</button>`;
}
/* « Valider » le brouillon : combien de manches retirer à la saison, puis décaler ou non les suivantes. Rien n'est enregistré avant « Enregistrer » */
function closureWindow() {
  const s = readSeasons().find(x => x.id === currentSeasonId); if (!s || !skipDraft || skipDraft.sid !== s.id) return;
  const days = skipDraft.days, planned = seasonPrizes(s).planned, max = Math.max(0, Math.min(days.length, planned - 1));
  const at = k => { const x = withSkips(s, days, k); return { x, moves: followingShifts(s, x), last: roundDays(x).pop(), fx: calEffects(s, x) }; };
  const save = (k, shift) => {
    const { x, moves, last, fx } = at(k), mv = shift ? moves : [];
    const keep = k || mv.length ? { closure: days, fewer: k, ...(mv.length ? { ids: mv.map(m => m.id) } : {}) } : null;
    skipDraft = null;
    changeDates(y => {
      y.schedule = { ...y.schedule, skipped: x.schedule.skipped, ...(keep ? { memo: { ...(y.schedule || {}).memo, ...Object.fromEntries(days.map(d => [d, keep])) } } : {}) };
      y.prizes = { ...seasonPrizes(y), planned: planned - k };
    }, () => `${capFirst(dayList(days))} : date${days.length > 1 ? 's sautées' : ' sautée'}.${last ? ` La saison ${k ? `passe à ${manches(planned - k)} et ` : ''}finit le ${dayMonth(last)}.` : ''}${movedText(mv, 'décalée')}`, !fx.ends, mv);
  };
  const first = at(0).moves;
  if (!first.length) return save(0, false);   // plus de débordement : rien à demander
  let k = 0, shift = true;
  const ov = document.createElement('div');
  ov.className = 'modal-ov';
  const draw = () => {
    const { moves, last, fx } = at(k), weeks = moves.length ? Math.round((dayDate(moves[0].first) - dayDate(moves[0].was)) / 6048e5) : 0;
    const nextDays = new Set(moves.flatMap(m => roundDays(readSeasons().find(y => y.id === m.id) || {}))), clash = roundDays(at(k).x).filter(d => nextDays.has(d));
    const focus = document.activeElement && document.activeElement.dataset.cwk;
    ov.innerHTML = `<div class="modal cw-box" role="dialog" aria-modal="true" aria-labelledby="cwTitle"><h3 id="cwTitle">${days.length} date${days.length > 1 ? 's sautées' : ' sautée'}</h3><p class="muted">${esc(capFirst(dayList(days)))}.</p>
      <div class="cw-q"><b>« ${esc(s.name)} »</b>${max ? `<div class="cw-step"><button type="button" class="btn" data-cwk="-1" aria-label="Une manche retirée de moins" ${k ? '' : 'disabled'}>−</button><output aria-live="polite">${k}</output><button type="button" class="btn" data-cwk="1" aria-label="Une manche retirée de plus" ${k < max ? '' : 'disabled'}>+</button><span>manche${k > 1 ? 's retirées' : ' retirée'}</span></div>` : ''}
        <p class="cw-res">${k ? `Se joue en ${manches(planned - k)}` : `Garde ses ${manches(planned)}`} et finit le ${dayMonth(last)}.${fx.ends ? ' ⚠ La saison se terminera.' : ''}</p></div>
      <div class="cw-q"><b>Les saisons suivantes</b>${moves.length
        ? `<label class="cw-opt"><input type="radio" name="cwShift" value="1" ${shift ? 'checked' : ''}> Décaler de ${weeks} semaine${weeks > 1 ? 's' : ''}<small>${esc(shiftList(moves))}</small></label>
           <label class="cw-opt"><input type="radio" name="cwShift" value="" ${shift ? '' : 'checked'}> Ne pas bouger<small>${clash.length ? `${esc(capFirst(dayList(clash)))} : deux manches le même soir.` : 'Les deux saisons se chevaucheront.'}</small></label>`
        : `<p class="cw-res">Rien ne bouge : « ${esc(first[0].name)} » commence toujours le ${dayMonth(first[0].was)}.</p>`}</div>
      <div class="modal-actions"><button type="button" class="btn ghost" data-cwback>Retour aux dates</button><button type="button" class="btn primary" data-cwsave>Enregistrer</button></div></div>`;
    const f = focus && ov.querySelector(`[data-cwk="${focus}"]:enabled`); (f || ov.querySelector('[data-cwsave]')).focus();
  };
  const close = overlayClose(ov);
  ov.addEventListener('change', e => { if (e.target.name === 'cwShift') shift = !!e.target.value; });
  ov.addEventListener('click', e => {
    if (e.target === ov || e.target.closest('[data-cwback]')) return close();   // le brouillon reste
    if (e.target.closest('[data-cwsave]')) { close(); return save(k, shift); }
    const b = e.target.closest('[data-cwk]'); if (b) { k = Math.min(max, Math.max(0, k + +b.dataset.cwk)); draw(); }
  });
  document.body.appendChild(ov); draw();
}
/* « Choisir sur le calendrier » : glisser = première et dernière manche, clic = première seulement.
   Rien n'est enregistré avant « Garder ces dates » */
function calWindow() {
  const s = readSeasons().find(x => x.id === currentSeasonId); if (!s) return;
  const sch = { skipped: [], ...s.schedule }, pz = seasonPrizes(s), today = isoDay(new Date()), narrow = matchMedia('(max-width: 760px)').matches;
  const draft = { ...s, schedule: { ...sch }, prizes: { ...pz } }, others = otherNights(s.groupId || '', s.id);
  const first = validDay(sch.start) ? sch.start : today;
  let month = monthOf(narrow && first < today ? today : first), changed = false;   // un seul mois au téléphone : celui en cours
  const ov = document.createElement('div');
  ov.className = 'modal-ov';
  const draw = () => {
    const a = document.activeElement, keepFocus = ov.contains(a) && (a.dataset.calday ? `[data-calday="${a.dataset.calday}"]` : a.dataset.calnav ? `[data-calnav="${a.dataset.calnav}"]` : '');
    const dates = shownNights(draft), warn = changed ? calEffects(s, draft).text : '';
    ov.innerHTML = `<div class="modal cal-box" role="dialog" aria-modal="true" aria-labelledby="calTitle"><h3 id="calTitle">Choisir les dates</h3>
      <p class="muted">${narrow ? 'Touchez le jour de la première manche. Le nombre de manches ne change pas.' : 'Glissez de la première à la dernière manche. Un simple clic change seulement la première.'}</p>
      ${miniCals(month, dates, others)}${calInfo(dates, others)}
      <div class="cal-foot"><p aria-live="polite">${datesSum(draft, dates)}${warn ? `<small>⚠ ${esc(warn)}</small>` : ''}</p>
        <div class="modal-actions"><button type="button" class="btn ghost" data-cancel>Annuler</button><button type="button" class="btn primary" data-keep>Garder ces dates</button></div></div></div>`;
    const f = keepFocus && ov.querySelector(keepFocus); if (f) f.focus({ preventScroll: true });
  };
  const pick = (from, planned) => {
    draft.schedule = { ...sch, start: from, weekday: dayDate(from).getDay() };
    if (planned) draft.prizes = { ...pz, planned };
    changed = true; draw();
  };
  const close = overlayClose(ov);
  const keep = () => {
    close(); if (!changed) return;
    const { start, weekday } = draft.schedule, planned = draft.prizes.planned;
    editDates(x => { x.schedule = { skipped: [], ...x.schedule, start, weekday }; x.prizes = { ...seasonPrizes(x), planned }; },
      () => (planned ? `${manches(planned)} à partir du ${fmtDay(start)}.` : `Première manche le ${fmtDay(start)}.`), false);
  };
  bindCalDrag(ov, (from, to) => pick(from, rangeRounds(from, to, sch.skipped)), sch.skipped);
  let pressed = null;
  ov.addEventListener('pointerdown', e => { pressed = e.target; });
  ov.addEventListener('click', e => {
    if ((e.target === ov && pressed === ov) || e.target.closest('[data-cancel]')) return close();   // un glissé qui déborde ne ferme pas
    if (e.target.closest('[data-keep]')) return keep();
    const nav = e.target.closest('[data-calnav]'); if (nav) { month = shiftMonth(month, +nav.dataset.calnav); return draw(); }
    const d = e.target.closest('[data-calday]'); if (d) pick(d.dataset.calday);
  });
  document.body.appendChild(ov); draw();
  ov.querySelector('[data-keep]').focus();
}
/* ---------- Petit calendrier ITM ----------
   Les manches de la saison (bordeaux) et celles des autres saisons du même groupe (doré), avec leur dernière manche (◆) :
   en préparant une nouvelle saison, on voit où s'arrête la précédente et si deux manches tombent le même jour. */
const monthOf = k => k.slice(0, 7);
const shiftMonth = (mk, n) => { const [y, m] = mk.split('-').map(Number), d = new Date(y, m - 1 + n, 1, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function otherNights(groupId, exceptId, openOnly) {
  const map = {}, ends = [], idx = readIndex(), today = isoDay(new Date());
  readSeasons().filter(x => x.id !== exceptId && inGroup(x, groupId) && !(openOnly && x.closed)).forEach(x => {
    const d = seasonDates(x, idx).filter(e => !e.skipped); if (!d.length) return;
    const last = d[d.length - 1].date;
    d.forEach(e => (map[e.date] = map[e.date] || []).push({ name: x.name, n: e.n, last: e.date === last }));
    if (last >= today) ends.push({ name: x.name, last, upcoming: !!x.upcoming && !x.closed });
  });
  return { map, ends: ends.sort((a, b) => a.last.localeCompare(b.last)) };
}
const nightState = (e, today) => (!e || e.skipped ? '' : e.t ? (e.t.status === 'done' ? 'done' : '') : e.date < today ? 'missed' : '');
function miniCal(month, mine, others) {
  const [y, m] = month.split('-').map(Number), first = new Date(y, m - 1, 1, 12), today = isoDay(new Date());
  const mineMap = Object.fromEntries(mine.map(e => [e.date, e]));
  const d = new Date(first); d.setDate(1 - ((first.getDay() + 6) % 7));   // la semaine commence le lundi
  const dow = [1, 2, 3, 4, 5, 6, 0].map(n => `<span class="mcal-dow">${esc(new Date(2026, 0, 4 + n).toLocaleDateString(LOCALE, { weekday: 'narrow' }))}</span>`).join('');
  let cells = '';
  for (let i = 0; i < 42; i++, d.setDate(d.getDate() + 1)) {
    if (i === 35 && d.getMonth() !== m - 1) break;
    const k = isoDay(d), me = mineMap[k], ot = others.map[k] || [];
    const cls = ['mcal-d', d.getMonth() !== m - 1 ? 'out' : '', k === today ? 'today' : '', me ? (me.skipped ? 'skip' : 'mine') : '', ot.length ? 'other' : '', me && !me.skipped && ot.length ? 'clash' : '', me && me.n === 1 ? 'first' : '', nightState(me, today)].filter(Boolean).join(' ');
    const tip = [me ? (me.skipped ? T('Date sautée', 'Skipped date', 'Fecha saltada') : `${T('Cette saison', 'This season', 'Esta temporada')} · ${T('manche', 'round', 'jornada')} ${me.n}${{ done: ' · jouée', missed: ' · pas jouée' }[nightState(me, today)] || ''}`) : '',
      ...ot.map(o => `${o.name} · ${T('manche', 'round', 'jornada')} ${o.n}${o.last ? ' · ' + T('dernière', 'last', 'última') : ''}`)].filter(Boolean).join('\n');
    const fin = ot.some(o => o.last) ? '<span class="fin">◆</span>' : '';
    cells += `<button type="button" class="${cls}" data-calday="${k}" title="${esc(tip)}">${d.getDate()}${fin}</button>`;
  }
  return `<div class="mcal"><div class="mcal-head"><button type="button" data-calnav="-1" aria-label="${esc(T('Mois précédent', 'Previous month', 'Mes anterior'))}">‹</button>
    <b>${esc(cap(first.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' })))}</b>
    <button type="button" data-calnav="1" aria-label="${esc(T('Mois suivant', 'Next month', 'Mes siguiente'))}">›</button></div>
    <div class="mcal-grid">${dow}${cells}</div></div>`;
}
// Six mois : assez pour glisser sur toute une saison (un seul au téléphone)
function miniCals(month, mine, others) {
  const today = isoDay(new Date()), has = st => mine.some(e => nightState(e, today) === st);
  return `<div class="mcals">${Array.from({ length: 6 }, (_, i) => miniCal(shiftMonth(month, i), mine, others)).join('')}</div>
    <div class="mcal-legend"><span><i class="lg-mine"></i>${T('Cette saison', 'This season', 'Esta temporada')}</span>${has('done') ? '<span><i class="lg-done"></i>Manche jouée</span>' : ''}${has('missed') ? '<span><i class="lg-missed"></i>Pas jouée</span>' : ''}<span><i class="lg-other"></i>${T('Autres saisons', 'Other seasons', 'Otras temporadas')}</span><span>◆ ${T('dernière manche', 'last round', 'última jornada')}</span></div>`;
}
/* De from à to : une manche par semaine, les dates sautées ne comptent pas */
function rangeRounds(from, to, skipped = []) {
  let n = 0;
  for (const d = dayDate(from); isoDay(d) <= to && n < 100; d.setDate(d.getDate() + 7)) if (!skipped.includes(isoDay(d))) n++;
  return n;
}
/* Glisser à la souris de la première à la dernière manche. Au doigt, le geste sert à faire défiler la page.
   Les écouteurs sont sur el : le calendrier peut être redessiné sans les perdre */
function bindCalDrag(el, onRange, skipped = []) {
  el.addEventListener('pointerdown', e => {
    const a = e.target.closest('[data-calday]'); if (!a || e.pointerType !== 'mouse' || e.button) return;
    e.preventDefault();   // pas de texte sélectionné pendant le geste
    const from = a.dataset.calday; let to = from;
    // seules les futures manches s'allument : le jour de la première, hors dates sautées
    const paint = (x, y) => $$('[data-calday]', el).forEach(c => { const k = c.dataset.calday; c.classList.toggle('drag', k >= x && k <= y && dayDate(k).getDay() === dayDate(x).getDay() && !skipped.includes(k)); });
    const move = ev => {
      const hit = document.elementFromPoint(ev.clientX, ev.clientY), c = hit && hit.closest('[data-calday]');
      if (c && el.contains(c)) { to = c.dataset.calday; paint(...[from, to].sort()); }
    };
    const up = () => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      const [x, y] = [from, to].sort();
      paint('1', '0');
      if (dayDate(y) - dayDate(x) > 6.5 * 864e5) onRange(x, y);   // au moins deux manches : un geste court ne change rien
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
}
/* Sous le calendrier : où s'arrêtent les autres saisons, et les manches qui tombent le même jour */
function calInfo(mine, others) {
  const clash = mine.filter(e => !e.skipped && others.map[e.date]);
  const names = [...new Set(clash.flatMap(e => others.map[e.date].map(o => o.name)))];
  return `<div class="mcal-info">${others.ends.map(e => `<span>« ${esc(e.name)} »${e.upcoming ? ' (' + T('à venir', 'upcoming', 'próxima') + ')' : ''} : ${T('dernière manche le', 'last round on', 'última jornada el')} <b>${esc(fmtDay(e.last))}</b></span>`).join('')}
    ${clash.length ? `<span class="warn">⚠ ${T(`${clash.length} manche${clash.length > 1 ? 's' : ''} en même temps que « ${names.join(' », « ')} »`, `${clash.length} round${clash.length > 1 ? 's' : ''} at the same time as “${names.join('”, “')}”`, `${clash.length} jornada${clash.length > 1 ? 's' : ''} a la vez que «${names.join('», «')}»`)}</span>` : ''}</div>`;
}
// Chaque saisie redessine la page : si seules les valeurs changent, on garde les champs, sinon le curseur se perd
function fillFields(el, html) {
  const t = document.createElement('template'); t.innerHTML = html;
  const old = $$('input', el), neu = $$('input', t.content);
  if (old.length && old.length === neu.length && el.textContent === t.content.textContent) old.forEach((x, i) => { x.value = neu[i].getAttribute('value') || ''; });
  else el.innerHTML = html;
}
/* ---------- La page d'une saison : le nom dans le bandeau, un seul bouton doré, le reste dans ⋯ ---------- */
/* Dates à venir partagées avec une autre saison pas terminée du même groupe */
function sameDay(s) {
  if (s.closed || s.virtual) return { days: [], names: [] };
  const today = isoDay(new Date()), others = otherNights(s.groupId || '', s.id, true);
  const days = seasonDates(s).filter(e => !e.skipped && e.date >= today && !(e.t && e.t.status === 'done') && others.map[e.date]).map(e => e.date);
  return { days, names: [...new Set(days.flatMap(d => others.map[d].map(o => o.name)))] };
}
const dayMonth = (k, year) => dayDate(k).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });
// « 10, 17 et 24 janvier » : le mois n'est écrit qu'à sa dernière date
const dayList = l => l.map((d, i) => (i < l.length - 1 && l[i + 1].slice(0, 7) === d.slice(0, 7) ? dayDate(d).getDate() : dayMonth(d))).join(', ').replace(/, ([^,]*)$/, ' et $1');
function clashHtml({ days, names }, link = true) {
  const n = days.length;
  return n ? `<p class="s-alerte"><b>⚠ ${n > 1 ? `${n} manches tombent` : 'Une manche tombe'} le même jour qu’une manche de « ${esc(names.join(' », « '))} »</b> : ${n > 1 ? 'les' : 'le'} ${dayList(days)}.${link ? ' <button type="button" class="link-btn" data-sp="nights">Changer les dates</button>' : ''}</p>` : '';
}
/* Dernière manche tout juste jouée et champion pas encore découvert : la page ne dit rien */
const champSecret = s => S.seasonId === s.id && isFinished() && !S.endChamp && !!(endResult().rank || {}).final;

/* Avant la première manche : les dates et les lots */
function seasonPlanHtml(s, clash) {
  const pz = seasonPrizes(s), start = (s.schedule || {}).start, today = isoDay(new Date());
  let cal = seasonDates(s);
  if (!cal.length && validDay(start)) cal = [{ date: start }];
  if (!pz.planned) cal = cal.filter(e => !e.skipped).slice(0, 1);   // sans nombre de manches, on n'en invente pas
  const real = cal.filter(e => !e.skipped), next = real.find(e => e.date >= today);
  const li = e => {
    const double = clash.days.includes(e.date);
    const note = e.skipped ? 'pas de manche' : double ? `aussi ${esc(clash.names.join(', '))}` : e === real[0] ? 'première' : e === real[real.length - 1] ? 'dernière' : '&nbsp;';
    return `<li class="${cls(e.skipped && 'non', e === next && !s.closed && 'proch', double && 'double')}"><time datetime="${e.date}">${esc(shortDay(e.date))}</time><small>${note}</small></li>`;
  };
  const lots = (l, n) => `<ol>${Array.from({ length: n }, (_, i) => `<li><i>${ordinal(i + 1)}</i>${esc(String(l[i] || '').trim() || 'lot à définir')}</li>`).join('')}</ol>`;
  const L = lotCount(pz), nl = s.nightLots || { places: 0, lots: [] }, N = lotCount(nl);
  return `${cal.length ? `<h3 class="s-sub">${pz.planned ? manches(pz.planned) : 'Première manche'}</h3><ol class="s-dates">${cal.map(li).join('')}</ol>` : '<p class="muted">Aucune date pour l’instant.</p>'}
    <div class="s-lots"><section class="fin"><h3 class="s-sub">À gagner en fin de saison</h3>${L ? lots(pz.lots, L) : `<p class="muted">Aucun lot prévu.${s.closed ? '' : ' <button type="button" class="link-btn" data-sp="lots">Ajouter des lots</button>'}</p>`}</section>
    ${N ? `<section><h3 class="s-sub">À gagner à chaque manche</h3>${lots(nl.lots, N)}</section>` : ''}</div>`;
}
/* Statistiques : une colonne vide pour tout le monde ne s'affiche pas */
function seasonStatsHtml(s, list) {
  const avg = p => p.sumPlace / p.played;
  const cols = [['points', 'Points', 'pc'], ['played', s.virtual ? 'Tournois' : 'Manches', ''], ['wins', 'Victoires', ''], ['podiums', 'Podiums', 'pc'],
    ['itm', freeClub() ? 'Lots de manche' : 'Places payées', 'pc'], ...(freeClub() ? [] : [['gains', 'Gains', 'pc']]), ['kos', 'KO', ''], ['best', 'Meilleure place', 'pc'], ['avg', 'Place moyenne', 'pc']]
    .filter(([k]) => k === 'avg' || list.some(p => p[k]));
  const SORTS = { rank: p => p.i, name: p => p.name.toLowerCase(), avg };
  const key = seasonSort.key, up = ['rank', 'name', 'best', 'avg'].includes(key), dir = seasonSort.dir || (up ? 1 : -1), get = SORTS[key] || (p => p[key]);
  const rows = list.map((p, i) => ({ ...p, i })).sort((a, b) => { const x = get(a), y = get(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.i - b.i; });
  const th = (k, label, c) => `<th class="${c}" scope="col"${key === k ? ` aria-sort="${dir < 0 ? 'descending' : 'ascending'}"` : ''}><button type="button" data-sort="${k}">${label}</button></th>`;
  const val = (p, k) => (k === 'avg' ? avg(p).toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : !p[k] ? '–' : k === 'best' ? ordinal(p.best) : k === 'gains' ? fmtMoney(p.gains) : p[k]);
  const ega = hasTies(list), sid = s.virtual ? '' : s.id;
  return `<table class="club-list s-stats"><thead><tr>${th('rank', 'N°', 'rg')}${th('name', 'Joueur', 'pl')}${cols.map(([k, l, c]) => th(k, l, cls('right', c))).join('')}${ega ? '<th class="ega"></th>' : ''}</tr></thead>
    <tbody>${rows.map(p => `<tr data-profile="${esc(p.key)}" data-season="${sid}"><td class="rg">${p.rank}</td><td class="pl"><button type="button" class="nm" data-who="${esc(p.key)}" data-season="${sid}">${esc(p.name)}</button></td>
      ${cols.map(([k, , c]) => `<td class="${cls('n', 'right', c, k !== 'avg' && !p[k] && 'z', k === 'points' && 'pts')}">${val(p, k)}</td>`).join('')}${ega ? `<td class="ega" data-ega="${esc(p.key)}"></td>` : ''}</tr>`).join('')}</tbody></table>`;
}
/* Téléphone : le calendrier en liste, ce qui reste à jouer puis les résultats, les plus récents d'abord */
function seasonRoundsHtml(s, done, live, clash) {
  const slots = seasonSlots(s, done, live), played = done.length, today = isoDay(new Date()), planned = seasonPrizes(s).planned;
  const todo = slots.slice(played).map((c, j) => {
    const double = clash.days.includes(c.day);
    const note = !j ? (live ? 'en cours' : c.day === today ? 'ce soir' : 'prochaine') : double ? '⚠ même jour' : (c.n || played + j + 1) === planned ? 'dernière' : '';
    return `<tr class="${cls('av', double && 'double')}"><td class="jour">${c.day ? esc(shortDay(c.day)) : '–'}</td><td>Manche ${c.n || played + j + 1}</td><td class="right">${note}</td></tr>`;
  }).join('');
  const past = slots.slice(0, played).map((c, i) => `<tr data-round="${c.t.id}"><td class="jour">${esc(shortDay(c.day))}</td><td><button type="button" class="nm">${esc(metaOf(c.t).winner)}</button><small>gagne la manche ${i + 1}</small></td><td class="right muted">${c.t.entrants.length} joueurs</td></tr>`).reverse().join('');
  return `${todo ? `<table class="club-list s-rounds"><tbody>${todo}</tbody></table><h3 class="s-sub">Déjà jouées</h3>` : ''}<table class="club-list s-rounds"><tbody>${past}</tbody></table>`;
}
function scoringHtml(s) {
  const sc = { ...defaultScoring(), ...s.scoring }, bonus = [sc.ko && `${ptsLong(sc.ko)} par KO`, sc.participation && `${ptsLong(sc.participation)} de participation`, sc.itm && `${ptsLong(sc.itm)} pour une place récompensée`].filter(Boolean);
  const base = sc.mode === 'f1' ? `Les 10 premiers de chaque manche marquent ${F1.join(', ')} points.` : sc.mode === 'custom' ? `Points par place à chaque manche, à partir du 1er : ${esc(sc.custom)}.`
    : 'À chaque manche, le dernier marque 1 point, l’avant-dernier 2, et ainsi de suite jusqu’au vainqueur.';
  return `<details class="s-calcul"><summary>Comment le classement est calculé</summary><p>${base}${bonus.length ? ` En plus : ${bonus.join(', ')}.` : ''}${sc.bestN ? ` Seuls les ${sc.bestN} meilleurs résultats de chaque joueur comptent, les autres sont barrés.` : ''}</p>
    <p>À égalité de points : le plus de victoires, puis la meilleure place, puis les KO entre les joueurs à égalité (mis moins subis), puis le total de KO, puis les résultats suivants (2e meilleur, 3e…). Si tout est égal, ils sont classés ex aequo et le lot est à départager.</p></details>`;
}
const SHARE_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 7.5 12 4l4 3.5M6 11H5v9h14v-9h-1"/></svg>';
/* Le bandeau et le contenu de la page ; view = rank, settings ou tournaments */
function seasonPageHtml(s, data, narrow) {
  const back = txt => `<button type="button" class="back-link" data-sp="back">← ${esc(txt)}</button>`;
  if (seasonView !== 'rank') return { head: `${back(s.name)}<div class="une"><div><h2>${seasonView === 'settings' ? 'Configurer la saison' : 'Ajouter ou retirer des tournois'}</h2></div></div>`, body: '' };
  const { list, done } = data, pz = seasonPrizes(s), sch = s.schedule || {}, start = validDay(sch.start) ? sch.start : '';
  const when = scheduleLabel(s).replace(' · ', ' à '), hour = sch.time ? ` à ${fmtHour(sch.time)}` : '';
  const secret = !s.virtual && !s.upcoming && champSecret(s);
  const gold = (act, txt) => `<button type="button" class="btn primary" ${act}>${txt}</button>`;
  const date = (day, label) => `<span><b>${label || inDays(day)}</b>${esc(fmtDay(day) + hour)}</span>`;
  let sub, go = '', champ = '', body;
  const clash = sameDay(s);
  if (s.virtual) {
    sub = `${done.length} tournoi${done.length > 1 ? 's' : ''} terminé${done.length > 1 ? 's' : ''}, ${list.length} joueur${list.length > 1 ? 's' : ''}. Barème : nombre de joueurs − place + 1.`;
    if (list.length) go = gold('data-sp="share"', 'Partager le classement');
    body = list.length ? seasonStatsHtml(s, list) : '<p class="muted">Aucun tournoi terminé pour l’instant.</p>';
  } else if (s.upcoming && !s.closed) {
    sub = `Saison à venir.${when ? ' ' + when + '.' : ''}`;
    go = (start ? date(start) : '') + gold('data-sp="config"', 'Configurer la saison');
    // On ne le dit que si les deux saisons se chevauchent
    const goesOn = start ? activeSeasons(readSeasons(), s.groupId || '').map(x => ({ x, last: seasonPrizes(x).planned ? (seasonDates(x).filter(e => !e.skipped).pop() || {}).date : '' })).filter(o => o.last >= start) : [];
    body = `<p class="s-info">${start ? `La saison démarrera toute seule le ${esc(fmtDay(start))}.` : 'Choisissez la date de sa première manche.'}${goesOn.map(o => ` « ${esc(o.x.name)} » continue jusqu’au ${dayMonth(o.last)}.`).join('')}</p>${clashHtml(clash)}${seasonPlanHtml(s, clash)}`;
  } else if (s.closed) {
    const days = done.map(playedDay).sort(), first = days[0], last = days[days.length - 1];
    sub = `Saison terminée.${first ? ` ${manches(done.length)}, ${first === last ? `le ${dayMonth(last, true)}` : `du ${dayMonth(first, first.slice(0, 4) !== last.slice(0, 4))} au ${dayMonth(last, true)}`}.` : ''}`;
    if (list.length) {
      go = gold('data-sp="share"', 'Partager le classement');
      const un = list.filter(p => p.rank === 1), c = un[0], lot = seasonLot(c, pz);
      champ = `<div class="s-champ">${un.map(p => `<button type="button" class="${p.name.length > 12 ? 'long' : ''}" data-who="${esc(p.key)}" data-season="${s.id}">${esc(p.name)}</button>`).join('')}
        <p>${un.length > 1 ? `remportent la saison, ex aequo avec ${ptsLong(c.points)}` : `remporte la saison avec ${ptsLong(c.points)}${c.wins ? ` et ${c.wins} victoire${c.wins > 1 ? 's' : ''}` : ''}`}</p>${lot ? `<p class="gain">${esc(lot)}</p>` : ''}</div>`;
    }
  } else {
    const now = seasonNow(s);
    sub = `${when ? when + '. ' : ''}${done.length ? playedCount(done.length, pz.planned) : 'Aucune manche jouée.'}${pz.planned && done.length >= pz.planned ? ' Toutes les manches prévues sont jouées : celle-ci s’ajoute.' : ''}`;
    go = (now.day ? date(now.day, now.live && 'Manche en cours') : '') + gold(`data-snight="${s.id}"`, `${now.verb} la manche ${now.n}`);
  }
  if (secret) {
    sub = 'La dernière manche est jouée.'; champ = ''; go = gold('data-sp="reveal"', 'Découvrir le champion');
    body = '<p class="s-info">Le champion et le classement s’affichent quand vous le décidez.</p>';
  } else if (body === undefined) {
    if (!done.length) {
      // Avant la 1re manche : dire sur quel format elle va démarrer (sinon c'est une surprise)
      const src = s.template ? null : roundSource(s);
      const lines = s.template ? formatLines(s) : [`<span>Pas encore choisi. Sans choix, la manche 1 ${src ? `reprendra « ${esc(src.name)} », votre dernier tournoi` : 'démarrera avec les réglages par défaut de l’appli'}.</span>`];
      const fmt = !s.closed && !s.upcoming && !s.virtual ? `<section class="s-format"><div class="s-fhead"><h3 class="s-sub">Format des manches</h3><button type="button" class="btn small-btn" data-sp="format">${s.template ? 'Modifier' : 'Choisir le format'}</button></div>${lines.map(l => `<p>${l}</p>`).join('')}</section>` : '';
      body = fmt + clashHtml(clash) + seasonPlanHtml(s, clash);
    }
    else {
      const live = readIndex().find(m => m.seasonId === s.id && m.status === 'live');
      const v = seasonTab === (narrow ? 'places' : 'rounds') ? 'rank' : seasonTab;   // Places : ordinateur ; Manches : téléphone
      const chip = (k, label, c = '') => `<button type="button" class="${cls('gchip', c, v === k && 'on')}" aria-pressed="${v === k}" data-sp="tab-${k}">${label}</button>`;
      const two = (pc, tel) => `<span class="pc">${pc}</span><span class="tel">${tel}</span>`;
      body = `${clashHtml(clash)}<div class="s-outils"><div>${chip('rank', two('Points', 'Classement'))}${chip('places', 'Places', 'pc')}${chip('rounds', 'Manches', 'tel')}${chip('stats', two('Statistiques', 'Stats'))}</div>
        ${s.closed ? '' : `<button type="button" class="btn ghost s-partage" data-sp="share" aria-label="Partager le classement">${SHARE_ICO}<span class="pc">Partager le classement</span></button>`}</div>
        ${v === 'stats' ? seasonStatsHtml(s, list) : v === 'rounds' ? seasonRoundsHtml(s, done, live, clash) : seasonBoard(s, data, live, { places: v === 'places', clash: clash.days })}${scoringHtml(s)}`;
    }
  }
  const dots = s.virtual ? '' : '<button type="button" class="btn ghost s-dots" data-sp="more" aria-label="Plus d’actions sur la saison">⋯</button>';
  return { head: `${back('Saisons')}<div class="${cls('une', champ && 'petit')}"><div><h2>${esc(s.name)}</h2><p>${esc(sub)}</p></div><div class="go">${go}${dots}</div>${champ}</div>`, body };
}
async function seasonAction(b) {
  const act = b.dataset.sp, s = readSeasons().find(x => x.id === currentSeasonId);
  if (b.closest('#rowMenu')) $('#rowMenu').hidePopover();
  if (act === 'share') return openRowMenu(b, [['data-share="copy"', 'Copier pour WhatsApp'], ['data-share="csv"', 'Télécharger pour Excel'], ['data-share="print"', 'Imprimer']]);
  if (act === 'more' && s) {
    const config = ['data-sp="config"', 'Configurer la saison'];
    return openRowMenu(b, s.closed ? [config, ['data-sp="reopen"', 'Rouvrir la saison']] : s.upcoming ? [['data-sp="startnow"', 'Démarrer la saison maintenant']] : [config, ['data-sp="tournaments"', 'Ajouter ou retirer des tournois']]);
  }
  if (act === 'startnow') return startSeasonNow(currentSeasonId);
  if (act === 'format') return pickSeasonFormat();
  if (act === 'reopen') return $('#btnSeasonClose').click();
  if (act === 'reveal') { S.endChamp = true; showTab('tournoi'); return setEndHidden(false); }   // l'écran du champion, que la TV suit
  if (act.startsWith('tab-')) { seasonTab = act.slice(4); return renderSeason(); }
  if (act === 'back') { if (seasonView === 'rank') seasonOpen = false; else seasonView = 'rank'; }
  else if (act === 'tournaments') seasonView = act;
  else { seasonView = 'settings'; cfgView = act === 'config' ? 'season' : act; }   // config, nights, lots
  renderSeason(); window.scrollTo(0, 0);
}
function renderSeason() {
  seasonTick();
  $('#seasonList').hidden = seasonOpen;
  $('#seasonMain').hidden = !seasonOpen;
  if (!seasonOpen) return renderSeasonList();
  const seasons = readSeasons().filter(x => inGroup(x, currentGroupId));
  const season = seasons.find(s => s.id === currentSeasonId) || virtualSeason(currentSeasonId);
  if (!season) { seasonOpen = false; return renderSeason(); }
  if (season.virtual) seasonView = 'rank';   // « année » et « depuis toujours » : le classement seul
  $$('#tab-saison .sv-pane').forEach(el => { el.hidden = el.dataset.pane !== seasonView; });
  const sc = { ...defaultScoring(), ...season.scoring };
  const isAct = !season.virtual && !season.closed && !season.upcoming;
  const state = (title, text) => `<b>${title}</b><span class="muted">${text}</span>`;
  $('#seasonState').innerHTML = season.closed
    ? state(T('Saison terminée', 'Season ended', 'Temporada terminada'), T('Elle n’accepte plus de tournois.', 'It no longer accepts tournaments.', 'Ya no acepta torneos.'))
    : isAct ? state(T('Saison en cours', 'Current season', 'Temporada en curso'), T('Les nouveaux tournois y sont ajoutés automatiquement.', 'New tournaments are added to it automatically.', 'Los torneos nuevos se añaden automáticamente.') + (seasonPrizes(season).planned && !season.keepOpen ? ' ' + T('Elle se termine toute seule après le dernier tournoi prévu.', 'It ends by itself after the last planned tournament.', 'Termina sola tras el último torneo previsto.') : ''))
    : season.upcoming ? state(T('Saison à venir', 'Upcoming season', 'Temporada próxima'), validDay((season.schedule || {}).start) ? T(`Elle démarrera toute seule le ${fmtDay(season.schedule.start)}.`, `It will start by itself on ${fmtDay(season.schedule.start)}.`, `Empezará sola el ${fmtDay(season.schedule.start)}.`) : T('Choisissez la date de sa première manche (onglet Les manches).', 'Pick its first round’s date (Rounds tab).', 'Elige la fecha de su primera jornada (pestaña Las jornadas).'))
    : '';
  $('#btnSeasonClose').textContent = season.closed ? T('Rouvrir la saison', 'Reopen the season', 'Reabrir la temporada') : season.upcoming ? T('Démarrer maintenant', 'Start now', 'Empezar ahora') : T('Terminer la saison', 'End the season', 'Terminar la temporada');
  // Configuration : les 4 étapes de l'assistant, en onglets
  $$('#cfgTabs [data-cfg]').forEach(b => b.classList.toggle('on', b.dataset.cfg === cfgView));
  $$('#seasonSettings .cfg-pane').forEach(el => { el.hidden = el.dataset.cfgp !== cfgView; });
  // 1. La saison
  if (document.activeElement !== $('#cfgName')) $('#cfgName').value = season.name || '';
  $('#cfgGroupRow').hidden = !hasGroups(); $('#cfgGroup').textContent = groupName(season.groupId);
  // 3. Les points : barème en choix, comme dans l'assistant
  $('#scChoices').innerHTML = [['linear', T('Simple', 'Simple', 'Simple'), T('Nombre de joueurs − place + 1 : sur 10 joueurs, le 1er marque 10 pts et le dernier 1 pt.', 'Players − place + 1: with 10 players, 1st scores 10 and last scores 1.', 'Jugadores − puesto + 1: con 10 jugadores, el 1º suma 10 y el último 1.')],
    ['f1', T('Barème F1', 'F1 scoring', 'Baremo F1'), T('25, 18, 15, 12, 10, 8, 6, 4, 2, 1 points pour les 10 premiers.', '25, 18, 15, 12, 10, 8, 6, 4, 2, 1 points for the top 10.', '25, 18, 15, 12, 10, 8, 6, 4, 2, 1 puntos para los 10 primeros.')],
    ['custom', T('Personnalisé', 'Custom', 'Personalizado'), T('Vous écrivez les points de chaque place (1er, 2e, 3e…).', 'You type the points for each place (1st, 2nd, 3rd…).', 'Escribes los puntos de cada puesto (1º, 2º, 3º…).')]]
    .map(([v, l, d]) => `<label><input type="radio" name="scMode" value="${v}" ${sc.mode === v ? 'checked' : ''}><span><b>${l}</b><small>${d}</small></span></label>`).join('');
  $('#scCustom').value = sc.custom; $('#scCustomRow').hidden = sc.mode !== 'custom';
  $('#scPart').value = sc.participation; $('#scKo').value = sc.ko; $('#scItm').value = sc.itm; $('#scBest').value = sc.bestN || '';

  const pz = seasonPrizes(season);
  $('#spPlanned').value = pz.planned || ''; $('#spPlaces').value = pz.places || '';
  const sch = season.schedule || {};
  $('#spDay').value = sch.weekday == null ? '' : String(sch.weekday); $('#spTime').value = sch.time || ''; $('#spStart').value = sch.start || '';
  const shown = draftSeason(season), dates = season.virtual ? [] : shownNights(shown), clash = sameDay(season);   // pendant le brouillon, pas d'alerte « même jour » : la fenêtre suivante règle le débordement
  $('#spDatesHelp').textContent = pz.planned ? `Bar fermé ou jour férié ? ${matchMedia('(max-width: 760px)').matches ? 'Touchez' : 'Cliquez sur'} une date pour la sauter. La saison garde le même nombre de manches et finit une semaine plus tard.` : '';
  $('#spBilan').innerHTML = season.virtual ? '' : cfgSumHtml(shown, dates) + clashHtml(clash, false);
  $('#spDates').innerHTML = pz.planned ? cfgDatesHtml(dates, clash.days, shown === season ? [] : (season.schedule || {}).skipped || []) : '';
  $('#spDraft').hidden = shown === season;
  $('#spDraft').innerHTML = shown === season ? '' : draftBarHtml(season);
  $('#spOthers').innerHTML = season.virtual ? '' : calInfo([], otherNights(season.groupId || '', season.id));
  // 2. Format des manches : le dernier tournoi, un modèle, ou le tournoi ouvert
  const tpls = readTemplates().sort((x, y) => x.name.localeCompare(y.name, LOCALE));
  const fmtVal = !season.template ? '' : season.templateId && tpls.some(t => t.id === season.templateId) ? 'tpl:' + season.templateId : 'cur';
  $('#spFormat').innerHTML = `<option value="">${T('Le format de la dernière manche', 'The last round’s format', 'El formato de la última jornada')}</option>`
    + (fmtVal === 'cur' ? `<option value="cur">${T('Le format enregistré pour la saison', 'The format saved for the season', 'El formato guardado para la temporada')}</option>` : '')
    + (tpls.length ? `<optgroup label="${esc(T('Vos modèles', 'Your templates', 'Tus plantillas'))}">${tpls.map(t => `<option value="tpl:${t.id}">${esc(t.name)}</option>`).join('')}</optgroup>` : '')
    + (ghost ? '' : `<option value="open">${esc(T(`Le format du tournoi ouvert (« ${S.name} »)`, `The open tournament’s format (“${S.name}”)`, `El formato del torneo abierto («${S.name}»)`))}</option>`);
  $('#spFormat').value = fmtVal;
  $('#spFormatSum').innerHTML = season.template ? formatLines(season).join('<br>') : '';
  $('#spFormatSum').hidden = !season.template;
  $('#spFormatHelp').innerHTML = tpls.length ? T('Les modèles se créent et se modifient dans l’onglet <b>Modèles</b>.', 'Templates are created and edited in the <b>Templates</b> tab.', 'Las plantillas se crean y editan en la pestaña <b>Plantillas</b>.')
    : T('Pour choisir un format précis (tapis, structure, recaves…), enregistrez un tournoi comme modèle : bouton « Enregistrer comme modèle » de la Structure, puis retrouvez-le dans l’onglet <b>Modèles</b>.', 'To pick a precise format (stack, structure, rebuys…), save a tournament as a template (Structure → “Save as template”), then find it in the <b>Templates</b> tab.', 'Para elegir un formato preciso (stack, estructura, recompras…), guarda un torneo como plantilla (Estructura → «Guardar como plantilla»).');
  // 4. Lots de chaque manche : saisis ici, seulement pour les manches avec lots (club à lots ou format freeroll)
  const nl = season.nightLots || { places: 0, lots: [] };
  const lotNights = freeClub() || !!(season.template && season.template.payout && season.template.payout.freeroll) || nl.places > 0;
  $('#spNightHelp').textContent = lotNights ? T('Le bar donne les mêmes lots à chaque manche ? Écrivez-les ici : chaque nouvelle manche de la saison les reprend (on peut toujours les changer dans l’onglet Lots du tournoi).', 'Same prizes every round? Write them here: each new round of the season reuses them (you can still change them in the tournament’s Prizes tab).', '¿Los mismos premios cada jornada? Escríbelos aquí: cada nueva jornada de la temporada los reutiliza.') : '';
  fillFields($('#spNight'), lotNights ? `<div class="champs"><label>${T('Places récompensées', 'Prize places', 'Puestos premiados')}<input type="number" id="spNightPlaces" min="0" max="20" value="${nl.places || ''}" placeholder="${esc(T('aucune', 'none', 'ninguno'))}"></label></div>
      <div class="sp-lots">${Array.from({ length: Math.min(20, nl.places || 0) }, (_, i) => `<label class="sp-lot"><span>${i + 1}${i ? 'e' : 'er'}</span><input type="text" maxlength="80" data-nlot="${i}" value="${esc(nl.lots[i] || '')}" placeholder="${esc(T('ex. une tournée offerte', 'e.g. a free round', 'p. ej. una ronda gratis'))}"></label>`).join('')}</div>`
    : `<p class="muted">${T('Vos manches se jouent avec de l’argent : chaque manche paie ses gagnants selon le Payout du tournoi. Les lots de chaque manche servent aux manches gratuites (freeroll) ou au mode « club à lots ».', 'Your rounds are played for money: each round pays its winners according to the tournament’s Payout. Prizes for each round are for free rounds (freeroll) or the “prize club” mode.', 'Tus jornadas se juegan con dinero: cada jornada paga según el Payout del torneo. Los premios de cada jornada sirven para jornadas gratuitas (freeroll) o el modo «club con premios».')}</p>`);
  fillFields($('#spLots'), Array.from({ length: Math.min(50, pz.places || 0) }, (_, i) => `<label class="sp-lot"><span>${i + 1}${i ? 'e' : 'er'}</span>
    <input type="text" maxlength="80" data-splot="${i}" value="${esc(pz.lots[i] || '')}" placeholder="${esc(T('Lot de fin de saison', 'End-of-season prize', 'Premio de fin de temporada'))}"></label>`).join(''));

  $('#scItmLbl').textContent = freeClub() ? T('Bonus places récompensées', 'Bonus for prize places', 'Bonus puestos premiados') : T('Bonus places payées', 'Bonus for paid places', 'Bonus puestos pagados');
  const data = seasonStandings(season), page = seasonPageHtml(season, data, matchMedia('(max-width: 760px)').matches);
  $('#seasonHead').innerHTML = page.head;
  const pane = $('#seasonRank'), calcul = $('.s-calcul', pane), unfolded = !!calcul && calcul.open;
  pane.innerHTML = page.body;
  if (unfolded && $('.s-calcul', pane)) $('.s-calcul', pane).open = true;
  // « ⓘ » quand deux joueurs ont autant de points : le critère qui les a départagés
  $$('[data-ega]', pane).forEach(td => {
    const lines = tieLines(data.list, { key: td.dataset.ega }); if (!lines.length) return;
    const tip = document.createElement('div'); tip.innerHTML = lines.map(esc).join('<br>'); td.append(tip);
    addTip(td, tip, 'Pourquoi ce rang ?');
  });
  const scroll = $('.defile', pane), next = scroll && $('th.proch', scroll);
  if (next) scroll.scrollLeft = next.offsetLeft - scroll.clientWidth + 260;   // la prochaine manche est visible d'office
  const all = readIndex().filter(m => inGroup(m, season.groupId)).sort((a, b) => b.createdAt - a.createdAt);
  $('#stLocked').hidden = !season.closed && !season.upcoming;
  $('#stLocked').textContent = season.upcoming ? T('Saison à venir : les tournois la rejoindront à partir de sa première manche.', 'Upcoming season: tournaments will join it from its first round.', 'Temporada próxima: los torneos se añadirán desde su primera jornada.') : T('Saison terminée : rouvrez-la pour modifier ses tournois.', 'Season ended: reopen it to change its tournaments.', 'Temporada terminada: reábrela para modificar sus torneos.');
  // Trois groupes : dans cette saison, sans saison (à ajouter), dans une autre saison (déplacement avec confirmation)
  const sNames = Object.fromEntries(seasons.map(x => [x.id, x.name]));
  const row = m => {
    const other = m.seasonId && m.seasonId !== season.id && sNames[m.seasonId];
    return `<label class="st-t ${m.seasonId === season.id ? 'in' : ''} ${other ? 'other' : ''}">
    <input type="checkbox" data-st="${m.id}" ${m.seasonId === season.id ? 'checked' : ''} ${season.closed || season.upcoming ? 'disabled' : ''}>
    <span class="nm">${esc(m.name)}</span>${other ? `<span class="st-season">${esc(other)}</span>` : '<span></span>'}<span class="muted">${new Date(m.createdAt).toLocaleDateString(LOCALE)}</span>
    <span class="status ${m.status}">${m.status === 'done' ? T('Terminé', 'Finished', 'Terminado') : m.status === 'live' ? T('En cours', 'In progress', 'En curso') : T('Pas commencé', 'Not started', 'Sin empezar')}</span></label>`;
  };
  const inS = all.filter(m => m.seasonId === season.id), free = all.filter(m => !m.seasonId || !sNames[m.seasonId]), oth = all.filter(m => m.seasonId && m.seasonId !== season.id && sNames[m.seasonId]);
  $('#seasonTournaments').innerHTML = `<h4 class="st-h">${T('Dans cette saison', 'In this season', 'En esta temporada')} (${inS.length})</h4>`
    + (inS.map(row).join('') || `<div class="empty">${T('Aucun tournoi pour l’instant.', 'No tournament yet.', 'Ningún torneo por ahora.')}</div>`)
    + (free.length ? `<h4 class="st-h">${T('Sans saison : cochez pour les ajouter', 'No season: tick to add them', 'Sin temporada: marca para añadirlos')} (${free.length})</h4>` + free.map(row).join('') : '')
    + (oth.length ? `<details class="st-other"><summary>${T('Dans une autre saison', 'In another season', 'En otra temporada')} (${oth.length})</summary>${oth.map(row).join('')}</details>` : '');
}
/* Parmi les saisons pas terminées du groupe, celle dont la dernière manche est la plus tardive ;
   d'abord parmi celles du jour de semaine demandé (mardi et samedi se suivent chacun de leur côté) */
function latestSeason(g, day = '', list = readSeasons()) {
  const end = x => roundDays(x).pop() || '', same = x => day !== '' && String((x.schedule || {}).weekday) === String(day);
  return list.filter(x => !x.closed && inGroup(x, g)).sort((a, b) => same(b) - same(a) || end(b).localeCompare(end(a)) || b.createdAt - a.createdAt)[0] || null;
}
/* ---------- Assistant « Préparer une nouvelle saison » : une question à la fois, en 4 étapes ----------
   Tout est facultatif sauf le nom ; chaque réponse se modifie ensuite dans la configuration de la saison. */
function seasonWizard() {
  const w = { name: T(`Saison ${new Date().getFullYear()}`, `Season ${new Date().getFullYear()}`, `Temporada ${new Date().getFullYear()}`),
    groupId: hasGroups() && seasonListGroup !== 'all' ? seasonListGroup : currentGroupId,
    weekday: '', time: '20:00', start: isoDay(new Date()), planned: '', mode: 'linear', ko: 0, part: 0, bestN: '', places: '', lots: [], when: 'now' };
  /* Une saison est déjà en cours ou préparée dans ce groupe : on propose la suivante « pour plus tard », en reprenant
     les habitudes de la plus avancée (jour, heure, barème) et en démarrant après sa dernière manche prévue.
     « La démarrer maintenant » ne termine que la saison en cours (prevOf) */
  const prevOf = () => activeSeason(readSeasons(), w.groupId), lastOf = () => latestSeason(w.groupId, w.weekday);
  const afterPrev = prev => { const d = seasonDates(prev), last = d.length ? dayDate(d[d.length - 1].date) : new Date(); last.setDate(last.getDate() + 7); return isoDay(last); };
  const usePrev = () => {
    const prev = latestSeason(w.groupId); w.when = prev ? 'later' : 'now'; if (!prev) return;
    const sc = prev.schedule || {}, k = { ...defaultScoring(), ...prev.scoring };
    if (sc.weekday != null && sc.weekday !== '') w.weekday = String(sc.weekday);
    if (sc.time) w.time = sc.time;
    w.start = afterPrev(prev); w.planned = seasonPrizes(prev).planned || '';
    w.mode = k.mode === 'custom' ? 'linear' : k.mode; w.ko = k.ko; w.part = k.participation; w.bestN = k.bestN || '';
  };
  usePrev();
  let step = 0;
  const STEPS = [T('La saison', 'The season', 'La temporada'), T('Les manches', 'The rounds', 'Las jornadas'), T('Les points', 'Points', 'Los puntos'), T('Les lots', 'Prizes', 'Los premios')];
  const ov = document.createElement('div');
  ov.className = 'modal-ov';
  const days = [1, 2, 3, 4, 5, 6, 0].map(d => `<option value="${d}">${cap(new Date(2026, 0, 4 + d).toLocaleDateString(LOCALE, { weekday: 'long' }))}</option>`).join('');
  const body = () => {
    if (step === 0) {
      const prev = lastOf(), cur = prevOf();
      return `<h3>${T('Comment s’appelle la saison ?', 'What is the season called?', '¿Cómo se llama la temporada?')}</h3>
        <div class="form"><label>${T('Nom', 'Name', 'Nombre')}<input type="text" data-w="name" maxlength="60" value="${esc(w.name)}" placeholder="${esc(T('Saison hiver 2026', 'Winter season 2026', 'Temporada invierno 2026'))}"></label>
        ${hasGroups() ? `<label>${T('Groupe de joueurs', 'Player group', 'Grupo de jugadores')}<select data-w="groupId">${allGroupIds().map(g => `<option value="${g}" ${g === w.groupId ? 'selected' : ''}>${esc(groupName(g))}</option>`).join('')}</select></label>` : ''}</div>
        <p class="wz-err" data-err hidden></p>
        ${prev ? `<div class="choice-list wz-when">
          <button type="button" class="btn choice ${w.when === 'later' ? 'on' : ''}" data-wwhen="later"><b>${w.when === 'later' ? '✓ ' : ''}${T('La préparer pour plus tard', 'Prepare it for later', 'Prepararla para más tarde')}</b><small>${seasonPrizes(prev).planned ? '' : `« ${esc(prev.name)} » se terminera alors. `}${T(`${seasonPrizes(prev).planned ? `« ${esc(prev.name)} » continue jusqu’au bout. ` : ''}La nouvelle saison démarrera toute seule le jour de sa première manche.`, `“${esc(prev.name)}” carries on to the end. The new season will start by itself on its first round.`, `«${esc(prev.name)}» sigue hasta el final. La nueva temporada empezará sola el día de su primera jornada.`)}</small></button>
          <button type="button" class="btn choice ${w.when === 'parallel' ? 'on' : ''}" data-wwhen="parallel"><b>${w.when === 'parallel' ? '✓ ' : ''}${T('En même temps', 'At the same time', 'Al mismo tiempo')}</b><small>${T(`« ${esc((cur || prev).name)} » continue aussi : par exemple un tournoi turbo le mardi et un deepstack le samedi, chacun avec son classement.`, `“${esc((cur || prev).name)}” carries on too: for example a turbo on Tuesdays and a deepstack on Saturdays, each with its own ranking.`, `«${esc((cur || prev).name)}» también sigue: por ejemplo un turbo los martes y un deepstack los sábados, cada uno con su clasificación.`)}</small></button>
          <button type="button" class="btn choice ${w.when === 'now' ? 'on' : ''}" data-wwhen="now"><b>${w.when === 'now' ? '✓ ' : ''}${T('La démarrer maintenant', 'Start it now', 'Empezarla ahora')}</b><small>${cur ? T(`« ${esc(cur.name)} » se termine aujourd’hui (vous pourrez la rouvrir).`, `“${esc(cur.name)}” ends today (you can reopen it).`, `«${esc(cur.name)}» termina hoy (podrás reabrirla).`) : 'Les nouveaux tournois la rejoignent dès maintenant.'}</small></button>
        </div>` : ''}
        <p class="help">${T('Les tournois créés ensuite rejoindront automatiquement cette saison.', 'Tournaments created afterwards will join this season automatically.', 'Los torneos creados después se añadirán automáticamente a esta temporada.')}</p>`;
    }
    if (step === 1) return `<h3>${T('Quand jouez-vous ?', 'When do you play?', '¿Cuándo jugáis?')}</h3>
        <p class="notice" data-notice hidden></p>
        <div class="form">
          <label>${T('Jour des manches', 'Round day', 'Día de las jornadas')}<select data-w="weekday"><option value="">${T('Variable', 'Varies', 'Variable')}</option>${days}</select></label>
          <label>${T('Heure', 'Time', 'Hora')}<input type="time" data-w="time" value="${esc(w.time)}"></label>
          <label>${T('Première manche le', 'First round on', 'Primera jornada el')}<input type="date" data-w="start" min="2000-01-01" max="2100-12-31" value="${esc(w.start)}"></label>
          <label>${T('Nombre de manches prévues', 'Planned rounds', 'Jornadas previstas')}<input type="number" data-w="planned" min="0" max="100" value="${esc(String(w.planned))}" placeholder="${esc(T('ex. 16', 'e.g. 16', 'p. ej. 16'))}"></label>
        </div>
        <div class="wz-cal" data-cal></div>
        <p class="wz-err" data-err hidden></p>
        <p class="help">${T('ITM calcule les dates de toutes les manches, et l’accueil propose « Lancer la manche » le jour venu. Bar fermé ce jour-là ? Vous pourrez sauter la date dans la configuration.', 'ITM works out every round’s date, and the home page offers “Start the round” on the day. Bar closed one round? Skip the date in the settings.', 'ITM calcula las fechas de todas las jornadas y el inicio propone «Iniciar la jornada» ese día. ¿Bar cerrado una jornada? Puedes saltar la fecha en la configuración.')}</p>`;
    if (step === 2) return `<h3>${T('Comment gagne-t-on des points ?', 'How are points earned?', '¿Cómo se ganan puntos?')}</h3>
        <div class="choice-list">
          ${[['linear', T('Simple (conseillé)', 'Simple (recommended)', 'Simple (recomendado)'), T('Nombre de joueurs − place + 1 : sur 10 joueurs, le 1er marque 10 pts et le dernier 1 pt.', 'Players − place + 1: with 10 players, 1st scores 10 and last scores 1.', 'Jugadores − puesto + 1: con 10 jugadores, el 1º suma 10 y el último 1.')],
             ['f1', T('Barème F1', 'F1 scoring', 'Baremo F1'), T('25, 18, 15, 12, 10, 8, 6, 4, 2, 1 points pour les 10 premiers.', '25, 18, 15, 12, 10, 8, 6, 4, 2, 1 points for the top 10.', '25, 18, 15, 12, 10, 8, 6, 4, 2, 1 puntos para los 10 primeros.')]]
            .map(([v, l, d]) => `<button type="button" class="btn choice ${w.mode === v ? 'on' : ''}" data-wmode="${v}"><b>${l}</b><small>${d}</small></button>`).join('')}
        </div>
        <div class="form">
          <label>${T('Points par KO', 'Points per KO', 'Puntos por KO')}<input type="number" data-w="ko" min="0" value="${esc(String(w.ko))}"></label>
          <label>${T('Bonus de participation', 'Participation bonus', 'Bonus de participación')}<input type="number" data-w="part" min="0" value="${esc(String(w.part))}"></label>
          <label>${T('Meilleurs résultats comptés', 'Best results counted', 'Mejores resultados contados')}<input type="number" data-w="bestN" min="0" value="${esc(String(w.bestN))}" placeholder="${esc(T('tous', 'all', 'todos'))}"></label>
        </div>
        <p class="help">${T('Meilleurs résultats : avec 8, seuls les 8 meilleurs tournois de chaque joueur comptent (une absence ne pénalise pas). Un barème personnalisé se règle dans la configuration.', 'Best results: with 8, only each player’s 8 best tournaments count (missing a round is not penalised). Custom scoring is in the settings.', 'Mejores resultados: con 8, solo cuentan los 8 mejores torneos de cada jugador. Un baremo personalizado se ajusta en la configuración.')}</p>`;
    return `<h3>${T('Des lots pour les premiers de la saison ?', 'Prizes for the season’s top players?', '¿Premios para los primeros de la temporada?')}</h3>
        <div class="form"><label>${T('Places récompensées', 'Prize places', 'Puestos premiados')}<input type="number" data-w="places" min="0" max="10" value="${esc(String(w.places))}" placeholder="${esc(T('aucune', 'none', 'ninguno'))}"></label></div>
        <div class="sp-lots" data-wlots>${lotInputs()}</div>
        <p class="help">${T('Facultatif : vous pourrez les écrire plus tard. Le classement les affiche dès la première manche. Les lots de chaque manche, eux, se règlent dans l’onglet Lots d’un tournoi.', 'Optional: you can add them later. The standings show them from the first round. Prizes for each round are set in a tournament’s Prizes tab.', 'Opcional: puedes añadirlos más tarde. La clasificación los muestra desde la primera jornada. Los premios de cada jornada se ajustan en la pestaña Premios de un torneo.')}</p>`;
  };
  /* Champs des lots de fin de saison (étape 4), redessinés seuls quand le nombre de places change */
  const lotInputs = () => Array.from({ length: Math.max(0, Math.min(10, Math.round(num(w.places)) || 0)) }, (_, i) => `<label class="sp-lot"><span>${i + 1}${i ? 'e' : 'er'}</span><input type="text" maxlength="80" data-wlot="${i}" value="${esc(w.lots[i] || '')}" placeholder="${esc(T('ex. bouteille de champagne', 'e.g. bottle of champagne', 'p. ej. botella de cava'))}"></label>`).join('');
  const render = () => {
    ov.innerHTML = `<div class="modal wizard" role="dialog" aria-modal="true">
      <div class="wz-steps">${STEPS.map((l, i) => `<span class="${i === step ? 'on' : i < step ? 'done' : ''}">${i < step ? '✓' : i + 1}. ${esc(l)}</span>`).join('')}</div>
      ${body()}
      <div class="modal-actions"><button class="btn ghost" data-cancel>${T('Annuler', 'Cancel', 'Cancelar')}</button><span class="spacer"></span>
        ${step ? `<button class="btn" data-wback>← ${T('Retour', 'Back', 'Atrás')}</button>` : ''}
        <button class="btn primary" data-wnext>${step < STEPS.length - 1 ? T('Suivant', 'Next', 'Siguiente') + ' →' : '✓ ' + T('Créer la saison', 'Create the season', 'Crear la temporada')}</button></div></div>`;
    const wd = ov.querySelector('[data-w="weekday"]'); if (wd) wd.value = w.weekday === '' ? '' : String(w.weekday);
    drawCal();
    const f = ov.querySelector('input[data-w]'); if (f && step !== 2) { f.focus(); if (step === 0) f.select(); }
  };
  const collect = () => ov.querySelectorAll('[data-w]').forEach(el => { w[el.dataset.w] = el.value; });
  // Calendrier de l'étape 2 : les manches de la nouvelle saison et celles des autres saisons du groupe
  const myNights = () => {
    const d = w.weekday === '' ? [] : seasonDates({ id: '__new', schedule: { weekday: +w.weekday, start: w.start, skipped: [] }, prizes: { planned: Math.round(num(w.planned)) || 0 } }, []);
    return d.length ? d.slice(0, Math.round(num(w.planned)) || 1) : validDay(w.start) ? [{ date: w.start, n: 1 }] : [];
  };
  const drawCal = () => {
    const el = ov.querySelector('[data-cal]'); if (!el) return;
    const note = ov.querySelector('[data-notice]'), prev = w.when === 'later' && lastOf();   // change avec le jour choisi
    note.hidden = !prev;
    if (prev) note.textContent = `Saison à venir : elle démarrera toute seule le jour de sa première manche. « ${prev.name} » ${seasonPrizes(prev).planned ? 'continue jusqu’à sa dernière manche' : 'se terminera alors'}.`;
    if (!w.calMonth) w.calMonth = monthOf(validDay(w.start) ? w.start : isoDay(new Date()));
    const mine = myNights(), oth = otherNights(w.groupId || '', '');
    el.innerHTML = miniCals(w.calMonth, mine, oth) + calInfo(mine, oth);
  };
  const err = msg => { const e = ov.querySelector('[data-err]'); if (e) { e.textContent = msg; e.hidden = false; } };
  const valid = () => {
    if (step === 0 && !w.name.trim()) return err(T('Donnez un nom à la saison.', 'Give the season a name.', 'Ponle un nombre a la temporada.')), false;
    if (step === 1 && w.when === 'later' && !(validDay(w.start) && w.start > isoDay(new Date()))) return err(T('Pour une saison à venir, choisissez la date de sa première manche (après aujourd’hui).', 'For an upcoming season, pick its first round’s date (after today).', 'Para una temporada próxima, elige la fecha de su primera jornada (después de hoy).')), false;
    if (step === 1 && w.weekday !== '' && !validDay(w.start)) return err(T('Choisissez la date de la première manche (entre 2000 et 2100).', 'Pick the first round’s date (between 2000 and 2100).', 'Elige la fecha de la primera jornada (entre 2000 y 2100).')), false;
    return true;
  };
  const finish = () => {
    const list = readSeasons(), g = w.groupId || '', later = w.when === 'later' && !!lastOf();
    const prev = later ? lastOf() : prevOf();
    if (w.when === 'now' && prev) { const p = list.find(x => x.id === prev.id); p.closed = true; p.endedAt = Date.now(); }
    const n = v => Math.max(0, Math.round(num(v)));
    const places = Math.min(10, n(w.places));
    const s = { id: uid(), name: w.name.trim().slice(0, 60), createdAt: Date.now(), groupId: g,
      scoring: { ...defaultScoring(), mode: w.mode, ko: n(w.ko), participation: n(w.part), bestN: n(w.bestN) },
      prizes: { planned: Math.min(100, n(w.planned)), places, lots: w.lots.slice(0, places).map(v => String(v || '').trim()) } };
    if (w.weekday !== '') s.schedule = { weekday: +w.weekday, time: w.time || '', start: w.start, skipped: [] };
    if (later) {
      s.upcoming = true; s.follows = prev.id;   // elle remplacera cette saison-là, et seulement elle
      if (!s.schedule) s.schedule = { weekday: null, time: w.time || '', start: w.start, skipped: [] };
      // même format et mêmes lots de manche que la saison en cours (modifiables dans la configuration)
      if (prev.template) { s.template = clone(prev.template); if (prev.templateId) s.templateId = prev.templateId; if (prev.templateName) s.templateName = prev.templateName; }
      if (prev.nightLots) s.nightLots = clone(prev.nightLots);
    }
    list.push(s); writeSeasons(list);
    close(); renderTournamentSeason(); openSeasonPage(s.id);
    if (later) return toast(T(`Saison « ${s.name} » prête : elle démarrera toute seule le ${fmtDay(w.start)}`, `Season “${s.name}” ready: it will start by itself on ${fmtDay(w.start)}`, `Temporada «${s.name}» lista: empezará sola el ${fmtDay(w.start)}`));
    toast(T(`Saison « ${s.name} » prête : les prochains tournois y seront ajoutés automatiquement`, `Season “${s.name}” ready: new tournaments will be added automatically`, `Temporada «${s.name}» lista: los próximos torneos se añadirán automáticamente`));
  };
  const next = () => { collect(); if (!valid()) return; if (step < STEPS.length - 1) { step++; render(); } else finish(); };
  const close = overlayClose(ov, null, e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); e.stopPropagation(); next(); } });
  // Jour choisi sur le calendrier : première manche (et son jour de semaine) ; planned seulement quand on a glissé
  const pick = (from, planned) => {
    collect(); w.start = from; w.weekday = String(dayDate(from).getDay()); if (planned) w.planned = planned;
    ['start', 'weekday', 'planned'].forEach(k => { ov.querySelector(`[data-w="${k}"]`).value = w[k]; });
    const er = ov.querySelector('[data-err]'); if (er) er.hidden = true;
    drawCal();
  };
  bindCalDrag(ov, (from, to) => pick(from, rangeRounds(from, to)));
  let pressed = null;
  ov.addEventListener('pointerdown', e => { pressed = e.target; });
  ov.addEventListener('click', e => {
    if ((e.target === ov && pressed === ov) || e.target.closest('[data-cancel]')) return close();   // un glissé qui déborde ne ferme pas
    if (e.target.closest('[data-wback]')) { collect(); step--; return render(); }
    if (e.target.closest('[data-wnext]')) return next();
    const m = e.target.closest('[data-wmode]'); if (m) { collect(); w.mode = m.dataset.wmode; render(); }
    const cn = e.target.closest('[data-calnav]'); if (cn) { w.calMonth = shiftMonth(w.calMonth, +cn.dataset.calnav); return drawCal(); }
    const cd = e.target.closest('[data-calday]');
    if (cd) {   // un clic sur un jour : première manche ce jour-là, et ce jour de la semaine
      return pick(cd.dataset.calday);
    }
    const wh = e.target.closest('[data-wwhen]'); if (wh) { collect(); w.when = wh.dataset.wwhen; if (w.when === 'later' && lastOf() && w.start <= isoDay(new Date())) w.start = afterPrev(lastOf()); if (w.when !== 'later') w.start = isoDay(new Date()); if (w.when === 'parallel') w.weekday = ''; render(); }
  });
  ov.addEventListener('input', e => {
    if (e.target.dataset.wlot !== undefined) w.lots[+e.target.dataset.wlot] = e.target.value;
    else if (e.target.dataset.w) w[e.target.dataset.w] = e.target.value;
    if (e.target.dataset.w === 'start' && validDay(w.start)) { w.weekday = String(dayDate(w.start).getDay()); ov.querySelector('[data-w="weekday"]').value = w.weekday; }
    if (e.target.dataset.w === 'weekday' && w.when === 'later' && w.weekday !== '') {   // la suite de la dernière saison de ce jour-là
      const prev = lastOf();
      if (prev && String((prev.schedule || {}).weekday) === w.weekday) { w.start = afterPrev(prev); w.calMonth = monthOf(w.start); ov.querySelector('[data-w="start"]').value = w.start; }
    }
    if (['weekday', 'start', 'planned'].includes(e.target.dataset.w)) { if (e.target.dataset.w === 'start' && validDay(w.start)) w.calMonth = monthOf(w.start); drawCal(); }
    if (e.target.dataset.w === 'places') { const box = ov.querySelector('[data-wlots]'); if (box) box.innerHTML = lotInputs(); }   // seulement la liste des lots : le champ garde son curseur
    const er = ov.querySelector('[data-err]'); if (er) er.hidden = true;
  });
  ov.addEventListener('change', e => { if (e.target.dataset.w === 'groupId') { collect(); usePrev(); render(); } });
  document.body.appendChild(ov); render();
}
async function groupAction(act) {
  const gs = readGroups();
  if (act === 'new') {
    if (!gs.length) {
      const main = await askText(T('Créer des groupes', 'Create groups', 'Crear grupos') + '\n' + groupHelp() + '\n\n' + T('Comment s’appelle le groupe de vos tournois actuels ?', 'What is the name of the group for your current tournaments?', '¿Cómo se llama el grupo de sus torneos actuales?'), localStorage.getItem('chipclock.groupMain') || T('Famille', 'Family', 'Familia'));
      if (main === null) return;
      try { localStorage.setItem('chipclock.groupMain', main.trim() || mainGroupName()); } catch (e) { }
    }
    const name = await askText(T('Nom du nouveau groupe :', 'Name of the new group:', 'Nombre del nuevo grupo:'), T('Collègues', 'Colleagues', 'Compañeros'));
    if (!name || !name.trim()) return;
    const g = { id: uid(), name: name.trim().slice(0, 40), createdAt: Date.now() };
    writeGroups([...gs, g]); setCurrentGroup(g.id); setListGroup(g.id); currentSeasonId = '';
    toast(T(`Groupe « ${g.name} » créé : créez-lui une saison, ses tournois auront leur propre classement`, `Group “${g.name}” created: give it a season, its tournaments get their own ranking`, `Grupo «${g.name}» creado: crea una temporada, sus torneos tendrán su propia clasificación`));
  } else if (act === 'rename') {
    const name = await askText(T('Nouveau nom du groupe :', 'New group name:', 'Nuevo nombre del grupo:'), groupName(currentGroupId));
    if (!name || !name.trim()) return;
    if (!currentGroupId) { try { localStorage.setItem('chipclock.groupMain', name.trim().slice(0, 40)); } catch (e) { } }
    else writeGroups(gs.map(x => x.id === currentGroupId ? { ...x, name: name.trim().slice(0, 40) } : x));
  } else if (act === 'del') {
    const g = gs.find(x => x.id === currentGroupId); if (!g) return;
    if (!await askConfirm(T(`Supprimer le groupe « ${g.name} » ?\n\nSes saisons et ses tournois ne sont pas supprimés : ils rejoignent le groupe « ${mainGroupName()} ».`, `Delete the group “${g.name}”?\n\nIts seasons and tournaments are kept: they move to the group “${mainGroupName()}”.`, `¿Eliminar el grupo «${g.name}»?\n\nSus temporadas y torneos se conservan: pasan al grupo «${mainGroupName()}».`))) return;
    writeSeasons(readSeasons().map(x => inGroup(x, g.id) ? { ...x, groupId: '' } : x));
    readIndex().filter(m => inGroup(m, g.id)).forEach(m => { const t = m.id === S.id ? S : readTournament(m.id); if (t) { t.groupId = ''; if (t === S) save(); else writeTournament(t); } });
    writeGroups(gs.filter(x => x.id !== g.id)); setCurrentGroup(''); setListGroup('all'); currentSeasonId = '';
    toast(T(`Groupe « ${g.name} » supprimé : ses saisons et ses tournois sont maintenant dans « ${mainGroupName()} »`, `Group “${g.name}” deleted: its seasons and tournaments are now in “${mainGroupName()}”`, `Grupo «${g.name}» eliminado: sus temporadas y torneos están ahora en «${mainGroupName()}»`));
  }
  renderSeason(); renderTournamentSeason();
}
/* Lots habituels écrits ou changés après coup : les manches pas terminées sans lots à elles (ou avec les anciens lots habituels) les prennent */
const lotKey = (places, lots) => Array.from({ length: places }, (_, i) => String((lots || [])[i] || '').trim()).join('|');
function takeNightLots(t, nl, old) {
  if (!nl || !isFreeroll(t) || isFinished(t)) return false;
  if (lastLot(t) && !(old && lotKey(t.payout.places, t.payout.lots) === lotKey(old.places, old.lots))) return false;
  t.payout.places = nl.places; t.payout.lots = [...nl.lots]; t.payout.percents = presetPercents(nl.places);
  return true;
}
function spreadNightLots(season, old) {
  readIndex().filter(m => m.seasonId === season.id).forEach(m => {
    const t = m.id === S.id ? S : readTournament(m.id);
    if (!t || !takeNightLots(t, season.nightLots, old)) return;
    if (t === S) { save(); populateBinds(); renderPayoutTable(); renderBoard(); } else writeTournament(t);
  });
}
function updateNightLots(fn) {
  let season, old;
  updateSeason(x => { old = x.nightLots && clone(x.nightLots); fn(x); season = x; });
  if (season) spreadNightLots(season, old);
}
function setTournamentSeason(id, seasonId) {
  const se = seasonId && readSeasons().find(x => x.id === seasonId);
  const t = id === S.id ? S : readTournament(id); if (!t) return;
  t.seasonId = seasonId; if (se) t.groupId = se.groupId || '';
  if (t === S) save(); else writeTournament(t);
}
function updateSeason(fn) {
  const list = readSeasons(), s = list.find(x => x.id === currentSeasonId); if (!s) return;
  s.scoring = { ...defaultScoring(), ...s.scoring };
  fn(s); writeSeasons(list); renderSeason();
}
function bindSeasonEvents() {
  $('#btnSeasonNew').addEventListener('click', seasonWizard);
  // Liste des saisons. Écouté sur toute la section : le menu « ⋯ » s'y pose
  $('#tab-saison').addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-smenu]')) {
      const g = hasGroups() && seasonListGroup !== 'all' ? seasonListGroup : null;
      return openRowMenu(t.closest('[data-smenu]'), [['data-grp="new"', 'Créer un groupe de joueurs'],
        ...(g === null ? [] : [['data-grp="rename"', `Renommer le groupe ${esc(groupName(g))}`]]),
        ...(g ? [['data-grp="del" class="danger"', `Supprimer le groupe ${esc(groupName(g))}`]] : [])]);
    }
    const gb = t.closest('[data-grp]'); if (gb) { $('#rowMenu').hidePopover(); if (seasonListGroup !== 'all') setCurrentGroup(seasonListGroup); return groupAction(gb.dataset.grp); }
    const gf = t.closest('[data-gf]'); if (gf) { setListGroup(gf.dataset.gf); if (gf.dataset.gf !== 'all') setCurrentGroup(gf.dataset.gf); return renderSeason(); }
    if (t.closest('[data-snew]')) return seasonWizard();
    const sp = t.closest('[data-sp]'); if (sp) return seasonAction(sp);
    const share = t.closest('[data-share]'); if (share) { $('#rowMenu').hidePopover(); return shareStandings(share.dataset.share); }
    const so = t.closest('[data-sort]');
    if (so) {
      const k = so.dataset.sort, natural = ['rank', 'name', 'best', 'avg'].includes(k) ? 1 : -1;
      seasonSort = seasonSort.key === k ? { key: k, dir: -(seasonSort.dir || natural) } : { key: k, dir: natural };
      return renderSeason();
    }
    const nb = t.closest('[data-snight]');
    if (nb) {
      const se = readSeasons().find(x => x.id === nb.dataset.snight); if (!se) return;
      const live = readIndex().find(m => m.seasonId === se.id && m.status === 'live');
      setCurrentGroup(se.groupId || ''); return launchNight(se, live ? { t: live } : nextNight(se));
    }
    const rd = t.closest('[data-round]'); if (rd) { const s = rd.dataset.round === S.id && !ghost ? S : readTournament(rd.dataset.round); if (s) openTournament(s); return; }
    const who = t.closest('[data-who]'); if (who) return openPlayerProfile(who.dataset.who, who.dataset.season);
    if (t.closest('[data-profile]')) return;   // la fiche s'ouvre toute seule (écouteur général)
    const vb = t.closest('[data-vopen]'); if (vb) return openSeasonPage(vb.dataset.vopen);
    const c = t.closest('[data-sopen]'); if (c) openSeasonPage(c.dataset.sopen);
  });
  $('#btnSeasonClose').addEventListener('click', async () => {
    const list = readSeasons(), s = list.find(x => x.id === currentSeasonId); if (!s) return;
    if (s.upcoming && !s.closed) return startSeasonNow(s.id);
    if (s.closed) {
      s.keepOpen = true;   // rouverte à la main : elle ne se termine plus toute seule après le dernier tournoi prévu
      s.closed = false; s.createdAt = Math.max(...list.map(x => x.createdAt)) + 1;
      toast(T(`Saison « ${s.name} » rouverte`, `Season “${s.name}” reopened`, `Temporada «${s.name}» reabierta`));
    } else {
      if (!await askConfirm(T(`Terminer la saison « ${s.name} » ?\n\nLe classement est figé et les nouveaux tournois ne la rejoindront plus. Vous pourrez la rouvrir.`,
        `End the season “${s.name}”?\n\nThe standings are frozen and new tournaments will no longer join it. You can reopen it.`,
        `¿Terminar la temporada «${s.name}»?\n\nLa clasificación queda fijada y los torneos nuevos ya no se añadirán. Podrás reabrirla.`))) return;
      s.closed = true;
      toast(T(`Saison « ${s.name} » terminée`, `Season “${s.name}” ended`, `Temporada «${s.name}» terminada`));
    }
    writeSeasons(list); renderSeason(); renderTournamentSeason();
  });
  // Configuration : onglets et nom de la saison
  $('#cfgTabs').addEventListener('click', e => { const b = e.target.closest('[data-cfg]'); if (b) { cfgView = b.dataset.cfg; renderSeason(); } });
  $('#cfgName').addEventListener('change', e => {
    const v = e.target.value.trim().slice(0, 60);
    if (!v) { e.target.value = (readSeasons().find(x => x.id === currentSeasonId) || {}).name || ''; return; }
    updateSeason(x => { x.name = v; }); renderTournamentSeason();
    toast(T('Nom de la saison enregistré', 'Season name saved', 'Nombre de la temporada guardado'));
  });
  $('#btnSeasonDel').addEventListener('click', async () => {
    const s = readSeasons().find(x => x.id === currentSeasonId); if (!s) return;
    if (!await askConfirm(`Supprimer la saison « ${s.name} » ?\nLes tournois ne sont pas supprimés, ils sont seulement retirés de la saison.`)) return;
    readIndex().filter(m => m.seasonId === s.id).forEach(m => setTournamentSeason(m.id, ''));
    writeSeasons(readSeasons().filter(x => x.id !== s.id));
    currentSeasonId = ''; seasonOpen = false; renderSeason(); renderTournamentSeason(); toast('Saison supprimée');
  });
  $('#lotSeason').addEventListener('click', e => {
    const b = e.target.closest('[data-ls]'); if (!b) return;
    if (b.dataset.ls === 'struct') return showTab('structure');
    if (b.dataset.ls === 'season') return openSeasonPage(S.seasonId);
    const list = readSeasons(), x = list.find(y => y.id === S.seasonId); if (!x) return;
    const old = x.nightLots;
    x.nightLots = { places: S.payout.places, lots: (S.payout.lots || []).slice(0, S.payout.places).map(v => String(v || '').trim()) };
    while (x.nightLots.lots.length < x.nightLots.places) x.nightLots.lots.push('');
    writeSeasons(list); spreadNightLots(x, old); renderLotSeason();
    toast(T(`Lots enregistrés pour chaque manche de « ${x.name} »`, `Prizes saved for each round of “${x.name}”`, `Premios guardados para cada jornada de «${x.name}»`));
  });
  // Lots de chaque manche, saisis directement dans la configuration
  $('#spNight').addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'spNightPlaces') {
      const n = Math.max(0, Math.min(20, Math.round(num(t.value))));
      return updateNightLots(x => {
        if (!n) { delete x.nightLots; return; }
        const lots = ((x.nightLots || {}).lots || []).slice(0, n); while (lots.length < n) lots.push('');
        x.nightLots = { places: n, lots };
      });
    }
    if (t.dataset.nlot === undefined) return;
    updateNightLots(x => { const nl = x.nightLots || { places: 0, lots: [] }; nl.lots[+t.dataset.nlot] = t.value.trim().slice(0, 80); x.nightLots = nl; });
  });
  $('#tGroupSel').addEventListener('change', async e => {
    const g = e.target.value;
    if (metaOf(S).status !== 'new' && !await askConfirm(T(`Déplacer ce tournoi dans le groupe « ${groupName(g)} » ?\n\nSes résultats quittent les statistiques du groupe « ${groupName(S.groupId)} »${S.seasonId ? ' et le classement de sa saison' : ''}.`,
      `Move this tournament to the group “${groupName(g)}”?\n\nIts results leave the stats of the group “${groupName(S.groupId)}”${S.seasonId ? ' and its season ranking' : ''}.`,
      `¿Mover este torneo al grupo «${groupName(g)}»?\n\nSus resultados salen de las estadísticas del grupo «${groupName(S.groupId)}»${S.seasonId ? ' y de la clasificación de su temporada' : ''}.`))) { e.target.value = S.groupId || ''; return; }
    setTimeout(renderFormatSummary, 0);
    checkpoint(T('Groupe du tournoi', 'Tournament group', 'Grupo del torneo'));
    S.groupId = g; S.seasonId = defaultSeasonId(g, null); save(); renderTournamentSeason();
    toast(T(`Ce tournoi fait partie du groupe « ${groupName(S.groupId)} »`, `This tournament belongs to the group “${groupName(S.groupId)}”`, `Este torneo pertenece al grupo «${groupName(S.groupId)}»`));
  });
  $('#tSeasonSel').addEventListener('change', e => {
    setTimeout(renderFormatSummary, 0);
    checkpoint(T('Saison du tournoi', 'Tournament season', 'Temporada del torneo'));
    S.seasonId = e.target.value;
    const x = readSeasons().find(y => y.id === S.seasonId);
    if (x && takeNightLots(S, x.nightLots)) { populateBinds(); renderPayoutTable(); renderBoard(); }
    save(); renderTournamentSeason();
    toast(x ? T(`Ce tournoi compte pour « ${x.name} »`, `This tournament counts for “${x.name}”`, `Este torneo cuenta para «${x.name}»`) : T('Ce tournoi ne compte pour aucune saison', 'This tournament counts for no season', 'Este torneo no cuenta para ninguna temporada'));
  });
  $('#scChoices').addEventListener('change', e => { updateSeason(s => { s.scoring.mode = e.target.value; }); $('#scChoices input:checked').focus(); });   // redessiné : le clavier garde sa place
  $('#scCustom').addEventListener('change', e => updateSeason(s => { s.scoring.custom = e.target.value; }));
  $('#scPart').addEventListener('change', e => updateSeason(s => { s.scoring.participation = num(e.target.value); }));
  $('#scKo').addEventListener('change', e => updateSeason(s => { s.scoring.ko = num(e.target.value); }));
  $('#scItm').addEventListener('change', e => updateSeason(s => { s.scoring.itm = num(e.target.value); }));
  $('#scBest').addEventListener('change', e => updateSeason(s => { s.scoring.bestN = Math.max(0, Math.round(num(e.target.value))); }));
  // Récompenses de fin de saison
  const setSchedule = patch => updateSeason(s => { s.schedule = { skipped: [], ...(s.schedule || {}), ...patch }; });
  const typed = patch => editDates(x => { x.schedule = { skipped: [], ...x.schedule, ...patch(x.schedule || {}) }; }, () => 'Dates enregistrées.');
  $('#spDay').addEventListener('change', e => typed(sch => ({ weekday: e.target.value === '' ? null : +e.target.value, start: sch.start || isoDay(new Date()) })));
  $('#spTime').addEventListener('change', e => setSchedule({ time: e.target.value }));
  $('#spStart').addEventListener('change', e => {
    if (e.target.value && !validDay(e.target.value)) { toast(T('Date invalide : choisissez une date entre 2000 et 2100', 'Invalid date: pick a date between 2000 and 2100', 'Fecha no válida: elige una fecha entre 2000 y 2100')); return; }
    const start = e.target.value;
    typed(() => ({ start, ...(start ? { weekday: dayDate(start).getDay() } : {}) }));   // le jour des manches suit la date choisie
  });
  $('#spCalOpen').addEventListener('click', calWindow);
  $('#spDates').addEventListener('click', e => { const b = e.target.closest('[data-day]'); if (b && !b.disabled) toggleSkip(b.dataset.day); });
  $('#spDraft').addEventListener('click', e => { const b = e.target.closest('[data-draft]'); if (!b) return; if (b.dataset.draft === 'ok') return closureWindow(); skipDraft = null; renderSeason(); });
  window.addEventListener('beforeunload', e => { if (skipDraft) e.preventDefault(); });   // dates sautées pas encore enregistrées : le navigateur demande
  // Format des manches : dernier tournoi (rien d'enregistré), un modèle, ou le tournoi ouvert
  $('#spFormat').addEventListener('change', e => {
    const v = e.target.value;
    if (v === 'cur') return;
    if (v === '') return updateSeason(s => { delete s.template; delete s.templateId; delete s.templateName; });
    if (v === 'open') { if (ghost) return; updateSeason(s => { s.template = templateDataFrom(S); s.templateName = S.name; delete s.templateId; }); return toast(T(`Chaque manche reprendra le format de « ${S.name} »`, `Each round will use the format of “${S.name}”`, `Cada jornada usará el formato de «${S.name}»`)); }
    const t = readTemplates().find(x => 'tpl:' + x.id === v); if (!t) return;
    updateSeason(s => { s.template = clone(t.data); s.templateId = t.id; s.templateName = t.name; });
    toast(T(`Chaque manche reprendra le modèle « ${t.name} »`, `Each round will use the template “${t.name}”`, `Cada jornada usará la plantilla «${t.name}»`));
  });
  $('#spFormatPick').addEventListener('click', pickSeasonFormat);
  $('#spFormatHelp').addEventListener('click', e => { if (e.target.closest('b')) showTab('templates'); });
  $('#spPlanned').addEventListener('change', e => {
    const planned = Math.max(0, Math.min(100, Math.round(num(e.target.value))));
    editDates(x => { x.prizes = { ...seasonPrizes(x), planned }; }, () => 'Nombre de manches enregistré.');
  });
  $('#spPlaces').addEventListener('change', e => updateSeason(s => { s.prizes = { ...seasonPrizes(s), places: Math.max(0, Math.min(50, Math.round(num(e.target.value)))) }; }));
  $('#spLots').addEventListener('change', e => {
    const i = e.target.dataset.splot; if (i === undefined) return;
    updateSeason(s => { const pz = seasonPrizes(s); const lots = [...pz.lots]; lots[+i] = e.target.value.slice(0, 80); s.prizes = { ...pz, lots }; });
  });
  $('#seasonTournaments').addEventListener('change', async e => {
    const id = e.target.dataset.st; if (!id) return;
    const m = readIndex().find(x => x.id === id), from = m && m.seasonId && m.seasonId !== currentSeasonId && readSeasons().find(x => x.id === m.seasonId);
    if (e.target.checked && from && !await askConfirm(T(`« ${m.name} » compte déjà pour la saison « ${from.name} ».\n\nLe déplacer dans cette saison ? Il ne comptera plus pour « ${from.name} ».`,
      `“${m.name}” already counts for the season “${from.name}”.\n\nMove it to this season? It will no longer count for “${from.name}”.`,
      `«${m.name}» ya cuenta para la temporada «${from.name}».\n\n¿Moverlo a esta temporada? Dejará de contar para «${from.name}».`))) { e.target.checked = false; return; }
    setTournamentSeason(id, e.target.checked ? currentSeasonId : '');
    renderSeason(); renderTournamentSeason();
  });
  // Jetons à prévoir
  ['#cpRebuys', '#cpAddons'].forEach(id => $(id).addEventListener('input', renderChipPlan));
  $('#cpChange').addEventListener('change', e => { saveChipPrefs({ style: e.target.checked ? 'change' : 'light' }); renderChipPlan(); });
  $$('select.chip-set').forEach(sel => sel.addEventListener('change', () => {
    chipCustom = sel.value === 'custom';
    if (chipCustom) syncChipSets(); else saveDenoms(sel.value);
  }));
  $$('input.chip-denoms').forEach(inp => inp.addEventListener('change', () => { chipCustom = false; saveDenoms(inp.value); }));
  $('#chipWarn').addEventListener('click', e => {
    if (!e.target.closest('#btnFitChips')) return;
    const m = minChip(); if (!m) return;
    const before = S.structure, total = x => fmtHM(sum(x.map(it => it.min)));
    mutateStructure(() => { S.structure = fitStructureToChips(S.structure, m); }, T('Structure adaptée aux jetons', 'Structure fitted to chips', 'Estructura adaptada a las fichas'));
    const lost = before.filter(x => x.type === 'level').length - S.structure.filter(x => x.type === 'level').length;
    const short = lost ? T(` · niveaux en double retirés : ${lost}, durée ${total(before)} → ${total(S.structure)}`, ` · duplicate levels removed: ${lost}, duration ${total(before)} → ${total(S.structure)}`, ` · niveles duplicados quitados: ${lost}, duración ${total(before)} → ${total(S.structure)}`) : '';
    renderAssist(false); renderChipPlan();
    toast(T(`Blindes adaptées : toutes multiples de ${fmtChips(m)}`, `Blinds fitted: all multiples of ${fmtChips(m)}`, `Ciegas adaptadas: todas múltiplos de ${fmtChips(m)}`) + short);
  });
  $('#chipPlan').addEventListener('change', e => { const d = e.target.dataset.have; if (!d) return; saveChipPrefs({ have: { ...(chipPrefs().have || {}), [d]: Math.max(0, Math.round(num(e.target.value))) } }); renderChipPlan(); });
  $('#chipPlan').addEventListener('click', e => {
    if (e.target.closest('#btnChipPrint')) $('#chipPlan')._print();
    if (e.target.closest('#btnColorUp')) writeColorUps($('#chipPlan')._ups);
  });
  translateMarked(); setupFormatTips(); setupStructBoxes();
  $('#genMode').addEventListener('click', e => { const b = e.target.closest('[data-gmode]'); if (b) setGenMode(b.dataset.gmode); });
}

/* =========================================================
   Fiche joueur : statistiques sur tous les tournois terminés
   (clé du joueur = son identifiant mémorisé, ou son nom pour les très anciens tournois)
   ========================================================= */
const playerKey = e => e.pid || e.name.toLowerCase();
function playerStats(key, seasonId = '', all = null) {
  // seasonId : '' = tout, 'g:<groupe>', 'year:AAAA' ou l'identifiant d'une saison
  const list = (all || allTournaments()).filter(t => !seasonId || (seasonId.startsWith('g:') ? inGroup(t, seasonId.slice(2))
    : seasonId.startsWith('year:') ? playedDay(t).startsWith(seasonId.slice(5)) : t.seasonId === seasonId));
  const res = { name: '', played: 0, live: 0, wins: 0, podiums: 0, itm: 0, withPrize: 0, finals: 0, sumPlace: 0, best: Infinity,
    spent: 0, won: 0, biggest: 0, rebuys: 0, withRebuy: 0, reentries: 0, addons: 0, kos: 0, busted: 0, victims: {}, killers: {}, history: [] };
  list.forEach(t => {
    const e = t.entrants.find(x => playerKey(x) === key);
    if (!e) return;
    res.name = res.name || e.name;
    if (!isFinished(t)) { res.live++; return; }
    const pm = placesMap(t), place = pm[e.id], N = t.entrants.length, p = t.payout;
    const fin = payoutCalc(t).final;
    const bs = bountyOn(t) ? bountyState(t) : null;
    const prize = prizeOf(e, place, fin, t) + (bs ? Math.round(bs.cash[e.id] * 100) : 0);
    // Un freeroll garde un buy-in caché (10 par défaut) : il ne coûte rien au joueur
    const spent = isFreeroll(t) ? 0 : Math.round((p.buyin * (1 + (e.reentries || 0)) + e.rebuys * p.rebuyCost + e.addons * p.addonCost) * 100);
    const nameOf = id => { const x = t.entrants.find(y => y.id === id); return x ? x.name : null; };
    res.played++; res.sumPlace += place; res.best = Math.min(res.best, place);
    if (place === 1) res.wins++;
    if (place <= 3) res.podiums++;
    // Tournoi sans lot écrit ni gain (lots en fin de saison seulement, ou format argent à 0 €) : ni dedans ni dehors, il ne compte pas
    const rewarded = prize > 0 || lastLot(t) > 0 || fin.some(v => v > 0), itm = rewarded ? prize > 0 || place <= lastLot(t) : null;
    if (rewarded) res.withPrize++;
    if (itm) res.itm++;
    if (place <= Math.min(t.table.finalTable, N)) res.finals++;
    res.spent += spent; res.won += prize; res.biggest = Math.max(res.biggest, prize);
    res.rebuys += e.rebuys; res.addons += e.addons; res.reentries += e.reentries || 0; if (e.rebuys) res.withRebuy++;
    (t.kos || []).forEach(k => {
      if (k.by === e.id) { res.kos++; const n = nameOf(k.victim); if (n) res.victims[n] = (res.victims[n] || 0) + 1; }
      if (k.victim === e.id && k.type === 'elim') { res.busted++; const n = nameOf(k.by); if (n) res.killers[n] = (res.killers[n] || 0) + 1; }
    });
    res.history.push({ id: t.id, name: t.name, season: t.seasonId, date: t.createdAt, day: playedDay(t), place, N, rebuys: e.rebuys, addons: e.addons, spent, prize, itm,
      lot: isFreeroll(t) && place <= p.places ? lotOf(t, place) : '' });
  });
  res.history.sort((a, b) => b.day.localeCompare(a.day) || b.date - a.date);
  // Série en cours (à partir du tournoi le plus récent), sur les seuls tournois avec des lots ou des gains
  const h = res.history.filter(x => x.itm !== null);
  let streak = 0; const itmNow = h.length && h[0].itm;
  for (const x of h) { if (x.itm === itmNow) streak++; else break; }
  res.streak = h.length ? { n: streak, itm: itmNow } : null;
  const top = o => { const e = Object.entries(o).sort((a, b) => b[1] - a[1])[0]; return e ? { name: e[0], n: e[1] } : null; };
  res.victim = top(res.victims); res.killer = top(res.killers);
  return res;
}

let profileKey = null, profileSeason = '', profileCurveAll = false;
function openPlayerProfile(key, seasonId = '') {
  profileKey = key; profileSeason = seasonId; profileCurveAll = false;
  let ov = $('#profileOv');
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'profileOv'; ov.className = 'modal-ov';
    ov.addEventListener('click', e => {
      if (e.target === ov || e.target.closest('[data-close]')) return closePlayerProfile();
      const m = e.target.closest('[data-pf-mode]');
      if (m) { profileSeason = m.dataset.pfMode; return renderPlayerProfile(); }
      const c = e.target.closest('[data-pf-curve]');
      if (c) { profileCurveAll = c.dataset.pfCurve === 'all'; return renderPlayerProfile(); }
      const o = e.target.closest('[data-open-t]');
      if (o) { const s = o.dataset.openT === S.id ? S : readTournament(o.dataset.openT); if (s) { closePlayerProfile(); openTournament(s); } }
    });
    ov.addEventListener('change', e => { if (e.target.id === 'profileSeason') { profileSeason = e.target.value; renderPlayerProfile(); } });
    document.body.appendChild(ov);
  }
  renderPlayerProfile();
}
function closePlayerProfile() { const ov = $('#profileOv'); if (ov) ov.remove(); profileKey = null; }
/* Courbe des places : le plus ancien à gauche, la 1re place en haut, la pire place affichée en bas.
   Échelle en racine carrée : l'écart entre 1er et 5e se voit mieux que celui entre 19e et 30e ; les chiffres restent les vraies places */
function placeCurve(history, all) {
  const narrow = matchMedia('(max-width: 560px)').matches, base = narrow ? 8 : 10;
  const h = (all ? history : history.slice(0, base)).slice().reverse();
  if (h.length < 2) return '';
  const W = base * (narrow ? 52 : 76), step = Math.min(W / base, W / h.length), H = 150, top = 28, bot = 30;
  const dense = step < 30;   // beaucoup de tournois : chiffres sur les podiums seulement, quelques dates
  const worst = Math.max(2, ...h.map(x => x.place)), every = Math.ceil(h.length / (narrow ? 5 : base));
  const pt = h.map((x, i) => ({ ...x, x: +(step / 2 + i * step).toFixed(1), y: +(top + Math.sqrt((x.place - 1) / (worst - 1)) * (H - top - bot)).toFixed(1) }));
  const day = x => dayDate(x.day).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', ...(dense ? { year: '2-digit' } : {}) });
  const r = p => (dense ? (p.place === 1 ? 4.5 : 3) : p.place === 1 ? 7 : 5);
  return `<svg class="${cls('pf-curve', dense && 'dense')}" viewBox="0 0 ${step * h.length} ${H}" width="${step * h.length}" role="img" aria-label="Places sur ${h.length} tournois">
    <line class="g" x1="0" x2="${step * h.length}" y1="${top}" y2="${top}"/><line class="g" x1="0" x2="${step * h.length}" y1="${H - bot}" y2="${H - bot}"/>
    <polyline points="${pt.map(p => `${p.x},${p.y}`).join(' ')}"/>
    ${pt.map((p, i) => `<g data-open-t="${p.id}" class="${p.place === 1 ? 'win' : p.place <= 3 ? 'pod' : ''}"><title>${esc(p.name)}, ${p.place} sur ${p.N}</title>
      <circle cx="${p.x}" cy="${p.y}" r="${r(p)}"/>${!dense || p.place <= 3 ? `<text x="${p.x}" y="${p.y - (dense ? 8 : 12)}">${p.place}</text>` : ''}${!dense || (h.length - 1 - i) % every === 0 ? `<text class="d" x="${p.x}" y="${H - 8}">${day(p)}</text>` : ''}</g>`).join('')}
  </svg>`;
}
function renderPlayerProfile() {
  const ov = $('#profileOv'); if (!ov) return;
  const all = allTournaments(), seasons = readSeasons(), scope = profileSeason;
  const mode = scope.startsWith('year:') ? 'year' : scope && !scope.startsWith('g:') ? 'season' : 'all';
  const st = playerStats(profileKey, scope, all);
  const life = scope ? playerStats(profileKey, '', all) : st;
  const dbp = DB.find(p => p.id === profileKey);
  const name = (dbp && dbp.name) || st.name || life.name || '?';
  const money = !freeClub();
  const ord = n => `${n}${n === 1 ? 'er' : 'e'}`;
  const pct = (a, b) => Math.round((a / b) * 100) + ' %';
  const dec = n => n.toFixed(1).replace('.', ',');
  const nz = (n, html) => (n ? html : '');
  const tile = (k, v, c = '') => `<div class="${cls('pf-stat', c)}"><div class="v">${v}</div><div class="k">${k}</div></div>`;
  const big = (k, v, c = '') => `<div class="${cls('pf-big', c)}"><b>${v}</b><span>${k}</span></div>`;

  // Période : saison (par défaut la dernière jouée), année (la dernière jouée) ou depuis toujours (groupes s'il y en a)
  const years = [...new Set(life.history.map(x => x.day.slice(0, 4)))];
  const lastSeason = (life.history.find(x => x.season && seasons.some(s => s.id === x.season)) || {}).season || (seasons[0] || {}).id;
  const chip = (m, to, label) => `<button type="button" class="${cls('gchip', mode === m && 'on')}" aria-pressed="${mode === m}" data-pf-mode="${to}">${label}</button>`;
  const opt = (v, label) => `<option value="${v}" ${v === scope ? 'selected' : ''}>${esc(label)}</option>`;
  const y = scope.slice(5);
  const pick = mode === 'season' ? seasons.map(s => opt(s.id, (hasGroups() ? groupName(s.groupId) + ' · ' : '') + s.name))
    : mode === 'year' ? (years.includes(y) ? years : [y, ...years]).map(v => opt('year:' + v, v))
    : hasGroups() ? [opt('', T('Tous les groupes', 'All groups', 'Todos los grupos')), ...allGroupIds().map(g => opt('g:' + g, groupName(g)))] : [];
  const period = `<div class="pf-period"><div class="pf-chips">${seasons.length ? chip('season', mode === 'season' ? scope : lastSeason, 'Saison') : ''}${chip('year', mode === 'year' ? scope : 'year:' + (years[0] || new Date().getFullYear()), 'Année')}${chip('all', mode === 'all' ? scope : '', 'Depuis toujours')}</div>
    ${pick.length ? `<select id="profileSeason" aria-label="Période">${pick.join('')}</select>` : ''}</div>`;

  // Rang et points : seulement sur une saison précise (chaque saison a son barème), jamais tant que le champion est secret
  const sea = mode === 'season' && seasons.find(s => s.id === scope);
  const sd = sea && !champSecret(sea) ? seasonStandings(sea) : null;
  const me = sd && sd.list.find(p => p.key === profileKey);
  const meLot = me && sea.closed ? seasonLot(me, seasonPrizes(sea)) : '';
  const rank = me ? `<div class="pf-rank"><b>${ord(me.rank)}${exAequo(me)}</b> du classement avec <b>${ptsTxt(me.points)}</b>${meLot ? `, <b>${esc(meLot)}</b>` : ''}<span>sur ${sd.list.length} joueurs</span></div>` : '';
  // Saisons terminées (champion dévoilé) de la période : victoires, meilleur rang, lots de fin de saison
  const ended = mode === 'season' ? [] : seasons.filter(s => s.closed && !champSecret(s) && (!scope.startsWith('g:') || inGroup(s, scope.slice(2)))).map(s => {
    const d = seasonStandings(s), p = d.list.find(x => x.key === profileKey), last = d.done.map(playedDay).sort().pop() || '';
    return p && (mode !== 'year' || last.startsWith(y)) ? { s, p, last, lot: seasonLot(p, seasonPrizes(s)) } : null;
  }).filter(Boolean).sort((a, b) => b.last.localeCompare(a.last));
  const sWins = ended.filter(x => x.p.rank === 1).length, sLots = ended.filter(x => x.lot);
  const seasonsBox = ended.length ? `<h4>Saisons</h4><div class="pf-grid">
    ${tile(sWins > 1 ? 'Saisons gagnées' : 'Saison gagnée', `${sWins} <small>sur ${ended.length}</small>`, sWins ? 'gold' : '')}
    ${sWins ? '' : tile('Meilleur classement', ord(Math.min(...ended.map(x => x.p.rank))))}
    ${sLots.length === 1 ? tile('Lot de saison', `${esc(sLots[0].lot)} <small>${esc(sLots[0].s.name)}</small>`, 'wide lots')
      : sLots.length ? tile('Lots de saison', `${sLots.length} <small>${sLots.slice(0, 3).map(x => `${esc(x.lot)} (${esc(x.s.name)})`).join(', ')}${sLots.length > 3 ? `, et ${sLots.length - 3} autre${sLots.length > 4 ? 's' : ''}` : ''}</small>`, 'wide lots') : ''}</div>` : '';

  const net = st.won - st.spent, sign = net > 0 ? 'pos' : net < 0 ? 'neg' : '';
  const rival = (k, r, s) => (r ? `<div class="pf-rival"><span>${k}</span><b>${esc(r.name)}</b><small>${s(r.n)}</small></div>` : '');
  const curve = placeCurve(st.history, profileCurveAll);
  const curveChips = st.history.length > 10 ? `<span class="pf-chips">${[['last', '10 derniers'], ['all', `Tous (${st.history.length})`]].map(([k, l]) => `<button type="button" class="${cls('gchip', (k === 'all') === profileCurveAll && 'on')}" aria-pressed="${(k === 'all') === profileCurveAll}" data-pf-curve="${k}">${l}</button>`).join('')}</span>` : '';
  // Lots ou gains à chaque tournoi (club, MTT) : la régularité dans les lots a un sens ; un tournoi de Noël dans un bar, non
  const lotsNorm = st.withPrize > 0 && st.withPrize * 2 >= st.played;
  const streak = lotsNorm && st.streak && st.streak.n >= 2 ? `<p class="pf-streak">${st.streak.n} tournois de suite ${!money ? (st.streak.itm ? T('dans les lots', 'in the prizes', 'en los premios') : T('hors des lots', 'out of the prizes', 'fuera de los premios')) : (st.streak.itm ? 'dans l\'argent' : 'hors de l\'argent')}</p>` : '';
  const bar = x => (x.N > 1 ? Math.round(((x.N - x.place) / (x.N - 1)) * 100) : 100);
  const where = mode === 'season' ? ' dans cette saison' : mode === 'year' ? ` en ${y}` : scope ? ' dans ce groupe' : '';
  const live = st.live ? `${st.live} tournoi${st.live > 1 ? 's' : ''} en cours` : '';

  const body = !st.played ? `<div class="notice">${live ? `${live} : les statistiques apparaîtront quand ${st.live > 1 ? 'ils seront terminés' : 'il sera terminé'}.` : `Aucun tournoi terminé pour ce joueur${where}.`}</div>` : `
    ${rank}
    <div class="pf-bigs">${big('Tournois', st.played)}${big(st.wins > 1 ? 'Victoires' : 'Victoire', st.wins, st.wins && 'gold')}${big('Place moyenne', dec(st.sumPlace / st.played))}</div>
    ${curve ? `<div class="pf-h4"><h4>Places sur ${profileCurveAll ? 'les tournois de la période' : 'les derniers tournois'}</h4>${curveChips}</div><div class="pf-curvebox">${curve}</div>` : ''}${streak}
    ${st.victim || st.killer ? `<h4>Rivalités</h4><div class="pf-rivals">${rival('Meilleur client', st.victim, n => `éliminé ${n} fois`)}${rival('Bête noire', st.killer, n => `l’a éliminé ${n} fois`)}</div>` : ''}
    ${money ? `<h4>Argent</h4><div class="pf-grid">${tile('Bilan', (net > 0 ? '+' : net < 0 ? '−' : '') + fmtMoney(Math.abs(net)), 'big ' + sign)}${tile('Misé', fmtMoney(st.spent))}${tile('Gagné', fmtMoney(st.won))}${st.spent ? tile('ROI', (net > 0 ? '+' : '') + Math.round((net / st.spent) * 100) + ' %', sign) : ''}${nz(st.biggest, tile('Plus gros gain', fmtMoney(st.biggest)))}</div>` : ''}
    ${seasonsBox}
    <h4>Détails</h4>
    <div class="pf-grid">
      ${nz(st.podiums, tile('Podiums', st.podiums))}
      ${nz(st.finals, tile('Tables finales', st.finals))}
      ${lotsNorm ? tile(money ? 'Places payées' : 'Dans les lots', `${st.itm} <small>sur ${st.withPrize} tournoi${st.withPrize > 1 ? 's' : ''} ${money ? 'à gains' : 'à lots'}</small>`, 'wide') : ''}
      ${tile('Meilleure place', ord(st.best))}
      ${nz(st.kos, tile('KO réalisés', st.kos))}
      ${nz(st.busted, tile('Éliminé', `${st.busted} <small>fois</small>`))}
      ${nz(st.rebuys, tile('Recaves', `${st.rebuys} <small>${dec(st.rebuys / st.played)} par tournoi, ${pct(st.withRebuy, st.played)} des tournois</small>`, 'wide'))}
      ${nz(st.addons, tile('Addons', st.addons))}
      ${nz(st.reentries, tile('Re-entries', st.reentries))}
    </div>
    <h4>Tournois</h4>
    <div class="table-wrap pf-hist"><table class="grid"><thead><tr><th>Date</th><th>Tournoi</th><th>Place</th>${st.rebuys ? '<th class="right pf-wide">Recaves</th>' : ''}${!money ? `<th>${T('Lot', 'Prize', 'Premio')}</th>` : '<th class="right pf-wide">Misé</th><th class="right">Gagné</th>'}</tr></thead><tbody>
      ${st.history.map(x => `<tr data-open-t="${x.id}" title="Ouvrir ce tournoi"><td>${dayDate(x.day).toLocaleDateString('fr-FR')}</td><td><b>${esc(x.name)}</b></td>
        <td class="pf-pl"><span class="${cls('pf-place', x.place <= 3 && 'pod')}">${x.place}</span><small> / ${x.N}</small><i class="pf-bar"><i style="width:${bar(x)}%"></i></i></td>${st.rebuys ? `<td class="right pf-wide">${x.rebuys || '—'}</td>` : ''}${!money ? `<td>${x.lot ? esc(x.lot) : '—'}</td>` : `<td class="right pf-wide">${fmtMoney(x.spent)}</td>
        <td class="right ${x.prize ? 'pos' : ''}">${x.prize ? fmtMoney(x.prize) : '—'}</td>`}</tr>`).join('')}
    </tbody></table></div>
    ${live ? `<p class="help">${live}, non compté${st.live > 1 ? 's' : ''}.</p>` : ''}`;
  ov.innerHTML = `<div class="modal profile" role="dialog" aria-modal="true" aria-label="Fiche de ${esc(name)}">
    <div class="pf-head"><h3>${esc(name)}</h3>
      <button class="ibtn" data-close title="Fermer (Échap)">✕</button></div>
    ${period}${body}</div>`;
}

/* =========================================================
   Global
   ========================================================= */
let activeTab = 'tournoi';
/* Cache tout ce qui concerne les recaves / addons quand le tournoi n'en a pas */
function applyFormat() {
  document.body.classList.toggle('no-rebuy', !S.settings.rebuysOn);
  document.body.classList.toggle('no-reentry', !S.settings.reentryOn);
  document.body.classList.toggle('no-latereg', S.settings.lateReg === false);
  document.body.classList.toggle('rebuy-reentry', !!(S.settings.rebuysOn && S.settings.reentryOn));
  document.body.classList.toggle('no-addon', !S.settings.addonsOn);
  document.body.classList.toggle('no-antes', !S.settings.antes);
  document.body.classList.toggle('freeroll', isFreeroll());
  document.body.classList.toggle('free-club', freeClub());
  const pt = document.querySelector('[data-tab="payouts"]');
  if (pt) pt.lastElementChild.textContent = freeClub() ? T('Lots', 'Prizes', 'Premios') : 'Payout';
}
function refreshData() {
  applyFormat();
  renderBoard(); renderPlayers(); updatePayoutAmounts(); renderBountyFields();
  if (activeTab === 'payouts') renderIcm();
  if (activeTab === 'club-players') renderClubPlayers();
  if (activeTab === 'home') renderHome();
}
function getPath(path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), S); }
function setPath(path, v) { const ks = path.split('.'), last = ks.pop(); ks.reduce((o, k) => o[k], S)[last] = v; }
function populateBinds() {
  $$('[data-bind]').forEach(el => {
    const v = getPath(el.dataset.bind);
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v == null || (el.placeholder === 'sans limite' && !v) ? '' : v;   // champ facultatif absent (ex. montée par niveau) : vide, pas « undefined »
  });
  $('#placesInput').value = S.payout.places;
  $('#forceBox').open = !!S.payout.override;   // un montant forcé ne doit pas rester caché
  $('#roundStep').value = String(S.payout.roundStep);
  renderTournamentSeason();
}
/* Les pages du niveau « Club » (hors tournoi) */
const CLUB_TABS = ['home', 'lobby', 'club-players', 'saison', 'templates'];
function showTab(name) {
  // Aller sur un onglet du tournoi depuis l'accueil « vide » : le tournoi par défaut devient un vrai tournoi
  if (ghost && !DISPLAY && !CLUB_TABS.includes(name)) { ghost = false; save(); }
  activeTab = name;
  if (name !== 'templates') { creating = null; $('#tab-templates').classList.remove('open'); }
  document.body.classList.toggle('in-club', CLUB_TABS.includes(name));
  document.body.classList.toggle('on-board', name === 'tournoi');
  $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + name));
  $('#btnNew').hidden = false;
  if (name === 'home') renderHome();
  if (name === 'lobby') renderLobby();
  if (name === 'club-players') renderClubPlayers();
  if (name === 'templates') renderTemplates();
  if (name === 'saison') renderSeason();
  if (name === 'structure') { renderStructure(); renderFormatSummary(); renderAssist(); renderChipPlan(); }
  if (name === 'joueurs') renderPlayers();
  if (name === 'payouts') { renderPayoutTable(); renderBountyFields(); renderIcm(); }
  if (name === 'tournoi') refitBoard();
  if (!DISPLAY) { try { localStorage.setItem('chipclock.tab', name); } catch (e) { } updateWakeLock(); }
}

function bindEvents() {
  $$('.tabs button').forEach(b => b.addEventListener('click', () => { $('#tab-templates').classList.remove('open'); if (b.dataset.tab === 'saison') seasonOpen = false; showTab(b.dataset.tab); }));

  // Champs liés à l'état
  document.addEventListener('focusin', e => {
    if (e.target.matches && e.target.matches('[data-bind], [data-sfield], [data-pct]')) pendingInputCk = e.target;
  });
  document.addEventListener('input', e => {
    const el = e.target, path = el.dataset && el.dataset.bind;
    if (!path) return;
    // Désactiver recaves / addons : on prévient si des recaves ou addons sont déjà enregistrés (ils seront remis à zéro)
    if ((path === 'settings.rebuysOn' || path === 'settings.addonsOn') && !el.checked) {
      const isRb = path === 'settings.rebuysOn', n = sum(S.entrants.map(x => (isRb ? x.rebuys : x.addons)));
      if (n && !el._qqOk) {
        el.checked = true;
        askConfirm(isRb ? T(`${n > 1 ? `Les ${n} recaves déjà enregistrées seront supprimées` : 'La recave déjà enregistrée sera supprimée'}. Continuer ?`, `${n} rebuy(s) already recorded will be deleted. Continue?`, `Se eliminarán ${n} recompra(s) ya registrada(s). ¿Continuar?`) : T(`${n > 1 ? `Les ${n} add-ons déjà enregistrés seront supprimés` : 'L\'add-on déjà enregistré sera supprimé'}. Continuer ?`, `${n} add-on(s) already recorded will be deleted. Continue?`, `Se eliminarán ${n} add-on(s) ya registrado(s). ¿Continuar?`)).then(ok => { if (!ok) return; el._qqOk = true; el.checked = false; el.dispatchEvent(new Event('input', { bubbles: true })); el._qqOk = false; });
        return;
      }
    }
    if (el.type === 'checkbox') { pendingInputCk = el; }
    inputCheckpoint(el);
    let v = el.type === 'checkbox' ? el.checked : el.dataset.type === 'text' ? el.value : Math.max(0, num(el.value));
    if (path === 'table.maxPlayers') v = Math.round(v) >= 2 ? Math.round(v) : 0;   // 0 ou vide = sans limite
    else if (path.startsWith('table.')) v = Math.max(2, Math.round(v));
    if (path === 'settings.rebuyUntil' || path === 'settings.regUntil' || path === 'settings.reentryMax' || path === 'settings.addonMax') v = Math.round(v);
    if (path === 'payout.buyin') {   // recave et addon au même prix que le buy-in : ils suivent
      const old = S.payout.buyin;
      if (S.payout.rebuyCost === old) S.payout.rebuyCost = v;
      if (S.payout.addonCost === old) S.payout.addonCost = v;
      setTimeout(populateBinds, 0);
    }
    if (path === 'name') S.autoName = false;   // renommé à la main : le nom ne suit plus le format
    setPath(path, v);
    if (path === 'settings.lateReg') applyFormat();
    if (path === 'settings.rebuyUntil' || path === 'settings.regUntil' || path === 'settings.lateReg') { renderPlayers(); renderClock(); regPrev = regMsLeft(); }
    if (path === 'settings.antes' || path === 'settings.anteFrom') {
      if (path === 'settings.anteFrom') S.settings.anteFrom = Math.max(1, Math.round(v) || 1);
      if (S.settings.antes) applyAnteFrom();
      applyFormat(); renderStructure();
    }
    if (path === 'settings.rebuysOn' && !v) { S.entrants.forEach(x => { x.rebuys = 0; }); S.kos = S.kos.filter(k => k.type !== 'rebuy'); }
    if (path === 'settings.addonsOn' && !v) S.entrants.forEach(x => { x.addons = 0; });
    if (path === 'settings.rebuysOn' || path === 'settings.addonsOn' || path === 'settings.reentryOn' || path === 'settings.reentryMax') { applyFormat(); renderPlayers(); updatePayoutAmounts(); }
    if (path.startsWith('table.')) renderPlayers();
    if (path.startsWith('payout.')) { updatePayoutAmounts(); renderPlayers(); }
    if (path === 'payout.bountyMode') renderBountyFields();
    if (path === 'payout.freeroll') { applyFormat(); renderPayoutTable(); renderBountyFields(); if (v) toast(T('Freeroll : saisissez les lots dans l\'onglet Payout', 'Freeroll: enter the prizes in the Payout tab', 'Freeroll: introduce los premios en la pestaña Payout')); }
    renderBoard();
    save();
    if (activeTab === 'structure') { renderFormatSummary(); renderAssist(false); }
  });
  // Bounty On/Off (comme recaves et addon) : on retient le dernier type choisi
  $('#bountyToggle').addEventListener('change', e => {
    checkpoint(e.target.checked ? 'Bounty activé' : 'Bounty désactivé');
    if (e.target.checked) S.payout.bountyMode = S.payout.bountyLast || 'ko';
    else { if (bountyOn()) S.payout.bountyLast = S.payout.bountyMode; S.payout.bountyMode = 'none'; }
    populateBinds(); renderBountyFields(); updatePayoutAmounts(); renderPlayers(); renderBoard(); save();
    if (activeTab === 'structure') { renderFormatSummary(); renderAssist(false); }
  });
  // Recadre les valeurs de table invalides en sortie de champ
  document.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.bind && e.target.dataset.bind.startsWith('table.')) populateBinds(); });

  // Contrôles horloge
  $('#btnPlay').addEventListener('click', toggleRun);
  $('#mcPlay').addEventListener('click', toggleRun);
  // Main par main
  $('#btnH4h').addEventListener('click', () => (S.h4h && S.h4h.on ? stopH4h() : askH4h()));
  $('#h4hDlg').addEventListener('click', e => {
    const b = e.target.closest('[data-h4m]'); if (!b) return;
    try { localStorage.setItem('chipclock.h4hMin', b.dataset.h4m); } catch (er) { }
    $('#h4hDlg').hidden = true; startH4h();
  });
  // Un mot sous chaque bouton à pictogramme
  [['btnSound', T('Sons', 'Sounds', 'Sonido')], ['btnVoice', T('Voix', 'Voice', 'Voz')], ['btnAnn', T('Annonces', 'Messages', 'Mensajes')],
   ['btnH4h', T('Main par main', 'Hand for hand', 'Mano por mano')], ['btnTv', T('Écran TV', 'TV screen', 'Pantalla TV')], ['btnFull', T('Plein écran', 'Full screen', 'Pantalla completa')]]
    .forEach(([id, label]) => $('#' + id).insertAdjacentHTML('beforeend', `<span>${label}</span>`));
  // Plein écran : masqué là où le navigateur ne le permet pas (iPhone notamment)
  if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) $('#btnFull').hidden = true;
  $('#h4h').addEventListener('click', e => {
    const t = e.target.closest('[data-h4t]'); if (t) return toggleH4hTable(t.dataset.h4t);
    const b = e.target.closest('[data-h4]'); if (!b) return;
    if (b.dataset.h4 === 'start') askH4h();
    if (b.dataset.h4 === 'next') nextH4hRound();
    if (b.dataset.h4 === 'stop') stopH4h();
    if (b.dataset.h4 === 'itm') endH4hInMoney();
    if (b.dataset.h4 === 'result') setEndHidden(false);
  });
  $('#endScreen').addEventListener('click', e => {
    const b = e.target.closest('[data-es]'); if (!b) return;
    if (b.dataset.es === 'share') return shareResult();
    if (b.dataset.es.startsWith('tab-')) { S.endTab = b.dataset.es.slice(4); save(); return renderEndScreen(); }   // la TV suit
    const view = { night: false, champ: true, final: 'rank' }[b.dataset.es];
    if (view !== undefined) { S.endChamp = view; save(); return renderEndScreen(); }   // la TV suit
    setEndHidden(true);
    // Sans saison, le bloc Classement de l'horloge montre déjà toutes les places une fois le tournoi fini
    if (b.dataset.es === 'rank' && S.seasonId && readSeasons().some(x => x.id === S.seasonId)) openSeasonPage(S.seasonId);
  });
  $('#clubModeSel').addEventListener('change', e => { setClubMode(e.target.value); toast(freeClub() ? T('Club à lots : uniquement des freerolls avec lots', 'Prize club: freerolls with prizes only', 'Club de premios: solo freerolls con premios') : T('Club avec argent', 'Cash club', 'Club con dinero')); });
  // Premier lancement : choix du type de club sur l'accueil
  $('#homeHero').addEventListener('click', e => { const b = e.target.closest('[data-club]'); if (b) { setClubMode(b.dataset.club); renderHome(); } });
  $('#miniClock').addEventListener('click', () => showTab('tournoi'));
  // Écran large : la petite horloge passe dans la barre du haut ; étroit, elle reste dans la barre du dessous
  // (téléphone tenu droit d'au moins 390 px : aussi dans la barre du haut ; plus étroit, elle reste dessous faute de place)
  const miniWide = matchMedia('(min-width: 1101px), (max-width: 760px) and (min-width: 390px) and (orientation: portrait)'), placeMini = () => (miniWide.matches ? $('.top-actions') : $('.subbar')).prepend($('#miniWrap'));
  miniWide.addEventListener('change', placeMini); placeMini();
  // Téléphone tenu droit : menu « trois traits » (compte, réglages, aide)
  const moreBtn = $('#btnMore'), moreMenu = $('#moreMenu'), setMore = open => { moreMenu.hidden = !open; moreBtn.setAttribute('aria-expanded', String(open)); };
  moreBtn.addEventListener('click', () => setMore(moreMenu.hidden));
  moreMenu.addEventListener('click', e => { setMore(false); const b = e.target.closest('[data-go]'), t = b && document.getElementById(b.dataset.go); if (t) t.click(); });
  document.addEventListener('click', e => { if (!moreMenu.hidden && !e.target.closest('#btnMore, #moreMenu')) setMore(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !moreMenu.hidden) setMore(false); });
  $('#btnNext').addEventListener('click', () => goTo(S.clock.index + 1));
  $('#btnPrev').addEventListener('click', () => goTo(S.clock.index - 1));
  $('#btnPlus').addEventListener('click', () => addTime(60000));
  $('#btnMinus').addEventListener('click', () => addTime(-60000));
  $('#btnSound').addEventListener('click', () => {
    S.sound = !S.sound; if (S.sound) beep(880, 0.1);
    save(); renderClock(); scheduleClockSounds();
    toast(S.sound ? 'Son activé' : 'Son coupé');
  });
  $('#btnVoice').addEventListener('click', () => { $('#voiceMode').value = voiceMode; renderVoiceSelect(); openBox('#voiceDlg'); });
  $('#btnAnn').addEventListener('click', openAnn);
  $('#btnFull').addEventListener('click', toggleFullscreen);
  $('#btnTv').addEventListener('click', openTvWindow);
  $('#btnUndo').addEventListener('click', undo);
  $('#btnRedo').addEventListener('click', redo);
  // Clic sur l'anneau (souris seulement, voir styles.css) : on se place à cet endroit du niveau
  $('#ring').addEventListener('click', e => {
    const p = e.currentTarget, L = p.getTotalLength(), at = new DOMPoint(e.clientX, e.clientY).matrixTransform(p.getScreenCTM().inverse());
    let best = 0, dist = Infinity;
    for (let i = 0; i < 720; i++) { const q = p.getPointAtLength(L * i / 720), d = Math.hypot(q.x - at.x, q.y - at.y); if (d < dist) { dist = d; best = i / 720; } }
    const it = cur(); if (!it) return;
    checkpoint('Déplacement dans le niveau', 'clock');
    const span = it.type === 'level' && S.clock.remaining <= 60000 ? 60000 : itemMs(it);   // dernière minute : l'anneau compte les secondes
    S.clock.remaining = Math.max(1000, span * (1 - best)); save(); renderClock(); scheduleClockSounds();
  });
  document.addEventListener('keydown', e => {
    if (DISPLAY) { if (e.key === 'f' || e.key === 'F') toggleFullscreen(); return; }
    const inField = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if ((e.ctrlKey || e.metaKey) && !inField) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); return undo(); }
      if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); return redo(); }
    }
    if (CLUB_TABS.includes(activeTab) || inField || $('.modal-ov:not([hidden])') || !$('#settingsOv').hidden) return;
    if (document.activeElement.closest('#tab-joueurs button, #tab-joueurs summary, #playerMenu')) return;   // au clavier, Espace appuie sur le bouton choisi
    if (e.code === 'Space') { e.preventDefault(); toggleRun(); }
    else if (e.key === 'ArrowRight') goTo(S.clock.index + 1);
    else if (e.key === 'ArrowLeft') goTo(S.clock.index - 1);
    else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  });
  // Réactive le son au premier clic (les navigateurs l'exigent) et recale les sons programmés
  document.addEventListener('pointerdown', () => { if (!actx || actx.state !== 'running') ensureAudio(); }, { passive: true });
  document.addEventListener('visibilitychange', () => { updateWakeLock(); if (document.visibilityState === 'visible') scheduleClockSounds(); });

  // Élimination rapide depuis le classement
  $('#rankTabs').addEventListener('click', e => { const tb = e.target.closest('[data-rtab]'); if (tb) { rankTab = tb.dataset.rtab; renderBoardRank(); } });
  $('#boardRank').addEventListener('click', e => {
    const b = e.target.closest('[data-act="elim"]'); if (!b) return;
    const ent = S.entrants.find(x => x.id === b.dataset.id);
    if (!ent) return;
    requestEliminate(ent);   // la fenêtre « Qui l'a éliminé ? » sert aussi de confirmation (bouton Annuler)
  });

  // ----- Mes tournois
  $('#btnNew').addEventListener('click', chooseNewTournament);
  $('#btnLobbyNew').addEventListener('click', chooseNewTournament);
  bindTemplateEvents();
  $('#btnBackClub').addEventListener('click', () => { save(); showTab('home'); });
  $('#brandLink').addEventListener('click', e => { e.preventDefault(); save(); showTab('home'); });
  initClubPlayerTools();
  $('#tab-club-players').addEventListener('click', async e => {
    const gc = e.target.closest('[data-cpg]'); if (gc) { clubPlayerGroup = gc.dataset.cpg; return renderClubPlayers(); }
    if (e.target.closest('[data-grp="new"]')) { $('#rowMenu').hidePopover(); await groupAction('new'); return renderClubPlayers(); }
    const so = e.target.closest('[data-cpsort]');
    if (so) {
      const key = so.dataset.cpsort;
      cpSort = { key, dir: cpSort.key === key ? -cpSort.dir : key === 'name' || key === 'avg' ? 1 : -1 };
      renderClubPlayers(); return $(`[data-cpsort="${key}"]`).focus();
    }
    const b = e.target.closest('[data-cp]'); if (!b) return;
    const act = b.dataset.cp;
    if (act === 'more') return openRowMenu(b, [['data-cp="import"', 'Importer une liste'], ['data-cp="export"', 'Exporter la liste'], ['data-grp="new"', 'Créer un groupe de joueurs']]);
    if (b.closest('#rowMenu')) $('#rowMenu').hidePopover();
    if (act === 'import') return openImport();
    if (act === 'export') return exportPlayers();
    const p = DB.find(x => x.id === b.dataset.id); if (!p) return;
    if (act === 'open') openPlayerProfile(p.id, clubProfileScope());
    if (act === 'menu') openRowMenu(b, [[`data-cp="ren" data-id="${p.id}"`, 'Renommer ou fusionner un doublon'], [`data-cp="del" data-id="${p.id}" class="danger"`, 'Retirer de la liste']]);
    if (act === 'ren') renamePlayer(p);
    if (act === 'del' && await askConfirm(`Retirer ${p.name} de la liste des joueurs enregistrés ?\n\nSes résultats passés restent dans les tournois.`)) { DB = DB.filter(x => x.id !== p.id); saveDB(); renderClubPlayers(); renderPlayers(); }
  });
  $('#lobbySearch').addEventListener('input', renderLobby);
  $('#tab-home').addEventListener('click', e => {
    const b = e.target.closest('[data-home]'); if (!b) return;
    if (b.dataset.home === 'new') chooseNewTournament();
    if (b.dataset.home === 'night') { const a = readSeasons().find(x => x.id === b.dataset.season && !x.closed && !x.upcoming); if (a) { setCurrentGroup(a.groupId || ''); launchNight(a, nextNight(a)); } }
    if (b.dataset.home === 'season') openSeasonPage(b.dataset.id);
    if (b.dataset.home === 'all') showTab('lobby');
    if (b.dataset.home === 'import') $('#importFile').click();
    if (b.dataset.home === 'account') openAccount();
    if (b.dataset.home === 'rank') { homeSeason = b.dataset.id; renderHome(); }
    if (b.dataset.home === 'profile') openPlayerProfile(b.dataset.id, b.dataset.season);
    if (['resume', 'open', 'players'].includes(b.dataset.home)) { const s = openedOr(b.dataset.id); if (s) { openTournament(s); if (b.dataset.home === 'players') showTab('joueurs'); } }
  });
  $('#btnExportAll').addEventListener('click', exportAll);
  $('#btnImport').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    const bad = () => toast('Fichier invalide : choisissez un export ITM (.json)');
    f.text().then(txt => JSON.parse(txt)).then(obj => {
      try { importData(obj); }
      catch (er) { if (/^(format|vide)$/.test(er.message)) bad(); else toast('Import interrompu : une partie a pu être ajoutée. Vérifiez Mes tournois avant de réessayer'); }   // après ces deux refus, l'import a déjà commencé à écrire
    }, bad);
    e.target.value = '';
  });
  $('#tab-lobby').addEventListener('click', e => {
    if (e.target.closest('[data-lnew]')) return chooseNewTournament();
    const b = e.target.closest('[data-lob]') || (e.target.closest('#lobbyList tr[data-id]') && { dataset: { lob: 'open' } });
    if (!b) return;
    const id = e.target.closest('[data-id]').dataset.id, act = b.dataset.lob;
    if (act === 'menu') return openRowMenu(b, [['dup', 'Dupliquer'], ['export', 'Exporter'], ['del', 'Supprimer', 'danger']].map(([a, label, cls = '']) => [`data-lob="${a}" data-id="${id}" class="${cls}"`, label]));
    if (e.target.closest('#rowMenu')) $('#rowMenu').hidePopover();
    const get = () => (id === S.id ? (save(), S) : readTournament(id));
    switch (act) {
      case 'open': { const s = get(); if (s) openTournament(s); break; }
      case 'dup': { const s = get(); if (s) { newTournament(s, `${s.name} (copie)`, {}, true, () => toast('Tournoi dupliqué : structure et réglages repris, sans les joueurs')); } break; }
      case 'export': exportTournament(id); break;
      case 'del': deleteTournament(id); break;
    }
  });

  // ----- Structure
  $('#structBody').addEventListener('input', e => {
    const el = e.target, f = el.dataset.sfield; if (!f) return;
    const tr = el.closest('tr'), it = S.structure.find(x => x.id === tr.dataset.id); if (!it) return;
    inputCheckpoint(el);
    if (f === 'note') { it.note = el.value.trim(); renderBoard(); save(); return; }
    let v = Math.max(0, num(el.value));
    if (f === 'min') {
      v = Math.max(1, v);
      if (cur() === it) S.clock.remaining = Math.max(1000, S.clock.remaining + (v - it.min) * 60000);
    }
    if (f === 'sb' && it.bb === it.sb * 2) { it.bb = v * 2; tr.querySelector('[data-sfield="bb"]').value = it.bb; }
    if (f === 'bb' && S.settings.antes && it.ante === it.bb) { it.ante = v; const a = tr.querySelector('[data-sfield="ante"]'); if (a) a.value = v; }
    it[f] = v;
    updateStructSummary(); renderBoard(); save();
    if (f === 'min') scheduleClockSounds();
  });
  $('#structBody').addEventListener('click', e => {
    const b = e.target.closest('[data-sact]'); if (!b) return;
    const id = b.closest('tr').dataset.id, i = S.structure.findIndex(x => x.id === id);
    const a = b.dataset.sact;
    if (a === 'go') { goTo(i); toast('Horloge positionnée sur cette ligne'); return; }
    mutateStructure(() => {
      const s = S.structure;
      if (a === 'up' && i > 0) [s[i - 1], s[i]] = [s[i], s[i - 1]];
      if (a === 'down' && i < s.length - 1) [s[i + 1], s[i]] = [s[i], s[i + 1]];
      if (a === 'insLevel') s.splice(i + 1, 0, newLevelAfter(i));
      if (a === 'insPause') s.splice(i + 1, 0, newPause());
      if (a === 'del') s.splice(i, 1);
    });
  });
  // ----- Assistant de structure
  ['#asPlayers', '#fmtExpected'].forEach(sel => $(sel).addEventListener('input', e => { setExpected(e.target.value); renderAssist(false); }));
  $('#fmtExpected').addEventListener('change', renderFormatSummary);
  ['#asHours', '#asPace'].forEach(sel => $(sel).addEventListener('input', () => {
    S.settings.assist = { ...assistOpts(), hours: num($('#asHours').value, 0), pace: $('#asPace').value };
    save(); renderAssist(false);
  }));
  $('#assistPreview').addEventListener('click', e => {
    const b = e.target.closest('[data-asfix]'); if (!b) return;
    const o = assistOpts();
    S.settings.assist = { ...o, ...(b.dataset.asfix === 'hours' ? { hours: +b.dataset.v } : { pace: b.dataset.v }) };
    save(); renderAssist(true);
  });
  $('#btnAssist').addEventListener('click', async () => {
    const plan = planStructure(assistOpts(), S.settings);
    if (!await askConfirm(`Remplacer la structure actuelle par celle de l'assistant ?\n\n${plan.levels} niveaux de ${plan.minutes} min, fin estimée vers ${fmtHM(plan.end)}.`)) return;
    checkpoint('Structure de l\'assistant', 'all');
    S.structure = plan.structure; S.settings.structDone = true;
    Object.assign(S.settings.gen, { sbStart: plan.sb0, minutes: plan.minutes, levels: plan.levels + plan.reserve, breakEvery: plan.breakEvery, breakMin: plan.breakMin });
    S.clock.index = 0; S.clock.remaining = itemMs(S.structure[0]); S.clock.running = false;
    save(); renderStructure(); renderBoard(); renderClock(); populateBinds(); scheduleClockSounds(); updateWakeLock();
    $('#genDlg').hidden = true;
    toast(`Structure créée : ${plan.levels} niveaux de ${plan.minutes} min`);
  });
  $('#btnAddLevel').addEventListener('click',() => mutateStructure(() => S.structure.push(newLevelAfter(S.structure.length - 1))));
  $('#btnAddPause').addEventListener('click', () => mutateStructure(() => S.structure.push(newPause())));
  $('#btnGenerate').addEventListener('click', async () => {
    if (!await askConfirm('Remplacer la structure actuelle par une structure générée ?')) return;
    checkpoint('Génération de la structure', 'all');
    const g = S.settings.gen;
    g.levels = Math.max(1, Math.min(60, Math.round(g.levels))); g.minutes = Math.max(1, g.minutes); g.sbStart = Math.max(1, g.sbStart);
    if (minChip()) g.sbStart = roundChip(g.sbStart, minChip());   // départ payable avec la mallette
    S.structure = fitStructureToChips(generateStructure(g, S.settings.antes, S.settings.anteFrom), minChip());
    S.clock.index = 0; S.clock.remaining = itemMs(S.structure[0]); S.clock.running = false;
    save(); renderStructure(); renderBoard(); renderClock(); populateBinds(); scheduleClockSounds(); updateWakeLock();
    $('#genDlg').hidden = true;
    const lost = g.levels - S.structure.filter(x => x.type === 'level').length;
    toast(lost > 0 ? T(`Structure générée · niveaux impayables avec vos jetons retirés : ${lost}`, `Structure generated · levels your chips can’t pay removed: ${lost}`, `Estructura generada · niveles que tus fichas no pueden pagar quitados: ${lost}`) : 'Structure générée');
  });

  // ----- Joueurs
  bindPlayers();
  $$('#balanceBar, #boardAdvice, #playersAdvice').forEach(el => el.addEventListener('click', e => {
    const b = e.target.closest('[data-bb]'); if (!b) return;
    if (b.dataset.bb === 'later') { const a = balanceAdvice(); balanceSnooze = a ? a.sig : ''; renderBalanceBar(); }
    else openBalanceAction();
  }));

  // ----- Payouts
  $('#placesInput').addEventListener('change', e => setPlaces(num(e.target.value, 1)));
  $('#placesHint').addEventListener('click', e => { const b = e.target.closest('#btnPlacesSug'); if (b) { setPlaces(+b.dataset.n); toast(`${b.dataset.n} places payées`); } });
  $('#payoutBody').addEventListener('input', e => {
    const li = e.target.dataset.lot;
    if (li !== undefined) {   // freeroll : saisie d'un lot
      inputCheckpoint(e.target);
      if (!Array.isArray(S.payout.lots)) S.payout.lots = [];
      S.payout.lots[+li] = e.target.value.slice(0, 80);
      save(); renderBoard(); renderLotSeason(); return;
    }
    const i = e.target.dataset.pct; if (i === undefined) return;
    inputCheckpoint(e.target);
    S.payout.percents[+i] = Math.max(0, num(e.target.value));
    save(); updatePayoutAmounts(); renderBoard();
  });
  $('#btnPreset').addEventListener('click', () => { checkpoint('Répartition standard'); S.payout.percents = presetPercents(S.payout.places); save(); renderPayoutTable(); renderBoard(); });
  $('#btnRound').addEventListener('click', () => {
    checkpoint(S.payout.rounded ? 'Annulation de l\'arrondi' : 'Arrondi des gains');
    S.payout.rounded = !S.payout.rounded;
    if (S.payout.rounded && Math.round(sum(S.payout.percents) * 1000) / 1000 !== 100) toast('Le total doit faire 100 % pour arrondir');
    save(); updatePayoutAmounts(); renderBoard();
  });
  $('#roundStep').addEventListener('change', e => { checkpoint('Pas d\'arrondi'); S.payout.roundStep = num(e.target.value, 5); save(); updatePayoutAmounts(); renderBoard(); });

  // ----- Voix
  if ('speechSynthesis' in window) speechSynthesis.addEventListener('voiceschanged', renderVoiceSelect);
  renderVoiceSelect();
  $('#voiceSelect').addEventListener('change', e => {
    try { localStorage.setItem('chipclock.voiceName', e.target.value); } catch (er) { }
    speechSynthesis.cancel(); speak(levelSpeech(7, 250, 500, 0), true);
  });
  $('#btnVoiceTest').addEventListener('click', () => { speechSynthesis.cancel(); speak(levelSpeech(7, 250, 500, 500), true); });

  // ----- ICM, saisons
  $('#icmBody').addEventListener('input', e => {
    const d = e.target.dataset;
    if (d.icm !== undefined) { icmStacks[d.icm] = Math.max(0, num(e.target.value)); updateIcm(); }
    if (d.dealIn !== undefined) { dealIn[d.dealIn] = Math.round(Math.max(0, num(e.target.value)) * 100); dealTouched = true; updateDealTotals(); }
  });
  $('#btnIcmReset').addEventListener('click', () => { icmStacks = {}; renderIcm(); });
  $('#dealWrap').addEventListener('click', async e => {
    if (e.target.closest('[data-deal]')) return recordDeal();
    const f = e.target.closest('[data-fill]');
    if (f) return fillDeal(f.dataset.fill);
    if (e.target.closest('#btnDealCancel') && await askConfirm('Annuler le deal ? Les gains reviennent à la répartition normale par place.')) {
      checkpoint('Annulation du deal');
      // Si le deal avait terminé le tournoi, les joueurs classés aux tapis reviennent en jeu
      (S.deal.endedIds || []).forEach(id => { const e = S.entrants.find(x => x.id === id); if (e) { e.eliminated = false; e.elimOrder = null; if (seatingExists()) seatPlayer(e); } });
      S.deal = null; save(); refreshData(); renderDeal(); renderIcm(); toast('Deal annulé');
    }
    if (e.target.closest('#btnDealEnd')) endTournamentByDeal();
  });
  bindSeasonEvents();

  window.addEventListener('beforeunload', save);
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else {
    if (activeTab !== 'tournoi') showTab('tournoi');
    const el = document.documentElement;
    if (el.requestFullscreen) el.requestFullscreen().catch(() => toast('Plein écran refusé par le navigateur'));
  }
}

/* Thème de couleurs (réglage global, pas par tournoi) */
function applyTheme(theme) {
  const emerald = theme === 'emerald';
  if (emerald) document.documentElement.dataset.theme = 'emerald'; else delete document.documentElement.dataset.theme;
  const src = emerald ? 'logo-emerald.svg' : 'logo.svg';
  $$('img[src^="logo"]').forEach(img => { img.src = src; });
  $('#favicon').href = src;
  if (!DISPLAY) { try { localStorage.setItem('chipclock.theme', emerald ? 'emerald' : 'purple'); } catch (e) { } }
}
function initTheme() {
  applyTheme(document.documentElement.dataset.theme === 'emerald' ? 'emerald' : 'purple');
  $$('[data-theme-set]').forEach(b => b.addEventListener('click', () => {
    applyTheme(b.dataset.themeSet); renderSettings();
    toast(b.dataset.themeSet === 'emerald' ? 'Thème Émeraude & or' : 'Thème Bordeaux & or');
  }));
}

/* Panneau Réglages (type de club et thème) ; la même fenêtre sert à « Compte et données » */
function renderSettings() {
  const theme = document.documentElement.dataset.theme === 'emerald' ? 'emerald' : 'purple';
  $$('[data-theme-set]').forEach(b => b.classList.toggle('on', b.dataset.themeSet === theme));
  $('#clubModeSel').value = clubMode || 'money';
  $('#askKillerCk').checked = localStorage.getItem(KEY_ASK_KILLER) !== '0';
  $('#bubbleFxCk').checked = localStorage.getItem(KEY_BUBBLE_FX) !== '0';
}
function openSettings() { settingsView(false); renderSettings(); $('#settingsOv').hidden = false; }
function settingsView(account) { $('#settingsOv').classList.toggle('only-account', account); $('#settingsTitle').textContent = account ? T('Compte et données', 'Account and data', 'Cuenta y datos') : T('Réglages', 'Settings', 'Ajustes'); }
function closeSettings() { $('#settingsOv').hidden = true; }
/* Compte, import et export (icône du haut, lien de l'accueil) */
function openAccount() { openSettings(); settingsView(true); const m = $('#syncMail'); if (m) m.focus({ preventScroll: true }); }
const accountLink = () => Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k)) ? '' : `<span>${T('Déjà un compte ?', 'Already have an account?', '¿Ya tiene una cuenta?')} <button type="button" class="m-lien" data-home="account">${T('Se connecter', 'Sign in', 'Iniciar sesión')}</button></span>`;
function setVoice(mode) {
  voiceMode = mode;
  try { localStorage.setItem('chipclock.voice', mode); } catch (e) { }
  if (!voiceOn() && 'speechSynthesis' in window) speechSynthesis.cancel();
  renderClock();
}
function openAnn() {
  const ann = annData(); $('#annText').value = ann.text || ''; $('#annEvery').value = String([8, 12, 20, 30].includes(+ann.every) ? +ann.every : 12);
  openBox('#annDlg'); $('#annText').focus();
}
function initSettings() {
  $('#btnSettings').addEventListener('click', openSettings);
  $('#btnSettingsClose').addEventListener('click', closeSettings);
  $('#askKillerCk').addEventListener('change', e => store(KEY_ASK_KILLER, e.target.checked ? '1' : '0'));
  $('#bubbleFxCk').addEventListener('change', e => store(KEY_BUBBLE_FX, e.target.checked ? '1' : '0'));
  const saveAnn = () => { try { localStorage.setItem('chipclock.ann', JSON.stringify({ text: $('#annText').value.slice(0, 2000), every: +$('#annEvery').value || 12 })); } catch (e) { } renderTicker(); };
  $('#annText').addEventListener('input', saveAnn);
  $('#annEvery').addEventListener('change', saveAnn);
  $('#ticker').addEventListener('click', openAnn);
  $('#settingsOv').addEventListener('click', e => { if (e.target.id === 'settingsOv') closeSettings(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#settingsOv').hidden) closeSettings(); });
  $('#voiceMode').addEventListener('change', e => { setVoice(e.target.value); if (voiceMode === 'on') speak('Annonce vocale activée'); });
  // Fiche joueur : Échap pour fermer, clic sur un nom pour l'ouvrir (partout dans l'appli)
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#profileOv') && !$('.modal-ov:not(#profileOv):not([hidden])')) { e.stopPropagation(); closePlayerProfile(); } }, true);
  document.addEventListener('click', e => {
    const p = e.target.closest('[data-profile]');
    if (p && !e.target.closest('button, .tip')) { e.preventDefault(); openPlayerProfile(p.dataset.profile, p.dataset.season || (p.closest('#clubPlayers') ? clubProfileScope() : '')); }
  });
}

/* Menu auto-masqué en plein écran */
let fsTimer = null, fsHintTimer = null;
function showFsMenu() {
  if (!document.body.classList.contains('fs')) return;
  document.body.classList.add('fs-show');
  clearTimeout(fsTimer);
  fsTimer = setTimeout(() => { if (!$('.topbar').matches(':hover')) document.body.classList.remove('fs-show'); }, 2500);
}
function initFullscreen() {
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    document.body.classList.toggle('fs', on);
    document.body.classList.remove('fs-show');
    clearTimeout(fsHintTimer);
    document.body.classList.toggle('fs-hint-on', on);
    if (on) fsHintTimer = setTimeout(() => document.body.classList.remove('fs-hint-on'), 3500);
  });
  ['mousemove', 'touchstart', 'pointerdown'].forEach(ev => document.addEventListener(ev, showFsMenu, { passive: true }));
  $('.topbar').addEventListener('mouseleave', showFsMenu);
}

/* =========================================================
   Démarrage
   ========================================================= */
(function init() {
  // Au démarrage : on arrive toujours sur l'accueil (carte « Reprendre »),
  // sauf si l'horloge tourne (ex. F5 en pleine partie) : on retombe alors directement dessus.
  const resumeOnStart = !ghost && !isFinished() && S.clock.running;
  rebuildIndex();
  renameNights();
  if (S.clock.remaining == null) S.clock.remaining = itemMs(cur());
  if (S.clock.running) { silent = true; advanceBy(Date.now() - (S.clock.savedAt || Date.now())); silent = DISPLAY; }
  if (S.payout.percents.length !== S.payout.places) S.payout.percents = presetPercents(S.payout.places);
  save(); // le tournoi courant apparaît toujours dans « Mes tournois »
  seasonTick(false);   // saisons terminées ou commencées depuis la dernière visite (annoncées sur l'accueil)
  populateBinds();
  bindEvents();
  initFullscreen();
  initTheme();
  initSettings();
  applyFormat();
  renderBountyFields();
  updateUndoUI();
  if (DISPLAY) initDisplayMode();
  else {
    let tab = 'tournoi';
    try { tab = localStorage.getItem('chipclock.tab') || 'tournoi'; } catch (e) { }
    if (tab === 'format') tab = 'structure';
    // On ouvre l'accueil du club ; si l'horloge tourne, on retombe directement dans le tournoi
    if (!resumeOnStart) tab = 'home';
    else if (CLUB_TABS.includes(tab) || !['tournoi', 'structure', 'joueurs', 'payouts'].includes(tab)) tab = 'tournoi';
    showTab(tab);
    if (S.clock.running && S.sound) toast('Horloge en marche : cliquez n\'importe où pour réactiver le son');
    followOtherTabs();
  }
  renderClock();
  updateWakeLock();
  setInterval(tick, 250);
  if (!DISPLAY) setInterval(rankAutoScroll, 40);
  if (document.fonts) document.fonts.ready.then(refitBoard);
  $('#boardRank').addEventListener('mouseenter', () => { rankScroll.hover = true; });
  $('#boardRank').addEventListener('mouseleave', () => { rankScroll.hover = false; rankScroll.pos = $('#boardRank').scrollTop; });
  // Demande au navigateur de ne pas effacer les données de lui-même (manque de place, site peu visité)
  if (!DISPLAY && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  // Appli installable et utilisable hors connexion (seulement en ligne : pas en ouvrant le fichier depuis l'ordinateur)
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(reg => {
    const files = [...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map(el => el.src || el.href);
    if (reg.active) reg.active.postMessage({ keep: files });
  }).catch(() => { });
})();
