// ============================================================
// Rappels push : abonnement de ce téléphone et choix des rappels (Profil)
// ============================================================
// L'envoi se fait côté Supabase (fonction Edge « rappels », toutes les 30 min). Ici, on demande
// la permission, on abonne le téléphone avec la clé publique VAPID et on range les réglages.

const estIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const installee = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushPossible = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// Clé VAPID (base64url) → octets attendus par pushManager.subscribe.
function octetsCle(b64) {
  const brut = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(brut, (c) => c.charCodeAt(0));
}

async function abonnementActuel() {
  if (!pushPossible()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

const TEXTE_RAPPELS = $("#rappels-etat").textContent;

async function peindreRappels() {
  const carte = $("#rappels-carte");
  if (!state.user || state.user.is_demo) { carte.hidden = true; return; }
  carte.hidden = false;
  const etat = $("#rappels-etat"), bouton = $("#rappels-activer");
  if (estIOS && !installee()) {
    etat.textContent = "Sur iPhone, les rappels marchent quand l'app est sur l'écran d'accueil : bouton Partager, puis « Sur l'écran d'accueil ». Ouvre-la ensuite depuis son icône.";
    bouton.hidden = true; $("#rappels-choix").hidden = true; return;
  }
  if (!pushPossible()) {
    etat.textContent = "Ce navigateur ne sait pas recevoir de notifications.";
    bouton.hidden = true; $("#rappels-choix").hidden = true; return;
  }
  const abo = await abonnementActuel();
  etat.textContent = TEXTE_RAPPELS;
  bouton.hidden = false;
  bouton.textContent = abo ? "Couper les rappels sur ce téléphone" : "Activer les rappels";
  bouton.classList.toggle("btn-primary", !abo);
  bouton.classList.toggle("btn-ghost", !!abo);
  $("#rappels-choix").hidden = !abo;
  if (Notification.permission === "denied") etat.textContent = "Les notifications sont bloquées pour cette app : autorise-les dans les réglages du téléphone.";
  if (abo) {
    const { data } = await sb.from("rappels_reglages").select("seance, pesee, bilan, repas").eq("user_id", state.user.id).maybeSingle();
    $$("#rappels-choix [data-rappel]").forEach((c) => { c.checked = data ? data[c.dataset.rappel] !== false : true; });
  }
}

async function activerRappels() {
  if ((await Notification.requestPermission()) !== "granted") { showToast("Notifications refusées"); return peindreRappels(); }
  const { data: cle, error } = await sb.rpc("vapid_public");
  if (error || !cle) { showToast("Les rappels ne sont pas encore prêts, réessaie dans un moment"); return; }
  const reg = await navigator.serviceWorker.ready;
  const abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octetsCle(cle) });
  const j = abo.toJSON();
  const { error: e2 } = await sb.from("push_abonnements").upsert({ user_id: state.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: "endpoint" });
  if (e2) { await abo.unsubscribe(); showToast("Erreur : " + e2.message); return; }
  showToast("Rappels activés ✓");
}

async function couperRappels() {
  const abo = await abonnementActuel();
  if (!abo) return;
  await sb.from("push_abonnements").delete().eq("endpoint", abo.endpoint);
  await abo.unsubscribe();
  showToast("Rappels coupés sur ce téléphone");
}

$("#rappels-activer").addEventListener("click", (e) => avecVerrou(e.currentTarget, async () => {
  try { (await abonnementActuel()) ? await couperRappels() : await activerRappels(); }
  catch { showToast("Impossible de régler les rappels sur ce navigateur"); }
  await peindreRappels();
}));

$("#rappels-choix").addEventListener("change", async () => {
  const reglages = { user_id: state.user.id };
  $$("#rappels-choix [data-rappel]").forEach((c) => { reglages[c.dataset.rappel] = c.checked; });
  const { error } = await sb.from("rappels_reglages").upsert(reglages, { onConflict: "user_id" });
  showToast(error ? "Erreur : " + error.message : "Rappels enregistrés ✓");
});

document.addEventListener("sport:onglet", (e) => { if (e.detail === "profil") peindreRappels(); });
