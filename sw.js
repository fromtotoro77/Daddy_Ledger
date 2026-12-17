// 오프라인 동작용 캐시. 버전을 올리면 CACHE_NAME도 같이 올린다.
const CACHE_NAME = 'daddy-ledger-v1.5.1';

const ASSETS = [
  './',
  './index.html',
  './app.css',
  './manifest.json',
  './icon-512.png',
  './icon-192.png',
  './icon-maskable-512.png',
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
  './js/xlsx.js',
  './js/xlsxwrite.js',
  './js/importxlsx.js',
  './js/icons.js',
  './js/install.js',
  './js/search.js',
  './js/recurring.js',
  './js/recurringui.js',
  './js/ui.js',
  './js/nav.js',
  './js/util.js',
  './js/version.js',
  './js/theme.js',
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

// 네트워크 우선, 실패하면 캐시.
// 캐시 우선으로 두면 파일을 고쳐도 예전 화면이 계속 떠서 개발 중에 혼란스럽다.
// 네트워크가 없을 때는 캐시가 받아 주므로 오프라인 동작은 그대로다.
// cache: 'no-cache' — GitHub Pages 는 모든 파일에 max-age=600 을 붙인다. 그대로 받으면
// 브라우저 HTTP 캐시가 10분 동안 옛 파일을 내주어 배포 직후에도 옛 판이 뜬다.
// 매번 서버에 바뀌었는지 묻고(바뀌지 않았으면 304 로 본문 없이 끝난다) 새 파일을 받는다.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return;

  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })
        .then((hit) => hit || caches.match('./index.html'))),
  );
});
