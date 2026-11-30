/* QQlock : fonctionnement hors connexion (service worker)
   - La page (index.html) : réseau d'abord, pour recevoir tout de suite les nouvelles versions ; copie en cache si pas de réseau.
   - Les autres fichiers (app.js?v=…, styles.css?v=…, polices, icônes) : cache d'abord. Leur adresse change à chaque version
     (le « ?v= »), donc une nouvelle version est toujours téléchargée, l'ancienne reste disponible hors connexion.
   Les tournois ne passent jamais par ici : ils restent dans le stockage du navigateur (localStorage). */
const CACHE = 'qqlock-v1';
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'logo.svg', 'logo-emerald.svg', 'fonts/fonts.css', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put('index.html', copy)); return res; })
      .catch(() => caches.match('index.html').then(r => r || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  })));
});
