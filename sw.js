/* Service worker: the newest version from the network first, the saved copy when offline.
   (The old cache-first worker kept serving stale pages after an update.) */
const CACHE = 'rm4-52';
const SHELL = [
  './', 'index.html', 'manifest.json', 'icon.png', 'css/app.css',
  'js/app.js', 'js/util.js', 'js/model.js', 'js/store.js', 'js/cloud.js', 'js/views.js',
  'js/icons.js', 'js/parse.js', 'js/demo.js', 'js/products.js', 'js/inbox.js', 'js/siteforms.js',
  'js/backend.js', 'js/shared.js', 'js/office.js', 'js/verify.js', 'js/casefile.js', 'js/income.js', 'js/flow.js', 'js/debts.js', 'lin.html', 'js/lin.js', 'logo.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // The client questionnaires share this address but are not part of the app.
  if (url.pathname.startsWith('/form')) return;
  // Never cache the database or sign-in.
  if (url.hostname.endsWith('supabase.co')) return;
  const isFont = url.hostname.includes('fonts.g');
  // The app's own files are always checked with the server (a cheap "not changed" answer when
  // nothing changed), so a new version never mixes with old files from the browser cache.
  const own = url.origin === location.origin && req.mode !== 'navigate';
  e.respondWith(
    (own ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req))
      .then((res) => {
        if (res.ok && (url.origin === location.origin || isFont)) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined))
      )
  );
});
