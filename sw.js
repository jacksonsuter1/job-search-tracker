const prefix = 'job-search-tracker-';
const cacheName = prefix + '7';
const assets = [
  './', './index.html', './style.css?v=7', './app.js?v=7', './cloud.js?v=6',
  './manifest.webmanifest?v=7', './favicon.png', './apple-touch-icon.png',
  './icon-192.png?v=7', './icon-512.png?v=7'
];
const assetUrls = new Set(assets.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !assetUrls.has(event.request.url)) return;
  event.respondWith(fetch(event.request).catch(async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(event.request) ?? Response.error();
  }));
});
