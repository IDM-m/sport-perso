// ============================================================
// Éditeur du programme de la semaine
// ============================================================
// On édite un jour à la fois. La muscu est montrée par blocs (un exercice et ses séries
// consécutives) ; un bloc non modifié est réécrit tel quel, réglages série par série compris.

const editeur = { el: null, jour: 1, p: null, modifie: false };

function blocsDepuisMuscu(muscu) {
  const blocs = [];
  for (const s of muscu) {
    const b = blocs[blocs.length - 1];
    if (b && b.exercice_id === s.exercice_id) { b.sets.push({ ...s }); b.series++; }
    else blocs.push({ exercice_id: s.exercice_id, sets: [{ ...s }], series: 1, reps: s.reps, pause: s.pause_sec });
  }
  return blocs;
}
const muscuDepuisBlocs = (blocs) => blocs.flatMap((b) => Array.from({ length: b.series }, (_, i) =>
  b.touche || !b.sets[i] ? { exercice_id: b.exercice_id, reps: b.reps, pause_sec: b.pause } : b.sets[i]));

function lireJour(jour) {
  const p = programmeDuJour(jour);
  const c = p?.cardio ? structuredClone(p.cardio) : null;
  editeur.jour = jour;
  editeur.p = {
    nom: p?.nom || "",
    orientation: p?.orientation || "",
    blocs: blocsDepuisMuscu(p?.muscu || []),
    cardio: c,
  };
  editeur.modifie = false;
}

function ouvrirEditeur() {
  editeur.el = ouvrirPanneau("editeur", "Modifier mon programme", fermerEditeur);
  editeur.el.addEventListener("click", clicEditeur);
  editeur.el.addEventListener("input", saisieEditeur);
  editeur.el.addEventListener("change", changeEditeur);
  lireJour(jourSemaine());
  peindreEditeur();
}
function fermerEditeur() {
  if (editeur.modifie && !confirm("Quitter sans enregistrer les changements de ce jour ?")) return;
  fermerPanneau(editeur.el);
  editeur.el = null;
}

const optionsExos = (liste, choisi) => liste.map((x) => `<option value="${x.id}" ${x.id === choisi ? "selected" : ""}>${esc(x.nom)}</option>`).join("");

function peindreEditeur() {
  const { p, jour } = editeur;
  const muscu = state.exercices.filter((x) => x.type === "muscu");
  const cardios = state.exercices.filter((x) => x.type !== "muscu");
  const type = p.cardio?.type || "";
  const jours = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

  editeur.el.innerHTML = `
    <header class="p-tete">
      <button type="button" class="p-fermer" data-a="fermer">✕ Fermer</button>
      <span>Mon programme</span>
    </header>
    <div class="edit-jours">${jours.map((n, i) => `<button type="button" data-a="jour" data-j="${i + 1}" class="${i + 1 === jour ? "is-active" : ""}${programmeDuJour(i + 1) ? " a-contenu" : ""}">${n}</button>`).join("")}</div>
    <div class="p-corps">
      <label class="field"><span>Nom de la séance</span><input type="text" data-c="nom" value="${esc(p.nom)}" maxlength="40" placeholder="ex : Push, Jambes, Repos"></label>
      <label class="field"><span>Orientation (facultatif)</span><input type="text" data-c="orientation" value="${esc(p.orientation)}" maxlength="30" placeholder="ex : Force"></label>

      <h3 class="card-label">Musculation</h3>
      ${p.blocs.map((b, i) => `
        <div class="edit-bloc">
          <div class="edit-bloc-tete">
            <b>${esc(nomExo(b.exercice_id))}</b>
            <button type="button" data-a="monter" data-i="${i}" aria-label="Monter" ${i ? "" : "disabled"}>↑</button>
            <button type="button" data-a="descendre" data-i="${i}" aria-label="Descendre" ${i < p.blocs.length - 1 ? "" : "disabled"}>↓</button>
            <button type="button" data-a="retirer" data-i="${i}" aria-label="Retirer">✕</button>
          </div>
          <div class="edit-bloc-champs">
            <label class="serie-field"><span>Séries</span><input type="number" data-b="series" data-i="${i}" value="${b.series}" min="1" max="12" inputmode="numeric"></label>
            <label class="serie-field"><span>Reps</span><input type="number" data-b="reps" data-i="${i}" value="${b.reps}" min="1" max="200" inputmode="numeric"></label>
            <label class="serie-field"><span>Repos (s)</span><input type="number" data-b="pause" data-i="${i}" value="${b.pause}" min="0" max="900" step="15" inputmode="numeric"></label>
          </div>
        </div>`).join("") || `<p class="empty-row">Pas de muscu ce jour-là.</p>`}
      <select id="edit-ajout" class="add-exo-select" aria-label="Ajouter un exercice"><option value="">+ Ajouter un exercice…</option>${optgroupsParGroupeMusculaire(muscu)}</select>
      <p class="card-head-sub">Repos à 0 s : superset avec l'exercice suivant. Un nouvel exercice se crée depuis l'écran Séance.</p>

      <h3 class="card-label">Cardio</h3>
      <label class="field"><span>Type</span><select id="edit-type">
        <option value="">Aucun</option>
        <option value="cardio" ${type === "cardio" ? "selected" : ""}>Un exercice, une durée</option>
        <option value="libre" ${type === "libre" ? "selected" : ""}>Texte libre</option>
      </select></label>
      ${type === "cardio" ? `
        <label class="field"><span>Exercice</span><select data-k="exercice_id">${optionsExos(cardios, p.cardio.exercice_id)}</select></label>
        <label class="field"><span>Durée (min)</span><input type="number" data-k="duree" value="${p.cardio.duree}" min="1" inputmode="numeric"></label>` : ""}
      ${type === "libre" ? `<label class="field"><span>Texte</span><input type="text" data-k="texte" value="${esc(p.cardio.texte || "")}" maxlength="80"></label>` : ""}
    </div>
    <div class="p-bas">
      <button type="button" class="btn btn-primary btn-block" data-a="enregistrer">Enregistrer ce jour</button>
      ${programmeDuJour(jour) ? `<button type="button" class="link-btn" data-a="vider">Vider ce jour</button>` : ""}
    </div>`;
}

function saisieEditeur(e) {
  const t = e.target;
  const p = editeur.p;
  const nombre = () => Math.max(0, Math.round(parseDecimal(t.value) || 0));
  if (t.dataset.c) p[t.dataset.c] = t.value;
  else if (t.dataset.b) {
    const b = p.blocs[t.dataset.i];
    const k = t.dataset.b;
    b[k] = k === "series" ? Math.min(12, Math.max(1, nombre())) : nombre();
    if (k !== "series") b.touche = true;
  } else if (t.dataset.k) p.cardio[t.dataset.k] = ["texte", "nom", "exercice_id"].includes(t.dataset.k) ? t.value : nombre();
  else return;
  editeur.modifie = true;
}

function changeEditeur(e) {
  const t = e.target;
  const p = editeur.p;
  const premierCardio = state.exercices.find((x) => x.type === "cardio")?.id;
  if (t.id === "edit-ajout" && t.value) p.blocs.push({ exercice_id: t.value, sets: [], series: 3, reps: 10, pause: 90 });
  else if (t.id === "edit-type") {
    p.cardio = {
      cardio: { type: "cardio", exercice_id: premierCardio, duree: 20 },
      libre: { type: "libre", texte: "Marche ou mobilité" },
    }[t.value] || null;
  } else return;
  editeur.modifie = true;
  peindreEditeur();
}

async function clicEditeur(e) {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const a = b.dataset.a;
  const i = Number(b.dataset.i);
  const p = editeur.p;
  if (a === "fermer") return fermerEditeur();
  if (a === "jour") {
    if (editeur.modifie && !confirm("Changer de jour sans enregistrer ?")) return;
    lireJour(Number(b.dataset.j));
  } else if (a === "monter") [p.blocs[i - 1], p.blocs[i]] = [p.blocs[i], p.blocs[i - 1]];
  else if (a === "descendre") [p.blocs[i + 1], p.blocs[i]] = [p.blocs[i], p.blocs[i + 1]];
  else if (a === "retirer") p.blocs.splice(i, 1);
  else if (a === "retirer-x") p.cardio.exos.splice(i, 1);
  else if (a === "enregistrer") return enregistrerJour(b);
  else if (a === "vider") return viderJour();
  if (a !== "jour") editeur.modifie = true;
  peindreEditeur();
}

async function enregistrerJour(bouton) {
  const { p, jour } = editeur;
  const muscu = muscuDepuisBlocs(p.blocs);
  if (muscu.some((s) => !(s.reps > 0))) return showToast("Un exercice a 0 répétition");
  if (p.cardio?.type === "cardio" && !(p.cardio.duree > 0)) return showToast("Indique la durée du cardio");
  await avecVerrou(bouton, async () => {
    const { error } = await sb.from("programme_jours").upsert({
      user_id: state.user.id, jour,
      nom: p.nom.trim() || (muscu.length ? "Séance" : "Repos"),
      orientation: p.orientation.trim() || null,
      muscu, cardio: p.cardio,
    }, { onConflict: "user_id,jour" });
    if (error) return showToast("Erreur : " + error.message);
    editeur.modifie = false;
    showToast("Programme enregistré ✓");
    await rechargerProgramme();
  });
}

async function viderJour() {
  if (!confirm("Retirer tout le programme de ce jour ?")) return;
  const { error } = await sb.from("programme_jours").delete().eq("user_id", state.user.id).eq("jour", editeur.jour);
  if (error) return showToast("Erreur : " + error.message);
  await rechargerProgramme();
}

async function rechargerProgramme() {
  await loadProgramme();
  renderTemplateSelect();
  renderProgrammeJour();
  if (editeur.el) { lireJour(editeur.jour); peindreEditeur(); }
}

$("#prog-editer").addEventListener("click", ouvrirEditeur);
