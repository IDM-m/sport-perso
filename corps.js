// ============================================================
// Suivi du corps : mensurations (en base) et photos (sur l'appareil)
// ============================================================

const MESURES = [["taille_cm", "taille", 30, 250], ["hanches_cm", "hanches", 30, 250], ["poitrine_cm", "poitrine", 30, 250], ["bras_cm", "bras", 10, 100], ["cuisse_cm", "cuisse", 20, 150]];
let mensurations = [];
let chartCorps = null;

async function chargerCorps() {
  const date = $("#mens-date");
  date.max = toDateStr();
  if (!date.value) date.value = toDateStr();
  const { data, error } = await sb.from("mensurations").select("*").eq("user_id", state.user.id).order("date");
  if (error) return showToast("Mensurations indisponibles : " + error.message);
  mensurations = data || [];
  remplirMesures();
  renderMensurations();
  renderPhotos();
}

function remplirMesures() {
  const m = mensurations.find((x) => x.date === $("#mens-date").value);
  for (const [k] of MESURES) $(`#mens-${k}`).value = m?.[k] != null ? fmtKg(m[k]) : "";
  document.dispatchEvent(new Event("sport:mesures"));
}
$("#mens-date").addEventListener("change", remplirMesures);

$("#mens-save").addEventListener("click", async (e) => {
  const ligne = { user_id: state.user.id, date: dateSaisie("#mens-date") };
  for (const [k, nom, min, max] of MESURES) {
    const brut = $(`#mens-${k}`).value.trim();
    if (!brut) continue;
    const v = parseDecimal(brut);
    if (!(v >= min && v <= max)) return showToast(`Tour de ${nom} : entre ${min} et ${max} cm`);
    ligne[k] = v;
  }
  if (Object.keys(ligne).length === 2) return showToast("Renseigne au moins une mesure");
  await avecVerrou(e.currentTarget, async () => {
    const { error } = await sb.from("mensurations").upsert(ligne, { onConflict: "user_id,date" });
    if (error) return showToast("Erreur : " + error.message);
    showToast("Mesures enregistrées ✓");
    await chargerCorps();
  });
});

function renderMensurations() {
  $("#mens-liste").innerHTML = mensurations.length
    ? [...mensurations].reverse().slice(0, 15).map((m) => `
      <li>${pastilleDate(m.date)}<span class="mens-ligne">${MESURES.filter(([k]) => m[k] != null).map(([k, nom]) => `${nom} <b>${fmtKg(m[k])}</b>`).join(" · ")}</span>
      <span class="row-end"><button type="button" class="row-del" data-date="${m.date}" aria-label="Supprimer les mesures du ${formatDate(m.date)}">✕</button></span></li>`).join("")
    : `<li class="empty-row">Aucune mesure enregistrée.</li>`;

  const dates = [...new Set([...mensurations.filter((m) => m.taille_cm != null).map((m) => m.date), ...state.poidsHistorique.map((p) => p.date)])].sort().slice(-60);
  const serie = (liste, k) => dates.map((d) => { const x = liste.find((y) => y.date === d); return x?.[k] != null ? Number(x[k]) : null; });
  chartCorps?.destroy();
  const axe = { ticks: { color: "#8A948F", maxTicksLimit: 6 }, grid: { color: "#263230" } };
  chartCorps = new Chart($("#chart-corps"), {
    type: "line",
    data: {
      labels: dates.map(formatDate),
      datasets: [
        { label: "Tour de taille (cm)", data: serie(mensurations, "taille_cm"), borderColor: "#FFC24B", spanGaps: true, tension: 0.3, yAxisID: "y" },
        { label: "Poids (kg)", data: serie(state.poidsHistorique, "valeur_kg"), borderColor: "#6EE7B7", spanGaps: true, pointRadius: 1, tension: 0.3, yAxisID: "y1" },
      ],
    },
    options: {
      plugins: { legend: { labels: { color: "#8A948F", boxWidth: 10, font: { size: 11 } } } },
      scales: { x: axe, y: { ...axe, display: mensurations.some((m) => m.taille_cm != null) }, y1: { position: "right", ticks: { color: "#6EE7B7" }, grid: { drawOnChartArea: false } } },
    },
  });
}

$("#mens-liste").addEventListener("click", async (e) => {
  const b = e.target.closest(".row-del");
  if (!b || !confirm("Supprimer ces mesures ?")) return;
  const { error } = await sb.from("mensurations").delete().eq("user_id", state.user.id).eq("date", b.dataset.date);
  if (error) return showToast("Erreur : " + error.message);
  await chargerCorps();
});

// ---------------- PHOTOS (IndexedDB : rien ne quitte l'appareil) ----------------
function basePhotos() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open("sport-photos", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("photos", { keyPath: "id", autoIncrement: true });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
async function photosTx(mode, action) {
  const db = await basePhotos();
  return new Promise((ok, ko) => {
    const tx = db.transaction("photos", mode);
    const req = action(tx.objectStore("photos"));
    tx.oncomplete = () => { db.close(); ok(req?.result); };
    tx.onerror = tx.onabort = () => { db.close(); ko(tx.error); };
  });
}

// Réduite à 1200 px : une photo de téléphone pèse sinon plusieurs mégaoctets.
async function reduire(fichier) {
  const img = await createImageBitmap(fichier);
  const k = Math.min(1, 1200 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error("image illisible"))), "image/jpeg", 0.85));
}

let urlsPhotos = [];
async function renderPhotos() {
  let toutes = [];
  try { toutes = (await photosTx("readonly", (s) => s.getAll())).filter((p) => p.user === state.user.id); }
  catch { $("#photo-grille").innerHTML = `<p class="empty-row">Ce navigateur ne permet pas de garder des photos.</p>`; return; }
  urlsPhotos.forEach(URL.revokeObjectURL);
  urlsPhotos = [];
  toutes.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  $("#photo-grille").innerHTML = toutes.length ? toutes.map((p) => {
    const url = URL.createObjectURL(p.blob);
    urlsPhotos.push(url);
    return `<figure><img src="${url}" alt="Photo du ${formatDate(p.date)}" loading="lazy"><figcaption>${formatDate(p.date)}<button type="button" class="row-del" data-id="${p.id}" aria-label="Supprimer la photo du ${formatDate(p.date)}">✕</button></figcaption></figure>`;
  }).join("") : `<p class="empty-row">Aucune photo. Prends-les au même endroit, à la même heure.</p>`;
  renderComparaison(toutes, urlsPhotos);
}

// Avant / après : la plus ancienne et la plus récente par défaut.
function renderComparaison(photos, urls) {
  const zone = $("#photo-compare");
  zone.hidden = photos.length < 2;
  if (zone.hidden) return;
  const choix = (cote, i) => `<figure><select data-cote="${cote}" aria-label="Photo ${cote}">${photos.map((p, j) =>
    `<option value="${j}" ${j === i ? "selected" : ""}>${formatDate(p.date)}</option>`).join("")}</select><img src="${urls[i]}" alt="Photo ${cote}"></figure>`;
  zone.innerHTML = `<h3 class="card-label">Avant / après</h3><div>${choix("avant", photos.length - 1)}${choix("après", 0)}</div>`;
  zone.onchange = (e) => { if (e.target.dataset.cote) e.target.nextElementSibling.src = urls[e.target.value]; };
}

$("#photo-input").addEventListener("change", async (e) => {
  const fichier = e.target.files[0];
  e.target.value = "";
  if (!fichier) return;
  try {
    const blob = await reduire(fichier);
    await photosTx("readwrite", (s) => s.add({ user: state.user.id, date: dateSaisie("#mens-date"), blob }));
    showToast("Photo gardée sur cet appareil ✓");
    renderPhotos();
  } catch {
    showToast("Impossible de lire cette photo");
  }
});

$("#photo-grille").addEventListener("click", async (e) => {
  const b = e.target.closest(".row-del");
  if (!b || !confirm("Supprimer cette photo ?")) return;
  await photosTx("readwrite", (s) => s.delete(Number(b.dataset.id)));
  renderPhotos();
});

// Mesures du jour choisi : la saisie en cours, sinon la dernière mesure connue (3D et composition).
function mesuresAffichees() {
  const date = $("#mens-date").value || toDateStr();
  const valeurs = {}, debut = {};
  for (const [k, , min, max] of MESURES) {
    const saisie = parseDecimal($(`#mens-${k}`).value);
    const passees = mensurations.filter((m) => m[k] != null);
    const avant = passees.filter((m) => m.date <= date).pop();
    const v = saisie >= min && saisie <= max ? saisie : avant ? Number(avant[k]) : null;
    valeurs[k] = v;
    debut[k] = passees.length ? Number(passees[0][k]) : v;
  }
  return { valeurs, debut };
}

// Le corps 3D (gros fichier) ne se charge qu'à la première ouverture de l'onglet Corps.
let corps3dCharge = null;
function chargerCorps3d() {
  corps3dCharge ||= new Promise((ok, ko) => {
    const s = document.createElement("script");
    Object.assign(s, { src: "corps3d.js", onload: ok, onerror: () => { s.remove(); corps3dCharge = null; ko(); } });
    document.body.appendChild(s);
  });
  return corps3dCharge;
}

document.addEventListener("sport:onglet", (e) => {
  if (e.detail !== "corps") return;
  chargerCorps();
  chargerCorps3d().then(() => renderCorps3d(), () => { $("#corps3d-note").textContent = "La vue 3D n'est pas disponible sans connexion."; });
});
