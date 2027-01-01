// Service worker : rend l'app installable et la fait s'ouvrir tout de suite, même sans réseau.
// Fichiers de l'app : la copie du téléphone d'abord, mise à jour en arrière-plan (une mise en
// ligne se voit à l'ouverture suivante). Bibliothèques versionnées : copie du téléphone seule.
// Lectures Supabase : réseau d'abord, mais la dernière réponse sert si le réseau traîne (4 s).
const CACHE = "sport-v13";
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

const IMMUABLES = ["cdn.jsdelivr.net", "fonts.gstatic.com"]; // l'adresse change à chaque version
const ATTENTE_DONNEES = 4000;
let derniereEcriture = 0; // juste après une sauvegarde, on attend le réseau (sinon l'ancienne copie reviendrait)

function mettreEnCache(nomCache, cle, rep) {
  if (rep.ok || rep.type === "opaque") { const copie = rep.clone(); caches.open(nomCache).then((c) => c.put(cle, copie)); }
  return rep;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET") {
    if (url.host === API) derniereEcriture = Date.now();
    return;
  }

  if (url.host === API && url.pathname.startsWith("/rest/v1/")) {
    const reseau = fetch(req).then((rep) => mettreEnCache(DONNEES, req.url, rep));
    const copie = () => caches.match(req.url, { cacheName: DONNEES, ignoreVary: true });
    const apresEcriture = Date.now() - derniereEcriture < 60000;
    const lent = apresEcriture ? new Promise(() => {}) : new Promise((ok) => setTimeout(ok, ATTENTE_DONNEES)).then(copie);
    e.waitUntil(reseau.catch(() => {}));
    e.respondWith(
      Promise.race([reseau, lent.then((r) => r || reseau)])
        .catch(async () => (await copie()) || Response.error()),
    );
    return;
  }

  if (!HOTES_EN_CACHE.includes(url.host)) return;
  // Une page de l'app (avec ?demo, ?tab=…) est toujours la même coquille index.html.
  const cle = req.mode === "navigate" ? new URL("./", self.registration.scope).href : req;
  e.respondWith((async () => {
    const enCache = await caches.match(cle, { cacheName: CACHE });
    if (enCache && IMMUABLES.includes(url.host)) return enCache;
    const reseau = fetch(req).then((rep) => mettreEnCache(CACHE, cle, rep));
    if (enCache) { e.waitUntil(reseau.catch(() => {})); return enCache; }
    return reseau.catch(async () => (await caches.match(cle)) || Response.error());
  })());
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
