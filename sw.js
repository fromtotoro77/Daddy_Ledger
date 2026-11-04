// 오프라인 동작용 캐시. 버전을 올리면 CACHE_NAME도 같이 올린다.
const CACHE_NAME = 'daddy-account-book-v1.0.0';

const ASSETS = [
  './',
  './index.html',
  './app.css',
  './manifest.json',
  './icon-512.png',
  './js/main.js',
  './js/store.js',
  './js/db.js',
  './js/calc.js',
  './js/entry.js',
  './js/ledger.js',
  './js/stats.js',
  './js/assets.js',
  './js/more.js',
  './js/backup.js',
  './js/ui.js',
  './js/nav.js',
  './js/util.js',
  './js/version.js',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS).catch((err) => {
      console.error('캐시 등록 실패:', err);
    })),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)),
    )),
  ]));
});

// 캐시 우선. 네트워크가 없어도 앱이 그대로 뜬다.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true })
      .then((hit) => hit || fetch(e.request)),
  );
});
