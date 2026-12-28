// ============================================================
// Envoi des séances : file d'attente locale, rejouable sans doublon
// ============================================================
// Chaque séance reçoit son identifiant ici, avant l'envoi. Elle reste dans la file tant que la
// base ne l'a pas confirmée : sans réseau elle part plus tard, et un second envoi est ignoré
// par la base (même identifiant). Séance, séries et records passent en une seule transaction.

const LS_OUTBOX = "sport_outbox"; // [{ user, s, erreur }]

// Un bouton d'enregistrement ne répond qu'une fois tant que l'envoi est en cours.
async function avecVerrou(bouton, action) {
  if (bouton.disabled) return;
  bouton.disabled = true;
  try { await action(); }
  finally { bouton.disabled = false; }
}

function nouvelUuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const o = crypto.getRandomValues(new Uint8Array(16));
  o[6] = (o[6] & 0x0f) | 0x40; o[8] = (o[8] & 0x3f) | 0x80;
  const h = [...o].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const enAttente = () => getLS(LS_OUTBOX, []).filter((x) => x.user === state.user?.id);

let envoiEnCours = null;
function viderFile() {
  envoiEnCours ||= (async () => {
    for (const item of enAttente()) {
      let error;
      try { ({ error } = await sb.rpc("enregistrer_seance", { p: item.s })); }
      catch (e) { error = e; }
      // La file est relue à chaque fois : une séance a pu y être ajoutée pendant l'envoi.
      const file = getLS(LS_OUTBOX, []);
      const i = file.findIndex((x) => x.s.id === item.s.id);
      if (i === -1) continue;
      if (error) file[i].erreur = String(error.message || error);
      else file.splice(i, 1);
      setLS(LS_OUTBOX, file);
    }
  })().finally(() => { envoiEnCours = null; renderFile(); });
  return envoiEnCours;
}

async function enregistrerSeance(donnees, message) {
  const s = { id: nouvelUuid(), date: dateSaisie("#seance-date"), ...donnees };
  try {
    localStorage.setItem(LS_OUTBOX, JSON.stringify([...getLS(LS_OUTBOX, []), { user: state.user.id, s }]));
  } catch {
    // Stockage impossible (navigation privée pleine) : envoi direct, sans filet.
    const { error } = await sb.rpc("enregistrer_seance", { p: s });
    if (error) { showToast("Erreur : " + error.message); throw error; }
    showToast(message);
    return;
  }
  await viderFile();
  if (enAttente().some((x) => x.s.id === s.id)) await viderFile(); // ajoutée pendant un envoi déjà lancé
  const reste = enAttente().find((x) => x.s.id === s.id);
  showToast(reste ? "Gardée sur le téléphone, envoi plus tard" : message);
  $("#seance-date").value = toDateStr();
}

// Les séances pas encore envoyées comptent quand même dans la journée et la semaine.
function fusionnerEnAttente() {
  const today = toDateStr();
  const lundi = toDateStr(startOfWeek(new Date()));
  for (const { s } of enAttente()) {
    const ligne = { ...s, statut: "faite", en_attente: true };
    if (s.date === today && !state.seancesJour.some((x) => x.id === s.id)) state.seancesJour.push(ligne);
    if (s.date >= lundi && !state.seancesSemaine.some((x) => x.id === s.id)) state.seancesSemaine.push(ligne);
  }
}

function renderFile() {
  const file = enAttente();
  $("#outbox-banner").hidden = !file.length;
  $("#outbox-jeter").hidden = true;
  if (!file.length) return;
  const erreur = file.find((x) => x.erreur)?.erreur || "";
  const reseau = !navigator.onLine || /fetch|network|load failed/i.test(erreur);
  $("#outbox-jeter").hidden = reseau || !erreur; // refusée par la base : réessayer ne suffira pas
  $("#outbox-texte").textContent = `${pluriel(file.length, "séance")} en attente d'envoi` +
    (reseau ? " (pas de réseau)." : ` : ${erreur}`);
}

async function renvoyer() {
  if (!state.user || !enAttente().length) return;
  const avant = enAttente().length;
  await viderFile();
  if (enAttente().length < avant) {
    showToast("Séances en attente envoyées ✓");
    state.dernieresPerfs = {};
    await refreshAll();
  }
}
$("#outbox-retry").addEventListener("click", renvoyer);
$("#outbox-jeter").addEventListener("click", async () => {
  if (!confirm("Supprimer définitivement les séances refusées ? Elles ne seront jamais enregistrées.")) return;
  setLS(LS_OUTBOX, getLS(LS_OUTBOX, []).filter((x) => x.user !== state.user.id || !x.erreur));
  renderFile();
  await refreshAll();
});
window.addEventListener("online", renvoyer);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") renvoyer(); });
let premierEnvoi = true;
document.addEventListener("sport:refresh", () => {
  renderFile();
  if (premierEnvoi) { premierEnvoi = false; renvoyer(); }
});
