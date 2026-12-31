// Service worker : rend l'app installable et lui permet de s'ouvrir sans réseau.
// Réseau d'abord (une mise en ligne est visible tout de suite), cache en secours.
// Les lectures Supabase passent par le réseau d'abord ; leur dernière réponse sert hors ligne.
const CACHE = "sport-v6";
const DONNEES = "sport-data"; // effacé à la déconnexion
const API = "robrtprxqqmlzogymrps.supabase.co";
const COQUILLE = ["./", "index.html", "style.css", "config.js", "demo.js", "regles.js", "app.js", "extras.css", "outbox.js", "salle.js", "circuit.js", "programme.js", "nutrition.js", "corps.js", "composition.js", "corps3d.js", "coach.js", "semaine.js", "rappels.js", "manifest.json", "icons/icon-192.png"];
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

// Rappels push (fonction Edge « rappels ») : la notification, puis l'onglet voulu au toucher.
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data?.json() || {}; } catch {}
  e.waitUntil(self.registration.showNotification(m.title || "Sport", {
    body: m.body || "", icon: "icons/icon-192.png", badge: "icons/icon-192.png",
    tag: m.tab || "sport", data: { tab: m.tab || "dashboard" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(`./?tab=${encodeURIComponent(e.notification.data?.tab || "dashboard")}`, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((fenetres) => {
    const ouverte = fenetres.find((f) => f.url.startsWith(self.registration.scope));
    const ouvrir = () => self.clients.openWindow(url);
    return ouverte ? ouverte.navigate(url).then((f) => f?.focus()).catch(ouvrir) : ouvrir();
  }));
});
