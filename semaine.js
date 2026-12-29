// ============================================================
// Cartes du haut de l'accueil : bilan du dimanche, rappel de pesée, paliers de 3 kg
// ============================================================
// Tout est calculé sur les données déjà chargées (pesées, 29 derniers jours) : aucune requête de plus.

const LS_BILAN_VU = "sport_bilan_vu";       // lundi de la semaine dont le bilan a été fermé
const LS_PALIER_FETE = "sport_palier_fete"; // { [user_id]: plus bas palier déjà fêté (kg) }
const PALIER_KG = 3;
const PESEE_RAPPEL_J = 3;

// ---------------- BILAN DU DIMANCHE ----------------
// Le dimanche : la semaine en cours. Le lundi : la semaine qui vient de finir.
function semaineDuBilan() {
  const auj = new Date();
  const j = auj.getDay(); // 0 = dimanche
  if (j !== 0 && j !== 1) return null;
  const lundi = startOfWeek(auj);
  if (j === 1) lundi.setDate(lundi.getDate() - 7);
  const debut = toDateStr(lundi);
  return { debut, fin: decaleJours(debut, 6) };
}

function calculerBilan({ debut, fin }) {
  const { nutrition, activite, seances } = state.histoJours;
  const dans = (d) => d >= debut && d <= fin;
  const seancesSem = seances.filter((s) => dans(s.date));

  // Séances du programme faites, quel que soit le jour (même règle que la liste de la semaine).
  const prog = seancesProgramme();
  const faites = prog.filter((p) => seancesSem.some((s) => Number(s.programme_jour) === p.jour
    && s.type === (p.muscu.length ? "muscu" : "cardio"))).length;

  const m = moyennePoids(fin), mp = moyennePoids(decaleJours(fin, -7));

  // Déficit moyen sur les jours complets et déjà finis (aujourd'hui ne compte pas encore).
  const auj = toDateStr();
  const jours = [];
  for (let d = debut; d <= fin && d < auj; d = decaleJours(d, 1)) {
    const b = bilanJour({
      nutrition: nutrition.find((x) => x.date === d),
      activite: activite.find((x) => x.date === d),
      seances: seances.filter((x) => x.date === d),
      poidsKg: poidsADate(d),
    });
    if (b.complet && !b.partiel) jours.push(b.deficit);
  }
  const deficit = jours.length ? jours.reduce((t, v) => t + v, 0) / jours.length : null;

  const prot = nutrition.filter((n) => dans(n.date) && n.date < auj && Number(n.proteines_g) > 0);
  const protMoy = prot.length ? prot.reduce((t, n) => t + Number(n.proteines_g), 0) / prot.length : null;

  return { faites, total: prog.length, m, mp, deficit, joursNotes: jours.length, protMoy, cible: objectifProteines() };
}

// Un seul conseil : le point le plus faible de la semaine, dans cet ordre.
function conseilBilan(b) {
  if (b.joursNotes < 4) return "Note tes repas au moins 4 jours : sans ça, le déficit n'est pas fiable.";
  if (b.m != null && b.mp != null && b.m > b.mp) return "Ton poids moyen remonte : vérifie tes calories notées, surtout le week-end.";
  if (b.cible && b.protMoy != null && b.protMoy < b.cible * 0.9) return `Vise ${b.cible} g de protéines par jour : ça aide à garder le muscle pendant le régime.`;
  if (b.total && b.faites < b.total) return `Tu as fait ${pluriel(b.faites, "séance")} sur ${b.total} : prévois les suivantes dès lundi.`;
  return "Belle semaine : garde le même rythme.";
}

function renderBilanSemaine() {
  const carte = $("#bilan-semaine");
  const sem = semaineDuBilan();
  if (!sem || getLS(LS_BILAN_VU, null) === sem.debut) { carte.hidden = true; return; }
  const b = calculerBilan(sem);
  const court = (d) => dateDe(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  $("#bilan-semaine-titre").textContent = `Ta semaine du ${court(sem.debut)} au ${court(sem.fin)}`;

  const ligne = (label, valeur, ok) => `<li class="${ok == null ? "" : ok ? "ok" : "warn"}"><span>${label}</span><b>${valeur}</b></li>`;
  const ecart = b.m != null && b.mp != null ? b.m - b.mp : null;
  $("#bilan-semaine-liste").innerHTML = [
    b.total ? ligne("Séances", `${b.faites} / ${b.total}`, b.faites >= b.total) : "",
    ligne("Poids moyen", ecart == null ? (b.m != null ? `${fmtKg(b.m)} kg` : "pas de pesée")
      : `${ecart <= 0 ? "−" : "+"}${fmtKg(Math.abs(ecart))} kg`, ecart == null ? null : ecart <= 0),
    ligne("Déficit moyen", b.deficit == null ? "pas de jour complet"
      : `${Math.round(b.deficit).toLocaleString("fr-FR")} kcal/j`, b.deficit == null ? null : b.deficit > 0),
    b.cible ? ligne("Protéines", b.protMoy == null ? "non notées" : `${Math.round(b.protMoy)} / ${b.cible} g`,
      b.protMoy == null ? null : b.protMoy >= b.cible * 0.9) : "",
  ].join("");
  $("#bilan-semaine-conseil").textContent = conseilBilan(b);
  carte.hidden = false;
}

$("#bilan-semaine-vu").addEventListener("click", () => {
  const sem = semaineDuBilan();
  if (sem) setLS(LS_BILAN_VU, sem.debut);
  $("#bilan-semaine").hidden = true;
});

// ---------------- RAPPEL DE PESÉE ----------------
function renderRappelPesee() {
  const derniere = state.poidsHistorique[state.poidsHistorique.length - 1]?.date;
  const jours = derniere ? joursEntre(derniere, toDateStr()) : 0;
  const carte = $("#rappel-pesee");
  carte.hidden = !derniere || jours < PESEE_RAPPEL_J;
  if (!carte.hidden) $("#rappel-pesee-texte").textContent = `Dernière pesée il y a ${jours} jours`;
}

$("#rappel-pesee-btn").addEventListener("click", () => {
  goToTab("poids");
  window.scrollTo({ top: 0 });
  $("#poids-input")?.focus();
});

// ---------------- PALIERS DE 3 KG ----------------
// Un palier tous les 3 kg sous le poids de départ, jusqu'à l'objectif (exclu). Il est atteint
// quand la moyenne des 7 derniers jours passe dessous : une pesée légère seule ne suffit pas.
function paliers() {
  const depart = poidsDepart(), objectif = poidsObjectif();
  if (!depart || !objectif || depart <= objectif) return [];
  const liste = [];
  for (let p = depart - PALIER_KG; p > objectif + 0.5; p -= PALIER_KG) liste.push(Math.round(p * 10) / 10);
  return liste;
}

function renderPaliers() {
  const depart = poidsDepart(), objectif = poidsObjectif();
  const liste = paliers();
  // Repères sur la barre « Le trajet »
  $("#journey-paliers").innerHTML = liste.map((p) => {
    const pct = ((depart - p) / (depart - objectif)) * 100;
    return `<span class="journey-palier" style="left:${pct}%" title="Palier ${fmtKg(p)} kg"></span>`;
  }).join("");

  const carte = $("#palier-atteint");
  const moyenne = moyennePoids(toDateStr());
  const fetes = getLS(LS_PALIER_FETE, {});
  const dejaFete = fetes[state.user?.id];
  // Le plus bas palier franchi et pas encore fêté (ceux d'avant ne sont pas fêtés un par un).
  const atteint = moyenne == null ? null : liste.filter((p) => moyenne <= p).pop();
  if (atteint == null || (dejaFete != null && atteint >= dejaFete)) { carte.hidden = true; return; }
  $("#palier-atteint-texte").textContent = `Palier ${fmtKg(atteint)} kg atteint, ${fmtKg(depart - atteint)} kg perdus depuis le départ`;
  carte.dataset.palier = atteint;
  carte.hidden = false;
}

$("#palier-atteint-ok").addEventListener("click", () => {
  const carte = $("#palier-atteint");
  const fetes = getLS(LS_PALIER_FETE, {});
  fetes[state.user.id] = Number(carte.dataset.palier);
  setLS(LS_PALIER_FETE, fetes);
  carte.hidden = true;
});

document.addEventListener("sport:refresh", () => {
  renderBilanSemaine();
  renderRappelPesee();
  renderPaliers();
});
