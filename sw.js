// 電波がなくても開けるように、アプリの本体をスマホの中にとっておく。
// 開くたびに、うらで新しい本体を取りに行く。新しくなった分は、次に開いたときから使われる。
// ここがあつかうのはアプリの本体だけ。入力したお金のデータにはさわらない。

// 本体を変えたら、この名前の数字を1つ上げる（古いとっておきを消すため）
const CACHE = 'gizagiza-shell-v4';
const SHELL = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/dates.js',
  'js/holidays.js',
  'js/logic.js',
  'js/store.js',
  'js/charts.js',
  // アイコンのアドレスは index.html・manifest.webmanifest と同じ書き方にそろえる
  'icons/icon-180.png?v=2',
  'icons/icon-192.png?v=2',
  'icons/icon-512.png?v=2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // ブラウザが持っている古い写しを使わず、かならず新しいものを取りに行く
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      event.waitUntil(network);
      return cached || (await network) || new Response('オフラインです。電波のあるところで、もう一度開いてください。', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }),
  );
});
