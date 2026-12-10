/* ITM : fonctionnement hors connexion (service worker)
   - La page (index.html) : réseau d'abord, pour recevoir tout de suite les nouvelles versions ; copie en cache si pas de réseau.
   - Les autres fichiers (app.js?v=…, styles.css?v=…, polices, icônes) : cache d'abord. Leur adresse change à chaque version
     (le « ?v= »), donc une nouvelle version est toujours téléchargée ; l'ancienne copie du même fichier est alors effacée.
   - À chaque ouverture, la page envoie l'adresse de son app.js et de son styles.css (message « keep ») : on les garde
     (utile à la toute première visite, où ils sont chargés avant que ce service worker soit actif) et on efface
     les anciennes versions restées en cache.
   Les tournois ne passent jamais par ici : ils restent dans le stockage du navigateur (localStorage). */
const CACHE = 'itm-v3';
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'logo.svg', 'logo-emerald.svg', 'itm.svg?v=3', 'fonts/fonts.css', 'mentions.html', 'fonts/OFL.txt', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
  'aide/index.html', 'aide/mains.html', 'aide/glossaire.html', 'aide/structure.webp?v=2', 'aide/joueurs.webp?v=2', 'aide/horloge.webp?v=3'];

/* Garde une réponse et efface les autres versions du même fichier (même adresse, « ?v= » différent) */
function keep(req, res) {
  const url = new URL(typeof req === 'string' ? req : req.url), path = url.origin + url.pathname;
  return caches.open(CACHE).then(c => c.keys().then(keys => Promise.all(
    keys.filter(k => { const u = new URL(k.url); return u.origin + u.pathname === path && u.search !== url.search; }).map(k => c.delete(k))
  )).then(() => c.put(req, res)));
}

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => {
  const files = (e.data && Array.isArray(e.data.keep) ? e.data.keep : []).filter(u => new URL(u).origin === self.location.origin);
  e.waitUntil(Promise.all(files.map(u => caches.match(u).then(hit => hit ? keep(u, hit) : fetch(u).then(res => { if (res.ok) return keep(u, res); }).catch(() => { })))));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // Chaque page a sa copie : les mentions et la vitrine ne doivent pas remplacer celle de l'appli
    const page = /(mentions\.html|OFL\.txt|vitrine\/|aide\/mains\.html|aide\/glossaire\.html|aide\/)(index\.html)?$/.exec(new URL(req.url).pathname),
      name = page ? ({ 'OFL.txt': 'fonts/OFL.txt', 'vitrine/': 'vitrine/index.html', 'aide/': 'aide/index.html' }[page[1]] || page[1]) : 'index.html';
    // « no-cache » : sans lui, le navigateur pouvait resservir une vieille page (la fenêtre TV, ?tv=1, restait sur l'ancienne version)
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(name, copy)); } return res; })
      .catch(() => caches.match(name).then(r => r || (name.includes('/index.html') ? Response.redirect('./') : caches.match('./')))));   // l'appli servie dans un sous-dossier ne trouverait pas ses fichiers
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok) keep(req, res.clone());
    return res;
  })));
});
