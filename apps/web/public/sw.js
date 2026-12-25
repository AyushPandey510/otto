// Dev only: a do-nothing service worker for `npm run dev`. `npm run build` replaces it in dist/
// with the real one (see VitePWA in vite.config.ts).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
