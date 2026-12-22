// Nett først, hurtiglager som reserve: oppdateringer slår gjennom, og appen virker uten nett
const CACHE = 'trening-v3';
const FILES = ['./', 'index.html', 'style.css', 'program.js', 'plan.js', 'calendar.js', 'history.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png',
  'img/cat-cow-end.png', 'img/cat-cow-start.png', 'img/dead-bug-end.png', 'img/dead-bug-start.png', 'img/glute-bridge-end.png', 'img/glute-bridge-start.png', 'img/hammer-curl-end.png', 'img/hammer-curl-start.png', 'img/mountain-climber-end.png', 'img/mountain-climber-start.png', 'img/plank-end.png', 'img/push-up-end.png', 'img/push-up-start.png', 'img/row-band-end.png', 'img/seier.png', 'img/row-band-start.png', 'img/squat-end.png', 'img/squat-start.png', 'img/tricep-extension-end.png', 'img/tricep-extension-start.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
    }
    return res;
  }).catch(() => caches.match(e.request)));
});
