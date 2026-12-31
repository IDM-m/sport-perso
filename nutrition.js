// ============================================================
// Nutrition sans application tierce : code-barres et repas favoris
// ============================================================

// Ajoute des calories (et des protéines) au total du jour choisi dans la saisie manuelle.
async function ajouterAuJour(kcal, prot, libelle) {
  const date = dateSaisie("#nutrition-date");
  const n = nutritionDu(date);
  const payload = {
    user_id: state.user.id, date, source: "manuel", updated_at: new Date().toISOString(),
    calories: Math.round(Number(n?.calories || 0) + kcal),
  };
  if (prot > 0) payload.proteines_g = Math.round((Number(n?.proteines_g || 0) + prot) * 10) / 10;
  const { error } = await sb.from("nutrition_jour").upsert(payload, { onConflict: "user_id,date" });
  if (error) { showToast("Erreur : " + error.message); return false; }
  showToast(`${libelle} : +${Math.round(kcal)} kcal ${libelleJour(date)}`);
  await refreshAll();
  $("#nutrition-date").value = date;
  remplirSaisieNutrition();
  return true;
}

// ---------------- REPAS FAVORIS ----------------
let favoris = [];

async function chargerFavoris() {
  const { data } = await sb.from("repas_favoris").select("*").eq("user_id", state.user.id).order("nom");
  favoris = data || [];
  $("#fav-liste").innerHTML = favoris.length
    ? favoris.map((f) => `
      <li>
        <button type="button" class="fav-ajout" data-id="${f.id}">
          <b>${esc(f.nom)}</b><span>${Math.round(f.calories)} kcal${f.proteines_g ? ` · ${fmtKg(f.proteines_g, 0)} g prot.` : ""}</span>
        </button>
        <button type="button" class="row-del" data-del="${f.id}" aria-label="Supprimer ${esc(f.nom)}">✕</button>
      </li>`).join("")
    : `<li class="empty-row">Ajoute ci-dessous ce que tu manges souvent.</li>`;
}

async function creerFavori(nom, calories, proteines_g) {
  const { error } = await sb.from("repas_favoris").insert({ user_id: state.user.id, nom: nom.slice(0, 80), calories, proteines_g });
  if (error) { showToast("Erreur : " + error.message); return false; }
  await chargerFavoris();
  return true;
}

$("#fav-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nom = $("#fav-nom").value.trim();
  const kcal = parseDecimal($("#fav-kcal").value);
  const prot = parseDecimal($("#fav-prot").value);
  if (!nom || !(kcal >= 0 && kcal <= 10000)) return showToast("Nom et calories nécessaires");
  await avecVerrou(e.submitter, async () => {
    if (await creerFavori(nom, kcal, prot > 0 ? prot : null)) e.target.reset();
  });
});

$("#fav-liste").addEventListener("click", async (e) => {
  const del = e.target.closest("[data-del]");
  if (del) {
    if (!confirm("Supprimer ce favori ?")) return;
    const { error } = await sb.from("repas_favoris").delete().eq("id", del.dataset.del);
    if (error) return showToast("Erreur : " + error.message);
    return chargerFavoris();
  }
  const btn = e.target.closest(".fav-ajout");
  const f = btn && favoris.find((x) => String(x.id) === btn.dataset.id);
  if (f) await avecVerrou(btn, () => ajouterAuJour(Number(f.calories), Number(f.proteines_g || 0), f.nom));
});

// Le produit choisi (recherche par nom ou récent) : quantité, puis ajout au jour ou en favori.
let produit = null;

function montrerProduit(p) {
    const zone = $("#cb-resultat");
    produit = p;
    zone.hidden = false;
    zone.innerHTML = `
      <b>${esc(produit.nom)}</b>
      <span>${Math.round(produit.kcal100)} kcal et ${fmtKg(produit.prot100)} g de protéines pour 100 g</span>
      <label class="field"><span>Quantité mangée (g ou ml)</span><input type="number" id="cb-quantite" min="1" max="3000" value="${Math.round(produit.portion)}" inputmode="numeric"></label>
      <p class="cal-bar-note" id="cb-total"></p>
      <button type="button" class="btn btn-primary btn-block" data-a="ajouter">Ajouter au jour</button>
      <button type="button" class="btn btn-ghost btn-block" data-a="favori">Garder en favori</button>`;
    totalProduit();
}

// ---------------- RECHERCHE PAR NOM ET PRODUITS RÉCENTS ----------------
const LS_RECENTS = "sport_produits_recents";
let trouves = [];

const boutonsProduits = (liste, attribut) => liste.map((p, i) =>
  `<button type="button" class="fav-ajout" ${attribut}="${i}"><b>${esc(p.nom)}</b><span>${Math.round(p.kcal100)} kcal · ${fmtKg(p.prot100, 0)} g /100 g</span></button>`).join("");

// Un produit déjà ajouté repart d'un toucher avec la même quantité ; « Changer » rouvre la fiche.
const kcalRecent = (p) => (p.kcal100 * p.portion) / 100;
function renderRecents() {
  const recents = getLS(LS_RECENTS, []);
  $("#al-recents").innerHTML = recents.length ? `<p class="card-head-sub">Déjà ajoutés : un toucher remet la même quantité</p>${recents.map((p, i) => `
    <div class="recent-ligne">
      <button type="button" class="fav-ajout" data-remettre="${i}"><b>${esc(p.nom)}</b><span>${Math.round(p.portion)} g · ${Math.round(kcalRecent(p))} kcal</span></button>
      <button type="button" class="btn btn-ghost recent-changer" data-recent="${i}" aria-label="Changer la quantité : ${esc(p.nom)}">Changer</button>
    </div>`).join("")}` : "";
}
$("#al-recents").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-remettre]");
  const p = b && getLS(LS_RECENTS, [])[b.dataset.remettre];
  if (!p) return;
  await avecVerrou(b, async () => {
    if (await ajouterAuJour(kcalRecent(p), (p.prot100 * p.portion) / 100, p.nom)) retenirProduit(p);
  });
});

// « Refaire comme hier » : les calories et protéines d'hier recopiées sur le jour choisi.
$("#refaire-hier").addEventListener("click", async (e) => {
  const date = dateSaisie("#nutrition-date");
  const veille = new Date(dateDe(date)); veille.setDate(veille.getDate() - 1);
  const hier = nutritionDu(toDateStr(veille));
  if (!(Number(hier?.calories) > 0)) return showToast("Rien de noté la veille");
  if (Number(nutritionDu(date)?.calories) > 0 && !confirm(`Remplacer les calories déjà notées ${libelleJour(date)} par celles de la veille ?`)) return;
  await avecVerrou(e.currentTarget, async () => {
    const payload = { user_id: state.user.id, date, source: "manuel", updated_at: new Date().toISOString(), calories: Math.round(Number(hier.calories)) };
    if (hier.proteines_g != null) payload.proteines_g = Number(hier.proteines_g);
    const { error } = await sb.from("nutrition_jour").upsert(payload, { onConflict: "user_id,date" });
    if (error) return showToast("Erreur : " + error.message);
    showToast(`Comme la veille : ${payload.calories} kcal ${libelleJour(date)}`);
    await refreshAll();
    remplirSaisieNutrition();
  });
});

function retenirProduit(p) {
  setLS(LS_RECENTS, [p, ...getLS(LS_RECENTS, []).filter((x) => x.nom !== p.nom)].slice(0, 6));
  renderRecents();
}

async function chercherAliment() {
  const texte = $("#al-nom").value.trim();
  const zone = $("#al-liste");
  if (texte.length < 2) return showToast("Écris au moins 2 lettres");
  zone.textContent = "Recherche…";
  try {
    const r = await fetch(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(texte)}&page_size=20&langs=fr&fields=product_name,brands,nutriments`);
    if (!r.ok) { zone.textContent = "Le service de recherche ne répond pas. Réessaie dans un moment."; return; }
    const j = await r.json();
    trouves = (j.hits || []).map((h) => ({
      nom: [h.product_name, [].concat(h.brands || [])[0]?.replace(/^\w\w:/, "")].filter(Boolean).join(" · "),
      kcal100: Number(h.nutriments?.["energy-kcal_100g"]),
      prot100: Number(h.nutriments?.proteins_100g) || 0,
      portion: 100,
    })).filter((p) => p.nom && Number.isFinite(p.kcal100)).slice(0, 6);
    zone.innerHTML = trouves.length ? boutonsProduits(trouves, "data-trouve") : "Rien trouvé. Essaie un nom plus court.";
  } catch {
    zone.textContent = "Recherche impossible : vérifie ta connexion.";
  }
}
$("#al-chercher").addEventListener("click", (e) => avecVerrou(e.currentTarget, chercherAliment));
$("#al-nom").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#al-chercher").click(); } });
for (const id of ["#al-liste", "#al-recents"]) {
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("[data-trouve], [data-recent]");
    if (!b) return;
    montrerProduit(b.dataset.trouve != null ? trouves[b.dataset.trouve] : getLS(LS_RECENTS, [])[b.dataset.recent]);
    $("#cb-resultat").scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
}

// ---------------- CE QU'IL RESTE AUJOURD'HUI ----------------
function renderReste() {
  const bilan = bilanJour({ nutrition: state.nutritionJour, activite: state.activiteJour, seances: state.seancesJour, poidsKg: dernierPoids() });
  const cible = objectifProteines();
  const morceaux = [];
  if (bilan.base) {
    const kcal = Math.round(bilan.budget - (bilan.consomme || 0));
    morceaux.push(kcal >= 0 ? `encore <b>${kcal} kcal</b> pour rester dans ton objectif` : `<b>${-kcal} kcal</b> au-dessus de ton objectif`);
  }
  if (cible) {
    const g = Math.round(cible - Number(state.nutritionJour?.proteines_g || 0));
    morceaux.push(g > 0 ? `<b>${g} g</b> de protéines à manger` : "protéines atteintes ✓");
  }
  $("#reste-jour").hidden = !morceaux.length;
  $("#reste-jour").innerHTML = `Aujourd'hui : ${morceaux.join(", ")}.`;
}
document.addEventListener("sport:refresh", renderReste);

function portionChoisie() {
  const g = parseDecimal($("#cb-quantite")?.value);
  if (!produit || !(g > 0 && g <= 3000)) return null;
  return { g, kcal: produit.kcal100 * g / 100, prot: produit.prot100 * g / 100 };
}
function totalProduit() {
  const p = portionChoisie();
  $("#cb-total").textContent = p ? `Soit ${Math.round(p.kcal)} kcal et ${fmtKg(p.prot, 0)} g de protéines` : "Indique une quantité.";
}
$("#cb-resultat").addEventListener("input", totalProduit);
$("#cb-resultat").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]");
  const p = b && portionChoisie();
  if (!p) return;
  await avecVerrou(b, async () => {
    if (b.dataset.a === "ajouter") { const choisi = { ...produit, portion: Math.round(p.g) }; if (await ajouterAuJour(p.kcal, p.prot, choisi.nom)) { retenirProduit(choisi); $("#cb-resultat").hidden = true; } }
    else if (await creerFavori(`${produit.nom} (${Math.round(p.g)} g)`, Math.round(p.kcal), Math.round(p.prot))) showToast("Ajouté aux favoris ✓");
  });
});


document.addEventListener("sport:onglet", (e) => {
  if (e.detail === "nutrition") { chargerFavoris(); renderRecents(); renderReste(); }
});
