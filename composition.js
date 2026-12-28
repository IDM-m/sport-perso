// ============================================================
// Graisse ou muscle ? Estimation sans appareil
// ============================================================
// Avec la taille, le tour de taille et le poids : indice RFM (Woolcott et Bergman, 2018) pour la
// part de graisse ; le reste du poids est la masse maigre (muscle, os, eau). Sans tour de taille,
// formule de Deurenberg d'après l'IMC, qui ne sait pas distinguer un musclé d'un gras.
// Ce sont des estimations (à quelques points près) : la tendance compte plus que le chiffre.

const borne = (x, min, max) => Math.max(min, Math.min(max, x));

function composition(tourTaille, poids) {
  const H = Number(state.profil?.taille_cm) || 175;
  const femme = state.profil?.sexe === "femme";
  const kg = poids || 22 * (H / 100) ** 2;
  const imc = kg / (H / 100) ** 2;
  const gras = borne(tourTaille
    ? (femme ? 76 : 64) - 20 * (H / tourTaille)
    : 1.2 * imc + 0.23 * (Number(state.profil?.age) || 30) - (femme ? 5.4 : 16.2), 5, 55);
  const masseGrasse = kg * gras / 100;
  const maigre = kg - masseGrasse;
  return {
    gras, masseGrasse, maigre, precise: !!(tourTaille && poids),
    // Réglages du personnage, de -1 à 1 : graisse, et masse maigre rapportée à la taille.
    w: borne((gras - (femme ? 28 : 19)) / 13, -1, 1),
    m: tourTaille && poids ? borne((maigre / (H / 100) ** 2 - (femme ? 15.5 : 18.8)) / 3.5, -1, 1) : 0,
  };
}

// Poids autour d'une date : la moyenne des 7 jours, sinon la pesée la plus proche.
function poidsAu(date) {
  const h = state.poidsHistorique;
  if (!h.length) return null;
  const proche = [...h].sort((a, b) => Math.abs(joursEntre(a.date, date)) - Math.abs(joursEntre(b.date, date)))[0];
  return moyennePoids(date) ?? Number(proche.valeur_kg);
}

// Sur combien d'exercices la force (1RM estimé) a monté depuis 3 mois.
let forceEnCache = null;
async function progresForce() {
  const { data } = await sb.from("seances").select("date, series(exercice_id, repetitions, poids_kg)")
    .eq("user_id", state.user.id).eq("type", "muscu").gte("date", decaleJours(toDateStr(), -90)).order("date");
  const parExo = new Map();
  for (const s of data || []) {
    const jour = {};
    for (const r of s.series || []) {
      const e1rm = Number(r.poids_kg || 0) * (1 + Number(r.repetitions || 0) / 30);
      if (e1rm > (jour[r.exercice_id] || 0)) jour[r.exercice_id] = e1rm;
    }
    for (const [id, v] of Object.entries(jour)) (parExo.get(id) || parExo.set(id, []).get(id)).push(v);
  }
  const suivis = [...parExo.values()].filter((v) => v.length >= 2);
  return { total: suivis.length, hausse: suivis.filter((v) => v[v.length - 1] > v[0] * 1.01).length };
}

async function renderComposition() {
  const carte = $("#compo-carte");
  const actuel = mesuresAffichees();
  const date = $("#mens-date").value || toDateStr();
  const c = composition(actuel.valeurs.taille_cm, poidsAu(date));
  carte.hidden = !state.poidsHistorique.length;
  $("#compo-chiffres").innerHTML = [["Graisse", `${Math.round(c.gras)} %`], ["Graisse", `${fmtKg(c.masseGrasse, 0)} kg`], ["Muscle, os, eau", `${fmtKg(c.maigre, 0)} kg`]]
    .map(([nom, v], i) => `<div><small>${i === 0 ? "Part de graisse" : nom}</small><b>${c.precise ? "" : "~"}${v}</b></div>`).join("");

  const lignes = [];
  if (!c.precise) lignes.push("Note ton tour de taille (une ficelle suffit) : sans lui, impossible de séparer le muscle de la graisse.");
  const premiere = mensurations.find((x) => x.taille_cm != null && x.date < date);
  if (premiere && c.precise) {
    const avant = composition(Number(premiere.taille_cm), poidsAu(premiere.date));
    const signe = (x) => `${x >= 0 ? "+" : "−"}${fmtKg(Math.abs(x))} kg`;
    lignes.push(`Depuis le ${formatDate(premiere.date)} : graisse ${signe(c.masseGrasse - avant.masseGrasse)}, muscle et eau ${signe(c.maigre - avant.maigre)}.`);
  }
  forceEnCache ||= progresForce();
  const force = await forceEnCache;
  if (force.total) lignes.push(`Force : ${force.hausse} exercice${force.hausse > 1 ? "s" : ""} sur ${force.total} en hausse depuis 3 mois.${force.hausse * 2 >= force.total ? " C'est bon signe pour le muscle." : ""}`);
  $("#compo-texte").innerHTML = lignes.map((t) => `<li>${esc(t)}</li>`).join("");
}

document.addEventListener("sport:mesures", () => renderComposition().catch(console.error));
document.addEventListener("sport:refresh", () => { forceEnCache = null; });
for (const [k] of MESURES) $(`#mens-${k}`).addEventListener("input", () => renderComposition().catch(console.error));
