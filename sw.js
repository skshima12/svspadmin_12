/* SV Admin - minimal service worker (makes the panel installable as an app).
   Admin data is private, so NOTHING is cached: every request goes to the network. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).catch(() => new Response(
      '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;background:#0B0E15;color:#fff;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><div><h2>No internet</h2><p>Connect to the internet and open the app again.</p></div>',
      { headers: { "Content-Type": "text/html; charset=utf-8" } })));
  }
});
