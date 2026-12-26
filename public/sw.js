const CACHE_NAME = 'vocal-local-v3';
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
  '/favicon-32x32.png',
  '/assets/aistudio/image_cf8f03e6.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.url.includes('/api/')) return;
  event.respondWith(
    fetch(request).catch(() => caches.match(request).then((r) => r || caches.match('/pwa-192x192.png')))
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Vocal for Local Mart',
    body: 'New activity in your local marketplace.',
    linkTab: 'requests',
    relatedId: '',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text() || payload.body;
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/favicon-32x32.png',
      vibrate: [200, 100, 200],
      tag: payload.relatedId ? `vfl-${payload.relatedId}` : `vfl-${Date.now()}`,
      renotify: true,
      data: {
        linkTab: payload.linkTab || 'requests',
        relatedId: payload.relatedId || '',
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const params = new URLSearchParams();
  if (data.linkTab) params.set('tab', data.linkTab);
  if (data.relatedId) params.set('id', data.relatedId);
  const targetUrl = params.toString() ? `/?${params.toString()}` : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'vfl-notification-click', data });
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
