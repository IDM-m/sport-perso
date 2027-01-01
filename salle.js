// ============================================================
// Mode salle : une série à la fois, en plein écran
// ============================================================
// Il travaille sur la même saisie que le formulaire muscu (state.muscuSeries) : on peut passer
// de l'un à l'autre à tout moment, et le brouillon survit à une fermeture de l'app.

// Panneau plein écran commun (mode salle, éditeur de programme). L'app derrière est inerte.
function ouvrirPanneau(id, etiquette, fermer) {
  const el = document.createElement("div");
  el.id = id;
  el.className = "panneau";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", etiquette);
  el.addEventListener("keydown", (e) => { if (e.key === "Escape") fermer(); });
  document.body.appendChild(el);
  document.body.classList.add("panneau-ouvert");
  $("#app").inert = true;
  return el;
}
function fermerPanneau(el) {
  el.remove();
  if (!document.querySelector(".panneau")) {
    document.body.classList.remove("panneau-ouvert");
    $("#app").inert = false;
  }
}

const salle = { el: null, i: 0, horloge: null, verrou: null };

const nomExo = (id) => state.exercices.find((x) => x.id === id)?.nom || "Exercice";
const prochaineSerie = (apres = -1) => {
  const n = state.muscuSeries.length;
  for (let k = 1; k <= n; k++) {
    const i = (apres + k + n) % n;
    if (!state.muscuSeries[i].done) return i;
  }
  return -1;
};

async function garderEcranAllume() {
  try { salle.verrou = await navigator.wakeLock?.request("screen"); } catch {}
}

async function ouvrirSalle() {
  if (!state.muscuSeries.length) {
    const p = programmeDuJour(jourSemaine());
    if (!p?.muscu.length || !(await chargerProgrammeMuscu(p))) {
      showToast("Ajoute d'abord des exercices à la séance");
      return;
    }
  }
  setSeanceType("muscu");
  salle.i = Math.max(0, prochaineSerie());
  salle.el = ouvrirPanneau("salle", "Mode salle", fermerSalle);
  salle.el.addEventListener("click", clicSalle);
  salle.el.addEventListener("input", saisieSalle);
  salle.el.addEventListener("change", changerExercice);
  salle.horloge = setInterval(peindreRepos, 250);
  garderEcranAllume();
  peindreSalle();
}

function fermerSalle() {
  if (!salle.el) return;
  clearInterval(salle.horloge);
  salle.verrou?.release().catch(() => {});
  fermerPanneau(salle.el);
  salle.el = null;
  renderSerieRows();
}

function peindreSalle() {
  const series = state.muscuSeries;
  const faites = series.filter((r) => r.done).length;
  const fini = faites === series.length;
  const tete = `
    <header class="p-tete">
      <button type="button" class="p-fermer" data-a="fermer">✕ Fermer</button>
      <span>${faites} / ${series.length} séries</span>
    </header>
    <div class="p-barre"><i style="width:${(faites / series.length) * 100}%"></i></div>`;

  if (fini) {
    salle.el.innerHTML = `${tete}
      <div class="salle-corps">
        <h2>Séance terminée 💪</h2>
        ${resumeSeance()}
      </div>
      <div class="salle-bas">
        <button type="button" class="salle-fait" data-a="enregistrer">Enregistrer la séance</button>
        <button type="button" class="btn btn-ghost btn-block" data-a="precedent">Revenir à la dernière série</button>
      </div>`;
  } else {
    const r = series[salle.i];
    const memes = series.map((s, i) => [s, i]).filter(([s]) => s.exerciceId === r.exerciceId).map(([, i]) => i);
    const perf = dernierePerfHtml(r.exerciceId);
    const suivant = series.slice(salle.i + 1).find((s) => !s.done && s.exerciceId !== r.exerciceId);
    const suggeree = chargeSuggeree(state.dernieresPerfs[r.exerciceId], memes.map((i) => series[i]));
    // Montée en charge avant la première série d'un exercice lourd.
    const pasChauffe = pasExo(r.exerciceId, Number(r.poidsKg));
    const arrondi = (x) => fmtKg(Math.max(pasChauffe, Math.round(x / pasChauffe) * pasChauffe));
    const chauffe = memes[0] === salle.i && !r.done && Number(r.poidsKg) >= 20
      ? `Échauffement : ${arrondi(r.poidsKg * 0.5)} kg × 10, puis ${arrondi(r.poidsKg * 0.75)} kg × 4` : "";
    const champ = (k, libelle, valeur, pas, mode) => `
      <div class="salle-champ">
        <span>${libelle}</span>
        <div>
          <button type="button" data-a="pas" data-k="${k}" data-d="-${pas}" aria-label="Moins : ${libelle}">−</button>
          <input type="number" data-k="${k}" value="${valeur}" inputmode="${mode}" aria-label="${libelle}">
          <button type="button" data-a="pas" data-k="${k}" data-d="${pas}" aria-label="Plus : ${libelle}">+</button>
        </div>
      </div>`;
    salle.el.innerHTML = `${tete}
      <div class="salle-corps">
        <h2>${esc(nomExo(r.exerciceId))}</h2>
        <p class="salle-rang">Série ${memes.indexOf(salle.i) + 1} sur ${memes.length}${r.done ? " · déjà faite" : ""}</p>
        <p class="salle-dernier exo-last">${perf}</p>
        ${suggeree ? `<button type="button" class="salle-monter" data-a="monter" data-kg="${suggeree}">Objectif atteint la dernière fois : passer à ${fmtKg(suggeree)} kg</button>` : ""}
        ${chauffe ? `<p class="salle-chauffe">${chauffe}</p>` : ""}
        ${champ("poidsKg", "Charge (kg)", r.poidsKg, paliersKg(Number(r.poidsKg) || 2.5, r.exerciceId), "decimal")}
        ${champ("reps", estEnSecondes(nomExo(r.exerciceId)) ? "Secondes" : "Répétitions", r.reps, estEnSecondes(nomExo(r.exerciceId)) ? 5 : 1, "numeric")}
        ${champ("pauseSec", "Repos (s)", r.pauseSec, 15, "numeric")}
        ${suivant ? `<p class="salle-suivant">Ensuite : ${esc(nomExo(suivant.exerciceId))}</p>` : ""}
        ${htmlRemplacants(r)}
        <select class="add-exo-select salle-changer" aria-label="Changer d'exercice"><option value="">Machine prise ? Changer d'exercice…</option>${optgroupsParGroupeMusculaire(state.exercices.filter((x) => x.type === "muscu" && x.id !== r.exerciceId))}</select>
      </div>
      <div class="salle-repos" id="salle-repos" hidden>
        <span>Repos</span><b id="salle-temps"></b>
        <button type="button" data-a="passer-repos">Passer</button>
      </div>
      <div class="salle-bas">
        <button type="button" class="salle-fait" data-a="fait">Série faite ✓</button>
        <div class="salle-nav">
          <button type="button" class="btn btn-ghost" data-a="precedent">← Précédente</button>
          <button type="button" class="btn btn-ghost" data-a="suivant">Sauter →</button>
        </div>
      </div>`;
    if (!(r.exerciceId in state.dernieresPerfs)) {
      chargerDernierePerf(r.exerciceId).then(() => {
        if (salle.el && state.dernieresPerfs[r.exerciceId] && state.muscuSeries[salle.i]?.exerciceId === r.exerciceId) peindreSalle();
      });
    }
    peindreRepos();
  }
}

function peindreRepos() {
  const bloc = salle.el?.querySelector("#salle-repos");
  if (!bloc) return;
  const rest = getLS(LS_REST, null);
  bloc.hidden = !rest?.fin;
  if (!rest?.fin) return;
  const restant = Math.ceil((rest.fin - Date.now()) / 1000);
  const abs = Math.abs(restant);
  bloc.querySelector("b").textContent = `${restant < 0 ? "−" : ""}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
  bloc.classList.toggle("is-over", restant <= 0);
}

function saisieSalle(e) {
  const k = e.target.dataset.k;
  if (!k) return;
  state.muscuSeries[salle.i][k] = Math.max(0, parseDecimal(e.target.value) || 0);
  persistMuscuDraft();
}

function clicSalle(e) {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const a = b.dataset.a;
  const series = state.muscuSeries;
  const r = series[salle.i];
  if (a === "fermer") return fermerSalle();
  if (a === "passer-repos") { arreterReposDemande(); return peindreRepos(); }
  if (a === "enregistrer") { fermerSalle(); $("#muscu-save").click(); return; }
  if (a === "remplacer") { remplacerExercice(salle.i, b.dataset.id); return peindreSalle(); }
  if (a === "monter") {
    series.forEach((s) => { if (!s.done && s.exerciceId === r.exerciceId) s.poidsKg = Number(b.dataset.kg); });
    persistMuscuDraft();
    return peindreSalle();
  }
  if (a === "pas") {
    const k = b.dataset.k;
    const ancienne = r[k];
    r[k] = Math.max(0, Math.round((Number(r[k]) + Number(b.dataset.d)) * 100) / 100);
    // La nouvelle charge suit sur les séries restantes du même exercice qui avaient la même.
    if (k === "poidsKg") series.forEach((s, i) => { if (i > salle.i && !s.done && s.exerciceId === r.exerciceId && s.poidsKg === ancienne) s.poidsKg = r[k]; });
    salle.el.querySelector(`input[data-k="${k}"]`).value = r[k];
    persistMuscuDraft();
    return;
  }
  if (a === "fait") {
    if (!(Number(r.reps) > 0)) return showToast("Indique au moins 1 répétition");
    r.done = true;
    r.faitA = Date.now();
    persistMuscuDraft();
    if (Number(r.pauseSec) > 0) startRest(r.pauseSec); else stopRest();
    const suite = prochaineSerie(salle.i);
    if (suite >= 0) salle.i = suite; else stopRest();
  } else if (a === "precedent") {
    // Regarder en arrière ne décoche rien ; seul l'écran de fin rouvre la dernière série.
    if (series.every((s) => s.done)) {
      salle.i = series.length - 1;
      series[salle.i].done = false;
      persistMuscuDraft();
    } else salle.i = (salle.i - 1 + series.length) % series.length;
  } else if (a === "suivant") {
    const suite = prochaineSerie(salle.i);
    if (suite >= 0) salle.i = suite;
  }
  peindreSalle();
  salle.el.querySelector(".salle-fait")?.focus();
}

// Les 3 remplaçants prévus (regles.js), repliés sous un bouton : mode salle et mode circuit.
function htmlRemplacants(serie) {
  const liste = choixRemplacement(serie, state.exercices);
  if (!liste.length) return "";
  return `<details class="remplacants">
      <summary>Pas possible ? Remplacer cet exercice</summary>
      <div>${liste.map((x) => `<button type="button" data-a="remplacer" data-id="${esc(x.id)}">${x.id === serie.origine ? "Revenir à " : ""}${esc(x.nom)}</button>`).join("")}</div>
      <p>Pour aujourd'hui seulement : ton programme ne change pas.</p>
    </details>`;
}

// Remplace l'exercice de la série i et des séries pas encore faites du même exercice, pour cette
// séance seulement (le programme ne change pas), avec la dernière charge connue du nouveau.
function remplacerExercice(i, id) {
  const ancien = state.muscuSeries[i]?.exerciceId;
  if (!id || !ancien || id === ancien) return;
  const connu = getLS(LS_LAST_SERIE, {})[id];
  state.muscuSeries.forEach((s, k) => {
    if (k !== i && (s.done || s.exerciceId !== ancien)) return;
    const origine = s.origine || ancien;
    Object.assign(s, { exerciceId: id, origine: id === origine ? undefined : origine, poidsKg: connu?.poidsKg || 0, reps: connu?.reps || s.reps, cible: 0, done: false });
  });
  persistMuscuDraft();
  showToast(`${nomExo(id)} à la place de ${nomExo(ancien)}`);
}

function changerExercice(e) {
  const id = e.target.classList.contains("salle-changer") && e.target.value;
  if (!id) return;
  remplacerExercice(salle.i, id);
  peindreSalle();
}

function resumeSeance() {
  const series = state.muscuSeries;
  const heures = series.map((s) => s.faitA).filter(Boolean);
  const minutes = heures.length ? Math.round((Math.max(...heures) - Math.min(...heures)) / 60000) : 0;
  const hausses = [...new Set(series.map((s) => s.exerciceId))].filter((id) => {
    const avant = state.dernieresPerfs[id]?.sets;
    return avant?.length && Math.max(...series.filter((s) => s.exerciceId === id).map((s) => Number(s.poidsKg))) > Math.max(...avant.map((s) => s.poids));
  });
  const cases = [["Séries", series.length], ["Soulevé", formatVolume(volumeMuscu())], ["Dépense", `${Math.round(caloriesSeries(series))} kcal`]];
  if (minutes) cases.push(["Durée", `${minutes} min`]);
  return `<div class="compo-chiffres salle-resume">${cases.map(([n, v]) => `<div><small>${n}</small><b>${v}</b></div>`).join("")}</div>` +
    (hausses.length ? `<p class="salle-hausse">Plus lourd que la dernière fois : ${hausses.map((id) => esc(nomExo(id))).join(", ")}.</p>` : "");
}

// Bip de fin de repos. Le son doit être débloqué par un toucher avant de pouvoir jouer.
let audio = null;
document.addEventListener("pointerdown", () => {
  if (!window.AudioContext) return;
  audio ||= new AudioContext();
  if (audio.state === "suspended") audio.resume();
}, { passive: true });
window.sonnerRepos = () => jouerNotes([[0, 880], [0.22, 880], [0.44, 1320]]);
function jouerNotes(notes) {
  if (audio?.state !== "running") return;
  for (const [quand, frequence] of notes) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + quand;
    o.frequency.value = frequence;
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.2);
  }
}

$("#salle-ouvrir").addEventListener("click", ouvrirSalle);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && salle.el) garderEcranAllume();
});
