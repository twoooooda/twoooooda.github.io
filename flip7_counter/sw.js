"use strict";

const CACHE_PREFIX = "flip7-static-";
const CACHE = CACHE_PREFIX + "v6";
const SHELL = new URL("./index.html", self.registration.scope).href;
const ASSETS = [
  SHELL, "./style.css", "./app.js", "./manifest.webmanifest",
  "./assets/barlow-condensed-800.woff2", "./assets/apple-touch-icon.png",
  "./assets/icon-192.png", "./assets/icon-512.png", "./assets/icon-maskable.png",
].map((path) => new URL(path, self.registration.scope).href);

self.addEventListener("install", (event) => {
  // A new release activates once all tabs using the previous one are closed.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const oldCaches = (await caches.keys()).filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE);
    await Promise.all(oldCaches.map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const root = self.registration.scope;
  if (request.mode === "navigate" && (url.href === root || url.href === SHELL || url.origin + url.pathname === root)) {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(SHELL)).then((cached) => cached ?? fetch(request)));
  } else if (ASSETS.includes(url.href)) {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(request)).then((cached) => cached ?? fetch(request)));
  }
});
