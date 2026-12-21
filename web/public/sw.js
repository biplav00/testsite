// Runs only when offline mode is on. The network always comes first; saved copies are for when it fails.
const CACHE = 'shop-v1';
const PAGE = '/index.html';

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  const page = await fetch(PAGE, { cache: 'no-store' });
  const html = await page.clone().text();
  await cache.put(PAGE, page);
  await cache.addAll([...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]));
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const canSave = (url) => url.pathname.startsWith('/assets/') || /^\/api\/(products|categories|cart$|auth\/me$|lab\/page-flags$)/.test(url.pathname);

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const page = e.request.mode === 'navigate' && !/^\/(api|docs)\b/.test(url.pathname) && !url.pathname.includes('.');
  if (!page && !canSave(url)) return;
  e.respondWith((async () => {
    try {
      const answer = await fetch(e.request);
      if (answer.ok) {
        const cache = await caches.open(CACHE);
        await cache.put(page ? PAGE : e.request, answer.clone());
      }
      return answer;
    } catch (error) {
      const saved = await caches.match(page ? PAGE : e.request);
      if (saved) return saved;
      throw error;
    }
  })());
});
