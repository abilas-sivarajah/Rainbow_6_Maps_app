// R6 Codex Service Worker – network-first für Seiten (immer aktuell online,
// Cache-Fallback offline), cache-first für unveränderliche Build-Assets und
// stale-while-revalidate für Bilder.
//
// v2: Fehlerantworten (404/500) werden nicht mehr gecacht — vorher blieb ein
// einmal fehlgeschlagenes Bild für immer kaputt. Bilder unter /img, /icons,
// /maps-img werden im Hintergrund aufgefrischt, damit ausgetauschte Dateien
// (gleicher Name, neuer Inhalt) auch bei installierter App ankommen.
const CACHE = "r6codex-v2";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

/** Nur erfolgreiche, eigene Antworten cachen. */
async function cachePut(req, res) {
  if (!res || !res.ok || res.type !== "basic") return;
  const cache = await caches.open(CACHE);
  await cache.put(req, res);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Seiten: erst Netzwerk, offline aus dem Cache.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          event.waitUntil(cachePut(req, res.clone()));
          return res;
        } catch {
          return (await caches.match(req)) || (await caches.match("/")) || Response.error();
        }
      })(),
    );
    return;
  }

  // Build-Assets haben Content-Hashes im Namen → ändern sich nie: Cache zuerst.
  if (url.pathname.startsWith("/_next/static")) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        event.waitUntil(cachePut(req, res.clone()));
        return res;
      })(),
    );
    return;
  }

  // Bilder: sofort aus dem Cache, parallel im Hintergrund aktualisieren.
  if (
    url.pathname.startsWith("/icons") ||
    url.pathname.startsWith("/img") ||
    url.pathname.startsWith("/maps-img")
  ) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req);
        const network = fetch(req)
          .then(async (res) => {
            await cachePut(req, res.clone());
            return res;
          })
          .catch(() => undefined);
        if (cached) {
          event.waitUntil(network);
          return cached;
        }
        return (await network) || Response.error();
      })(),
    );
  }
});
