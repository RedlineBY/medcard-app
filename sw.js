// Service worker: приложение открывается без сети.
//
// Две вещи, которые важнее «кэшировать всё»:
//   1. Стратегия — сеть сначала, кэш как запас. Иначе правка кода не доезжает
//      до пользователя, пока не вычистишь кэш руками (проверено на себе).
//   2. Предзагрузка терпима к ошибкам: один отсутствующий файл не должен
//      оставлять пользователя со старым кэшем. Это уже стоило одного вечера:
//      install падал целиком, и офлайн отдавал прошлую версию интерфейса.
//
// Навигация офлайн отдаётся всегда из ./index.html: браузер запрашивает «/»,
// а кэшировали мы «./index.html», и без этого правила корень отдаёт старьё.

const CACHE = 'medcard-v67';
const SHELL = [
  './',
  './index.html',
  './styles.css?v=67',
  './app.js?v=67',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-192-maskable.png',
  './icon-512-maskable.png',
  './src/analytes.js',
  './src/blank.js',
  './src/value.js',
  './src/normalize.js',
  './src/layout.js',
  './src/metric.js',
  './src/pipeline.js',
  './src/edit.js',
  './src/meta.js',
  './src/labs.js',
  './src/photo-quality.js',
  './src/aliases.js',
  './src/search.js',
  './src/manual.js',
  './src/summary.js',
  './src/chart.js',
  './src/plausible.js',
  './src/reminder-text.js',
  './src/report-kind.js',
  './src/license.js',
  './src/config.js',
  './src/vaccines.js',
  './src/interpretation.js',
  './src/doc-kind.js',
  './src/doc-search.js',
  './src/sos.js',
  './src/assistant.js',
  './src/meds.js',
  './src/calendar.js',
  './src/summary-html.js',
  './src/reminders.js',
  './src/sparkline.js',
  './src/crypto/vault.js',
  './src/store/index.js',
  './src/store/idb.js',
  './src/store/storage.js',
  './src/ocr/index.js',
  './src/ocr/prepare.js',
  './src/ocr/ppocr.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;

        // Навигация офлайн: отдаём оболочку, а не ошибку.
        if (request.mode === 'navigate') {
          const shell = await caches.match('./index.html');
          if (shell) return shell;
        }
        return Response.error();
      }),
  );
});
