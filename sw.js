/* Keeps the whole site on the phone after one visit. Pages and code: network first. Map and fonts: saved copy first. */
const V = 'fdm-2', ALL = ['./', 'index.html', 'js/data.js', 'js/app.js', 'js/map.js', 'js/three.module.min.js', 'js/three.core.min.js', 'js/Line2.js', 'js/LineGeometry.js', 'js/LineMaterial.js', 'js/LineSegments2.js', 'js/LineSegmentsGeometry.js', 'data/south.json', 'data/north.json', 'data/span.json', 'data/route.json', 'img/south.jpg', 'img/north.jpg', 'img/span.jpg', 'img/icon.png', 'fonts/overpass.woff2', 'manifest.webmanifest', 'img/photos/d1.jpg', 'img/photos/d3.jpg', 'img/photos/d4.jpg', 'img/photos/d6.jpg', 'img/photos/d7.jpg', 'img/photos/d8s.jpg', 'img/photos/d9.jpg', 'img/photos/d10.jpg', 'img/photos/d12.jpg', 'img/photos/d13.jpg', 'img/photos/d15.jpg', 'img/photos/beagle.jpg'];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(V).then(c => c.addAll(ALL))); });
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('fdm-') && x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const put = r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; }, hit = () => caches.match(e.request, { ignoreSearch: true });
  if (/\.(jpg|png|woff2|json)$/.test(u.pathname)) e.respondWith(hit().then(r => r || fetch(e.request).then(put)));
  else e.respondWith(Promise.race([fetch(e.request).then(put), new Promise((_, no) => setTimeout(no, 4000))]).catch(async () => (await hit()) || (e.request.mode === 'navigate' ? caches.match('index.html') : fetch(e.request))));
});
