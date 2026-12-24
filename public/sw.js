/* عامل الخدمة: فتح التطبيق بدون إنترنت، واستقبال الإشعارات */
const CACHE = 'shell-%VERSION%'; // السيرفر يضع رقم النسخة
const SHELL = ['/', '/styles.css', '/icons/favicon-64.png', '/img/logo.png', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/badge-96.png',
  '/js/theme.js', '/js/core.js', '/js/main.js', '/js/public.js', '/js/student.js', '/js/admin.js', '/js/pwa.js'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// الشبكة أولًا دائمًا حتى لا تظهر نسخة قديمة. بيانات الطالب (/api) لا تُخزَّن على الجهاز أبدًا.
self.addEventListener('fetch', (e) => {
  const { request: r } = e, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const key = r.mode === 'navigate' ? '/' : u.pathname;
  if (!SHELL.includes(key) || (r.mode === 'navigate' && /\.\w+$/.test(u.pathname))) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(r);
      if (res.ok) e.waitUntil(cache.put(key, res.clone()));
      return res;
    } catch (err) {
      const hit = await cache.match(key);
      if (hit) return hit;
      throw err;
    }
  })());
});

const badge = (n) => (n ? self.navigator.setAppBadge?.(n) : self.navigator.clearAppBadge?.())?.catch(() => {});
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* إشعار بلا محتوى */ }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'برنامج التأسيس العلمي', {
      body: d.body || '', tag: d.tag, dir: 'rtl', lang: 'ar', icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url: d.url, id: d.id },
    });
    await badge(d.unread);
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'push' });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { url = '/app', id } = e.notification.data || {};
  const to = new URL(url, location.origin);
  if (to.origin !== location.origin) return;
  e.waitUntil((async () => {
    if (id) await fetch('/api/notifications/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {});
    const open = await self.clients.matchAll({ type: 'window' });
    // لا نقطع اختبارًا جاريًا: نفتح نافذة جديدة بدل تغيير صفحته
    const win = open.find((c) => !new URL(c.url).pathname.startsWith('/app/attempts/'));
    if (!win) return self.clients.openWindow(to.href);
    await win.focus().catch(() => {});
    win.postMessage({ type: 'open', url: to.pathname + to.search });
  })());
});

self.addEventListener('pushsubscriptionchange', (e) => e.waitUntil((async () => {
  const sub = e.newSubscription || (e.oldSubscription && await self.registration.pushManager.subscribe(e.oldSubscription.options));
  if (sub) await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub }) });
})()));
