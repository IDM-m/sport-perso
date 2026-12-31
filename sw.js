// Service worker : rend l'app installable et lui permet de s'ouvrir sans réseau.
// Réseau d'abord (une mise en ligne est visible tout de suite), cache en secours.
// Les lectures Supabase passent par le réseau d'abord ; leur dernière réponse sert hors ligne.
const CACHE = "sport-v6";
const DONNEES = "sport-data"; // effacé à la déconnexion
const API = "robrtprxqqmlzogymrps.supabase.co";
const COQUILLE = ["./", "index.html", "style.css", "config.js", "demo.js", "regles.js", "app.js", "extras.css", "outbox.js", "salle.js", "circuit.js", "programme.js", "nutrition.js", "corps.js", "composition.js", "corps3d.js", "coach.js", "semaine.js", "manifest.json", "icons/icon-192.png"];
const HOTES_EN_CACHE = [self.location.host, "cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(COQUILLE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((k) => k !== CACHE && k !== DONNEES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method === "GET" && url.host === API && url.pathname.startsWith("/rest/v1/")) {
    e.respondWith(
      fetch(req)
        .then((rep) => {
          if (rep.ok) { const copie = rep.clone(); caches.open(DONNEES).then((c) => c.put(req.url, copie)); }
          return rep;
        })
        .catch(async () => (await caches.match(req.url, { cacheName: DONNEES, ignoreVary: true })) || Response.error()),
    );
    return;
  }
  if (req.method !== "GET" || !HOTES_EN_CACHE.includes(new URL(req.url).host)) return;
  e.respondWith(
    fetch(req)
      .then((rep) => {
        if (rep.ok || rep.type === "opaque") {
          const copie = rep.clone();
          caches.open(CACHE).then((c) => c.put(req, copie));
        }
        return rep;
      })
      .catch(() => caches.match(req, { ignoreSearch: req.mode === "navigate" })),
  );
});
