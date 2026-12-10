const CACHE = "aj-library-shell-v7";
const APP_ASSETS = [
  "/fonts/alice/alice.ttf",
  "/fonts/comfortaa/comfortaa.ttf",
  "/fonts/merriweather/merriweather.ttf",
  "/fonts/notoserif/notoserif.ttf",
  "/fonts/roboto/roboto.ttf",
  "/fonts/literata/Literata.ttf",
  "/fonts/librebaskerville/LibreBaskerville.ttf",
  "/fonts/opendyslexic/OpenDyslexic.woff2",
  "/pdf.worker.min.mjs",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

async function cacheShell() {
  const cache = await caches.open(CACHE);
  const response = await fetch("/offline", { cache: "no-store" });
  if (!response.ok) throw new Error("Offline shell unavailable");
  const html = await response.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((path) => path.startsWith("/_next/static/"));
  await cache.addAll([...new Set([...assets, ...APP_ASSETS])]);
  // Publish the shell only after its scripts and styles are available offline.
  await cache.put("/offline", response);
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(cacheShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("aj-library-shell-") && key !== CACHE)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    url.origin !== location.origin ||
    event.request.method !== "GET" ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/.well-known/")
  )
    return;

  if (event.request.mode === "navigate") {
    const network = fetch(event.request);
    // Refresh after online launches so deployments do not leave a stale offline shell.
    event.waitUntil(network.then((r) => r.ok && cacheShell()).catch(() => {}));
    event.respondWith(
      network.catch(
        async () => (await caches.match("/offline")) || Response.error(),
      ),
    );
  } else if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/pdf.worker.min.mjs" ||
    APP_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const saved = await cache.match(event.request);
        if (saved) return saved;
        const response = await fetch(event.request);
        if (response.ok) await cache.put(event.request, response.clone());
        return response;
      }),
    );
  }
});
