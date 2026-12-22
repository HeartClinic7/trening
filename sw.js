// Nett først, hurtiglager som reserve: oppdateringer slår gjennom, og appen virker uten nett
const CACHE = 'trening-v4';
const FILES = ['./', 'index.html', 'style.css', 'program.js', 'plan.js', 'calendar.js', 'history.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
    }
    return res;
  }).catch(() => caches.match(e.request)));
});
