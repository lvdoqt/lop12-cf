const CACHE_NAME = 'lop12-lms-v1';

const EXCLUDED_PATH_PATTERNS = [
  /\/api(\/|$)/,
  /\/admin(\/|$)/,
  /\/giao-vien(\/|$)/,
  /\/exams(\/|$)/,
  /\/login(\/|$)/,
  /\/register(\/|$)/,
  /\/forgot-password(\/|$)/,
  /\/reset-password(\/|$)/,
  /\/auth(\/|$)/,
  /\/dashboard(\/|$)/,
  /\/profile(\/|$)/,
  /\/so-tay-loi-sai(\/|$)/,
  /\/thi-online(\/|$)/,
];

const STATIC_ASSET_PATTERN = /\/(_astro|images|img)\/|\.svg$|\.png$|\.jpe?g$|\.webp$|\.css$|\.js$|\.woff2?$/i;

const OFFLINE_HTML = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Ngoại tuyến | Lớp 12 LMS</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}
    .card{max-width:400px;background:#1e293b;border:1px solid #334155;border-radius:20px;padding:28px}
    h1{font-size:20px;margin:0 0 10px;color:#fff}
    p{font-size:14px;line-height:1.6;color:#94a3b8;margin:0 0 20px}
    button{background:#2563eb;color:#fff;border:0;border-radius:12px;padding:10px 18px;font-weight:700;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>Đang ngoại tuyến</h1>
    <p>Không thể kết nối mạng lúc này. Hãy kiểm tra Wi-Fi hoặc 4G rồi thử tải lại trang.</p>
    <button onclick="location.reload()">Thử lại</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (EXCLUDED_PATH_PATTERNS.some((re) => re.test(url.pathname))) {
    return;
  }

  // Stale-while-revalidate for static assets
  if (STATIC_ASSET_PATTERN.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
    return;
  }

  // Network-first for public HTML pages
  if (request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return (
            cached ||
            new Response(OFFLINE_HTML, {
              status: 503,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            })
          );
        })
    );
  }
});
