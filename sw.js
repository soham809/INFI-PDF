// INFIPDF Offline Service Worker
const CACHE_NAME = "infipdf-cache-v14";

const LOCAL_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./seo-page.css",
  "./app.js",
  "./logo.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./manifest.json",
  "./qrcode.min.js",
  "./jspdf.umd.min.js",
  "./pdf-encrypt-aes256.js",
  "./vendor/pdf-lib.min.js",
  "./vendor/pdf.min.js",
  "./vendor/pdf.worker.min.js",
  "./vendor/jszip.min.js",
  "./tools/pdf.js",
  "./tools/image.js",
  "./tools/convert.js",
  "./tools/edit.js",
  "./tools/security.js",
  "./workers/compute-worker.js"
];

const OPTIONAL_ASSETS = [
  "https://api.fontshare.com/v2/css?f[]=clash-display@500,600,700&f[]=satoshi@400,500,700,900&display=swap"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(LOCAL_ASSETS);
      await Promise.allSettled(
        OPTIONAL_ASSETS.map((assetUrl) =>
          cache.add(assetUrl).catch((err) => {
            console.warn("Optional asset pre-cache skipped:", assetUrl, err);
          })
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;

  const url = new URL(e.request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  const isSameOrigin = url.origin === location.origin;

  if (isSameOrigin) {
    const accept = e.request.headers.get("accept") || "";
    const isAssetExt = /\.(js|mjs|css|svg|png|jpe?g|gif|webp|ico|json|woff2?|ttf|eot|pdf|wasm)$/i.test(
      url.pathname
    );
    const isNavigation =
      !isAssetExt &&
      (e.request.mode === "navigate" ||
        e.request.destination === "document" ||
        accept.includes("text/html"));

    // Network-First for local app files with clean offline fallback
    e.respondWith(
      fetch(e.request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(e.request, clone))
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const exact = await caches.match(e.request);
          if (exact) return exact;
          const cached = await caches.match(e.request, { ignoreSearch: true });
          if (cached) return cached;
          if (isNavigation) {
            const fallback = await caches.match("./index.html", { ignoreSearch: true });
            if (fallback) return fallback;
          }
          return Response.error();
        })
    );
  } else {
    // Cache-First for optional external CDN assets (fonts)
    e.respondWith(
      caches.match(e.request).then((cached) => {
        if (cached) return cached;
        return fetch(e.request)
          .then((response) => {
            if (response && response.status === 200) {
              const clone = response.clone();
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(e.request, clone))
                .catch(() => {});
            }
            return response;
          })
          .catch(() => Response.error());
      })
    );
  }
});
