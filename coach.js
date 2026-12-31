// ============================================================
// Bilan de la semaine, état de la synchro téléphone, export des données
// ============================================================
// Le bilan suit des règles fixes sur les données du compte : aucun service externe.

const joursAvant = (n) => decaleJours(toDateStr(), -n);

async function toutesLesLignes(table, colonnes = "*") {
  const lignes = [];
  for (let de = 0; ; de += 1000) {
    let q = sb.from(table).select(colonnes);
    if (q.range) q = q.range(de, de + 999);
    const { data, error } = await q;
    if (error) throw error;
    lignes.push(...(data || []));
    if (!q.range || !data || data.length < 1000) return lignes;
  }
}

// Exercices de muscu dont le 1RM estimé n'a pas progressé sur les 3 dernières séances.
async function exercicesBloques() {
  const { data } = await sb.from("seances").select("date, series(exercice_id, repetitions, poids_kg)")
    .eq("user_id", state.user.id).eq("type", "muscu").gte("date", joursAvant(60)).order("date");
  const parExo = new Map();
  for (const s of data || []) {
    const jour = {};
    for (const r of s.series || []) {
      const e1rm = Number(r.poids_kg || 0) * (1 + Number(r.repetitions || 0) / 30);
      if (e1rm > (jour[r.exercice_id] || 0)) jour[r.exercice_id] = e1rm;
    }
    for (const [id, v] of Object.entries(jour)) {
      if (!parExo.has(id)) parExo.set(id, []);
      parExo.get(id).push(v);
    }
  }
  return [...parExo]
    .filter(([, v]) => v.length >= 4 && Math.max(...v.slice(-3)) <= Math.max(...v.slice(0, -3)))
    .map(([id]) => state.exercices.find((x) => x.id === id)?.nom)
    .filter(Boolean);
}

async function renderCoach() {
  const conseils = [];
  const depuis = joursAvant(6);
  const { data: recentes } = await sb.from("seances").select("date, volume_kg").eq("user_id", state.user.id).eq("statut", "faite").gte("date", joursAvant(13));
  const semaine = (recentes || []).filter((s) => s.date >= depuis);
  const avant = (recentes || []).filter((s) => s.date < depuis);
  // Le nombre de séances est déjà au-dessus, avec les points de la semaine.

  const volume = (l) => l.reduce((t, s) => t + Number(s.volume_kg || 0), 0);
  const v = volume(semaine), va = volume(avant);
  if (v > 0 && va > 0) {
    const pct = Math.round((v / va - 1) * 100);
    conseils.push([pct >= -10 ? "ok" : "warn", `Tonnage : ${formatVolume(v)} (${pct >= 0 ? "+" : ""}${pct} % sur la semaine d'avant).`]);
  }

  const nutri = state.histoJours.nutrition.filter((n) => n.date >= joursAvant(7) && n.date < toDateStr() && Number(n.calories) >= CONSOMME_MIN_PLAUSIBLE);
  if (nutri.length < 4) conseils.push(["warn", `Calories notées ${pluriel(nutri.length, "jour")} sur 7 : note-les au moins 4 jours pour un bilan fiable.`]);
  const prot = nutri.filter((n) => Number(n.proteines_g) > 0);
  const cible = objectifProteines();
  if (cible && prot.length >= 3) {
    const moy = Math.round(prot.reduce((t, n) => t + Number(n.proteines_g), 0) / prot.length);
    conseils.push([moy >= cible * 0.9 ? "ok" : "warn", `Protéines : ${moy} g par jour en moyenne, cible ${cible} g.`]);
  }

  const m = moyennePoids(toDateStr()), mp = moyennePoids(joursAvant(7));
  if (m != null && mp != null) conseils.push([m <= mp ? "ok" : "warn", `Poids moyen : ${fmtKg(m)} kg, ${m <= mp ? "−" : "+"}${fmtKg(Math.abs(m - mp))} kg en une semaine.`]);
  else conseils.push(["warn", "Pèse-toi au moins une fois par semaine pour voir la tendance."]);

  const bloques = await exercicesBloques();
  if (bloques.length) conseils.push(["warn", `Sans progrès depuis 3 séances : ${bloques.slice(0, 3).join(", ")}. Essaie une série de plus, ou une semaine un peu plus légère.`]);

  $("#coach-list").hidden = !conseils.length;
  $("#coach-list").innerHTML = conseils.map(([classe, texte]) => `<li class="${classe}">${esc(texte)}</li>`).join("");
}

// ---------------- SYNCHRO TÉLÉPHONE ----------------
async function renderSynchro() {
  const dernier = async (table, source) => {
    const { data } = await sb.from(table).select("date").eq("user_id", state.user.id).eq("source", source).order("date", { ascending: false }).limit(1);
    return data?.[0]?.date || null;
  };
  const [pas, repas] = await Promise.all([dernier("activite_jour", "sante_shortcut"), dernier("nutrition_jour", "yazio_shortcut")]);
  const dire = (d) => d ? `le ${dateDe(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}` : "jamais";
  $("#sync-etat").textContent = `Dernière synchro du téléphone · pas : ${dire(pas)} · nutrition : ${dire(repas)}.`;
  // Alerte seulement pour un raccourci qui a déjà fonctionné, puis s'est arrêté.
  const arrete = pas && joursEntre(pas, toDateStr()) > 2;
  $("#sync-alerte").hidden = !arrete;
  if (arrete) $("#sync-alerte").textContent = `Le téléphone n'envoie plus les pas depuis ${dire(pas)} : vérifie le raccourci iOS.`;
}

document.addEventListener("sport:refresh", () => {
  renderCoach().catch(console.error);
  renderSynchro().catch(console.error);
});

// ---------------- EXPORT ----------------
const TABLES_EXPORT = ["profil", "poids", "seances", "series", "records", "exercices", "programme_jours", "nutrition_jour", "activite_jour", "repas_favoris", "mensurations"];

function telecharger(nom, contenu, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([contenu], { type }));
  a.download = nom;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$("#export-json").addEventListener("click", (e) => avecVerrou(e.currentTarget, async () => {
  try {
    const donnees = {};
    for (const t of TABLES_EXPORT) donnees[t] = await toutesLesLignes(t);
    // La clé du raccourci donne le droit d'écrire sur le compte : elle reste hors du fichier.
    donnees.profil = donnees.profil.map(({ api_key, ...p }) => p);
    donnees.modeles_locaux = getLS(LS_TEMPLATES, []);
    donnees.seances_en_attente = enAttente().map((x) => x.s);
    telecharger(`sport-${toDateStr()}.json`, JSON.stringify(donnees, null, 1), "application/json");
  } catch (err) {
    showToast("Export impossible : " + err.message);
  }
}));

$("#export-csv").addEventListener("click", (e) => avecVerrou(e.currentTarget, async () => {
  try {
    const [seances, series] = [await toutesLesLignes("seances"), await toutesLesLignes("series")];
    const nom = (id) => state.exercices.find((x) => x.id === id)?.nom || "";
    const parId = new Map(seances.map((s) => [s.id, s]));
    // Un texte commençant par = + - @ serait exécuté comme formule par le tableur.
    const cellule = (v) => `"${String(v ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const lignes = series
      .map((r) => ({ r, s: parId.get(r.seance_id) }))
      .filter((x) => x.s)
      .sort((a, b) => a.s.date.localeCompare(b.s.date) || a.r.numero_serie - b.r.numero_serie)
      .map(({ r, s }) => [s.date, nom(r.exercice_id), r.numero_serie, r.repetitions, String(r.poids_kg ?? "").replace(".", ","), r.pause_sec].map(cellule).join(";"));
    telecharger(`sport-series-${toDateStr()}.csv`, "﻿" + ["date;exercice;serie;repetitions;charge_kg;repos_s", ...lignes].join("\r\n"), "text/csv;charset=utf-8");
  } catch (err) {
    showToast("Export impossible : " + err.message);
  }
}));
