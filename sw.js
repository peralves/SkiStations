// Garde toute l'appli sur le téléphone. VERSION est l'empreinte des fichiers : `npm run version` la met à jour.
const VERSION = '5323b04575bf';
const FICHIERS = ["./","css/app.css","data/isola-2000-fond.json","data/isola-2000-relief.bin","data/isola-2000.json","fonts/instrument-sans.woff2","fonts/jost.woff2","icons/icone-192.png","icons/icone-512.png","icons/icone.svg","js/amis.js","js/analyse.js","js/app.js","js/bulletin.js","js/carte.js","js/chat.js","js/geo.js","js/gpx.js","js/icones.js","js/itineraire.js","js/journal.js","js/meteo.js","js/poche.js","js/profil.js","js/qr.js","js/relief.js","js/stats.js","js/stock.js","manifest.webmanifest","vendor/jsqr.js","vendor/maplibre-gl-worker.mjs","vendor/maplibre-gl.css","vendor/maplibre-gl.mjs","vendor/qrcode.mjs"];
const CACHE = 'skistations-' + VERSION;
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('skistations-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => await c.match(e.request, { ignoreSearch: true }) ?? (e.request.mode === 'navigate' && await c.match('./')) ?? fetch(e.request)).then(r => r || fetch(e.request)));
});
