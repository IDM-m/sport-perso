// ============================================================
// Mode circuit : séances maison, effort puis repos enchaînés sans toucher l'écran
// ============================================================
// Même saisie que le formulaire muscu (state.muscuSeries). Exercice en reps : le chrono d'effort
// monte et on touche « Fait ». Exercice en secondes : compte à rebours, la série se valide seule.
// À la fin du repos, l'exercice suivant démarre seul. Les temps sont des heures de fin gardées en
// localStorage : iOS suspend l'app, au retour tout ce qui était dû est rattrapé.

const LS_CIRCUIT = "sport_circuit"; // { i, phase: "effort"|"repos", debut, fin, pauseA }
const circuit = { el: null, horloge: null, cle: "" };

const programmeCharge = () => state.programme.find((p) => p.jour === state.muscuProgramme);

function estSeanceMaison() {
  const s = state.muscuSeries;
  if (!s.length) return false;
  return /^maison/i.test(programmeCharge()?.nom || "") || s.every((r) => !(Number(r.poidsKg) > 0));
}

function majBoutonCircuit() {
  const b = $("#circuit-ouvrir");
  if (b) b.hidden = !estSeanceMaison();
}

const enSecondesI = (i) => estEnSecondes(nomExo(state.muscuSeries[i]?.exerciceId));
const fmtTemps = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// Effort de la série i, démarré à l'heure t (heure de fin d'un repos rattrapé, ou maintenant).
function etatEffort(i, t) {
  const r = state.muscuSeries[i];
  return { i, phase: "effort", debut: t, fin: enSecondesI(i) ? t + (Number(r.reps) || 0) * 1000 : null };
}

// Valide la série en cours à l'heure t et renvoie l'état suivant (repos, effort, ou null à la fin).
function apresEffort(st, t) {
  const r = state.muscuSeries[st.i];
  r.done = true;
  r.faitA = t;
  persistMuscuDraft();
  const suite = prochaineSerie(st.i);
  if (suite < 0) return null;
  const pause = Number(r.pauseSec) || 0;
  return pause > 0 ? { i: suite, phase: "repos", fin: t + pause * 1000 } : etatEffort(suite, t);
}

// Rattrape les fins de phase dues (compte à rebours d'effort, repos). Un effort en reps attend « Fait ».
function avancer(st, maintenant = Date.now()) {
  let signal = false;
  while (st && !st.pauseA && st.fin && st.fin <= maintenant) {
    if (maintenant - st.fin < 3000) signal = true; // pas de bip en retard après l'arrière-plan
    st = st.phase === "effort" ? apresEffort(st, st.fin) : etatEffort(st.i, st.fin);
  }
  return { st, signal };
}

const lireCircuit = () => getLS(LS_CIRCUIT, null);
// Un circuit laissé de côté plus de 10 min (ou un autre jour) ne reprend pas à ses anciennes heures.
const circuitRecent = (st) => Date.now() - Math.max(st.fin || 0, st.debut || 0, st.pauseA || 0) < 10 * 60 * 1000;
function ecrireCircuit(st) {
  if (st) setLS(LS_CIRCUIT, st);
  else try { localStorage.removeItem(LS_CIRCUIT); } catch {}
}

async function ouvrirCircuit() {
  if (!estSeanceMaison()) return;
  setSeanceType("muscu");
  stopRest();
  let st = lireCircuit();
  if (!st || !circuitRecent(st) || !state.muscuSeries[st.i] || state.muscuSeries[st.i].done) {
    const i = prochaineSerie(-1);
    st = i >= 0 ? etatEffort(i, Date.now()) : null;
  }
  ecrireCircuit(st);
  circuit.el = ouvrirPanneau("circuit", "Mode circuit", fermerCircuit);
  circuit.el.addEventListener("click", clicCircuit);
  circuit.cle = "";
  circuit.horloge = setInterval(tic, 250);
  garderEcranAllume();
  tic();
}

function fermerCircuit() {
  if (!circuit.el) return;
  clearInterval(circuit.horloge);
  salle.verrou?.release().catch(() => {});
  fermerPanneau(circuit.el);
  circuit.el = null;
  renderSerieRows();
}

function tic() {
  if (!circuit.el) return;
  const avant = lireCircuit();
  const { st, signal } = avancer(avant);
  if (st !== avant) ecrireCircuit(st);
  if (signal) { navigator.vibrate?.([200, 80, 200]); window.sonnerRepos?.(); }
  peindreCircuit(st);
}

function peindreCircuit(st) {
  const series = state.muscuSeries;
  const faites = series.filter((r) => r.done).length;
  const cle = st ? `${st.i}-${st.phase}-${st.pauseA ? 1 : 0}-${faites}` : `fin-${faites}`;
  if (cle !== circuit.cle) {
    circuit.cle = cle;
    circuit.el.innerHTML = htmlCircuit(st, faites);
    circuit.el.querySelector(".salle-fait")?.focus();
  }
  const zone = circuit.el.querySelector("#circuit-temps");
  if (!st || !zone) return;
  const maintenant = st.pauseA || Date.now();
  const s = st.fin ? Math.max(0, Math.ceil((st.fin - maintenant) / 1000)) : Math.floor((maintenant - st.debut) / 1000);
  zone.textContent = fmtTemps(s);
}

function htmlCircuit(st, faites) {
  const series = state.muscuSeries;
  const tete = `
    <header class="p-tete">
      <button type="button" class="p-fermer" data-a="fermer">✕ Fermer</button>
      <span>${faites} / ${series.length} séries</span>
    </header>
    <div class="p-barre"><i style="width:${(faites / series.length) * 100}%"></i></div>`;
  if (!st) {
    return `${tete}
      <div class="salle-corps">
        <h2>Circuit terminé 💪</h2>
        ${resumeSeance()}
      </div>
      <div class="salle-bas">
        <button type="button" class="salle-fait" data-a="enregistrer">Enregistrer la séance</button>
      </div>`;
  }
  const r = series[st.i];
  const nom = nomExo(r.exerciceId);
  const memes = series.map((s, k) => [s, k]).filter(([s]) => s.exerciceId === r.exerciceId).map(([, k]) => k);
  const rang = `Série ${memes.indexOf(st.i) + 1} sur ${memes.length} · ${fmtObjectif(nom, r.reps)}${enSecondesI(st.i) ? "" : " reps"}`;
  const pause = st.pauseA ? "Reprendre" : "Pause";
  const nav = `
    <div class="salle-nav">
      <button type="button" class="btn btn-ghost" data-a="precedent">← Précédent</button>
      <button type="button" class="btn btn-ghost" data-a="pause">${pause}</button>
    </div>`;
  if (st.phase === "repos") {
    return `${tete}
      <div class="salle-corps circuit-repos">
        <p class="circuit-phase">Repos</p>
        <b class="circuit-temps" id="circuit-temps" role="timer" aria-live="off"></b>
        <p class="salle-suivant">Ensuite : ${esc(nom)}</p>
        <p class="salle-rang">${rang}</p>
        ${htmlChoixExo(r, st.i)}
      </div>
      <div class="salle-bas">
        <button type="button" class="salle-fait" data-a="passer">Passer le repos</button>
        ${nav}
      </div>`;
  }
  const suivante = prochaineSerie(st.i);
  return `${tete}
    <div class="salle-corps circuit-effort">
      <p class="circuit-phase is-effort">${enSecondesI(st.i) ? "Tiens" : "Effort"}</p>
      <h2>${esc(nom)}</h2>
      <p class="salle-rang">${rang}</p>
      ${htmlChoixExo(r, st.i)}
      <b class="circuit-temps" id="circuit-temps" role="timer" aria-live="off"></b>
      ${suivante >= 0 && suivante !== st.i ? `<p class="salle-suivant">Ensuite : ${esc(nomExo(series[suivante].exerciceId))}</p>` : ""}
    </div>
    <div class="salle-bas">
      <button type="button" class="salle-fait" data-a="fait">${enSecondesI(st.i) ? "Terminer maintenant" : "Fait ✓"}</button>
      ${nav}
    </div>`;
}

function clicCircuit(e) {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const a = b.dataset.a;
  if (a === "fermer") return fermerCircuit();
  if (a === "enregistrer") { ecrireCircuit(null); fermerCircuit(); $("#muscu-save").click(); return; }
  let st = lireCircuit();
  if (!st) return;
  const maintenant = Date.now();
  if (a === "pause") {
    if (st.pauseA) {
      const decale = maintenant - st.pauseA;
      if (st.debut) st.debut += decale;
      if (st.fin) st.fin += decale;
      delete st.pauseA;
    } else st.pauseA = maintenant;
  } else if (a === "fait") {
    st = apresEffort(st, maintenant);
  } else if (a === "remplacer") {
    if (b.getAttribute("aria-pressed") === "true") return; // déjà choisi : ne pas relancer le chrono
    remplacerExercice(st.i, b.dataset.id);
    if (st.phase === "effort") st = etatEffort(st.i, maintenant); // le chrono repart sur le nouvel exercice
    circuit.cle = ""; // même série, même phase : forcer le nouveau dessin
  } else if (a === "passer") {
    st = etatEffort(st.i, maintenant);
  } else if (a === "precedent") {
    const avant = (st.i - 1 + state.muscuSeries.length) % state.muscuSeries.length;
    state.muscuSeries[avant].done = false;
    persistMuscuDraft();
    st = etatEffort(avant, maintenant);
  }
  ecrireCircuit(st);
  tic();
}

$("#circuit-ouvrir").addEventListener("click", ouvrirCircuit);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && circuit.el) { garderEcranAllume(); tic(); }
});
