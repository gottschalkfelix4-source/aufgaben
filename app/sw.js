// Service Worker: Offline-Start und Push-Benachrichtigungen
const CACHE = 'aufgaben-v2';
const AUTH_CACHE = 'aufgaben-auth';
const SHELL = [
  '/', '/index.html', '/styles.css', '/app.js', '/icons.js', '/sounds.js', '/confetti.js', '/sync.js', '/push.js',
  '/manifest.webmanifest', '/icon.png', '/icons/icon-192.png', '/icons/apple-touch-icon.png',
  '/sounds/sounds.json', '/sounds/complete.mp3',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && k !== AUTH_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Erst Netz (damit Updates sofort ankommen), offline aus dem Cache
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    } catch {
      const hit = await caches.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      if (e.request.mode === 'navigate') return caches.match('/index.html');
      throw new Error('offline');
    }
  })());
});

// iOS entzieht die Push-Erlaubnis, wenn auf eine Nachricht keine Benachrichtigung folgt –
// deshalb wird in jedem Fall etwas angezeigt, auch wenn die Daten kaputt sind.
self.addEventListener('push', e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { try { data = { body: e.data?.text() }; } catch { data = {}; } }
  const title = data.title || 'Aufgaben';
  const opts = {
    body: data.body || 'Du hast eine Erinnerung.',
    tag: data.tag || undefined,
    renotify: !!data.tag,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    timestamp: data.at || Date.now(),
    data: { url: data.url || '/', taskId: data.taskId || null },
  };
  e.waitUntil(
    self.registration.showNotification(title, opts)
      .catch(() => self.registration.showNotification(title, { body: opts.body }))
  );
});

// Anmeldedaten für die Abo-Erneuerung im Hintergrund (vom geöffneten App-Fenster übergeben)
self.addEventListener('message', e => {
  if (e.data?.type !== 'auth') return;
  e.waitUntil(caches.open(AUTH_CACHE).then(c => e.data.token
    ? c.put('/__auth', new Response(JSON.stringify({ token: e.data.token, device: e.data.device || '' })))
    : c.delete('/__auth')));
});

// Push-Dienst hat das Abo erneuert (oder es ist abgelaufen): neues Abo anlegen und dem Server melden
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil((async () => {
    const hit = await (await caches.open(AUTH_CACHE)).match('/__auth');
    if (!hit) return;
    const { token, device } = await hit.json();
    let sub = e.newSubscription;
    if (!sub) {
      const key = e.oldSubscription?.options?.applicationServerKey
        || await fetch('/api/push/key', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json()).then(j => j.publicKey);
      sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ subscription: sub.toJSON(), oldEndpoint: e.oldSubscription?.endpoint, device }),
    });
  })().catch(() => {}));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || '/', location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === location.origin) {
        await c.focus();
        c.postMessage({ type: 'open-task', taskId: e.notification.data?.taskId });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
