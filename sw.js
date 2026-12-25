// 花紋インサイト（企業法務インサイトの確認）アプリ：通知の受け取りと、画面の部品の保存（電波が弱いときのため）
const CACHE = 'ki-shell-v13'; // 2026-12-24 古い画面からの押しと、「自分で直す」の古い下書き、もう1台で直している記事への依頼、承認の返事の途切れ（v1.9.3）。v12：2026-12-13 修正依頼の二重押し（v1.9.2）。v11：2026-12-12 夜 インサイトの承認の二重押し（v1.9.1）。v10：同日 お知らせの欄（v1.9）。v9：新しいページの画面（v1.8）
const SHELL = ['./', './index.html', './site.js', './news.js', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png', './logo-yoko-c.png', './logo-symbol.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// 画面の部品は「まずネット、だめなら保存分」
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html')))
  );
});
// 通知：文面は送り手（クラウドの記事づくり）が暗号化して同封してくるので、受け取ったらすぐに出す
self.addEventListener('push', (e) => {
  let msg = null;
  try { if (e.data) msg = e.data.json(); } catch (_) {}
  if (!msg) msg = { title: '企業法務インサイト', body: '記事の確認をお願いします', count: 0 };
  const show = self.registration.showNotification(msg.title || '企業法務インサイト', {
    body: msg.body || '', icon: 'icon-192.png', tag: msg.tag || 'ki-review', data: { url: msg.url || './' } });
  let badge = Promise.resolve();
  try { if (msg.count && self.navigator.setAppBadge) badge = self.navigator.setAppBadge(msg.count).catch(() => {}); } catch (_) {}
  e.waitUntil(Promise.all([show, badge]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if ('focus' in c) { c.navigate && c.navigate(url); return c.focus(); } }
    return self.clients.openWindow(url);
  })());
});
